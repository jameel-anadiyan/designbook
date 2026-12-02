import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ArrowLeftRight,
  Camera,
  Check,
  FileUp,
  ImageOff,
  IndianRupee,
  Loader2,
  PauseCircle,
  PlayCircle,
  ReceiptIndianRupee,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Field, Input, NativeSelect, Textarea } from '@/components/ui/input';
import { Badge } from '@/components/ui/misc';
import { BarcodeScannerDialog } from '@/components/barcode/BarcodeScannerDialog';
import { MediaSlot } from '@/components/media/MediaSlot';
import { VideoSlot } from '@/components/media/VideoSlot';
import { IMAGE_SLOTS, formatBytes, type MediaKind, type UploadedMedia } from '@/components/media/types';
import { useCategories } from '@/features/admin/queries';
import { formatINR } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { cn, errorMessage } from '@/lib/utils';
import {
  getDesignMetal,
  invalidateDesignQueries,
  METAL_TYPES,
  resolveDesignMediaUrls,
  uploadSupportingDocument,
  type DesignViewRow,
  type MetalType,
} from './queries';

const MONEY_RE = /^\d+(\.\d{1,2})?$/;

function useDebouncedValue<T>(val: T, ms = 350): T {
  const [debounced, setDebounced] = useState(val);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(val), ms);
    return () => clearTimeout(t);
  }, [val, ms]);
  return debounced;
}

/* =====================================================================
   1. EDIT DESIGN (+ DOUBLE MRP + REPLACE MEDIA SLOTS)
   ===================================================================== */
export function EditDesignDialog({
  design,
  open,
  onOpenChange,
}: {
  design: (DesignViewRow & { id: string }) | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const categoriesQ = useCategories();
  const activeCategories = (categoriesQ.data ?? []).filter((c) => c.active);

  const [tab, setTab] = useState<'details' | 'media'>('details');
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [metalType, setMetalType] = useState<MetalType>('18K Yellow');
  const [mrp, setMrp] = useState('');
  const [confirmMrp, setConfirmMrp] = useState('');
  const [notes, setNotes] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [replacedSlots, setReplacedSlots] = useState<Partial<Record<MediaKind, UploadedMedia>>>({});
  const [editBusySlots, setEditBusySlots] = useState<Partial<Record<MediaKind, boolean>>>({});

  const existingMediaQ = useQuery({
    queryKey: ['edit-existing-media', design?.id],
    enabled: Boolean(open && design?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('design_media')
        .select('kind, storage_path')
        .eq('design_id', design!.id)
        .eq('is_current', true);
      if (error) throw error;
      const rows = data ?? [];
      const urls = await resolveDesignMediaUrls(rows.map((r) => r.storage_path));
      const byKind: Partial<Record<MediaKind, string>> = {};
      for (const r of rows) {
        if (urls[r.storage_path]) byKind[r.kind] = urls[r.storage_path];
      }
      return byKind;
    },
  });

  const initForDesign = (d: DesignViewRow & { id: string }) => {
    setTab('details');
    setSku(d.sku ?? '');
    setBarcode(d.barcode ?? '');
    setCategoryId(d.category_id ?? '');
    const existingMetal = getDesignMetal(d);
    setMetalType(
      existingMetal && (METAL_TYPES as readonly string[]).includes(existingMetal)
        ? (existingMetal as MetalType)
        : '18K Yellow',
    );
    setMrp(d.mrp !== null && d.mrp !== undefined ? String(d.mrp) : '');
    setConfirmMrp('');
    setNotes(d.notes ?? '');
    setErr(null);
    setReplacedSlots({});
    setEditBusySlots({});
  };

  // Sync state whenever a different design is opened
  const [syncedId, setSyncedId] = useState<string | null>(null);
  if (open && design && syncedId !== design.id) {
    setSyncedId(design.id);
    initForDesign(design);
  }
  if (!open && syncedId !== null) {
    setSyncedId(null);
  }

  const normalizedSku = sku.trim().toUpperCase();
  const normalizedBarcode = barcode.trim();
  const debouncedSku = useDebouncedValue(normalizedSku);
  const debouncedBarcode = useDebouncedValue(normalizedBarcode);

  const skuChanged = Boolean(design && normalizedSku !== (design.sku ?? ''));
  const barcodeChanged = Boolean(design && normalizedBarcode !== (design.barcode ?? ''));

  const skuCheckQ = useQuery({
    queryKey: ['sku-exists', debouncedSku, design?.id],
    enabled: Boolean(open && design && skuChanged && debouncedSku.length > 0),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('sku_exists', {
        p_sku: debouncedSku,
        p_exclude: design!.id,
      });
      if (error) throw error;
      return Boolean(data);
    },
  });

  const barcodeCheckQ = useQuery({
    queryKey: ['barcode-exists', debouncedBarcode, design?.id],
    enabled: Boolean(open && design && barcodeChanged && debouncedBarcode.length > 0),
    queryFn: async () => {
      const { data, error } = await supabase.rpc('barcode_exists', {
        p_barcode: debouncedBarcode,
        p_exclude: design!.id,
      });
      if (error) throw error;
      return Boolean(data);
    },
  });

  if (!design) return null;

  const mrpValid = MONEY_RE.test(mrp.trim()) && Number(mrp) > 0;
  const mrpChanged = mrpValid && Number(mrp) !== Number(design.mrp ?? 0);
  const mrpConfirmOk =
    !mrpChanged || (MONEY_RE.test(confirmMrp.trim()) && Number(confirmMrp) === Number(mrp));

  const canSave =
    normalizedSku.length > 0 &&
    normalizedBarcode.length > 0 &&
    Boolean(categoryId) &&
    mrpValid &&
    mrpConfirmOk &&
    !skuCheckQ.data &&
    !barcodeCheckQ.data &&
    !skuCheckQ.isFetching &&
    !barcodeCheckQ.isFetching;

  const handleSaveDetails = async () => {
    if (!canSave || saving) return;
    setSaving(true);
    setErr(null);
    try {
      const { error } = await supabase.rpc('update_design', {
        p_id: design.id,
        p: {
          sku: normalizedSku,
          barcode: normalizedBarcode,
          category_id: categoryId,
          mrp: Number(Number(mrp).toFixed(2)),
          metal_type: metalType,
          title: metalType,
          notes: notes.trim() || null,
        },
      });
      if (error) throw new Error(error.message);
      await invalidateDesignQueries(qc, design.id);
      toast.success('Design details updated');
      onOpenChange(false);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const handleSlotReplaced = async (uploaded: UploadedMedia) => {
    setErr(null);
    try {
      const { error } = await supabase.rpc('replace_media', {
        p_id: design.id,
        p_kind: uploaded.kind,
        p_path: uploaded.path,
        p_mime: uploaded.mime,
        p_bytes: uploaded.bytes,
        p_width: uploaded.width,
        p_height: uploaded.height,
        p_duration: uploaded.duration_s,
      });
      if (error) throw new Error(error.message);

      if (design.media_flag) {
        await supabase.rpc('resolve_image_correction', { p_id: design.id });
      }

      setReplacedSlots((prev) => ({ ...prev, [uploaded.kind]: uploaded }));
      await Promise.all([
        invalidateDesignQueries(qc, design.id),
        qc.invalidateQueries({ queryKey: ['edit-existing-media', design.id] }),
      ]);
      toast.success(`${uploaded.kind.replace('_', ' ')} saved`);
    } catch (e) {
      setErr(errorMessage(e));
      throw e;
    }
  };

  const anyMediaBusy = Object.values(editBusySlots).some(Boolean);

  return (
    <>
      <Dialog
        id="edit-design-dialog"
        open={open}
        onOpenChange={(next) => {
          if (!saving && !anyMediaBusy) onOpenChange(next);
        }}
        title={`Edit · ${design.sku}`}
        description="Update metadata, adjust MRP (requires double entry), or replace individual media slots."
        className="sm:w-[min(46rem,calc(100vw-2rem))]"
        footer={
          tab === 'details' ? (
            <>
              <Button id="edit-design-cancel" type="button" variant="secondary" disabled={anyMediaBusy} onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                id="edit-design-save"
                type="button"
                disabled={!canSave || anyMediaBusy}
                loading={saving}
                onClick={handleSaveDetails}
              >
                <Save /> Save changes
              </Button>
            </>
          ) : (
            <Button
              id="edit-design-done"
              type="button"
              disabled={anyMediaBusy}
              loading={anyMediaBusy}
              onClick={() => onOpenChange(false)}
            >
              {anyMediaBusy ? 'Uploading media…' : <><Check /> Done</>}
            </Button>
          )
        }
      >
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-teal-50 p-1" role="tablist">
            <button
              id="edit-tab-details"
              type="button"
              role="tab"
              aria-selected={tab === 'details'}
              onClick={() => setTab('details')}
              className={cn(
                'h-10 rounded-lg text-sm font-medium transition',
                tab === 'details' ? 'bg-white text-teal-700 shadow-soft' : 'text-ink-soft hover:text-teal-700',
              )}
            >
              Details & MRP
            </button>
            <button
              id="edit-tab-media"
              type="button"
              role="tab"
              aria-selected={tab === 'media'}
              onClick={() => setTab('media')}
              className={cn(
                'h-10 rounded-lg text-sm font-medium transition',
                tab === 'media' ? 'bg-white text-teal-700 shadow-soft' : 'text-ink-soft hover:text-teal-700',
              )}
            >
              Replace Media
              {(design.media_flag || (design.unclear_votes ?? 0) > 0) && (
                <span className="ml-1.5 inline-block size-2 rounded-full bg-hold" />
              )}
            </button>
          </div>

          <div className={cn('grid gap-4 sm:grid-cols-2', tab !== 'details' && 'hidden')}>
              <Field
                label="SKU"
                required
                error={skuCheckQ.data ? 'SKU already exists.' : undefined}
              >
                {(id) => (
                  <Input
                    id={id}
                    value={sku}
                    onChange={(e) => setSku(e.target.value.toUpperCase())}
                    className="font-medium"
                  />
                )}
              </Field>

              <Field label="Category" required>
                {(id) => (
                  <NativeSelect id={id} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                    {activeCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </Field>

              <div className="sm:col-span-2">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="label-caps">Barcode *</span>
                  <Button
                    id="edit-scan-barcode"
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setScannerOpen(true)}
                  >
                    <Camera /> Scan
                  </Button>
                </div>
                <Input
                  id="edit-barcode-input"
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  className="font-mono"
                />
                {barcodeCheckQ.data && <p className="mt-1 text-sm text-error">Barcode already exists.</p>}
              </div>

              <Field
                label="MRP (INR ₹)"
                required
                hint={mrpValid ? formatINR(Number(mrp), true) : undefined}
              >
                {(id) => (
                  <div className="relative">
                    <IndianRupee className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-teal-600" />
                    <Input
                      id={id}
                      inputMode="decimal"
                      value={mrp}
                      onChange={(e) => setMrp(e.target.value)}
                      className="tabular pl-9"
                    />
                  </div>
                )}
              </Field>

              {mrpChanged && (
                <Field
                  label="Confirm new MRP (paste disabled)"
                  required
                  error={confirmMrp && !mrpConfirmOk ? 'Does not match new MRP.' : undefined}
                >
                  {(id) => (
                    <div className="relative">
                      <IndianRupee className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-teal-600" />
                      <Input
                        id={id}
                        inputMode="decimal"
                        autoComplete="off"
                        value={confirmMrp}
                        onChange={(e) => setConfirmMrp(e.target.value)}
                        onPaste={(e) => e.preventDefault()}
                        onDrop={(e) => e.preventDefault()}
                        className="tabular pl-9"
                      />
                    </div>
                  )}
                </Field>
              )}

              <div className="sm:col-span-2">
                <span className="label-caps mb-1.5 block">
                  Metal type <span className="text-teal-600">*</span>
                </span>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5" role="radiogroup" aria-label="Metal type">
                  {METAL_TYPES.map((m) => {
                    const active = metalType === m;
                    return (
                      <button
                        key={m}
                        id={`edit-metal-${m.replace(/\s+/g, '-').toLowerCase()}`}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setMetalType(m)}
                        className={cn(
                          'h-10 rounded-xl border px-2.5 text-xs font-medium transition',
                          active
                            ? 'border-teal-600 bg-teal-600 text-white shadow-soft'
                            : 'border-line bg-white text-teal-800 hover:bg-teal-50',
                        )}
                      >
                        {m}
                      </button>
                    );
                  })}
                </div>
              </div>

              <Field label="Notes (optional)" className="sm:col-span-2">
                {(id) => (
                  <Textarea id={id} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
                )}
              </Field>
            </div>

            <div className={cn('space-y-4', tab !== 'media' && 'hidden')}>
              {anyMediaBusy && (
                <div className="flex items-center gap-2.5 rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-xs font-medium text-teal-800">
                  <Loader2 className="size-4 shrink-0 animate-spin text-teal-600" />
                  <span>Uploading & saving replacement — please wait…</span>
                </div>
              )}
              <p className="text-sm text-ink-soft">
                Upload a new photo or video into any slot below — it replaces the active version immediately while
                keeping previous versions in history.
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {IMAGE_SLOTS.map((spec) => (
                  <MediaSlot
                    key={spec.kind}
                    idPrefix="edit-slot"
                    designId={design.id}
                    spec={spec}
                    value={replacedSlots[spec.kind] ?? null}
                    existingPreviewUrl={existingMediaQ.data?.[spec.kind]}
                    onChange={handleSlotReplaced}
                    onBusyChange={(busy) =>
                      setEditBusySlots((prev) => (prev[spec.kind] === busy ? prev : { ...prev, [spec.kind]: busy }))
                    }
                  />
                ))}
                <VideoSlot
                  idPrefix="edit-slot-video"
                  designId={design.id}
                  value={replacedSlots.video ?? null}
                  existingPreviewUrl={existingMediaQ.data?.video}
                  onChange={handleSlotReplaced}
                  onBusyChange={(busy) =>
                    setEditBusySlots((prev) => (prev.video === busy ? prev : { ...prev, video: busy }))
                  }
                />
              </div>
            </div>

          {err && (
            <p role="alert" className="rounded-xl bg-error-bg px-3.5 py-2.5 text-sm text-error">
              {err}
            </p>
          )}
        </div>
      </Dialog>

      <BarcodeScannerDialog
        idPrefix="edit-scanner"
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        onConfirm={(code) => setBarcode(code)}
      />
    </>
  );
}

/* =====================================================================
   2. MARK SOLD (INVOICE NUMBER + MANDATORY INVOICE FILE)
   ===================================================================== */
export function MarkSoldDialog({
  design,
  open,
  onOpenChange,
}: {
  design: (DesignViewRow & { id: string }) | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const [invoiceNo, setInvoiceNo] = useState('');
  const [saleAmount, setSaleAmount] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!design) return null;

  const amountClean = saleAmount.trim();
  const amountOk = amountClean === '' || (MONEY_RE.test(amountClean) && Number(amountClean) >= 0);
  const ready = invoiceNo.trim().length >= 1 && Boolean(file) && amountOk;

  const submit = async () => {
    if (!ready || !file || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const invoicePath = await uploadSupportingDocument('invoices', design.id, file);
      const { error } = await supabase.rpc('mark_sold', {
        p_id: design.id,
        p_invoice_no: invoiceNo.trim(),
        p_invoice_path: invoicePath,
        ...(amountClean !== '' ? { p_amount: Number(Number(amountClean).toFixed(2)) } : {}),
      });
      if (error) throw new Error(error.message);

      await invalidateDesignQueries(qc, design.id);
      toast.success(`${design.sku} marked sold`, { description: `Invoice ${invoiceNo.trim()}` });
      setInvoiceNo('');
      setSaleAmount('');
      setFile(null);
      onOpenChange(false);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      id="mark-sold-dialog"
      open={open}
      onOpenChange={(next) => {
        if (!busy) {
          setErr(null);
          onOpenChange(next);
        }
      }}
      title={`Mark sold · ${design.sku}`}
      description={`MRP ${formatINR(design.mrp)}. An invoice number and invoice file (PDF, photo or document) are mandatory.`}
      footer={
        <>
          <Button id="mark-sold-cancel" type="button" variant="secondary" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button id="mark-sold-submit" type="button" disabled={!ready} loading={busy} onClick={submit}>
            <ReceiptIndianRupee /> Confirm sale
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Invoice number" required>
          {(id) => (
            <Input
              id={id}
              value={invoiceNo}
              onChange={(e) => setInvoiceNo(e.target.value)}
            />
          )}
        </Field>

        <Field
          label="Sale amount (INR ₹, optional)"
          error={!amountOk ? 'Enter a valid amount.' : undefined}
          hint={amountClean && amountOk ? formatINR(Number(amountClean), true) : 'Leave blank to record MRP only.'}
        >
          {(id) => (
            <div className="relative">
              <IndianRupee className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-teal-600" />
              <Input
                id={id}
                inputMode="decimal"
                value={saleAmount}
                onChange={(e) => setSaleAmount(e.target.value)}
                className="tabular pl-9"
              />
            </div>
          )}
        </Field>

        <div>
          <span className="label-caps mb-1.5 block">
            Invoice document <span className="text-teal-600">*</span>
          </span>
          <label
            htmlFor="mark-sold-file-input"
            className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed border-teal-300 bg-teal-50/50 px-4 py-3.5 transition hover:bg-teal-50"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-white text-teal-600 shadow-soft ring-1 ring-line">
                <FileUp className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-teal-800">
                  {file ? file.name : 'Upload invoice photo, PDF or document'}
                </p>
                <p className="text-xs text-ink-soft">
                  {file ? formatBytes(file.size) : 'Max 10 MB · Camera photo, PDF, Word or Excel'}
                </p>
              </div>
            </div>
            <Badge tone={file ? 'ok' : 'outline'}>{file ? 'Attached' : 'Choose'}</Badge>
          </label>
          <input
            id="mark-sold-file-input"
            type="file"
            className="sr-only"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </div>

        {err && (
          <p role="alert" className="rounded-xl bg-error-bg px-3.5 py-2.5 text-sm text-error">
            {err}
          </p>
        )}
      </div>
    </Dialog>
  );
}

/* =====================================================================
   3. UNMARK SOLD (REVERSE SALE)
   ===================================================================== */
export function UnmarkSoldDialog({
  design,
  open,
  onOpenChange,
}: {
  design: (DesignViewRow & { id: string }) | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!design) return null;

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      const { error } = await supabase.rpc('unmark_sold', { p_id: design.id });
      if (error) throw new Error(error.message);
      await invalidateDesignQueries(qc, design.id);
      toast.success(`${design.sku} returned to available stock`);
      onOpenChange(false);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      id="unmark-sold-dialog"
      open={open}
      onOpenChange={onOpenChange}
      title={`Unmark sold · ${design.sku}`}
      description={`This reverses the sale${design.sold_invoice_no ? ` (Invoice ${design.sold_invoice_no})` : ''} and makes the piece available again at ${design.outlet_name}. The reversal is recorded in the audit log.`}
      footer={
        <>
          <Button id="unmark-sold-cancel" type="button" variant="secondary" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button id="unmark-sold-confirm" type="button" loading={busy} onClick={submit}>
            <RotateCcw /> Return to Available
          </Button>
        </>
      }
    >
      {err && (
        <p role="alert" className="rounded-xl bg-error-bg px-3.5 py-2.5 text-sm text-error">
          {err}
        </p>
      )}
    </Dialog>
  );
}

/* =====================================================================
   4. PLACE NUMBERED HOLD (1–30 DAYS + REASON + MANDATORY DOCUMENT)
   ===================================================================== */
export function PlaceHoldDialog({
  design,
  open,
  onOpenChange,
}: {
  design: (DesignViewRow & { id: string }) | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const [days, setDays] = useState(7);
  const [baseNow] = useState(() => Date.now());
  const [reason, setReason] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!design) return null;

  const ready = days >= 1 && days <= 30 && reason.trim().length >= 5 && Boolean(file);
  const expiryPreview = new Date(baseNow + days * 86_400_000).toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const submit = async () => {
    if (!ready || !file || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const docPath = await uploadSupportingDocument('holds', design.id, file);
      const { data: holdNo, error } = await supabase.rpc('place_hold', {
        p_id: design.id,
        p_days: days,
        p_reason: reason.trim(),
        p_doc_path: docPath,
      });
      if (error) throw new Error(error.message);

      await invalidateDesignQueries(qc, design.id);
      toast.success(`${design.sku} placed on Hold #${holdNo}`, {
        description: `Reserved for ${days} day${days === 1 ? '' : 's'} (until ${expiryPreview}).`,
      });
      setReason('');
      setFile(null);
      setDays(7);
      onOpenChange(false);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      id="place-hold-dialog"
      open={open}
      onOpenChange={(next) => {
        if (!busy) {
          setErr(null);
          onOpenChange(next);
        }
      }}
      title={`Put on hold · ${design.sku}`}
      description="Reserves this piece at its current outlet (1–30 days) and blocks transfer requests until released or expired."
      footer={
        <>
          <Button id="place-hold-cancel" type="button" variant="secondary" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button id="place-hold-submit" type="button" disabled={!ready} loading={busy} onClick={submit}>
            <PauseCircle /> Place hold
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="place-hold-days" className="label-caps">
              Hold duration (1–30 days) <span className="text-teal-600">*</span>
            </label>
            <span className="tabular text-sm font-semibold text-teal-700">
              {days} day{days === 1 ? '' : 's'} · expires {expiryPreview}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <input
              id="place-hold-days"
              type="range"
              min={1}
              max={30}
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className="h-2 flex-1 cursor-pointer accent-teal-600"
            />
            <Input
              id="place-hold-days-num"
              type="number"
              min={1}
              max={30}
              value={days}
              onChange={(e) => setDays(Math.min(30, Math.max(1, Number(e.target.value) || 1)))}
              className="tabular w-20 text-center"
            />
          </div>
        </div>

        <Field
          label="Reason for hold"
          required
          hint="Minimum 5 characters."
        >
          {(id) => (
            <Textarea
              id={id}
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>

        <div>
          <span className="label-caps mb-1.5 block">
            Supporting document <span className="text-teal-600">*</span>
          </span>
          <label
            htmlFor="place-hold-file-input"
            className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed border-teal-300 bg-teal-50/50 px-4 py-3.5 transition hover:bg-teal-50"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-white text-teal-600 shadow-soft ring-1 ring-line">
                <FileUp className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-teal-800">
                  {file ? file.name : 'Attach booking slip, advance receipt or approval note'}
                </p>
                <p className="text-xs text-ink-soft">
                  {file ? formatBytes(file.size) : 'Max 10 MB · PDF, photo or document'}
                </p>
              </div>
            </div>
            <Badge tone={file ? 'ok' : 'outline'}>{file ? 'Attached' : 'Choose'}</Badge>
          </label>
          <input
            id="place-hold-file-input"
            type="file"
            className="sr-only"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </div>

        {err && (
          <p role="alert" className="rounded-xl bg-error-bg px-3.5 py-2.5 text-sm text-error">
            {err}
          </p>
        )}
      </div>
    </Dialog>
  );
}

/* =====================================================================
   5. RELEASE HOLD
   ===================================================================== */
export function ReleaseHoldDialog({
  design,
  open,
  onOpenChange,
}: {
  design: (DesignViewRow & { id: string }) | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!design) return null;

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      const { error } = await supabase.rpc('release_hold', {
        p_id: design.id,
        ...(note.trim() ? { p_note: note.trim() } : {}),
      });
      if (error) throw new Error(error.message);
      await invalidateDesignQueries(qc, design.id);
      toast.success(`Hold #${design.hold_no ?? ''} released · ${design.sku} is available again`);
      setNote('');
      onOpenChange(false);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      id="release-hold-dialog"
      open={open}
      onOpenChange={onOpenChange}
      title={`Release Hold #${design.hold_no ?? 1} · ${design.sku}`}
      description={design.hold_reason ? `Held for: "${design.hold_reason}"` : 'Make this piece available for requests again.'}
      footer={
        <>
          <Button id="release-hold-cancel" type="button" variant="secondary" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button id="release-hold-submit" type="button" loading={busy} onClick={submit}>
            <PlayCircle /> Release hold
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Release note (optional)">
          {(id) => (
            <Input
              id={id}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          )}
        </Field>
        {err && (
          <p role="alert" className="rounded-xl bg-error-bg px-3.5 py-2.5 text-sm text-error">
            {err}
          </p>
        )}
      </div>
    </Dialog>
  );
}

/* =====================================================================
   6. REQUEST INTER-OUTLET TRANSFER (SHOP USER ON OTHER OUTLET'S PIECE)
   ===================================================================== */
export function RequestTransferDialog({
  design,
  open,
  onOpenChange,
}: {
  design: (DesignViewRow & { id: string }) | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!design) return null;

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      const { error } = await supabase.rpc('request_transfer', {
        p_id: design.id,
        ...(note.trim() ? { p_note: note.trim() } : {}),
      });
      if (error) throw new Error(error.message);
      await invalidateDesignQueries(qc, design.id);
      toast.success(`Transfer requested for ${design.sku}`, {
        description: `${design.outlet_name} has been notified.`,
      });
      setNote('');
      onOpenChange(false);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      id="request-transfer-dialog"
      open={open}
      onOpenChange={onOpenChange}
      title={`Request · ${design.sku}`}
      description={`Request this piece from ${design.outlet_name} via Head Office (${formatINR(design.mrp)}).`}
      footer={
        <>
          <Button id="req-transfer-cancel" type="button" variant="secondary" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button id="req-transfer-submit" type="button" loading={busy} onClick={submit}>
            <ArrowLeftRight /> Send request
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Note for owning outlet (optional)">
          {(id) => (
            <Textarea
              id={id}
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          )}
        </Field>
        {err && (
          <p role="alert" className="rounded-xl bg-error-bg px-3.5 py-2.5 text-sm text-error">
            {err}
          </p>
        )}
      </div>
    </Dialog>
  );
}

/* =====================================================================
   7. VOTE "IMAGE NOT CLEAR" (OTHER OUTLETS' DESIGNS)
   ===================================================================== */
const VOTE_KINDS: { kind: MediaKind; label: string }[] = [
  { kind: 'thumbnail', label: 'Thumbnail' },
  { kind: 'front', label: 'Front' },
  { kind: 'angle_1', label: 'Angle 1' },
  { kind: 'angle_2', label: 'Angle 2' },
  { kind: 'angle_3', label: 'Angle 3' },
  { kind: 'barcode_front', label: 'Barcode front' },
  { kind: 'barcode_back', label: 'Barcode back' },
  { kind: 'video', label: 'Video' },
];

export function VoteUnclearDialog({
  design,
  open,
  onOpenChange,
}: {
  design: (DesignViewRow & { id: string }) | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const [kinds, setKinds] = useState<MediaKind[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!design) return null;

  const toggleKind = (k: MediaKind) => {
    setKinds((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]));
  };

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      const { error } = await supabase.rpc('vote_image_unclear', {
        p_id: design.id,
        ...(kinds.length ? { p_kinds: kinds } : {}),
        ...(note.trim() ? { p_note: note.trim() } : {}),
      });
      if (error) throw new Error(error.message);
      await invalidateDesignQueries(qc, design.id);
      toast.success('Flagged as image unclear', {
        description: `${design.outlet_name} will see an indicator to re-upload clearer photos.`,
      });
      setKinds([]);
      setNote('');
      onOpenChange(false);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      id="vote-unclear-dialog"
      open={open}
      onOpenChange={onOpenChange}
      title={`Image not clear · ${design.sku}`}
      description="Let the owning outlet know which photos are blurry or hard to show a customer."
      footer={
        <>
          <Button id="vote-unclear-cancel" type="button" variant="secondary" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button id="vote-unclear-submit" type="button" loading={busy} onClick={submit}>
            {busy ? <Loader2 className="animate-spin" /> : <ImageOff />} Submit feedback
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <span className="label-caps mb-2 block">Which slots need re-shooting? (optional)</span>
          <div className="flex flex-wrap gap-1.5">
            {VOTE_KINDS.map((v) => {
              const active = kinds.includes(v.kind);
              return (
                <button
                  key={v.kind}
                  id={`vote-kind-${v.kind}`}
                  type="button"
                  onClick={() => toggleKind(v.kind)}
                  className={cn(
                    'h-9 rounded-full border px-3 text-xs font-medium transition',
                    active
                      ? 'border-teal-600 bg-teal-600 text-white'
                      : 'border-line bg-white text-teal-800 hover:bg-teal-50',
                  )}
                >
                  {v.label}
                </button>
              );
            })}
          </div>
        </div>

        <Field label="Note (optional)">
          {(id) => (
            <Textarea
              id={id}
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          )}
        </Field>

        {err && (
          <p role="alert" className="rounded-xl bg-error-bg px-3.5 py-2.5 text-sm text-error">
            {err}
          </p>
        )}
      </div>
    </Dialog>
  );
}


/* =====================================================================
   8. SOFT DELETE DESIGN (ADMIN / HEAD OFFICE ONLY — REASON REQUIRED)
   ===================================================================== */
export function SoftDeleteDesignDialog({
  design,
  open,
  onOpenChange,
  onDeleted,
}: {
  design: (DesignViewRow & { id: string }) | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted?: () => void;
}) {
  const qc = useQueryClient();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!design) return null;

  const ready = reason.trim().length >= 5;

  const submit = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const { error } = await supabase.rpc('soft_delete_design', {
        p_id: design.id,
        p_reason: reason.trim(),
      });
      if (error) throw new Error(error.message);
      await Promise.all([
        invalidateDesignQueries(qc, design.id),
        qc.invalidateQueries({ queryKey: ['deleted-designs'] }),
      ]);
      toast.success(`${design.sku} deleted`, {
        description: 'Moved to Deleted designs. Super Admin can restore it if needed.',
      });
      setReason('');
      onOpenChange(false);
      onDeleted?.();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      id="soft-delete-design-dialog"
      open={open}
      onOpenChange={(next) => {
        if (!busy) {
          setErr(null);
          onOpenChange(next);
        }
      }}
      title={`Delete design · ${design.sku}`}
      description="Removes this design from outlet catalogues. Super Admin can still view and restore it under Deleted designs."
      footer={
        <>
          <Button
            id="delete-design-cancel"
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            id="delete-design-confirm"
            type="button"
            variant="danger"
            disabled={!ready}
            loading={busy}
            onClick={submit}
          >
            <Trash2 /> Delete design
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Reason for deletion" required hint="Minimum 5 characters.">
          {(id) => (
            <Textarea
              id={id}
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
        {err && (
          <p role="alert" className="rounded-xl bg-error-bg px-3.5 py-2.5 text-sm text-error">
            {err}
          </p>
        )}
      </div>
    </Dialog>
  );
}

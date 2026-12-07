import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ArrowRight,
  Building2,
  Check,
  Clock,
  FileText,
  FileUp,
  PackageCheck,
  RotateCcw,
  Search,
  Send,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, NativeSelect, Textarea } from '@/components/ui/input';
import { Badge } from '@/components/ui/misc';
import { useActiveOutlets } from '@/features/admin/queries';
import {
  getDesignMetal,
  openSignedDocument,
  uploadSupportingDocument,
} from '@/features/designs/queries';
import { formatDateTime, formatINR } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { cn, errorMessage } from '@/lib/utils';
import {
  invalidateTransferQueries,
  TRANSFER_STATUS_LABEL,
  TRANSFER_STATUS_TONE,
  type EnrichedTransfer,
} from './queries';

/* =====================================================================
   1. REJECT TRANSFER DIALOG (Reason + Supporting Doc + Hold 1-30 Days)
   ===================================================================== */
export function RejectTransferDialog({
  item,
  open,
  onOpenChange,
}: {
  item: EnrichedTransfer | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const [reason, setReason] = useState('');
  const [days, setDays] = useState('7');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  const reset = () => {
    setReason('');
    setDays('7');
    setDocFile(null);
  };

  if (!item) return null;

  const daysNum = Number(days);
  const valid =
    reason.trim().length >= 5 &&
    Number.isInteger(daysNum) &&
    daysNum >= 1 &&
    daysNum <= 30 &&
    Boolean(docFile);

  const handleSubmit = async () => {
    if (!valid || !docFile || busy) return;
    setBusy(true);
    try {
      const docPath = await uploadSupportingDocument('rejections', item.transfer.id, docFile);
      const { error } = await supabase.rpc('decide_transfer', {
        p_transfer: item.transfer.id,
        p_accept: false,
        p_reason: reason.trim(),
        p_doc_path: docPath,
        p_hold_days: daysNum,
      });
      if (error) throw new Error(error.message);
      await invalidateTransferQueries(qc);
      toast.success('Request rejected & rejection hold placed', {
        description: `${item.design?.sku ?? 'Design'} placed on hold for ${daysNum} day${daysNum === 1 ? '' : 's'}.`,
      });
      reset();
      onOpenChange(false);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      id="reject-transfer-dialog"
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
      title={`Reject request · ${item.design?.sku ?? ''}`}
      description="Rejecting a transfer request requires a reason, supporting document, and automatically places the piece on a numbered hold (1–30 days)."
      footer={
        <>
          <Button
            id="reject-transfer-cancel"
            type="button"
            variant="secondary"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            id="reject-transfer-submit"
            type="button"
            variant="danger"
            loading={busy}
            disabled={!valid}
            onClick={() => void handleSubmit()}
          >
            <XCircle /> Reject &amp; place hold
          </Button>
        </>
      }
    >
      <div className="space-y-4 pt-2">
        <Field
          label="Rejection reason"
          required
          error={reason.length > 0 && reason.trim().length < 5 ? 'Enter at least 5 characters.' : undefined}
        >
          {(id) => (
            <Textarea
              id={id}
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>

        <Field
          label="Hold duration (1–30 days)"
          required
          error={days && (!Number.isInteger(daysNum) || daysNum < 1 || daysNum > 30) ? 'Choose between 1 and 30 days.' : undefined}
        >
          {(id) => (
            <Input
              id={id}
              type="number"
              min={1}
              max={30}
              value={days}
              onChange={(e) => setDays(e.target.value)}
              className="tabular"
            />
          )}
        </Field>

        <Field label="Supporting document (image or PDF, max 10 MB)" required>
          {(id) => (
            <label
              htmlFor={id}
              className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed border-line bg-teal-50/40 px-4 py-3 text-sm text-teal-800 hover:bg-teal-50"
            >
              <span className="flex min-w-0 items-center gap-2 truncate">
                <FileUp className="size-4 shrink-0 text-teal-600" />
                <span className="truncate">{docFile ? docFile.name : 'Choose document file'}</span>
              </span>
              <input
                id={id}
                type="file"
                accept="image/*,application/pdf"
                className="sr-only"
                onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
              />
            </label>
          )}
        </Field>
      </div>
    </Dialog>
  );
}

/* =====================================================================
   2. HEAD OFFICE DISPATCH DIALOG (Forward to Requester or Return to Origin)
   ===================================================================== */
export function HoDispatchDialog({
  item,
  target,
  open,
  onOpenChange,
}: {
  item: EnrichedTransfer | null;
  target: 'requester' | 'origin';
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  if (!item) return null;

  const isForward = target === 'requester';
  const destName = isForward
    ? item.toOutlet?.name ?? 'requesting outlet'
    : item.fromOutlet?.name ?? 'origin outlet';

  const handleDispatch = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('ho_dispatch', {
        p_transfer: item.transfer.id,
        p_target: target,
        p_note: note.trim() || undefined,
      });
      if (error) throw new Error(error.message);
      await invalidateTransferQueries(qc);
      toast.success(isForward ? 'Dispatched to requesting outlet' : 'Returned to origin outlet', {
        description: `${item.design?.sku ?? 'Design'} dispatched to ${destName}.`,
      });
      setNote('');
      onOpenChange(false);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      id="ho-dispatch-dialog"
      open={open}
      onOpenChange={(o) => {
        if (!o) setNote('');
        onOpenChange(o);
      }}
      title={isForward ? `Forward to ${destName}` : `Return to ${destName}`}
      description={
        isForward
          ? 'The requesting shop will be notified to confirm receipt. Age resets when received.'
          : 'The piece will be dispatched back to its origin shop. Original outlet age will continue on arrival.'
      }
      footer={
        <>
          <Button
            id="ho-dispatch-cancel"
            type="button"
            variant="secondary"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            id="ho-dispatch-confirm"
            type="button"
            loading={busy}
            onClick={() => void handleDispatch()}
          >
            {isForward ? <Send /> : <RotateCcw />}
            {isForward ? 'Forward to requester' : 'Return to origin'}
          </Button>
        </>
      }
    >
      <div className="space-y-4 pt-2">
        <div className="rounded-xl border border-line bg-teal-50/50 p-3 text-sm text-teal-800">
          <span className="font-semibold">{item.design?.sku ?? 'Design'}</span>
          <span className="mx-2 text-ink-faint">·</span>
          <span>
            {item.fromOutlet?.name} → {destName}
          </span>
        </div>

        <Field label="Dispatch note (optional)">
          {(id) => (
            <Textarea
              id={id}
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          )}
        </Field>
      </div>
    </Dialog>
  );
}

/* =====================================================================
   3. HEAD OFFICE DIRECT RELOCATE DIALOG
   ===================================================================== */
export function HoRelocateDialog({
  open,
  onOpenChange,
  presetDesign,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  presetDesign?: { id: string; sku: string | null; current_outlet_id: string | null; outlet_name: string | null } | null;
}) {
  const qc = useQueryClient();
  const outletsQ = useActiveOutlets();
  const [search, setSearch] = useState('');
  const [pickedDesign, setPickedDesign] = useState<{
    id: string;
    sku: string | null;
    current_outlet_id: string | null;
    outlet_name: string | null;
  } | null>(null);
  const [targetOutletId, setTargetOutletId] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const design = presetDesign ?? pickedDesign;
  const activeOutlets = (outletsQ.data ?? []).filter((o) => o.active && o.id !== design?.current_outlet_id);

  const searchQ = useQuery({
    queryKey: ['relocate-search', search],
    enabled: open && !presetDesign && search.trim().length >= 2,
    queryFn: async () => {
      const s = search.trim().replace(/[,%()]/g, '');
      const { data, error } = await supabase
        .from('designs_v')
        .select('id, sku, barcode, current_outlet_id, outlet_name, status, mrp')
        .neq('status', 'sold')
        .neq('status', 'in_transfer')
        .or(`sku.ilike.%${s}%,barcode.ilike.%${s}%`)
        .limit(12);
      if (error) throw error;
      return data ?? [];
    },
  });

  const reset = () => {
    setSearch('');
    setPickedDesign(null);
    setTargetOutletId('');
    setReason('');
  };

  const valid = Boolean(design?.id && targetOutletId && reason.trim().length >= 5);

  const handleRelocate = async () => {
    if (!valid || !design || busy) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc('ho_relocate', {
        p_id: design.id,
        p_outlet: targetOutletId,
        p_reason: reason.trim(),
      });
      if (error) throw new Error(error.message);
      await invalidateTransferQueries(qc);
      toast.success('Design relocated', {
        description: `${design.sku ?? 'Design'} moved to the selected outlet.`,
      });
      reset();
      onOpenChange(false);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      id="ho-relocate-dialog"
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
      title="Relocate design (Head Office)"
      description="Directly move a piece to another active outlet. Any active hold or pending request on it is automatically released."
      footer={
        <>
          <Button
            id="ho-relocate-cancel"
            type="button"
            variant="secondary"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            id="ho-relocate-submit"
            type="button"
            loading={busy}
            disabled={!valid}
            onClick={() => void handleRelocate()}
          >
            <Building2 /> Relocate now
          </Button>
        </>
      }
    >
      <div className="space-y-4 pt-2">
        {!presetDesign && (
          <div className="space-y-2">
            <Field label="Search design by SKU or barcode">
              {(id) => (
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
                  <Input
                    id={id}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="pl-9"
                  />
                </div>
              )}
            </Field>
            {search.trim().length >= 2 && (searchQ.data?.length ?? 0) > 0 && (
              <div className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-line p-1.5">
                {searchQ.data!.map((d) => (
                  <button
                    key={d.id}
                    id={`relocate-pick-${d.id}`}
                    type="button"
                    onClick={() => {
                      setPickedDesign({
                        id: d.id!,
                        sku: d.sku,
                        current_outlet_id: d.current_outlet_id,
                        outlet_name: d.outlet_name,
                      });
                      setTargetOutletId('');
                    }}
                    className={cn(
                      'flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition',
                      design?.id === d.id
                        ? 'bg-teal-100 font-semibold text-teal-800'
                        : 'hover:bg-teal-50 text-teal-800',
                    )}
                  >
                    <span>
                      <strong>{d.sku}</strong> · {d.outlet_name}
                    </span>
                    <span className="tabular text-ink-soft">{formatINR(d.mrp)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {design && (
          <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-3 text-sm text-teal-800">
            <span className="font-semibold">{design.sku}</span>
            <span className="mx-2 text-ink-faint">·</span>
            <span>Currently at {design.outlet_name}</span>
          </div>
        )}

        <Field label="Destination active outlet" required>
          {(id) => (
            <NativeSelect
              id={id}
              value={targetOutletId}
              onChange={(e) => setTargetOutletId(e.target.value)}
            >
              <option value="">Choose destination outlet</option>
              {activeOutlets.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} ({o.code})
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>

        <Field
          label="Relocation reason"
          required
          error={reason.length > 0 && reason.trim().length < 5 ? 'Enter at least 5 characters.' : undefined}
        >
          {(id) => (
            <Textarea
              id={id}
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
      </div>
    </Dialog>
  );
}

/* =====================================================================
   4. SHARED TRANSFER CARD
   ===================================================================== */
export function TransferCard({
  item,
  actions,
}: {
  item: EnrichedTransfer;
  actions?: React.ReactNode;
}) {
  const { transfer, design, fromOutlet, toOutlet, requestedBy, thumbUrl, hoDays } = item;
  const metal = design ? getDesignMetal(design) : null;

  const openRejectDoc = async () => {
    if (!transfer.reject_doc_path) return;
    try {
      await openSignedDocument(transfer.reject_doc_path);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <article className="card flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3.5">
        <Link
          to={`/designs/${transfer.design_id}`}
          id={`transfer-thumb-${transfer.id}`}
          className="size-20 shrink-0 overflow-hidden rounded-xl border border-line bg-teal-50"
        >
          {thumbUrl ? (
            <img src={thumbUrl} alt={design?.sku ?? ''} className="size-full object-cover" />
          ) : (
            <div className="grid size-full place-items-center text-xs text-ink-faint">No photo</div>
          )}
        </Link>

        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={`/designs/${transfer.design_id}`}
              id={`transfer-sku-${transfer.id}`}
              className="text-base font-bold text-teal-800 hover:text-teal-600 hover:underline"
            >
              {design?.sku ?? 'Design'}
            </Link>
            <Badge tone={TRANSFER_STATUS_TONE[transfer.status]}>
              {TRANSFER_STATUS_LABEL[transfer.status]}
            </Badge>
            {hoDays !== null && (
              <Badge tone="outline" className="tabular">
                <Clock className="size-3" /> {hoDays}d at HO
              </Badge>
            )}
          </div>

          <p className="text-xs text-ink-soft">
            {design && (
              <>
                <span className="tabular font-semibold text-teal-700">{formatINR(design.mrp)}</span>
                {' · '}
                {[design.category_name, metal].filter(Boolean).join(' · ')}
              </>
            )}
          </p>

          <div className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-teal-800">
            <span className="inline-flex items-center gap-1 rounded-lg bg-teal-50 px-2 py-0.5 text-xs">
              <Building2 className="size-3.5 text-teal-600" />
              {fromOutlet?.name ?? 'Origin'}
            </span>
            <ArrowRight className="size-3.5 text-teal-600" />
            <span className="inline-flex items-center gap-1 rounded-lg bg-teal-50 px-2 py-0.5 text-xs">
              <Truck className="size-3.5 text-teal-600" />
              {toOutlet?.name ?? 'Requester'}
            </span>
          </div>

          <p className="text-xs text-ink-faint">
            Requested {formatDateTime(transfer.requested_at)}
            {requestedBy?.full_name ? ` by ${requestedBy.full_name}` : ''}
          </p>

          {transfer.request_note && (
            <p className="rounded-lg bg-teal-50/50 px-2.5 py-1.5 text-xs text-teal-800">
              Note: {transfer.request_note}
            </p>
          )}

          {transfer.ho_note && (
            <p className="rounded-lg bg-teal-50/50 px-2.5 py-1.5 text-xs text-teal-800">
              HO note: {transfer.ho_note}
            </p>
          )}

          {transfer.status === 'rejected' && transfer.reject_reason && (
            <div className="space-y-1 rounded-lg border border-error/20 bg-error-bg/60 px-2.5 py-1.5 text-xs text-error">
              <p>
                Rejected: {transfer.reject_reason}
                {transfer.reject_hold_days ? ` (${transfer.reject_hold_days}d hold placed)` : ''}
              </p>
              {transfer.reject_doc_path && (
                <button
                  id={`transfer-reject-doc-${transfer.id}`}
                  type="button"
                  onClick={() => void openRejectDoc()}
                  className="inline-flex items-center gap-1 font-semibold underline"
                >
                  <FileText className="size-3" /> View supporting document
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {actions && <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">{actions}</div>}
    </article>
  );
}

/* =====================================================================
   HELPER ACTION RUNNERS
   ===================================================================== */
export function TransferQuickActionButton({
  id,
  label,
  variant = 'primary',
  icon,
  busy,
  onClick,
}: {
  id: string;
  label: string;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  icon?: 'check' | 'send' | 'receive' | 'cancel' | 'return';
  busy?: boolean;
  onClick: () => void;
}) {
  const Icon =
    icon === 'check'
      ? Check
      : icon === 'send'
        ? Send
        : icon === 'receive'
          ? PackageCheck
          : icon === 'cancel'
            ? X
            : icon === 'return'
              ? RotateCcw
              : null;

  return (
    <Button id={id} type="button" size="sm" variant={variant} loading={busy} onClick={onClick}>
      {Icon && <Icon className="size-4" />}
      {label}
    </Button>
  );
}

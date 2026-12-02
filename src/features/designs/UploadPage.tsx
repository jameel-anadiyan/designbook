import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  Gem,
  IndianRupee,
  Keyboard,
  Loader2,
  Plus,
  ScanBarcode,
  Sparkles,
  Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Field, Input, NativeSelect, Textarea } from '@/components/ui/input';
import { Badge, PageHeader } from '@/components/ui/misc';
import { BarcodeScannerDialog } from '@/components/barcode/BarcodeScannerDialog';
import { MediaSlot } from '@/components/media/MediaSlot';
import { VideoSlot } from '@/components/media/VideoSlot';
import {
  ALL_MEDIA_KINDS,
  IMAGE_SLOTS,
  REQUIRED_MEDIA_KINDS,
  type MediaKind,
  type UploadedMedia,
} from '@/components/media/types';
import { useCategories, useOutlets } from '@/features/admin/queries';
import { useAuth } from '@/features/auth/auth-context';
import { formatINR } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { cn, errorMessage } from '@/lib/utils';
import { METAL_TYPES, type MetalType } from './queries';

function useDebounced<T>(value: T, ms = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

const MONEY_RE = /^\d+(\.\d{1,2})?$/;

const uploadSchema = z
  .object({
    outlet_id: z.string().min(1, 'Choose an outlet.'),
    sku: z
      .string()
      .trim()
      .min(1, 'SKU is required.')
      .max(40, 'SKU must be 40 characters or fewer.')
      .transform((s) => s.toUpperCase()),
    barcode: z.string().trim().min(1, 'Barcode is required.').max(64, 'Barcode must be 64 characters or fewer.'),
    category_id: z.string().min(1, 'Choose a category.'),
    metal_type: z.enum(METAL_TYPES, { message: 'Choose a metal type.' }),
    notes: z.string().trim().max(500, 'Notes must be under 500 characters.').optional(),
    mrp: z
      .string()
      .trim()
      .refine((v) => MONEY_RE.test(v) && Number(v) > 0, 'Enter a valid MRP greater than ₹ 0.'),
    confirm_mrp: z.string().trim().min(1, 'Re-enter MRP to confirm.'),
  })
  .refine(
    (v) => MONEY_RE.test(v.mrp) && MONEY_RE.test(v.confirm_mrp) && Number(v.mrp) === Number(v.confirm_mrp),
    {
      path: ['confirm_mrp'],
      message: 'MRP and Confirm MRP do not match.',
    },
  );

type UploadFormValues = z.infer<typeof uploadSchema>;

const STEPS = [
  { n: 1, title: 'Identify', short: 'Identify' },
  { n: 2, title: 'Price', short: 'Price' },
  { n: 3, title: 'Media', short: 'Media' },
  { n: 4, title: 'Review', short: 'Review' },
] as const;

type StepNo = 1 | 2 | 3 | 4;

export function UploadPage() {
  const { profile, outlet: myOutlet } = useAuth();
  const qc = useQueryClient();
  const categoriesQ = useCategories();
  const outletsQ = useOutlets();

  const isStaff = profile?.role === 'super_admin' || profile?.role === 'head_office';

  const activeCategories = useMemo(
    () => (categoriesQ.data ?? []).filter((c) => c.active),
    [categoriesQ.data],
  );
  const activeOutlets = useMemo(
    () => (outletsQ.data ?? []).filter((o) => o.active),
    [outletsQ.data],
  );

  const defaultOutletId = useMemo(() => {
    if (!isStaff) return profile?.outlet_id ?? '';
    const shopFirst = activeOutlets.find((o) => !o.is_head_office);
    return profile?.outlet_id ?? shopFirst?.id ?? activeOutlets[0]?.id ?? '';
  }, [isStaff, profile?.outlet_id, activeOutlets]);

  const [designId, setDesignId] = useState<string>(() => crypto.randomUUID());
  const [step, setStep] = useState<StepNo>(1);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [media, setMedia] = useState<Partial<Record<MediaKind, UploadedMedia>>>({});
  const [busySlots, setBusySlots] = useState<Partial<Record<MediaKind, boolean>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdSku, setCreatedSku] = useState<string | null>(null);

  const barcodeInputRef = useRef<HTMLInputElement | null>(null);

  const form = useForm<UploadFormValues>({
    resolver: zodResolver(uploadSchema),
    mode: 'onChange',
    defaultValues: {
      outlet_id: defaultOutletId,
      sku: '',
      barcode: '',
      category_id: '',
      metal_type: '18K Yellow' as MetalType,
      notes: '',
      mrp: '',
      confirm_mrp: '',
    },
  });

  const watchedOutlet = useWatch({ control: form.control, name: 'outlet_id' });
  const watchedSku = useWatch({ control: form.control, name: 'sku' });
  const watchedBarcode = useWatch({ control: form.control, name: 'barcode' });
  const watchedCategory = useWatch({ control: form.control, name: 'category_id' });
  const watchedMetal = useWatch({ control: form.control, name: 'metal_type' });
  const watchedNotes = useWatch({ control: form.control, name: 'notes' });
  const watchedMrp = useWatch({ control: form.control, name: 'mrp' });
  const watchedConfirmMrp = useWatch({ control: form.control, name: 'confirm_mrp' });

  // Sync default outlet & first category once queries load if still empty
  useEffect(() => {
    if (!watchedOutlet && defaultOutletId) {
      form.setValue('outlet_id', defaultOutletId, { shouldValidate: true });
    }
  }, [watchedOutlet, defaultOutletId, form]);

  useEffect(() => {
    if (!watchedCategory && activeCategories.length > 0) {
      form.setValue('category_id', activeCategories[0].id, { shouldValidate: true });
    }
  }, [watchedCategory, activeCategories, form]);

  const normalizedSku = (watchedSku ?? '').trim().toUpperCase();
  const normalizedBarcode = (watchedBarcode ?? '').trim();

  const debouncedSku = useDebounced(normalizedSku, 350);
  const debouncedBarcode = useDebounced(normalizedBarcode, 350);

  const skuCheckQ = useQuery({
    queryKey: ['sku-exists', debouncedSku],
    enabled: debouncedSku.length > 0,
    staleTime: 15_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('sku_exists', { p_sku: debouncedSku });
      if (error) throw error;
      return Boolean(data);
    },
  });

  const barcodeCheckQ = useQuery({
    queryKey: ['barcode-exists', debouncedBarcode],
    enabled: debouncedBarcode.length > 0,
    staleTime: 15_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('barcode_exists', { p_barcode: debouncedBarcode });
      if (error) throw error;
      return Boolean(data);
    },
  });

  const skuPending = normalizedSku.length > 0 && (normalizedSku !== debouncedSku || skuCheckQ.isFetching);
  const barcodePending =
    normalizedBarcode.length > 0 && (normalizedBarcode !== debouncedBarcode || barcodeCheckQ.isFetching);

  const skuTaken = normalizedSku.length > 0 && normalizedSku === debouncedSku && skuCheckQ.data === true;
  const barcodeTaken =
    normalizedBarcode.length > 0 && normalizedBarcode === debouncedBarcode && barcodeCheckQ.data === true;

  const step1Ready =
    normalizedSku.length >= 1 &&
    normalizedSku.length <= 40 &&
    !skuPending &&
    !skuTaken &&
    normalizedBarcode.length >= 1 &&
    normalizedBarcode.length <= 64 &&
    !barcodePending &&
    !barcodeTaken &&
    Boolean(watchedCategory) &&
    Boolean(watchedMetal) &&
    Boolean(watchedOutlet || defaultOutletId);

  const mrpValid = MONEY_RE.test((watchedMrp ?? '').trim()) && Number(watchedMrp) > 0;
  const confirmValid = MONEY_RE.test((watchedConfirmMrp ?? '').trim());
  const mrpMatches = mrpValid && confirmValid && Number(watchedMrp) === Number(watchedConfirmMrp);
  const mrpMismatchError =
    (watchedConfirmMrp ?? '').trim().length > 0 && !mrpMatches ? 'MRP and Confirm MRP must match exactly.' : null;

  const readyRequiredCount = REQUIRED_MEDIA_KINDS.filter((k) => Boolean(media[k])).length;
  const uploadedTotalCount = ALL_MEDIA_KINDS.filter((k) => Boolean(media[k])).length;
  const activeUploadCount = ALL_MEDIA_KINDS.filter((k) => Boolean(busySlots[k])).length;
  const step3Ready = readyRequiredCount === REQUIRED_MEDIA_KINDS.length && activeUploadCount === 0;

  const selectedCategory = activeCategories.find((c) => c.id === watchedCategory);
  const selectedOutlet =
    activeOutlets.find((o) => o.id === (watchedOutlet || defaultOutletId)) ?? myOutlet ?? null;

  const goNextFromStep1 = async () => {
    const valid = await form.trigger(['outlet_id', 'sku', 'barcode', 'category_id', 'metal_type', 'notes']);
    if (!valid || !step1Ready) return;
    setStep(2);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const goNextFromStep2 = async () => {
    const valid = await form.trigger(['mrp', 'confirm_mrp']);
    if (!valid || !mrpMatches) return;
    setStep(3);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const goNextFromStep3 = () => {
    if (!step3Ready) return;
    setSubmitError(null);
    setStep(4);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleFinalSubmit = form.handleSubmit(async (values) => {
    if (!step3Ready || submitting) return;
    setSubmitting(true);
    setSubmitError(null);

    try {
      const mediaPayload = ALL_MEDIA_KINDS.filter((kind) => Boolean(media[kind])).map((kind) => {
        const item = media[kind]!;
        return {
          kind: item.kind,
          path: item.path,
          mime: item.mime,
          bytes: item.bytes,
          width: item.width ?? null,
          height: item.height ?? null,
          duration_s: item.duration_s ?? null,
        };
      });

      const { error } = await supabase.rpc('create_design', {
        p: {
          id: designId,
          sku: values.sku.trim().toUpperCase(),
          barcode: values.barcode.trim(),
          category_id: values.category_id,
          mrp: Number(Number(values.mrp).toFixed(2)),
          metal_type: values.metal_type,
          title: values.metal_type,
          notes: values.notes?.trim() || null,
          ...(isStaff && values.outlet_id ? { outlet_id: values.outlet_id } : {}),
          media: mediaPayload,
        },
      });

      if (error) throw new Error(error.message);

      await Promise.all([
        qc.invalidateQueries({ queryKey: ['designs'] }),
        qc.invalidateQueries({ queryKey: ['dashboard'] }),
        qc.invalidateQueries({ queryKey: ['sku-exists'] }),
        qc.invalidateQueries({ queryKey: ['barcode-exists'] }),
      ]);

      toast.success('Design uploaded', {
        description: `${values.sku.toUpperCase()} is now live in Design Book.`,
      });
      setCreatedSku(values.sku.toUpperCase());
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setSubmitError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  });

  const resetWizard = () => {
    Object.values(media).forEach((m) => {
      if (m?.previewUrl?.startsWith('blob:')) URL.revokeObjectURL(m.previewUrl);
    });
    setMedia({});
    setBusySlots({});
    setDesignId(crypto.randomUUID());
    setCreatedSku(null);
    setSubmitError(null);
    setStep(1);
    form.reset({
      outlet_id: watchedOutlet || defaultOutletId,
      sku: '',
      barcode: '',
      category_id: watchedCategory || activeCategories[0]?.id || '',
      metal_type: watchedMetal || '18K Yellow',
      notes: '',
      mrp: '',
      confirm_mrp: '',
    });
  };

  if (createdSku) {
    return (
      <div className="mx-auto max-w-xl py-6">
        <div className="card animate-rise p-8 text-center sm:p-10">
          <span className="mx-auto grid size-16 place-items-center rounded-full bg-teal-50 text-teal-600 ring-1 ring-teal-200">
            <CheckCircle2 className="size-8" />
          </span>
          <p className="label-caps mt-5 text-teal-600">Catalogue updated</p>
          <h1 className="mt-1.5 text-3xl sm:text-4xl">Piece uploaded</h1>
          <p className="mt-2 text-ink-soft">
            SKU <strong className="font-semibold text-teal-800">{createdSku}</strong> has been verified and added to{' '}
            <strong className="text-teal-800">{selectedOutlet?.name ?? 'your outlet'}</strong> with age{' '}
            <strong className="text-teal-800">Day 0</strong>.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center">
            <Button id="upload-another-btn" type="button" size="lg" onClick={resetWizard}>
              <Plus /> Upload another piece
            </Button>
            <Button id="upload-go-home-btn" asChild variant="secondary" size="lg">
              <Link to="/">Back to home</Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const { errors } = form.formState;
  const barcodeReg = form.register('barcode');

  return (
    <div className="mx-auto max-w-5xl pb-12">
      <PageHeader
        title="Upload design"
        description="Add one physical piece with SKU, barcode, metal type, MRP, and all 8 media files."
      />

      {/* Stepper */}
      <nav aria-label="Upload progress" className="mb-6 sm:mb-8">
        <ol className="grid grid-cols-4 gap-2 sm:gap-3">
          {STEPS.map((s) => {
            const done = step > s.n;
            const current = step === s.n;
            const canJumpBack = s.n < step;
            return (
              <li key={s.n}>
                <button
                  id={`upload-step-${s.n}`}
                  type="button"
                  disabled={!canJumpBack}
                  onClick={() => canJumpBack && setStep(s.n)}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-2xl border px-3 py-2.5 text-left transition sm:px-4 sm:py-3',
                    current
                      ? 'border-teal-500 bg-teal-50/80 shadow-soft'
                      : done
                        ? 'cursor-pointer border-teal-200 bg-white hover:bg-teal-50/50'
                        : 'cursor-default border-line bg-white opacity-70',
                  )}
                >
                  <span
                    className={cn(
                      'tabular grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold',
                      current
                        ? 'bg-teal-600 text-white'
                        : done
                          ? 'bg-teal-100 text-teal-700'
                          : 'bg-teal-50 text-ink-soft ring-1 ring-line',
                    )}
                  >
                    {done ? <Check className="size-3.5" strokeWidth={2.6} /> : s.n}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-teal-800 sm:text-sm">
                      <span className="sm:hidden">{s.short}</span>
                      <span className="hidden sm:inline">{s.title}</span>
                    </p>
                  </div>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <form onSubmit={handleFinalSubmit} noValidate>
        {/* ==================== STEP 1: IDENTIFY ==================== */}
        {step === 1 && (
          <section className="card animate-rise space-y-6 p-5 sm:p-7" aria-labelledby="step-1-heading">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-4">
              <div>
                <p className="label-caps text-teal-600">Step 1 of 4</p>
                <h2 id="step-1-heading" className="text-2xl">
                  Identify the piece
                </h2>
              </div>
              {!isStaff && myOutlet && (
                <Badge tone="teal">
                  <Building2 /> {myOutlet.name}
                </Badge>
              )}
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              {isStaff && (
                <Field
                  label="Stocking outlet"
                  required
                  error={errors.outlet_id?.message}
                  hint="Piece starts at Day 0 at this outlet."
                  className="sm:col-span-2"
                >
                  {(id) => (
                    <NativeSelect id={id} {...form.register('outlet_id')}>
                      {activeOutlets.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name} ({o.code}){o.is_head_office ? ' · Head Office' : ''}
                        </option>
                      ))}
                    </NativeSelect>
                  )}
                </Field>
              )}

              <Field
                label="SKU"
                required
                error={
                  skuTaken
                    ? 'This SKU already exists in Design Book.'
                    : skuCheckQ.isError
                      ? 'Could not verify SKU uniqueness. Check connection.'
                      : errors.sku?.message
                }
                hint={
                  skuPending ? (
                    <span className="inline-flex items-center gap-1.5 text-ink-soft">
                      <Loader2 className="size-3.5 animate-spin text-teal-600" /> Checking SKU…
                    </span>
                  ) : normalizedSku && !skuTaken && skuCheckQ.isSuccess ? (
                    <span className="inline-flex items-center gap-1 text-ok">
                      <Check className="size-3.5" /> SKU is unique
                    </span>
                  ) : undefined
                }
              >
                  {(id, describedBy) => (
                  <Input
                    id={id}
                    autoCapitalize="characters"
                    autoCorrect="off"
                    spellCheck={false}
                    aria-invalid={Boolean(errors.sku || skuTaken)}
                    aria-describedby={describedBy}
                    value={watchedSku}
                    onChange={(e) =>
                      form.setValue('sku', e.target.value.toUpperCase(), {
                        shouldValidate: true,
                        shouldDirty: true,
                      })
                    }
                  />
                )}
              </Field>

              <Field
                label="Category"
                required
                error={errors.category_id?.message}
                hint={
                  activeCategories.length === 0 && isStaff ? (
                    <span>
                      No active categories yet — add one in{' '}
                      <Link to="/admin/categories" className="font-medium text-teal-600 underline">
                        Categories
                      </Link>
                      .
                    </span>
                  ) : undefined
                }
              >
                {(id, describedBy) => (
                  <NativeSelect
                    id={id}
                    aria-invalid={Boolean(errors.category_id)}
                    aria-describedby={describedBy}
                    {...form.register('category_id')}
                  >
                    {activeCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </Field>

              <div className="sm:col-span-2">
                <span className="label-caps mb-2 block">
                  Metal type <span className="text-teal-600">*</span>
                </span>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5" role="radiogroup" aria-label="Metal type">
                  {METAL_TYPES.map((metal) => {
                    const active = watchedMetal === metal;
                    return (
                      <button
                        key={metal}
                        id={`upload-metal-${metal.replace(/\s+/g, '-').toLowerCase()}`}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() =>
                          form.setValue('metal_type', metal, {
                            shouldValidate: true,
                            shouldDirty: true,
                          })
                        }
                        className={cn(
                          'h-11 rounded-xl border px-3 text-sm font-medium transition',
                          active
                            ? 'border-teal-600 bg-teal-600 text-white shadow-soft'
                            : 'border-line bg-white text-teal-800 hover:bg-teal-50',
                        )}
                      >
                        {metal}
                      </button>
                    );
                  })}
                </div>
                {errors.metal_type && (
                  <p role="alert" className="mt-1.5 text-sm text-error">
                    {errors.metal_type.message}
                  </p>
                )}
              </div>

              <div className="sm:col-span-2">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="label-caps">
                    Barcode <span className="text-teal-600">*</span>
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      id="upload-scan-barcode-btn"
                      type="button"
                      size="sm"
                      onClick={() => setScannerOpen(true)}
                    >
                      <Camera /> Scan with camera
                    </Button>
                    <Button
                      id="upload-manual-barcode-btn"
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => barcodeInputRef.current?.focus()}
                    >
                      <Keyboard /> Type manually
                    </Button>
                  </div>
                </div>

                <div className="relative">
                  <ScanBarcode
                    className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-teal-600"
                    aria-hidden
                  />
                  <Input
                    id="upload-barcode-input"
                    autoCorrect="off"
                    spellCheck={false}
                    className="pl-10 font-medium"
                    aria-invalid={Boolean(errors.barcode || barcodeTaken)}
                    {...barcodeReg}
                    ref={(el) => {
                      barcodeReg.ref(el);
                      barcodeInputRef.current = el;
                    }}
                  />
                </div>

                {barcodeTaken ? (
                  <p role="alert" className="mt-1.5 text-sm text-error">
                    This barcode already exists in Design Book.
                  </p>
                ) : barcodeCheckQ.isError ? (
                  <p role="alert" className="mt-1.5 text-sm text-error">
                    Could not verify barcode uniqueness. Check connection.
                  </p>
                ) : errors.barcode ? (
                  <p role="alert" className="mt-1.5 text-sm text-error">
                    {errors.barcode.message}
                  </p>
                ) : barcodePending ? (
                  <p className="mt-1.5 inline-flex items-center gap-1.5 text-sm text-ink-soft">
                    <Loader2 className="size-3.5 animate-spin text-teal-600" /> Checking barcode…
                  </p>
                ) : normalizedBarcode && barcodeCheckQ.isSuccess ? (
                  <p className="mt-1.5 inline-flex items-center gap-1 text-sm text-ok">
                    <Check className="size-3.5" /> Barcode is unique
                  </p>
                ) : null}
              </div>

              <Field label="Notes (optional)" error={errors.notes?.message} className="sm:col-span-2">
                {(id) => (
                  <Textarea
                    id={id}
                    rows={2}
                    className="min-h-16"
                    {...form.register('notes')}
                  />
                )}
              </Field>
            </div>

            <div className="flex justify-end border-t border-line pt-5">
              <Button
                id="upload-next-step1"
                type="button"
                size="lg"
                disabled={!step1Ready}
                onClick={goNextFromStep1}
              >
                Continue to Price <ArrowRight />
              </Button>
            </div>
          </section>
        )}

        {/* ==================== STEP 2: PRICE ==================== */}
        {step === 2 && (
          <section className="card animate-rise space-y-6 p-5 sm:p-7" aria-labelledby="step-2-heading">
            <div className="border-b border-line pb-4">
              <p className="label-caps text-teal-600">Step 2 of 4</p>
              <h2 id="step-2-heading" className="text-2xl">
                Enter MRP twice
              </h2>
              <p className="mt-1 text-sm text-ink-soft">
                Both entries must match to prevent pricing typos. Copy-paste is disabled on the confirmation field.
              </p>
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <Field
                label="MRP (INR ₹)"
                required
                error={errors.mrp?.message}
                hint={mrpValid ? `Formatted: ${formatINR(Number(watchedMrp), true)}` : 'Enter amount in ₹ (up to 2 decimals).'}
              >
                {(id, describedBy) => (
                  <div className="relative">
                    <IndianRupee
                      className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-teal-600"
                      aria-hidden
                    />
                    <Input
                      id={id}
                      inputMode="decimal"
                      autoComplete="off"
                      className="tabular pl-9 text-lg font-medium"
                      aria-invalid={Boolean(errors.mrp)}
                      aria-describedby={describedBy}
                      {...form.register('mrp')}
                    />
                  </div>
                )}
              </Field>

              <Field
                label="Confirm MRP (INR ₹)"
                required
                error={mrpMismatchError ?? errors.confirm_mrp?.message}
                hint={
                  mrpMatches ? (
                    <span className="inline-flex items-center gap-1 text-ok">
                      <Check className="size-3.5" /> Matches {formatINR(Number(watchedMrp), true)}
                    </span>
                  ) : (
                    'Type the exact same MRP manually (paste disabled).'
                  )
                }
              >
                {(id, describedBy) => (
                  <div className="relative">
                    <IndianRupee
                      className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-teal-600"
                      aria-hidden
                    />
                    <Input
                      id={id}
                      inputMode="decimal"
                      autoComplete="off"
                      className="tabular pl-9 text-lg font-medium"
                      aria-invalid={Boolean(mrpMismatchError || errors.confirm_mrp)}
                      aria-describedby={describedBy}
                      onPaste={(e) => e.preventDefault()}
                      onDrop={(e) => e.preventDefault()}
                      {...form.register('confirm_mrp')}
                    />
                  </div>
                )}
              </Field>
            </div>

            {mrpMatches && (
              <div className="flex items-center justify-between rounded-2xl border border-teal-200 bg-teal-50/70 px-5 py-4">
                <div>
                  <p className="label-caps text-teal-600">Confirmed MRP</p>
                  <p className="tabular text-2xl font-bold text-teal-800">
                    {formatINR(Number(watchedMrp), true)}
                  </p>
                </div>
                <Badge tone="ok">
                  <Check /> Verified
                </Badge>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 border-t border-line pt-5">
              <Button id="upload-back-step2" type="button" variant="secondary" onClick={() => setStep(1)}>
                <ArrowLeft /> Back
              </Button>
              <Button id="upload-next-step2" type="button" size="lg" disabled={!mrpMatches} onClick={goNextFromStep2}>
                Continue to Media <ArrowRight />
              </Button>
            </div>
          </section>
        )}

        {/* ==================== STEP 3: MEDIA SLOTS (KEPT MOUNTED SO UPLOADS NEVER DROP) ==================== */}
        <section
          className={cn('space-y-6 animate-rise', step !== 3 && 'hidden')}
          aria-labelledby="step-3-heading"
          aria-hidden={step !== 3 || undefined}
        >
          <div className="card p-5 sm:p-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="label-caps text-teal-600">Step 3 of 4</p>
                <h2 id="step-3-heading" className="text-2xl">
                  Upload photos & video
                </h2>
                <p className="mt-1 text-sm text-ink-soft">
                  Photos are compressed to sharp WebP automatically. Angle 3 is optional.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {activeUploadCount > 0 && (
                  <Badge tone="teal" className="tabular px-3 py-1 text-xs">
                    <Loader2 className="animate-spin" /> Uploading {activeUploadCount}…
                  </Badge>
                )}
                <Badge tone={step3Ready ? 'ok' : 'teal'} className="tabular px-3 py-1 text-sm">
                  <Sparkles /> {readyRequiredCount} / {REQUIRED_MEDIA_KINDS.length} required
                  {media.angle_3 ? ' + Angle 3' : ''}
                </Badge>
              </div>
            </div>

            <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-teal-100">
              <div
                className="h-full rounded-full bg-teal-600 transition-[width] duration-200"
                style={{ width: `${(readyRequiredCount / REQUIRED_MEDIA_KINDS.length) * 100}%` }}
              />
            </div>

            {activeUploadCount > 0 && (
              <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-xs font-medium text-teal-800">
                <Loader2 className="size-4 shrink-0 animate-spin text-teal-600" />
                <span>
                  Uploading {activeUploadCount} file{activeUploadCount === 1 ? '' : 's'} in the background — wait for
                  the loader to finish before reviewing.
                </span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {IMAGE_SLOTS.map((spec) => (
              <MediaSlot
                key={spec.kind}
                idPrefix="upload-slot"
                designId={designId}
                spec={spec}
                value={media[spec.kind] ?? null}
                onChange={(uploaded) => setMedia((prev) => ({ ...prev, [spec.kind]: uploaded }))}
                onClear={
                  !spec.required
                    ? () =>
                        setMedia((prev) => {
                          const copy = { ...prev };
                          delete copy[spec.kind];
                          return copy;
                        })
                    : undefined
                }
                onBusyChange={(busy) =>
                  setBusySlots((prev) => (prev[spec.kind] === busy ? prev : { ...prev, [spec.kind]: busy }))
                }
              />
            ))}

            <VideoSlot
              idPrefix="upload-slot-video"
              designId={designId}
              value={media.video ?? null}
              onChange={(uploaded) => setMedia((prev) => ({ ...prev, video: uploaded }))}
              onBusyChange={(busy) =>
                setBusySlots((prev) => (prev.video === busy ? prev : { ...prev, video: busy }))
              }
            />
          </div>

          <div className="card flex flex-col-reverse gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <Button id="upload-back-step3" type="button" variant="secondary" onClick={() => setStep(2)}>
              <ArrowLeft /> Back to Price
            </Button>
            <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
              {activeUploadCount > 0 ? (
                <span className="inline-flex items-center justify-center gap-1.5 text-xs font-medium text-teal-700 sm:mr-2">
                  <Loader2 className="size-3.5 animate-spin" /> Waiting for upload to finish…
                </span>
              ) : readyRequiredCount < REQUIRED_MEDIA_KINDS.length ? (
                <span className="text-center text-xs text-ink-soft sm:mr-2">
                  {REQUIRED_MEDIA_KINDS.length - readyRequiredCount} required slot
                  {REQUIRED_MEDIA_KINDS.length - readyRequiredCount === 1 ? '' : 's'} remaining
                </span>
              ) : null}
              <Button
                id="upload-next-step3"
                type="button"
                size="lg"
                disabled={!step3Ready}
                loading={activeUploadCount > 0}
                onClick={goNextFromStep3}
              >
                {activeUploadCount > 0 ? 'Uploading media…' : <>Review piece <ArrowRight /></>}
              </Button>
            </div>
          </div>
        </section>

        {/* ==================== STEP 4: REVIEW & SUBMIT ==================== */}
        {step === 4 && (
          <section className="card animate-rise space-y-6 p-5 sm:p-7" aria-labelledby="step-4-heading">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
              <div>
                <p className="label-caps text-teal-600">Step 4 of 4</p>
                <h2 id="step-4-heading" className="text-2xl">
                  Review & publish
                </h2>
                <p className="mt-1 text-sm text-ink-soft">
                  Verify every detail below. All {uploadedTotalCount} uploaded media files are ready.
                </p>
              </div>
              <Badge tone="ok">
                <Gem /> Ready to publish
              </Badge>
            </div>

            {submitting && (
              <div className="flex items-center gap-3 rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm font-medium text-teal-800">
                <Loader2 className="size-5 shrink-0 animate-spin text-teal-600" />
                <span>Saving design to catalogue — please wait…</span>
              </div>
            )}

            {/* Key facts summary */}
            <div className="grid gap-4 rounded-2xl border border-line bg-teal-50/50 p-4 sm:grid-cols-2 lg:grid-cols-4 sm:p-5">
              <div>
                <div className="flex items-center justify-between">
                  <span className="label-caps">SKU</span>
                  <button
                    id="review-edit-identify"
                    type="button"
                    onClick={() => setStep(1)}
                    className="text-xs font-medium text-teal-600 hover:underline"
                  >
                    Edit
                  </button>
                </div>
                <p className="mt-1 text-base font-semibold text-teal-800">{normalizedSku}</p>
              </div>

              <div>
                <span className="label-caps block">Barcode</span>
                <p className="tabular mt-1 break-all text-base font-medium text-teal-800">{normalizedBarcode}</p>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <span className="label-caps">MRP</span>
                  <button
                    id="review-edit-price"
                    type="button"
                    onClick={() => setStep(2)}
                    className="text-xs font-medium text-teal-600 hover:underline"
                  >
                    Edit
                  </button>
                </div>
                <p className="tabular mt-1 text-xl font-bold text-teal-800">
                  {formatINR(Number(watchedMrp), true)}
                </p>
              </div>

              <div>
                <span className="label-caps block">Category · Metal · Outlet</span>
                <p className="mt-1 text-sm font-medium text-teal-800">
                  {selectedCategory?.name ?? '—'} · {watchedMetal} · {selectedOutlet?.name ?? '—'}
                </p>
              </div>

              {watchedNotes?.trim() && (
                <div className="border-t border-line pt-3 sm:col-span-2 lg:col-span-4">
                  <span className="label-caps block">Notes</span>
                  <p className="mt-0.5 text-sm text-ink-soft">{watchedNotes.trim()}</p>
                </div>
              )}
            </div>

            {/* Media gallery preview */}
            <div>
              <div className="mb-3 flex items-center justify-between">
                <span className="label-caps">Uploaded Media ({uploadedTotalCount})</span>
                <button
                  id="review-edit-media"
                  type="button"
                  onClick={() => setStep(3)}
                  className="text-xs font-medium text-teal-600 hover:underline"
                >
                  Edit media
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {IMAGE_SLOTS.filter((spec) => Boolean(media[spec.kind])).map((spec) => {
                  const item = media[spec.kind]!;
                  return (
                    <figure
                      key={spec.kind}
                      className="overflow-hidden rounded-xl border border-line bg-white"
                    >
                      <div className="aspect-square w-full bg-teal-50">
                        <img
                          src={item.previewUrl}
                          alt={spec.label}
                          className="size-full bg-white object-contain"
                        />
                      </div>
                      <figcaption className="truncate border-t border-line px-2.5 py-1.5 text-xs font-medium text-teal-800">
                        {spec.label}
                      </figcaption>
                    </figure>
                  );
                })}

                <figure className="overflow-hidden rounded-xl border border-line bg-white">
                  <div className="aspect-square w-full bg-teal-50">
                    {media.video && (
                      <video
                        src={media.video.previewUrl}
                        controls
                        playsInline
                        preload="metadata"
                        className="size-full bg-teal-50 object-contain"
                      />
                    )}
                  </div>
                  <figcaption className="truncate border-t border-line px-2.5 py-1.5 text-xs font-medium text-teal-800">
                    Video {media.video?.duration_s ? `(${media.video.duration_s}s)` : ''}
                  </figcaption>
                </figure>
              </div>
            </div>

            {submitError && (
              <p role="alert" className="rounded-xl bg-error-bg px-4 py-3 text-sm text-error">
                {submitError}
              </p>
            )}

            <div className="flex flex-col-reverse gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
              <Button
                id="upload-back-step4"
                type="button"
                variant="secondary"
                disabled={submitting}
                onClick={() => setStep(3)}
              >
                <ArrowLeft /> Back to Media
              </Button>
              <Button id="upload-submit-btn" type="submit" size="lg" loading={submitting}>
                <Upload /> Publish design to catalogue
              </Button>
            </div>
          </section>
        )}
      </form>

      <BarcodeScannerDialog
        idPrefix="upload-scanner"
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        onConfirm={(code) => {
          form.setValue('barcode', code, { shouldValidate: true, shouldDirty: true });
        }}
        onManualEntry={() => {
          setTimeout(() => barcodeInputRef.current?.focus(), 60);
        }}
      />
    </div>
  );
}

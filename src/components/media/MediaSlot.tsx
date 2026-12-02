import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { AlertTriangle, Camera, Check, ImagePlus, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/misc';
import { cn, errorMessage } from '@/lib/utils';
import { CropDialog } from './CropDialog';
import { inspectImageFile } from './imageQuality';
import {
  formatBytes,
  uploadDesignImageFast,
  type ImageSlotSpec,
  type UploadedMedia,
} from './types';

type SlotPhase = 'idle' | 'reading' | 'cropping' | 'uploading' | 'saving' | 'error';

export function MediaSlot({
  designId,
  spec,
  value,
  existingPreviewUrl,
  onChange,
  onClear,
  onBusyChange,
  idPrefix = 'slot',
}: {
  designId: string;
  spec: ImageSlotSpec;
  value: UploadedMedia | null;
  existingPreviewUrl?: string;
  onChange: (media: UploadedMedia) => void | Promise<void>;
  onClear?: () => void;
  onBusyChange?: (busy: boolean) => void;
  idPrefix?: string;
}) {
  const camInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [phase, setPhase] = useState<SlotPhase>('idle');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [rawUrl, setRawUrl] = useState<string | null>(null);
  const [rawBlurry, setRawBlurry] = useState(false);
  const [originalBytes, setOriginalBytes] = useState<number | null>(null);
  const [compressedBytes, setCompressedBytes] = useState<number | null>(null);

  const slotId = `${idPrefix}-${spec.kind}`;
  const isBusy = phase === 'reading' || phase === 'cropping' || phase === 'uploading' || phase === 'saving';
  const isLoadingInCard = phase === 'reading' || phase === 'uploading' || phase === 'saving';

  useEffect(() => {
    onBusyChange?.(isBusy);
  }, [isBusy, onBusyChange]);

  const cleanupRaw = () => {
    if (rawUrl) {
      URL.revokeObjectURL(rawUrl);
      setRawUrl(null);
    }
  };

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError(null);
    setOriginalBytes(file.size);
    setPhase('reading');

    try {
      // Allow React to paint the "Reading photo…" loader immediately on mobile
      await new Promise((r) => setTimeout(r, 16));
      const checked = await inspectImageFile(file);
      cleanupRaw();
      setRawUrl(checked.objectUrl);
      setRawBlurry(checked.blurry);
      setPhase('cropping');
    } catch (err) {
      setPhase('error');
      setError(errorMessage(err));
    }
  };

  const handleCropped = async ({ blob, width, height }: { blob: Blob; width: number; height: number }) => {
    const blurryFlag = rawBlurry;
    cleanupRaw();
    setCompressedBytes(blob.size);
    setPhase('uploading');
    setProgress(8);
    setError(null);

    const objectId = crypto.randomUUID();
    const storagePath = `${designId}/${spec.kind}/${objectId}.webp`;

    try {
      await uploadDesignImageFast({
        file: blob,
        path: storagePath,
        contentType: 'image/webp',
        onProgress: setProgress,
      });

      if (value?.previewUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(value.previewUrl);
      }
      const previewUrl = URL.createObjectURL(blob);

      setPhase('saving');
      await onChange({
        kind: spec.kind,
        path: storagePath,
        previewUrl,
        mime: 'image/webp',
        bytes: blob.size,
        width,
        height,
        blurry: blurryFlag,
      });
      setPhase('idle');
    } catch (err) {
      setPhase('error');
      setError(errorMessage(err));
    }
  };

  const displayPreview = value?.previewUrl || existingPreviewUrl;

  return (
    <div
      id={`${slotId}-card`}
      aria-busy={isBusy || undefined}
      className={cn(
        'card flex flex-col overflow-hidden transition',
        (value || existingPreviewUrl) && !isLoadingInCard ? 'border-teal-300' : '',
        isLoadingInCard ? 'border-teal-500 ring-2 ring-teal-100' : '',
        phase === 'error' ? 'border-error/50' : '',
      )}
    >
      <input
        ref={camInputRef}
        id={`${slotId}-camera-input`}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={handleFile}
        disabled={isBusy}
      />
      <input
        ref={fileInputRef}
        id={`${slotId}-gallery-input`}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/*"
        className="sr-only"
        onChange={handleFile}
        disabled={isBusy}
      />

      {/* Header bar with slot label & live status badge */}
      <div className="flex items-center justify-between gap-2 border-b border-line bg-teal-50/40 px-3.5 py-2.5">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-teal-800">{spec.label}</p>
          <p className="truncate text-xs text-ink-soft">{spec.hint}</p>
        </div>

        {phase === 'reading' ? (
          <Badge tone="teal">
            <Loader2 className="animate-spin" /> Loading…
          </Badge>
        ) : phase === 'cropping' ? (
          <Badge tone="teal">Cropping</Badge>
        ) : phase === 'uploading' ? (
          <Badge tone="teal" className="tabular">
            <Loader2 className="animate-spin" /> {progress}%
          </Badge>
        ) : phase === 'saving' ? (
          <Badge tone="teal">
            <Loader2 className="animate-spin" /> Saving…
          </Badge>
        ) : value ? (
          <Badge tone="ok">
            <Check /> Uploaded
          </Badge>
        ) : existingPreviewUrl ? (
          <Badge tone="teal">Current</Badge>
        ) : phase === 'error' ? (
          <Badge tone="error">Retry</Badge>
        ) : spec.required ? (
          <Badge tone="outline">Required</Badge>
        ) : (
          <Badge tone="outline">Optional</Badge>
        )}
      </div>

      {/* Preview / Loader / Action body */}
      <div className="relative flex flex-1 flex-col justify-between p-3.5">
        {isLoadingInCard ? (
          <div className="flex aspect-square w-full flex-col items-center justify-center gap-3 rounded-xl border border-teal-200 bg-teal-50/70 p-4 text-center">
            <Loader2 className="size-8 animate-spin text-teal-600" />
            {phase === 'reading' && (
              <>
                <p className="text-sm font-semibold text-teal-800">Reading photo…</p>
                <p className="text-xs text-ink-soft">Checking clarity & preparing crop</p>
              </>
            )}
            {phase === 'uploading' && (
              <>
                <div className="h-2 w-full max-w-[11rem] overflow-hidden rounded-full bg-teal-100">
                  <div
                    className="h-full rounded-full bg-teal-600 transition-[width] duration-150"
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <p className="tabular text-sm font-semibold text-teal-800">
                  Uploading WebP · {progress}%
                </p>
                {compressedBytes !== null && (
                  <p className="tabular text-xs text-ink-soft">
                    {originalBytes ? `${formatBytes(originalBytes)} → ` : ''}
                    <strong className="text-teal-700">{formatBytes(compressedBytes)} WebP</strong>
                  </p>
                )}
              </>
            )}
            {phase === 'saving' && (
              <p className="text-sm font-semibold text-teal-800">Saving photo…</p>
            )}
          </div>
        ) : displayPreview ? (
          <div className="space-y-3">
            <div className="relative aspect-square w-full overflow-hidden rounded-xl border border-line bg-teal-50">
              <img
                src={displayPreview}
                alt={spec.label}
                className="size-full bg-white object-contain"
              />
              {value?.blurry && (
                <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-hold-bg/95 px-2.5 py-0.5 text-[11px] font-medium text-hold shadow-soft">
                  <AlertTriangle className="size-3" /> Soft focus
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="tabular text-xs font-medium text-teal-700">
                {value
                  ? `${originalBytes && originalBytes > value.bytes ? `${formatBytes(originalBytes)} → ` : ''}${formatBytes(value.bytes)} WebP`
                  : 'Saved photo'}
              </span>
              <div className="flex gap-1.5">
                <button
                  id={`${slotId}-retake`}
                  type="button"
                  disabled={isBusy}
                  onClick={() => camInputRef.current?.click()}
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-line bg-white px-2.5 text-xs font-medium text-teal-700 transition hover:bg-teal-50"
                >
                  <Camera className="size-3.5" /> Camera
                </button>
                <button
                  id={`${slotId}-replace`}
                  type="button"
                  disabled={isBusy}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-line bg-white px-2.5 text-xs font-medium text-teal-700 transition hover:bg-teal-50"
                >
                  <RefreshCw className="size-3.5" /> Replace
                </button>
                {!spec.required && value && onClear && (
                  <button
                    id={`${slotId}-clear`}
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      if (value.previewUrl.startsWith('blob:')) URL.revokeObjectURL(value.previewUrl);
                      onClear();
                    }}
                    title="Remove optional photo"
                    className="inline-flex h-9 items-center justify-center rounded-lg border border-line bg-white px-2 text-ink-soft transition hover:bg-error-bg hover:text-error"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex aspect-square w-full flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-teal-200 bg-teal-50/40 p-4 text-center">
            <span className="grid size-11 place-items-center rounded-full bg-white text-teal-600 shadow-soft ring-1 ring-line">
              <ImagePlus className="size-5" />
            </span>
            <p className="text-xs text-ink-soft">
              {spec.required ? 'Auto-compressed to crisp WebP' : 'Optional extra angle · WebP'}
            </p>
            <div className="mt-1 grid w-full grid-cols-2 gap-2">
              <button
                id={`${slotId}-camera-btn`}
                type="button"
                disabled={isBusy}
                onClick={() => camInputRef.current?.click()}
                className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3 text-xs font-medium text-white shadow-soft transition hover:bg-teal-700"
              >
                <Camera className="size-4" /> Camera
              </button>
              <button
                id={`${slotId}-gallery-btn`}
                type="button"
                disabled={isBusy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-teal-200 bg-white px-3 text-xs font-medium text-teal-700 transition hover:bg-teal-50"
              >
                <ImagePlus className="size-4" /> Gallery
              </button>
            </div>
          </div>
        )}

        {error && (
          <p role="alert" className="mt-2.5 rounded-xl bg-error-bg px-3 py-2 text-xs leading-relaxed text-error">
            {error}
          </p>
        )}
      </div>

      <CropDialog
        idPrefix={`${slotId}-crop`}
        open={phase === 'cropping'}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            cleanupRaw();
            setPhase('idle');
          }
        }}
        imageSrc={rawUrl}
        slotLabel={spec.label}
        lockSquare={spec.lockSquare}
        blurry={rawBlurry}
        onCropped={handleCropped}
      />
    </div>
  );
}

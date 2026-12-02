import { useRef, useState, type ChangeEvent } from 'react';
import { AlertTriangle, Camera, Check, ImagePlus, Loader2, RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/misc';
import { cn, errorMessage } from '@/lib/utils';
import { CropDialog } from './CropDialog';
import { inspectImageFile } from './imageQuality';
import { formatBytes, uploadDesignMediaResumable, type ImageSlotSpec, type UploadedMedia } from './types';

type SlotPhase = 'idle' | 'cropping' | 'uploading' | 'error';

export function MediaSlot({
  designId,
  spec,
  value,
  onChange,
  idPrefix = 'slot',
}: {
  designId: string;
  spec: ImageSlotSpec;
  value: UploadedMedia | null;
  onChange: (media: UploadedMedia) => void;
  idPrefix?: string;
}) {
  const camInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [phase, setPhase] = useState<SlotPhase>('idle');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [rawUrl, setRawUrl] = useState<string | null>(null);
  const [rawBlurry, setRawBlurry] = useState(false);

  const slotId = `${idPrefix}-${spec.kind}`;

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
    try {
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
    setPhase('uploading');
    setProgress(5);
    setError(null);

    const objectId = crypto.randomUUID();
    const storagePath = `${designId}/${spec.kind}/${objectId}.webp`;

    try {
      await uploadDesignMediaResumable({
        file: blob,
        path: storagePath,
        contentType: 'image/webp',
        onProgress: setProgress,
      });

      if (value?.previewUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(value.previewUrl);
      }
      const previewUrl = URL.createObjectURL(blob);

      onChange({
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

  const isUploading = phase === 'uploading';
  const isCropping = phase === 'cropping';

  return (
    <div
      id={`${slotId}-card`}
      className={cn(
        'card flex flex-col overflow-hidden transition',
        value && !isUploading ? 'border-teal-300' : '',
        phase === 'error' ? 'border-error/50' : '',
      )}
    >
      {/* Hidden file inputs: camera capture & gallery picker */}
      <input
        ref={camInputRef}
        id={`${slotId}-camera-input`}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={handleFile}
        disabled={isUploading}
      />
      <input
        ref={fileInputRef}
        id={`${slotId}-gallery-input`}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        onChange={handleFile}
        disabled={isUploading}
      />

      {/* Header bar with slot label & live status badge */}
      <div className="flex items-center justify-between gap-2 border-b border-line bg-teal-50/40 px-3.5 py-2.5">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-teal-800">{spec.label}</p>
          <p className="truncate text-xs text-ink-soft">{spec.hint}</p>
        </div>
        {isUploading ? (
          <Badge tone="teal" className="tabular">
            <Loader2 className="animate-spin" /> {progress}%
          </Badge>
        ) : isCropping ? (
          <Badge tone="teal">Cropping</Badge>
        ) : value ? (
          <Badge tone="ok">
            <Check /> Ready
          </Badge>
        ) : phase === 'error' ? (
          <Badge tone="error">Retry</Badge>
        ) : (
          <Badge tone="outline">Empty</Badge>
        )}
      </div>

      {/* Preview / Action body */}
      <div className="relative flex flex-1 flex-col justify-between p-3.5">
        {value && !isUploading ? (
          <div className="space-y-3">
            <div className="relative aspect-square w-full overflow-hidden rounded-xl border border-line bg-teal-50">
              <img
                src={value.previewUrl}
                alt={spec.label}
                className="size-full object-contain bg-white"
              />
              {value.blurry && (
                <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-hold-bg/95 px-2.5 py-0.5 text-[11px] font-medium text-hold shadow-soft">
                  <AlertTriangle className="size-3" /> Soft focus
                </span>
              )}
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="tabular text-xs text-ink-soft">
                {value.width}×{value.height} · {formatBytes(value.bytes)}
              </span>
              <div className="flex gap-1.5">
                <button
                  id={`${slotId}-retake`}
                  type="button"
                  onClick={() => camInputRef.current?.click()}
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-line bg-white px-2.5 text-xs font-medium text-teal-700 transition hover:bg-teal-50"
                >
                  <Camera className="size-3.5" /> Camera
                </button>
                <button
                  id={`${slotId}-replace`}
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-line bg-white px-2.5 text-xs font-medium text-teal-700 transition hover:bg-teal-50"
                >
                  <RefreshCw className="size-3.5" /> Replace
                </button>
              </div>
            </div>
          </div>
        ) : isUploading ? (
          <div className="flex aspect-square w-full flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-teal-200 bg-teal-50/50 p-4 text-center">
            <Loader2 className="size-7 animate-spin text-teal-600" />
            <div className="w-full max-w-[10rem] overflow-hidden rounded-full bg-teal-100 h-1.5">
              <div
                className="h-full rounded-full bg-teal-600 transition-[width] duration-150"
                style={{ width: `${progress}%` }}
              />
            </div>
            <p className="tabular text-xs font-medium text-teal-700">Uploading WebP · {progress}%</p>
          </div>
        ) : (
          <div className="flex aspect-square w-full flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-teal-200 bg-teal-50/40 p-4 text-center">
            <span className="grid size-11 place-items-center rounded-full bg-white text-teal-600 shadow-soft ring-1 ring-line">
              <ImagePlus className="size-5" />
            </span>
            <p className="text-xs text-ink-soft">Min 1,000 px shortest side · WebP auto-compressed</p>
            <div className="mt-1 grid w-full grid-cols-2 gap-2">
              <button
                id={`${slotId}-camera-btn`}
                type="button"
                onClick={() => camInputRef.current?.click()}
                className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3 text-xs font-medium text-white shadow-soft transition hover:bg-teal-700"
              >
                <Camera className="size-4" /> Camera
              </button>
              <button
                id={`${slotId}-gallery-btn`}
                type="button"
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
        open={isCropping}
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

import { useCallback, useState } from 'react';
import Cropper, { type Area } from 'react-easy-crop';
import { AlertTriangle, Check, RotateCw, ZoomIn } from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { renderCroppedWebP } from './imageQuality';

const BARCODE_ASPECTS = [
  { label: 'Tag 3:2', value: 3 / 2 },
  { label: 'Wide 2:1', value: 2 / 1 },
  { label: '4:3', value: 4 / 3 },
  { label: 'Square 1:1', value: 1 },
] as const;

export function CropDialog({
  open,
  onOpenChange,
  imageSrc,
  slotLabel,
  lockSquare,
  blurry,
  onCropped,
  idPrefix = 'crop',
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  imageSrc: string | null;
  slotLabel: string;
  /** true = locked 1:1 (jewellery angles); false = aspect presets for barcode tags */
  lockSquare: boolean;
  blurry?: boolean;
  onCropped: (result: { blob: Blob; width: number; height: number }) => void;
  idPrefix?: string;
}) {
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [aspect, setAspect] = useState<number>(lockSquare ? 1 : 3 / 2);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const activeAspect = lockSquare ? 1 : aspect;

  const onCropComplete = useCallback((_area: Area, areaPixels: Area) => {
    setCroppedAreaPixels(areaPixels);
  }, []);

  const handleSave = async () => {
    if (!imageSrc || !croppedAreaPixels || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await renderCroppedWebP(imageSrc, croppedAreaPixels, rotation, lockSquare);
      onCropped(res);
      onOpenChange(false);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not crop image.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      id={`${idPrefix}-dialog`}
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
      title={`Crop · ${slotLabel}`}
      description={
        lockSquare
          ? 'Pinch or drag to frame the jewellery cleanly in a 1 : 1 square.'
          : 'Frame the barcode tag clearly so every digit and bar stays sharp.'
      }
      className="sm:w-[min(38rem,calc(100vw-2rem))]"
      footer={
        <>
          <Button
            id={`${idPrefix}-cancel`}
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button id={`${idPrefix}-apply`} type="button" loading={busy} onClick={handleSave}>
            <Check /> Crop & upload
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {blurry && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-xl bg-hold-bg px-3.5 py-2.5 text-xs leading-relaxed text-hold"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <span>
              This photo looks slightly soft or low-contrast. Double-check focus so other outlets don't flag it as
              unclear, or retake in brighter light.
            </span>
          </div>
        )}

        <div className="relative h-72 w-full overflow-hidden rounded-2xl border border-teal-200 bg-teal-50 sm:h-80">
          {imageSrc && (
            <Cropper
              image={imageSrc}
              crop={crop}
              zoom={zoom}
              rotation={rotation}
              aspect={activeAspect}
              onCropChange={setCrop}
              onZoomChange={setZoom}
              onRotationChange={setRotation}
              onCropComplete={onCropComplete}
              showGrid
              style={{
                containerStyle: { background: '#f4fafa' },
                cropAreaStyle: {
                  border: '2px solid #017480',
                  boxShadow: '0 0 0 9999em rgba(255, 255, 255, 0.78)',
                  color: 'rgba(1, 116, 128, 0.35)',
                },
              }}
            />
          )}
        </div>

        {!lockSquare && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Aspect ratio">
            <span className="label-caps mr-1.5">Frame</span>
            {BARCODE_ASPECTS.map((preset) => (
              <button
                key={preset.label}
                id={`${idPrefix}-aspect-${preset.label.replace(/[^a-z0-9]/gi, '').toLowerCase()}`}
                type="button"
                onClick={() => setAspect(preset.value)}
                className={cn(
                  'h-9 rounded-lg border px-3 text-xs font-medium transition',
                  Math.abs(activeAspect - preset.value) < 0.01
                    ? 'border-teal-600 bg-teal-600 text-white'
                    : 'border-line bg-white text-teal-800 hover:bg-teal-50',
                )}
              >
                {preset.label}
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-col gap-3 rounded-xl border border-line bg-teal-50/50 p-3 sm:flex-row sm:items-center">
          <div className="flex flex-1 items-center gap-2.5">
            <ZoomIn className="size-4 shrink-0 text-teal-600" aria-hidden />
            <label htmlFor={`${idPrefix}-zoom`} className="sr-only">
              Zoom
            </label>
            <input
              id={`${idPrefix}-zoom`}
              type="range"
              min={1}
              max={3}
              step={0.02}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="h-2 w-full cursor-pointer accent-teal-600"
            />
            <span className="tabular w-11 text-right text-xs font-medium text-ink-soft">{zoom.toFixed(1)}×</span>
          </div>

          <Button
            id={`${idPrefix}-rotate`}
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setRotation((r) => (r + 90) % 360)}
          >
            <RotateCw /> Rotate 90°
          </Button>
        </div>

        {err && (
          <p role="alert" className="rounded-xl bg-error-bg px-3 py-2 text-sm text-error">
            {err}
          </p>
        )}
      </div>
    </Dialog>
  );
}

import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import type * as tus from 'tus-js-client';
import { Check, Film, Loader2, RefreshCw, Video, X } from 'lucide-react';
import { Badge } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { cn, errorMessage } from '@/lib/utils';
import { formatBytes, uploadDesignMediaResumable, type UploadedMedia } from './types';

const MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB
const MAX_VIDEO_SECONDS = 30;

type VideoPhase = 'idle' | 'reading' | 'uploading' | 'saving' | 'error';

function readVideoMetadata(file: File): Promise<{
  objectUrl: string;
  duration: number;
  width: number;
  height: number;
}> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const vid = document.createElement('video');
    vid.preload = 'metadata';
    vid.muted = true;
    vid.playsInline = true;

    const cleanup = () => {
      vid.removeAttribute('src');
      vid.load();
    };

    vid.onloadedmetadata = () => {
      const duration = vid.duration;
      const width = vid.videoWidth || 0;
      const height = vid.videoHeight || 0;
      cleanup();
      if (!Number.isFinite(duration) || duration <= 0) {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Could not read video duration. Please use an MP4 or MOV clip.'));
        return;
      }
      resolve({ objectUrl, duration, width, height });
    };

    vid.onerror = () => {
      cleanup();
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Unsupported video format. Choose an MP4 or MOV video.'));
    };

    vid.src = objectUrl;
  });
}

export function VideoSlot({
  designId,
  value,
  existingPreviewUrl,
  onChange,
  onBusyChange,
  idPrefix = 'slot-video',
}: {
  designId: string;
  value: UploadedMedia | null;
  existingPreviewUrl?: string;
  onChange: (media: UploadedMedia) => void | Promise<void>;
  onBusyChange?: (busy: boolean) => void;
  idPrefix?: string;
}) {
  const camRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const tusRef = useRef<tus.Upload | null>(null);

  const [phase, setPhase] = useState<VideoPhase>('idle');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const isBusy = phase === 'reading' || phase === 'uploading' || phase === 'saving';

  useEffect(() => {
    onBusyChange?.(isBusy);
  }, [isBusy, onBusyChange]);

  const normalizeMime = (file: File): { mime: string; ext: string } => {
    const lower = file.name.toLowerCase();
    if (file.type === 'video/quicktime' || lower.endsWith('.mov')) {
      return { mime: 'video/quicktime', ext: 'mov' };
    }
    return { mime: 'video/mp4', ext: 'mp4' };
  };

  const handleSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError(null);
    const isAllowed =
      file.type === 'video/mp4' ||
      file.type === 'video/quicktime' ||
      /\.(mp4|mov)$/i.test(file.name);

    if (!isAllowed) {
      setPhase('error');
      setError('Only MP4 or MOV videos are supported.');
      return;
    }
    if (file.size > MAX_VIDEO_BYTES) {
      setPhase('error');
      setError(`Video is ${formatBytes(file.size)} — maximum file size is 50 MB.`);
      return;
    }

    setPhase('reading');
    let meta: Awaited<ReturnType<typeof readVideoMetadata>>;
    try {
      await new Promise((r) => setTimeout(r, 16));
      meta = await readVideoMetadata(file);
    } catch (err) {
      setPhase('error');
      setError(errorMessage(err));
      return;
    }

    if (meta.duration > MAX_VIDEO_SECONDS + 0.4) {
      URL.revokeObjectURL(meta.objectUrl);
      setPhase('error');
      setError(`Video is ${Math.ceil(meta.duration)}s long — maximum length is ${MAX_VIDEO_SECONDS} seconds.`);
      return;
    }

    const { mime, ext } = normalizeMime(file);
    const storagePath = `${designId}/video/${crypto.randomUUID()}.${ext}`;

    setPhase('uploading');
    setProgress(4);

    try {
      await uploadDesignMediaResumable({
        file,
        path: storagePath,
        contentType: mime,
        onProgress: setProgress,
        onTusInstance: (inst) => {
          tusRef.current = inst;
        },
      });

      if (value?.previewUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(value.previewUrl);
      }

      setPhase('saving');
      await onChange({
        kind: 'video',
        path: storagePath,
        previewUrl: meta.objectUrl,
        mime,
        bytes: file.size,
        width: meta.width || undefined,
        height: meta.height || undefined,
        duration_s: Number(meta.duration.toFixed(1)),
      });
      setPhase('idle');
    } catch (err) {
      URL.revokeObjectURL(meta.objectUrl);
      if (err instanceof Error && /abort/i.test(err.message)) {
        setPhase('idle');
      } else {
        setPhase('error');
        setError(errorMessage(err));
      }
    }
  };

  const cancelUpload = async () => {
    if (tusRef.current) {
      await tusRef.current.abort(true).catch(() => {});
      tusRef.current = null;
    }
    setPhase('idle');
    setProgress(0);
  };

  const displayPreview = value?.previewUrl || existingPreviewUrl;

  return (
    <div
      id={`${idPrefix}-card`}
      aria-busy={isBusy || undefined}
      className={cn(
        'card flex flex-col overflow-hidden transition',
        (value || existingPreviewUrl) && !isBusy ? 'border-teal-300' : '',
        isBusy ? 'border-teal-500 ring-2 ring-teal-100' : '',
        phase === 'error' ? 'border-error/50' : '',
      )}
    >
      <input
        ref={camRef}
        id={`${idPrefix}-camera-input`}
        type="file"
        accept="video/mp4,video/quicktime"
        capture="environment"
        className="sr-only"
        onChange={handleSelect}
        disabled={isBusy}
      />
      <input
        ref={fileRef}
        id={`${idPrefix}-file-input`}
        type="file"
        accept="video/mp4,video/quicktime,.mp4,.mov"
        className="sr-only"
        onChange={handleSelect}
        disabled={isBusy}
      />

      <div className="flex items-center justify-between gap-2 border-b border-line bg-teal-50/40 px-3.5 py-2.5">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-teal-800">Video</p>
          <p className="truncate text-xs text-ink-soft">MP4 or MOV · max 30s, 50 MB</p>
        </div>
        {phase === 'reading' ? (
          <Badge tone="teal">
            <Loader2 className="animate-spin" /> Checking…
          </Badge>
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
        ) : (
          <Badge tone="outline">Required</Badge>
        )}
      </div>

      <div className="relative flex flex-1 flex-col justify-between p-3.5">
        {isBusy ? (
          <div className="flex aspect-square w-full flex-col items-center justify-center gap-3 rounded-xl border border-teal-200 bg-teal-50/70 p-4 text-center">
            <Loader2 className="size-8 animate-spin text-teal-600" />
            {phase === 'reading' && (
              <p className="text-sm font-semibold text-teal-800">Checking video duration…</p>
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
                  Uploading video · {progress}%
                </p>
                <Button id={`${idPrefix}-cancel`} type="button" variant="secondary" size="sm" onClick={cancelUpload}>
                  <X /> Cancel
                </Button>
              </>
            )}
            {phase === 'saving' && (
              <p className="text-sm font-semibold text-teal-800">Saving video…</p>
            )}
          </div>
        ) : displayPreview ? (
          <div className="space-y-3">
            <div className="relative aspect-square w-full overflow-hidden rounded-xl border border-line bg-teal-50">
              <video
                id={`${idPrefix}-preview`}
                src={displayPreview}
                controls
                playsInline
                preload="metadata"
                className="size-full bg-teal-50 object-contain"
              />
              {value?.duration_s !== undefined && (
                <span className="tabular pointer-events-none absolute right-2 top-2 rounded-full border border-teal-200 bg-white/95 px-2.5 py-0.5 text-xs font-medium text-teal-700 shadow-soft">
                  {value.duration_s}s
                </span>
              )}
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="tabular text-xs font-medium text-teal-700">
                {value
                  ? `${value.duration_s ? `${value.duration_s}s · ` : ''}${formatBytes(value.bytes)}`
                  : 'Saved video'}
              </span>
              <div className="flex gap-1.5">
                <button
                  id={`${idPrefix}-record-again`}
                  type="button"
                  onClick={() => camRef.current?.click()}
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-line bg-white px-2.5 text-xs font-medium text-teal-700 transition hover:bg-teal-50"
                >
                  <Video className="size-3.5" /> Record
                </button>
                <button
                  id={`${idPrefix}-replace`}
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex h-9 items-center gap-1 rounded-lg border border-line bg-white px-2.5 text-xs font-medium text-teal-700 transition hover:bg-teal-50"
                >
                  <RefreshCw className="size-3.5" /> Replace
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex aspect-square w-full flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-teal-200 bg-teal-50/40 p-4 text-center">
            <span className="grid size-11 place-items-center rounded-full bg-white text-teal-600 shadow-soft ring-1 ring-line">
              <Film className="size-5" />
            </span>
            <p className="text-xs text-ink-soft">Up to 30 seconds · resumable upload</p>
            <div className="mt-1 grid w-full grid-cols-2 gap-2">
              <button
                id={`${idPrefix}-record-btn`}
                type="button"
                onClick={() => camRef.current?.click()}
                className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3 text-xs font-medium text-white shadow-soft transition hover:bg-teal-700"
              >
                <Video className="size-4" /> Record
              </button>
              <button
                id={`${idPrefix}-choose-btn`}
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-teal-200 bg-white px-3 text-xs font-medium text-teal-700 transition hover:bg-teal-50"
              >
                <Film className="size-4" /> Choose file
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
    </div>
  );
}

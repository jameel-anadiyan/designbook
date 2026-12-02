import { useRef, useState, type ChangeEvent } from 'react';
import type * as tus from 'tus-js-client';
import { Check, Film, Loader2, RefreshCw, Video, X } from 'lucide-react';
import { Badge } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { cn, errorMessage } from '@/lib/utils';
import { formatBytes, uploadDesignMediaResumable, type UploadedMedia } from './types';

const MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB
const MAX_VIDEO_SECONDS = 30;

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
  onChange,
  idPrefix = 'slot-video',
}: {
  designId: string;
  value: UploadedMedia | null;
  onChange: (media: UploadedMedia) => void;
  idPrefix?: string;
}) {
  const camRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const tusRef = useRef<tus.Upload | null>(null);

  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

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
      setError('Only MP4 or MOV videos are supported.');
      return;
    }
    if (file.size > MAX_VIDEO_BYTES) {
      setError(`Video is ${formatBytes(file.size)} — maximum file size is 50 MB.`);
      return;
    }

    let meta: Awaited<ReturnType<typeof readVideoMetadata>>;
    try {
      meta = await readVideoMetadata(file);
    } catch (err) {
      setError(errorMessage(err));
      return;
    }

    if (meta.duration > MAX_VIDEO_SECONDS + 0.4) {
      URL.revokeObjectURL(meta.objectUrl);
      setError(`Video is ${Math.ceil(meta.duration)}s long — maximum length is ${MAX_VIDEO_SECONDS} seconds.`);
      return;
    }

    const { mime, ext } = normalizeMime(file);
    const storagePath = `${designId}/video/${crypto.randomUUID()}.${ext}`;

    setUploading(true);
    setProgress(2);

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

      onChange({
        kind: 'video',
        path: storagePath,
        previewUrl: meta.objectUrl,
        mime,
        bytes: file.size,
        width: meta.width || undefined,
        height: meta.height || undefined,
        duration_s: Number(meta.duration.toFixed(1)),
      });
    } catch (err) {
      URL.revokeObjectURL(meta.objectUrl);
      if (!(err instanceof Error && /abort/i.test(err.message))) {
        setError(errorMessage(err));
      }
    } finally {
      setUploading(false);
    }
  };

  const cancelUpload = async () => {
    if (tusRef.current) {
      await tusRef.current.abort(true).catch(() => {});
      tusRef.current = null;
    }
    setUploading(false);
    setProgress(0);
  };

  return (
    <div
      id={`${idPrefix}-card`}
      className={cn(
        'card flex flex-col overflow-hidden transition',
        value && !uploading ? 'border-teal-300' : '',
        error ? 'border-error/50' : '',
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
        disabled={uploading}
      />
      <input
        ref={fileRef}
        id={`${idPrefix}-file-input`}
        type="file"
        accept="video/mp4,video/quicktime,.mp4,.mov"
        className="sr-only"
        onChange={handleSelect}
        disabled={uploading}
      />

      <div className="flex items-center justify-between gap-2 border-b border-line bg-teal-50/40 px-3.5 py-2.5">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-teal-800">360° / Sparkle video</p>
          <p className="truncate text-xs text-ink-soft">MP4 or MOV · max 30s, 50 MB</p>
        </div>
        {uploading ? (
          <Badge tone="teal" className="tabular">
            <Loader2 className="animate-spin" /> {progress}%
          </Badge>
        ) : value ? (
          <Badge tone="ok">
            <Check /> Ready
          </Badge>
        ) : error ? (
          <Badge tone="error">Retry</Badge>
        ) : (
          <Badge tone="outline">Empty</Badge>
        )}
      </div>

      <div className="relative flex flex-1 flex-col justify-between p-3.5">
        {value && !uploading ? (
          <div className="space-y-3">
            <div className="relative aspect-square w-full overflow-hidden rounded-xl border border-line bg-teal-50">
              <video
                id={`${idPrefix}-preview`}
                src={value.previewUrl}
                controls
                playsInline
                preload="metadata"
                className="size-full bg-teal-50 object-contain"
              />
              {value.duration_s !== undefined && (
                <span className="tabular pointer-events-none absolute right-2 top-2 rounded-full border border-teal-200 bg-white/95 px-2.5 py-0.5 text-xs font-medium text-teal-700 shadow-soft">
                  {value.duration_s}s
                </span>
              )}
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="tabular text-xs text-ink-soft">
                {value.duration_s ? `${value.duration_s}s · ` : ''}
                {formatBytes(value.bytes)}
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
        ) : uploading ? (
          <div className="flex aspect-square w-full flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-teal-200 bg-teal-50/50 p-4 text-center">
            <Loader2 className="size-7 animate-spin text-teal-600" />
            <div className="h-1.5 w-full max-w-[11rem] overflow-hidden rounded-full bg-teal-100">
              <div
                className="h-full rounded-full bg-teal-600 transition-[width] duration-150"
                style={{ width: `${progress}%` }}
              />
            </div>
            <p className="tabular text-xs font-medium text-teal-700">Resumable upload · {progress}%</p>
            <Button id={`${idPrefix}-cancel`} type="button" variant="secondary" size="sm" onClick={cancelUpload}>
              <X /> Cancel
            </Button>
          </div>
        ) : (
          <div className="flex aspect-square w-full flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-teal-200 bg-teal-50/40 p-4 text-center">
            <span className="grid size-11 place-items-center rounded-full bg-white text-teal-600 shadow-soft ring-1 ring-line">
              <Film className="size-5" />
            </span>
            <p className="text-xs text-ink-soft">Up to 30 seconds · resumable upload over mobile data</p>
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

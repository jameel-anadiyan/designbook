import * as tus from 'tus-js-client';
import { supabase, SUPABASE_ANON_KEY, SUPABASE_URL, type Enums } from '@/lib/supabase';

export type MediaKind = Enums<'media_kind'>;

export type UploadedMedia = {
  kind: MediaKind;
  path: string;
  previewUrl: string;
  mime: string;
  bytes: number;
  width?: number;
  height?: number;
  duration_s?: number;
  blurry?: boolean;
};

export type ImageSlotSpec = {
  kind: Exclude<MediaKind, 'video'>;
  label: string;
  hint: string;
  lockSquare: boolean;
  required: boolean;
};

export const IMAGE_SLOTS: ImageSlotSpec[] = [
  { kind: 'thumbnail', label: 'Thumbnail', hint: 'Main catalogue photo · 1:1', lockSquare: true, required: true },
  { kind: 'front', label: 'Front view', hint: 'Straight-on view · 1:1', lockSquare: true, required: true },
  { kind: 'angle_1', label: 'Angle 1', hint: 'Left / three-quarter · 1:1', lockSquare: true, required: true },
  { kind: 'angle_2', label: 'Angle 2', hint: 'Right / side view · 1:1', lockSquare: true, required: true },
  { kind: 'angle_3', label: 'Angle 3 (Optional)', hint: 'Back / clasp detail · 1:1', lockSquare: true, required: false },
  { kind: 'barcode_front', label: 'Barcode front', hint: 'Barcode & SKU tag', lockSquare: false, required: true },
  { kind: 'barcode_back', label: 'Barcode back', hint: 'Weight / hallmark tag', lockSquare: false, required: true },
];

export const REQUIRED_MEDIA_KINDS: MediaKind[] = [
  'thumbnail',
  'front',
  'angle_1',
  'angle_2',
  'barcode_front',
  'barcode_back',
  'video',
];

export const ALL_MEDIA_KINDS: MediaKind[] = [
  'thumbnail',
  'front',
  'angle_1',
  'angle_2',
  'angle_3',
  'barcode_front',
  'barcode_back',
  'video',
];

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function getValidAccessToken(): Promise<string> {
  const { data: s } = await supabase.auth.getSession();
  let token = s.session?.access_token;
  if (!token) {
    const { data: refreshed } = await supabase.auth.refreshSession();
    token = refreshed.session?.access_token;
  }
  if (!token) {
    throw new Error('Session expired. Please sign in again.');
  }
  return token;
}

/**
 * Fast single-request upload for compressed WebP photos (~180–400 KB) with live XHR upload progress.
 * Eliminates multi-round-trip TUS handshakes for small image files.
 */
export async function uploadDesignImageFast({
  file,
  path,
  contentType = 'image/webp',
  onProgress,
}: {
  file: Blob | File;
  path: string;
  contentType?: string;
  onProgress?: (pct: number) => void;
}): Promise<void> {
  const token = await getValidAccessToken();
  const base = SUPABASE_URL.replace(/\/+$/, '');
  const encodedPath = path.split('/').map(encodeURIComponent).join('/');
  const url = `${base}/storage/v1/object/design-media/${encodedPath}`;

  try {
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url, true);
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.setRequestHeader('apikey', SUPABASE_ANON_KEY);
      xhr.setRequestHeader('Content-Type', contentType);
      xhr.setRequestHeader('Cache-Control', 'max-age=3600');
      xhr.setRequestHeader('x-upsert', 'false');

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          onProgress?.(Math.min(99, Math.max(5, Math.round((ev.loaded / ev.total) * 100))));
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          onProgress?.(100);
          resolve();
        } else {
          let msg = `Upload failed (${xhr.status})`;
          try {
            const parsed = JSON.parse(xhr.responseText) as { message?: string; error?: string };
            msg = parsed.message || parsed.error || msg;
          } catch {
            /* ignore */
          }
          reject(new Error(msg));
        }
      };

      xhr.onerror = () => reject(new Error('Network error while uploading image.'));
      xhr.ontimeout = () => reject(new Error('Image upload timed out.'));
      xhr.timeout = 45_000;
      xhr.send(file);
    });
  } catch (xhrErr) {
    // Fallback to Supabase SDK upload
    onProgress?.(40);
    const { error } = await supabase.storage.from('design-media').upload(path, file, {
      contentType,
      cacheControl: '3600',
      upsert: false,
    });
    if (error) throw new Error(error.message, { cause: xhrErr });
    onProgress?.(100);
  }
}

function getTusEndpoint(): string {
  const base = SUPABASE_URL.replace(/\/+$/, '');
  if (base.includes('.supabase.co') && !base.includes('.storage.supabase.co')) {
    return `${base.replace('.supabase.co', '.storage.supabase.co')}/storage/v1/upload/resumable`;
  }
  return `${base}/storage/v1/upload/resumable`;
}

/**
 * Resumable TUS upload to the `design-media` bucket (used for larger video files up to 50 MB).
 */
export async function uploadDesignMediaResumable({
  file,
  path,
  contentType,
  onProgress,
  onTusInstance,
}: {
  file: Blob | File;
  path: string;
  contentType: string;
  onProgress?: (pct: number) => void;
  onTusInstance?: (instance: tus.Upload | null) => void;
}): Promise<void> {
  const token = await getValidAccessToken();

  try {
    await new Promise<void>((resolve, reject) => {
      const upload = new tus.Upload(file, {
        endpoint: getTusEndpoint(),
        retryDelays: [0, 1500, 3000, 6000],
        chunkSize: 6 * 1024 * 1024,
        uploadDataDuringCreation: true,
        removeFingerprintOnSuccess: true,
        headers: {
          authorization: `Bearer ${token}`,
          apikey: SUPABASE_ANON_KEY,
          'x-upsert': 'false',
        },
        metadata: {
          bucketName: 'design-media',
          objectName: path,
          contentType,
          cacheControl: '3600',
        },
        onError: (err) => reject(err),
        onProgress: (sent, total) => {
          if (total > 0) {
            onProgress?.(Math.min(99, Math.round((sent / total) * 100)));
          }
        },
        onSuccess: () => {
          onProgress?.(100);
          resolve();
        },
      });

      onTusInstance?.(upload);
      upload
        .findPreviousUploads()
        .then((prev) => {
          if (prev.length > 0) upload.resumeFromPreviousUpload(prev[0]);
          upload.start();
        })
        .catch(() => upload.start());
    });
  } catch (tusErr) {
    if (tusErr instanceof Error && /abort/i.test(tusErr.message)) throw tusErr;
    onProgress?.(25);
    const { error } = await supabase.storage.from('design-media').upload(path, file, {
      contentType,
      cacheControl: '3600',
      upsert: false,
    });
    if (error) throw new Error(error.message, { cause: tusErr });
    onProgress?.(100);
  } finally {
    onTusInstance?.(null);
  }
}

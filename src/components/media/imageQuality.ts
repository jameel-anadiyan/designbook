import imageCompression from 'browser-image-compression';
import type { Area } from 'react-easy-crop';

export const MAX_RAW_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB before compression
export const MIN_SHORT_EDGE_PX = 1000;
export const MAX_OUTPUT_EDGE_PX = 2000;
const BLUR_SAMPLE_EDGE = 512;
const BLUR_LAPLACIAN_THRESHOLD = 85;

export type ImageCheckResult = {
  objectUrl: string;
  width: number;
  height: number;
  blurScore: number;
  blurry: boolean;
};

export function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read this image file.'));
    img.src = src;
  });
}

/**
 * 2D Laplacian variance sharpness score computed on a <= 512 px grayscale copy.
 * Lower values indicate uniform / out-of-focus photos.
 */
function computeLaplacianVariance(img: HTMLImageElement): number {
  const scale = Math.min(1, BLUR_SAMPLE_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(8, Math.round(img.naturalWidth * scale));
  const h = Math.max(8, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return 999;

  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  const gray = new Float32Array(w * h);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    gray[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  }

  let sum = 0;
  let sumSq = 0;
  let count = 0;

  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = row + x;
      const lap =
        gray[idx - w] +
        gray[idx + w] +
        gray[idx - 1] +
        gray[idx + 1] -
        4 * gray[idx];
      sum += lap;
      sumSq += lap * lap;
      count++;
    }
  }

  if (count === 0) return 999;
  const mean = sum / count;
  return sumSq / count - mean * mean;
}

/**
 * Quality gate before opening cropper:
 * - Rejects files > 8 MB before compression
 * - Rejects images whose shorter side is < 1000 px
 * - Computes blur warning flag via Laplacian variance
 */
export async function inspectImageFile(file: File): Promise<ImageCheckResult> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a JPEG, PNG or WebP image.');
  }
  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error('Photo is over 8 MB. Choose a file under 8 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadHtmlImage(objectUrl);
    const width = img.naturalWidth;
    const height = img.naturalHeight;
    const shortEdge = Math.min(width, height);
    if (shortEdge < MIN_SHORT_EDGE_PX) {
      URL.revokeObjectURL(objectUrl);
      throw new Error(
        `Photo is ${width} × ${height} px — shortest side must be at least ${MIN_SHORT_EDGE_PX.toLocaleString('en-IN')} px for showroom clarity.`,
      );
    }
    const blurScore = Math.round(computeLaplacianVariance(img));
    return {
      objectUrl,
      width,
      height,
      blurScore,
      blurry: blurScore < BLUR_LAPLACIAN_THRESHOLD,
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

function rotatedBounds(width: number, height: number, rotationDeg: number) {
  const rad = (rotationDeg * Math.PI) / 180;
  return {
    width: Math.abs(Math.cos(rad) * width) + Math.abs(Math.sin(rad) * height),
    height: Math.abs(Math.sin(rad) * width) + Math.abs(Math.cos(rad) * height),
  };
}

/**
 * Renders the user's crop + rotation selection and compresses to WebP (max 2000 px, ~85% quality).
 */
export async function renderCroppedWebP(
  imageSrc: string,
  pixelCrop: Area,
  rotation = 0,
): Promise<{ blob: Blob; width: number; height: number }> {
  const img = await loadHtmlImage(imageSrc);
  const rotBox = rotatedBounds(img.naturalWidth, img.naturalHeight, rotation);

  const stage = document.createElement('canvas');
  stage.width = Math.round(rotBox.width);
  stage.height = Math.round(rotBox.height);
  const sCtx = stage.getContext('2d');
  if (!sCtx) throw new Error('Canvas is not available in this browser.');

  sCtx.fillStyle = '#FFFFFF';
  sCtx.fillRect(0, 0, stage.width, stage.height);
  sCtx.translate(stage.width / 2, stage.height / 2);
  sCtx.rotate((rotation * Math.PI) / 180);
  sCtx.translate(-img.naturalWidth / 2, -img.naturalHeight / 2);
  sCtx.drawImage(img, 0, 0);

  const scale = Math.min(1, MAX_OUTPUT_EDGE_PX / Math.max(pixelCrop.width, pixelCrop.height));
  const outW = Math.max(1, Math.round(pixelCrop.width * scale));
  const outH = Math.max(1, Math.round(pixelCrop.height * scale));

  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const oCtx = out.getContext('2d');
  if (!oCtx) throw new Error('Canvas is not available in this browser.');

  oCtx.fillStyle = '#FFFFFF';
  oCtx.fillRect(0, 0, outW, outH);
  oCtx.imageSmoothingEnabled = true;
  oCtx.imageSmoothingQuality = 'high';
  oCtx.drawImage(
    stage,
    pixelCrop.x,
    pixelCrop.y,
    pixelCrop.width,
    pixelCrop.height,
    0,
    0,
    outW,
    outH,
  );

  const rawBlob = await new Promise<Blob>((resolve, reject) => {
    out.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Could not encode cropped photo.'))),
      'image/webp',
      0.88,
    );
  });

  try {
    const rawFile = new File([rawBlob], 'crop.webp', { type: 'image/webp' });
    const compressed = await imageCompression(rawFile, {
      maxSizeMB: 0.9,
      maxWidthOrHeight: MAX_OUTPUT_EDGE_PX,
      initialQuality: 0.85,
      fileType: 'image/webp',
      useWebWorker: true,
    });
    return { blob: compressed, width: outW, height: outH };
  } catch {
    return { blob: rawBlob, width: outW, height: outH };
  }
}

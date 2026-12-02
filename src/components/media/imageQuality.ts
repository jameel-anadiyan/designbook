import imageCompression from 'browser-image-compression';
import type { Area } from 'react-easy-crop';

export const MAX_RAW_IMAGE_BYTES = 35 * 1024 * 1024; // Accept up to 35 MB raw phone camera photos
export const MIN_SHORT_EDGE_PX = 1000;
export const MAX_SQUARE_EDGE_PX = 1600; // Crisp 2.56 MP Retina clarity at ~180–350 KB WebP
export const MAX_TAG_EDGE_PX = 1800;
const TARGET_WEBP_MAX_BYTES = 420 * 1024; // Aim under ~420 KB without losing sharpness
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

export async function inspectImageFile(file: File): Promise<ImageCheckResult> {
  if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) {
    throw new Error('Please choose a photo file (JPEG, PNG or WebP).');
  }
  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error('Photo is over 35 MB. Choose a smaller photo.');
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
        `Photo is ${width} × ${height} px — shortest side must be at least ${MIN_SHORT_EDGE_PX.toLocaleString('en-IN')} px.`,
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

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Could not encode image.'))),
      type,
      quality,
    );
  });
}

/**
 * Fast single-pass crop + high-clarity WebP compression:
 * - Draws directly to the scaled output canvas (avoids allocating huge intermediate canvases on mobile)
 * - Encodes to sharp WebP (~180–380 KB typical size, preserving diamond facets & prong detail)
 */
export async function renderCroppedWebP(
  imageSrc: string,
  pixelCrop: Area,
  rotation = 0,
  lockSquare = true,
): Promise<{ blob: Blob; width: number; height: number }> {
  const img = await loadHtmlImage(imageSrc);
  const maxEdge = lockSquare ? MAX_SQUARE_EDGE_PX : MAX_TAG_EDGE_PX;
  const scale = Math.min(1, maxEdge / Math.max(pixelCrop.width, pixelCrop.height));
  const outW = Math.max(1, Math.round(pixelCrop.width * scale));
  const outH = Math.max(1, Math.round(pixelCrop.height * scale));

  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available in this browser.');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, outW, outH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const rotBox = rotatedBounds(img.naturalWidth, img.naturalHeight, rotation);

  // Transform directly from rotated-stage coordinates into output canvas coordinates
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-pixelCrop.x, -pixelCrop.y);
  ctx.translate(rotBox.width / 2, rotBox.height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.translate(-img.naturalWidth / 2, -img.naturalHeight / 2);
  ctx.drawImage(img, 0, 0);
  ctx.restore();

  // Single-pass WebP encode at high visual quality (0.85)
  let blob = await canvasToBlob(out, 'image/webp', 0.85);

  // If browser did not natively encode WebP (e.g. returned image/png), use worker WebP encoder
  if (blob.type !== 'image/webp') {
    const fallbackFile = new File([blob], 'photo.png', { type: blob.type || 'image/png' });
    const compressed = await imageCompression(fallbackFile, {
      maxSizeMB: 0.42,
      maxWidthOrHeight: maxEdge,
      initialQuality: 0.85,
      fileType: 'image/webp',
      useWebWorker: true,
    });
    return { blob: compressed, width: outW, height: outH };
  }

  // If complex detail produced > 420 KB, step quality gently to 0.78 while keeping full pixel resolution
  if (blob.size > TARGET_WEBP_MAX_BYTES) {
    const tighter = await canvasToBlob(out, 'image/webp', 0.78);
    if (tighter.type === 'image/webp' && tighter.size < blob.size) {
      blob = tighter;
    }
  }

  return { blob, width: outW, height: outH };
}

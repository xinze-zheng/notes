import { normalizeFolderPrefix } from './paths';

export function extractImageFiles(dataTransfer: DataTransfer | null): File[] {
  if (!dataTransfer) return [];
  const files: File[] = [];

  if (dataTransfer.items) {
    for (let i = 0; i < dataTransfer.items.length; i++) {
      const item = dataTransfer.items[i];
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
  }

  if (files.length === 0 && dataTransfer.files) {
    for (let i = 0; i < dataTransfer.files.length; i++) {
      const file = dataTransfer.files[i];
      if (file.type.startsWith('image/')) {
        files.push(file);
      }
    }
  }

  return files;
}

export function extensionFromMime(mime: string, fallbackName?: string): string {
  const lower = mime.toLowerCase();
  if (lower === 'image/png') return 'png';
  if (lower === 'image/jpeg') return 'jpg';
  if (lower === 'image/webp') return 'webp';
  if (lower === 'image/gif') return 'gif';
  if (lower === 'image/svg+xml') return 'svg';
  if (lower === 'image/avif') return 'avif';
  if (fallbackName && fallbackName.includes('.')) {
    return fallbackName.split('.').pop()!.toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
  }
  return 'png';
}

export function generateAssetPath(assetsDir: string, ext: string, now = new Date()): string {
  const dir = normalizeFolderPrefix(assetsDir) || 'assets';
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mi = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  const rand = Math.random().toString(36).slice(2, 6);

  const dateFolder = yyyy + '-' + mm + '-' + dd;
  const stamp = '' + yyyy + mm + dd + '-' + hh + mi + ss;
  return dir + '/' + dateFolder + '/' + stamp + '-' + rand + '.' + ext;
}

/**
 * Optionally compresses large PNG/JPEG screenshots to WebP in the browser
 * so pasting Retina screenshots does not bloat the private Git repository.
 */
export async function prepareImageForUpload(
  file: File,
  compressImages: boolean
): Promise<{ blob: Blob; ext: string; mimeType: string }> {
  const shouldCompress =
    compressImages &&
    (file.type === 'image/png' || file.type === 'image/jpeg') &&
    file.size > 200 * 1024 &&
    typeof document !== 'undefined';

  if (!shouldCompress) {
    const ext = extensionFromMime(file.type, file.name);
    return { blob: file, ext, mimeType: file.type || 'image/' + ext };
  }

  try {
    const bitmap = await loadImageElement(file);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.naturalWidth || bitmap.width;
    canvas.height = bitmap.naturalHeight || bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No 2D context');
    ctx.drawImage(bitmap, 0, 0);

    const webpBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/webp', 0.86)
    );

    if (webpBlob && webpBlob.size < file.size * 0.92) {
      return { blob: webpBlob, ext: 'webp', mimeType: 'image/webp' };
    }
  } catch {
    // Fall back to original image if browser cannot encode WebP
  }

  const ext = extensionFromMime(file.type, file.name);
  return { blob: file, ext, mimeType: file.type || 'image/' + ext };
}

function loadImageElement(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

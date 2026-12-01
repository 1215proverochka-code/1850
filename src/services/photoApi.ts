import type {
  PhotoAnalysisResult,
  TablePhotoAnalysisResult,
} from '../types/battery';
import {
  analyzeBatteryPhotoLocally,
  analyzeBatteryTablePhotoLocally,
} from './localOcr';

const API_BASE_KEY = 'battery_18650_api_url';

export function getCustomApiBaseUrl(): string {
  try {
    const val = localStorage.getItem(API_BASE_KEY)?.trim() ?? '';
    if (val) return val.replace(/\/+$/, '');
  } catch {
    // ignore
  }
  return '';
}

export function setCustomApiBaseUrl(url: string): void {
  try {
    const clean = url.trim().replace(/\/+$/, '');
    if (clean) localStorage.setItem(API_BASE_KEY, clean);
    else localStorage.removeItem(API_BASE_KEY);
  } catch {
    // ignore
  }
}

function isStandaloneNative(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean };
  };
  return Boolean(
    w.Capacitor?.isNativePlatform?.() ||
      window.location.protocol === 'capacitor:' ||
      window.location.protocol === 'file:'
  );
}

function resolveApiEndpoint(path: string): string | null {
  const custom = getCustomApiBaseUrl();
  if (custom) return `${custom}${path}`;
  if (isStandaloneNative()) return null;
  return path;
}

export async function fileToResizedBase64(
  file: File,
  maxDimension = 1280
): Promise<{ base64: string; mimeType: string; previewUrl: string }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Не удалось прочитать изображение.'));
      image.src = objectUrl;
    });

    let { width, height } = img;
    if (width > maxDimension || height > maxDimension) {
      if (width >= height) {
        height = Math.round((height * maxDimension) / width);
        width = maxDimension;
      } else {
        width = Math.round((width * maxDimension) / height);
        height = maxDimension;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Ошибка обработки изображения в браузере.');
    }
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    const base64 = dataUrl.split(',')[1] ?? '';
    return {
      base64,
      mimeType: 'image/jpeg',
      previewUrl: dataUrl,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function analyzeBatteryPhoto(
  imageBase64: string,
  mimeType: string
): Promise<PhotoAnalysisResult> {
  const endpoint = resolveApiEndpoint('/api/analyze-photo');

  if (endpoint) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64, mimeType }),
        signal: AbortSignal.timeout(45000),
      });

      const contentType = res.headers.get('content-type') ?? '';
      if (contentType.includes('application/json')) {
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          return {
            cellNumber: data.cellNumber ?? null,
            mr: data.mr ?? null,
            voltage: data.voltage ?? null,
            w: data.w ?? null,
            a: data.a ?? null,
            mah: data.mah ?? null,
            mwh: data.mwh ?? null,
            testerMode: data.testerMode ?? null,
            notes: data.notes ?? null,
          };
        }
        if (res.status !== 404 && res.status !== 503) {
          throw new Error(data.error || 'Не удалось распознать показания на фото.');
        }
      }
    } catch (err) {
      if (
        err instanceof Error &&
        err.name !== 'TypeError' &&
        err.name !== 'TimeoutError' &&
        err.name !== 'AbortError' &&
        !err.message.includes('Failed to fetch')
      ) {
        throw err;
      }
    }
  }

  return analyzeBatteryPhotoLocally(imageBase64, mimeType);
}

export async function analyzeBatteryTablePhoto(
  imageBase64: string,
  mimeType: string
): Promise<TablePhotoAnalysisResult> {
  const endpoint = resolveApiEndpoint('/api/analyze-table-photo');

  if (endpoint) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64, mimeType }),
        signal: AbortSignal.timeout(65000),
      });

      const contentType = res.headers.get('content-type') ?? '';
      if (contentType.includes('application/json')) {
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          return {
            rows: Array.isArray(data.rows)
              ? data.rows.map((r: Record<string, unknown>) => ({
                  cellNumber: (r?.cellNumber as string | null) ?? null,
                  mr: (r?.mr as number | null) ?? null,
                  v1: (r?.v1 as number | null) ?? null,
                  v2: (r?.v2 as number | null) ?? null,
                  w: (r?.w as number | null) ?? null,
                  a: (r?.a as number | null) ?? null,
                  mah: (r?.mah as number | null) ?? null,
                  mwh: (r?.mwh as number | null) ?? null,
                  notes: (r?.notes as string | null) ?? null,
                }))
              : [],
            detectedColumns: Array.isArray(data.detectedColumns)
              ? data.detectedColumns
              : [],
            summary: data.summary ?? null,
          };
        }
        if (res.status !== 404 && res.status !== 503) {
          throw new Error(data.error || 'Не удалось распознать таблицу на фото.');
        }
      }
    } catch (err) {
      if (
        err instanceof Error &&
        err.name !== 'TypeError' &&
        err.name !== 'TimeoutError' &&
        err.name !== 'AbortError' &&
        !err.message.includes('Failed to fetch')
      ) {
        throw err;
      }
    }
  }

  return analyzeBatteryTablePhotoLocally(imageBase64, mimeType);
}

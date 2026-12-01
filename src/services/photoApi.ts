import type {
  PhotoAnalysisResult,
  TablePhotoAnalysisResult,
} from '../types/battery';
import {
  analyzeBatteryPhotoLocally,
  analyzeBatteryTablePhotoLocally,
} from './localOcr';

const API_BASE_KEY = 'battery_18650_api_url';
const GEMINI_API_KEY =
  (import.meta.env.VITE_GEMINI_API_KEY as string | undefined)?.trim() ?? '';
const ENV_API_BASE =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ?? '';
const GEMINI_MODEL =
  ((import.meta.env.VITE_GEMINI_MODEL as string | undefined)?.trim()) ||
  'gemini-2.5-flash';

export function getCustomApiBaseUrl(): string {
  try {
    const val = localStorage.getItem(API_BASE_KEY)?.trim() ?? '';
    if (val) return val.replace(/\/+$/, '');
  } catch {
    // ignore storage errors
  }
  if (ENV_API_BASE) return ENV_API_BASE.replace(/\/+$/, '');
  return '';
}

export function setCustomApiBaseUrl(url: string): void {
  try {
    const clean = url.trim().replace(/\/+$/, '');
    if (clean) localStorage.setItem(API_BASE_KEY, clean);
    else localStorage.removeItem(API_BASE_KEY);
  } catch {
    // ignore storage errors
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

function toNullableNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const str = String(val).replace(',', '.').trim();
  if (!str || str.toLowerCase() === 'null') return null;
  const match = str.match(/-?\d+(?:\.\d+)?/);
  if (!match) return null;
  const num = Number(match[0]);
  return Number.isFinite(num) ? num : null;
}

function toSafeCellNumber(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  const str = String(val).trim();
  if (!str || str.toLowerCase() === 'null') return null;
  // Защита от подстановки случайных одиночных цифр с дисплея тестера (например, "5")
  if (/^\d$/.test(str)) return null;
  return str.slice(0, 32);
}

function extractJsonObject(raw: string): Record<string, unknown> {
  const cleaned = raw
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) {
      throw new Error('Модель вернула некорректный JSON.');
    }
    return JSON.parse(match[0]) as Record<string, unknown>;
  }
}

async function callGeminiVision(
  imageBase64: string,
  mimeType: string,
  prompt: string
): Promise<Record<string, unknown>> {
  const modelName = encodeURIComponent(GEMINI_MODEL);
  const apiKey = encodeURIComponent(GEMINI_API_KEY);
  const url = `[https://generativelanguage.googleapis.com/v1beta/models/$](https://generativelanguage.googleapis.com/v1beta/models/$){modelName}:generateContent?key=${apiKey}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: prompt },
            {
              inline_data: {
                mime_type: mimeType || 'image/jpeg',
                data: imageBase64,
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
    signal: AbortSignal.timeout(45000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini API ${res.status}: ${errText.slice(0, 180)}`);
  }

  const data = await res.json();
  const text =
    data?.candidates?.[0]?.content?.parts
      ?.map((p: { text?: string }) => p.text ?? '')
      .join('')
      .trim() ?? '';

  if (!text) {
    throw new Error('Пустой ответ от Gemini API.');
  }

  return extractJsonObject(text);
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
  if (GEMINI_API_KEY) {
    try {
      const prompt = [
        'Распознай показания с экрана тестера аккумуляторов 18650 и маркировку аккумулятора на фото.',
        'Верни ТОЛЬКО валидный JSON без пояснений и markdown:',
        '{"cellNumber": string|null, "mr": number|null, "voltage": number|null, "w": number|null, "a": number|null, "mah": number|null, "mwh": number|null, "testerMode": string|null, "notes": string|null}',
        'Правила:',
        '- mr: внутреннее сопротивление в мОм / mR (только число, например 57 или 39).',
        '- voltage: напряжение в V / В (только число, например 4.17).',
        '- w: мощность в W / Вт (только число, например 0.58).',
        '- a: ток в A / А (только число, например 0.14).',
        '- mah: ёмкость в mAh / мАч (число).',
        '- mwh: энергия в mWh / мВтч (число).',
        '- cellNumber: номер или маркировка АКБ ТОЛЬКО если сам аккумулятор с номером явно виден на фото. Если виден только экран тестера или номера нет — строго null. Никогда не бери цифры с экрана тестера в cellNumber.',
      ].join('\n');

      const parsed = await callGeminiVision(imageBase64, mimeType, prompt);
      return {
        cellNumber: toSafeCellNumber(parsed.cellNumber),
        mr: toNullableNumber(parsed.mr),
        voltage: toNullableNumber(parsed.voltage),
        w: toNullableNumber(parsed.w),
        a: toNullableNumber(parsed.a),
        mah: toNullableNumber(parsed.mah),
        mwh: toNullableNumber(parsed.mwh),
        testerMode:
          typeof parsed.testerMode === 'string' && parsed.testerMode.trim()
            ? parsed.testerMode.trim()
            : null,
        notes:
          typeof parsed.notes === 'string' && parsed.notes.trim()
            ? parsed.notes.trim()
            : null,
      } as PhotoAnalysisResult;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`Gemini: ${msg}`);
    }
  }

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
            cellNumber: toSafeCellNumber(data.cellNumber),
            mr: toNullableNumber(data.mr),
            voltage: toNullableNumber(data.voltage),
            w: toNullableNumber(data.w),
            a: toNullableNumber(data.a),
            mah: toNullableNumber(data.mah),
            mwh: toNullableNumber(data.mwh),
            testerMode: data.testerMode ?? null,
            notes: data.notes ?? null,
          } as PhotoAnalysisResult;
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
  if (GEMINI_API_KEY) {
    try {
      const prompt = [
        'Распознай таблицу замеров аккумуляторов 18650 на фото.',
        'Верни ТОЛЬКО валидный JSON без пояснений и markdown:',
        '{"rows":[{"cellNumber":string|null,"mr":number|null,"v1":number|null,"v2":number|null,"w":number|null,"a":number|null,"mah":number|null,"mwh":number|null,"notes":string|null}],"detectedColumns":string[],"summary":string|null}',
        'Не подставляй одиночные цифры в cellNumber, если это не явный номер ячейки.',
      ].join('\n');

      const parsed = await callGeminiVision(imageBase64, mimeType, prompt);
      const rawRows = Array.isArray(parsed.rows) ? parsed.rows : [];
      return {
        rows: rawRows.map((r: Record<string, unknown>) => ({
          cellNumber: toSafeCellNumber(r?.cellNumber),
          mr: toNullableNumber(r?.mr),
          v1: toNullableNumber(r?.v1),
          v2: toNullableNumber(r?.v2),
          w: toNullableNumber(r?.w),
          a: toNullableNumber(r?.a),
          mah: toNullableNumber(r?.mah),
          mwh: toNullableNumber(r?.mwh),
          notes: typeof r?.notes === 'string' ? r.notes : null,
        })),
        detectedColumns: Array.isArray(parsed.detectedColumns)
          ? parsed.detectedColumns.map(String)
          : [],
        summary: typeof parsed.summary === 'string' ? parsed.summary : null,
      } as TablePhotoAnalysisResult;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`Gemini: ${msg}`);
    }
  }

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
                  cellNumber: toSafeCellNumber(r?.cellNumber),
                  mr: toNullableNumber(r?.mr),
                  v1: toNullableNumber(r?.v1),
                  v2: toNullableNumber(r?.v2),
                  w: toNullableNumber(r?.w),
                  a: toNullableNumber(r?.a),
                  mah: toNullableNumber(r?.mah),
                  mwh: toNullableNumber(r?.mwh),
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
              

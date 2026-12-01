import { createWorker } from 'tesseract.js';
import type {
  BatchTableRow,
  PhotoAnalysisResult,
  TablePhotoAnalysisResult,
} from '../types/battery';

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Не удалось загрузить изображение для локального OCR.'));
    img.src = src;
  });
}

function renderPreprocessedCanvas(img: HTMLImageElement, rotationDeg: 0 | 90 | 270): HTMLCanvasElement {
  const maxDim = 1400;
  let w = img.naturalWidth || img.width;
  let h = img.naturalHeight || img.height;
  if (w > maxDim || h > maxDim) {
    if (w >= h) {
      h = Math.round((h * maxDim) / w);
      w = maxDim;
    } else {
      w = Math.round((w * maxDim) / h);
      h = maxDim;
    }
  }

  const canvas = document.createElement('canvas');
  if (rotationDeg === 90 || rotationDeg === 270) {
    canvas.width = h;
    canvas.height = w;
  } else {
    canvas.width = w;
    canvas.height = h;
  }

  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.save();
    ctx.filter = 'grayscale(1) contrast(1.65) brightness(1.06)';
    if (rotationDeg === 90) {
      ctx.translate(canvas.width, 0);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(img, 0, 0, w, h);
    } else if (rotationDeg === 270) {
      ctx.translate(0, canvas.height);
      ctx.rotate(-Math.PI / 2);
      ctx.drawImage(img, 0, 0, w, h);
    } else {
      ctx.drawImage(img, 0, 0, w, h);
    }
    ctx.restore();
  }
  return canvas;
}

function cleanOcrDigits(raw: string): string {
  return raw
    .replace(/[OoQD]/g, '0')
    .replace(/[Il|!]/g, '1')
    .replace(/[Zz]/g, '2')
    .replace(/[Ss]/g, '5')
    .replace(/[Bb]/g, '8')
    .replace(/,/g, '.')
    .replace(/\s+/g, '');
}

function parseSingleTesterText(text: string): { score: number; parsed: PhotoAnalysisResult } {
  const cleaned = text
    .replace(/STOP\s*[:;]?\s*[\d.,]+\s*[Vv]?/gi, ' ')
    .replace(/60\s*[-–]\s*80\s*°?\s*[Cc]?/g, ' ')
    .replace(/\d{1,3}:\d{2}:\d{2}/g, ' ')
    .replace(/,/g, '.')
    .replace(/мАч/gi, 'mAh')
    .replace(/мВт[·.]?ч/gi, 'mWh')
    .replace(/мОм|mΩ/gi, 'mR');

  let voltage: number | null = null;
  let a: number | null = null;
  let w: number | null = null;
  let mah: number | null = null;
  let mwh: number | null = null;
  let mr: number | null = null;
  let cellNumber: string | null = null;
  let testerMode: string | null = null;

  for (const m of cleaned.matchAll(/([234][.,]\s*[0-9OoIlSsBb]{1,2})\s*[VvВв]/g)) {
    const val = Number(cleanOcrDigits(m[1]));
    if (Number.isFinite(val) && val >= 2 && val <= 4.5) {
      voltage = val;
      break;
    }
  }
  if (voltage === null) {
    const vMatch = cleaned.match(/\b([234]\.\d{2})\b/);
    if (vMatch) {
      const val = Number(vMatch[1]);
      if (val >= 2 && val <= 4.5) voltage = val;
    }
  }

  for (const m of cleaned.matchAll(/([0-9OoIlSsBb]+[.,][0-9OoIlSsBb]{1,2})\s*[AaАа](?![HhНн])/g)) {
    const val = Number(cleanOcrDigits(m[1]));
    if (Number.isFinite(val) && val >= 0 && val <= 10) {
      a = val;
      break;
    }
  }

  for (const m of cleaned.matchAll(/([0-9OoIlSsBb]+[.,][0-9OoIlSsBb]{1,2})\s*[WwВв](?![HhНн])/g)) {
    const val = Number(cleanOcrDigits(m[1]));
    if (Number.isFinite(val) && val >= 0 && val <= 40) {
      w = val;
      break;
    }
  }

  const mahMatch = cleaned.match(/([0-9OoIlSsBb]{2,5})\s*m\s*[Aa4]\s*[Hh]/i);
  if (mahMatch) {
    const val = Number(cleanOcrDigits(mahMatch[1]));
    if (Number.isFinite(val) && val >= 0 && val <= 15000) mah = val;
  }

  const mwhMatch = cleaned.match(/([0-9OoIlSsBb]{2,6})\s*m\s*[Ww]\s*[Hh]/i);
  if (mwhMatch) {
    const val = Number(cleanOcrDigits(mwhMatch[1]));
    if (Number.isFinite(val) && val >= 0 && val <= 60000) mwh = val;
  }

  const mrMatch = cleaned.match(/([0-9OoIlSsBb]{1,4})\s*m\s*[Rr]/i);
  if (mrMatch) {
    const val = Number(cleanOcrDigits(mrMatch[1]));
    if (Number.isFinite(val) && val >= 1 && val <= 999) mr = val;
  }

  const modeMatch = cleaned.match(/\b(CHG|DSC|DONE|AUTO)\b/i);
  if (modeMatch) testerMode = modeMatch[1].toUpperCase();

  const cellMatch = cleaned.match(/(?:№|No\.?|#)\s*([0-9A-Za-zА-Яа-я]{1,6})/);
  if (cellMatch) cellNumber = cellMatch[1];

  const score = [voltage, a, w, mah, mwh, mr].filter((v) => v !== null).length;
  return {
    score,
    parsed: {
      cellNumber,
      mr,
      voltage,
      w,
      a,
      mah,
      mwh,
      testerMode,
      notes:
        score > 0
          ? `Локальное OCR-распознавание на устройстве (${score} парам.) — сверьте номер АКБ`
          : null,
    },
  };
}

export async function analyzeBatteryPhotoLocally(
  imageBase64: string,
  mimeType: string
): Promise<PhotoAnalysisResult> {
  const src = imageBase64.startsWith('data:')
    ? imageBase64
    : `data:${mimeType};base64,${imageBase64}`;
  const img = await loadImageElement(src);
  const worker = await createWorker('eng');
  try {
    let best: { score: number; parsed: PhotoAnalysisResult } = {
      score: -1,
      parsed: {
        cellNumber: null,
        mr: null,
        voltage: null,
        w: null,
        a: null,
        mah: null,
        mwh: null,
        testerMode: null,
        notes: null,
      },
    };
    for (const rot of [0, 90, 270] as const) {
      const canvas = renderPreprocessedCanvas(img, rot);
      const { data } = await worker.recognize(canvas);
      const candidate = parseSingleTesterText(data.text || '');
      if (candidate.score > best.score) best = candidate;
      if (candidate.score >= 4) break;
    }
    return best.parsed;
  } finally {
    await worker.terminate();
  }
}

function parseTableRowsText(text: string): BatchTableRow[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 2);

  const rows: BatchTableRow[] = [];
  for (const line of lines) {
    if (/(?:MR|V1|V2|mAh|mWh)/i.test(line) && !/\d[.,]\d/.test(line)) continue;
    const tokens = line
      .replace(/,/g, '.')
      .split(/\s+/)
      .map((t) => t.replace(/[^\d./]/g, ''))
      .filter(Boolean);

    const nums: number[] = [];
    let cellNumber: string | null = null;
    let notes: string | null = null;

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.includes('/')) {
        const parts = tok
          .split('/')
          .map(Number)
          .filter((n) => Number.isFinite(n));
        if (parts.length > 0) {
          nums.push(parts[0]);
          if (parts.length > 1) notes = `второй MR: ${parts[1]}`;
        }
        continue;
      }
      const n = Number(tok);
      if (Number.isFinite(n)) {
        if (i === 0 && Number.isInteger(n) && n >= 1 && n <= 999 && tokens.length >= 2) {
          cellNumber = String(n);
        } else {
          nums.push(n);
        }
      }
    }

    if (nums.length === 0) continue;

    const volts = nums.filter((n) => n >= 2.2 && n <= 4.45);
    const smallDecimals = nums.filter((n) => n > 0 && n < 2.2 && !Number.isInteger(n));
    const mrCandidate = nums.find((n) => Number.isInteger(n) && n >= 8 && n <= 300);
    const mahCandidates = nums.filter((n) => n >= 150 && n !== mrCandidate);

    rows.push({
      cellNumber,
      mr: mrCandidate ?? null,
      v1: volts[0] ?? null,
      v2: volts[1] ?? null,
      w: smallDecimals[0] ?? null,
      a: smallDecimals[1] ?? null,
      mah: mahCandidates[0] ?? null,
      mwh: mahCandidates[1] ?? null,
      notes,
    });
  }
  return rows;
}

export async function analyzeBatteryTablePhotoLocally(
  imageBase64: string,
  mimeType: string
): Promise<TablePhotoAnalysisResult> {
  const src = imageBase64.startsWith('data:')
    ? imageBase64
    : `data:${mimeType};base64,${imageBase64}`;
  const img = await loadImageElement(src);
  const worker = await createWorker('eng');
  try {
    let bestRows: BatchTableRow[] = [];
    for (const rot of [0, 90, 270] as const) {
      const canvas = renderPreprocessedCanvas(img, rot);
      const { data } = await worker.recognize(canvas);
      const candidate = parseTableRowsText(data.text || '');
      if (candidate.length > bestRows.length) bestRows = candidate;
      if (bestRows.length >= 2) break;
    }
    return {
      rows: bestRows,
      detectedColumns: ['№', 'MR', 'V1', 'V2', 'W', 'A', 'mAh', 'mWh'],
      summary:
        bestRows.length > 0
          ? `Локальное OCR на устройстве: найдено строк ${bestRows.length}`
          : null,
    };
  } finally {
    await worker.terminate();
  }
}

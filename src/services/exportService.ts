import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import * as XLSX from 'xlsx';
import type { BatteryRecord } from '../types/battery';
import { formatRuDate } from './localStorageDb';

export const STAGE_LABELS: Record<string, string> = {
  start: 'Начало зарядки',
  end: 'Конец зарядки',
  snapshot: 'Фиксация данных',
};

export const STAGE_SHORT_LABELS: Record<string, string> = {
  start: 'Начало',
  end: 'Конец',
  snapshot: 'Фиксация',
};

export interface ExportResult {
  ok: boolean;
  message: string;
}

function escapeCsvValue(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  const str = String(value);
  if (str.includes(';') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function getStageDisplayLabel(record: BatteryRecord): string {
  if (record.stage && STAGE_LABELS[record.stage]) {
    return STAGE_LABELS[record.stage];
  }
  if (record.v1 !== null && record.v2 !== null) {
    return 'Полный цикл';
  }
  if (record.v2 === null) {
    return record.v1 === null ? STAGE_LABELS.snapshot : STAGE_LABELS.start;
  }
  return STAGE_LABELS.end;
}

function utf8ToBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function deliverDocument(
  filename: string,
  base64Data: string,
  webBlob: Blob
): Promise<ExportResult> {
  if (Capacitor.isNativePlatform()) {
    const cacheWrite = await Filesystem.writeFile({
      path: filename,
      data: base64Data,
      directory: Directory.Cache,
      recursive: true,
    });

    let savedToDocuments = false;
    try {
      await Filesystem.writeFile({
        path: `18650_Lab/${filename}`,
        data: base64Data,
        directory: Directory.Documents,
        recursive: true,
      });
      savedToDocuments = true;
    } catch {
      // Documents write can fail on scoped Android storage; Share sheet handles delivery
    }

    try {
      await Share.share({
        title: filename,
        files: [cacheWrite.uri],
        dialogTitle: 'Сохранить или открыть документ',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.toLowerCase().includes('cancel')) {
        if (savedToDocuments) {
          return {
            ok: true,
            message: `Файл сохранён в Документы/18650_Lab/${filename}`,
          };
        }
        throw err;
      }
    }

    return {
      ok: true,
      message: savedToDocuments
        ? `Документ ${filename} подготовлен и сохранён в Documents/18650_Lab.`
        : `Документ ${filename} подготовлен для сохранения или отправки.`,
    };
  }

  const url = URL.createObjectURL(webBlob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 4000);

  return { ok: true, message: `Файл ${filename} скачан.` };
}

export async function exportRecordsToCsv(
  records: BatteryRecord[],
  filenamePrefix = '18650_akb'
): Promise<ExportResult> {
  const headers = [
    'Дата',
    '№',
    'Этап',
    'MR (Сопр., мОм)',
    'V1 (Вольты начало)',
    'V2 (Вольты окончание)',
    'W1 (Ватты начало)',
    'W2 (Ватты окончание)',
    'A1 (Ампераж начало)',
    'A2 (Ампераж окончание)',
    'mAh (Ёмкость)',
    'mWh (Энергия)',
    'Примечание',
  ];

  const rows = records.map((r) => [
    formatRuDate(r.date),
    r.cellNumber,
    getStageDisplayLabel(r),
    r.mr ?? '',
    r.v1 ?? '',
    r.v2 ?? '',
    r.w1 ?? '',
    r.w2 ?? '',
    r.a1 ?? '',
    r.a2 ?? '',
    r.mah ?? '',
    r.mwh ?? '',
    r.notes ?? '',
  ]);

  const csvContent =
    '\uFEFF' +
    [headers.map(escapeCsvValue).join(';'), ...rows.map((row) => row.map(escapeCsvValue).join(';'))].join(
      '\r\n'
    );

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const filename = `${filenamePrefix}_${new Date().toISOString().slice(0, 10)}.csv`;
  return deliverDocument(filename, utf8ToBase64(csvContent), blob);
}

export async function exportRecordsToExcel(
  records: BatteryRecord[],
  filenamePrefix = '18650_akb'
): Promise<ExportResult> {
  const rows = records.map((r) => ({
    Дата: formatRuDate(r.date),
    '№': Number.isNaN(Number(r.cellNumber)) ? r.cellNumber : Number(r.cellNumber),
    Этап: getStageDisplayLabel(r),
    'MR (мОм)': r.mr ?? null,
    'V1 (Вольты нач.)': r.v1 ?? null,
    'V2 (Вольты кон.)': r.v2 ?? null,
    'W1 (Ватты нач.)': r.w1 ?? null,
    'W2 (Ватты кон.)': r.w2 ?? null,
    'A1 (Ампераж нач.)': r.a1 ?? null,
    'A2 (Ампераж кон.)': r.a2 ?? null,
    'mAh (Ёмкость)': r.mah ?? null,
    'mWh (Энергия)': r.mwh ?? null,
    Примечание: r.notes ?? '',
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows, {
    header: [
      'Дата',
      '№',
      'Этап',
      'MR (мОм)',
      'V1 (Вольты нач.)',
      'V2 (Вольты кон.)',
      'W1 (Ватты нач.)',
      'W2 (Ватты кон.)',
      'A1 (Ампераж нач.)',
      'A2 (Ампераж кон.)',
      'mAh (Ёмкость)',
      'mWh (Энергия)',
      'Примечание',
    ],
  });

  worksheet['!cols'] = [
    { wch: 12 },
    { wch: 8 },
    { wch: 16 },
    { wch: 11 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 17 },
    { wch: 17 },
    { wch: 14 },
    { wch: 14 },
    { wch: 24 },
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Замеры 18650');

  const filename = `${filenamePrefix}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  const base64 = XLSX.write(workbook, { type: 'base64', bookType: 'xlsx' }) as string;
  const arrayBuffer = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  const blob = new Blob([arrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });

  return deliverDocument(filename, base64, blob);
}

export async function exportRecordsToJsonBackup(
  records: BatteryRecord[]
): Promise<ExportResult> {
  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    records,
  };
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
  const filename = `18650_backup_${new Date().toISOString().slice(0, 10)}.json`;
  return deliverDocument(filename, utf8ToBase64(json), blob);
}

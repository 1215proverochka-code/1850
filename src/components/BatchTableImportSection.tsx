import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Table2,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  BatteryRecord,
  BatchTableRow,
  MeasurementStage,
} from '../types/battery';
import { getTodayIsoDate } from '../services/localStorageDb';
import { STAGE_LABELS } from '../services/exportService';
import {
  analyzeBatteryTablePhoto,
  fileToResizedBase64,
} from '../services/photoApi';

interface EditableBatchRow {
  localId: string;
  selected: boolean;
  raw?: BatchTableRow;
  cellNumber: string;
  mr: string;
  v1: string;
  v2: string;
  w1: string;
  w2: string;
  a1: string;
  a2: string;
  mah: string;
  mwh: string;
  notes: string;
}

interface BatchTableImportSectionProps {
  onSaveBatch: (
    records: Omit<BatteryRecord, 'id' | 'createdAt' | 'updatedAt'>[]
  ) => Promise<void>;
  onGoToRecords?: () => void;
}

function numToStr(val: number | null | undefined): string {
  return val !== null && val !== undefined && Number.isFinite(val) ? String(val) : '';
}

function parseOptionalNumber(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function mapRawRowToEditable(
  raw: BatchTableRow,
  stage: MeasurementStage,
  index: number
): EditableBatchRow {
  const localId = `row_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 6)}`;
  const isEndLike = raw.v2 !== null && raw.v1 === null;

  if (stage === 'start') {
    return {
      localId,
      selected: true,
      raw,
      cellNumber: raw.cellNumber ?? '',
      mr: numToStr(raw.mr),
      v1: numToStr(raw.v1 ?? raw.v2),
      v2: '',
      w1: numToStr(raw.w),
      w2: '',
      a1: numToStr(raw.a),
      a2: '',
      mah: numToStr(raw.mah),
      mwh: numToStr(raw.mwh),
      notes: raw.notes ?? '',
    };
  }

  if (stage === 'end') {
    return {
      localId,
      selected: true,
      raw,
      cellNumber: raw.cellNumber ?? '',
      mr: numToStr(raw.mr),
      v1: '',
      v2: numToStr(raw.v2 ?? raw.v1),
      w1: '',
      w2: numToStr(raw.w),
      a1: '',
      a2: numToStr(raw.a),
      mah: numToStr(raw.mah),
      mwh: numToStr(raw.mwh),
      notes: raw.notes ?? '',
    };
  }

  return {
    localId,
    selected: true,
    raw,
    cellNumber: raw.cellNumber ?? '',
    mr: numToStr(raw.mr),
    v1: numToStr(raw.v1),
    v2: numToStr(raw.v2),
    w1: isEndLike ? '' : numToStr(raw.w),
    w2: isEndLike ? numToStr(raw.w) : '',
    a1: isEndLike ? '' : numToStr(raw.a),
    a2: isEndLike ? numToStr(raw.a) : '',
    mah: numToStr(raw.mah),
    mwh: numToStr(raw.mwh),
    notes: raw.notes ?? '',
  };
}

export const BatchTableImportSection: React.FC<BatchTableImportSectionProps> = ({
  onSaveBatch,
  onGoToRecords,
}) => {
  const [date, setDate] = useState(getTodayIsoDate());
  const [stage, setStage] = useState<MeasurementStage>('snapshot');
  const [rows, setRows] = useState<EditableBatchRow[]>([]);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [photoPayload, setPhotoPayload] = useState<{
    base64: string;
    mimeType: string;
  } | null>(null);
  const [scanMeta, setScanMeta] = useState<{
    detectedColumns: string[];
    summary: string | null;
  } | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const runTableRecognition = async (base64: string, mimeType: string) => {
    setIsAnalyzing(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const result = await analyzeBatteryTablePhoto(base64, mimeType);
      setScanMeta({
        detectedColumns: result.detectedColumns,
        summary: result.summary,
      });

      if (result.rows.length === 0) {
        setRows([]);
        setErrorMessage(
          'В таблице на фото не найдено заполненных строк с замерами. Сделайте снимок ровнее и ближе или добавьте строки вручную.'
        );
        return;
      }

      const hasBothVoltages = result.rows.some(
        (r) => r.v1 !== null && r.v2 !== null
      );
      const effectiveStage: MeasurementStage = hasBothVoltages ? 'snapshot' : stage;
      if (hasBothVoltages && stage !== 'snapshot') {
        setStage('snapshot');
      }

      setRows(
        result.rows.map((raw, idx) => mapRawRowToEditable(raw, effectiveStage, idx))
      );
      setSuccessMessage(
        `Распознано строк: ${result.rows.length}${result.summary ? ` (${result.summary})` : ''}. Проверьте значения ниже, при необходимости отредактируйте и сохраните.`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Ошибка распознавания таблицы с фото.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const prepared = await fileToResizedBase64(file, 1600);
      setPreviewUrl(prepared.previewUrl);
      setPhotoPayload({ base64: prepared.base64, mimeType: prepared.mimeType });
      await runTableRecognition(prepared.base64, prepared.mimeType);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Не удалось обработать фото таблицы.'
      );
    }
  };

  const handleSamplePhoto = async () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const res = await fetch('/assets/aistudio/IMG_20261201_041439126_HDR_c2850097.jpg');
      if (!res.ok) throw new Error('Образец фото таблицы не найден.');
      const prepared = await fileToResizedBase64(await res.blob() as File, 1600);
      setPreviewUrl(prepared.previewUrl);
      setPhotoPayload({ base64: prepared.base64, mimeType: prepared.mimeType });
      await runTableRecognition(prepared.base64, prepared.mimeType);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Не удалось загрузить образец таблицы.'
      );
    }
  };

  const handleStageChange = (nextStage: MeasurementStage) => {
    setStage(nextStage);
    setRows((prev) =>
      prev.map((row, idx) => {
        if (row.raw) {
          return {
            ...mapRawRowToEditable(row.raw, nextStage, idx),
            localId: row.localId,
            selected: row.selected,
            cellNumber: row.cellNumber,
            mr: row.mr,
            mah: row.mah,
            mwh: row.mwh,
            notes: row.notes,
          };
        }
        if (nextStage === 'start') {
          return {
            ...row,
            v1: row.v1 || row.v2,
            w1: row.w1 || row.w2,
            a1: row.a1 || row.a2,
            v2: '',
            w2: '',
            a2: '',
          };
        }
        if (nextStage === 'end') {
          return {
            ...row,
            v2: row.v2 || row.v1,
            w2: row.w2 || row.w1,
            a2: row.a2 || row.a1,
            v1: '',
            w1: '',
            a1: '',
          };
        }
        return row;
      })
    );
  };

  const updateRowField = (
    localId: string,
    field: keyof Omit<EditableBatchRow, 'localId' | 'selected' | 'raw'>,
    value: string
  ) => {
    setRows((prev) =>
      prev.map((r) => (r.localId === localId ? { ...r, [field]: value } : r))
    );
  };

  const toggleRow = (localId: string) => {
    setRows((prev) =>
      prev.map((r) => (r.localId === localId ? { ...r, selected: !r.selected } : r))
    );
  };

  const removeRow = (localId: string) => {
    setRows((prev) => prev.filter((r) => r.localId !== localId));
  };

  const addEmptyRow = () => {
    setRows((prev) => [
      ...prev,
      {
        localId: `row_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        selected: true,
        cellNumber: '',
        mr: '',
        v1: '',
        v2: '',
        w1: '',
        w2: '',
        a1: '',
        a2: '',
        mah: '',
        mwh: '',
        notes: '',
      },
    ]);
  };

  const handleReset = () => {
    setRows([]);
    setPreviewUrl(null);
    setPhotoPayload(null);
    setScanMeta(null);
    setErrorMessage(null);
    setSuccessMessage(null);
  };

  const selectedRows = rows.filter((r) => r.selected);

  const handleSaveSelected = async () => {
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!date) {
      setErrorMessage('Укажите дату для импортируемых строк.');
      return;
    }
    if (selectedRows.length === 0) {
      setErrorMessage('Выберите хотя бы одну строку для сохранения.');
      return;
    }
    if (selectedRows.some((r) => !r.cellNumber.trim())) {
      setErrorMessage('У всех выбранных строк должен быть заполнен номер АКБ (графа №).');
      return;
    }

    const isStart = stage === 'start';
    const isEnd = stage === 'end';

    const payload: Omit<BatteryRecord, 'id' | 'createdAt' | 'updatedAt'>[] =
      selectedRows.map((row) => ({
        date,
        cellNumber: row.cellNumber.trim(),
        stage,
        mr: parseOptionalNumber(row.mr),
        v1: isEnd ? null : parseOptionalNumber(row.v1),
        v2: isStart ? null : parseOptionalNumber(row.v2),
        w1: isEnd ? null : parseOptionalNumber(row.w1),
        w2: isStart ? null : parseOptionalNumber(row.w2),
        a1: isEnd ? null : parseOptionalNumber(row.a1),
        a2: isStart ? null : parseOptionalNumber(row.a2),
        mah: parseOptionalNumber(row.mah),
        mwh: parseOptionalNumber(row.mwh),
        notes: row.notes.trim() || undefined,
        source: photoPayload ? 'photo' : 'manual',
      }));

    setIsSaving(true);
    try {
      await onSaveBatch(payload);
      setSuccessMessage(
        `Успешно добавлено записей в локальную таблицу: ${payload.length}`
      );
      setRows((prev) => prev.filter((r) => !r.selected));
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Не удалось сохранить пакет записей.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 sm:text-lg">
                  Импорт таблицы с фото (несколько строк)
                </h2>
                <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                  Сфотографируйте бумажный журнал или таблицу замеров — все заполненные строки распознаются сразу для сверки и массового сохранения.
                </p>
              </div>
              <span className="lab-icon-badge" aria-hidden="true">
                <Table2 className="h-4 w-4" />
              </span>
            </div>

            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileChange}
              className="hidden"
            />
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />

            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={isAnalyzing}
                onClick={() => cameraInputRef.current?.click()}
                className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-sky-700 disabled:opacity-50"
              >
                <Camera className="h-4 w-4 shrink-0" />
                <span>Камера</span>
              </button>

              <button
                type="button"
                disabled={isAnalyzing}
                onClick={() => galleryInputRef.current?.click()}
                className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
              >
                <Upload className="h-4 w-4 shrink-0" />
                <span>Из галереи</span>
              </button>
            </div>

            <button
              type="button"
              disabled={isAnalyzing}
              onClick={handleSamplePhoto}
              className="mt-2.5 flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:border-sky-400 hover:bg-sky-50/50 hover:text-sky-700 disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4 shrink-0" />
              <span>Проверить на образце таблицы (фото журнала)</span>
            </button>
          </div>

          <div className="lg:col-span-6">
            {previewUrl ? (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
                <div className="relative">
                  <img
                    src={previewUrl}
                    alt="Фото таблицы замеров 18650"
                    className="max-h-56 w-full object-contain"
                  />
                  {isAnalyzing && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/75 text-white backdrop-blur-xs">
                      <Loader2 className="h-6 w-6 animate-spin text-sky-400" />
                      <span className="text-xs font-medium">
                        Распознаём строки таблицы...
                      </span>
                    </div>
                  )}
                </div>
                {photoPayload && !isAnalyzing && (
                  <div className="flex items-center justify-between gap-2 bg-slate-900 px-3 py-2 text-xs text-slate-300">
                    <span className="truncate">
                      {scanMeta?.detectedColumns.length
                        ? `Графы: ${scanMeta.detectedColumns.join(', ')}`
                        : 'Фото таблицы загружено'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        runTableRecognition(photoPayload.base64, photoPayload.mimeType)
                      }
                      className="font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap"
                    >
                      Повторить скан
                    </button>
                  </div>
                )}
              </div>
            ) : isAnalyzing ? (
              <div className="flex h-full min-h-[160px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-600">
                <Loader2 className="h-5 w-5 animate-spin text-sky-600" />
                <span>Загрузка и распознавание таблицы...</span>
              </div>
            ) : (
              <div className="flex h-full min-h-[160px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-center text-xs text-slate-500">
                <p className="font-medium text-slate-700">
                  Поддерживаются рукописные и печатные таблицы
                </p>
                <p className="mt-1 max-w-sm">
                  Например: <span className="font-mono">№ | MR | V1 | V2 | W | A | mAh | mWh</span>. Пустые строки без замеров пропускаются автоматически.
                </p>
              </div>
            )}
          </div>
        </div>

        {errorMessage && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        {successMessage && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
              <span>{successMessage}</span>
            </div>
            {onGoToRecords && rows.length === 0 && (
              <button
                type="button"
                onClick={onGoToRecords}
                className="rounded-lg bg-emerald-700 px-3 py-1.5 font-semibold text-white hover:bg-emerald-800"
              >
                Открыть таблицу
              </button>
            )}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Сверка и редактирование строк перед сохранением
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              V — Вольты · W — Ватты · A — Ампераж · MR — Сопр. (мОм)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={addEmptyRow}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Добавить строку</span>
            </button>

            {(rows.length > 0 || previewUrl) && (
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Сбросить</span>
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-12">
          <div className="sm:col-span-4">
            <label
              htmlFor="batch-date"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Дата для всех строк *
            </label>
            <input
              id="batch-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
            />
          </div>

          <div className="sm:col-span-8">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Этап / Режим для импорта
            </label>
            <div className="grid grid-cols-1 gap-1.5 rounded-xl bg-slate-100 p-1 sm:grid-cols-3">
              {(['start', 'end', 'snapshot'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => handleStageChange(st)}
                  className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    stage === st
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {STAGE_LABELS[st]}
                </button>
              ))}
            </div>
          </div>
        </div>

        {rows.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-8 text-center text-xs text-slate-500">
            Сфотографируйте бумажную таблицу выше или нажмите «Добавить строку», чтобы заполнить несколько замеров за один раз.
          </div>
        ) : (
          <>
            <div className="mt-4 flex items-center justify-between text-xs text-slate-600">
              <label className="inline-flex items-center gap-2 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={rows.length > 0 && selectedRows.length === rows.length}
                  onChange={() => {
                    const nextState = selectedRows.length !== rows.length;
                    setRows((prev) =>
                      prev.map((r) => ({ ...r, selected: nextState }))
                    );
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-600"
                />
                <span>
                  Выбрано строк: <strong className="font-mono">{selectedRows.length}</strong> из{' '}
                  <span className="font-mono">{rows.length}</span>
                </span>
              </label>
            </div>

            <div className="mt-2 overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="px-2.5 py-2.5 w-8" />
                    <th className="px-2 py-2.5 whitespace-nowrap">№ *</th>
                    <th className="px-2 py-2.5 whitespace-nowrap">MR (мОм)</th>
                    {stage !== 'end' && (
                      <th className="px-2 py-2.5 whitespace-nowrap">V1 (Вольт)</th>
                    )}
                    {stage !== 'start' && (
                      <th className="px-2 py-2.5 whitespace-nowrap">V2 (Вольт)</th>
                    )}
                    {stage !== 'end' && (
                      <th className="px-2 py-2.5 whitespace-nowrap">W1 (Ватт)</th>
                    )}
                    {stage !== 'start' && (
                      <th className="px-2 py-2.5 whitespace-nowrap">W2 (Ватт)</th>
                    )}
                    {stage !== 'end' && (
                      <th className="px-2 py-2.5 whitespace-nowrap">A1 (Ампер)</th>
                    )}
                    {stage !== 'start' && (
                      <th className="px-2 py-2.5 whitespace-nowrap">A2 (Ампер)</th>
                    )}
                    <th className="px-2 py-2.5 whitespace-nowrap">mAh</th>
                    <th className="px-2 py-2.5 whitespace-nowrap">mWh</th>
                    <th className="px-2 py-2.5 whitespace-nowrap">Примечание</th>
                    <th className="px-2 py-2.5 w-9" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((row) => (
                    <tr
                      key={row.localId}
                      className={row.selected ? 'bg-white' : 'bg-slate-50/70 opacity-60'}
                    >
                      <td className="px-2.5 py-2">
                        <input
                          type="checkbox"
                          checked={row.selected}
                          onChange={() => toggleRow(row.localId)}
                          className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-600"
                        />
                      </td>
                      <td className="px-1.5 py-2">
                        <input
                          type="text"
                          value={row.cellNumber}
                          placeholder="1"
                          onChange={(e) =>
                            updateRowField(row.localId, 'cellNumber', e.target.value)
                          }
                          className="w-16 min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 font-mono text-xs font-bold text-slate-900"
                        />
                      </td>
                      <td className="px-1.5 py-2">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={row.mr}
                          placeholder="—"
                          onChange={(e) =>
                            updateRowField(row.localId, 'mr', e.target.value)
                          }
                          className="w-16 min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 font-mono text-xs text-slate-900"
                        />
                      </td>
                      {stage !== 'end' && (
                        <td className="px-1.5 py-2">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.v1}
                            placeholder="—"
                            onChange={(e) =>
                              updateRowField(row.localId, 'v1', e.target.value)
                            }
                            className="w-16 min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 font-mono text-xs text-slate-900"
                          />
                        </td>
                      )}
                      {stage !== 'start' && (
                        <td className="px-1.5 py-2">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.v2}
                            placeholder="—"
                            onChange={(e) =>
                              updateRowField(row.localId, 'v2', e.target.value)
                            }
                            className="w-16 min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 font-mono text-xs text-slate-900"
                          />
                        </td>
                      )}
                      {stage !== 'end' && (
                        <td className="px-1.5 py-2">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.w1}
                            placeholder="—"
                            onChange={(e) =>
                              updateRowField(row.localId, 'w1', e.target.value)
                            }
                            className="w-16 min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 font-mono text-xs text-slate-900"
                          />
                        </td>
                      )}
                      {stage !== 'start' && (
                        <td className="px-1.5 py-2">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.w2}
                            placeholder="—"
                            onChange={(e) =>
                              updateRowField(row.localId, 'w2', e.target.value)
                            }
                            className="w-16 min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 font-mono text-xs text-slate-900"
                          />
                        </td>
                      )}
                      {stage !== 'end' && (
                        <td className="px-1.5 py-2">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.a1}
                            placeholder="—"
                            onChange={(e) =>
                              updateRowField(row.localId, 'a1', e.target.value)
                            }
                            className="w-16 min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 font-mono text-xs text-slate-900"
                          />
                        </td>
                      )}
                      {stage !== 'start' && (
                        <td className="px-1.5 py-2">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.a2}
                            placeholder="—"
                            onChange={(e) =>
                              updateRowField(row.localId, 'a2', e.target.value)
                            }
                            className="w-16 min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 font-mono text-xs text-slate-900"
                          />
                        </td>
                      )}
                      <td className="px-1.5 py-2">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={row.mah}
                          placeholder="—"
                          onChange={(e) =>
                            updateRowField(row.localId, 'mah', e.target.value)
                          }
                          className="w-18 min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 font-mono text-xs font-semibold text-sky-700"
                        />
                      </td>
                      <td className="px-1.5 py-2">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={row.mwh}
                          placeholder="—"
                          onChange={(e) =>
                            updateRowField(row.localId, 'mwh', e.target.value)
                          }
                          className="w-18 min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 font-mono text-xs text-slate-900"
                        />
                      </td>
                      <td className="px-1.5 py-2">
                        <input
                          type="text"
                          value={row.notes}
                          placeholder="Заметка..."
                          onChange={(e) =>
                            updateRowField(row.localId, 'notes', e.target.value)
                          }
                          className="w-32 min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-900"
                        />
                      </td>
                      <td className="px-1.5 py-2 text-right">
                        <button
                          type="button"
                          aria-label="Удалить строку"
                          onClick={() => removeRow(row.localId)}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={isSaving || isAnalyzing || selectedRows.length === 0}
                onClick={handleSaveSelected}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 sm:w-auto"
              >
                {isSaving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                <span>Сохранить выбранные ({selectedRows.length})</span>
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
};

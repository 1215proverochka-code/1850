import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Save,
  Sparkles,
  Table2,
  Upload,
} from 'lucide-react';
import type {
  BatteryRecord,
  MeasurementStage,
  PhotoAnalysisResult,
} from '../types/battery';
import { formatRuDate, getTodayIsoDate } from '../services/localStorageDb';
import { STAGE_LABELS } from '../services/exportService';
import {
  analyzeBatteryPhoto,
  fileToResizedBase64,
} from '../services/photoApi';
import { BatchTableImportSection } from './BatchTableImportSection';

interface RecordEntryViewProps {
  existingRecords: BatteryRecord[];
  editingRecord: BatteryRecord | null;
  preselectedCellNumber?: string;
  onSave: (
    payload: Omit<BatteryRecord, 'id' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  onSaveBatch: (
    batch: Omit<BatteryRecord, 'id' | 'createdAt' | 'updatedAt'>[]
  ) => Promise<void>;
  onGoToRecords: () => void;
  onCancelEdit: () => void;
}

interface EntryFormState {
  date: string;
  cellNumber: string;
  stage: MeasurementStage;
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

const createEmptyForm = (cellNumber = ''): EntryFormState => ({
  date: getTodayIsoDate(),
  cellNumber,
  stage: 'snapshot',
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
});

function parseNumericField(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

export const RecordEntryView: React.FC<RecordEntryViewProps> = ({
  existingRecords,
  editingRecord,
  preselectedCellNumber,
  onSave,
  onSaveBatch,
  onGoToRecords,
  onCancelEdit,
}) => {
  const [entryMode, setEntryMode] = useState<'single' | 'batch_table'>('single');

  const inferStage = (rec: BatteryRecord): MeasurementStage => {
    if (rec.v1 !== null && rec.v2 !== null) return 'snapshot';
    if (rec.stage) return rec.stage;
    if (rec.v2 === null) {
      return rec.v1 === null ? 'snapshot' : 'start';
    }
    return 'end';
  };

  const [form, setForm] = useState<EntryFormState>(() =>
    editingRecord
      ? {
          date: editingRecord.date,
          cellNumber: editingRecord.cellNumber,
          stage: inferStage(editingRecord),
          mr: editingRecord.mr === null ? '' : String(editingRecord.mr),
          v1: editingRecord.v1 === null ? '' : String(editingRecord.v1),
          v2: editingRecord.v2 === null ? '' : String(editingRecord.v2),
          w1: editingRecord.w1 === null ? '' : String(editingRecord.w1),
          w2: editingRecord.w2 === null ? '' : String(editingRecord.w2),
          a1: editingRecord.a1 === null ? '' : String(editingRecord.a1),
          a2: editingRecord.a2 === null ? '' : String(editingRecord.a2),
          mah: editingRecord.mah === null ? '' : String(editingRecord.mah),
          mwh: editingRecord.mwh === null ? '' : String(editingRecord.mwh),
          notes: editingRecord.notes ?? '',
        }
      : createEmptyForm(preselectedCellNumber ?? '')
  );

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [photoPayload, setPhotoPayload] = useState<{
    base64: string;
    mimeType: string;
  } | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [lastAnalysis, setLastAnalysis] = useState<PhotoAnalysisResult | null>(null);
  const [highlightedFields, setHighlightedFields] = useState<Set<string>>(new Set());
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [targetEditId, setTargetEditId] = useState<string | undefined>(editingRecord?.id);
  const [usedPhoto, setUsedPhoto] = useState(false);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (editingRecord) {
      setEntryMode('single');
      setForm({
        date: editingRecord.date,
        cellNumber: editingRecord.cellNumber,
        stage: inferStage(editingRecord),
        mr: editingRecord.mr === null ? '' : String(editingRecord.mr),
        v1: editingRecord.v1 === null ? '' : String(editingRecord.v1),
        v2: editingRecord.v2 === null ? '' : String(editingRecord.v2),
        w1: editingRecord.w1 === null ? '' : String(editingRecord.w1),
        w2: editingRecord.w2 === null ? '' : String(editingRecord.w2),
        a1: editingRecord.a1 === null ? '' : String(editingRecord.a1),
        a2: editingRecord.a2 === null ? '' : String(editingRecord.a2),
        mah: editingRecord.mah === null ? '' : String(editingRecord.mah),
        mwh: editingRecord.mwh === null ? '' : String(editingRecord.mwh),
        notes: editingRecord.notes ?? '',
      });
      setTargetEditId(editingRecord.id);
      setHighlightedFields(new Set());
      setErrorMessage(null);
      setSuccessMessage(null);
    } else if (preselectedCellNumber) {
      setForm((prev) => ({ ...prev, cellNumber: preselectedCellNumber }));
      setTargetEditId(undefined);
    }
  }, [editingRecord, preselectedCellNumber]);

  const recentCellNumbers = useMemo(() => {
    const set = new Set<string>();
    for (const r of existingRecords) {
      if (r.cellNumber.trim()) set.add(r.cellNumber.trim());
    }
    return Array.from(set)
      .sort((a, b) => a.localeCompare(b, 'ru', { numeric: true }))
      .slice(0, 12);
  }, [existingRecords]);

  const openStartRecordForCell = useMemo(() => {
    if (editingRecord || form.stage !== 'end') return null;
    const cell = form.cellNumber.trim();
    if (!cell) return null;
    return (
      existingRecords.find(
        (r) =>
          r.cellNumber.trim().toLowerCase() === cell.toLowerCase() &&
          (r.stage === 'start' || (!r.stage && r.v1 !== null && r.v2 === null))
      ) ?? null
    );
  }, [editingRecord, existingRecords, form.cellNumber, form.stage]);

  const applyPhotoAnalysis = (
    res: PhotoAnalysisResult,
    currentStage: MeasurementStage
  ) => {
    const prevHighlights = highlightedFields;
    const newHighlights = new Set<string>();

    setForm((prev) => {
      const next = { ...prev };
      if (res.cellNumber) {
        next.cellNumber = res.cellNumber;
        newHighlights.add('cellNumber');
      }
      if (res.mr !== null) {
        next.mr = String(res.mr);
        newHighlights.add('mr');
      }

      if (res.voltage !== null) {
        const val = String(res.voltage);
        if (currentStage === 'start') {
          next.v1 = val;
          next.v2 = '';
          newHighlights.add('v1');
        } else if (currentStage === 'end') {
          next.v2 = val;
          next.v1 = '';
          newHighlights.add('v2');
        } else if (!next.v1 || prevHighlights.has('v1')) {
          next.v1 = val;
          newHighlights.add('v1');
        } else if (!next.v2 || prevHighlights.has('v2')) {
          next.v2 = val;
          newHighlights.add('v2');
        } else {
          next.v1 = val;
          newHighlights.add('v1');
        }
      } else if (currentStage === 'start') {
        next.v2 = '';
      } else if (currentStage === 'end') {
        next.v1 = '';
      }

      if (res.w !== null) {
        const val = String(res.w);
        if (currentStage === 'start') {
          next.w1 = val;
          next.w2 = '';
          newHighlights.add('w1');
        } else if (currentStage === 'end') {
          next.w2 = val;
          next.w1 = '';
          newHighlights.add('w2');
        } else if (!next.w1 || prevHighlights.has('w1')) {
          next.w1 = val;
          newHighlights.add('w1');
        } else if (!next.w2 || prevHighlights.has('w2')) {
          next.w2 = val;
          newHighlights.add('w2');
        } else {
          next.w1 = val;
          newHighlights.add('w1');
        }
      } else if (currentStage === 'start') {
        next.w2 = '';
      } else if (currentStage === 'end') {
        next.w1 = '';
      }

      if (res.a !== null) {
        const val = String(res.a);
        if (currentStage === 'start') {
          next.a1 = val;
          next.a2 = '';
          newHighlights.add('a1');
        } else if (currentStage === 'end') {
          next.a2 = val;
          next.a1 = '';
          newHighlights.add('a2');
        } else if (!next.a1 || prevHighlights.has('a1')) {
          next.a1 = val;
          newHighlights.add('a1');
        } else if (!next.a2 || prevHighlights.has('a2')) {
          next.a2 = val;
          newHighlights.add('a2');
        } else {
          next.a1 = val;
          newHighlights.add('a1');
        }
      } else if (currentStage === 'start') {
        next.a2 = '';
      } else if (currentStage === 'end') {
        next.a1 = '';
      }

      if (res.mah !== null) {
        next.mah = String(res.mah);
        newHighlights.add('mah');
      }
      if (res.mwh !== null) {
        next.mwh = String(res.mwh);
        newHighlights.add('mwh');
      }
      if (res.testerMode && !next.notes) {
        next.notes = `Режим: ${res.testerMode}`;
      }
      return next;
    });

    setHighlightedFields(newHighlights);
  };

  const handleStageSwitch = (nextStage: MeasurementStage) => {
    setForm((prev) => {
      const next = { ...prev, stage: nextStage };
      if (nextStage === 'start') {
        next.v1 =
          lastAnalysis?.voltage !== null && lastAnalysis?.voltage !== undefined
            ? String(lastAnalysis.voltage)
            : prev.v1 || prev.v2;
        next.w1 =
          lastAnalysis?.w !== null && lastAnalysis?.w !== undefined
            ? String(lastAnalysis.w)
            : prev.w1 || prev.w2;
        next.a1 =
          lastAnalysis?.a !== null && lastAnalysis?.a !== undefined
            ? String(lastAnalysis.a)
            : prev.a1 || prev.a2;
        next.v2 = '';
        next.w2 = '';
        next.a2 = '';
      } else if (nextStage === 'end') {
        next.v2 =
          lastAnalysis?.voltage !== null && lastAnalysis?.voltage !== undefined
            ? String(lastAnalysis.voltage)
            : prev.v2 || prev.v1;
        next.w2 =
          lastAnalysis?.w !== null && lastAnalysis?.w !== undefined
            ? String(lastAnalysis.w)
            : prev.w2 || prev.w1;
        next.a2 =
          lastAnalysis?.a !== null && lastAnalysis?.a !== undefined
            ? String(lastAnalysis.a)
            : prev.a2 || prev.a1;
        next.v1 = '';
        next.w1 = '';
        next.a1 = '';
      } else {
        if (
          lastAnalysis?.voltage !== null &&
          lastAnalysis?.voltage !== undefined &&
          !next.v1 &&
          !next.v2
        ) {
          next.v1 = String(lastAnalysis.voltage);
        }
        if (
          lastAnalysis?.w !== null &&
          lastAnalysis?.w !== undefined &&
          !next.w1 &&
          !next.w2
        ) {
          next.w1 = String(lastAnalysis.w);
        }
        if (
          lastAnalysis?.a !== null &&
          lastAnalysis?.a !== undefined &&
          !next.a1 &&
          !next.a2
        ) {
          next.a1 = String(lastAnalysis.a);
        }
      }
      return next;
    });

    if (lastAnalysis) {
      setHighlightedFields((prev) => {
        const next = new Set(prev);
        next.delete('v1');
        next.delete('v2');
        next.delete('w1');
        next.delete('w2');
        next.delete('a1');
        next.delete('a2');
        const suffix = nextStage === 'end' ? '2' : '1';
        if (lastAnalysis.voltage !== null) next.add(`v${suffix}`);
        if (lastAnalysis.w !== null) next.add(`w${suffix}`);
        if (lastAnalysis.a !== null) next.add(`a${suffix}`);
        return next;
      });
    }
  };

  const runPhotoRecognition = async (base64: string, mimeType: string) => {
    setIsAnalyzing(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const result = await analyzeBatteryPhoto(base64, mimeType);
      setLastAnalysis(result);
      setUsedPhoto(true);
      applyPhotoAnalysis(result, form.stage);

      const filledCount = [
        result.cellNumber,
        result.mr,
        result.voltage,
        result.w,
        result.a,
        result.mah,
        result.mwh,
      ].filter((v) => v !== null && v !== '').length;

      if (filledCount === 0) {
        setErrorMessage(
          'На фото не удалось разобрать цифры. Сделайте снимок ближе и чётче или введите данные вручную.'
        );
      } else {
        setSuccessMessage(
          result.notes
            ? `Поля заполнены (${filledCount}): ${result.notes}. Сверьте данные ниже, при необходимости поправьте и нажмите «Сохранить».`
            : `Поля заполнены (${filledCount}). Сверьте данные ниже, при необходимости поправьте и нажмите «Сохранить».`
        );
        setTimeout(() => {
          formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 120);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Ошибка распознавания фото.'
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
      const prepared = await fileToResizedBase64(file);
      setPreviewUrl(prepared.previewUrl);
      setPhotoPayload({ base64: prepared.base64, mimeType: prepared.mimeType });
      await runPhotoRecognition(prepared.base64, prepared.mimeType);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Не удалось обработать выбранное изображение.'
      );
    }
  };

  const handleSamplePhoto = async () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const res = await fetch('/assets/aistudio/IMG_20261201_041420143_HDR_53562929.jpg');
      if (!res.ok) throw new Error('Образец фото не найден.');
      const prepared = await fileToResizedBase64((await res.blob()) as File);
      setPreviewUrl(prepared.previewUrl);
      setPhotoPayload({ base64: prepared.base64, mimeType: prepared.mimeType });
      await runPhotoRecognition(prepared.base64, prepared.mimeType);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Не удалось загрузить пример фото.'
      );
    }
  };

  const handleClearOrCancel = () => {
    setForm(createEmptyForm());
    setPreviewUrl(null);
    setPhotoPayload(null);
    setLastAnalysis(null);
    setHighlightedFields(new Set());
    setErrorMessage(null);
    setSuccessMessage(null);
    setTargetEditId(undefined);
    setUsedPhoto(false);
    if (editingRecord) onCancelEdit();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!form.cellNumber.trim()) {
      setErrorMessage('Укажите порядковый номер АКБ (графа №).');
      return;
    }
    if (!form.date) {
      setErrorMessage('Укажите дату замера.');
      return;
    }

    const isStart = form.stage === 'start';
    const isEnd = form.stage === 'end';

    setIsSaving(true);
    try {
      await onSave(
        {
          date: form.date,
          cellNumber: form.cellNumber.trim(),
          stage: form.stage,
          mr: parseNumericField(form.mr),
          v1: isEnd ? null : parseNumericField(form.v1),
          v2: isStart ? null : parseNumericField(form.v2),
          w1: isEnd ? null : parseNumericField(form.w1),
          w2: isStart ? null : parseNumericField(form.w2),
          a1: isEnd ? null : parseNumericField(form.a1),
          a2: isStart ? null : parseNumericField(form.a2),
          mah: parseNumericField(form.mah),
          mwh: parseNumericField(form.mwh),
          notes: form.notes.trim() || undefined,
          source: usedPhoto ? 'photo' : editingRecord?.source ?? 'manual',
        },
        targetEditId
      );

      setSuccessMessage(
        targetEditId
          ? 'Запись обновлена в локальной таблице.'
          : 'Замер сохранён в локальную таблицу.'
      );

      if (!editingRecord) {
        setForm(createEmptyForm());
        setPreviewUrl(null);
        setPhotoPayload(null);
        setLastAnalysis(null);
        setHighlightedFields(new Set());
        setTargetEditId(undefined);
        setUsedPhoto(false);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Не удалось сохранить запись.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const fieldHighlightClass = (field: string) =>
    highlightedFields.has(field)
      ? 'border-emerald-500 bg-emerald-50/30'
      : 'border-slate-300 bg-white';

  return (
    <div className="space-y-5">
      {!editingRecord && (
        <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-slate-200 bg-white p-1.5 sm:inline-grid sm:grid-cols-2">
          <button
            type="button"
            onClick={() => setEntryMode('single')}
            className={`inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              entryMode === 'single'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Camera className="h-4 w-4 shrink-0" />
            <span>1 АКБ (экран тестера)</span>
          </button>

          <button
            type="button"
            onClick={() => setEntryMode('batch_table')}
            className={`inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              entryMode === 'batch_table'
                ? 'bg-sky-600 text-white'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Table2 className="h-4 w-4 shrink-0" />
            <span>Таблица (несколько строк)</span>
          </button>
        </div>
      )}

      {entryMode === 'batch_table' && !editingRecord ? (
        <BatchTableImportSection
          onSaveBatch={onSaveBatch}
          onGoToRecords={onGoToRecords}
        />
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <section className="lg:col-span-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900 sm:text-lg">
                    Распознавание по фото тестера
                  </h2>
                  <p className="mt-1 text-xs text-slate-500 leading-relaxed">
                    Сфотографируйте экран тестера и номер на АКБ (цифрой или прописью) — значения заполнят поля таблицы ниже для сверки и сохранения.
                  </p>
                </div>
                <span className="lab-icon-badge" aria-hidden="true">
                  <Camera className="h-4 w-4" />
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
                <span>Проверить на образце фото тестера (АКБ №2)</span>
              </button>

              {errorMessage && (
                <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {successMessage && (
                <div className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
                  <span>{successMessage}</span>
                </div>
              )}

              {previewUrl && (
                <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
                  <div className="relative">
                    <img
                      src={previewUrl}
                      alt="Фото тестера 18650 для распознавания"
                      className="max-h-56 w-full object-contain"
                    />
                    {isAnalyzing && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/75 text-white backdrop-blur-xs">
                        <Loader2 className="h-6 w-6 animate-spin text-sky-400" />
                        <span className="text-xs font-medium">
                          Распознаём показания и номер АКБ...
                        </span>
                      </div>
                    )}
                  </div>
                  {photoPayload && !isAnalyzing && (
                    <div className="flex items-center justify-between gap-2 bg-slate-900 px-3 py-2 text-xs text-slate-300">
                      <span className="truncate">
                        {lastAnalysis?.testerMode
                          ? `Тестер: ${lastAnalysis.testerMode}`
                          : 'Фото загружено'}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          runPhotoRecognition(
                            photoPayload.base64,
                            photoPayload.mimeType
                          )
                        }
                        className="font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap"
                      >
                        Повторить скан
                      </button>
                    </div>
                  )}
                </div>
              )}

              {!previewUrl && isAnalyzing && (
                <div className="mt-3 flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 py-6 text-sm text-slate-600">
                  <Loader2 className="h-5 w-5 animate-spin text-sky-600" />
                  <span>Обработка фото...</span>
                </div>
              )}
            </div>
          </section>

          <section ref={formRef} className="lg:col-span-7">
            <form
              onSubmit={handleSubmit}
              className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900 sm:text-lg">
                    {editingRecord
                      ? `Редактирование строки · АКБ №${editingRecord.cellNumber}`
                      : targetEditId
                      ? `Завершение замера · АКБ №${form.cellNumber}`
                      : 'Таблица ввода и сверки данных АКБ 18650'}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {form.stage === 'start' &&
                      'Начало зарядки: V1 (вольты), W1 (ватты), A1 (ампераж)'}
                    {form.stage === 'end' &&
                      'Конец зарядки: V2 (вольты), W2 (ватты), A2 (ампераж)'}
                    {form.stage === 'snapshot' &&
                      'Фиксация: V — вольты, W — ватты, A — ампераж (общие поля)'}
                  </p>
                </div>

                {(editingRecord ||
                  targetEditId ||
                  previewUrl ||
                  form.cellNumber ||
                  form.mr ||
                  form.mah) && (
                  <button
                    type="button"
                    onClick={handleClearOrCancel}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{editingRecord ? 'Отмена' : 'Очистить'}</span>
                  </button>
                )}
              </div>

              {openStartRecordForCell && !targetEditId && (
                <div className="mt-4 rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-xs text-slate-700">
                  Для АКБ <strong className="font-mono">№{openStartRecordForCell.cellNumber}</strong>{' '}
                  уже записано «Начало зарядки» от{' '}
                  <span className="font-mono">
                    {formatRuDate(openStartRecordForCell.date)}
                  </span>{' '}
                  (V1 ={' '}
                  <span className="font-mono">
                    {openStartRecordForCell.v1} Вольт
                  </span>
                  ). После сохранения окончания они автоматически объединятся в полный цикл в статистике.
                </div>
              )}

              <div className="mt-4">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Этап / Тип фиксации в таблице
                </label>
                <div className="grid grid-cols-1 gap-1.5 rounded-xl bg-slate-100 p-1 sm:grid-cols-3">
                  {(['start', 'end', 'snapshot'] as const).map((st) => {
                    const active = form.stage === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => handleStageSwitch(st)}
                        className={`min-h-[44px] rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {STAGE_LABELS[st]}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500">
                  {form.stage === 'start' &&
                    'Начало зарядки: заполняются V1 (вольты), W1 (ватты), A1 (ампераж); поля окончания скрыты.'}
                  {form.stage === 'end' &&
                    'Конец зарядки: заполняются V2 (вольты), W2 (ватты), A2 (ампераж); поля начала скрыты.'}
                  {form.stage === 'snapshot' &&
                    'Фиксация данных: общие поля для разового замера или полной записи (отдельная статистика).'}
                </p>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="field-date"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Дата *
                  </label>
                  <input
                    id="field-date"
                    type="date"
                    required
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="field-cell"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    № (Цифрой или словом с АКБ) *
                  </label>
                  <input
                    id="field-cell"
                    type="text"
                    required
                    placeholder="Например: 1, 2, 14 или прописью"
                    value={form.cellNumber}
                    onChange={(e) =>
                      setForm({ ...form, cellNumber: e.target.value })
                    }
                    className={`w-full min-h-[44px] rounded-xl border px-3 py-2 font-mono text-sm font-semibold text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:text-slate-400 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20 ${fieldHighlightClass('cellNumber')}`}
                  />
                  {recentCellNumbers.length > 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-slate-400">
                        Быстрый выбор:
                      </span>
                      {recentCellNumbers.map((cell) => (
                        <button
                          key={cell}
                          type="button"
                          onClick={() => setForm({ ...form, cellNumber: cell })}
                          className={`min-h-[30px] rounded-md border px-2 py-0.5 font-mono text-xs transition-colors ${
                            form.cellNumber === cell
                              ? 'border-sky-600 bg-sky-50 font-semibold text-sky-700'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300'
                          }`}
                        >
                          №{cell}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {form.stage === 'start' && (
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <label
                      htmlFor="field-mr"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      MR <span className="font-normal text-slate-400">(Сопр., мОм)</span>
                    </label>
                    <input
                      id="field-mr"
                      type="text"
                      inputMode="decimal"
                      placeholder="39"
                      value={form.mr}
                      onChange={(e) => setForm({ ...form, mr: e.target.value })}
                      className={`w-full min-h-[44px] rounded-xl border px-3 py-2 font-mono text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20 ${fieldHighlightClass('mr')}`}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="field-v1"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      V1 <span className="font-normal text-slate-400">(Вольты нач.)</span>
                    </label>
                    <input
                      id="field-v1"
                      type="text"
                      inputMode="decimal"
                      placeholder="3.45"
                      value={form.v1}
                      onChange={(e) => setForm({ ...form, v1: e.target.value })}
                      className={`w-full min-h-[44px] rounded-xl border px-3 py-2 font-mono text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20 ${
                        highlightedFields.has('v1')
                          ? 'border-emerald-500 bg-emerald-50/30'
                          : 'border-sky-500 bg-sky-50/30'
                      }`}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="field-w1"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      W1 <span className="font-normal text-slate-400">(Ватты нач.)</span>
                    </label>
                    <input
                      id="field-w1"
                      type="text"
                      inputMode="decimal"
                      placeholder="1.79"
                      value={form.w1}
                      onChange={(e) => setForm({ ...form, w1: e.target.value })}
                      className={`w-full min-h-[44px] rounded-xl border px-3 py-2 font-mono text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20 ${
                        highlightedFields.has('w1')
                          ? 'border-emerald-500 bg-emerald-50/30'
                          : 'border-sky-500 bg-sky-50/30'
                      }`}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="field-a1"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      A1 <span className="font-normal text-slate-400">(Ампераж нач.)</span>
                    </label>
                    <input
                      id="field-a1"
                      type="text"
                      inputMode="decimal"
                      placeholder="0.43"
                      value={form.a1}
                      onChange={(e) => setForm({ ...form, a1: e.target.value })}
                      className={`w-full min-h-[44px] rounded-xl border px-3 py-2 font-mono text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20 ${
                        highlightedFields.has('a1')
                          ? 'border-emerald-500 bg-emerald-50/30'
                          : 'border-sky-500 bg-sky-50/30'
                      }`}
                    />
                  </div>
                </div>
              )}

              {form.stage === 'end' && (
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <label
                      htmlFor="field-mr"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      MR <span className="font-normal text-slate-400">(Сопр., мОм)</span>
                    </label>
                    <input
                      id="field-mr"
                      type="text"
                      inputMode="decimal"
                      placeholder="39"
                      value={form.mr}
                      onChange={(e) => setForm({ ...form, mr: e.target.value })}
                      className={`w-full min-h-[44px] rounded-xl border px-3 py-2 font-mono text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20 ${fieldHighlightClass('mr')}`}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="field-v2"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      V2 <span className="font-normal text-slate-400">(Вольты кон.)</span>
                    </label>
                    <input
                      id="field-v2"
                      type="text"
                      inputMode="decimal"
                      placeholder="4.18"
                      value={form.v2}
                      onChange={(e) => setForm({ ...form, v2: e.target.value })}
                      className={`w-full min-h-[44px] rounded-xl border px-3 py-2 font-mono text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20 ${
                        highlightedFields.has('v2')
                          ? 'border-emerald-500 bg-emerald-50/30'
                          : 'border-sky-500 bg-sky-50/30'
                      }`}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="field-w2"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      W2 <span className="font-normal text-slate-400">(Ватты кон.)</span>
                    </label>
                    <input
                      id="field-w2"
                      type="text"
                      inputMode="decimal"
                      placeholder="0.45"
                      value={form.w2}
                      onChange={(e) => setForm({ ...form, w2: e.target.value })}
                      className={`w-full min-h-[44px] rounded-xl border px-3 py-2 font-mono text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20 ${
                        highlightedFields.has('w2')
                          ? 'border-emerald-500 bg-emerald-50/30'
                          : 'border-sky-500 bg-sky-50/30'
                      }`}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="field-a2"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      A2 <span className="font-normal text-slate-400">(Ампераж кон.)</span>
                    </label>
                    <input
                      id="field-a2"
                      type="text"
                      inputMode="decimal"
                      placeholder="0.11"
                      value={form.a2}
                      onChange={(e) => setForm({ ...form, a2: e.target.value })}
                      className={`w-full min-h-[44px] rounded-xl border px-3 py-2 font-mono text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20 ${
                        highlightedFields.has('a2')
                          ? 'border-emerald-500 bg-emerald-50/30'
                          : 'border-sky-500 bg-sky-50/30'
                      }`}
                    />
                  </div>
                </div>
              )}

              {form.stage === 'snapshot' && (
                <>
                  <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label
                        htmlFor="field-mr"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        MR <span className="font-normal text-slate-400">(Сопр., мОм)</span>
                      </label>
                      <input
                        id="field-mr"
                        type="text"
                        inputMode="decimal"
                        placeholder="39"
                        value={form.mr}
                        onChange={(e) => setForm({ ...form, mr: e.target.value })}
                        className={`w-full min-h-[44px] rounded-xl border px-3 py-2 font-mono text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20 ${fieldHighlightClass('mr')}`}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="field-v1"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        V1 <span className="font-normal text-slate-400">(Вольты нач.)</span>
                      </label>
                      <input
                        id="field-v1"
                        type="text"
                        inputMode="decimal"
                        placeholder="3.45"
                        value={form.v1}
                        onChange={(e) => setForm({ ...form, v1: e.target.value })}
                        className={`w-full min-h-[44px] rounded-xl border px-3 py-2 font-mono text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20 ${fieldHighlightClass('v1')}`}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="field-v2"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        V2 <span className="font-normal text-slate-400">(Вольты кон.)</span>
                      </label>
                      <input
                        id="field-v2"
                        type="text"
                        inputMode="decimal"
                        placeholder="4.18"
                        value={form.v2}
                        onChange={(e) => setForm({ ...form, v2: e.target.value })}
                        className={`w-full min-h-[44px] rounded-xl border px-3 py-2 font-mono text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20 ${fieldHighlightClass('v2')}`}
                      />
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div>
                      <label
                        htmlFor="field-w1"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        W1 <span className="font-normal text-slate-400">(Ватты нач.)</span>
                      </label>
                      <input
                        id="field-w1"
                        type="text"
                        inputMode="decimal"
                        placeholder="1.79"
                        value={form.w1}
                        onChange={(e) => setForm({ ...form, w1: e.target.value })}
                        className={`w-full min-h-[44px] rounded-xl border px-3 py-2 font-mono text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20 ${fieldHighlightClass('w1')}`}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="field-w2"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        W2 <span className="font-normal text-slate-400">(Ватты кон.)</span>
                      </label>
                      <input
                        id="field-w2"
                        type="text"
                        inputMode="decimal"
                        placeholder="0.45"
                        value={form.w2}
                        onChange={(e) => setForm({ ...form, w2: e.target.value })}
                        className={`w-full min-h-[44px] rounded-xl border px-3 py-2 font-mono text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20 ${fieldHighlightClass('w2')}`}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="field-a1"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        A1 <span className="font-normal text-slate-400">(Ампераж нач.)</span>
                      </label>
                      <input
                        id="field-a1"
                        type="text"
                        inputMode="decimal"
                        placeholder="0.43"
                        value={form.a1}
                        onChange={(e) => setForm({ ...form, a1: e.target.value })}
                        className={`w-full min-h-[44px] rounded-xl border px-3 py-2 font-mono text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20 ${fieldHighlightClass('a1')}`}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="field-a2"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        A2 <span className="font-normal text-slate-400">(Ампераж кон.)</span>
                      </label>
                      <input
                        id="field-a2"
                        type="text"
                        inputMode="decimal"
                        placeholder="0.11"
                        value={form.a2}
                        onChange={(e) => setForm({ ...form, a2: e.target.value })}
                        className={`w-full min-h-[44px] rounded-xl border px-3 py-2 font-mono text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20 ${fieldHighlightClass('a2')}`}
                      />
                    </div>
                  </div>
                </>
              )}

              <div className="mt-4 grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="field-mah"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    mAh <span className="font-normal text-slate-400">(Ёмкость, мАч)</span>
                  </label>
                  <input
                    id="field-mah"
                    type="text"
                    inputMode="decimal"
                    placeholder="894"
                    value={form.mah}
                    onChange={(e) => setForm({ ...form, mah: e.target.value })}
                    className={`w-full min-h-[44px] rounded-xl border px-3 py-2 font-mono text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20 ${fieldHighlightClass('mah')}`}
                  />
                </div>
                <div>
                  <label
                    htmlFor="field-mwh"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    mWh <span className="font-normal text-slate-400">(Энергия, мВт·ч)</span>
                  </label>
                  <input
                    id="field-mwh"
                    type="text"
                    inputMode="decimal"
                    placeholder="3321"
                    value={form.mwh}
                    onChange={(e) => setForm({ ...form, mwh: e.target.value })}
                    className={`w-full min-h-[44px] rounded-xl border px-3 py-2 font-mono text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20 ${fieldHighlightClass('mwh')}`}
                  />
                </div>
              </div>

              <div className="mt-4">
                <label
                  htmlFor="field-notes"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Примечание (необязательно)
                </label>
                <input
                  id="field-notes"
                  type="text"
                  placeholder="Например: разряд до 3.0V, синяя термоусадка, цикл 2"
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                />
              </div>

              <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-slate-50/80">
                <table className="w-full border-collapse text-left text-[11px]">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="px-2.5 py-1.5 font-medium whitespace-nowrap">Дата</th>
                      <th className="px-2.5 py-1.5 font-medium whitespace-nowrap">№</th>
                      <th className="px-2.5 py-1.5 font-medium whitespace-nowrap">Этап</th>
                      <th className="px-2.5 py-1.5 text-right font-medium whitespace-nowrap">
                        MR (мОм)
                      </th>
                      {form.stage !== 'end' && (
                        <th className="px-2.5 py-1.5 text-right font-medium whitespace-nowrap">
                          V1 (Вольт)
                        </th>
                      )}
                      {form.stage !== 'start' && (
                        <th className="px-2.5 py-1.5 text-right font-medium whitespace-nowrap">
                          V2 (Вольт)
                        </th>
                      )}
                      {form.stage !== 'end' && (
                        <th className="px-2.5 py-1.5 text-right font-medium whitespace-nowrap">
                          W1 (Ватт)
                        </th>
                      )}
                      {form.stage !== 'start' && (
                        <th className="px-2.5 py-1.5 text-right font-medium whitespace-nowrap">
                          W2 (Ватт)
                        </th>
                      )}
                      {form.stage !== 'end' && (
                        <th className="px-2.5 py-1.5 text-right font-medium whitespace-nowrap">
                          A1 (Ампер)
                        </th>
                      )}
                      {form.stage !== 'start' && (
                        <th className="px-2.5 py-1.5 text-right font-medium whitespace-nowrap">
                          A2 (Ампер)
                        </th>
                      )}
                      <th className="px-2.5 py-1.5 text-right font-medium whitespace-nowrap">
                        mAh
                      </th>
                      <th className="px-2.5 py-1.5 text-right font-medium whitespace-nowrap">
                        mWh
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="font-mono text-slate-900">
                      <td className="px-2.5 py-2 whitespace-nowrap">
                        {formatRuDate(form.date) || '—'}
                      </td>
                      <td className="px-2.5 py-2 font-bold whitespace-nowrap">
                        {form.cellNumber ? `№${form.cellNumber}` : '—'}
                      </td>
                      <td className="px-2.5 py-2 font-sans text-slate-700 whitespace-nowrap">
                        {STAGE_LABELS[form.stage]}
                      </td>
                      <td className="px-2.5 py-2 text-right whitespace-nowrap">
                        {form.mr || '—'}
                      </td>
                      {form.stage !== 'end' && (
                        <td className="px-2.5 py-2 text-right whitespace-nowrap">
                          {form.v1 || '—'}
                        </td>
                      )}
                      {form.stage !== 'start' && (
                        <td className="px-2.5 py-2 text-right whitespace-nowrap">
                          {form.v2 || '—'}
                        </td>
                      )}
                      {form.stage !== 'end' && (
                        <td className="px-2.5 py-2 text-right whitespace-nowrap">
                          {form.w1 || '—'}
                        </td>
                      )}
                      {form.stage !== 'start' && (
                        <td className="px-2.5 py-2 text-right whitespace-nowrap">
                          {form.w2 || '—'}
                        </td>
                      )}
                      {form.stage !== 'end' && (
                        <td className="px-2.5 py-2 text-right whitespace-nowrap">
                          {form.a1 || '—'}
                        </td>
                      )}
                      {form.stage !== 'start' && (
                        <td className="px-2.5 py-2 text-right whitespace-nowrap">
                          {form.a2 || '—'}
                        </td>
                      )}
                      <td className="px-2.5 py-2 text-right font-semibold text-sky-700 whitespace-nowrap">
                        {form.mah || '—'}
                      </td>
                      <td className="px-2.5 py-2 text-right whitespace-nowrap">
                        {form.mwh || '—'}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-end">
                <button
                  type="submit"
                  disabled={isSaving || isAnalyzing}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-800 active:scale-[0.99] disabled:opacity-50 sm:w-auto"
                >
                  {isSaving ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  <span>
                    {editingRecord || targetEditId
                      ? 'Сохранить изменения'
                      : 'Сохранить в таблицу'}
                  </span>
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
};

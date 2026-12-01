import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckSquare,
  Download,
  FileSpreadsheet,
  Pencil,
  Plus,
  Search,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type { BatteryRecord, MeasurementStage } from '../types/battery';
import { compareCellNumbers, formatRuDate } from '../services/localStorageDb';
import {
  STAGE_SHORT_LABELS,
  exportRecordsToCsv,
  exportRecordsToExcel,
} from '../services/exportService';

interface RecordsTableViewProps {
  records: BatteryRecord[];
  onEdit: (record: BatteryRecord) => void;
  onDelete: (id: string) => Promise<void>;
  onAddNew: () => void;
  onInspectCell: (cellNumber: string) => void;
}

type SortField =
  | 'date'
  | 'cellNumber'
  | 'mr'
  | 'v1'
  | 'v2'
  | 'w1'
  | 'w2'
  | 'a1'
  | 'a2'
  | 'mah'
  | 'mwh';

function fmt(value: number | null | undefined, decimals?: number): string {
  if (value === null || value === undefined) return '—';
  return decimals === undefined ? String(value) : value.toFixed(decimals);
}

function getEffectiveStage(record: BatteryRecord): MeasurementStage {
  if (record.stage) return record.stage;
  if (record.v2 === null) {
    return record.v1 === null ? 'snapshot' : 'start';
  }
  return 'end';
}

export const RecordsTableView: React.FC<RecordsTableViewProps> = ({
  records,
  onEdit,
  onDelete,
  onAddNew,
  onInspectCell,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [selectedCellsFilter, setSelectedCellsFilter] = useState<string[]>([]);
  const [stageFilter, setStageFilter] = useState<'all' | MeasurementStage>('all');
  const [sortField, setSortField] = useState<SortField>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [mobileLayout, setMobileLayout] = useState<'cards' | 'table'>('cards');
  const [isExporting, setIsExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const uniqueCells = useMemo(() => {
    const set = new Set<string>();
    for (const rec of records) {
      if (rec.cellNumber.trim()) set.add(rec.cellNumber.trim());
    }
    return Array.from(set).sort(compareCellNumbers);
  }, [records]);

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...records]
      .filter((r) => {
        if (dateFrom && r.date < dateFrom) return false;
        if (dateTo && r.date > dateTo) return false;
        if (stageFilter !== 'all' && getEffectiveStage(r) !== stageFilter) return false;
        if (
          selectedCellsFilter.length > 0 &&
          !selectedCellsFilter.includes(r.cellNumber.trim())
        ) {
          return false;
        }
        if (q) {
          const matchCell = r.cellNumber.toLowerCase().includes(q);
          const matchNotes = (r.notes ?? '').toLowerCase().includes(q);
          const matchDate = formatRuDate(r.date).includes(q) || r.date.includes(q);
          if (!matchCell && !matchNotes && !matchDate) return false;
        }
        return true;
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortField === 'date') {
          cmp = a.date.localeCompare(b.date);
          if (cmp === 0) cmp = a.createdAt - b.createdAt;
        } else if (sortField === 'cellNumber') {
          cmp = compareCellNumbers(a.cellNumber, b.cellNumber);
        } else {
          const av = a[sortField];
          const bv = b[sortField];
          if (av === null && bv === null) cmp = 0;
          else if (av === null) cmp = 1;
          else if (bv === null) cmp = -1;
          else cmp = av - bv;
        }
        return sortDir === 'asc' ? cmp : -cmp;
      });
  }, [
    records,
    searchQuery,
    dateFrom,
    dateTo,
    stageFilter,
    selectedCellsFilter,
    sortField,
    sortDir,
  ]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'cellNumber' ? 'asc' : 'desc');
    }
  };

  const toggleCellFilter = (cellNumber: string) => {
    setSelectedCellsFilter((prev) =>
      prev.includes(cellNumber)
        ? prev.filter((c) => c !== cellNumber)
        : [...prev, cellNumber]
    );
  };

  const toggleRowSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allVisibleSelected =
    filteredAndSorted.length > 0 &&
    filteredAndSorted.every((r) => selectedIds.has(r.id));

  const toggleSelectAllVisible = () => {
    setSelectedIds(
      allVisibleSelected ? new Set() : new Set(filteredAndSorted.map((r) => r.id))
    );
  };

  const recordsForExport = useMemo(
    () =>
      selectedIds.size > 0
        ? filteredAndSorted.filter((r) => selectedIds.has(r.id))
        : filteredAndSorted,
    [filteredAndSorted, selectedIds]
  );

  const resetFilters = () => {
    setSearchQuery('');
    setDateFrom('');
    setDateTo('');
    setStageFilter('all');
    setSelectedCellsFilter([]);
  };

  const hasActiveFilters = Boolean(
    searchQuery ||
      dateFrom ||
      dateTo ||
      stageFilter !== 'all' ||
      selectedCellsFilter.length > 0
  );

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="h-3.5 w-3.5 text-slate-400" />;
    }
    return sortDir === 'asc' ? (
      <ArrowUp className="h-3.5 w-3.5 text-sky-600" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-sky-600" />
    );
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 lg:flex lg:flex-1 lg:items-center">
            <div className="relative sm:col-span-1 lg:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Поиск по № или заметке..."
                className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
              />
            </div>

            <div className="flex items-center gap-2">
              <label
                className="text-xs text-slate-500 shrink-0"
                htmlFor="filter-date-from"
              >
                От
              </label>
              <input
                id="filter-date-from"
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2">
              <label
                className="text-xs text-slate-500 shrink-0"
                htmlFor="filter-date-to"
              >
                До
              </label>
              <input
                id="filter-date-to"
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={recordsForExport.length === 0 || isExporting}
              onClick={async () => {
                setIsExporting(true);
                setExportNotice(null);
                try {
                  const res = await exportRecordsToCsv(recordsForExport);
                  setExportNotice(res.message);
                } catch (err) {
                  setExportNotice(
                    err instanceof Error
                      ? err.message
                      : 'Не удалось выгрузить CSV-файл.'
                  );
                } finally {
                  setIsExporting(false);
                }
              }}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40 sm:flex-none whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4 text-slate-500" />
              <span>CSV{selectedIds.size > 0 ? ` (${recordsForExport.length})` : ''}</span>
            </button>

            <button
              type="button"
              disabled={recordsForExport.length === 0 || isExporting}
              onClick={async () => {
                setIsExporting(true);
                setExportNotice(null);
                try {
                  const res = await exportRecordsToExcel(recordsForExport);
                  setExportNotice(res.message);
                } catch (err) {
                  setExportNotice(
                    err instanceof Error
                      ? err.message
                      : 'Не удалось выгрузить Excel-файл.'
                  );
                } finally {
                  setIsExporting(false);
                }
              }}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 disabled:opacity-40 sm:flex-none whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>
                Excel (.xlsx){selectedIds.size > 0 ? ` (${recordsForExport.length})` : ''}
              </span>
            </button>
          </div>
        </div>

        {exportNotice && (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-medium text-sky-900">
            <span>{exportNotice}</span>
            <button
              type="button"
              onClick={() => setExportNotice(null)}
              aria-label="Закрыть уведомление"
              className="rounded-md p-1 hover:bg-slate-200/70"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3">
          <span className="text-xs text-slate-500 mr-1">Этап:</span>
          {(
            [
              { id: 'all', label: 'Все' },
              { id: 'start', label: 'Начало' },
              { id: 'end', label: 'Конец' },
              { id: 'snapshot', label: 'Фиксация' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setStageFilter(item.id)}
              className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                stageFilter === item.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {uniqueCells.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5">
            <button
              type="button"
              onClick={() => setSelectedCellsFilter([])}
              className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                selectedCellsFilter.length === 0
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              Все
            </button>
            {uniqueCells.map((cell) => {
              const active = selectedCellsFilter.includes(cell);
              return (
                <button
                  key={cell}
                  type="button"
                  onClick={() => toggleCellFilter(cell)}
                  className={`min-h-[34px] rounded-lg px-2.5 py-1 font-mono text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-sky-600 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  №{cell}
                </button>
              );
            })}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="ml-auto inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              >
                <X className="h-3.5 w-3.5" />
                <span>Сбросить</span>
              </button>
            )}
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-2">
            <span>
              Показано:{' '}
              <strong className="font-mono text-slate-800">
                {filteredAndSorted.length}
              </strong>{' '}
              из <span className="font-mono">{records.length}</span>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              АКБ в базе:{' '}
              <strong className="font-mono text-slate-800">
                {uniqueCells.length}
              </strong>
            </span>
            {selectedIds.size > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="text-sky-700 underline underline-offset-2"
                >
                  Снять выделение ({selectedIds.size})
                </button>
              </>
            )}
            <span className="hidden md:inline text-slate-300" aria-hidden="true">
              |
            </span>
            <span className="text-[11px] text-slate-500">
              V — вольты · A — ампераж · W — ватты · MR — сопр. (мОм)
            </span>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 sm:hidden">
            <button
              type="button"
              onClick={() => setMobileLayout('cards')}
              className={`min-h-[34px] rounded-md px-2.5 py-1 text-xs font-medium ${
                mobileLayout === 'cards'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600'
              }`}
            >
              Карточки
            </button>
            <button
              type="button"
              onClick={() => setMobileLayout('table')}
              className={`min-h-[34px] rounded-md px-2.5 py-1 text-xs font-medium ${
                mobileLayout === 'table'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600'
              }`}
            >
              Таблица
            </button>
          </div>
        </div>
      </div>

      {records.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center">
          <p className="text-base font-semibold text-slate-900">
            Таблица замеров пока пуста
          </p>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-500">
            Добавьте первый аккумулятор 18650 вручную или сфотографируйте дисплей тестера — все данные сохраняются локально на вашем устройстве.
          </p>
          <button
            type="button"
            onClick={onAddNew}
            className="mt-5 inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" />
            <span>Добавить первый замер</span>
          </button>
        </div>
      ) : filteredAndSorted.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center">
          <p className="text-sm font-semibold text-slate-800">
            По заданным фильтрам ничего не найдено
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="mt-3 min-h-[40px] rounded-lg border border-slate-300 px-4 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Показать все записи
          </button>
        </div>
      ) : (
        <>
          {mobileLayout === 'cards' && (
            <div className="space-y-2.5 sm:hidden">
              {filteredAndSorted.map((rec) => {
                const isSelected = selectedIds.has(rec.id);
                const isConfirming = confirmDeleteId === rec.id;
                const effStage = getEffectiveStage(rec);
                return (
                  <div
                    key={rec.id}
                    className={`rounded-2xl border bg-white p-4 transition-colors ${
                      isSelected ? 'border-sky-500 bg-sky-50/30' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => toggleRowSelect(rec.id)}
                          aria-label={`Выбрать запись АКБ №${rec.cellNumber}`}
                          className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                        >
                          {isSelected ? (
                            <CheckSquare className="h-5 w-5 text-sky-600" />
                          ) : (
                            <Square className="h-5 w-5" />
                          )}
                        </button>
                        <div>
                          <button
                            type="button"
                            onClick={() => onInspectCell(rec.cellNumber)}
                            className="font-mono text-base font-bold text-slate-900 hover:text-sky-700"
                          >
                            АКБ №{rec.cellNumber}
                          </button>
                          <div className="text-xs text-slate-500">
                            <span className="font-mono">{formatRuDate(rec.date)}</span>
                            <span aria-hidden="true"> · </span>
                            <span>{STAGE_SHORT_LABELS[effStage]}</span>
                            {rec.source === 'photo' && ' · по фото'}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onEdit(rec)}
                          aria-label="Редактировать"
                          className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDeleteId(isConfirming ? null : rec.id)
                          }
                          aria-label="Удалить"
                          className="flex h-10 w-10 items-center justify-center rounded-lg text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-4 gap-2 border-t border-slate-100 pt-3 text-xs">
                      <div>
                        <div className="text-slate-400">MR (мОм)</div>
                        <div className="font-mono font-semibold text-slate-900">
                          {fmt(rec.mr)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">V1/V2 Вольт</div>
                        <div className="font-mono font-semibold text-slate-900">
                          {fmt(rec.v1, 2)}/{fmt(rec.v2, 2)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">mAh</div>
                        <div className="font-mono font-semibold text-sky-700">
                          {fmt(rec.mah)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">mWh</div>
                        <div className="font-mono font-semibold text-slate-900">
                          {fmt(rec.mwh)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">W1/W2 Ватт</div>
                        <div className="font-mono text-slate-800">
                          {fmt(rec.w1, 2)}/{fmt(rec.w2, 2)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">A1/A2 Ампер</div>
                        <div className="font-mono text-slate-800">
                          {fmt(rec.a1, 2)}/{fmt(rec.a2, 2)}
                        </div>
                      </div>
                      {rec.notes && (
                        <div className="col-span-2 truncate text-slate-500 self-end">
                          {rec.notes}
                        </div>
                      )}
                    </div>

                    {isConfirming && (
                      <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-rose-50 p-2.5 text-xs text-rose-900">
                        <span>Удалить этот замер?</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[36px] rounded-lg bg-white px-3 py-1 font-medium text-slate-700 border border-slate-200"
                          >
                            Нет
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await onDelete(rec.id);
                              setConfirmDeleteId(null);
                            }}
                            className="min-h-[36px] rounded-lg bg-rose-600 px-3 py-1 font-semibold text-white"
                          >
                            Удалить
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div
            className={`${
              mobileLayout === 'table' ? 'block' : 'hidden sm:block'
            } overflow-hidden rounded-2xl border border-slate-200 bg-white`}
          >
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-slate-600">
                    <th className="w-10 px-3 py-3 text-center">
                      <button
                        type="button"
                        onClick={toggleSelectAllVisible}
                        aria-label="Выбрать все показанные записи"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-slate-200/70"
                      >
                        {allVisibleSelected ? (
                          <CheckSquare className="h-4 w-4 text-sky-600" />
                        ) : (
                          <Square className="h-4 w-4 text-slate-400" />
                        )}
                      </button>
                    </th>
                    <th className="px-3 py-3 font-semibold whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('date')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>Дата</span>
                        {renderSortIcon('date')}
                      </button>
                    </th>
                    <th className="px-3 py-3 font-semibold whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('cellNumber')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        <span>№</span>
                        {renderSortIcon('cellNumber')}
                      </button>
                    </th>
                    <th className="px-3 py-3 font-semibold whitespace-nowrap">Этап</th>
                    {(
                      [
                        { field: 'mr', label: 'MR (мОм)' },
                        { field: 'v1', label: 'V1 (Вольт)' },
                        { field: 'v2', label: 'V2 (Вольт)' },
                        { field: 'w1', label: 'W1 (Ватт)' },
                        { field: 'w2', label: 'W2 (Ватт)' },
                        { field: 'a1', label: 'A1 (Ампер)' },
                        { field: 'a2', label: 'A2 (Ампер)' },
                        { field: 'mah', label: 'mAh' },
                        { field: 'mwh', label: 'mWh' },
                      ] as const
                    ).map((col) => (
                      <th
                        key={col.field}
                        className="px-3 py-3 text-right font-semibold whitespace-nowrap"
                      >
                        <button
                          type="button"
                          onClick={() => toggleSort(col.field)}
                          className="inline-flex flex-row-reverse items-center gap-1 hover:text-slate-900"
                        >
                          <span>{col.label}</span>
                          {renderSortIcon(col.field)}
                        </button>
                      </th>
                    ))}
                    <th className="px-3 py-3 font-semibold whitespace-nowrap">
                      Примечание
                    </th>
                    <th className="px-3 py-3 text-right font-semibold whitespace-nowrap">
                      Действия
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredAndSorted.map((rec) => {
                    const isSelected = selectedIds.has(rec.id);
                    const isConfirming = confirmDeleteId === rec.id;
                    const effStage = getEffectiveStage(rec);
                    return (
                      <tr
                        key={rec.id}
                        className={`transition-colors hover:bg-slate-50 ${
                          isSelected ? 'bg-sky-50/40' : ''
                        }`}
                      >
                        <td className="px-3 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => toggleRowSelect(rec.id)}
                            aria-label={`Выбрать запись №${rec.cellNumber}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-slate-200/70"
                          >
                            {isSelected ? (
                              <CheckSquare className="h-4 w-4 text-sky-600" />
                            ) : (
                              <Square className="h-4 w-4 text-slate-400" />
                            )}
                          </button>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs text-slate-600 whitespace-nowrap">
                          {formatRuDate(rec.date)}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onInspectCell(rec.cellNumber)}
                            className="font-mono font-bold text-slate-900 hover:text-sky-700 hover:underline"
                          >
                            №{rec.cellNumber}
                          </button>
                        </td>
                        <td className="px-3 py-2.5 text-xs text-slate-600 whitespace-nowrap">
                          {STAGE_SHORT_LABELS[effStage]}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-900 whitespace-nowrap">
                          {fmt(rec.mr)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-800 whitespace-nowrap">
                          {fmt(rec.v1, 2)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-800 whitespace-nowrap">
                          {fmt(rec.v2, 2)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-700 whitespace-nowrap">
                          {fmt(rec.w1, 2)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-700 whitespace-nowrap">
                          {fmt(rec.w2, 2)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-700 whitespace-nowrap">
                          {fmt(rec.a1, 2)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-700 whitespace-nowrap">
                          {fmt(rec.a2, 2)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-sky-700 whitespace-nowrap">
                          {fmt(rec.mah)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-900 whitespace-nowrap">
                          {fmt(rec.mwh)}
                        </td>
                        <td className="max-w-[180px] truncate px-3 py-2.5 text-xs text-slate-500">
                          {rec.notes || '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          {isConfirming ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={async () => {
                                  await onDelete(rec.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="rounded-md bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-700"
                              >
                                Удалить
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-600 hover:bg-slate-50"
                              >
                                Отмена
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => onEdit(rec)}
                                title="Редактировать"
                                aria-label="Редактировать"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(rec.id)}
                                title="Удалить"
                                aria-label="Удалить"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

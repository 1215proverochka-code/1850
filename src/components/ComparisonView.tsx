import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Award,
  BatteryCharging,
  Camera,
  Check,
  GitCompare,
} from 'lucide-react';
import type { BatteryRecord, MeasurementStage } from '../types/battery';
import { compareCellNumbers, formatRuDate } from '../services/localStorageDb';
import {
  computeChargeReport,
  computeSnapshotSummary,
  getEffectiveStage,
  type ChargeSession,
} from '../services/chargeStats';

interface ComparisonViewProps {
  records: BatteryRecord[];
  initialCellNumber?: string;
  initialCompareCells?: { cells: string[]; nonce: number };
}

type CompareMode = 'single' | 'multi' | 'all';
type StatSection = 'charge' | 'snapshot';
type MetricKey = 'mah' | 'mwh' | 'mr' | 'v1' | 'v2' | 'w1' | 'w2' | 'a1' | 'a2';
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
type SortDirection = 'asc' | 'desc';

const METRICS: Record<MetricKey, { label: string; unit: string; decimals: number }> = {
  mah: { label: 'Ёмкость (mAh)', unit: 'мАч', decimals: 0 },
  mwh: { label: 'Энергия (mWh)', unit: 'мВт·ч', decimals: 0 },
  mr: { label: 'Сопротивление (MR)', unit: 'мОм', decimals: 0 },
  v1: { label: 'V1 — Вольты (начало зарядки)', unit: 'Вольт', decimals: 2 },
  v2: { label: 'V2 — Вольты (окончание)', unit: 'Вольт', decimals: 2 },
  w1: { label: 'W1 — Ватты (при начале)', unit: 'Ватт', decimals: 2 },
  w2: { label: 'W2 — Ватты (при окончании)', unit: 'Ватт', decimals: 2 },
  a1: { label: 'A1 — Ампераж (при начале)', unit: 'Ампер', decimals: 2 },
  a2: { label: 'A2 — Ампераж (при окончании)', unit: 'Ампер', decimals: 2 },
};

const SORT_LABELS: Record<SortField, string> = {
  date: 'Дата',
  cellNumber: '№ АКБ',
  mr: 'MR (мОм)',
  v1: 'V1 (Вольты нач.)',
  v2: 'V2 (Вольты кон.)',
  w1: 'W1 (Ватты нач.)',
  w2: 'W2 (Ватты кон.)',
  a1: 'A1 (Ампераж нач.)',
  a2: 'A2 (Ампераж кон.)',
  mah: 'mAh (Ёмкость)',
  mwh: 'mWh (Энергия)',
};

const SERIES_COLORS = [
  '#4c9c2b',
  '#7C3AED',
  '#D97706',
  '#059669',
  '#E11D48',
  '#0F766E',
];

const SESSION_STATUS_LABELS: Record<ChargeSession['status'], string> = {
  complete: 'Начало + Конец',
  end_only: 'Только окончание',
  in_progress: 'Только начало',
};

const STAGE_SHORT_LABELS: Record<MeasurementStage, string> = {
  start: 'Начало',
  end: 'Конец',
  snapshot: 'Фиксация',
};

function sortRecordsByField(
  records: BatteryRecord[],
  field: SortField,
  direction: SortDirection
): BatteryRecord[] {
  return [...records].sort((a, b) => {
    let cmp = 0;
    if (field === 'date') {
      cmp = a.date.localeCompare(b.date);
      if (cmp === 0) cmp = a.createdAt - b.createdAt;
    } else if (field === 'cellNumber') {
      cmp = compareCellNumbers(a.cellNumber, b.cellNumber);
    } else {
      const av = a[field];
      const bv = b[field];
      if (av === null && bv === null) cmp = 0;
      else if (av === null) cmp = 1;
      else if (bv === null) cmp = -1;
      else cmp = av - bv;
    }
    return direction === 'asc' ? cmp : -cmp;
  });
}

export const ComparisonView: React.FC<ComparisonViewProps> = ({
  records,
  initialCellNumber,
  initialCompareCells,
}) => {
  const uniqueCells = useMemo(() => {
    const set = new Set<string>();
    for (const r of records) {
      if (r.cellNumber.trim()) set.add(r.cellNumber.trim());
    }
    return Array.from(set).sort(compareCellNumbers);
  }, [records]);

  const [mode, setMode] = useState<CompareMode>('single');
  const [selectedCell, setSelectedCell] = useState<string>(
    () => initialCellNumber || uniqueCells[0] || ''
  );
  const [multiCells, setMultiCells] = useState<string[]>(() =>
    uniqueCells.slice(0, 3)
  );
  const [statSection, setStatSection] = useState<StatSection>('charge');
  const [metric, setMetric] = useState<MetricKey>('mah');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [stageFilter, setStageFilter] = useState<'all' | MeasurementStage>('all');
  const [sortField, setSortField] = useState<SortField>('date');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');
  const [activePoint, setActivePoint] = useState<{ label: string; value: string } | null>(
    null
  );

  useEffect(() => {
    if (initialCompareCells && initialCompareCells.cells.length > 0) {
      const valid = initialCompareCells.cells.filter((c) => uniqueCells.includes(c));
      if (valid.length > 0) {
        setMultiCells(valid);
        setMode('multi');
      }
    }
  }, [initialCompareCells, uniqueCells]);

  useEffect(() => {
    if (initialCellNumber && uniqueCells.includes(initialCellNumber)) {
      setSelectedCell(initialCellNumber);
      setMode('single');
    } else if (uniqueCells.length > 0 && (!selectedCell || !uniqueCells.includes(selectedCell))) {
      setSelectedCell(uniqueCells[0]);
    }
  }, [initialCellNumber, uniqueCells, selectedCell]);

  useEffect(() => {
    if (multiCells.length === 0 && uniqueCells.length > 0) {
      setMultiCells(uniqueCells.slice(0, Math.min(3, uniqueCells.length)));
    }
  }, [uniqueCells, multiCells.length]);

  const toggleMultiCell = (cell: string) => {
    setMultiCells((prev) =>
      prev.includes(cell) ? prev.filter((c) => c !== cell) : [...prev, cell]
    );
  };

  const selectedCells = useMemo(() => {
    if (mode === 'single') {
      return selectedCell && uniqueCells.includes(selectedCell) ? [selectedCell] : [];
    }
    if (mode === 'multi') {
      return multiCells.filter((c) => uniqueCells.includes(c));
    }
    return uniqueCells;
  }, [mode, selectedCell, multiCells, uniqueCells]);

  const scopedByDate = useMemo(() => {
    const cellSet = new Set(selectedCells);
    return records
      .filter((r) => cellSet.has(r.cellNumber.trim()))
      .filter((r) => (!dateFrom || r.date >= dateFrom) && (!dateTo || r.date <= dateTo))
      .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);
  }, [records, selectedCells, dateFrom, dateTo]);

  const chargeReport = useMemo(
    () => computeChargeReport(scopedByDate),
    [scopedByDate]
  );

  const snapshotSummary = useMemo(
    () => computeSnapshotSummary(scopedByDate),
    [scopedByDate]
  );

  const scopedRecords = useMemo(() => {
    return scopedByDate.filter(
      (r) => stageFilter === 'all' || getEffectiveStage(r) === stageFilter
    );
  }, [scopedByDate, stageFilter]);

  const sortedRawRecords = useMemo(
    () => sortRecordsByField(scopedRecords, sortField, sortDir),
    [scopedRecords, sortField, sortDir]
  );

  const sortedSessions = useMemo(() => {
    return [...chargeReport.sessions].sort((a, b) => {
      let cmp = 0;
      if (sortField === 'date') {
        cmp = a.sortDate.localeCompare(b.sortDate);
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
  }, [chargeReport.sessions, sortField, sortDir]);

  const sortedPerCellCharge = useMemo(() => {
    return [...chargeReport.perCell].sort((a, b) => {
      if (sortField === 'cellNumber') {
        const cmp = compareCellNumbers(a.cellNumber, b.cellNumber);
        return sortDir === 'asc' ? cmp : -cmp;
      }
      if (sortField === 'mah') {
        const cmp = a.totalMah - b.totalMah;
        return sortDir === 'asc' ? cmp : -cmp;
      }
      if (sortField === 'mwh') {
        const cmp = a.totalMwh - b.totalMwh;
        return sortDir === 'asc' ? cmp : -cmp;
      }
      if (sortField === 'date') {
        const ad = a.lastEndDate ?? '';
        const bd = b.lastEndDate ?? '';
        const cmp = ad.localeCompare(bd);
        return sortDir === 'asc' ? cmp : -cmp;
      }
      return compareCellNumbers(a.cellNumber, b.cellNumber);
    });
  }, [chargeReport.perCell, sortField, sortDir]);

  const handleSortHeader = (field: SortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'cellNumber' || field === 'mr' ? 'asc' : 'desc');
    }
  };

  const multiCellLatestSummary = useMemo(() => {
    const base =
      stageFilter === 'all'
        ? scopedByDate.filter((r) =>
            statSection === 'snapshot'
              ? getEffectiveStage(r) === 'snapshot'
              : getEffectiveStage(r) !== 'snapshot'
          )
        : scopedRecords;

    const list = selectedCells.map((cell, idx) => {
      const cellRecs = base.filter((r) => r.cellNumber.trim() === cell);
      const latest = cellRecs[cellRecs.length - 1] ?? null;
      return {
        cell,
        color: SERIES_COLORS[idx % SERIES_COLORS.length],
        count: cellRecs.length,
        latest,
      };
    });

    return [...list].sort((a, b) => {
      if (sortField === 'cellNumber') {
        const cmp = compareCellNumbers(a.cell, b.cell);
        return sortDir === 'asc' ? cmp : -cmp;
      }
      if (!a.latest && !b.latest) return 0;
      if (!a.latest) return 1;
      if (!b.latest) return -1;
      let cmp = 0;
      if (sortField === 'date') {
        cmp = a.latest.date.localeCompare(b.latest.date);
      } else {
        const av = a.latest[sortField];
        const bv = b.latest[sortField];
        if (av === null && bv === null) cmp = 0;
        else if (av === null) cmp = 1;
        else if (bv === null) cmp = -1;
        else cmp = av - bv;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [selectedCells, scopedRecords, scopedByDate, sortDir, sortField, stageFilter, statSection]);

  const bestMahCell = useMemo(() => {
    let best: { cell: string; val: number } | null = null;
    for (const item of multiCellLatestSummary) {
      const val = item.latest?.mah;
      if (val != null && (!best || val > best.val)) {
        best = { cell: item.cell, val };
      }
    }
    return best?.cell ?? null;
  }, [multiCellLatestSummary]);

  const bestMrCell = useMemo(() => {
    let best: { cell: string; val: number } | null = null;
    for (const item of multiCellLatestSummary) {
      const val = item.latest?.mr;
      if (val != null && (!best || val < best.val)) {
        best = { cell: item.cell, val };
      }
    }
    return best?.cell ?? null;
  }, [multiCellLatestSummary]);

  const chartRecords = useMemo(() => {
    if (statSection === 'snapshot') return snapshotSummary.records;
    if (stageFilter === 'all') {
      return scopedByDate.filter((r) => getEffectiveStage(r) !== 'snapshot');
    }
    return scopedRecords;
  }, [statSection, snapshotSummary.records, stageFilter, scopedByDate, scopedRecords]);

  const allDates = useMemo(() => {
    const set = new Set<string>();
    for (const r of chartRecords) set.add(r.date);
    return Array.from(set).sort();
  }, [chartRecords]);

  const chartSeries = useMemo(() => {
    if (mode === 'single') {
      const pts = chartRecords
        .map((r, idx) => ({
          xKey: `${r.date}_${idx}`,
          xLabel: formatRuDate(r.date),
          y: r[metric],
        }))
        .filter((p): p is { xKey: string; xLabel: string; y: number } => p.y !== null);

      return [
        {
          name: `АКБ №${selectedCell}`,
          color: SERIES_COLORS[0],
          points: pts,
        },
      ];
    }

    return selectedCells.slice(0, 8).map((cell, idx) => {
      const byDate = new Map<string, number>();
      for (const r of chartRecords) {
        if (r.cellNumber.trim() === cell && r[metric] !== null) {
          byDate.set(r.date, r[metric] as number);
        }
      }
      const pts = allDates
        .filter((d) => byDate.has(d))
        .map((d) => ({
          xKey: d,
          xLabel: formatRuDate(d),
          y: byDate.get(d) as number,
        }));

      return {
        name: `АКБ №${cell}`,
        color: SERIES_COLORS[idx % SERIES_COLORS.length],
        points: pts,
      };
    });
  }, [mode, selectedCell, selectedCells, chartRecords, allDates, metric]);

  const xLabels = useMemo(() => {
    if (mode === 'single') {
      return chartRecords
        .filter((r) => r[metric] !== null)
        .map((r, idx) => ({
          key: `${r.date}_${idx}`,
          label: formatRuDate(r.date),
        }));
    }
    return allDates.map((d) => ({ key: d, label: formatRuDate(d) }));
  }, [mode, chartRecords, allDates, metric]);

  const { minY, maxY } = useMemo(() => {
    const vals: number[] = [];
    for (const s of chartSeries) {
      for (const p of s.points) vals.push(p.y);
    }
    if (vals.length === 0) return { minY: 0, maxY: 100 };
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    if (min === max) {
      return { minY: Math.max(0, min * 0.9), maxY: max * 1.1 || 10 };
    }
    const pad = (max - min) * 0.12;
    return { minY: Math.max(0, min - pad), maxY: max + pad };
  }, [chartSeries]);

  if (records.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center">
        <GitCompare className="mx-auto h-8 w-8 text-slate-400" />
        <p className="mt-3 text-base font-semibold text-slate-900">
          Нет данных для сравнения и статистики
        </p>
        <p className="mt-1 text-sm text-slate-500">
          Добавьте замеры (начало зарядки, окончание зарядки или фиксацию), чтобы видеть, сколько набрала каждая АКБ и сравнивать даты.
        </p>
      </div>
    );
  }

  const metricInfo = METRICS[metric];
  const mapX = (index: number, total: number) =>
    total <= 1 ? 376 : 56 + (index / (total - 1)) * 640;
  const mapY = (val: number) =>
    maxY === minY ? 118 : 216 - ((val - minY) / (maxY - minY)) * 196;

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

  const scopeTitle =
    mode === 'single'
      ? `АКБ №${selectedCell}`
      : mode === 'multi'
        ? `Выбранные АКБ (${selectedCells.length})`
        : `Все АКБ (${uniqueCells.length})`;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1 sm:inline-grid sm:w-auto">
            <button
              type="button"
              onClick={() => setMode('single')}
              className={`min-h-[44px] rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'single'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Одна АКБ
            </button>
            <button
              type="button"
              onClick={() => setMode('multi')}
              className={`min-h-[44px] rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'multi'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Несколько
            </button>
            <button
              type="button"
              onClick={() => setMode('all')}
              className={`min-h-[44px] rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Все АКБ
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs text-slate-500" htmlFor="cmp-date-from">
              Период от
            </label>
            <input
              id="cmp-date-from"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
            />
            <label className="text-xs text-slate-500" htmlFor="cmp-date-to">
              до
            </label>
            <input
              id="cmp-date-to"
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
            />
            {(dateFrom || dateTo) && (
              <button
                type="button"
                onClick={() => {
                  setDateFrom('');
                  setDateTo('');
                }}
                className="min-h-[40px] rounded-lg px-2.5 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100"
              >
                Сбросить
              </button>
            )}
          </div>
        </div>

        {mode !== 'all' && (
          <div className="mt-4 border-t border-slate-100 pt-4">
            {mode === 'single' ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-slate-600 mr-1">Выберите АКБ:</span>
                {uniqueCells.map((cell) => (
                  <button
                    key={cell}
                    type="button"
                    onClick={() => setSelectedCell(cell)}
                    className={`min-h-[40px] rounded-xl border px-3.5 py-1.5 font-mono text-xs font-semibold transition-colors ${
                      selectedCell === cell
                        ? 'border-sky-600 bg-sky-600 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    №{cell}
                  </button>
                ))}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-slate-600 mr-1">
                  Выберите номера:
                </span>
                {uniqueCells.map((cell) => {
                  const active = multiCells.includes(cell);
                  const idx = multiCells.indexOf(cell);
                  const color = idx >= 0 ? SERIES_COLORS[idx % SERIES_COLORS.length] : undefined;
                  return (
                    <button
                      key={cell}
                      type="button"
                      onClick={() => toggleMultiCell(cell)}
                      className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-xs font-semibold transition-colors ${
                        active
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      {active && (
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: color }}
                        />
                      )}
                      {!active && <Check className="h-3.5 w-3.5 opacity-0" />}
                      <span>№{cell}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1 sm:inline-grid sm:w-auto">
            <button
              type="button"
              onClick={() => setStatSection('charge')}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                statSection === 'charge'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BatteryCharging
                className={`h-3.5 w-3.5 ${statSection === 'charge' ? 'text-current' : 'text-sky-600'}`}
              />
              <span>Зарядка ({chargeReport.completedOrEndOnlyCount + chargeReport.inProgressCount})</span>
            </button>
            <button
              type="button"
              onClick={() => setStatSection('snapshot')}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                statSection === 'snapshot'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Camera
                className={`h-3.5 w-3.5 ${statSection === 'snapshot' ? 'text-current' : 'text-amber-600'}`}
              />
              <span>Фиксация ({snapshotSummary.count})</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="cmp-sort-field" className="text-xs font-medium text-slate-600">
              Сортировать:
            </label>
            <select
              id="cmp-sort-field"
              value={sortField}
              onChange={(e) => setSortField(e.target.value as SortField)}
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 focus:border-sky-600 focus:outline-none"
            >
              {(Object.keys(SORT_LABELS) as SortField[]).map((key) => (
                <option key={key} value={key}>
                  {SORT_LABELS[key]}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              {sortDir === 'desc' ? (
                <>
                  <ArrowDown className="h-3.5 w-3.5 text-sky-600" />
                  <span>По убыванию</span>
                </>
              ) : (
                <>
                  <ArrowUp className="h-3.5 w-3.5 text-sky-600" />
                  <span>По возрастанию</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {statSection === 'charge' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Зарядилась суммарно · {scopeTitle}</div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="font-mono text-2xl font-bold text-sky-700">
                  {chargeReport.totalMah}
                </span>
                <span className="font-mono text-xs text-slate-400">мАч</span>
              </div>
              <div className="mt-1 font-mono text-xs text-slate-500">
                Энергия: {chargeReport.totalMwh} мВт·ч
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Среднее за зарядку</div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="font-mono text-2xl font-bold text-slate-900">
                  {chargeReport.avgMah ?? '—'}
                </span>
                <span className="font-mono text-xs text-slate-400">мАч / цикл</span>
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Завершённых:{' '}
                <span className="font-mono font-semibold text-slate-800">
                  {chargeReport.completedOrEndOnlyCount}
                </span>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Средний прирост ΔV (V2 − V1)</div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="font-mono text-2xl font-bold text-slate-900">
                  {chargeReport.avgDeltaV === null
                    ? '—'
                    : `${chargeReport.avgDeltaV >= 0 ? '+' : ''}${chargeReport.avgDeltaV.toFixed(2)}`}
                </span>
                <span className="font-mono text-xs text-slate-400">В</span>
              </div>
              <div className="mt-1 text-xs text-slate-500">
                По циклам, где указано V1 и V2
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Состав циклов зарядки</div>
              <div className="mt-2 space-y-1 text-xs text-slate-700">
                <div className="flex justify-between">
                  <span>Полных (начало + конец):</span>
                  <strong className="font-mono">{chargeReport.completeCount}</strong>
                </div>
                <div className="flex justify-between">
                  <span>Только окончание (без V1):</span>
                  <strong className="font-mono">{chargeReport.endOnlyCount}</strong>
                </div>
                <div className="flex justify-between text-slate-500">
                  <span>Только начало (в процессе):</span>
                  <strong className="font-mono">{chargeReport.inProgressCount}</strong>
                </div>
              </div>
            </div>
          </div>

          {mode !== 'single' && sortedPerCellCharge.length > 0 && (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <div className="border-b border-slate-100 px-4 py-3 sm:px-5">
                <h3 className="text-sm font-bold text-slate-900">
                  Сколько зарядилась каждая АКБ ({scopeTitle})
                </h3>
                <p className="text-xs text-slate-500">
                  Учитываются полные циклы (Начало + Конец) и записи «Только окончание» (Фиксация не включается)
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="px-3 py-2.5 font-semibold whitespace-nowrap">№</th>
                      <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">Всего mAh</th>
                      <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">Средн. mAh</th>
                      <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">Последн. V1 → V2</th>
                      <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">ΔV</th>
                      <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">Полных / Тольк. конец</th>
                      <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">Посл. дата</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sortedPerCellCharge.map((row) => (
                      <tr key={row.cellNumber} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                          №{row.cellNumber}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-sky-700">
                          {row.totalMah}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-800">
                          {row.avgMah ?? '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-700 whitespace-nowrap">
                          {row.lastV1 === null ? '—' : row.lastV1.toFixed(2)} →{' '}
                          {row.lastV2 === null ? '—' : row.lastV2.toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-medium text-emerald-700">
                          {row.lastDeltaV === null
                            ? 'нет V1'
                            : `${row.lastDeltaV >= 0 ? '+' : ''}${row.lastDeltaV.toFixed(2)}`}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-600">
                          {row.completeCount} / {row.endOnlyCount}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-xs text-slate-500 whitespace-nowrap">
                          {row.lastEndDate ? formatRuDate(row.lastEndDate) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3 sm:px-5">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Сессии зарядки · {scopeTitle}
                </h3>
                <p className="text-xs text-slate-500">
                  Начало и конец автоматически объединяются по номеру АКБ; записи «Только окончание» учитываются отдельно без V1
                </p>
              </div>
              <span className="text-xs text-slate-500">
                Сортировка: {SORT_LABELS[sortField]} ({sortDir === 'desc' ? 'убыв.' : 'возр.'})
              </span>
            </div>

            {sortedSessions.length === 0 ? (
              <div className="px-6 py-8 text-center text-xs text-slate-500">
                Для выбранных АКБ пока нет записей с этапом «Начало зарядки» или «Конец зарядки».
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="px-3 py-2.5 font-semibold whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleSortHeader('date')}
                          className="inline-flex items-center gap-1 hover:text-slate-900"
                        >
                          <span>Дата</span>
                          {renderSortIcon('date')}
                        </button>
                      </th>
                      <th className="px-3 py-2.5 font-semibold whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleSortHeader('cellNumber')}
                          className="inline-flex items-center gap-1 hover:text-slate-900"
                        >
                          <span>№</span>
                          {renderSortIcon('cellNumber')}
                        </button>
                      </th>
                      <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Статус цикла</th>
                      <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">V1 нач (Вольт)</th>
                      <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">V2 кон (Вольт)</th>
                      <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">ΔV (Вольт)</th>
                      <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">W1 / W2 (Ватт)</th>
                      <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">A1 / A2 (Ампер)</th>
                      <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleSortHeader('mah')}
                          className="inline-flex flex-row-reverse items-center gap-1 hover:text-slate-900"
                        >
                          <span>Заряжено mAh</span>
                          {renderSortIcon('mah')}
                        </button>
                      </th>
                      <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">mWh</th>
                      <th className="px-3 py-2.5 text-right font-semibold whitespace-nowrap">MR</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sortedSessions.map((session) => (
                      <tr key={session.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5 font-mono text-xs text-slate-600 whitespace-nowrap">
                          {session.startDate && session.endDate && session.startDate !== session.endDate
                            ? `${formatRuDate(session.startDate)} → ${formatRuDate(session.endDate)}`
                            : formatRuDate(session.endDate ?? session.startDate ?? '')}
                        </td>
                        <td className="px-3 py-2.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                          №{session.cellNumber}
                        </td>
                        <td className="px-3 py-2.5 text-xs text-slate-700 whitespace-nowrap">
                          {SESSION_STATUS_LABELS[session.status]}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-700">
                          {session.v1 === null ? '—' : session.v1.toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-900">
                          {session.v2 === null ? '—' : session.v2.toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-medium text-emerald-700">
                          {session.deltaV === null
                            ? session.status === 'end_only'
                              ? 'без V1'
                              : '—'
                            : `${session.deltaV >= 0 ? '+' : ''}${session.deltaV.toFixed(2)}`}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-700 whitespace-nowrap">
                          {session.w1 === null ? '—' : session.w1.toFixed(2)} /{' '}
                          {session.w2 === null ? '—' : session.w2.toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-700 whitespace-nowrap">
                          {session.a1 === null ? '—' : session.a1.toFixed(2)} /{' '}
                          {session.a2 === null ? '—' : session.a2.toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-sky-700">
                          {session.mah ?? '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-900">
                          {session.mwh ?? '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-700">
                          {session.mr ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Замеров «Фиксация» · {scopeTitle}</div>
              <div className="mt-1 font-mono text-2xl font-bold text-slate-900">
                {snapshotSummary.count}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Уникальных АКБ:{' '}
                <span className="font-mono font-semibold text-slate-800">
                  {snapshotSummary.uniqueCells}
                </span>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Среднее MR (фиксация)</div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="font-mono text-2xl font-bold text-slate-900">
                  {snapshotSummary.avgMr ?? '—'}
                </span>
                <span className="font-mono text-xs text-slate-400">мОм</span>
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Отдельно от статистики зарядки
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Среднее напряжение (фиксация)</div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="font-mono text-2xl font-bold text-slate-900">
                  {snapshotSummary.avgVoltage === null ? '—' : snapshotSummary.avgVoltage.toFixed(2)}
                </span>
                <span className="font-mono text-xs text-slate-400">В</span>
              </div>
              <div className="mt-1 text-xs text-slate-500">
                По текущим показаниям тестера
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Среднее mAh (фиксация)</div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="font-mono text-2xl font-bold text-sky-700">
                  {snapshotSummary.avgMah ?? '—'}
                </span>
                <span className="font-mono text-xs text-slate-400">мАч</span>
              </div>
              <div className="mt-1 font-mono text-xs text-slate-500">
                {snapshotSummary.latestRecord
                  ? `Посл.: ${formatRuDate(snapshotSummary.latestRecord.date)}`
                  : 'Нет записей'}
              </div>
            </div>
          </div>
        </div>
      )}

      {mode !== 'single' &&
        selectedCells.length > 1 &&
        multiCellLatestSummary.some((item) => item.latest) && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {multiCellLatestSummary.slice(0, 9).map((item) => {
              const isBestMah = bestMahCell === item.cell;
              const isBestMr = bestMrCell === item.cell;
              return (
                <div
                  key={item.cell}
                  className="rounded-2xl border border-slate-200 bg-white p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-3 w-3 rounded-full shrink-0"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="font-mono text-base font-bold text-slate-900">
                        АКБ №{item.cell}
                      </span>
                    </div>
                    <span className="font-mono text-xs text-slate-500">
                      замеров: {item.count}
                    </span>
                  </div>

                  {item.latest ? (
                    <div className="mt-3 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500">Вольты ({formatRuDate(item.latest.date)})</span>
                        <span className="font-mono text-slate-700">
                          V1 {item.latest.v1 ?? '—'} → V2 {item.latest.v2 ?? '—'} В
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500">Ватты / Ампераж</span>
                        <span className="font-mono text-slate-700">
                          W {item.latest.w1 ?? '—'}/{item.latest.w2 ?? '—'} Вт · A{' '}
                          {item.latest.a1 ?? '—'}/{item.latest.a2 ?? '—'} А
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500">Ёмкость / Энергия</span>
                        <span className="font-mono font-semibold text-slate-900">
                          {item.latest.mah ?? '—'} мАч · {item.latest.mwh ?? '—'} мВт·ч
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500">Сопротивление (MR)</span>
                        <span className="font-mono font-semibold text-slate-900">
                          {item.latest.mr ?? '—'} мОм
                        </span>
                      </div>

                      {(isBestMah || isBestMr) && (
                        <div className="mt-2 flex flex-wrap gap-2 border-t border-slate-100 pt-2 text-[11px] font-medium text-emerald-700">
                          {isBestMah && (
                            <span className="inline-flex items-center gap-1">
                              <Award className="h-3.5 w-3.5" />
                              <span>Макс. ёмкость</span>
                            </span>
                          )}
                          {isBestMr && (
                            <span className="inline-flex items-center gap-1">
                              <Award className="h-3.5 w-3.5" />
                              <span>Мин. MR</span>
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="mt-3 text-xs text-slate-400">
                      Нет замеров в выбранном фильтре
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}

      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900 sm:text-base">
              График по датам · {metricInfo.label} ({statSection === 'charge' ? 'Зарядка' : 'Фиксация'})
            </h3>
            <p className="text-xs text-slate-500">
              {activePoint
                ? `${activePoint.label}: ${activePoint.value}`
                : 'Нажмите или наведите на точку для точного значения'}
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(METRICS) as MetricKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setMetric(key);
                  setActivePoint(null);
                }}
                className={`min-h-[36px] rounded-lg px-2.5 py-1 font-mono text-xs font-medium transition-colors whitespace-nowrap ${
                  metric === key
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {key.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        {xLabels.length === 0 || chartSeries.every((s) => s.points.length === 0) ? (
          <div className="mt-6 rounded-xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-500">
            Для выбранного раздела и метрики «{metricInfo.label}» нет числовых значений.
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <svg
              viewBox="0 0 720 250"
              className="w-full min-w-[460px] h-auto select-none"
              role="img"
              aria-label={`График ${metricInfo.label} по датам`}
            >
              {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                const y = 20 + 196 * (1 - t);
                const val = minY + (maxY - minY) * t;
                return (
                  <g key={t}>
                    <line
                      x1={56}
                      y1={y}
                      x2={696}
                      y2={y}
                      className="stroke-slate-200 dark:stroke-zinc-800"
                      strokeDasharray="3 3"
                    />
                    <text
                      x={48}
                      y={y + 4}
                      textAnchor="end"
                      className="fill-slate-400 font-mono text-[10px]"
                    >
                      {val.toFixed(metricInfo.decimals)}
                    </text>
                  </g>
                );
              })}

              {xLabels.map((item, idx) => {
                const step = xLabels.length > 8 ? Math.ceil(xLabels.length / 8) : 1;
                if (idx % step !== 0 && idx !== xLabels.length - 1) return null;
                const x = mapX(idx, xLabels.length);
                return (
                  <text
                    key={item.key}
                    x={x}
                    y={240}
                    textAnchor="middle"
                    className="fill-slate-500 font-mono text-[10px]"
                  >
                    {item.label.slice(0, 5)}
                  </text>
                );
              })}

              {chartSeries.map((series) => {
                if (series.points.length === 0) return null;
                const coords = series.points.map((pt) => {
                  const xIdx = xLabels.findIndex((xl) => xl.key === pt.xKey);
                  const x = mapX(xIdx >= 0 ? xIdx : 0, xLabels.length);
                  const y = mapY(pt.y);
                  return { ...pt, x, y };
                });
                const pathD = coords
                  .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`)
                  .join(' ');

                return (
                  <g key={series.name}>
                    {coords.length > 1 && (
                      <path
                        d={pathD}
                        fill="none"
                        stroke={series.color}
                        strokeWidth={2.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                    {coords.map((pt) => (
                      <circle
                        key={`${series.name}_${pt.xKey}`}
                        cx={pt.x}
                        cy={pt.y}
                        r={5}
                        stroke={series.color}
                        strokeWidth={2.5}
                        className="cursor-pointer fill-white dark:fill-black"
                        onMouseEnter={() =>
                          setActivePoint({
                            label: `${series.name} · ${pt.xLabel}`,
                            value: `${pt.y.toFixed(metricInfo.decimals)} ${metricInfo.unit}`,
                          })
                        }
                        onClick={() =>
                          setActivePoint({
                            label: `${series.name} · ${pt.xLabel}`,
                            value: `${pt.y.toFixed(metricInfo.decimals)} ${metricInfo.unit}`,
                          })
                        }
                      />
                    ))}
                  </g>
                );
              })}
            </svg>
          </div>
        )}
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Исходные записи для сравнения · {scopeTitle}
            </h3>
            <span className="text-xs text-slate-500">
              Сортировка: {SORT_LABELS[sortField]} ({sortDir === 'desc' ? 'убыв.' : 'возр.'})
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'Все этапы' },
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
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSortHeader('date')}
                    className="inline-flex items-center gap-1 hover:text-slate-900"
                  >
                    <span>Дата</span>
                    {renderSortIcon('date')}
                  </button>
                </th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleSortHeader('cellNumber')}
                    className="inline-flex items-center gap-1 hover:text-slate-900"
                  >
                    <span>№</span>
                    {renderSortIcon('cellNumber')}
                  </button>
                </th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Этап</th>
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
                    className="px-3 py-2.5 text-right font-semibold whitespace-nowrap"
                  >
                    <button
                      type="button"
                      onClick={() => handleSortHeader(col.field)}
                      className="inline-flex flex-row-reverse items-center gap-1 hover:text-slate-900"
                    >
                      <span>{col.label}</span>
                      {renderSortIcon(col.field)}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sortedRawRecords.map((rec) => (
                <tr key={rec.id} className="hover:bg-slate-50">
                  <td className="px-3 py-2.5 font-mono text-xs text-slate-600 whitespace-nowrap">
                    {formatRuDate(rec.date)}
                  </td>
                  <td className="px-3 py-2.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                    №{rec.cellNumber}
                  </td>
                  <td className="px-3 py-2.5 text-xs text-slate-600 whitespace-nowrap">
                    {STAGE_SHORT_LABELS[getEffectiveStage(rec)]}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-slate-900">
                    {rec.mr ?? '—'}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-slate-800">
                    {rec.v1 === null ? '—' : rec.v1.toFixed(2)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-slate-800">
                    {rec.v2 === null ? '—' : rec.v2.toFixed(2)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-slate-700">
                    {rec.w1 === null ? '—' : rec.w1.toFixed(2)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-slate-700">
                    {rec.w2 === null ? '—' : rec.w2.toFixed(2)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-slate-700">
                    {rec.a1 === null ? '—' : rec.a1.toFixed(2)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-slate-700">
                    {rec.a2 === null ? '—' : rec.a2.toFixed(2)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono font-semibold text-sky-700">
                    {rec.mah ?? '—'}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-slate-900">
                    {rec.mwh ?? '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

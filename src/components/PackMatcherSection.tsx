import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Battery,
  Check,
  Copy,
  Layers,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import type { BatteryRecord } from '../types/battery';
import {
  buildBalancedPacks,
  type PackCapacityMode,
  type PackDataSourceMode,
  type PackPriority,
  type PackSuggestion,
} from '../services/packMatcher';

interface PackMatcherSectionProps {
  records: BatteryRecord[];
  onCompareCells?: (cellNumbers: string[]) => void;
}

const SERIES_OPTIONS = [2, 3, 4, 5, 6];
const PARALLEL_OPTIONS = [1, 2, 3, 4];

const QUALITY_BADGE_CLASSES: Record<PackSuggestion['quality'], string> = {
  ideal: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  good: 'border-sky-200 bg-sky-50 text-sky-800',
  fair: 'border-amber-200 bg-amber-50 text-amber-800',
  wide: 'border-rose-200 bg-rose-50 text-rose-800',
};

export const PackMatcherSection: React.FC<PackMatcherSectionProps> = ({
  records,
  onCompareCells,
}) => {
  const [seriesCount, setSeriesCount] = useState(3);
  const [parallelCount, setParallelCount] = useState(1);
  const [priority, setPriority] = useState<PackPriority>('balanced');
  const [dataSourceMode, setDataSourceMode] = useState<PackDataSourceMode>('all');
  const [capacityMode, setCapacityMode] = useState<PackCapacityMode>('latest');
  const [minMahInput, setMinMahInput] = useState('');
  const [maxMrInput, setMaxMrInput] = useState('');
  const [excludedCells, setExcludedCells] = useState<Set<string>>(new Set());
  const [showFilters, setShowFilters] = useState(false);
  const [copiedPackIndex, setCopiedPackIndex] = useState<number | null>(null);

  const minMah = useMemo(() => {
    const val = Number(minMahInput.trim().replace(',', '.'));
    return minMahInput.trim() && Number.isFinite(val) && val > 0 ? val : null;
  }, [minMahInput]);

  const maxMr = useMemo(() => {
    const val = Number(maxMrInput.trim().replace(',', '.'));
    return maxMrInput.trim() && Number.isFinite(val) && val > 0 ? val : null;
  }, [maxMrInput]);

  const report = useMemo(
    () =>
      buildBalancedPacks(records, {
        seriesCount,
        parallelCount,
        priority,
        dataSourceMode,
        capacityMode,
        minMah,
        maxMr,
        excludedCells,
      }),
    [
      records,
      seriesCount,
      parallelCount,
      priority,
      dataSourceMode,
      capacityMode,
      minMah,
      maxMr,
      excludedCells,
    ]
  );

  const cellsPerPack = seriesCount * parallelCount;

  const toggleExcluded = (cellNumber: string) => {
    setExcludedCells((prev) => {
      const next = new Set(prev);
      if (next.has(cellNumber)) next.delete(cellNumber);
      else next.add(cellNumber);
      return next;
    });
  };

  const handleCopyPack = async (pack: PackSuggestion) => {
    const lines = [
      `Сборка #${pack.packIndex} (${pack.label} · ${pack.nominalVoltage}В ном. / ${pack.maxVoltage}В макс.)`,
      `Ёмкость по группам: ${pack.minBankMah}–${pack.maxBankMah} mAh (разброс ${pack.mahSpreadPct}%)`,
      pack.mrSpread === null
        ? 'Сопротивление (MR): нет данных'
        : `Сопротивление (MR): ${pack.minMr}–${pack.maxMr} мОм (разброс ${pack.mrSpread} мОм)`,
      ...pack.banks.map(
        (b) =>
          `  Ячейка ${b.bankIndex}S: ${b.cells
            .map((c) => `АКБ №${c.cellNumber} (${c.mah ?? '—'} mAh, ${c.mr ?? '—'} мОм)`)
            .join(' + ')} = ${b.totalMah} mAh`
      ),
    ];

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedPackIndex(pack.packIndex);
      setTimeout(() => {
        setCopiedPackIndex((curr) => (curr === pack.packIndex ? null : curr));
      }, 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="lab-icon-badge mt-0.5" aria-hidden="true">
              <Layers className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-base font-bold text-slate-900 sm:text-lg">
                Подбор сбалансированных сборок 18650
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Автоматический подбор ячеек с ближайшей ёмкостью (mAh) и внутренним сопротивлением (MR, мОм) для сборок 2S–6S и параллельных групп P.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800">
            <span>
              Схема{' '}
              <span className="font-mono">
                {seriesCount}S{parallelCount}P
              </span>{' '}
              · <span className="font-mono text-sky-700">{cellsPerPack} АКБ</span> ·{' '}
              <span className="font-mono">{Math.round(seriesCount * 3.7 * 10) / 10}В</span>
              <span className="text-slate-400 font-normal">
                {' '}
                (макс. {Math.round(seriesCount * 4.2 * 10) / 10}В)
              </span>
            </span>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Последовательно (S — Вольтаж сборки)
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              {SERIES_OPTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSeriesCount(s)}
                  className={`min-h-[40px] flex-1 rounded-xl border px-3 py-1.5 font-mono text-xs font-bold transition-colors ${
                    seriesCount === s
                      ? 'border-sky-600 bg-sky-600 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300'
                  }`}
                >
                  {s}S
                </button>
              ))}
              <input
                type="number"
                min={2}
                max={16}
                aria-label="Своё число S"
                value={seriesCount}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val) && val >= 2 && val <= 16) {
                    setSeriesCount(Math.round(val));
                  }
                }}
                className="w-14 min-h-[40px] rounded-xl border border-slate-300 bg-white px-2 text-center font-mono text-xs font-semibold text-slate-900"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Параллельно (P — Увеличение ёмкости)
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {PARALLEL_OPTIONS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setParallelCount(p)}
                  className={`min-h-[40px] rounded-xl border px-3 py-1.5 font-mono text-xs font-bold transition-colors ${
                    parallelCount === p
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300'
                  }`}
                >
                  {p}P
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Приоритет подбора
            </label>
            <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1">
              {(
                [
                  ['balanced', 'mAh + MR'],
                  ['mah', 'Ёмкость mAh'],
                  ['mr', 'Сопр. MR'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPriority(id)}
                  className={`min-h-[36px] rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    priority === id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <span>
              Годных АКБ:{' '}
              <strong className="font-mono text-slate-900">
                {report.eligibleCandidates.length}
              </strong>
            </span>
            {report.skippedNoMahCount > 0 && (
              <span className="text-slate-400">
                Без mAh: <span className="font-mono">{report.skippedNoMahCount}</span>
              </span>
            )}
            {report.filteredOutCount > 0 && (
              <span className="text-amber-700">
                Отсеяно фильтрами:{' '}
                <span className="font-mono font-semibold">{report.filteredOutCount}</span>
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>{showFilters ? 'Скрыть фильтры' : 'Пороги, источник и исключения'}</span>
          </button>
        </div>

        {showFilters && (
          <div className="mt-3 space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Мин. ёмкость (mAh)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="Например: 1500"
                  value={minMahInput}
                  onChange={(e) => setMinMahInput(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Макс. сопр. MR (мОм)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="Например: 80"
                  value={maxMrInput}
                  onChange={(e) => setMaxMrInput(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Источник замеров
                </label>
                <select
                  value={dataSourceMode}
                  onChange={(e) => setDataSourceMode(e.target.value as PackDataSourceMode)}
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                >
                  <option value="all">Все записи</option>
                  <option value="cycles">Только «Зарядка»</option>
                  <option value="snapshot">Только «Фиксация»</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Какую ёмкость mAh брать
                </label>
                <select
                  value={capacityMode}
                  onChange={(e) => setCapacityMode(e.target.value as PackCapacityMode)}
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                >
                  <option value="latest">Последний замер</option>
                  <option value="max">Максимальную по АКБ</option>
                </select>
              </div>
            </div>

            {report.allCandidates.length > 0 && (
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-700">
                    Исключить конкретные АКБ вручную (нажмите на номер):
                  </span>
                  {excludedCells.size > 0 && (
                    <button
                      type="button"
                      onClick={() => setExcludedCells(new Set())}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-700 hover:underline"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Сбросить ({excludedCells.size})</span>
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {report.allCandidates.map((c) => {
                    const isExcluded = excludedCells.has(c.cellNumber);
                    const noMah = c.mah === null || c.mah <= 0;
                    return (
                      <button
                        key={c.cellNumber}
                        type="button"
                        disabled={noMah}
                        onClick={() => toggleExcluded(c.cellNumber)}
                        title={noMah ? 'Нет данных mAh' : `${c.mah} mAh · ${c.mr ?? '—'} мОм`}
                        className={`min-h-[32px] rounded-lg border px-2.5 py-1 font-mono text-xs transition-colors ${
                          noMah
                            ? 'border-slate-200 bg-slate-100 text-slate-400 line-through opacity-60 cursor-not-allowed'
                            : isExcluded
                            ? 'border-rose-300 bg-rose-50 text-rose-700 line-through'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-sky-400'
                        }`}
                      >
                        №{c.cellNumber}
                        {c.mah !== null ? ` (${c.mah})` : ''}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {report.packs.length === 0 ? (
        <section className="rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center">
          <Battery className="mx-auto h-9 w-9 text-slate-400" />
          <h3 className="mt-2 text-sm font-bold text-slate-900">
            Недостаточно АКБ для сборки {seriesCount}S{parallelCount}P
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-500 leading-relaxed">
            Для одной сборки{' '}
            <span className="font-mono font-semibold">
              {seriesCount}S{parallelCount}P
            </span>{' '}
            нужно <span className="font-mono font-semibold">{cellsPerPack}</span> ячеек с
            заполненной ёмкостью (mAh). Сейчас доступно:{' '}
            <span className="font-mono font-semibold">{report.eligibleCandidates.length}</span>.
          </p>
          {report.skippedNoMahCount > 0 && (
            <div className="mx-auto mt-3 inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              <span>
                У {report.skippedNoMahCount} АКБ не указана ёмкость mAh — добавьте замер ёмкости, чтобы они участвовали в подборе.
              </span>
            </div>
          )}
        </section>
      ) : (
        <div className="space-y-4">
          {report.packs.map((pack) => {
            const packCells = pack.banks.flatMap((b) => b.cells.map((c) => c.cellNumber));
            return (
              <section
                key={pack.packIndex}
                className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-bold text-slate-900">
                        Сборка #{pack.packIndex} · <span className="font-mono">{pack.label}</span>
                      </h3>
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${QUALITY_BADGE_CLASSES[pack.quality]}`}
                      >
                        {pack.qualityLabel}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      Номинал{' '}
                      <span className="font-mono font-semibold text-slate-800">
                        {pack.nominalVoltage} Вольт
                      </span>{' '}
                      · Макс.{' '}
                      <span className="font-mono font-semibold text-slate-800">
                        {pack.maxVoltage} Вольт
                      </span>{' '}
                      · Реальная ёмкость сборки ≈{' '}
                      <span className="font-mono font-bold text-sky-700">
                        {pack.minBankMah} mAh
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {onCompareCells && (
                      <button
                        type="button"
                        onClick={() => onCompareCells(packCells)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <BarChart3 className="h-3.5 w-3.5" />
                        <span>Сравнить</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleCopyPack(pack)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {copiedPackIndex === pack.packIndex ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                          <span className="text-emerald-700">Скопировано</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Копировать состав</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-xl bg-slate-50 p-2.5">
                    <div className="text-[11px] text-slate-500">Ёмкость групп (mAh)</div>
                    <div className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                      {pack.minBankMah === pack.maxBankMah
                        ? `${pack.minBankMah}`
                        : `${pack.minBankMah}–${pack.maxBankMah}`}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-2.5">
                    <div className="text-[11px] text-slate-500">Разброс ΔmAh</div>
                    <div className="mt-0.5 font-mono text-sm font-bold text-sky-700">
                      {pack.mahSpread} mAh ({pack.mahSpreadPct}%)
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-2.5">
                    <div className="text-[11px] text-slate-500">Сопр. MR (мОм)</div>
                    <div className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                      {pack.minMr !== null && pack.maxMr !== null
                        ? pack.minMr === pack.maxMr
                          ? `${pack.minMr} мОм`
                          : `${pack.minMr}–${pack.maxMr} мОм`
                        : '—'}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-2.5">
                    <div className="text-[11px] text-slate-500">Разброс ΔMR</div>
                    <div className="mt-0.5 font-mono text-sm font-bold text-slate-900">
                      {pack.mrSpread === null ? '—' : `${pack.mrSpread} мОм`}
                    </div>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {pack.banks.map((bank) => (
                    <div
                      key={bank.bankIndex}
                      className="rounded-xl border border-slate-200 bg-slate-50/60 p-3"
                    >
                      <div className="flex items-center justify-between border-b border-slate-200/70 pb-1.5 text-xs">
                        <span className="font-bold text-slate-800">
                          Ячейка {bank.bankIndex}S
                        </span>
                        <span className="font-mono font-semibold text-sky-700">
                          {bank.totalMah} mAh
                          {bank.avgMr === null ? '' : ` · ${bank.avgMr} мОм`}
                        </span>
                      </div>
                      <div className="mt-2 space-y-1.5">
                        {bank.cells.map((cell) => (
                          <div
                            key={cell.cellNumber}
                            className="flex items-center justify-between rounded-lg bg-white px-2.5 py-1.5 text-xs border border-slate-100"
                          >
                            <span className="font-mono font-bold text-slate-900">
                              АКБ №{cell.cellNumber}
                            </span>
                            <span className="font-mono text-slate-600">
                              <strong className="text-sky-700">{cell.mah}</strong> mAh ·{' '}
                              {cell.mr === null ? 'MR —' : `${cell.mr} мОм`}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}

          {report.leftoverCells.length > 0 && (
            <section className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs font-semibold text-slate-700">
                Остались вне сборок ({report.leftoverCells.length} АКБ):
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {report.leftoverCells.map((c) => (
                  <span
                    key={c.cellNumber}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs text-slate-700"
                  >
                    №{c.cellNumber}: {c.mah} mAh / {c.mr ?? '—'} мОм
                  </span>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};

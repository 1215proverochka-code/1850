import type { BatteryRecord } from '../types/battery';
import { compareCellNumbers } from './localStorageDb';
import { getEffectiveStage } from './chargeStats';

export type PackPriority = 'balanced' | 'mah' | 'mr';
export type PackDataSourceMode = 'all' | 'cycles' | 'snapshot';
export type PackCapacityMode = 'latest' | 'max';

export interface CellCandidate {
  cellNumber: string;
  mah: number | null;
  mr: number | null;
  lastVoltage: number | null;
  lastDate: string;
  recordCount: number;
}

export interface SeriesBank {
  bankIndex: number;
  cells: CellCandidate[];
  totalMah: number;
  avgMr: number | null;
}

export interface PackSuggestion {
  packIndex: number;
  seriesCount: number;
  parallelCount: number;
  label: string;
  banks: SeriesBank[];
  nominalVoltage: number;
  maxVoltage: number;
  minBankMah: number;
  maxBankMah: number;
  avgBankMah: number;
  mahSpread: number;
  mahSpreadPct: number;
  minMr: number | null;
  maxMr: number | null;
  mrSpread: number | null;
  quality: 'ideal' | 'good' | 'fair' | 'wide';
  qualityLabel: string;
}

export interface PackMatchReport {
  allCandidates: CellCandidate[];
  eligibleCandidates: CellCandidate[];
  skippedNoMahCount: number;
  filteredOutCount: number;
  packs: PackSuggestion[];
  leftoverCells: CellCandidate[];
}

export interface PackMatcherOptions {
  seriesCount: number;
  parallelCount: number;
  priority: PackPriority;
  dataSourceMode: PackDataSourceMode;
  capacityMode: PackCapacityMode;
  minMah: number | null;
  maxMr: number | null;
  excludedCells: Set<string>;
}

export function extractCellCandidates(
  records: BatteryRecord[],
  dataSourceMode: PackDataSourceMode,
  capacityMode: PackCapacityMode
): CellCandidate[] {
  const byCell = new Map<string, BatteryRecord[]>();

  for (const r of records) {
    const cellNumber = r.cellNumber.trim();
    if (!cellNumber) continue;
    const effStage = getEffectiveStage(r);
    if (dataSourceMode === 'snapshot' && effStage !== 'snapshot') continue;
    if (dataSourceMode === 'cycles' && effStage === 'snapshot') continue;
    const list = byCell.get(cellNumber) ?? [];
    list.push(r);
    byCell.set(cellNumber, list);
  }

  return Array.from(byCell.entries())
    .sort(([a], [b]) => compareCellNumbers(a, b))
    .map(([cellNumber, cellRecords]) => {
      const sorted = [...cellRecords].sort(
        (a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt
      );
      const mahValues = sorted
        .map((r) => r.mah)
        .filter((v): v is number => v !== null && v > 0);
      const mrValues = sorted
        .map((r) => r.mr)
        .filter((v): v is number => v !== null && v > 0);

      let mah: number | null = null;
      if (mahValues.length > 0) {
        mah =
          capacityMode === 'max'
            ? Math.max(...mahValues)
            : mahValues[mahValues.length - 1];
      }

      const mr = mrValues.length > 0 ? mrValues[mrValues.length - 1] : null;
      const latest = sorted[sorted.length - 1];
      const latestVolt = [...sorted]
        .reverse()
        .find((r) => r.v2 !== null || r.v1 !== null);

      return {
        cellNumber,
        mah,
        mr,
        lastVoltage: latestVolt ? latestVolt.v2 ?? latestVolt.v1 : null,
        lastDate: latest.date,
        recordCount: sorted.length,
      };
    });
}

function getPriorityWeights(priority: PackPriority): { wMah: number; wMr: number } {
  if (priority === 'mah') return { wMah: 0.85, wMr: 0.15 };
  if (priority === 'mr') return { wMah: 0.2, wMr: 0.8 };
  return { wMah: 0.6, wMr: 0.4 };
}

function partitionIntoSeriesBanks(
  subset: CellCandidate[],
  seriesCount: number,
  parallelCount: number
): SeriesBank[] {
  const sorted = [...subset].sort((a, b) => (b.mah ?? 0) - (a.mah ?? 0));
  const banks: CellCandidate[][] = Array.from({ length: seriesCount }, () => []);

  let dir = 1;
  let cursor = 0;
  for (const cell of sorted) {
    while (banks[cursor].length >= parallelCount) {
      cursor += dir;
      if (cursor >= seriesCount) {
        dir = -1;
        cursor = seriesCount - 1;
      } else if (cursor < 0) {
        dir = 1;
        cursor = 0;
      }
    }
    banks[cursor].push(cell);
    const next = cursor + dir;
    if (next >= seriesCount) {
      dir = -1;
      cursor = seriesCount - 1;
    } else if (next < 0) {
      dir = 1;
      cursor = 0;
    } else {
      cursor = next;
    }
  }

  if (parallelCount > 1 && seriesCount > 1) {
    const bankMah = (bank: CellCandidate[]) =>
      bank.reduce((acc, c) => acc + (c.mah ?? 0), 0);
    const objective = () => {
      const totals = banks.map(bankMah);
      const mahRange = Math.max(...totals) - Math.min(...totals);
      const mrAvgs = banks
        .map((bank) => {
          const vals = bank.map((c) => c.mr).filter((v): v is number => v !== null);
          return vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
        })
        .filter((v): v is number => v !== null);
      const mrRange = mrAvgs.length >= 2 ? Math.max(...mrAvgs) - Math.min(...mrAvgs) : 0;
      return mahRange * 10 + mrRange;
    };

    let bestScore = objective();
    let improved = true;
    let iter = 0;
    while (improved && iter < 40) {
      improved = false;
      iter += 1;
      for (let i = 0; i < seriesCount; i++) {
        for (let j = i + 1; j < seriesCount; j++) {
          for (let a = 0; a < banks[i].length; a++) {
            for (let b = 0; b < banks[j].length; b++) {
              const tmp = banks[i][a];
              banks[i][a] = banks[j][b];
              banks[j][b] = tmp;
              const nextScore = objective();
              if (nextScore + 1e-6 < bestScore) {
                bestScore = nextScore;
                improved = true;
              } else {
                banks[j][b] = banks[i][a];
                banks[i][a] = tmp;
              }
            }
          }
        }
      }
    }
  }

  return banks.map((bankCells, idx) => {
    const ordered = [...bankCells].sort((a, b) =>
      compareCellNumbers(a.cellNumber, b.cellNumber)
    );
    const totalMah = ordered.reduce((acc, c) => acc + (c.mah ?? 0), 0);
    const mrs = ordered.map((c) => c.mr).filter((v): v is number => v !== null);
    const avgMr =
      mrs.length > 0
        ? Math.round((mrs.reduce((a, b) => a + b, 0) / mrs.length) * 10) / 10
        : null;

    return {
      bankIndex: idx + 1,
      cells: ordered,
      totalMah: Math.round(totalMah),
      avgMr,
    };
  });
}

function evaluateSubset(
  subset: CellCandidate[],
  seriesCount: number,
  parallelCount: number,
  priority: PackPriority
) {
  const { wMah, wMr } = getPriorityWeights(priority);
  const banks = partitionIntoSeriesBanks(subset, seriesCount, parallelCount);
  const bankMahs = banks.map((b) => b.totalMah);
  const minBankMah = Math.min(...bankMahs);
  const maxBankMah = Math.max(...bankMahs);
  const avgBankMah = bankMahs.reduce((a, b) => a + b, 0) / Math.max(bankMahs.length, 1);
  const mahSpread = maxBankMah - minBankMah;
  const mahSpreadPct = avgBankMah > 0 ? (mahSpread / avgBankMah) * 100 : 0;

  const mrVals = subset
    .map((c) => c.mr)
    .filter((v): v is number => v !== null && v > 0);
  const minMr = mrVals.length > 0 ? Math.min(...mrVals) : null;
  const maxMr = mrVals.length > 0 ? Math.max(...mrVals) : null;
  const mrSpread =
    minMr !== null && maxMr !== null && mrVals.length >= 2 ? maxMr - minMr : null;
  const avgMr =
    mrVals.length > 0 ? mrVals.reduce((a, b) => a + b, 0) / mrVals.length : null;
  const mrSpreadPct =
    mrSpread !== null && avgMr !== null && avgMr > 0
      ? (mrSpread / Math.max(avgMr, 15)) * 100
      : 0;
  const missingMrPenalty = subset.length - mrVals.length;

  return {
    loss: wMah * mahSpreadPct + wMr * mrSpreadPct + missingMrPenalty * 2.5,
    banks,
    minBankMah,
    maxBankMah,
    avgBankMah: Math.round(avgBankMah),
    mahSpread: Math.round(mahSpread),
    mahSpreadPct: Math.round(mahSpreadPct * 10) / 10,
    minMr,
    maxMr,
    mrSpread: mrSpread === null ? null : Math.round(mrSpread * 10) / 10,
  };
}

function classifyQuality(
  mahSpreadPct: number,
  mrSpread: number | null
): { quality: PackSuggestion['quality']; qualityLabel: string } {
  if (mahSpreadPct <= 2.5 && (mrSpread === null || mrSpread <= 6)) {
    return { quality: 'ideal', qualityLabel: 'Идеальный баланс' };
  }
  if (mahSpreadPct <= 5.5 && (mrSpread === null || mrSpread <= 15)) {
    return { quality: 'good', qualityLabel: 'Хороший баланс' };
  }
  if (mahSpreadPct <= 10) {
    return { quality: 'fair', qualityLabel: 'Допустимый разброс' };
  }
  return { quality: 'wide', qualityLabel: 'Большой разброс' };
}

function selectBestPackSubset(
  pool: CellCandidate[],
  seriesCount: number,
  parallelCount: number,
  priority: PackPriority
): CellCandidate[] {
  const needed = seriesCount * parallelCount;
  if (pool.length <= needed) return [...pool];

  const subsets: CellCandidate[][] = [];
  const seen = new Set<string>();
  const addSubset = (cand: CellCandidate[]) => {
    if (cand.length !== needed) return;
    const key = cand
      .map((c) => c.cellNumber)
      .sort()
      .join('|');
    if (!seen.has(key)) {
      seen.add(key);
      subsets.push(cand);
    }
  };

  const byMah = [...pool].sort((a, b) => (a.mah ?? 0) - (b.mah ?? 0));
  for (let i = 0; i <= byMah.length - needed; i++) {
    addSubset(byMah.slice(i, i + needed));
  }

  const byMr = [...pool].sort((a, b) => (a.mr ?? 9999) - (b.mr ?? 9999));
  for (let i = 0; i <= byMr.length - needed; i++) {
    addSubset(byMr.slice(i, i + needed));
  }

  const { wMah, wMr } = getPriorityWeights(priority);
  const mahValues = pool.map((c) => c.mah ?? 0);
  const mahSpan = Math.max(Math.max(...mahValues) - Math.min(...mahValues), 200);
  const mrValues = pool.map((c) => c.mr).filter((v): v is number => v !== null);
  const mrSpan =
    mrValues.length >= 2
      ? Math.max(Math.max(...mrValues) - Math.min(...mrValues), 15)
      : 30;
  const medianMr =
    mrValues.length > 0
      ? [...mrValues].sort((a, b) => a - b)[Math.floor(mrValues.length / 2)]
      : 40;

  for (const anchor of pool) {
    const aMah = anchor.mah ?? 0;
    const aMr = anchor.mr ?? medianMr;
    const nearest = [...pool]
      .sort((a, b) => {
        const dA =
          wMah * (Math.abs((a.mah ?? 0) - aMah) / mahSpan) +
          wMr * (Math.abs((a.mr ?? medianMr) - aMr) / mrSpan) +
          (a.mr === null ? 0.05 : 0);
        const dB =
          wMah * (Math.abs((b.mah ?? 0) - aMah) / mahSpan) +
          wMr * (Math.abs((b.mr ?? medianMr) - aMr) / mrSpan) +
          (b.mr === null ? 0.05 : 0);
        return dA - dB;
      })
      .slice(0, needed);
    addSubset(nearest);
  }

  if (parallelCount > 1 && byMah.length >= needed) {
    const mid = Math.max(0, Math.floor((byMah.length - needed) / 2));
    addSubset(byMah.slice(mid, mid + needed));
    const ends: CellCandidate[] = [];
    let l = 0;
    let r = byMah.length - 1;
    while (ends.length < needed && l <= r) {
      ends.push(byMah[l++]);
      if (ends.length < needed && l <= r) ends.push(byMah[r--]);
    }
    addSubset(ends);
  }

  let bestSubset = subsets[0] ?? pool.slice(0, needed);
  let bestLoss = Infinity;
  for (const cand of subsets) {
    const stats = evaluateSubset(cand, seriesCount, parallelCount, priority);
    if (stats.loss < bestLoss) {
      bestLoss = stats.loss;
      bestSubset = cand;
    }
  }
  return bestSubset;
}

export function buildBalancedPacks(
  records: BatteryRecord[],
  options: PackMatcherOptions
): PackMatchReport {
  const seriesCount = Math.max(2, Math.min(16, Math.round(options.seriesCount)));
  const parallelCount = Math.max(1, Math.min(6, Math.round(options.parallelCount)));
  const cellsPerPack = seriesCount * parallelCount;

  const allCandidates = extractCellCandidates(
    records,
    options.dataSourceMode,
    options.capacityMode
  );

  let skippedNoMahCount = 0;
  let filteredOutCount = 0;
  const eligibleCandidates: CellCandidate[] = [];

  for (const cell of allCandidates) {
    if (cell.mah === null || cell.mah <= 0) {
      skippedNoMahCount += 1;
      continue;
    }
    if (
      options.excludedCells.has(cell.cellNumber) ||
      (options.minMah !== null && cell.mah < options.minMah) ||
      (options.maxMr !== null && cell.mr !== null && cell.mr > options.maxMr)
    ) {
      filteredOutCount += 1;
      continue;
    }
    eligibleCandidates.push(cell);
  }

  let pool = [...eligibleCandidates];
  const packs: PackSuggestion[] = [];

  while (pool.length >= cellsPerPack && packs.length < 6) {
    const chosen = selectBestPackSubset(
      pool,
      seriesCount,
      parallelCount,
      options.priority
    );
    const stats = evaluateSubset(chosen, seriesCount, parallelCount, options.priority);
    const { quality, qualityLabel } = classifyQuality(stats.mahSpreadPct, stats.mrSpread);

    packs.push({
      packIndex: packs.length + 1,
      seriesCount,
      parallelCount,
      label: `${seriesCount}S${parallelCount}P`,
      banks: stats.banks,
      nominalVoltage: Math.round(seriesCount * 3.7 * 10) / 10,
      maxVoltage: Math.round(seriesCount * 4.2 * 10) / 10,
      minBankMah: stats.minBankMah,
      maxBankMah: stats.maxBankMah,
      avgBankMah: stats.avgBankMah,
      mahSpread: stats.mahSpread,
      mahSpreadPct: stats.mahSpreadPct,
      minMr: stats.minMr,
      maxMr: stats.maxMr,
      mrSpread: stats.mrSpread,
      quality,
      qualityLabel,
    });

    const chosenSet = new Set(chosen.map((c) => c.cellNumber));
    pool = pool.filter((c) => !chosenSet.has(c.cellNumber));
  }

  return {
    allCandidates,
    eligibleCandidates,
    skippedNoMahCount,
    filteredOutCount,
    packs,
    leftoverCells: pool,
  };
}

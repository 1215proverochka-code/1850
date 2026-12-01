import type { BatteryRecord } from '../types/battery';
import { compareCellNumbers } from './localStorageDb';

export interface ChargeSession {
  id: string;
  cellNumber: string;
  startDate: string | null;
  endDate: string | null;
  sortDate: string;
  status: 'complete' | 'end_only' | 'in_progress';
  v1: number | null;
  v2: number | null;
  deltaV: number | null;
  mah: number | null;
  mwh: number | null;
  mr: number | null;
  w1: number | null;
  w2: number | null;
  a1: number | null;
  a2: number | null;
}

export interface CellChargeSummary {
  cellNumber: string;
  totalSessions: number;
  completeCount: number;
  endOnlyCount: number;
  inProgressCount: number;
  totalMah: number;
  totalMwh: number;
  avgMah: number | null;
  lastMah: number | null;
  lastV1: number | null;
  lastV2: number | null;
  lastDeltaV: number | null;
  lastEndDate: string | null;
}

export interface ChargeReport {
  sessions: ChargeSession[];
  perCell: CellChargeSummary[];
  completedOrEndOnlyCount: number;
  completeCount: number;
  endOnlyCount: number;
  inProgressCount: number;
  totalMah: number;
  totalMwh: number;
  avgMah: number | null;
  avgDeltaV: number | null;
}

export interface SnapshotSummary {
  records: BatteryRecord[];
  count: number;
  uniqueCells: number;
  avgMr: number | null;
  avgMah: number | null;
  avgVoltage: number | null;
  latestRecord: BatteryRecord | null;
}

export function getEffectiveStage(record: BatteryRecord): 'start' | 'end' | 'snapshot' {
  if (record.stage) return record.stage;
  if (record.v2 === null) {
    return record.v1 === null ? 'snapshot' : 'start';
  }
  return 'end';
}

export function computeChargeReport(records: BatteryRecord[]): ChargeReport {
  const chargeRecords = records.filter((r) => getEffectiveStage(r) !== 'snapshot');
  const byCell = new Map<string, BatteryRecord[]>();

  for (const rec of chargeRecords) {
    const cell = rec.cellNumber.trim();
    if (!cell) continue;
    const list = byCell.get(cell) ?? [];
    list.push(rec);
    byCell.set(cell, list);
  }

  const sessions: ChargeSession[] = [];
  const perCell: CellChargeSummary[] = [];
  const sortedCells = Array.from(byCell.keys()).sort(compareCellNumbers);

  for (const cellNumber of sortedCells) {
    const list = [...(byCell.get(cellNumber) ?? [])].sort(
      (a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt
    );

    const cellSessions: ChargeSession[] = [];
    let pendingStart: BatteryRecord | null = null;

    for (const r of list) {
      const effStage = getEffectiveStage(r);
      if (r.v1 !== null && r.v2 !== null) {
        if (pendingStart) {
          cellSessions.push({
            id: pendingStart.id,
            cellNumber,
            startDate: pendingStart.date,
            endDate: null,
            sortDate: pendingStart.date,
            status: 'in_progress',
            v1: pendingStart.v1,
            v2: null,
            deltaV: null,
            mah: pendingStart.mah,
            mwh: pendingStart.mwh,
            mr: pendingStart.mr,
            w1: pendingStart.w1,
            w2: null,
            a1: pendingStart.a1,
            a2: null,
          });
          pendingStart = null;
        }
        cellSessions.push({
          id: r.id,
          cellNumber,
          startDate: r.date,
          endDate: r.date,
          sortDate: r.date,
          status: 'complete',
          v1: r.v1,
          v2: r.v2,
          deltaV: Number((r.v2 - r.v1).toFixed(3)),
          mah: r.mah,
          mwh: r.mwh,
          mr: r.mr,
          w1: r.w1,
          w2: r.w2,
          a1: r.a1,
          a2: r.a2,
        });
      } else if (effStage === 'start') {
        if (pendingStart) {
          cellSessions.push({
            id: pendingStart.id,
            cellNumber,
            startDate: pendingStart.date,
            endDate: null,
            sortDate: pendingStart.date,
            status: 'in_progress',
            v1: pendingStart.v1,
            v2: null,
            deltaV: null,
            mah: pendingStart.mah,
            mwh: pendingStart.mwh,
            mr: pendingStart.mr,
            w1: pendingStart.w1,
            w2: null,
            a1: pendingStart.a1,
            a2: null,
          });
        }
        pendingStart = r;
      } else if (pendingStart) {
        const v1 = pendingStart.v1;
        const v2 = r.v2;
        const deltaV = v1 !== null && v2 !== null ? Number((v2 - v1).toFixed(3)) : null;
        cellSessions.push({
          id: `${pendingStart.id}_${r.id}`,
          cellNumber,
          startDate: pendingStart.date,
          endDate: r.date,
          sortDate: r.date,
          status: v1 !== null && v2 !== null ? 'complete' : 'end_only',
          v1,
          v2,
          deltaV,
          mah: r.mah ?? pendingStart.mah,
          mwh: r.mwh ?? pendingStart.mwh,
          mr: r.mr ?? pendingStart.mr,
          w1: pendingStart.w1 ?? r.w1,
          w2: r.w2 ?? pendingStart.w2,
          a1: pendingStart.a1 ?? r.a1,
          a2: r.a2 ?? pendingStart.a2,
        });
        pendingStart = null;
      } else {
        cellSessions.push({
          id: r.id,
          cellNumber,
          startDate: null,
          endDate: r.date,
          sortDate: r.date,
          status: 'end_only',
          v1: r.v1,
          v2: r.v2,
          deltaV: r.v1 !== null && r.v2 !== null ? Number((r.v2 - r.v1).toFixed(3)) : null,
          mah: r.mah,
          mwh: r.mwh,
          mr: r.mr,
          w1: r.w1,
          w2: r.w2,
          a1: r.a1,
          a2: r.a2,
        });
      }
    }

    if (pendingStart) {
      cellSessions.push({
        id: pendingStart.id,
        cellNumber,
        startDate: pendingStart.date,
        endDate: null,
        sortDate: pendingStart.date,
        status: 'in_progress',
        v1: pendingStart.v1,
        v2: null,
        deltaV: null,
        mah: pendingStart.mah,
        mwh: pendingStart.mwh,
        mr: pendingStart.mr,
        w1: pendingStart.w1,
        w2: null,
        a1: pendingStart.a1,
        a2: null,
      });
    }

    sessions.push(...cellSessions);

    const completedSessions = cellSessions.filter((s) => s.status !== 'in_progress');
    const mahValues = completedSessions
      .map((s) => s.mah)
      .filter((v): v is number => v !== null);
    const totalMah = mahValues.reduce((acc, v) => acc + v, 0);
    const totalMwh = completedSessions.reduce((acc, s) => acc + (s.mwh ?? 0), 0);
    const lastCompleted = completedSessions[completedSessions.length - 1] ?? null;

    perCell.push({
      cellNumber,
      totalSessions: cellSessions.length,
      completeCount: cellSessions.filter((s) => s.status === 'complete').length,
      endOnlyCount: cellSessions.filter((s) => s.status === 'end_only').length,
      inProgressCount: cellSessions.filter((s) => s.status === 'in_progress').length,
      totalMah,
      totalMwh,
      avgMah: mahValues.length > 0 ? Math.round(totalMah / mahValues.length) : null,
      lastMah: lastCompleted?.mah ?? null,
      lastV1: lastCompleted?.v1 ?? null,
      lastV2: lastCompleted?.v2 ?? null,
      lastDeltaV: lastCompleted?.deltaV ?? null,
      lastEndDate: lastCompleted?.endDate ?? null,
    });
  }

  const finishedSessions = sessions.filter((s) => s.status !== 'in_progress');
  const finishedMahs = finishedSessions
    .map((s) => s.mah)
    .filter((v): v is number => v !== null);
  const finishedDeltas = finishedSessions
    .map((s) => s.deltaV)
    .filter((v): v is number => v !== null);
  const totalMah = finishedMahs.reduce((acc, v) => acc + v, 0);
  const totalMwh = finishedSessions.reduce((acc, s) => acc + (s.mwh ?? 0), 0);

  return {
    sessions,
    perCell,
    completedOrEndOnlyCount: finishedSessions.length,
    completeCount: sessions.filter((s) => s.status === 'complete').length,
    endOnlyCount: sessions.filter((s) => s.status === 'end_only').length,
    inProgressCount: sessions.filter((s) => s.status === 'in_progress').length,
    totalMah,
    totalMwh,
    avgMah: finishedMahs.length > 0 ? Math.round(totalMah / finishedMahs.length) : null,
    avgDeltaV:
      finishedDeltas.length > 0
        ? Number(
            (finishedDeltas.reduce((acc, v) => acc + v, 0) / finishedDeltas.length).toFixed(2)
          )
        : null,
  };
}

export function computeSnapshotSummary(records: BatteryRecord[]): SnapshotSummary {
  const snapshots = records
    .filter((r) => getEffectiveStage(r) === 'snapshot')
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);

  const uniqueCells = new Set(
    snapshots.map((r) => r.cellNumber.trim()).filter(Boolean)
  ).size;
  const mrList = snapshots.map((r) => r.mr).filter((v): v is number => v !== null);
  const mahList = snapshots.map((r) => r.mah).filter((v): v is number => v !== null);
  const voltList = snapshots
    .map((r) => r.v1 ?? r.v2)
    .filter((v): v is number => v !== null);

  return {
    records: snapshots,
    count: snapshots.length,
    uniqueCells,
    avgMr: mrList.length > 0 ? Math.round(mrList.reduce((a, b) => a + b, 0) / mrList.length) : null,
    avgMah:
      mahList.length > 0 ? Math.round(mahList.reduce((a, b) => a + b, 0) / mahList.length) : null,
    avgVoltage:
      voltList.length > 0
        ? Number((voltList.reduce((a, b) => a + b, 0) / voltList.length).toFixed(2))
        : null,
    latestRecord: snapshots[snapshots.length - 1] ?? null,
  };
}

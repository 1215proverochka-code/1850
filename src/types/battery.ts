export type MeasurementStage = 'start' | 'end' | 'snapshot';

export interface BatteryRecord {
  id: string;
  date: string; // YYYY-MM-DD
  cellNumber: string; // Порядковый номер АКБ
  stage?: MeasurementStage; // start = Начало зарядки, end = Конец зарядки, snapshot = Фиксация данных
  mr: number | null; // MR (сопротивление, мОм)
  v1: number | null; // V1 (Вольты начало)
  v2: number | null; // V2 (Вольты окончание)
  w1: number | null; // W1 (Ватты начало)
  w2: number | null; // W2 (Ватты окончание)
  a1: number | null; // A1 (Ампераж начало)
  a2: number | null; // A2 (Ампераж окончание)
  mah: number | null; // mAh (Ёмкость)
  mwh: number | null; // mWh (Энергия)
  notes?: string;
  source?: 'photo' | 'manual';
  createdAt: number;
  updatedAt: number;
}

export interface PhotoAnalysisResult {
  cellNumber: string | null;
  mr: number | null;
  voltage: number | null;
  w: number | null;
  a: number | null;
  mah: number | null;
  mwh: number | null;
  testerMode?: string | null;
  notes?: string | null;
}

export interface BatchTableRow {
  cellNumber: string | null;
  mr: number | null;
  v1: number | null;
  v2: number | null;
  w: number | null;
  a: number | null;
  mah: number | null;
  mwh: number | null;
  notes?: string | null;
}

export interface TablePhotoAnalysisResult {
  rows: BatchTableRow[];
  detectedColumns: string[];
  summary: string | null;
}

export type AppTab = 'records' | 'add' | 'compare' | 'cells';

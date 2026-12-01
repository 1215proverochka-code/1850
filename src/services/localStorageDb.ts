import type { BatteryRecord } from '../types/battery';

const DB_NAME = 'battery_18650_local_db';
const DB_VERSION = 1;
const STORE_NAME = 'records';
const LS_FALLBACK_KEY = 'battery_18650_records_v1';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('date', 'date', { unique: false });
        store.createIndex('cellNumber', 'cellNumber', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open error'));
  });
}

export function normalizeBatteryRecord(raw: unknown): BatteryRecord {
  const item = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

  const v1 = num(item.v1);
  const v2 = num(item.v2);
  const stage =
    item.stage === 'start' || item.stage === 'end' || item.stage === 'snapshot'
      ? item.stage
      : undefined;
  const isEnd = stage === 'end' || (!stage && v2 !== null && v1 === null);

  const legacyW = num(item.w);
  const legacyA = num(item.a);

  let w1 = num(item.w1);
  let w2 = num(item.w2);
  if (w1 === null && w2 === null && legacyW !== null) {
    if (isEnd) w2 = legacyW;
    else w1 = legacyW;
  }

  let a1 = num(item.a1);
  let a2 = num(item.a2);
  if (a1 === null && a2 === null && legacyA !== null) {
    if (isEnd) a2 = legacyA;
    else a1 = legacyA;
  }

  return {
    id: typeof item.id === 'string' ? item.id : generateRecordId(),
    date: typeof item.date === 'string' ? item.date : getTodayIsoDate(),
    cellNumber: typeof item.cellNumber === 'string' ? item.cellNumber : '',
    stage,
    mr: num(item.mr),
    v1,
    v2,
    w1,
    w2,
    a1,
    a2,
    mah: num(item.mah),
    mwh: num(item.mwh),
    notes: typeof item.notes === 'string' ? item.notes : undefined,
    source: item.source === 'photo' || item.source === 'manual' ? item.source : undefined,
    createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
    updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : Date.now(),
  };
}

function readLocalStorageFallback(): BatteryRecord[] {
  try {
    const raw = localStorage.getItem(LS_FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(normalizeBatteryRecord) : [];
  } catch {
    return [];
  }
}

function writeLocalStorageFallback(records: BatteryRecord[]): void {
  try {
    localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(records));
  } catch {
    // ignore storage quota errors
  }
}

export async function getAllRecords(): Promise<BatteryRecord[]> {
  try {
    const db = await openDatabase();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const list = (req.result ?? []).map(normalizeBatteryRecord);
        if (list.length === 0) {
          resolve(readLocalStorageFallback());
        } else {
          writeLocalStorageFallback(list);
          resolve(list);
        }
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return readLocalStorageFallback();
  }
}

export async function saveRecord(record: BatteryRecord): Promise<BatteryRecord[]> {
  const existing = await getAllRecords();
  const updated = existing.some((r) => r.id === record.id)
    ? existing.map((r) => (r.id === record.id ? record : r))
    : [record, ...existing];
  writeLocalStorageFallback(updated);

  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // localStorage fallback already updated
  }
  return updated;
}

export async function saveRecordsBatch(records: BatteryRecord[]): Promise<BatteryRecord[]> {
  if (records.length === 0) return getAllRecords();
  const existing = await getAllRecords();
  const map = new Map<string, BatteryRecord>();
  for (const r of existing) map.set(r.id, r);
  for (const r of records) map.set(r.id, r);
  const updated = Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
  writeLocalStorageFallback(updated);

  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const record of records) {
        store.put(record);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // localStorage fallback already updated
  }
  return updated;
}

export async function deleteRecord(id: string): Promise<BatteryRecord[]> {
  const existing = await getAllRecords();
  const updated = existing.filter((r) => r.id !== id);
  writeLocalStorageFallback(updated);

  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
  return updated;
}

export async function replaceAllRecords(records: BatteryRecord[]): Promise<BatteryRecord[]> {
  writeLocalStorageFallback(records);
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.clear();
      for (const r of records) {
        store.put(r);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
  return records;
}

export function compareCellNumbers(a: string, b: string): number {
  const na = Number(a);
  const nb = Number(b);
  const aIsNum = !Number.isNaN(na) && a.trim() !== '';
  const bIsNum = !Number.isNaN(nb) && b.trim() !== '';
  if (aIsNum && bIsNum) return na - nb;
  return a.localeCompare(b, 'ru', { numeric: true, sensitivity: 'base' });
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatRuDate(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-');
  return `${d}.${m}.${y}`;
}

export function generateRecordId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `rec_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

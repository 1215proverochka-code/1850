import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Battery,
  Moon,
  Plus,
  Sun,
  Table2,
} from 'lucide-react';
import type { AppTab, BatteryRecord } from './types/battery';
import {
  deleteRecord,
  generateRecordId,
  getAllRecords,
  replaceAllRecords,
  saveRecord,
  saveRecordsBatch,
} from './services/localStorageDb';
import { RecordsTableView } from './components/RecordsTableView';
import { RecordEntryView } from './components/RecordEntryView';
import { ComparisonView } from './components/ComparisonView';
import { CellsDirectoryView } from './components/CellsDirectoryView';
import { DashboardOverview } from './components/DashboardOverview';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';

export function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('records');
  const [records, setRecords] = useState<BatteryRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [editingRecord, setEditingRecord] = useState<BatteryRecord | null>(null);
  const [preselectedCellNumber, setPreselectedCellNumber] = useState<string | undefined>(
    undefined
  );
  const [compareCellNumber, setCompareCellNumber] = useState<string | undefined>(
    undefined
  );
  const [compareCellsSeed, setCompareCellsSeed] = useState<
    { cells: string[]; nonce: number } | undefined
  >(undefined);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('battery_18650_theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('battery_18650_theme', theme);
    } catch {
      // ignore storage errors
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#000000' : '#f5f7f5');
    }
  }, [theme]);

  useEffect(() => {
    let mounted = true;
    getAllRecords()
      .then((list) => {
        if (mounted) {
          setRecords(list);
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (mounted) setIsLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const handleSaveRecord = async (
    payload: Omit<BatteryRecord, 'id' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => {
    const now = Date.now();
    const prev = existingId ? records.find((r) => r.id === existingId) : undefined;
    const saved = await saveRecord({
      ...payload,
      id: prev ? prev.id : generateRecordId(),
      createdAt: prev ? prev.createdAt : now,
      updatedAt: now,
    });
    setRecords(saved);
    setEditingRecord(null);
    setPreselectedCellNumber(undefined);
    if (existingId) {
      setActiveTab('records');
    }
  };

  const handleSaveBatch = async (
    batch: Omit<BatteryRecord, 'id' | 'createdAt' | 'updatedAt'>[]
  ) => {
    const now = Date.now();
    const updated = await saveRecordsBatch(
      batch.map((item, idx) => ({
        ...item,
        id: generateRecordId(),
        createdAt: now + idx,
        updatedAt: now + idx,
      }))
    );
    setRecords(updated);
  };

  const handleDeleteRecord = async (id: string) => {
    const updated = await deleteRecord(id);
    setRecords(updated);
  };

  const handleStartEdit = (record: BatteryRecord) => {
    setEditingRecord(record);
    setPreselectedCellNumber(undefined);
    setActiveTab('add');
  };

  const handleAddNew = (cellNumber?: string) => {
    setEditingRecord(null);
    setPreselectedCellNumber(cellNumber);
    setActiveTab('add');
  };

  const handleCompareCell = (cellNumber: string) => {
    setCompareCellNumber(cellNumber);
    setActiveTab('compare');
  };

  const handleCompareCells = (cells: string[]) => {
    setCompareCellsSeed({ cells, nonce: Date.now() });
    setActiveTab('compare');
  };

  const handleImportBackup = async (imported: BatteryRecord[]) => {
    const merged = new Map<string, BatteryRecord>();
    for (const r of records) merged.set(r.id, r);
    for (const r of imported) merged.set(r.id, r);
    const sorted = Array.from(merged.values()).sort(
      (a, b) => b.createdAt - a.createdAt
    );
    const updated = await replaceAllRecords(sorted);
    setRecords(updated);
  };

  const handleClearAll = async () => {
    const updated = await replaceAllRecords([]);
    setRecords(updated);
  };

  const navItems: { id: AppTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'records', label: 'Таблица', icon: Table2 },
    { id: 'add', label: 'Добавить', icon: Plus },
    { id: 'compare', label: 'Сравнение', icon: BarChart3 },
    { id: 'cells', label: 'База АКБ', icon: Battery },
  ];

  return (
    <div className="min-h-screen bg-[#f5f7f5] text-[#18221d] dark:bg-black dark:text-white pb-24 md:pb-10">
      <header className="lab-header sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md pt-safe dark:border-zinc-800 dark:bg-black/95">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:h-16 sm:gap-8 sm:px-6">
          <button
            type="button"
            onClick={() => setActiveTab('records')}
            aria-label="18650 Lab — к таблице замеров"
            className="lab-brand font-display text-base font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 sm:text-lg"
          >
            <span className="lab-brand-mark" aria-hidden="true">
              <Battery className="h-5 w-5" />
            </span>
            <span>
              18650 <span className="lab-brand-light">Lab</span>
            </span>
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-white">
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'add') {
                      if (!editingRecord) setPreselectedCellNumber(undefined);
                    } else {
                      setEditingRecord(null);
                    }
                    setActiveTab(item.id);
                  }}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'text-slate-950 font-semibold underline decoration-[#4c9c2b] decoration-2 underline-offset-8 dark:text-white dark:decoration-[#9ce56e]'
                      : 'hover:text-slate-900 dark:text-white/80 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              aria-label={
                theme === 'dark'
                  ? 'Включить светлую тему'
                  : 'Включить глубокую чёрную тему'
              }
              title={theme === 'dark' ? 'Светлая тема' : 'Глубокая чёрная тема'}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-zinc-700 dark:bg-black dark:text-white dark:hover:bg-zinc-900 whitespace-nowrap shrink-0"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-4 w-4 text-amber-400 shrink-0" />
                  <span className="hidden sm:inline">Светлая</span>
                </>
              ) : (
                <>
                  <Moon className="h-4 w-4 text-slate-600 shrink-0" />
                  <span className="hidden sm:inline">Чёрная</span>
                </>
              )}
            </button>

            <PWAInstallButton />

            <button
              type="button"
              onClick={() => handleAddNew()}
              className="hidden sm:inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span>Новый замер</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-7">
        {!isLoading && <DashboardOverview records={records} activeTab={activeTab} />}

        {isLoading ? (
          <div className="space-y-3">
            <div className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-zinc-800 dark:bg-black" />
            <div className="h-64 animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-zinc-800 dark:bg-black" />
          </div>
        ) : (
          <>
            {activeTab === 'records' && (
              <RecordsTableView
                records={records}
                onEdit={handleStartEdit}
                onDelete={handleDeleteRecord}
                onAddNew={() => handleAddNew()}
                onInspectCell={handleCompareCell}
              />
            )}

            {activeTab === 'add' && (
              <RecordEntryView
                existingRecords={records}
                editingRecord={editingRecord}
                preselectedCellNumber={preselectedCellNumber}
                onSave={handleSaveRecord}
                onSaveBatch={handleSaveBatch}
                onGoToRecords={() => setActiveTab('records')}
                onCancelEdit={() => {
                  setEditingRecord(null);
                  setActiveTab('records');
                }}
              />
            )}

            {activeTab === 'compare' && (
              <ComparisonView
                records={records}
                initialCellNumber={compareCellNumber}
                initialCompareCells={compareCellsSeed}
              />
            )}

            {activeTab === 'cells' && (
              <CellsDirectoryView
                records={records}
                onCompareCell={handleCompareCell}
                onCompareCells={handleCompareCells}
                onAddForCell={(cellNumber) => handleAddNew(cellNumber)}
                onImportBackup={handleImportBackup}
                onClearAll={handleClearAll}
              />
            )}
          </>
        )}
      </main>

      <nav
        aria-label="Основная навигация"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md pb-safe dark:border-zinc-800 dark:bg-black/95 md:hidden"
      >
        <div className="grid h-16 grid-cols-4 items-center">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'add') {
                    if (!editingRecord) setPreselectedCellNumber(undefined);
                  } else {
                    setEditingRecord(null);
                  }
                  setActiveTab(item.id);
                }}
                className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 transition-colors ${
                  isActive
                    ? 'text-[#3f8a22] dark:text-[#9ce56e]'
                    : 'text-slate-500 hover:text-slate-800 dark:text-white/80 dark:hover:text-white'
                }`}
              >
                <Icon className={`h-5 w-5 ${isActive ? 'stroke-[2.4]' : 'stroke-[1.8]'}`} />
                <span className="text-[11px] font-medium tracking-tight whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <OfflineIndicator />
    </div>
  );
}

export default App;

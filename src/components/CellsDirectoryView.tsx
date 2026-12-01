import React, { useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Battery,
  Download,
  HardDrive,
  Layers,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import type { BatteryRecord } from '../types/battery';
import {
  compareCellNumbers,
  formatRuDate,
  normalizeBatteryRecord,
} from '../services/localStorageDb';
import { exportRecordsToJsonBackup } from '../services/exportService';
import { getCustomApiBaseUrl, setCustomApiBaseUrl } from '../services/photoApi';
import { PackMatcherSection } from './PackMatcherSection';

interface CellsDirectoryViewProps {
  records: BatteryRecord[];
  onCompareCell: (cellNumber: string) => void;
  onCompareCells: (cellNumbers: string[]) => void;
  onAddForCell: (cellNumber: string) => void;
  onImportBackup: (records: BatteryRecord[]) => Promise<void>;
  onClearAll: () => Promise<void>;
}

export const CellsDirectoryView: React.FC<CellsDirectoryViewProps> = ({
  records,
  onCompareCell,
  onCompareCells,
  onAddForCell,
  onImportBackup,
  onClearAll,
}) => {
  const [section, setSection] = useState<'directory' | 'packs'>('directory');
  const [confirmClear, setConfirmClear] = useState(false);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [apiUrl, setApiUrl] = useState<string>(() => getCustomApiBaseUrl());
  const fileInputRef = useRef<HTMLInputElement>(null);

  const cellsSummary = useMemo(() => {
    const map = new Map<string, BatteryRecord[]>();
    for (const rec of records) {
      const num = rec.cellNumber.trim();
      if (!num) continue;
      const list = map.get(num) ?? [];
      list.push(rec);
      map.set(num, list);
    }

    return Array.from(map.entries())
      .sort(([a], [b]) => compareCellNumbers(a, b))
      .map(([cellNumber, cellRecords]) => {
        const sorted = [...cellRecords].sort(
          (a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt
        );
        const latest = sorted[sorted.length - 1];
        const maxMah = Math.max(...sorted.map((r) => r.mah ?? 0));
        return {
          cellNumber,
          count: sorted.length,
          latest,
          maxMah: maxMah > 0 ? maxMah : null,
        };
      });
  }, [records]);

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const rawList = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.records)
        ? parsed.records
        : null;

      if (!rawList) {
        setBackupMessage('Неверный формат файла резервной копии JSON.');
        return;
      }

      const validRecords = rawList
        .filter(
          (r: unknown): r is BatteryRecord =>
            typeof r === 'object' &&
            r !== null &&
            typeof (r as { id?: unknown }).id === 'string' &&
            typeof (r as { date?: unknown }).date === 'string' &&
            typeof (r as { cellNumber?: unknown }).cellNumber === 'string'
        )
        .map(normalizeBatteryRecord);

      await onImportBackup(validRecords);
      setBackupMessage(`Восстановлено записей: ${validRecords.length}`);
    } catch {
      setBackupMessage('Ошибка чтения файла резервной копии.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-slate-200 bg-white p-1.5 sm:inline-grid sm:grid-cols-2">
        <button
          type="button"
          onClick={() => setSection('directory')}
          className={`inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
            section === 'directory'
              ? 'bg-slate-900 text-white'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <Battery className="h-4 w-4 shrink-0" />
          <span>База АКБ ({cellsSummary.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setSection('packs')}
          className={`inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
            section === 'packs'
              ? 'bg-sky-600 text-white'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <Layers className="h-4 w-4 shrink-0" />
          <span>Подбор сборок (2S–6S)</span>
        </button>
      </div>

      {section === 'packs' ? (
        <PackMatcherSection records={records} onCompareCells={onCompareCells} />
      ) : (
        <>
          <section>
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900 sm:text-lg">
                  База аккумуляторов по номерам
                </h2>
                <p className="text-xs text-slate-500">
                  Всего пронумерованных АКБ:{' '}
                  <span className="font-mono font-semibold text-slate-800">
                    {cellsSummary.length}
                  </span>
                </p>
              </div>
            </div>

            {cellsSummary.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center">
                <Battery className="mx-auto h-8 w-8 text-slate-400" />
                <p className="mt-2 text-sm font-semibold text-slate-800">
                  Пока нет зарегистрированных АКБ
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  После добавления замеров здесь появится карточка каждого аккумулятора по его порядковому номеру.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {cellsSummary.map((cell) => (
                  <div
                    key={cell.cellNumber}
                    className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4"
                  >
                    <div>
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="font-mono text-lg font-bold text-slate-900">
                          АКБ №{cell.cellNumber}
                        </h3>
                        <span className="text-xs text-slate-500 font-mono">
                          замеров: {cell.count}
                        </span>
                      </div>

                      <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-xs">
                        <div>
                          <div className="text-slate-400">Последний</div>
                          <div className="font-mono font-medium text-slate-800">
                            {formatRuDate(cell.latest.date)}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400">mAh</div>
                          <div className="font-mono font-semibold text-sky-700">
                            {cell.latest.mah ?? '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400">MR (мОм)</div>
                          <div className="font-mono font-semibold text-slate-900">
                            {cell.latest.mr ?? '—'}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-3">
                      <button
                        type="button"
                        onClick={() => onCompareCell(cell.cellNumber)}
                        className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <BarChart3 className="h-3.5 w-3.5" />
                        <span>По датам</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onAddForCell(cell.cellNumber)}
                        className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Замер</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
            <div className="flex items-start gap-3">
              <span className="lab-icon-badge mt-0.5" aria-hidden="true">
                <HardDrive className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Локальное хранилище устройства
                </h2>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  Все ваши замеры хранятся исключительно в локальной базе браузера (IndexedDB) на этом телефоне/ПК без отправки на сторонние серверы. Вы можете скачать резервную копию JSON для переноса на другой Android-смартфон.
                </p>
              </div>
            </div>

            {backupMessage && (
              <div className="mt-3 rounded-xl bg-sky-50 px-3 py-2 text-xs font-medium text-sky-900">
                {backupMessage}
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleRestoreFile}
              className="hidden"
            />

            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={records.length === 0}
                onClick={async () => {
                  try {
                    const res = await exportRecordsToJsonBackup(records);
                    setBackupMessage(res.message);
                  } catch (err) {
                    setBackupMessage(
                      err instanceof Error
                        ? err.message
                        : 'Ошибка создания резервной копии.'
                    );
                  }
                }}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <Download className="h-4 w-4" />
                <span>Скачать копию (JSON)</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Upload className="h-4 w-4" />
                <span>Восстановить из JSON</span>
              </button>

              {records.length > 0 && !confirmClear && (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 sm:ml-auto"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>Очистить базу</span>
                </button>
              )}

              {confirmClear && (
                <div className="flex w-full items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900 sm:w-auto sm:ml-auto">
                  <span>Удалить все {records.length} записей?</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-3 py-1 font-medium text-slate-700"
                    >
                      Отмена
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await onClearAll();
                        setConfirmClear(false);
                        setBackupMessage('Локальная база очищена.');
                      }}
                      className="min-h-[36px] rounded-lg bg-rose-600 px-3 py-1 font-semibold text-white"
                    >
                      Удалить всё
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="mt-5 border-t border-slate-100 pt-4">
              <label
                htmlFor="apk-server-url"
                className="block text-xs font-semibold text-slate-700"
              >
                Сервер распознавания по фото (для APK, необязательно)
              </label>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Если поле пустое, в APK автоматически работает встроенное локальное распознавание на телефоне. При желании укажите адрес вашего развёрнутого сервера (например, https://example.run.app).
              </p>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                <input
                  id="apk-server-url"
                  type="url"
                  placeholder="https://..."
                  value={apiUrl}
                  onChange={(e) => setApiUrl(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    setCustomApiBaseUrl(apiUrl);
                    setBackupMessage(
                      apiUrl.trim()
                        ? 'Адрес сервера распознавания сохранён.'
                        : 'Включено локальное распознавание на устройстве.'
                    );
                  }}
                  className="min-h-[42px] shrink-0 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Сохранить адрес
                </button>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
};

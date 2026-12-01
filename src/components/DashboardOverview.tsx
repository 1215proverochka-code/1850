import React from 'react';
import { Activity, Battery, HardDrive, Zap } from 'lucide-react';
import type { AppTab, BatteryRecord } from '../types/battery';

interface DashboardOverviewProps {
  records: BatteryRecord[];
  activeTab: AppTab;
}

const TAB_COPY: Record<AppTab, { title: string; description: string }> = {
  records: {
    title: 'Ваша лаборатория',
    description: 'Все замеры аккумуляторов 18650 — в одном удобном месте.',
  },
  add: {
    title: 'Новый замер',
    description: 'Внесите данные вручную, с фото тестера или импортируйте сразу таблицу.',
  },
  compare: {
    title: 'Сравнение',
    description: 'Сопоставляйте характеристики по датам и следите за состоянием ячеек.',
  },
  cells: {
    title: 'База аккумуляторов',
    description: 'Изучайте историю ячеек, подбирайте сборки S×P и управляйте резервными копиями.',
  },
};

export const DashboardOverview: React.FC<DashboardOverviewProps> = ({
  records,
  activeTab,
}) => {
  const uniqueCells = new Set(
    records.map((r) => r.cellNumber.trim()).filter(Boolean)
  ).size;
  const mahList = records
    .map((r) => r.mah)
    .filter((v): v is number => v !== null && v > 0);
  const avgMah = mahList.length
    ? Math.round(mahList.reduce((acc, v) => acc + v, 0) / mahList.length)
    : null;
  const copy = TAB_COPY[activeTab];

  return (
    <section className="lab-overview" aria-labelledby="page-title">
      <div className="lab-overview-topline">
        <span className="lab-eyebrow">
          <Battery aria-hidden="true" />
          <span>Простой учёт · Точные данные</span>
        </span>
        <span className="lab-status">
          <HardDrive className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Локальная база</span>
        </span>
      </div>

      <div className="lab-overview-main">
        <div className="lab-overview-copy">
          <h1 id="page-title">
            {copy.title}
            <span>.</span>
          </h1>
          <p>{copy.description}</p>
        </div>

        <div className="lab-stat-grid" aria-label="Статистика базы аккумуляторов">
          <div className="lab-stat-card">
            <span className="lab-stat-icon">
              <Battery aria-hidden="true" />
            </span>
            <span className="lab-stat-value font-mono tabular-nums">{uniqueCells}</span>
            <span className="lab-stat-label">аккумуляторов</span>
          </div>

          <div className="lab-stat-card">
            <span className="lab-stat-icon lab-stat-icon-violet">
              <Activity aria-hidden="true" />
            </span>
            <span className="lab-stat-value font-mono tabular-nums">{records.length}</span>
            <span className="lab-stat-label">всего замеров</span>
          </div>

          <div className="lab-stat-card">
            <span className="lab-stat-icon lab-stat-icon-amber">
              <Zap aria-hidden="true" />
            </span>
            <span className="lab-stat-value font-mono tabular-nums">
              {avgMah === null ? '—' : avgMah.toLocaleString('ru-RU')}
            </span>
            <span className="lab-stat-label">средн. мА·ч</span>
          </div>
        </div>
      </div>
    </section>
  );
};

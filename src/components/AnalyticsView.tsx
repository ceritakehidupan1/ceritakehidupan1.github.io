import React, { useMemo, useState } from 'react';
import { MousePointerClick, RefreshCw } from 'lucide-react';
import type { ClickEvent, ShortLink } from '../types';
import { formatShortPath } from '../utils/cloudflareGenerator';

interface AnalyticsViewProps {
  links: ShortLink[];
  clickEvents: ClickEvent[];
  selectedLinkId: string;
  onSelectLinkId: (linkId: string) => void;
  onRecordTestClick: (link: ShortLink) => Promise<void>;
  onRefreshClicks: () => Promise<void>;
}

type DayWindow = 7 | 14 | 30;

function formatDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDayLabel(dayKey: string): string {
  const [, m, d] = dayKey.split('-');
  return `${d}/${m}`;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  links,
  clickEvents,
  selectedLinkId,
  onSelectLinkId,
  onRecordTestClick,
  onRefreshClicks,
}) => {
  const [dayWindow, setDayWindow] = useState<DayWindow>(14);
  const [hoveredDay, setHoveredDay] = useState<string | null>(null);
  const [testingClick, setTestingClick] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const filteredEvents = useMemo(() => {
    const cutoff = Date.now() - dayWindow * 86400 * 1000;
    return clickEvents.filter((ev) => {
      if (selectedLinkId !== 'all' && ev.linkId !== selectedLinkId) {
        return false;
      }
      const ts = Date.parse(ev.occurredAtIso);
      return Number.isNaN(ts) ? true : ts >= cutoff;
    });
  }, [clickEvents, selectedLinkId, dayWindow]);

  const selectedLink = useMemo(
    () => links.find((l) => l.id === selectedLinkId) || null,
    [links, selectedLinkId]
  );

  const totalClicksAllTime = useMemo(() => {
    if (selectedLink) return selectedLink.clickCount;
    return links.reduce((sum, item) => sum + item.clickCount, 0);
  }, [links, selectedLink]);

  const todayKey = formatDayKey(new Date());
  const clicksToday = useMemo(
    () =>
      filteredEvents.filter((ev) => {
        const dt = new Date(ev.occurredAtIso);
        return !Number.isNaN(dt.getTime()) && formatDayKey(dt) === todayKey;
      }).length,
    [filteredEvents, todayKey]
  );

  const qrCount = useMemo(
    () => filteredEvents.filter((ev) => ev.sourceType === 'qr').length,
    [filteredEvents]
  );

  const dailySeries = useMemo(() => {
    const buckets = new Map<string, number>();
    const now = new Date();
    for (let i = dayWindow - 1; i >= 0; i -= 1) {
      const dt = new Date(now.getTime() - i * 86400 * 1000);
      buckets.set(formatDayKey(dt), 0);
    }
    for (const ev of filteredEvents) {
      const dt = new Date(ev.occurredAtIso);
      if (Number.isNaN(dt.getTime())) continue;
      const key = formatDayKey(dt);
      if (buckets.has(key)) {
        buckets.set(key, (buckets.get(key) || 0) + 1);
      }
    }
    return Array.from(buckets.entries()).map(([key, count]) => ({
      key,
      label: formatDayLabel(key),
      count,
    }));
  }, [filteredEvents, dayWindow]);

  const maxDailyCount = useMemo(
    () => Math.max(1, ...dailySeries.map((d) => d.count)),
    [dailySeries]
  );

  const referrerBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ev of filteredEvents) {
      const key = ev.referrer || 'Direct';
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [filteredEvents]);

  const deviceBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ev of filteredEvents) {
      const key = ev.device || 'Desktop';
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
  }, [filteredEvents]);

  const browserBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ev of filteredEvents) {
      const key = ev.browser || 'Lainnya';
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [filteredEvents]);

  const topLinks = useMemo(() => {
    return [...links]
      .sort((a, b) => b.clickCount - a.clickCount)
      .slice(0, 6);
  }, [links]);

  const handleSimulateClick = async () => {
    const target = selectedLink || links.find((l) => l.status === 'active') || links[0];
    if (!target) return;
    setTestingClick(true);
    try {
      await onRecordTestClick(target);
    } finally {
      setTestingClick(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshClicks();
    } finally {
      setRefreshing(false);
    }
  };

  const activeHovered = dailySeries.find((d) => d.key === hoveredDay) || null;

  return (
    <div className="space-y-6">
      {/* Toolbar filter */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="analytics-link-filter" className="text-xs font-medium text-slate-500">
            Filter Tautan
          </label>
          <select
            id="analytics-link-filter"
            value={selectedLinkId}
            onChange={(e) => onSelectLinkId(e.target.value)}
            className="px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 max-w-xs"
          >
            <option value="all">Semua Tautan ({links.length})</option>
            {links.map((link) => (
              <option key={link.id} value={link.id}>
                {formatShortPath(link.prefix, link.slug)} · {link.title}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {([7, 14, 30] as DayWindow[]).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setDayWindow(w)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  dayWindow === w
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {w} Hari
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Sinkronkan Log</span>
          </button>
          {links.length > 0 && (
            <button
              type="button"
              onClick={handleSimulateClick}
              disabled={testingClick}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <MousePointerClick className="w-3.5 h-3.5" />
              <span>{testingClick ? 'Mencatat...' : 'Catat Klik Uji Coba'}</span>
            </button>
          )}
        </div>
      </div>

      {/* 4-column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Total Klik Keseluruhan</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-1.5">
            {totalClicksAllTime.toLocaleString('id-ID')}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {selectedLink ? formatShortPath(selectedLink.prefix, selectedLink.slug) : 'Seluruh tautan'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Klik ({dayWindow} Hari Terakhir)</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-1.5">
            {filteredEvents.length.toLocaleString('id-ID')}
          </p>
          <p className="text-xs text-slate-500 mt-1">Event telemetri tercatat</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Klik Hari Ini</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-blue-700 mt-1.5">
            {clicksToday.toLocaleString('id-ID')}
          </p>
          <p className="text-xs text-slate-500 mt-1">Terhitung sejak 00:00</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Pindaian QR Code</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-1.5">
            {qrCount.toLocaleString('id-ID')}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {filteredEvents.length > 0
              ? `${Math.round((qrCount / filteredEvents.length) * 100)}% dari periode ini`
              : 'Belum ada pindaian'}
          </p>
        </div>
      </div>

      {/* Daily Clicks Bar Chart */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Tren Klik Harian
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Distribusi klik dalam {dayWindow} hari terakhir
            </p>
          </div>
          <div className="text-right font-mono tabular-nums text-xs text-slate-600 h-5">
            {activeHovered ? (
              <span>
                {activeHovered.key}: <strong className="text-slate-900">{activeHovered.count} klik</strong>
              </span>
            ) : (
              <span>Arahkan kursor ke batang grafik</span>
            )}
          </div>
        </div>

        <div className="w-full overflow-x-auto">
          <div className="min-w-[540px] h-52 flex items-end gap-1.5 pt-4 pb-2 border-b border-slate-200">
            {dailySeries.map((day) => {
              const heightPct = day.count === 0 ? 4 : Math.max(8, Math.round((day.count / maxDailyCount) * 100));
              const isHovered = hoveredDay === day.key;
              return (
                <div
                  key={day.key}
                  onMouseEnter={() => setHoveredDay(day.key)}
                  onMouseLeave={() => setHoveredDay(null)}
                  className="flex-1 h-full flex flex-col items-center justify-end group cursor-pointer"
                >
                  <span className="font-mono tabular-nums text-[10px] text-slate-500 mb-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    {day.count}
                  </span>
                  <div
                    className={`w-full max-w-[28px] rounded-t transition-colors ${
                      day.count === 0
                        ? 'bg-slate-100'
                        : isHovered
                        ? 'bg-blue-800'
                        : 'bg-blue-600'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                </div>
              );
            })}
          </div>
          <div className="min-w-[540px] flex items-center gap-1.5 pt-2">
            {dailySeries.map((day, idx) => {
              const showLabel =
                dayWindow === 7 || idx === 0 || idx === dailySeries.length - 1 || idx % 3 === 0;
              return (
                <div key={day.key} className="flex-1 text-center">
                  <span className="font-mono tabular-nums text-[10px] text-slate-400">
                    {showLabel ? day.label : ''}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Breakdown Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Referrers */}
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="font-display text-sm font-semibold text-slate-900 mb-4">
            Sumber Referrer
          </h3>
          {referrerBreakdown.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              Belum ada data referrer untuk periode ini.
            </p>
          ) : (
            <div className="space-y-3.5">
              {referrerBreakdown.map((item) => {
                const pct = Math.round((item.count / filteredEvents.length) * 100);
                return (
                  <div key={item.name}>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-medium text-slate-800 truncate">{item.name}</span>
                      <span className="font-mono tabular-nums text-slate-600 shrink-0 ml-2">
                        {item.count} ({pct}%)
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-blue-600 rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Devices & Browsers */}
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="font-display text-sm font-semibold text-slate-900 mb-4">
            Perangkat &amp; Browser
          </h3>
          {deviceBreakdown.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              Belum ada data perangkat untuk periode ini.
            </p>
          ) : (
            <div className="space-y-5">
              <div className="space-y-3">
                {deviceBreakdown.map((item) => {
                  const pct = Math.round((item.count / filteredEvents.length) * 100);
                  return (
                    <div key={item.name}>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-medium text-slate-800">{item.name}</span>
                        <span className="font-mono tabular-nums text-slate-600">
                          {item.count} ({pct}%)
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-slate-800 rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="pt-4 border-t border-slate-100">
                <p className="text-xs font-medium text-slate-500 mb-2.5">Browser Populer</p>
                <div className="space-y-2">
                  {browserBreakdown.map((b) => (
                    <div key={b.name} className="flex items-center justify-between text-xs">
                      <span className="text-slate-700">{b.name}</span>
                      <span className="font-mono tabular-nums text-slate-600">{b.count}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Top Performing Links */}
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="font-display text-sm font-semibold text-slate-900 mb-4">
            Performa Tautan Teratas
          </h3>
          {topLinks.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              Belum ada tautan yang dibuat.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {topLinks.map((link) => (
                <div key={link.id} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 truncate">{link.title}</p>
                    <p className="font-mono text-[11px] text-blue-700 truncate">
                      {formatShortPath(link.prefix, link.slug)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono tabular-nums text-sm font-bold text-slate-900">
                      {link.clickCount.toLocaleString('id-ID')}
                    </p>
                    <p className="text-[11px] text-slate-400">klik</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Click Events Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Log Klik Terbaru
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Menampilkan maksimal 30 peristiwa klik terakhir
            </p>
          </div>
          <span className="font-mono tabular-nums text-xs text-slate-500">
            {filteredEvents.length} total
          </span>
        </div>

        {filteredEvents.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-800 mb-1">
              Belum ada rekaman klik pada periode ini
            </p>
            <p className="text-xs text-slate-500 mb-4 max-w-md mx-auto">
              Uji redirect melalui tautan uji di daftar short link atau klik tombol di bawah untuk mencatat klik simulasi ke database.
            </p>
            {links.length > 0 && (
              <button
                type="button"
                onClick={handleSimulateClick}
                disabled={testingClick}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer"
              >
                Catat Klik Uji Coba Pertama
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Waktu</th>
                  <th className="py-3 px-4">Slug</th>
                  <th className="py-3 px-4">Referrer</th>
                  <th className="py-3 px-4">Perangkat · Browser</th>
                  <th className="py-3 px-4">Sumber</th>
                  <th className="py-3 px-4 text-right">Wilayah</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredEvents.slice(0, 30).map((ev) => {
                  const dt = new Date(ev.occurredAtIso);
                  const timeLabel = Number.isNaN(dt.getTime())
                    ? ev.occurredAtIso
                    : dt.toLocaleString('id-ID', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      });
                  return (
                    <tr key={ev.id} className="hover:bg-slate-50 transition-colors h-10">
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {timeLabel}
                      </td>
                      <td className="py-2.5 px-4 font-mono font-medium text-blue-700 whitespace-nowrap">
                        /{ev.slug}
                      </td>
                      <td className="py-2.5 px-4 text-slate-800 whitespace-nowrap">
                        {ev.referrer}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                        {ev.device} · {ev.browser} ({ev.os})
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap capitalize">
                        {ev.sourceType}
                      </td>
                      <td className="py-2.5 px-4 text-right text-slate-600 whitespace-nowrap">
                        {ev.country}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

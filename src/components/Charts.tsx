import React, { useMemo, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import type { Booking } from '../types';

export interface ActivityDayPoint {
  date: string;
  label: string;
  approved: number;
  pending: number;
  conflicts: number;
  total: number;
}

export const BookingActivityChartCard: React.FC<{
  bookings: Booking[];
  title?: string;
}> = ({ bookings, title = 'Booking Activity Overview' }) => {
  const [range, setRange] = useState<'7d' | '14d'>('7d');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const points = useMemo<ActivityDayPoint[]>(() => {
    const byDate = new Map<string, ActivityDayPoint>();
    for (const b of bookings) {
      const existing = byDate.get(b.booking_date) ?? {
        date: b.booking_date,
        label: b.booking_date.slice(5),
        approved: 0,
        pending: 0,
        conflicts: 0,
        total: 0,
      };
      if (b.status === 'CONFIRMED') existing.approved += 1;
      else if (b.status === 'PENDING') existing.pending += 1;
      else if (b.status === 'CONFLICT_HOLD') existing.conflicts += 1;
      if (b.status !== 'CANCELLED' && b.status !== 'REJECTED') {
        existing.total += 1;
      }
      byDate.set(b.booking_date, existing);
    }

    const sorted = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
    const limit = range === '7d' ? 7 : 14;
    if (sorted.length > limit) {
      return sorted.slice(sorted.length - limit);
    }
    if (sorted.length === 0) {
      const today = new Date().toISOString().slice(0, 10);
      return [
        { date: today, label: today.slice(5), approved: 0, pending: 0, conflicts: 0, total: 0 },
      ];
    }
    return sorted;
  }, [bookings, range]);

  const maxVal = Math.max(4, ...points.map((p) => p.total));

  return (
    <div className="campusora-card rounded-xl p-5 flex flex-col justify-between h-full">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-[#172554]" />
          <div>
            <h3 className="font-display font-bold text-sm text-[#1E293B]">{title}</h3>
            <p className="text-xs text-[#64748B]">Daily reservation volume by status</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="hidden sm:flex items-center gap-3 text-[11px] font-medium text-[#475569]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#2563EB]" />
              Approved
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#F59E0B]" />
              Pending
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#EA580C]" />
              Conflict
            </span>
          </div>

          <div className="inline-flex rounded-lg bg-[#F1F5F9] border border-slate-200 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setRange('7d')}
              className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer transition-colors ${
                range === '7d'
                  ? 'bg-[#FFFFFF] text-[#172554] shadow-xs'
                  : 'text-[#64748B] hover:text-[#1E293B]'
              }`}
            >
              7 Days
            </button>
            <button
              type="button"
              onClick={() => setRange('14d')}
              className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer transition-colors ${
                range === '14d'
                  ? 'bg-[#FFFFFF] text-[#172554] shadow-xs'
                  : 'text-[#64748B] hover:text-[#1E293B]'
              }`}
            >
              14 Days
            </button>
          </div>
        </div>
      </div>

      {/* Crisp Bar Chart */}
      <div className="pt-2">
        <div className="h-48 flex items-end gap-2 sm:gap-3 border-b border-slate-200 pb-2 px-1">
          {points.map((pt, idx) => {
            const approvedPct = Math.round((pt.approved / maxVal) * 100);
            const pendingPct = Math.round((pt.pending / maxVal) * 100);
            const conflictPct = Math.round((pt.conflicts / maxVal) * 100);
            const active = hoverIdx === idx;
            return (
              <div
                key={pt.date}
                onMouseEnter={() => setHoverIdx(idx)}
                onMouseLeave={() => setHoverIdx(null)}
                className="flex-1 h-full flex flex-col justify-end items-center gap-1 group cursor-default"
              >
                <div className="text-[11px] font-mono font-semibold text-[#334155] tabular-nums">
                  {pt.total}
                </div>
                <div
                  className={`w-full max-w-[40px] flex flex-col justify-end rounded-t-md overflow-hidden transition-opacity ${
                    active ? 'opacity-100 ring-2 ring-[#2563EB]/25' : 'opacity-90'
                  }`}
                  style={{ height: '132px' }}
                >
                  {pt.conflicts > 0 && (
                    <div
                      className="w-full bg-[#EA580C]"
                      style={{ height: `${Math.max(8, conflictPct)}%` }}
                    />
                  )}
                  {pt.pending > 0 && (
                    <div
                      className="w-full bg-[#F59E0B]"
                      style={{ height: `${Math.max(8, pendingPct)}%` }}
                    />
                  )}
                  {pt.approved > 0 && (
                    <div
                      className="w-full bg-[#2563EB]"
                      style={{ height: `${Math.max(8, approvedPct)}%` }}
                    />
                  )}
                  {pt.total === 0 && <div className="w-full h-1 bg-slate-200" />}
                </div>
              </div>
            );
          })}
        </div>
        <div className="flex items-center gap-2 sm:gap-3 pt-2 px-1">
          {points.map((pt) => (
            <div
              key={pt.date}
              className="flex-1 text-center text-[11px] font-mono text-[#64748B] truncate tabular-nums"
            >
              {pt.label}
            </div>
          ))}
        </div>
      </div>

      {hoverIdx !== null && points[hoverIdx] && (
        <div className="mt-3 px-3 py-2 rounded-lg bg-[#F8FAFC] border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-[#334155] tabular-nums">
          <span className="font-semibold text-[#172554]">{points[hoverIdx].date}</span>
          <span>Approved: {points[hoverIdx].approved}</span>
          <span>Pending: {points[hoverIdx].pending}</span>
          <span>Conflict: {points[hoverIdx].conflicts}</span>
        </div>
      )}
    </div>
  );
};

export interface BarDatum {
  label: string;
  value: number;
  sublabel?: string;
}

export const BarChartCard: React.FC<{
  title: string;
  subtitle?: string;
  data: BarDatum[];
}> = ({ title, subtitle, data }) => {
  const maxVal = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="campusora-card rounded-xl p-5 space-y-4">
      <div>
        <h3 className="font-display font-bold text-sm text-[#1E293B]">{title}</h3>
        {subtitle && <p className="text-xs text-[#64748B] mt-0.5">{subtitle}</p>}
      </div>
      <div className="space-y-3">
        {data.length === 0 ? (
          <div className="text-xs text-[#64748B] py-6 text-center">No records available.</div>
        ) : (
          data.map((item) => {
            const pct = Math.round((item.value / maxVal) * 100);
            return (
              <div key={item.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="font-medium text-[#334155] truncate">{item.label}</span>
                  <span className="font-mono font-semibold text-[#172554] tabular-nums shrink-0">
                    {item.value}
                    {item.sublabel ? ` ${item.sublabel}` : ''}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#0F9D8A]"
                    style={{ width: `${Math.max(4, pct)}%` }}
                  />
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import {
  Bell,
  CalendarCheck,
  CalendarPlus,
  CheckCheck,
  CheckCircle2,
  Clock3,
  MapPin,
  Search,
} from 'lucide-react';
import { markAllNotificationsRead, markNotificationRead } from '../lib/api';
import type { Booking, UserAccount, WorkspaceData } from '../types';
import { BookingRequestForm, type BookingPrefill } from './BookingRequestForm';
import { StatusLabel } from './StatusLabel';

export type DepartmentSection =
  | 'overview'
  | 'book'
  | 'availability'
  | 'bookings'
  | 'history'
  | 'notifications';

interface DepartmentDashboardProps {
  section: DepartmentSection;
  user: UserAccount;
  workspace: WorkspaceData;
  onRefresh: () => Promise<void>;
  onNavigate: (section: DepartmentSection) => void;
  onSelectBooking: (booking: Booking) => void;
  onOpenCancel: (booking: Booking) => void;
  onOpenReschedule: (booking: Booking) => void;
}

const HOURS = ['08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00'];

function toMin(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

export const DepartmentDashboard: React.FC<DepartmentDashboardProps> = ({
  section,
  user,
  workspace,
  onRefresh,
  onNavigate,
  onSelectBooking,
  onOpenCancel,
  onOpenReschedule,
}) => {
  const [prefill, setPrefill] = useState<BookingPrefill | null>(null);
  const [checkDate, setCheckDate] = useState(new Date().toISOString().slice(0, 10));
  const [checkCategory, setCheckCategory] = useState<string>('ALL');
  const [checkSearch, setCheckSearch] = useState('');

  const [listSearch, setListSearch] = useState('');
  const [listStatus, setListStatus] = useState('ALL');

  const deptBookings = useMemo(
    () =>
      workspace.bookings.filter((b) =>
        user.department_id ? b.department_id === user.department_id : true
      ),
    [workspace.bookings, user.department_id]
  );

  const stats = useMemo(() => {
    const approved = deptBookings.filter((b) => b.status === 'CONFIRMED').length;
    const pending = deptBookings.filter(
      (b) => b.status === 'PENDING' || b.status === 'CONFLICT_HOLD'
    ).length;
    const availableResources = workspace.resources.filter((r) => r.status === 'AVAILABLE').length;
    const unreadNotifs = workspace.notifications.filter((n) => n.is_read === 0).length;
    return {
      myBookings: deptBookings.length,
      approved,
      pending,
      availableResources,
      unreadNotifs,
    };
  }, [deptBookings, workspace.resources, workspace.notifications]);

  // 2. BOOK A RESOURCE
  if (section === 'book') {
    return (
      <BookingRequestForm
        workspace={workspace}
        user={user}
        prefill={prefill}
        onBack={() => onNavigate('overview')}
        onCreated={onRefresh}
      />
    );
  }

  // 3. CHECK AVAILABILITY
  if (section === 'availability') {
    const resources = workspace.resources.filter((r) => {
      const q = checkSearch.trim().toLowerCase();
      const matchSearch =
        !q ||
        r.name.toLowerCase().includes(q) ||
        r.location.toLowerCase().includes(q) ||
        r.category_name.toLowerCase().includes(q);
      const matchCat = checkCategory === 'ALL' || r.category_name === checkCategory;
      return matchSearch && matchCat;
    });

    return (
      <div className="space-y-5">
        <div className="campusora-card rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display font-bold text-base text-[#172554]">
                Check Resource Availability
              </h2>
              <p className="text-xs text-[#64748B]">
                Select a date and click any available hour block to prefill a booking request
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <input
                type="date"
                value={checkDate}
                onChange={(e) => setCheckDate(e.target.value)}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-[#1E293B] tabular-nums"
              />
              <select
                value={checkCategory}
                onChange={(e) => setCheckCategory(e.target.value)}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-[#1E293B]"
              >
                <option value="ALL">All Categories</option>
                {workspace.categories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={checkSearch}
                  onChange={(e) => setCheckSearch(e.target.value)}
                  placeholder="Filter resource..."
                  className="pl-8 pr-3 py-1.5 rounded-lg bg-white border border-slate-300 text-[#1E293B] w-44"
                />
              </div>
            </div>
          </div>

          <div className="divide-y divide-slate-200">
            {resources.map((r) => {
              const dayBookings = workspace.bookings.filter(
                (b) =>
                  b.resource_id === r.id &&
                  b.booking_date === checkDate &&
                  b.status !== 'CANCELLED' &&
                  b.status !== 'REJECTED'
              );
              return (
                <div key={r.id} className="py-4 first:pt-2 last:pb-2 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-[#1E293B]">{r.name}</div>
                      <div className="text-xs text-[#64748B] tabular-nums">
                        {r.category_name} · Capacity {r.capacity} · {r.location}
                      </div>
                    </div>
                    <StatusLabel status={r.status} compact />
                  </div>

                  <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5 text-center">
                    {HOURS.map((hr) => {
                      const sMin = toMin(hr);
                      const eMin = sMin + 60;
                      const match = dayBookings.find(
                        (b) => toMin(b.start_time) < eMin && toMin(b.end_time) > sMin
                      );
                      const maint = r.status === 'MAINTENANCE';
                      const nextHr = `${String(Number(hr.slice(0, 2)) + 1).padStart(2, '0')}:00`;

                      const cls = maint
                        ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                        : match?.status === 'CONFIRMED'
                          ? 'bg-rose-50 border-rose-200 text-rose-700 cursor-not-allowed'
                          : match
                            ? 'bg-amber-50 border-amber-200 text-amber-800 cursor-not-allowed'
                            : 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100 cursor-pointer';

                      return (
                        <button
                          key={hr}
                          type="button"
                          disabled={maint || Boolean(match)}
                          onClick={() => {
                            setPrefill({
                              resourceId: r.id,
                              bookingDate: checkDate,
                              startTime: hr,
                              endTime: nextHr,
                            });
                            onNavigate('book');
                          }}
                          className={`py-2 px-1 rounded-md border text-[11px] font-mono font-medium tabular-nums ${cls}`}
                        >
                          <div>{hr}</div>
                          <div className="text-[10px]">
                            {maint
                              ? 'Maint.'
                              : match?.status === 'CONFIRMED'
                                ? 'Booked'
                                : match
                                  ? 'Pending'
                                  : 'Open'}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // 4 & 5. MY BOOKINGS & BOOKING HISTORY
  if (section === 'bookings' || section === 'history') {
    const baseList =
      section === 'history'
        ? deptBookings
        : deptBookings.filter(
            (b) => b.status === 'PENDING' || b.status === 'CONFIRMED' || b.status === 'CONFLICT_HOLD'
          );

    const filtered = baseList.filter((b) => {
      const q = listSearch.trim().toLowerCase();
      const matchQ =
        !q ||
        b.booking_code.toLowerCase().includes(q) ||
        b.purpose.toLowerCase().includes(q) ||
        b.resource_name.toLowerCase().includes(q);
      const matchS = listStatus === 'ALL' || b.status === listStatus;
      return matchQ && matchS;
    });

    return (
      <div className="campusora-card rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-base text-[#172554]">
              {section === 'history' ? 'Booking History' : 'My Active Bookings'} ({filtered.length})
            </h2>
            <p className="text-xs text-[#64748B]">
              {section === 'history'
                ? 'Complete log of past, cancelled, rejected, and approved reservations'
                : 'Track approval status, reschedule, or cancel upcoming bookings'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={listSearch}
                onChange={(e) => setListSearch(e.target.value)}
                placeholder="Search booking..."
                className="pl-8 pr-3 py-1.5 rounded-lg bg-white border border-slate-300 text-[#1E293B] w-48"
              />
            </div>
            {section === 'history' && (
              <select
                value={listStatus}
                onChange={(e) => setListStatus(e.target.value)}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-[#1E293B]"
              >
                <option value="ALL">All Statuses</option>
                <option value="CONFIRMED">Approved</option>
                <option value="PENDING">Pending</option>
                <option value="CONFLICT_HOLD">Conflict</option>
                <option value="REJECTED">Rejected</option>
                <option value="CANCELLED">Cancelled</option>
              </select>
            )}
            <button
              type="button"
              onClick={() => onNavigate('book')}
              className="px-3.5 py-1.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 font-semibold text-white cursor-pointer"
            >
              + Book a Resource
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[#64748B] uppercase text-[11px] tracking-wider">
                <th className="pb-2.5 pr-3">Code</th>
                <th className="pb-2.5 pr-3">Event Purpose</th>
                <th className="pb-2.5 pr-3">Resource</th>
                <th className="pb-2.5 pr-3">Date &amp; Time</th>
                <th className="pb-2.5 pr-3">Status</th>
                <th className="pb-2.5">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[#64748B]">
                    No reservations found.
                  </td>
                </tr>
              ) : (
                filtered.map((b) => (
                  <tr key={b.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-3 pr-3 font-mono font-semibold text-[#2563EB] whitespace-nowrap">
                      {b.booking_code}
                    </td>
                    <td className="py-3 pr-3 font-medium text-[#1E293B]">{b.purpose}</td>
                    <td className="py-3 pr-3 text-[#334155]">{b.resource_name}</td>
                    <td className="py-3 pr-3 font-mono text-[#475569] whitespace-nowrap tabular-nums">
                      {b.booking_date} · {b.start_time}–{b.end_time}
                    </td>
                    <td className="py-3 pr-3">
                      <StatusLabel status={b.status} compact />
                    </td>
                    <td className="py-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        {(b.status === 'CONFIRMED' || b.status === 'PENDING') && (
                          <>
                            <button
                              type="button"
                              onClick={() => onOpenReschedule(b)}
                              className="px-2.5 py-1 rounded-md bg-blue-50 border border-blue-200 text-[#2563EB] font-semibold cursor-pointer"
                            >
                              Reschedule
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenCancel(b)}
                              className="px-2.5 py-1 rounded-md bg-rose-50 border border-rose-200 text-rose-700 font-semibold cursor-pointer"
                            >
                              Cancel
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => onSelectBooking(b)}
                          className="px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-[#334155] font-medium cursor-pointer"
                        >
                          Details
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // 6. NOTIFICATIONS
  if (section === 'notifications') {
    return (
      <div className="campusora-card rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#172554]" />
            <h2 className="font-display font-bold text-base text-[#172554]">
              Department Notifications ({stats.unreadNotifs} Unread)
            </h2>
          </div>
          <button
            type="button"
            onClick={async () => {
              await markAllNotificationsRead();
              await onRefresh();
            }}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#172554] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            Mark All Read
          </button>
        </div>

        <div className="divide-y divide-slate-200">
          {workspace.notifications.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#64748B]">No notifications yet.</div>
          ) : (
            workspace.notifications.map((n) => (
              <div
                key={n.id}
                onClick={async () => {
                  if (n.is_read === 0) {
                    await markNotificationRead(n.id);
                    await onRefresh();
                  }
                }}
                className={`py-3.5 px-2 rounded-lg transition-colors cursor-pointer ${
                  n.is_read === 0 ? 'bg-blue-50/50 hover:bg-blue-50' : 'hover:bg-[#F8FAFC]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#1E293B]">{n.title}</span>
                  <span className="text-[11px] text-[#64748B] tabular-nums">
                    {new Date(n.created_at).toLocaleString()}
                  </span>
                </div>
                <p className="text-xs text-[#475569] mt-1">{n.message}</p>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  // 1. DEPARTMENT OVERVIEW DASHBOARD
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('bookings')}
          className="campusora-card rounded-xl p-5 text-left hover:border-slate-300 transition-colors cursor-pointer flex items-start justify-between"
        >
          <div>
            <div className="text-xs font-medium text-[#64748B]">My Bookings</div>
            <div className="font-display font-bold text-2xl text-[#172554] mt-1 tabular-nums">
              {stats.myBookings}
            </div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-blue-50 text-[#2563EB] flex items-center justify-center">
            <CalendarCheck className="w-5 h-5" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('bookings')}
          className="campusora-card rounded-xl p-5 text-left hover:border-slate-300 transition-colors cursor-pointer flex items-start justify-between"
        >
          <div>
            <div className="text-xs font-medium text-[#64748B]">Approved</div>
            <div className="font-display font-bold text-2xl text-[#172554] mt-1 tabular-nums">
              {stats.approved}
            </div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('bookings')}
          className="campusora-card rounded-xl p-5 text-left hover:border-slate-300 transition-colors cursor-pointer flex items-start justify-between"
        >
          <div>
            <div className="text-xs font-medium text-[#64748B]">Pending</div>
            <div className="font-display font-bold text-2xl text-[#172554] mt-1 tabular-nums">
              {stats.pending}
            </div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center">
            <Clock3 className="w-5 h-5" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('availability')}
          className="campusora-card rounded-xl p-5 text-left hover:border-slate-300 transition-colors cursor-pointer flex items-start justify-between"
        >
          <div>
            <div className="text-xs font-medium text-[#64748B]">Available Resources</div>
            <div className="font-display font-bold text-2xl text-[#172554] mt-1 tabular-nums">
              {stats.availableResources}
            </div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-teal-50 text-[#0F9D8A] flex items-center justify-center">
            <MapPin className="w-5 h-5" />
          </div>
        </button>
      </div>

      {/* Quick Department Actions */}
      <div className="campusora-card rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-base text-[#172554]">
            {user.department_name || 'Department'} Scheduling Desk
          </h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Reserve seminar halls, computer labs, conference rooms, and equipment without overlaps.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate('availability')}
            className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#172554] cursor-pointer"
          >
            Check Availability
          </button>
          <button
            type="button"
            onClick={() => onNavigate('book')}
            className="px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            <CalendarPlus className="w-4 h-4" />
            Book a Resource
          </button>
        </div>
      </div>

      {/* Recent Department Bookings */}
      <div className="campusora-card rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-display font-bold text-sm text-[#1E293B]">Recent Reservations</h3>
          <button
            type="button"
            onClick={() => onNavigate('bookings')}
            className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
          >
            View All →
          </button>
        </div>

        <div className="divide-y divide-slate-200">
          {deptBookings.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#64748B]">
              No bookings submitted yet for your department.
            </div>
          ) : (
            deptBookings.slice(0, 5).map((b) => (
              <div
                key={b.id}
                onClick={() => onSelectBooking(b)}
                className="py-3 first:pt-1 last:pb-1 flex flex-wrap items-center justify-between gap-2 text-xs hover:bg-[#F8FAFC] px-2 rounded-md cursor-pointer"
              >
                <div>
                  <div className="font-semibold text-[#1E293B]">{b.purpose}</div>
                  <div className="text-[#64748B] tabular-nums">
                    {b.resource_name} · {b.booking_date} ({b.start_time}–{b.end_time})
                  </div>
                </div>
                <StatusLabel status={b.status} compact />
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

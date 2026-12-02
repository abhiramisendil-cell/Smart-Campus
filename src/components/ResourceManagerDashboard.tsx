import React, { useMemo, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Package,
  Plus,
  Search,
  Server,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import {
  addEquipment,
  addMaintenance,
  approveBooking,
  rejectBooking,
  updateEquipment,
  updateMaintenance,
  updateResource,
  verifyQrPass,
} from '../lib/api';
import type { Booking, UserAccount, WorkspaceData } from '../types';
import { StatusLabel } from './StatusLabel';

export type ManagerSection =
  | 'overview'
  | 'resources'
  | 'schedule'
  | 'verification'
  | 'maintenance';

interface ResourceManagerDashboardProps {
  section: ManagerSection;
  user: UserAccount;
  workspace: WorkspaceData;
  onRefresh: () => Promise<void>;
  onNavigate: (section: ManagerSection) => void;
  onSelectBooking: (booking: Booking) => void;
}

export const ResourceManagerDashboard: React.FC<ResourceManagerDashboardProps> = ({
  section,
  workspace,
  onRefresh,
  onNavigate,
  onSelectBooking,
}) => {
  const [busyId, setBusyId] = useState<number | null>(null);
  const [resSearch, setResSearch] = useState('');
  const [resCategory, setResCategory] = useState('ALL');

  const [scheduleDate, setScheduleDate] = useState(
    workspace.bookings[0]?.booking_date || new Date().toISOString().slice(0, 10)
  );
  const [scheduleResourceId, setScheduleResourceId] = useState<number>(0);

  // Verification / Check-in state
  const [verifyCode, setVerifyCode] = useState('');
  const [verifyNotes, setVerifyNotes] = useState('Verified at facility reception desk');
  const [verifyFeedback, setVerifyFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [verifyLoading, setVerifyLoading] = useState(false);

  // Maintenance & Equipment form state
  const [mResourceId, setMResourceId] = useState<number>(workspace.resources[0]?.id ?? 1);
  const [mTitle, setMTitle] = useState('');
  const [mDesc, setMDesc] = useState('');
  const [mStart, setMStart] = useState(new Date().toISOString().slice(0, 10));
  const [mEnd, setMEnd] = useState(new Date().toISOString().slice(0, 10));
  const [mTech, setMTech] = useState('');

  const [eqName, setEqName] = useState('');
  const [eqTag, setEqTag] = useState('');
  const [eqCat, setEqCat] = useState('Audio-Visual');
  const [eqResourceId, setEqResourceId] = useState<number>(workspace.resources[0]?.id ?? 1);

  const stats = useMemo(() => {
    const assignedCount = workspace.resources.length;
    const availableCount = workspace.resources.filter((r) => r.status === 'AVAILABLE').length;
    const pendingVerification = workspace.bookings.filter((b) => b.status === 'PENDING').length;
    const activeMaintenance = workspace.maintenance.filter((m) => m.status !== 'COMPLETED').length;
    return { assignedCount, availableCount, pendingVerification, activeMaintenance };
  }, [workspace]);

  const handleVerifyToken = async (tokenOverride?: string) => {
    const token = (tokenOverride ?? verifyCode).trim();
    if (!token) return;
    setVerifyLoading(true);
    setVerifyFeedback(null);
    try {
      const res = await verifyQrPass(token, verifyNotes);
      setVerifyFeedback({
        type: 'ok',
        text: `Check-in verified for reservation ${res.bookingCode}.`,
      });
      setVerifyCode('');
      await onRefresh();
    } catch (err: unknown) {
      setVerifyFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Verification failed.',
      });
    } finally {
      setVerifyLoading(false);
    }
  };

  // ============================================================================
  // 2. ASSIGNED RESOURCES
  // ============================================================================
  if (section === 'resources') {
    const filtered = workspace.resources.filter((r) => {
      const q = resSearch.trim().toLowerCase();
      const matchQ =
        !q ||
        r.name.toLowerCase().includes(q) ||
        r.location.toLowerCase().includes(q) ||
        r.category_name.toLowerCase().includes(q);
      const matchC = resCategory === 'ALL' || r.category_name === resCategory;
      return matchQ && matchC;
    });

    return (
      <div className="campusora-card rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-base text-[#172554]">
              Assigned Resources ({filtered.length})
            </h2>
            <p className="text-xs text-[#64748B]">
              Monitor facility availability and mark rooms under maintenance when servicing is needed
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={resSearch}
                onChange={(e) => setResSearch(e.target.value)}
                placeholder="Search resources..."
                className="pl-8 pr-3 py-1.5 rounded-lg bg-white border border-slate-300 text-[#1E293B] w-48"
              />
            </div>
            <select
              value={resCategory}
              onChange={(e) => setResCategory(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-[#1E293B]"
            >
              <option value="ALL">All Categories</option>
              {workspace.categories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[#64748B] uppercase text-[11px] tracking-wider">
                <th className="pb-2.5 pr-3">Resource</th>
                <th className="pb-2.5 pr-3">Category</th>
                <th className="pb-2.5 pr-3">Location</th>
                <th className="pb-2.5 pr-3">Capacity</th>
                <th className="pb-2.5 pr-3">Status</th>
                <th className="pb-2.5">Update Availability</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filtered.map((r) => (
                <tr key={r.id} className="hover:bg-[#F8FAFC]">
                  <td className="py-3 pr-3 font-semibold text-[#1E293B]">{r.name}</td>
                  <td className="py-3 pr-3 text-[#334155]">{r.category_name}</td>
                  <td className="py-3 pr-3 text-[#475569]">{r.location}</td>
                  <td className="py-3 pr-3 font-mono tabular-nums text-[#334155]">{r.capacity}</td>
                  <td className="py-3 pr-3">
                    <StatusLabel status={r.status} compact />
                  </td>
                  <td className="py-3">
                    <button
                      type="button"
                      onClick={async () => {
                        await updateResource(r.id, {
                          status: r.status === 'AVAILABLE' ? 'MAINTENANCE' : 'AVAILABLE',
                        });
                        await onRefresh();
                      }}
                      className="px-3 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-[#172554] font-semibold cursor-pointer"
                    >
                      {r.status === 'AVAILABLE' ? 'Mark Maintenance' : 'Set Available'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // ============================================================================
  // 3. DAILY BOOKING SCHEDULE
  // ============================================================================
  if (section === 'schedule') {
    const dayBookings = workspace.bookings
      .filter((b) => {
        const matchDate = !scheduleDate || b.booking_date === scheduleDate;
        const matchRes = scheduleResourceId === 0 || b.resource_id === scheduleResourceId;
        return matchDate && matchRes && b.status !== 'CANCELLED';
      })
      .sort((a, b) => a.start_time.localeCompare(b.start_time));

    return (
      <div className="campusora-card rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-[#172554]" />
            <div>
              <h2 className="font-display font-bold text-base text-[#172554]">
                Daily Booking Schedule ({dayBookings.length})
              </h2>
              <p className="text-xs text-[#64748B]">
                Prepare rooms, projectors, and audio setups ahead of scheduled sessions
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="date"
              value={scheduleDate}
              onChange={(e) => setScheduleDate(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-[#1E293B] tabular-nums"
            />
            <select
              value={scheduleResourceId}
              onChange={(e) => setScheduleResourceId(Number(e.target.value))}
              className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-[#1E293B]"
            >
              <option value={0}>All Resources</option>
              {workspace.resources.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[#64748B] uppercase text-[11px] tracking-wider">
                <th className="pb-2.5 pr-3">Time Window</th>
                <th className="pb-2.5 pr-3">Resource</th>
                <th className="pb-2.5 pr-3">Department</th>
                <th className="pb-2.5 pr-3">Event &amp; Requirements</th>
                <th className="pb-2.5 pr-3">Status</th>
                <th className="pb-2.5">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {dayBookings.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[#64748B]">
                    No bookings scheduled for {scheduleDate}.
                  </td>
                </tr>
              ) : (
                dayBookings.map((b) => (
                  <tr key={b.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-3 pr-3 font-mono font-semibold text-[#172554] whitespace-nowrap tabular-nums">
                      {b.start_time} – {b.end_time}
                    </td>
                    <td className="py-3 pr-3 font-medium text-[#1E293B]">{b.resource_name}</td>
                    <td className="py-3 pr-3 text-[#475569]">{b.department_name}</td>
                    <td className="py-3 pr-3 text-[#334155]">
                      <div className="font-medium">{b.purpose}</div>
                      {b.additional_requirements && (
                        <div className="text-[11px] text-[#64748B]">
                          Setup: {b.additional_requirements}
                        </div>
                      )}
                    </td>
                    <td className="py-3 pr-3">
                      <StatusLabel status={b.status} compact />
                    </td>
                    <td className="py-3">
                      <button
                        type="button"
                        onClick={() => onSelectBooking(b)}
                        className="px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-[#334155] font-medium cursor-pointer"
                      >
                        Details
                      </button>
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

  // ============================================================================
  // 4. BOOKING VERIFICATION
  // ============================================================================
  if (section === 'verification') {
    const pendingList = workspace.bookings.filter((b) => b.status === 'PENDING');
    const confirmedList = workspace.bookings.filter((b) => b.status === 'CONFIRMED');

    return (
      <div className="space-y-6">
        {/* Pending Manager Verification */}
        <div className="campusora-card rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="w-4 h-4 text-[#172554]" />
            <div>
              <h2 className="font-display font-bold text-base text-[#172554]">
                Pending Booking Verification ({pendingList.length})
              </h2>
              <p className="text-xs text-[#64748B]">
                Verify facility readiness and approve or reject incoming department bookings
              </p>
            </div>
          </div>

          {pendingList.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#64748B]">
              No pending bookings awaiting verification.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {pendingList.map((b) => (
                <div
                  key={b.id}
                  className="py-3.5 first:pt-1 last:pb-1 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="font-mono font-semibold text-[#2563EB]">
                      {b.booking_code} · Priority P{b.priority_level}
                    </div>
                    <div className="font-semibold text-sm text-[#1E293B]">{b.purpose}</div>
                    <div className="text-[#475569] tabular-nums">
                      {b.resource_name} · {b.department_name} · {b.booking_date} ({b.start_time}–
                      {b.end_time})
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyId === b.id}
                      onClick={async () => {
                        setBusyId(b.id);
                        await approveBooking(b.id);
                        await onRefresh();
                        setBusyId(null);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#0F9D8A] hover:bg-[#0d8b7a] text-white font-semibold cursor-pointer"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={busyId === b.id}
                      onClick={async () => {
                        setBusyId(b.id);
                        await rejectBooking(b.id, 'Declined by Resource Manager.');
                        await onRefresh();
                        setBusyId(null);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 font-semibold cursor-pointer"
                    >
                      Reject
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectBooking(b)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-[#334155] font-medium cursor-pointer"
                    >
                      Details
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Check-In Pass Verification */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 campusora-card rounded-xl p-5 space-y-4 text-xs">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#0F9D8A]" />
              <h3 className="font-display font-bold text-sm text-[#172554]">
                Verify Facility Check-In
              </h3>
            </div>

            {verifyFeedback && (
              <div
                className={`rounded-lg px-3 py-2.5 border font-medium ${
                  verifyFeedback.type === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
                }`}
              >
                {verifyFeedback.text}
              </div>
            )}

            <div>
              <label className="block font-semibold text-[#334155] mb-1">
                Verification Token
              </label>
              <input
                type="text"
                value={verifyCode}
                onChange={(e) => setVerifyCode(e.target.value)}
                placeholder="QR-CMP-2026-101-A1B2"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B] font-mono"
              />
            </div>

            <div>
              <label className="block font-semibold text-[#334155] mb-1">Handover Note</label>
              <input
                type="text"
                value={verifyNotes}
                onChange={(e) => setVerifyNotes(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B]"
              />
            </div>

            <button
              type="button"
              disabled={verifyLoading || !verifyCode.trim()}
              onClick={() => void handleVerifyToken()}
              className="w-full py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white font-semibold cursor-pointer disabled:opacity-50"
            >
              {verifyLoading ? 'Verifying...' : 'Verify Arrival & Log Check-In'}
            </button>

            <div className="pt-2 border-t border-slate-200 space-y-2">
              <div className="text-[11px] font-semibold uppercase text-[#64748B]">
                Quick Verify Approved Bookings
              </div>
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden max-h-48 overflow-y-auto">
                {confirmedList.slice(0, 6).map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => void handleVerifyToken(b.qr_token)}
                    className="w-full text-left px-3 py-2 bg-white hover:bg-[#F8FAFC] flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#1E293B] truncate">
                        {b.resource_name} · {b.department_name}
                      </div>
                      <div className="font-mono text-[11px] text-[#2563EB] truncate">
                        {b.qr_token}
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold text-[#0F9D8A] shrink-0">
                      Verify
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 campusora-card rounded-xl p-5 space-y-3 text-xs">
            <h3 className="font-display font-bold text-sm text-[#172554]">
              Verified Check-In Log ({workspace.qrCheckins.length})
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-[#64748B] uppercase text-[11px] tracking-wider">
                    <th className="pb-2 pr-3">Booking</th>
                    <th className="pb-2 pr-3">Resource</th>
                    <th className="pb-2 pr-3">Department</th>
                    <th className="pb-2">Checked In</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {workspace.qrCheckins.map((q) => (
                    <tr key={q.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-2.5 pr-3 font-mono font-semibold text-[#2563EB]">
                        {q.booking_code}
                      </td>
                      <td className="py-2.5 pr-3 font-medium text-[#1E293B]">{q.resource_name}</td>
                      <td className="py-2.5 pr-3 text-[#475569]">{q.department_name}</td>
                      <td className="py-2.5 text-emerald-700 font-medium tabular-nums">
                        {new Date(q.checked_in_at).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // 5. MAINTENANCE RECORDS
  // ============================================================================
  if (section === 'maintenance') {
    return (
      <div className="space-y-6">
        {/* Maintenance Log & Work Orders */}
        <div className="campusora-card rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Wrench className="w-4 h-4 text-[#172554]" />
            <div>
              <h2 className="font-display font-bold text-base text-[#172554]">
                Facility Maintenance Records ({workspace.maintenance.length})
              </h2>
              <p className="text-xs text-[#64748B]">
                Record equipment or facility servicing and track completion status
              </p>
            </div>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!mTitle.trim()) return;
              await addMaintenance({
                resourceId: mResourceId,
                title: mTitle.trim(),
                description: mDesc.trim(),
                startDate: mStart,
                endDate: mEnd,
                technician: mTech.trim() || 'Campus Engineering Team',
              });
              setMTitle('');
              setMDesc('');
              setMTech('');
              await onRefresh();
            }}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs pb-3 border-b border-slate-200"
          >
            <select
              value={mResourceId}
              onChange={(e) => setMResourceId(Number(e.target.value))}
              className="px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B]"
            >
              {workspace.resources.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              value={mTitle}
              onChange={(e) => setMTitle(e.target.value)}
              placeholder="Maintenance Issue / Title *"
              className="px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B] lg:col-span-2"
            />
            <input
              type="date"
              value={mStart}
              onChange={(e) => {
                setMStart(e.target.value);
                if (e.target.value > mEnd) setMEnd(e.target.value);
              }}
              className="px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B] tabular-nums"
            />
            <input
              type="text"
              value={mTech}
              onChange={(e) => setMTech(e.target.value)}
              placeholder="Assigned Technician"
              className="px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B]"
            />
            <button
              type="submit"
              className="px-3 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white font-semibold cursor-pointer"
            >
              Log Maintenance
            </button>
          </form>

          <div className="divide-y divide-slate-200 text-xs">
            {workspace.maintenance.map((m) => (
              <div
                key={m.id}
                className="py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <div className="font-semibold text-[#1E293B]">
                    {m.title} · <span className="text-[#2563EB]">{m.resource_name}</span>
                  </div>
                  <div className="text-[#64748B] tabular-nums">
                    {m.start_date} to {m.end_date} · Technician: {m.technician}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusLabel status={m.status} compact />
                  {m.status === 'SCHEDULED' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await updateMaintenance(m.id, 'IN_PROGRESS');
                        await onRefresh();
                      }}
                      className="px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-[#334155] font-medium cursor-pointer"
                    >
                      Start Work
                    </button>
                  )}
                  {m.status !== 'COMPLETED' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await updateMaintenance(m.id, 'COMPLETED');
                        await onRefresh();
                      }}
                      className="px-2.5 py-1 rounded-md bg-[#0F9D8A] hover:bg-[#0d8b7a] text-white font-semibold cursor-pointer"
                    >
                      Mark Completed
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Equipment Condition & Handover Log */}
        <div className="campusora-card rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Package className="w-4 h-4 text-[#0F9D8A]" />
            <h3 className="font-display font-bold text-base text-[#172554]">
              Equipment Condition &amp; Handover ({workspace.equipment.length})
            </h3>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!eqName.trim() || !eqTag.trim()) return;
              await addEquipment({
                name: eqName.trim(),
                assetTag: eqTag.trim(),
                category: eqCat,
                resourceId: eqResourceId,
              });
              setEqName('');
              setEqTag('');
              await onRefresh();
            }}
            className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 text-xs pb-3 border-b border-slate-200"
          >
            <input
              type="text"
              required
              value={eqName}
              onChange={(e) => setEqName(e.target.value)}
              placeholder="Equipment Name *"
              className="px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B]"
            />
            <input
              type="text"
              required
              value={eqTag}
              onChange={(e) => setEqTag(e.target.value)}
              placeholder="Asset Tag (EQ-109) *"
              className="px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B] font-mono"
            />
            <input
              type="text"
              value={eqCat}
              onChange={(e) => setEqCat(e.target.value)}
              placeholder="Category"
              className="px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B]"
            />
            <select
              value={eqResourceId}
              onChange={(e) => setEqResourceId(Number(e.target.value))}
              className="px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B]"
            >
              {workspace.resources.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="px-3 py-2 rounded-lg bg-[#172554] hover:bg-slate-800 text-white font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Equipment
            </button>
          </form>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[#64748B] uppercase text-[11px] tracking-wider">
                  <th className="pb-2 pr-3">Tag</th>
                  <th className="pb-2 pr-3">Equipment</th>
                  <th className="pb-2 pr-3">Assigned Resource</th>
                  <th className="pb-2 pr-3">Condition</th>
                  <th className="pb-2">Handover Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {workspace.equipment.map((eq) => (
                  <tr key={eq.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-2.5 pr-3 font-mono font-semibold text-[#2563EB]">
                      {eq.asset_tag}
                    </td>
                    <td className="py-2.5 pr-3 font-medium text-[#1E293B]">
                      {eq.name} <span className="text-[#64748B]">({eq.category})</span>
                    </td>
                    <td className="py-2.5 pr-3 text-[#475569]">
                      {eq.resource_name || 'Central Storage'}
                    </td>
                    <td className="py-2.5 pr-3">
                      <select
                        value={eq.condition_status}
                        onChange={async (e) => {
                          await updateEquipment(eq.id, { conditionStatus: e.target.value });
                          await onRefresh();
                        }}
                        className="px-2 py-1 rounded-md border border-slate-300 bg-white text-[#1E293B] text-[11px]"
                      >
                        <option value="OPTIMAL">Optimal</option>
                        <option value="FAIR">Fair</option>
                        <option value="SERVICE_DUE">Service Due</option>
                      </select>
                    </td>
                    <td className="py-2.5">
                      <select
                        value={eq.handover_status}
                        onChange={async (e) => {
                          await updateEquipment(eq.id, { handoverStatus: e.target.value });
                          await onRefresh();
                        }}
                        className="px-2 py-1 rounded-md border border-slate-300 bg-white text-[#1E293B] text-[11px]"
                      >
                        <option value="IN_STORAGE">In Storage</option>
                        <option value="CHECKED_OUT">Checked Out</option>
                        <option value="RETURNED">Returned</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // 1. RESOURCE MANAGER DASHBOARD OVERVIEW
  // ============================================================================
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('resources')}
          className="campusora-card rounded-xl p-5 text-left hover:border-slate-300 transition-colors cursor-pointer flex items-start justify-between"
        >
          <div>
            <div className="text-xs font-medium text-[#64748B]">Assigned Resources</div>
            <div className="font-display font-bold text-2xl text-[#172554] mt-1 tabular-nums">
              {stats.assignedCount}
            </div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-slate-100 text-[#172554] flex items-center justify-center">
            <Server className="w-5 h-5" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('resources')}
          className="campusora-card rounded-xl p-5 text-left hover:border-slate-300 transition-colors cursor-pointer flex items-start justify-between"
        >
          <div>
            <div className="text-xs font-medium text-[#64748B]">Available Now</div>
            <div className="font-display font-bold text-2xl text-[#172554] mt-1 tabular-nums">
              {stats.availableCount}
            </div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('verification')}
          className="campusora-card rounded-xl p-5 text-left hover:border-slate-300 transition-colors cursor-pointer flex items-start justify-between"
        >
          <div>
            <div className="text-xs font-medium text-[#64748B]">Pending Verification</div>
            <div className="font-display font-bold text-2xl text-[#172554] mt-1 tabular-nums">
              {stats.pendingVerification}
            </div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center">
            <ClipboardCheck className="w-5 h-5" />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('maintenance')}
          className="campusora-card rounded-xl p-5 text-left hover:border-slate-300 transition-colors cursor-pointer flex items-start justify-between"
        >
          <div>
            <div className="text-xs font-medium text-[#64748B]">Active Maintenance</div>
            <div className="font-display font-bold text-2xl text-[#172554] mt-1 tabular-nums">
              {stats.activeMaintenance}
            </div>
          </div>
          <div className="w-10 h-10 rounded-lg bg-rose-50 text-rose-700 flex items-center justify-center">
            <Wrench className="w-5 h-5" />
          </div>
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 campusora-card rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-bold text-sm text-[#172554]">
              Upcoming Facility Schedule
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('schedule')}
              className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
            >
              Open Schedule →
            </button>
          </div>
          <div className="divide-y divide-slate-200 text-xs">
            {workspace.bookings
              .filter((b) => b.status === 'CONFIRMED' || b.status === 'PENDING')
              .slice(0, 6)
              .map((b) => (
                <div
                  key={b.id}
                  onClick={() => onSelectBooking(b)}
                  className="py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-3 hover:bg-[#F8FAFC] px-1.5 rounded-md cursor-pointer"
                >
                  <div>
                    <div className="font-semibold text-[#1E293B]">
                      {b.resource_name} — {b.purpose}
                    </div>
                    <div className="text-[#64748B] tabular-nums">
                      {b.department_name} · {b.booking_date} ({b.start_time}–{b.end_time})
                    </div>
                  </div>
                  <StatusLabel status={b.status} compact />
                </div>
              ))}
          </div>
        </div>

        <div className="xl:col-span-5 campusora-card rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-bold text-sm text-[#172554]">
              Maintenance &amp; Equipment Alerts
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('maintenance')}
              className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
            >
              Manage Records →
            </button>
          </div>

          <div className="divide-y divide-slate-200 text-xs">
            {workspace.maintenance.slice(0, 5).map((m) => (
              <div key={m.id} className="py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-[#1E293B]">{m.title}</div>
                  <div className="text-[#64748B] tabular-nums">
                    {m.resource_name} · {m.start_date} – {m.end_date}
                  </div>
                </div>
                <StatusLabel status={m.status} compact />
              </div>
            ))}
            {workspace.maintenance.length === 0 && (
              <div className="py-8 text-center text-[#64748B]">No maintenance records logged.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarCheck,
  CheckCircle2,
  Clock3,
  Download,
  Edit3,
  FileSpreadsheet,
  Plus,
  Search,
  Server,
  ShieldAlert,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  approveBooking,
  approveReschedule,
  createDepartment,
  createResource,
  createUserAccount,
  deleteResource,
  dismissConflict,
  fetchReport,
  overrideConflict,
  rejectBooking,
  rejectReschedule,
  updateDepartment,
  updatePriorityRule,
  updateResource,
  type ReportRow,
} from '../lib/api';
import { downloadReportCsv, downloadReportPdf } from '../lib/exportUtils';
import type { Booking, Department, Resource, UserAccount, WorkspaceData } from '../types';
import { BookingActivityChartCard } from './Charts';
import { StatusLabel } from './StatusLabel';

export type AdminSection =
  | 'overview'
  | 'resources'
  | 'departments'
  | 'bookings'
  | 'approvals'
  | 'conflicts'
  | 'reports'
  | 'settings';

interface AdminDashboardProps {
  section: AdminSection;
  user: UserAccount;
  workspace: WorkspaceData;
  onRefresh: () => Promise<void>;
  onNavigate: (section: AdminSection) => void;
  onSelectBooking: (booking: Booking) => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  section,
  workspace,
  onRefresh,
  onNavigate,
  onSelectBooking,
}) => {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // All Bookings filters
  const [bookingSearch, setBookingSearch] = useState('');
  const [bookingStatus, setBookingStatus] = useState<string>('ALL');
  const [bookingCategory, setBookingCategory] = useState<string>('ALL');

  // Manage Resources state
  const [resSearch, setResSearch] = useState('');
  const [resCatFilter, setResCatFilter] = useState<string>('ALL');
  const [rName, setRName] = useState('');
  const [rCat, setRCat] = useState<number>(workspace.categories[0]?.id ?? 1);
  const [rCap, setRCap] = useState(60);
  const [rLoc, setRLoc] = useState('');
  const [rBldg, setRBldg] = useState('Academic Block A');
  const [rFloor, setRFloor] = useState('1st Floor');
  const [rNotes, setRNotes] = useState('');
  const [editingResource, setEditingResource] = useState<Resource | null>(null);

  // Manage Departments & Users state
  const [dName, setDName] = useState('');
  const [dCode, setDCode] = useState('');
  const [dHead, setDHead] = useState('');
  const [dEmail, setDEmail] = useState('');
  const [dBldg, setDBldg] = useState('');
  const [editingDept, setEditingDept] = useState<Department | null>(null);
  const [historyDept, setHistoryDept] = useState<Department | null>(null);

  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPass, setUPass] = useState('');
  const [uRole, setURole] = useState<'DEPARTMENT' | 'RESOURCE_MANAGER' | 'ADMIN'>('DEPARTMENT');
  const [uDept, setUDept] = useState<number>(workspace.departments[0]?.id ?? 1);

  // Conflict override notes map
  const [overrideNotes, setOverrideNotes] = useState<Record<number, string>>({});

  // Reports state
  const [reportPeriod, setReportPeriod] = useState<'daily' | 'weekly' | 'monthly'>('monthly');
  const [reportRows, setReportRows] = useState<ReportRow[] | null>(null);
  const [reportStart, setReportStart] = useState('');

  const metrics = useMemo(() => {
    const totalResources = workspace.resources.length;
    const availableResources = workspace.resources.filter((r) => r.status === 'AVAILABLE').length;
    const totalBookings = workspace.bookings.length;
    const pendingBookings = workspace.bookings.filter((b) => b.status === 'PENDING');
    const pendingReschedules = workspace.reschedulingRequests.filter((r) => r.status === 'PENDING');
    const pendingApprovals = pendingBookings.length + pendingReschedules.length;
    const openConflicts = workspace.conflictRecords.filter((c) => !c.resolved_at);
    const resolvedConflicts = workspace.conflictRecords.filter((c) => Boolean(c.resolved_at));
    const recentBookings = workspace.bookings.slice(0, 6);

    return {
      totalResources,
      availableResources,
      totalBookings,
      pendingBookings,
      pendingReschedules,
      pendingApprovals,
      openConflicts,
      resolvedConflicts,
      recentBookings,
    };
  }, [workspace]);

  const handleLoadReport = async (period: 'daily' | 'weekly' | 'monthly') => {
    setActionError(null);
    setReportPeriod(period);
    try {
      const res = await fetchReport(period);
      setReportRows(res.rows);
      setReportStart(res.startDate);
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Unable to generate report.');
    }
  };

  // ============================================================================
  // 1. DASHBOARD OVERVIEW
  // ============================================================================
  if (section === 'overview') {
    const kpis = [
      {
        label: 'Total Resources',
        value: metrics.totalResources,
        sub: `${workspace.categories.length} categories`,
        Icon: Server,
        color: 'text-[#172554] bg-slate-100',
        target: 'resources' as AdminSection,
      },
      {
        label: 'Total Bookings',
        value: metrics.totalBookings,
        sub: `${workspace.departments.length} departments`,
        Icon: CalendarCheck,
        color: 'text-[#2563EB] bg-blue-50',
        target: 'bookings' as AdminSection,
      },
      {
        label: 'Pending Approvals',
        value: metrics.pendingApprovals,
        sub: `${metrics.openConflicts.length} active conflicts`,
        Icon: Clock3,
        color: 'text-amber-700 bg-amber-50',
        target: 'approvals' as AdminSection,
      },
      {
        label: 'Available Resources',
        value: metrics.availableResources,
        sub: `${metrics.totalResources - metrics.availableResources} under maintenance`,
        Icon: CheckCircle2,
        color: 'text-[#0F9D8A] bg-teal-50',
        target: 'resources' as AdminSection,
      },
    ];

    return (
      <div className="space-y-6">
        {/* 4 Required KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {kpis.map((k) => {
            const Icon = k.Icon;
            return (
              <button
                key={k.label}
                type="button"
                onClick={() => onNavigate(k.target)}
                className="campusora-card rounded-xl p-5 text-left hover:border-slate-300 transition-colors cursor-pointer flex items-start justify-between gap-3"
              >
                <div>
                  <div className="text-xs font-medium text-[#64748B]">{k.label}</div>
                  <div className="font-display font-bold text-2xl text-[#172554] mt-1 tabular-nums">
                    {k.value}
                  </div>
                  <div className="text-[11px] text-[#64748B] mt-1 tabular-nums">{k.sub}</div>
                </div>
                <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${k.color}`}>
                  <Icon className="w-5 h-5" />
                </div>
              </button>
            );
          })}
        </div>

        {/* Booking Activity Chart + Recent Bookings List */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <div className="xl:col-span-7">
            <BookingActivityChartCard bookings={workspace.bookings} />
          </div>

          <div className="xl:col-span-5 campusora-card rounded-xl p-5 flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display font-bold text-sm text-[#1E293B]">Recent Bookings</h3>
                <p className="text-xs text-[#64748B]">Latest campus reservation activity</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('bookings')}
                className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
              >
                View All →
              </button>
            </div>

            <div className="divide-y divide-slate-200">
              {metrics.recentBookings.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#64748B]">No bookings recorded yet.</div>
              ) : (
                metrics.recentBookings.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => onSelectBooking(b)}
                    className="w-full py-3 first:pt-1 last:pb-1 text-left flex items-center justify-between gap-3 hover:bg-[#F8FAFC] px-1.5 rounded-md transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#1E293B] truncate">{b.purpose}</div>
                      <div className="text-[11px] text-[#64748B] truncate tabular-nums">
                        {b.resource_name} · {b.department_code} · {b.booking_date} {b.start_time}–
                        {b.end_time}
                      </div>
                    </div>
                    <StatusLabel status={b.status} compact />
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // 2. MANAGE RESOURCES
  // ============================================================================
  if (section === 'resources') {
    const filteredResources = workspace.resources.filter((r) => {
      const q = resSearch.trim().toLowerCase();
      const matchQuery =
        !q ||
        r.name.toLowerCase().includes(q) ||
        r.location.toLowerCase().includes(q) ||
        r.category_name.toLowerCase().includes(q);
      const matchCat = resCatFilter === 'ALL' || r.category_name === resCatFilter;
      return matchQuery && matchCat;
    });

    return (
      <div className="space-y-5">
        {actionError && (
          <div className="rounded-lg bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs text-rose-800">
            {actionError}
          </div>
        )}

        {/* Add Resource Card */}
        <div className="campusora-card rounded-xl p-5 space-y-4">
          <h2 className="font-display font-bold text-base text-[#172554]">Add New Campus Resource</h2>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setActionError(null);
              try {
                await createResource({
                  name: rName,
                  categoryId: rCat,
                  capacity: rCap,
                  location: rLoc,
                  building: rBldg,
                  floor: rFloor,
                  status: 'AVAILABLE',
                  equipmentNotes: rNotes,
                });
                setRName('');
                setRLoc('');
                setRNotes('');
                await onRefresh();
              } catch (err: unknown) {
                setActionError(err instanceof Error ? err.message : 'Unable to add resource.');
              }
            }}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs"
          >
            <input
              type="text"
              required
              value={rName}
              onChange={(e) => setRName(e.target.value)}
              placeholder="Resource Name *"
              className="px-3 py-2 rounded-lg bg-white border border-slate-300 text-[#1E293B]"
            />
            <select
              value={rCat}
              onChange={(e) => setRCat(Number(e.target.value))}
              className="px-3 py-2 rounded-lg bg-white border border-slate-300 text-[#1E293B]"
            >
              {workspace.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              value={rCap}
              onChange={(e) => setRCap(Math.max(1, Number(e.target.value)))}
              placeholder="Capacity"
              className="px-3 py-2 rounded-lg bg-white border border-slate-300 text-[#1E293B] tabular-nums"
            />
            <input
              type="text"
              required
              value={rLoc}
              onChange={(e) => setRLoc(e.target.value)}
              placeholder="Location / Room *"
              className="px-3 py-2 rounded-lg bg-white border border-slate-300 text-[#1E293B]"
            />
            <input
              type="text"
              value={rNotes}
              onChange={(e) => setRNotes(e.target.value)}
              placeholder="Equipment Notes"
              className="px-3 py-2 rounded-lg bg-white border border-slate-300 text-[#1E293B]"
            />
            <button
              type="submit"
              className="px-3 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Resource
            </button>
          </form>
        </div>

        {/* Resource Directory Table */}
        <div className="campusora-card rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-display font-bold text-base text-[#172554]">
              Campus Resources ({filteredResources.length})
            </h3>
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
                value={resCatFilter}
                onChange={(e) => setResCatFilter(e.target.value)}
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
                  <th className="pb-2.5 pr-3">Resource Name</th>
                  <th className="pb-2.5 pr-3">Category</th>
                  <th className="pb-2.5 pr-3">Capacity</th>
                  <th className="pb-2.5 pr-3">Location</th>
                  <th className="pb-2.5 pr-3">Status</th>
                  <th className="pb-2.5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredResources.map((r) => (
                  <tr key={r.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-3 pr-3 font-semibold text-[#1E293B]">
                      <div>{r.name}</div>
                      {r.equipment_notes && (
                        <div className="text-[11px] font-normal text-[#64748B] truncate max-w-xs">
                          {r.equipment_notes}
                        </div>
                      )}
                    </td>
                    <td className="py-3 pr-3 text-[#334155]">{r.category_name}</td>
                    <td className="py-3 pr-3 font-mono text-[#334155] tabular-nums">{r.capacity}</td>
                    <td className="py-3 pr-3 text-[#475569]">{r.location}</td>
                    <td className="py-3 pr-3">
                      <StatusLabel status={r.status} compact />
                    </td>
                    <td className="py-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingResource(r)}
                          className="px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-[#334155] font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await updateResource(r.id, {
                              status: r.status === 'AVAILABLE' ? 'MAINTENANCE' : 'AVAILABLE',
                            });
                            await onRefresh();
                          }}
                          className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-[#172554] font-medium cursor-pointer"
                        >
                          {r.status === 'AVAILABLE' ? 'Set Maintenance' : 'Set Available'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await deleteResource(r.id);
                              await onRefresh();
                            } catch (err: unknown) {
                              setActionError(
                                err instanceof Error ? err.message : 'Unable to delete resource.'
                              );
                            }
                          }}
                          aria-label={`Delete ${r.name}`}
                          className="p-1.5 rounded-md text-rose-600 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Edit Resource Modal */}
        {editingResource && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await updateResource(editingResource.id, {
                  name: editingResource.name,
                  categoryId: editingResource.category_id,
                  capacity: editingResource.capacity,
                  location: editingResource.location,
                  building: editingResource.building,
                  floor: editingResource.floor,
                  status: editingResource.status,
                  equipmentNotes: editingResource.equipment_notes,
                });
                setEditingResource(null);
                await onRefresh();
              }}
              className="bg-white w-full max-w-lg rounded-xl overflow-hidden border border-slate-200 shadow-xl"
            >
              <div className="px-5 py-4 bg-[#172554] text-white flex items-center justify-between">
                <h3 className="font-display font-bold text-sm">Edit Resource</h3>
                <button
                  type="button"
                  onClick={() => setEditingResource(null)}
                  className="text-slate-300 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-[#334155] mb-1">Resource Name</label>
                  <input
                    type="text"
                    required
                    value={editingResource.name}
                    onChange={(e) =>
                      setEditingResource({ ...editingResource, name: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">Category</label>
                  <select
                    value={editingResource.category_id}
                    onChange={(e) =>
                      setEditingResource({
                        ...editingResource,
                        category_id: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B]"
                  >
                    {workspace.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">Capacity</label>
                  <input
                    type="number"
                    min={1}
                    value={editingResource.capacity}
                    onChange={(e) =>
                      setEditingResource({
                        ...editingResource,
                        capacity: Math.max(1, Number(e.target.value)),
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">Location</label>
                  <input
                    type="text"
                    required
                    value={editingResource.location}
                    onChange={(e) =>
                      setEditingResource({ ...editingResource, location: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">Status</label>
                  <select
                    value={editingResource.status}
                    onChange={(e) =>
                      setEditingResource({
                        ...editingResource,
                        status: e.target.value as 'AVAILABLE' | 'MAINTENANCE',
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B]"
                  >
                    <option value="AVAILABLE">Available</option>
                    <option value="MAINTENANCE">Maintenance</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-[#334155] mb-1">Equipment Notes</label>
                  <input
                    type="text"
                    value={editingResource.equipment_notes}
                    onChange={(e) =>
                      setEditingResource({ ...editingResource, equipment_notes: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B]"
                  />
                </div>
              </div>
              <div className="px-5 py-3.5 bg-[#F8FAFC] border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingResource(null)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-[#334155] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-xs font-semibold text-white cursor-pointer"
                >
                  Save Resource
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // 3. MANAGE DEPARTMENTS
  // ============================================================================
  if (section === 'departments') {
    const deptBookingCounts = new Map<number, number>();
    for (const b of workspace.bookings) {
      deptBookingCounts.set(b.department_id, (deptBookingCounts.get(b.department_id) ?? 0) + 1);
    }

    return (
      <div className="space-y-6">
        {actionError && (
          <div className="rounded-lg bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs text-rose-800">
            {actionError}
          </div>
        )}

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Departments Management */}
          <div className="xl:col-span-7 campusora-card rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#172554]" />
              <h2 className="font-display font-bold text-base text-[#172554]">
                Campus Departments ({workspace.departments.length})
              </h2>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setActionError(null);
                try {
                  await createDepartment({
                    name: dName,
                    code: dCode,
                    headName: dHead,
                    contactEmail: dEmail,
                    building: dBldg,
                  });
                  setDName('');
                  setDCode('');
                  setDHead('');
                  setDEmail('');
                  setDBldg('');
                  await onRefresh();
                } catch (err: unknown) {
                  setActionError(err instanceof Error ? err.message : 'Unable to add department.');
                }
              }}
              className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs pb-3 border-b border-slate-200"
            >
              <input
                type="text"
                required
                value={dName}
                onChange={(e) => setDName(e.target.value)}
                placeholder="Department Name *"
                className="px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B]"
              />
              <input
                type="text"
                required
                value={dCode}
                onChange={(e) => setDCode(e.target.value)}
                placeholder="Code (e.g. PHY) *"
                className="px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B] font-mono"
              />
              <input
                type="text"
                value={dHead}
                onChange={(e) => setDHead(e.target.value)}
                placeholder="Head of Department"
                className="px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B]"
              />
              <input
                type="email"
                value={dEmail}
                onChange={(e) => setDEmail(e.target.value)}
                placeholder="Contact Email"
                className="px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B]"
              />
              <input
                type="text"
                value={dBldg}
                onChange={(e) => setDBldg(e.target.value)}
                placeholder="Building"
                className="px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B]"
              />
              <button
                type="submit"
                className="px-3 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 font-semibold text-white cursor-pointer"
              >
                Add Department
              </button>
            </form>

            <div className="divide-y divide-slate-200">
              {workspace.departments.map((d) => {
                const count = deptBookingCounts.get(d.id) ?? 0;
                return (
                  <div
                    key={d.id}
                    className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#1E293B]">
                        {d.name}{' '}
                        <span className="font-mono text-[#2563EB] font-normal">({d.code})</span>
                      </div>
                      <div className="text-[#64748B]">
                        {d.head_name || 'No HOD listed'} · {d.building || 'Main Campus'} ·{' '}
                        {d.contact_email || 'No email'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-[11px] font-semibold text-[#334155] tabular-nums">
                        {count} bookings
                      </span>
                      <button
                        type="button"
                        onClick={() => setHistoryDept(d)}
                        className="px-2.5 py-1 rounded-md bg-[#F8FAFC] border border-slate-300 hover:bg-slate-100 text-[#172554] font-medium cursor-pointer"
                      >
                        History
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingDept(d)}
                        className="px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-[#334155] font-medium cursor-pointer"
                      >
                        Edit
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* User Accounts */}
          <div className="xl:col-span-5 campusora-card rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#0F9D8A]" />
              <h3 className="font-display font-bold text-base text-[#172554]">
                User Accounts ({workspace.users.length})
              </h3>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setActionError(null);
                try {
                  await createUserAccount({
                    fullName: uName,
                    email: uEmail,
                    password: uPass,
                    role: uRole,
                    departmentId: uRole === 'DEPARTMENT' ? uDept : null,
                  });
                  setUName('');
                  setUEmail('');
                  setUPass('');
                  await onRefresh();
                } catch (err: unknown) {
                  setActionError(err instanceof Error ? err.message : 'Unable to create user.');
                }
              }}
              className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs pb-3 border-b border-slate-200"
            >
              <input
                type="text"
                required
                value={uName}
                onChange={(e) => setUName(e.target.value)}
                placeholder="Full Name *"
                className="px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B]"
              />
              <input
                type="email"
                required
                value={uEmail}
                onChange={(e) => setUEmail(e.target.value)}
                placeholder="Email *"
                className="px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B]"
              />
              <input
                type="password"
                required
                minLength={6}
                value={uPass}
                onChange={(e) => setUPass(e.target.value)}
                placeholder="Initial Password *"
                className="px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B]"
              />
              <select
                value={uRole}
                onChange={(e) =>
                  setURole(e.target.value as 'DEPARTMENT' | 'RESOURCE_MANAGER' | 'ADMIN')
                }
                className="px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B]"
              >
                <option value="DEPARTMENT">Department</option>
                <option value="RESOURCE_MANAGER">Resource Manager</option>
                <option value="ADMIN">Admin</option>
              </select>
              {uRole === 'DEPARTMENT' && (
                <select
                  value={uDept}
                  onChange={(e) => setUDept(Number(e.target.value))}
                  className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B]"
                >
                  {workspace.departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="submit"
                className="sm:col-span-2 px-3 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 font-semibold text-white cursor-pointer"
              >
                Create User Account
              </button>
            </form>

            <div className="divide-y divide-slate-200 max-h-96 overflow-y-auto">
              {workspace.users.map((u) => (
                <div key={u.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-[#1E293B] truncate">{u.full_name}</div>
                    <div className="font-mono text-[11px] text-[#64748B] truncate">{u.email}</div>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[#334155] font-medium text-[11px] shrink-0">
                    {u.role.replace('_', ' ')}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Edit Department Modal */}
        {editingDept && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await updateDepartment(editingDept.id, {
                  name: editingDept.name,
                  code: editingDept.code,
                  headName: editingDept.head_name,
                  contactEmail: editingDept.contact_email,
                  building: editingDept.building,
                });
                setEditingDept(null);
                await onRefresh();
              }}
              className="bg-white w-full max-w-md rounded-xl overflow-hidden border border-slate-200 shadow-xl"
            >
              <div className="px-5 py-4 bg-[#172554] text-white flex items-center justify-between">
                <h3 className="font-display font-bold text-sm">Edit Department</h3>
                <button
                  type="button"
                  onClick={() => setEditingDept(null)}
                  className="text-slate-300 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">Department Name</label>
                  <input
                    type="text"
                    required
                    value={editingDept.name}
                    onChange={(e) => setEditingDept({ ...editingDept, name: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-[#334155] mb-1">Code</label>
                    <input
                      type="text"
                      required
                      value={editingDept.code}
                      onChange={(e) => setEditingDept({ ...editingDept, code: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B] font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#334155] mb-1">Building</label>
                    <input
                      type="text"
                      value={editingDept.building}
                      onChange={(e) =>
                        setEditingDept({ ...editingDept, building: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">
                    Head of Department
                  </label>
                  <input
                    type="text"
                    value={editingDept.head_name}
                    onChange={(e) =>
                      setEditingDept({ ...editingDept, head_name: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">Contact Email</label>
                  <input
                    type="email"
                    value={editingDept.contact_email}
                    onChange={(e) =>
                      setEditingDept({ ...editingDept, contact_email: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-[#1E293B]"
                  />
                </div>
              </div>
              <div className="px-5 py-3.5 bg-[#F8FAFC] border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingDept(null)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-[#334155] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-xs font-semibold text-white cursor-pointer"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Department Booking History Modal */}
        {historyDept && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
            <div className="bg-white w-full max-w-2xl rounded-xl overflow-hidden border border-slate-200 shadow-xl">
              <div className="px-5 py-4 bg-[#172554] text-white flex items-center justify-between">
                <h3 className="font-display font-bold text-sm">
                  Booking History — {historyDept.name}
                </h3>
                <button
                  type="button"
                  onClick={() => setHistoryDept(null)}
                  className="text-slate-300 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 max-h-[65vh] overflow-y-auto divide-y divide-slate-200 text-xs">
                {workspace.bookings
                  .filter((b) => b.department_id === historyDept.id)
                  .map((b) => (
                    <div key={b.id} className="py-3 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-[#1E293B]">
                          {b.purpose}{' '}
                          <span className="font-mono text-[#2563EB]">({b.booking_code})</span>
                        </div>
                        <div className="text-[#64748B] tabular-nums">
                          {b.resource_name} · {b.booking_date} {b.start_time}–{b.end_time}
                        </div>
                      </div>
                      <StatusLabel status={b.status} compact />
                    </div>
                  ))}
                {workspace.bookings.filter((b) => b.department_id === historyDept.id).length ===
                  0 && (
                  <div className="py-8 text-center text-[#64748B]">
                    No bookings recorded for this department yet.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // 4. ALL BOOKINGS
  // ============================================================================
  if (section === 'bookings') {
    const filteredBookings = workspace.bookings.filter((b) => {
      const q = bookingSearch.trim().toLowerCase();
      const matchSearch =
        !q ||
        b.booking_code.toLowerCase().includes(q) ||
        b.purpose.toLowerCase().includes(q) ||
        b.resource_name.toLowerCase().includes(q) ||
        b.department_name.toLowerCase().includes(q);
      const matchStatus = bookingStatus === 'ALL' || b.status === bookingStatus;
      const matchCat = bookingCategory === 'ALL' || b.category_name === bookingCategory;
      return matchSearch && matchStatus && matchCat;
    });

    const statusTabs = [
      { key: 'ALL', label: 'All' },
      { key: 'PENDING', label: 'Pending' },
      { key: 'CONFIRMED', label: 'Approved' },
      { key: 'CONFLICT_HOLD', label: 'Conflict' },
      { key: 'REJECTED', label: 'Rejected' },
      { key: 'CANCELLED', label: 'Cancelled' },
    ];

    return (
      <div className="campusora-card rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-base text-[#172554]">
              All Campus Bookings ({filteredBookings.length})
            </h2>
            <p className="text-xs text-[#64748B]">
              Search and filter reservations across all departments and facilities
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={bookingSearch}
                onChange={(e) => setBookingSearch(e.target.value)}
                placeholder="Search code, purpose, resource..."
                className="pl-8 pr-3 py-1.5 rounded-lg bg-white border border-slate-300 text-[#1E293B] w-56"
              />
            </div>
            <select
              value={bookingCategory}
              onChange={(e) => setBookingCategory(e.target.value)}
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

        <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3 text-xs">
          {statusTabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setBookingStatus(tab.key)}
              className={`px-3 py-1.5 rounded-lg font-medium cursor-pointer transition-colors ${
                bookingStatus === tab.key
                  ? 'bg-[#172554] text-white'
                  : 'bg-[#F8FAFC] text-[#475569] border border-slate-200 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[#64748B] uppercase text-[11px] tracking-wider">
                <th className="pb-2.5 pr-3">Code</th>
                <th className="pb-2.5 pr-3">Event Purpose</th>
                <th className="pb-2.5 pr-3">Resource</th>
                <th className="pb-2.5 pr-3">Department</th>
                <th className="pb-2.5 pr-3">Date &amp; Time</th>
                <th className="pb-2.5 pr-3">Priority</th>
                <th className="pb-2.5 pr-3">Status</th>
                <th className="pb-2.5">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredBookings.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-[#64748B]">
                    No bookings match the selected filters.
                  </td>
                </tr>
              ) : (
                filteredBookings.map((b) => (
                  <tr key={b.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-3 pr-3 font-mono font-semibold text-[#2563EB] whitespace-nowrap">
                      {b.booking_code}
                    </td>
                    <td className="py-3 pr-3 font-medium text-[#1E293B]">{b.purpose}</td>
                    <td className="py-3 pr-3 text-[#334155]">{b.resource_name}</td>
                    <td className="py-3 pr-3 text-[#475569]">{b.department_name}</td>
                    <td className="py-3 pr-3 font-mono text-[#334155] whitespace-nowrap tabular-nums">
                      {b.booking_date} · {b.start_time}–{b.end_time}
                    </td>
                    <td className="py-3 pr-3 font-mono text-[#475569]">P{b.priority_level}</td>
                    <td className="py-3 pr-3">
                      <StatusLabel status={b.status} compact />
                    </td>
                    <td className="py-3">
                      <button
                        type="button"
                        onClick={() => onSelectBooking(b)}
                        className="px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-[#172554] font-semibold cursor-pointer"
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
  // 5. BOOKING APPROVALS
  // ============================================================================
  if (section === 'approvals') {
    return (
      <div className="space-y-6">
        {actionError && (
          <div className="rounded-lg bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs text-rose-800">
            {actionError}
          </div>
        )}

        <div className="campusora-card rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display font-bold text-base text-[#172554]">
                Pending Booking Approvals ({metrics.pendingBookings.length})
              </h2>
              <p className="text-xs text-[#64748B]">
                Review department requests before finalizing confirmation
              </p>
            </div>
          </div>

          {metrics.pendingBookings.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#64748B]">
              All standard booking requests have been processed.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {metrics.pendingBookings.map((b) => (
                <div
                  key={b.id}
                  className="py-4 first:pt-1 last:pb-1 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-[#2563EB]">
                        {b.booking_code}
                      </span>
                      <span className="text-[#64748B]">·</span>
                      <span className="font-medium text-[#334155]">
                        Priority {b.priority_level} ({b.priority_name})
                      </span>
                    </div>
                    <div className="font-semibold text-sm text-[#1E293B]">{b.purpose}</div>
                    <div className="text-[#475569] tabular-nums">
                      {b.resource_name} · {b.department_name} · {b.booking_date} ({b.start_time}–
                      {b.end_time}) · {b.participants} attendees
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <StatusLabel status={b.status} compact />
                    <button
                      type="button"
                      disabled={busyKey === `app-${b.id}`}
                      onClick={async () => {
                        setBusyKey(`app-${b.id}`);
                        setActionError(null);
                        try {
                          await approveBooking(b.id);
                          await onRefresh();
                        } catch (err: unknown) {
                          setActionError(
                            err instanceof Error ? err.message : 'Unable to approve booking.'
                          );
                        } finally {
                          setBusyKey(null);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#0F9D8A] hover:bg-[#0d8b7a] text-white font-semibold cursor-pointer"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === `rej-${b.id}`}
                      onClick={async () => {
                        setBusyKey(`rej-${b.id}`);
                        await rejectBooking(b.id, 'Declined by Administrator.');
                        await onRefresh();
                        setBusyKey(null);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-800 font-semibold cursor-pointer"
                    >
                      Reject
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectBooking(b)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[#334155] font-medium cursor-pointer"
                    >
                      Details
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Pending Reschedule Requests */}
        <div className="campusora-card rounded-xl p-5 space-y-4">
          <h3 className="font-display font-bold text-base text-[#172554]">
            Pending Reschedule Requests ({metrics.pendingReschedules.length})
          </h3>
          {metrics.pendingReschedules.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#64748B]">
              No pending reschedule requests.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {metrics.pendingReschedules.map((rr) => (
                <div
                  key={rr.id}
                  className="py-3.5 first:pt-1 last:pb-1 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="font-semibold text-[#1E293B]">
                      {rr.booking_code} · {rr.resource_name} ({rr.department_name})
                    </div>
                    <div className="text-[#475569] font-mono tabular-nums">
                      Original: {rr.original_date} {rr.original_start_time}–{rr.original_end_time}{' '}
                      → Requested: {rr.new_date} {rr.new_start_time}–{rr.new_end_time}
                    </div>
                    <div className="text-[#64748B]">Reason: {rr.reason}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        setActionError(null);
                        try {
                          await approveReschedule(rr.id);
                          await onRefresh();
                        } catch (err: unknown) {
                          setActionError(
                            err instanceof Error ? err.message : 'Reschedule approval failed.'
                          );
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#0F9D8A] hover:bg-[#0d8b7a] text-white font-semibold cursor-pointer"
                    >
                      Approve Change
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await rejectReschedule(rr.id);
                        await onRefresh();
                      }}
                      className="px-3 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 font-semibold cursor-pointer"
                    >
                      Decline
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ============================================================================
  // 6. CONFLICT MANAGEMENT
  // ============================================================================
  if (section === 'conflicts') {
    return (
      <div className="space-y-6">
        <div className="campusora-card rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-orange-600" />
            <div>
              <h2 className="font-display font-bold text-base text-[#172554]">
                Conflict Management Queue ({metrics.openConflicts.length} Active)
              </h2>
              <p className="text-xs text-[#64748B]">
                Overlapping bookings are held safely without cancelling existing confirmed events
                until an Administrator decides.
              </p>
            </div>
          </div>

          {metrics.openConflicts.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#64748B]">
              No active scheduling conflicts requiring arbitration.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {metrics.openConflicts.map((c) => (
                <div key={c.id} className="py-4 first:pt-2 last:pb-2 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-sm text-[#1E293B]">
                      {c.resource_name} · {c.booking_date}{' '}
                      <span className="font-mono text-orange-700 tabular-nums">
                        ({c.overlap_start}–{c.overlap_end})
                      </span>
                    </div>
                    <span className="font-mono font-semibold text-[#172554]">
                      Incoming Priority P{c.incoming_priority} vs Existing P{c.existing_priority}
                    </span>
                  </div>

                  <p className="text-[#475569] bg-[#F8FAFC] border border-slate-200 rounded-lg p-3">
                    {c.explanation}
                  </p>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="p-3 rounded-lg bg-orange-50/70 border border-orange-200">
                      <div className="text-[11px] font-semibold uppercase text-orange-900">
                        Incoming Request ({c.incoming_booking_code})
                      </div>
                      <div className="font-semibold text-[#1E293B] mt-0.5">
                        {c.incoming_department} — {c.incoming_purpose}
                      </div>
                      <div className="text-[#475569] font-mono tabular-nums mt-0.5">
                        {c.incoming_start_time}–{c.incoming_end_time} · Priority P
                        {c.incoming_priority}
                      </div>
                    </div>

                    <div className="p-3 rounded-lg bg-emerald-50/70 border border-emerald-200">
                      <div className="text-[11px] font-semibold uppercase text-emerald-900">
                        Existing Protected Slot ({c.existing_booking_code})
                      </div>
                      <div className="font-semibold text-[#1E293B] mt-0.5">
                        {c.existing_department} — {c.existing_purpose}
                      </div>
                      <div className="text-[#475569] font-mono tabular-nums mt-0.5">
                        {c.existing_start_time}–{c.existing_end_time} · Priority P
                        {c.existing_priority}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <input
                      type="text"
                      value={overrideNotes[c.id] ?? ''}
                      onChange={(e) =>
                        setOverrideNotes((prev) => ({ ...prev, [c.id]: e.target.value }))
                      }
                      placeholder="Optional resolution note for affected departments..."
                      className="flex-1 min-w-[220px] px-3 py-1.5 rounded-lg border border-slate-300 text-[#1E293B]"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busyKey === `ov-${c.id}`}
                        onClick={async () => {
                          setBusyKey(`ov-${c.id}`);
                          await overrideConflict(
                            c.id,
                            overrideNotes[c.id] || 'Administrative Priority Override Granted'
                          );
                          await onRefresh();
                          setBusyKey(null);
                        }}
                        className="px-3.5 py-1.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white font-semibold cursor-pointer"
                      >
                        Approve Incoming (Override Existing)
                      </button>
                      <button
                        type="button"
                        disabled={busyKey === `dis-${c.id}`}
                        onClick={async () => {
                          setBusyKey(`dis-${c.id}`);
                          await dismissConflict(c.id);
                          await onRefresh();
                          setBusyKey(null);
                        }}
                        className="px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-rose-700 font-semibold cursor-pointer"
                      >
                        Keep Existing &amp; Decline Incoming
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Resolved Conflict Log */}
        <div className="campusora-card rounded-xl p-5 space-y-3">
          <h3 className="font-display font-bold text-sm text-[#172554]">
            Resolved Conflict History ({metrics.resolvedConflicts.length})
          </h3>
          {metrics.resolvedConflicts.length === 0 ? (
            <div className="text-xs text-[#64748B] py-4">No resolved conflict logs yet.</div>
          ) : (
            <div className="divide-y divide-slate-200 text-xs">
              {metrics.resolvedConflicts.slice(0, 8).map((c) => (
                <div key={c.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-[#1E293B]">{c.resource_name}</span> ·{' '}
                    <span className="text-[#475569]">
                      {c.incoming_booking_code} vs {c.existing_booking_code}
                    </span>
                  </div>
                  <div className="text-[#64748B] tabular-nums">
                    {c.resolution_action.replace(/_/g, ' ')} ·{' '}
                    {c.resolved_at ? new Date(c.resolved_at).toLocaleDateString() : ''}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ============================================================================
  // 7. REPORTS
  // ============================================================================
  if (section === 'reports') {
    return (
      <div className="campusora-card rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-base text-[#172554]">
              Resource Utilization Reports
            </h2>
            <p className="text-xs text-[#64748B]">
              Generate Daily, Weekly, or Monthly reservation reports and export as CSV or PDF
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(['daily', 'weekly', 'monthly'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => void handleLoadReport(p)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold capitalize cursor-pointer ${
                  reportPeriod === p && reportRows
                    ? 'bg-[#172554] text-white'
                    : 'bg-white border border-slate-300 text-[#334155] hover:bg-slate-50'
                }`}
              >
                {p} Report
              </button>
            ))}
          </div>
        </div>

        {!reportRows ? (
          <div className="py-10 text-center text-xs text-[#64748B] bg-[#F8FAFC] rounded-lg border border-slate-200">
            Select Daily, Weekly, or Monthly above to preview records and enable CSV / PDF export.
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg bg-[#F8FAFC] border border-slate-200">
              <div className="text-xs text-[#334155] tabular-nums">
                Window Start: <span className="font-mono font-semibold">{reportStart}</span> ·{' '}
                {reportRows.length} booking records
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => downloadReportCsv(reportPeriod, reportRows)}
                  className="px-3.5 py-2 rounded-lg bg-[#0F9D8A] hover:bg-[#0d8b7a] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Export CSV
                </button>
                <button
                  type="button"
                  onClick={() => downloadReportPdf(reportPeriod, reportStart, reportRows)}
                  className="px-3.5 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export PDF
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[#64748B] uppercase text-[11px] tracking-wider">
                    <th className="pb-2.5 pr-3">Booking ID</th>
                    <th className="pb-2.5 pr-3">Date &amp; Time</th>
                    <th className="pb-2.5 pr-3">Resource</th>
                    <th className="pb-2.5 pr-3">Department</th>
                    <th className="pb-2.5 pr-3">Purpose</th>
                    <th className="pb-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {reportRows.map((r) => (
                    <tr key={r.booking_code} className="hover:bg-[#F8FAFC]">
                      <td className="py-2.5 pr-3 font-mono font-semibold text-[#2563EB]">
                        {r.booking_code}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[#334155] tabular-nums">
                        {r.booking_date} {r.start_time}–{r.end_time}
                      </td>
                      <td className="py-2.5 pr-3 font-medium text-[#1E293B]">{r.resource_name}</td>
                      <td className="py-2.5 pr-3 text-[#475569]">{r.department_name}</td>
                      <td className="py-2.5 pr-3 text-[#334155]">{r.purpose}</td>
                      <td className="py-2.5">
                        <StatusLabel status={r.status} compact />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // 8. SETTINGS (PRIORITY ENGINE & COLLEGE RULES)
  // ============================================================================
  return (
    <div className="space-y-6">
      <div className="campusora-card rounded-xl p-5 space-y-4">
        <div>
          <h2 className="font-display font-bold text-base text-[#172554]">
            Fair Priority Engine Rules (Levels 1–5)
          </h2>
          <p className="text-xs text-[#64748B]">
            Configure how conflicting booking requests are ranked and whether lower-tier conflicts
            escalate automatically for Admin review.
          </p>
        </div>

        <div className="divide-y divide-slate-200">
          {workspace.priorities.map((p) => (
            <div
              key={p.level}
              className="py-3.5 first:pt-1 last:pb-1 flex flex-wrap items-center justify-between gap-3 text-xs"
            >
              <div>
                <div className="font-semibold text-[#1E293B]">
                  Priority Level {p.level}: {p.name}
                </div>
                <div className="text-[#64748B] mt-0.5">{p.description}</div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await updatePriorityRule(p.level, { autoEscalate: p.auto_escalate === 0 });
                  await onRefresh();
                }}
                className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                  p.auto_escalate
                    ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                    : 'bg-slate-100 border border-slate-200 text-[#475569]'
                }`}
              >
                Auto-Escalate: {p.auto_escalate ? 'Enabled' : 'Disabled'}
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="campusora-card rounded-xl p-5 space-y-3 text-xs">
        <div className="flex items-center gap-2 font-display font-bold text-sm text-[#172554]">
          <AlertTriangle className="w-4 h-4 text-[#0F9D8A]" />
          Institutional Booking &amp; Conflict Policies
        </div>
        <ul className="space-y-2 text-[#475569] list-disc pl-5">
          <li>
            No confirmed booking is automatically cancelled or overwritten when a conflict arises;
            overlaps are routed to the Conflict Management queue for explicit Admin action.
          </li>
          <li>
            Resources marked as Maintenance are blocked from new reservations until restored by a
            Resource Manager or Administrator.
          </li>
          <li>
            Participant count is validated against room capacity prior to booking submission.
          </li>
        </ul>
      </div>
    </div>
  );
};

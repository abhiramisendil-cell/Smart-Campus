import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  Clock,
  ShieldAlert,
} from 'lucide-react';
import { checkBookingConflict, createBooking } from '../lib/api';
import type {
  ConflictAnalysisResult,
  UserAccount,
  WorkspaceData,
} from '../types';

const TIME_SLOTS = Array.from({ length: 12 }, (_, idx) => {
  const hour = 8 + idx;
  return `${String(hour).padStart(2, '0')}:00`;
});

function toMin(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

export interface BookingPrefill {
  resourceId?: number;
  bookingDate?: string;
  startTime?: string;
  endTime?: string;
  purpose?: string;
  priorityLevel?: number;
}

export const BookingRequestForm: React.FC<{
  workspace: WorkspaceData;
  user: UserAccount;
  prefill?: BookingPrefill | null;
  onBack?: () => void;
  onCreated: () => Promise<void>;
}> = ({ workspace, user, prefill, onBack, onCreated }) => {
  const todayStr = new Date().toISOString().slice(0, 10);

  const initialResource = useMemo(
    () =>
      workspace.resources.find((r) => r.id === prefill?.resourceId) ??
      workspace.resources[0] ??
      null,
    [workspace.resources, prefill?.resourceId]
  );

  const [departmentId, setDepartmentId] = useState<number>(
    user.department_id || workspace.departments[0]?.id || 1
  );
  const [categoryId, setCategoryId] = useState<number>(
    initialResource?.category_id || 0
  );
  const [resourceId, setResourceId] = useState<number>(
    prefill?.resourceId || workspace.resources[0]?.id || 1
  );
  const [bookingDate, setBookingDate] = useState<string>(prefill?.bookingDate || todayStr);
  const [startTime, setStartTime] = useState<string>(prefill?.startTime || '09:00');
  const [endTime, setEndTime] = useState<string>(prefill?.endTime || '11:00');
  const [participants, setParticipants] = useState<number>(40);
  const [purpose, setPurpose] = useState<string>(prefill?.purpose || '');
  const [priorityLevel, setPriorityLevel] = useState<number>(prefill?.priorityLevel || 3);
  const [additionalRequirements, setAdditionalRequirements] = useState<string>('');

  const [analysis, setAnalysis] = useState<ConflictAnalysisResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!prefill) return;
    if (prefill.resourceId) {
      setResourceId(prefill.resourceId);
      const found = workspace.resources.find((r) => r.id === prefill.resourceId);
      if (found) setCategoryId(found.category_id);
    }
    if (prefill.bookingDate) setBookingDate(prefill.bookingDate);
    if (prefill.startTime) setStartTime(prefill.startTime);
    if (prefill.endTime) setEndTime(prefill.endTime);
    if (prefill.purpose) setPurpose(prefill.purpose);
    if (prefill.priorityLevel) setPriorityLevel(prefill.priorityLevel);
  }, [prefill, workspace.resources]);

  const filteredResources = useMemo(() => {
    if (!categoryId) return workspace.resources;
    return workspace.resources.filter((r) => r.category_id === categoryId);
  }, [workspace.resources, categoryId]);

  const selectedResource = useMemo(
    () => workspace.resources.find((r) => r.id === resourceId) ?? workspace.resources[0] ?? null,
    [workspace.resources, resourceId]
  );

  // When category filter changes, ensure selected resource belongs to it
  const handleCategoryChange = (nextCategoryId: number) => {
    setCategoryId(nextCategoryId);
    const matching =
      nextCategoryId === 0
        ? workspace.resources
        : workspace.resources.filter((r) => r.category_id === nextCategoryId);
    if (matching.length > 0 && !matching.some((r) => r.id === resourceId)) {
      setResourceId(matching[0].id);
    }
  };

  // Real-time conflict check
  useEffect(() => {
    if (
      !resourceId ||
      !bookingDate ||
      !startTime ||
      !endTime ||
      toMin(startTime) >= toMin(endTime)
    ) {
      setAnalysis(null);
      return;
    }
    const timer = setTimeout(async () => {
      setChecking(true);
      try {
        const res = await checkBookingConflict({
          resourceId,
          bookingDate,
          startTime,
          endTime,
          participants,
          priorityLevel,
        });
        setAnalysis(res);
      } catch {
        // Ignore transient invalid range
      } finally {
        setChecking(false);
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [resourceId, bookingDate, startTime, endTime, participants, priorityLevel]);

  const slotMatrix = useMemo(() => {
    const reqStart = toMin(startTime);
    const reqEnd = toMin(endTime);
    const dayBookings = workspace.bookings.filter(
      (b) =>
        b.resource_id === resourceId &&
        b.booking_date === bookingDate &&
        b.status !== 'CANCELLED' &&
        b.status !== 'REJECTED'
    );

    return TIME_SLOTS.map((slotStart) => {
      const sMin = toMin(slotStart);
      const eMin = sMin + 60;
      const isMaintenance = selectedResource?.status === 'MAINTENANCE';
      const matching = dayBookings.find(
        (b) => toMin(b.start_time) < eMin && toMin(b.end_time) > sMin
      );
      const isSelected = reqStart < eMin && reqEnd > sMin;

      let state: 'AVAILABLE' | 'APPROVED' | 'PENDING' | 'CONFLICT' | 'MAINTENANCE' | 'SELECTED' =
        'AVAILABLE';
      if (isMaintenance) state = 'MAINTENANCE';
      else if (matching?.status === 'CONFIRMED') state = 'APPROVED';
      else if (matching?.status === 'CONFLICT_HOLD') state = 'CONFLICT';
      else if (matching) state = 'PENDING';
      else if (isSelected) state = 'SELECTED';

      return { slotStart, state, matching };
    });
  }, [workspace.bookings, resourceId, bookingDate, startTime, endTime, selectedResource]);

  const handleSubmit = async (escalateConflict: boolean) => {
    setFeedback(null);
    if (!purpose.trim()) {
      setFeedback({ type: 'err', text: 'Please enter the event purpose before submitting.' });
      return;
    }
    if (toMin(startTime) >= toMin(endTime)) {
      setFeedback({ type: 'err', text: 'End time must be later than start time.' });
      return;
    }

    setSubmitting(true);
    try {
      await createBooking({
        resourceId,
        departmentId,
        bookingDate,
        startTime,
        endTime,
        participants,
        purpose: purpose.trim(),
        priorityLevel,
        additionalRequirements: additionalRequirements.trim(),
        escalateConflict,
      });
      setFeedback({
        type: 'ok',
        text: escalateConflict
          ? 'Booking submitted as Conflict Review Hold. Administrators have been notified without altering existing confirmed slots.'
          : 'Booking request submitted successfully.',
      });
      setPurpose('');
      setAdditionalRequirements('');
      await onCreated();
    } catch (err: unknown) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to submit booking request.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-lg text-[#172554]">Book a Campus Resource</h2>
          <p className="text-xs text-[#64748B]">
            Complete the details below. Real-time conflict checks run automatically before submission.
          </p>
        </div>
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="px-3.5 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-[#334155] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Dashboard
          </button>
        )}
      </div>

      {feedback && (
        <div
          className={`rounded-lg px-4 py-3 text-xs font-medium border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Structured Booking Form */}
        <div className="lg:col-span-7 campusora-card rounded-xl p-5 sm:p-6 space-y-5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Department */}
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Department *</label>
              {user.role === 'DEPARTMENT' ? (
                <div className="px-3.5 py-2.5 rounded-lg bg-[#F8FAFC] border border-slate-200 font-semibold text-[#172554]">
                  {user.department_name || 'Assigned Department'}
                </div>
              ) : (
                <select
                  value={departmentId}
                  onChange={(e) => setDepartmentId(Number(e.target.value))}
                  className="w-full px-3 py-2.5 rounded-lg bg-white border border-slate-300 text-[#1E293B]"
                >
                  {workspace.departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.code})
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Resource Category */}
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Resource Category *</label>
              <select
                value={categoryId}
                onChange={(e) => handleCategoryChange(Number(e.target.value))}
                className="w-full px-3 py-2.5 rounded-lg bg-white border border-slate-300 text-[#1E293B]"
              >
                <option value={0}>All Categories</option>
                {workspace.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Resource Name */}
            <div className="sm:col-span-2">
              <label className="block font-semibold text-[#334155] mb-1">Resource Name *</label>
              <select
                value={resourceId}
                onChange={(e) => setResourceId(Number(e.target.value))}
                className="w-full px-3 py-2.5 rounded-lg bg-white border border-slate-300 text-[#1E293B]"
              >
                {filteredResources.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} — {r.location} (Capacity: {r.capacity})
                    {r.status === 'MAINTENANCE' ? ' [Under Maintenance]' : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* Booking Date */}
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Booking Date *</label>
              <input
                type="date"
                required
                value={bookingDate}
                onChange={(e) => setBookingDate(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-white border border-slate-300 text-[#1E293B] tabular-nums"
              />
            </div>

            {/* Priority Level */}
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Priority Level *</label>
              <select
                value={priorityLevel}
                onChange={(e) => setPriorityLevel(Number(e.target.value))}
                className="w-full px-3 py-2.5 rounded-lg bg-white border border-slate-300 text-[#1E293B]"
              >
                {workspace.priorities.map((p) => (
                  <option key={p.level} value={p.level}>
                    Level {p.level}: {p.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Start Time */}
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Start Time *</label>
              <input
                type="time"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-white border border-slate-300 text-[#1E293B] tabular-nums"
              />
            </div>

            {/* End Time */}
            <div>
              <label className="block font-semibold text-[#334155] mb-1">End Time *</label>
              <input
                type="time"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg bg-white border border-slate-300 text-[#1E293B] tabular-nums"
              />
            </div>

            {/* Event Purpose */}
            <div className="sm:col-span-2">
              <label className="block font-semibold text-[#334155] mb-1">Event Purpose *</label>
              <input
                type="text"
                required
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                placeholder="e.g., Department Guest Lecture on Distributed Systems"
                className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-slate-300 text-[#1E293B]"
              />
            </div>

            {/* Participants */}
            <div>
              <label className="block font-semibold text-[#334155] mb-1">
                Number of Participants *
              </label>
              <input
                type="number"
                min={1}
                required
                value={participants}
                onChange={(e) => setParticipants(Math.max(1, Number(e.target.value)))}
                className="w-full px-3 py-2.5 rounded-lg bg-white border border-slate-300 text-[#1E293B] tabular-nums"
              />
            </div>

            {/* Additional Requirements */}
            <div>
              <label className="block font-semibold text-[#334155] mb-1">
                Additional Requirements
              </label>
              <input
                type="text"
                value={additionalRequirements}
                onChange={(e) => setAdditionalRequirements(e.target.value)}
                placeholder="Projector, wireless mic, lab software..."
                className="w-full px-3 py-2.5 rounded-lg bg-white border border-slate-300 text-[#1E293B]"
              />
            </div>
          </div>

          {analysis?.capacityExceeded && (
            <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-rose-900 font-medium">
              Participants ({participants}) exceed {selectedResource?.name} seating capacity (
              {selectedResource?.capacity}). Choose a larger resource or reduce participant count.
            </div>
          )}

          {/* Action Buttons */}
          <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="text-[11px] text-[#64748B]">
              {selectedResource && (
                <span>
                  Selected: <strong className="text-[#1E293B]">{selectedResource.name}</strong> ·
                  Capacity {selectedResource.capacity} · {selectedResource.location}
                </span>
              )}
            </div>

            {analysis?.hasConflict ? (
              <button
                type="button"
                disabled={
                  submitting ||
                  Boolean(analysis?.maintenanceBlocked) ||
                  Boolean(analysis?.capacityExceeded)
                }
                onClick={() => void handleSubmit(true)}
                className="px-4 py-2.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <ShieldAlert className="w-4 h-4" />
                {submitting ? 'Submitting...' : 'Submit for Conflict Review'}
              </button>
            ) : (
              <button
                type="button"
                disabled={
                  submitting ||
                  Boolean(analysis?.maintenanceBlocked) ||
                  Boolean(analysis?.capacityExceeded)
                }
                onClick={() => void handleSubmit(false)}
                className="px-4 py-2.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                {submitting ? 'Submitting...' : 'Submit Booking Request'}
              </button>
            )}
          </div>
        </div>

        {/* Right: Real-Time Availability & Smart Conflict Resolution Panel */}
        <div className="lg:col-span-5 space-y-4">
          {/* Conflict Status Card */}
          <div className="campusora-card rounded-xl p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-display font-bold text-sm text-[#172554]">
                <AlertTriangle
                  className={`w-4 h-4 ${
                    analysis?.hasConflict || analysis?.maintenanceBlocked
                      ? 'text-orange-600'
                      : 'text-[#0F9D8A]'
                  }`}
                />
                Conflict Check &amp; Suggestions
              </div>
              {checking && <span className="text-[11px] text-[#64748B]">Checking...</span>}
            </div>

            {analysis?.maintenanceBlocked && (
              <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-rose-900 font-medium">
                {analysis.requestedResource?.name} is currently under maintenance and cannot be
                booked. Please select an alternative resource below.
              </div>
            )}

            {!analysis?.hasConflict && !analysis?.maintenanceBlocked && (
              <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-emerald-900 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
                <div>
                  <div className="font-semibold">Time slot is available</div>
                  <div className="text-[11px] text-emerald-800 mt-0.5 tabular-nums">
                    No overlapping bookings found for {selectedResource?.name} on {bookingDate} (
                    {startTime}–{endTime}).
                  </div>
                </div>
              </div>
            )}

            {analysis?.hasConflict && (
              <div className="space-y-3">
                <div className="rounded-lg bg-orange-50 border border-orange-200 p-3 text-orange-950 space-y-1.5">
                  <div className="font-bold text-orange-900">
                    Scheduling Conflict Detected
                  </div>
                  {analysis.conflicts.map((c) => (
                    <div key={c.existingBookingId} className="tabular-nums">
                      Overlaps <strong>{c.conflictingDepartment}</strong> ({c.existingBookingCode},
                      Priority {c.existingPriorityLevel}) from{' '}
                      <span className="font-mono font-semibold">{c.existingTime}</span>.
                    </div>
                  ))}
                  {analysis.priorityEvaluation && (
                    <div className="text-[11px] text-orange-900 pt-1 border-t border-orange-200">
                      {analysis.priorityEvaluation.explanation} Existing confirmed bookings remain
                      protected unless overridden by an Administrator.
                    </div>
                  )}
                </div>

                {analysis.alternativeResources.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
                      Available Alternative Resources
                    </div>
                    <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                      {analysis.alternativeResources.map((alt) => (
                        <div
                          key={alt.id}
                          className="p-2.5 bg-white flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-[#1E293B] truncate">{alt.name}</div>
                            <div className="text-[11px] text-[#64748B] truncate tabular-nums">
                              {alt.categoryName} · Cap {alt.capacity} · {alt.location}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setResourceId(alt.id);
                              setCategoryId(0);
                            }}
                            className="px-2.5 py-1.5 rounded-md bg-[#2563EB] hover:bg-blue-700 text-white text-[11px] font-semibold cursor-pointer shrink-0"
                          >
                            Use Resource
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {analysis.alternativeTimeSlots.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
                      Available Time Slots on {bookingDate}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {analysis.alternativeTimeSlots.map((slot) => (
                        <button
                          key={`${slot.startTime}-${slot.endTime}`}
                          type="button"
                          onClick={() => {
                            setStartTime(slot.startTime);
                            setEndTime(slot.endTime);
                          }}
                          className="px-2.5 py-1.5 rounded-md bg-[#F8FAFC] border border-slate-300 hover:border-[#2563EB] text-[11px] font-mono font-semibold text-[#172554] cursor-pointer"
                        >
                          {slot.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Hourly Schedule Strip */}
          <div className="campusora-card rounded-xl p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-display font-bold text-sm text-[#172554]">
                <Clock className="w-4 h-4 text-[#0F9D8A]" />
                Day Availability Strip
              </div>
              <span className="font-mono text-[11px] text-[#64748B] flex items-center gap-1 tabular-nums">
                <CalendarDays className="w-3.5 h-3.5" />
                {bookingDate}
              </span>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {slotMatrix.map((cell) => {
                const styleMap = {
                  AVAILABLE: 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100',
                  APPROVED: 'bg-rose-50 border-rose-200 text-rose-800',
                  PENDING: 'bg-amber-50 border-amber-200 text-amber-800',
                  CONFLICT: 'bg-orange-50 border-orange-200 text-orange-800',
                  MAINTENANCE: 'bg-slate-100 border-slate-200 text-slate-500',
                  SELECTED: 'bg-[#2563EB] border-[#2563EB] text-white',
                }[cell.state];
                const nextHour = `${String(Number(cell.slotStart.slice(0, 2)) + 1).padStart(2, '0')}:00`;
                return (
                  <button
                    key={cell.slotStart}
                    type="button"
                    onClick={() => {
                      if (cell.state === 'AVAILABLE' || cell.state === 'SELECTED') {
                        setStartTime(cell.slotStart);
                        setEndTime(nextHour);
                      }
                    }}
                    className={`p-2 rounded-lg border text-center transition-colors cursor-pointer tabular-nums ${styleMap}`}
                  >
                    <div className="font-mono font-semibold text-xs">{cell.slotStart}</div>
                    <div className="text-[10px] font-medium truncate">
                      {cell.state === 'AVAILABLE'
                        ? 'Available'
                        : cell.state === 'APPROVED'
                          ? 'Booked'
                          : cell.state === 'PENDING'
                            ? 'Pending'
                            : cell.state === 'CONFLICT'
                              ? 'Conflict'
                              : cell.state === 'MAINTENANCE'
                                ? 'Maint.'
                                : 'Selected'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

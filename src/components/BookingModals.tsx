import React, { useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  MapPin,
  ShieldAlert,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  approveBooking,
  cancelBooking,
  checkBookingConflict,
  rejectBooking,
  requestReschedule,
} from '../lib/api';
import type { Booking, ConflictAnalysisResult, UserAccount } from '../types';
import { StatusLabel } from './StatusLabel';

export const BookingDetailModal: React.FC<{
  booking: Booking;
  user: UserAccount;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onOpenCancel: (booking: Booking) => void;
  onOpenReschedule: (booking: Booking) => void;
}> = ({ booking, user, onClose, onRefresh, onOpenCancel, onOpenReschedule }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [showRejectBox, setShowRejectBox] = useState(false);

  const canApprove =
    (user.role === 'ADMIN' || user.role === 'RESOURCE_MANAGER') &&
    (booking.status === 'PENDING' || booking.status === 'CONFLICT_HOLD');
  const canModify =
    (booking.status === 'CONFIRMED' || booking.status === 'PENDING') &&
    (user.role !== 'DEPARTMENT' || user.department_id === booking.department_id);

  const handleApprove = async () => {
    setBusy(true);
    setError(null);
    try {
      await approveBooking(booking.id);
      await onRefresh();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Approval failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async () => {
    setBusy(true);
    setError(null);
    try {
      await rejectBooking(booking.id, rejectReason || 'Declined by campus scheduling office.');
      await onRefresh();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Rejection failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white w-full max-w-2xl rounded-xl overflow-hidden shadow-xl border border-slate-200">
        <div className="px-6 py-4 bg-[#172554] text-white flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-mono text-teal-300 font-semibold">
              {booking.booking_code}
            </div>
            <h3 className="font-display font-bold text-base text-white">{booking.purpose}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {error && (
            <div className="rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-800">
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <StatusLabel status={booking.status} />
            <span className="text-xs font-medium text-[#334155]">
              Priority Level {booking.priority_level} · {booking.priority_name}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs bg-[#F8FAFC] rounded-lg p-4 border border-slate-200">
            <div>
              <div className="text-[#64748B] font-medium">Resource</div>
              <div className="font-semibold text-[#1E293B] mt-0.5">{booking.resource_name}</div>
              <div className="text-[11px] text-[#64748B] flex items-center gap-1 mt-0.5">
                <MapPin className="w-3 h-3 text-[#0F9D8A]" />
                {booking.resource_location}
              </div>
            </div>
            <div>
              <div className="text-[#64748B] font-medium">Department &amp; Coordinator</div>
              <div className="font-semibold text-[#1E293B] mt-0.5">{booking.department_name}</div>
              <div className="text-[11px] text-[#64748B] mt-0.5">
                Requested by {booking.requested_by_name}
              </div>
            </div>
            <div>
              <div className="text-[#64748B] font-medium">Date &amp; Time Window</div>
              <div className="font-mono font-semibold text-[#172554] mt-0.5 tabular-nums">
                {booking.booking_date}
              </div>
              <div className="font-mono text-[#334155] tabular-nums">
                {booking.start_time} – {booking.end_time}
              </div>
            </div>
            <div>
              <div className="text-[#64748B] font-medium">Expected Participants</div>
              <div className="font-semibold text-[#1E293B] mt-0.5 flex items-center gap-1.5 tabular-nums">
                <Users className="w-3.5 h-3.5 text-[#2563EB]" />
                {booking.participants} participants
              </div>
            </div>
            <div className="sm:col-span-2 pt-2 border-t border-slate-200 flex items-center justify-between">
              <span className="text-[#64748B]">Booking Verification Token</span>
              <span className="font-mono text-[11px] font-semibold text-[#172554]">
                {booking.qr_token}
              </span>
            </div>
            {booking.additional_requirements && (
              <div className="sm:col-span-2 pt-2 border-t border-slate-200">
                <div className="text-[#64748B] font-medium">Additional Requirements</div>
                <div className="text-[#1E293B] mt-0.5">{booking.additional_requirements}</div>
              </div>
            )}
            {booking.conflict_notes && (
              <div className="sm:col-span-2 pt-2 border-t border-slate-200">
                <div className="text-orange-800 font-semibold flex items-center gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5" />
                  Conflict / Decision Note
                </div>
                <div className="text-[#334155] mt-0.5">{booking.conflict_notes}</div>
              </div>
            )}
          </div>

          {showRejectBox && (
            <div className="space-y-2 p-3.5 rounded-lg bg-rose-50 border border-rose-200">
              <label className="block text-xs font-semibold text-rose-900">
                Reason for Rejection
              </label>
              <input
                type="text"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Enter reason for declining this booking request"
                className="w-full px-3 py-2 rounded-lg bg-white border border-rose-200 text-xs text-[#1E293B] focus:outline-none focus:border-rose-400"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowRejectBox(false)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-[#475569] hover:bg-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleReject()}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-xs font-semibold text-white cursor-pointer"
                >
                  Confirm Rejection
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="px-6 py-4 bg-[#F8FAFC] border-t border-slate-200 flex flex-wrap items-center justify-end gap-2">
          {canApprove && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleApprove()}
                className="px-3.5 py-2 rounded-lg bg-[#0F9D8A] hover:bg-[#0d8b7a] text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Approve Booking
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setShowRejectBox((v) => !v)}
                className="px-3.5 py-2 rounded-lg bg-rose-50 border border-rose-200 hover:bg-rose-100 text-xs font-semibold text-rose-800 flex items-center gap-1.5 cursor-pointer"
              >
                <XCircle className="w-3.5 h-3.5" />
                Reject
              </button>
            </>
          )}

          {canModify && (
            <>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenReschedule(booking);
                }}
                className="px-3.5 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
              >
                <CalendarClock className="w-3.5 h-3.5" />
                Request Reschedule
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCancel(booking);
                }}
                className="px-3.5 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-rose-700 cursor-pointer"
              >
                Cancel Booking
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-[#334155] cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export const CancelBookingModal: React.FC<{
  booking: Booking;
  onClose: () => void;
  onRefresh: () => Promise<void>;
}> = ({ booking, onClose, onRefresh }) => {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await cancelBooking(booking.id, reason.trim());
      await onRefresh();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Cancellation failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="bg-white w-full max-w-md rounded-xl overflow-hidden border border-slate-200 shadow-xl"
      >
        <div className="px-5 py-4 bg-[#172554] text-white flex items-center justify-between">
          <h3 className="font-display font-bold text-sm">
            Cancel Reservation ({booking.booking_code})
          </h3>
          <button type="button" onClick={onClose} className="text-slate-300 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-4 text-xs">
          <div className="rounded-lg bg-[#F8FAFC] p-3 border border-slate-200 space-y-1">
            <div className="font-semibold text-[#1E293B]">{booking.purpose}</div>
            <div className="text-[#475569] tabular-nums">
              {booking.resource_name} · {booking.booking_date} ({booking.start_time}–{booking.end_time})
            </div>
          </div>

          {error && (
            <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-rose-800">
              {error}
            </div>
          )}

          <div>
            <label className="block font-semibold text-[#334155] mb-1.5">
              Cancellation Reason *
            </label>
            <textarea
              required
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why this booking is being cancelled..."
              className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-slate-300 text-[#1E293B] focus:border-[#2563EB] focus:outline-none"
            />
          </div>
        </div>
        <div className="px-5 py-3.5 bg-[#F8FAFC] border-t border-slate-200 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-[#334155] cursor-pointer"
          >
            Keep Booking
          </button>
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-xs font-semibold text-white cursor-pointer"
          >
            {busy ? 'Cancelling...' : 'Confirm Cancellation'}
          </button>
        </div>
      </form>
    </div>
  );
};

export const RescheduleBookingModal: React.FC<{
  booking: Booking;
  onClose: () => void;
  onRefresh: () => Promise<void>;
}> = ({ booking, onClose, onRefresh }) => {
  const [newDate, setNewDate] = useState(booking.booking_date);
  const [newStartTime, setNewStartTime] = useState(booking.start_time);
  const [newEndTime, setNewEndTime] = useState(booking.end_time);
  const [reason, setReason] = useState('');
  const [analysis, setAnalysis] = useState<ConflictAnalysisResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCheck = async () => {
    setError(null);
    try {
      const res = await checkBookingConflict({
        resourceId: booking.resource_id,
        bookingDate: newDate,
        startTime: newStartTime,
        endTime: newEndTime,
        participants: booking.participants,
        priorityLevel: booking.priority_level,
        excludeBookingId: booking.id,
      });
      setAnalysis(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to check slot.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await requestReschedule(booking.id, {
        newDate,
        newStartTime,
        newEndTime,
        reason: reason.trim() || 'Schedule adjustment requested.',
      });
      await onRefresh();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Reschedule request failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="bg-white w-full max-w-lg rounded-xl overflow-hidden border border-slate-200 shadow-xl"
      >
        <div className="px-5 py-4 bg-[#172554] text-white flex items-center justify-between">
          <h3 className="font-display font-bold text-sm">
            Reschedule Reservation ({booking.booking_code})
          </h3>
          <button type="button" onClick={onClose} className="text-slate-300 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {error && (
            <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-rose-800">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-[#334155] mb-1">New Date</label>
              <input
                type="date"
                required
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-[#1E293B] tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">Start Time</label>
              <input
                type="time"
                required
                value={newStartTime}
                onChange={(e) => setNewStartTime(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-[#1E293B] tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#334155] mb-1">End Time</label>
              <input
                type="time"
                required
                value={newEndTime}
                onChange={(e) => setNewEndTime(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-[#1E293B] tabular-nums"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleCheck()}
            className="px-3 py-1.5 rounded-lg bg-[#F1F5F9] border border-slate-300 hover:bg-slate-200 text-[#172554] font-semibold cursor-pointer"
          >
            Check Target Slot Availability
          </button>

          {analysis && (
            <div
              className={`rounded-lg p-3 border ${
                analysis.hasConflict
                  ? 'bg-orange-50 border-orange-200 text-orange-900'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              {analysis.hasConflict ? (
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    Conflict with {analysis.conflicts[0]?.conflictingDepartment} (
                    {analysis.conflicts[0]?.existingTime}). Request will queue for Admin approval.
                  </div>
                </div>
              ) : (
                <div>No conflict detected — target slot is available.</div>
              )}
            </div>
          )}

          <div>
            <label className="block font-semibold text-[#334155] mb-1">Reason *</label>
            <textarea
              required
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why a new date or time is needed..."
              className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-[#1E293B]"
            />
          </div>
        </div>

        <div className="px-5 py-3.5 bg-[#F8FAFC] border-t border-slate-200 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-[#334155] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-xs font-semibold text-white cursor-pointer"
          >
            {busy ? 'Submitting...' : 'Submit Reschedule Request'}
          </button>
        </div>
      </form>
    </div>
  );
};

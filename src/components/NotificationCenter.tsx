import React, { useMemo, useState } from 'react';
import {
  Bell,
  CheckCheck,
  Search,
  UserCog,
  X,
} from 'lucide-react';
import {
  markAllNotificationsRead,
  markNotificationRead,
  updateUserProfile,
} from '../lib/api';
import type {
  Booking,
  NotificationItem,
  UserAccount,
  WorkspaceData,
} from '../types';
import { StatusLabel } from './StatusLabel';

export const NotificationDrawer: React.FC<{
  open: boolean;
  onClose: () => void;
  notifications: NotificationItem[];
  onRefresh: () => Promise<void>;
}> = ({ open, onClose, notifications, onRefresh }) => {
  if (!open) return null;

  const handleMarkRead = async (id: number) => {
    await markNotificationRead(id);
    await onRefresh();
  };

  const handleMarkAll = async () => {
    await markAllNotificationsRead();
    await onRefresh();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 flex justify-end">
      <div className="w-full max-w-md h-full bg-white border-l border-slate-200 flex flex-col shadow-xl">
        <div className="px-5 py-4 bg-[#172554] text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#0F9D8A]" />
            <h3 className="font-display font-bold text-sm">Notifications</h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleMarkAll()}
              className="px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-white flex items-center gap-1 cursor-pointer"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Mark All Read
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-200">
          {notifications.length === 0 ? (
            <div className="text-center py-12 text-xs text-[#64748B]">
              No notifications to display.
            </div>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                onClick={() => {
                  if (n.is_read === 0) void handleMarkRead(n.id);
                }}
                className={`p-4 transition-colors cursor-pointer ${
                  n.is_read === 0 ? 'bg-blue-50/60 hover:bg-blue-50' : 'bg-white hover:bg-[#F8FAFC]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="text-xs font-semibold text-[#1E293B]">{n.title}</div>
                  {n.is_read === 0 && (
                    <span className="text-[10px] font-semibold text-[#2563EB] shrink-0">
                      Unread
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#475569] mt-1">{n.message}</p>
                <div className="text-[11px] text-[#64748B] mt-1.5 tabular-nums">
                  {new Date(n.created_at).toLocaleString()}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export const ProfileModal: React.FC<{
  open: boolean;
  user: UserAccount;
  onClose: () => void;
  onUpdated: (user: UserAccount) => void;
}> = ({ open, user, onClose, onUpdated }) => {
  const [fullName, setFullName] = useState(user.full_name);
  const [avatarTitle, setAvatarTitle] = useState(user.avatar_title);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  if (!open) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await updateUserProfile({
        fullName,
        avatarTitle,
        currentPassword: newPassword ? currentPassword : undefined,
        newPassword: newPassword || undefined,
      });
      onUpdated(res.user);
      setMsg('Profile updated successfully.');
      setCurrentPassword('');
      setNewPassword('');
    } catch (error: unknown) {
      setErr(error instanceof Error ? error.message : 'Update failed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
      <form
        onSubmit={handleSave}
        className="bg-white w-full max-w-md rounded-xl overflow-hidden border border-slate-200 shadow-xl"
      >
        <div className="px-5 py-4 bg-[#172554] text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <UserCog className="w-4 h-4 text-[#0F9D8A]" />
            <h3 className="font-display font-bold text-sm">Profile Settings</h3>
          </div>
          <button type="button" onClick={onClose} className="text-slate-300 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3.5 text-xs">
          {msg && (
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-800">
              {msg}
            </div>
          )}
          {err && (
            <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-rose-800">
              {err}
            </div>
          )}
          <div>
            <label className="block font-semibold text-[#334155] mb-1">Full Name</label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-[#1E293B]"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#334155] mb-1">Title / Designation</label>
            <input
              type="text"
              value={avatarTitle}
              onChange={(e) => setAvatarTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-[#1E293B]"
            />
          </div>
          <div className="pt-2 border-t border-slate-200 space-y-2.5">
            <div className="font-semibold text-[#172554]">Change Password (Optional)</div>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Current password"
              className="w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-[#1E293B]"
            />
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (min 6 chars)"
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
            Close
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-xs font-semibold text-white cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </form>
    </div>
  );
};

export const GlobalSearchModal: React.FC<{
  open: boolean;
  onClose: () => void;
  workspace: WorkspaceData;
  initialQuery?: string;
  onSelectBooking: (booking: Booking) => void;
}> = ({ open, onClose, workspace, initialQuery = '', onSelectBooking }) => {
  const [query, setQuery] = useState(initialQuery);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchedBookings = workspace.bookings
      .filter(
        (b) =>
          !q ||
          b.purpose.toLowerCase().includes(q) ||
          b.booking_code.toLowerCase().includes(q) ||
          b.resource_name.toLowerCase().includes(q) ||
          b.department_name.toLowerCase().includes(q)
      )
      .slice(0, 6);
    const matchedResources = workspace.resources
      .filter(
        (r) =>
          !q ||
          r.name.toLowerCase().includes(q) ||
          r.category_name.toLowerCase().includes(q) ||
          r.location.toLowerCase().includes(q)
      )
      .slice(0, 6);
    return { matchedBookings, matchedResources };
  }, [query, workspace]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-start justify-center p-4 pt-16">
      <div className="bg-white w-full max-w-2xl rounded-xl overflow-hidden border border-slate-200 shadow-xl">
        <div className="px-4 py-3 bg-[#F8FAFC] border-b border-slate-200 flex items-center gap-3">
          <Search className="w-4 h-4 text-[#64748B]" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search bookings, resources, or departments..."
            className="flex-1 bg-transparent text-sm text-[#1E293B] placeholder:text-slate-400 focus:outline-none"
          />
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-[#1E293B] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 max-h-[65vh] overflow-y-auto space-y-4 text-xs">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] mb-2">
              Reservations ({results.matchedBookings.length})
            </div>
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
              {results.matchedBookings.length === 0 ? (
                <div className="p-4 text-center text-[#64748B]">No matching reservations.</div>
              ) : (
                results.matchedBookings.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => {
                      onSelectBooking(b);
                      onClose();
                    }}
                    className="w-full text-left p-3 bg-white hover:bg-[#F8FAFC] flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#1E293B] truncate">
                        {b.purpose}{' '}
                        <span className="font-mono text-[#2563EB] text-[11px]">({b.booking_code})</span>
                      </div>
                      <div className="text-[#64748B] truncate tabular-nums">
                        {b.resource_name} · {b.department_name} · {b.booking_date} {b.start_time}–{b.end_time}
                      </div>
                    </div>
                    <StatusLabel status={b.status} compact />
                  </button>
                ))
              )}
            </div>
          </div>

          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] mb-2">
              Campus Resources ({results.matchedResources.length})
            </div>
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
              {results.matchedResources.map((r) => (
                <div
                  key={r.id}
                  className="p-3 bg-white flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[#1E293B] truncate">{r.name}</div>
                    <div className="text-[11px] text-[#64748B] truncate tabular-nums">
                      {r.category_name} · Capacity {r.capacity} · {r.location}
                    </div>
                  </div>
                  <StatusLabel status={r.status} compact />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

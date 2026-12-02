import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Wrench,
  XCircle,
} from 'lucide-react';

interface StatusLabelProps {
  status: string;
  compact?: boolean;
}

const STATUS_MAP: Record<
  string,
  {
    label: string;
    bg: string;
    text: string;
    border: string;
    Icon: React.ComponentType<{ className?: string }>;
  }
> = {
  // Exact Section 8 Booking Statuses
  PENDING: {
    label: 'Pending',
    bg: 'bg-amber-50',
    text: 'text-amber-800',
    border: 'border-amber-200',
    Icon: Clock3,
  },
  CONFIRMED: {
    label: 'Approved',
    bg: 'bg-emerald-50',
    text: 'text-emerald-800',
    border: 'border-emerald-200',
    Icon: CheckCircle2,
  },
  APPROVED: {
    label: 'Approved',
    bg: 'bg-emerald-50',
    text: 'text-emerald-800',
    border: 'border-emerald-200',
    Icon: CheckCircle2,
  },
  REJECTED: {
    label: 'Rejected',
    bg: 'bg-rose-50',
    text: 'text-rose-800',
    border: 'border-rose-200',
    Icon: XCircle,
  },
  CANCELLED: {
    label: 'Cancelled',
    bg: 'bg-slate-100',
    text: 'text-slate-600',
    border: 'border-slate-200',
    Icon: XCircle,
  },
  CONFLICT_HOLD: {
    label: 'Conflict',
    bg: 'bg-orange-50',
    text: 'text-orange-800',
    border: 'border-orange-200',
    Icon: AlertTriangle,
  },

  // Resource, Maintenance & Equipment Statuses
  AVAILABLE: {
    label: 'Available',
    bg: 'bg-emerald-50',
    text: 'text-emerald-800',
    border: 'border-emerald-200',
    Icon: CheckCircle2,
  },
  MAINTENANCE: {
    label: 'Maintenance',
    bg: 'bg-rose-50',
    text: 'text-rose-800',
    border: 'border-rose-200',
    Icon: Wrench,
  },
  SCHEDULED: {
    label: 'Scheduled',
    bg: 'bg-blue-50',
    text: 'text-blue-800',
    border: 'border-blue-200',
    Icon: Wrench,
  },
  IN_PROGRESS: {
    label: 'In Progress',
    bg: 'bg-amber-50',
    text: 'text-amber-800',
    border: 'border-amber-200',
    Icon: Wrench,
  },
  COMPLETED: {
    label: 'Completed',
    bg: 'bg-emerald-50',
    text: 'text-emerald-800',
    border: 'border-emerald-200',
    Icon: CheckCircle2,
  },
  OPTIMAL: {
    label: 'Optimal',
    bg: 'bg-emerald-50',
    text: 'text-emerald-800',
    border: 'border-emerald-200',
    Icon: CheckCircle2,
  },
  FAIR: {
    label: 'Fair',
    bg: 'bg-amber-50',
    text: 'text-amber-800',
    border: 'border-amber-200',
    Icon: AlertTriangle,
  },
  SERVICE_DUE: {
    label: 'Service Due',
    bg: 'bg-rose-50',
    text: 'text-rose-800',
    border: 'border-rose-200',
    Icon: Wrench,
  },
};

export const StatusLabel: React.FC<StatusLabelProps> = ({ status, compact = false }) => {
  const cfg = STATUS_MAP[status] ?? {
    label: status.replace(/_/g, ' '),
    bg: 'bg-slate-100',
    text: 'text-slate-700',
    border: 'border-slate-200',
    Icon: Clock3,
  };
  const Icon = cfg.Icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border font-semibold whitespace-nowrap tabular-nums ${cfg.bg} ${cfg.text} ${cfg.border} ${
        compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
      }`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{cfg.label}</span>
    </span>
  );
};

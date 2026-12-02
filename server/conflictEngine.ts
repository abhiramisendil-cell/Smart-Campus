import type { Database } from 'sql.js';
import { queryAll, queryOne } from './db.ts';

export interface ConflictDetail {
  existingBookingId: number;
  existingBookingCode: string;
  conflictingDepartmentId: number;
  conflictingDepartment: string;
  existingTime: string;
  requestedTime: string;
  overlapStart: string;
  overlapEnd: string;
  existingStatus: string;
  existingPurpose: string;
  existingPriorityLevel: number;
  existingPriorityName: string;
  existingCreatedAt: string;
}

export interface PriorityEvaluation {
  incomingPriorityLevel: number;
  incomingPriorityName: string;
  winner: 'INCOMING' | 'EXISTING' | 'TIE_EXISTING_CONFIRMED';
  requiresAdminOverride: boolean;
  canAutoQueuePriorityEscalation: boolean;
  explanation: string;
}

export interface AlternativeResource {
  id: number;
  name: string;
  categoryName: string;
  capacity: number;
  location: string;
  building: string;
  floor: string;
  matchReason: string;
}

export interface AlternativeTimeSlot {
  date: string;
  startTime: string;
  endTime: string;
  label: string;
}

export interface ConflictAnalysisResult {
  hasConflict: boolean;
  maintenanceBlocked: boolean;
  capacityExceeded: boolean;
  requestedResource: {
    id: number;
    name: string;
    categoryId: number;
    categoryName: string;
    capacity: number;
    location: string;
    status: string;
  } | null;
  conflicts: ConflictDetail[];
  priorityEvaluation: PriorityEvaluation | null;
  alternativeResources: AlternativeResource[];
  alternativeTimeSlots: AlternativeTimeSlot[];
}

export function timeToMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

export function minutesToTime(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function timesOverlap(s1: string, e1: string, s2: string, e2: string): boolean {
  return timeToMinutes(s1) < timeToMinutes(e2) && timeToMinutes(s2) < timeToMinutes(e1);
}

function addDays(dateStr: string, offset: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + offset);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export function analyzeBookingConflict(
  db: Database,
  params: {
    resourceId: number;
    bookingDate: string;
    startTime: string;
    endTime: string;
    participants: number;
    priorityLevel: number;
    excludeBookingId?: number;
  }
): ConflictAnalysisResult {
  const resource = queryOne<{
    id: number;
    name: string;
    category_id: number;
    category_name: string;
    capacity: number;
    location: string;
    status: string;
  }>(
    db,
    `SELECT r.id, r.name, r.category_id, rc.name AS category_name, r.capacity, r.location, r.status
     FROM resources r
     JOIN categories rc ON rc.id = r.category_id
     WHERE r.id = ?`,
    [params.resourceId]
  );

  if (!resource) {
    return {
      hasConflict: false,
      maintenanceBlocked: false,
      capacityExceeded: false,
      requestedResource: null,
      conflicts: [],
      priorityEvaluation: null,
      alternativeResources: [],
      alternativeTimeSlots: [],
    };
  }

  const maintenanceBlocked = resource.status === 'MAINTENANCE';
  const capacityExceeded = params.participants > resource.capacity;

  const existingRows = queryAll<{
    id: number;
    booking_code: string;
    department_id: number;
    department_name: string;
    start_time: string;
    end_time: string;
    status: string;
    purpose: string;
    priority_level: number;
    priority_name: string;
    created_at: string;
  }>(
    db,
    `SELECT b.id, b.booking_code, b.department_id, d.name AS department_name,
            b.start_time, b.end_time, b.status, b.purpose, b.priority_level,
            bp.name AS priority_name, b.created_at
     FROM bookings b
     JOIN departments d ON d.id = b.department_id
     JOIN booking_priorities bp ON bp.level = b.priority_level
     WHERE b.resource_id = ?
       AND b.booking_date = ?
       AND b.status IN ('CONFIRMED', 'PENDING', 'CONFLICT_HOLD')
     ORDER BY b.start_time ASC`,
    [params.resourceId, params.bookingDate]
  );

  const conflicts: ConflictDetail[] = [];
  for (const row of existingRows) {
    if (params.excludeBookingId && row.id === params.excludeBookingId) {
      continue;
    }
    if (timesOverlap(params.startTime, params.endTime, row.start_time, row.end_time)) {
      const overlapStartMin = Math.max(timeToMinutes(params.startTime), timeToMinutes(row.start_time));
      const overlapEndMin = Math.min(timeToMinutes(params.endTime), timeToMinutes(row.end_time));
      conflicts.push({
        existingBookingId: row.id,
        existingBookingCode: row.booking_code,
        conflictingDepartmentId: row.department_id,
        conflictingDepartment: row.department_name,
        existingTime: `${row.start_time} – ${row.end_time}`,
        requestedTime: `${params.startTime} – ${params.endTime}`,
        overlapStart: minutesToTime(overlapStartMin),
        overlapEnd: minutesToTime(overlapEndMin),
        existingStatus: row.status,
        existingPurpose: row.purpose,
        existingPriorityLevel: row.priority_level,
        existingPriorityName: row.priority_name,
        existingCreatedAt: row.created_at,
      });
    }
  }

  const incomingPriorityRow = queryOne<{ level: number; name: string }>(
    db,
    `SELECT level, name FROM booking_priorities WHERE level = ?`,
    [params.priorityLevel]
  );
  const incomingPriorityName = incomingPriorityRow?.name ?? `Priority ${params.priorityLevel}`;

  let priorityEvaluation: PriorityEvaluation | null = null;
  if (conflicts.length > 0) {
    // Compare against the highest-priority / confirmed conflicting reservation
    const primary = [...conflicts].sort((a, b) => {
      if (a.existingStatus === 'CONFIRMED' && b.existingStatus !== 'CONFIRMED') return -1;
      if (b.existingStatus === 'CONFIRMED' && a.existingStatus !== 'CONFIRMED') return 1;
      return a.existingPriorityLevel - b.existingPriorityLevel;
    })[0];

    const hasConfirmedConflict = conflicts.some((c) => c.existingStatus === 'CONFIRMED');

    if (params.priorityLevel < primary.existingPriorityLevel) {
      priorityEvaluation = {
        incomingPriorityLevel: params.priorityLevel,
        incomingPriorityName,
        winner: 'INCOMING',
        requiresAdminOverride: hasConfirmedConflict,
        canAutoQueuePriorityEscalation: true,
        explanation: hasConfirmedConflict
          ? `Your request (Priority ${params.priorityLevel}: ${incomingPriorityName}) holds higher institutional priority than ${primary.conflictingDepartment}'s confirmed reservation (Priority ${primary.existingPriorityLevel}: ${primary.existingPriorityName}). Per Fairness Rules, existing confirmed bookings are never automatically cancelled—this request can be escalated for Authorized Administrator Override while notifying ${primary.conflictingDepartment} with alternative venues.`
          : `Your request (Priority ${params.priorityLevel}: ${incomingPriorityName}) outranks the pending reservation from ${primary.conflictingDepartment} (Priority ${primary.existingPriorityLevel}: ${primary.existingPriorityName}). Smart Priority Engine recommends approving your request and offering alternative slots to ${primary.conflictingDepartment}.`,
      };
    } else if (params.priorityLevel === primary.existingPriorityLevel) {
      priorityEvaluation = {
        incomingPriorityLevel: params.priorityLevel,
        incomingPriorityName,
        winner: 'TIE_EXISTING_CONFIRMED',
        requiresAdminOverride: hasConfirmedConflict,
        canAutoQueuePriorityEscalation: false,
        explanation: `Equal institutional priority (Priority ${params.priorityLevel}: ${incomingPriorityName}). Per Fairness Rules, ties are resolved by earlier submission timestamp and existing confirmation status—${primary.conflictingDepartment} (${primary.existingBookingCode}) retains precedence. Please select an alternative resource or time slot below.`,
      };
    } else {
      priorityEvaluation = {
        incomingPriorityLevel: params.priorityLevel,
        incomingPriorityName,
        winner: 'EXISTING',
        requiresAdminOverride: false,
        canAutoQueuePriorityEscalation: false,
        explanation: `${primary.conflictingDepartment}'s existing reservation (${primary.existingBookingCode}, Priority ${primary.existingPriorityLevel}: ${primary.existingPriorityName}) outranks your request (Priority ${params.priorityLevel}: ${incomingPriorityName}). Please select one of the conflict-free alternative resources or time slots suggested below.`,
      };
    }
  }

  const needAlternatives = maintenanceBlocked || capacityExceeded || conflicts.length > 0;
  const alternativeResources: AlternativeResource[] = [];
  const alternativeTimeSlots: AlternativeTimeSlot[] = [];

  if (needAlternatives) {
    // 1. Find available alternative resources on the same date & time
    const candidates = queryAll<{
      id: number;
      name: string;
      category_id: number;
      category_name: string;
      capacity: number;
      location: string;
      building: string;
      floor: string;
      status: string;
    }>(
      db,
      `SELECT r.id, r.name, r.category_id, rc.name AS category_name, r.capacity, r.location, r.building, r.floor, r.status
       FROM resources r
       JOIN categories rc ON rc.id = r.category_id
       WHERE r.id != ? AND r.status = 'AVAILABLE'
       ORDER BY (CASE WHEN r.category_id = ? THEN 0 ELSE 1 END), r.capacity DESC`,
      [params.resourceId, resource.category_id]
    );

    for (const cand of candidates) {
      if (cand.capacity < params.participants && resource.capacity > 1) {
        continue;
      }
      const candBookings = queryAll<{ start_time: string; end_time: string }>(
        db,
        `SELECT start_time, end_time FROM bookings
         WHERE resource_id = ? AND booking_date = ? AND status IN ('CONFIRMED', 'PENDING', 'CONFLICT_HOLD')`,
        [cand.id, params.bookingDate]
      );
      const busy = candBookings.some((b) =>
        timesOverlap(params.startTime, params.endTime, b.start_time, b.end_time)
      );
      if (!busy) {
        alternativeResources.push({
          id: cand.id,
          name: cand.name,
          categoryName: cand.category_name,
          capacity: cand.capacity,
          location: cand.location,
          building: cand.building,
          floor: cand.floor,
          matchReason:
            cand.category_id === resource.category_id
              ? `Same category (${cand.category_name}) · Free at ${params.startTime}–${params.endTime}`
              : `Compatible venue (${cand.category_name}) · Fits ${params.participants} participants`,
        });
      }
    }

    // 2. Find alternative time slots on the requested resource (same day + next 2 days) if not under maintenance
    if (!maintenanceBlocked && !capacityExceeded) {
      const durationMins = Math.max(30, timeToMinutes(params.endTime) - timeToMinutes(params.startTime));
      const candidateDays = [params.bookingDate, addDays(params.bookingDate, 1), addDays(params.bookingDate, 2)];

      for (const day of candidateDays) {
        const dayBookings = queryAll<{ start_time: string; end_time: string }>(
          db,
          `SELECT start_time, end_time FROM bookings
           WHERE resource_id = ? AND booking_date = ? AND status IN ('CONFIRMED', 'PENDING', 'CONFLICT_HOLD')
           ORDER BY start_time ASC`,
          [params.resourceId, day]
        );

        for (let m = 8 * 60; m + durationMins <= 20 * 60; m += 60) {
          const slotStart = minutesToTime(m);
          const slotEnd = minutesToTime(m + durationMins);
          if (day === params.bookingDate && slotStart === params.startTime) {
            continue;
          }
          const overlaps = dayBookings.some((b) => timesOverlap(slotStart, slotEnd, b.start_time, b.end_time));
          if (!overlaps) {
            alternativeTimeSlots.push({
              date: day,
              startTime: slotStart,
              endTime: slotEnd,
              label: `${day === params.bookingDate ? 'Today / Selected Date' : day} · ${slotStart} – ${slotEnd}`,
            });
            if (alternativeTimeSlots.length >= 6) {
              break;
            }
          }
        }
        if (alternativeTimeSlots.length >= 6) {
          break;
        }
      }
    }
  }

  return {
    hasConflict: conflicts.length > 0,
    maintenanceBlocked,
    capacityExceeded,
    requestedResource: {
      id: resource.id,
      name: resource.name,
      categoryId: resource.category_id,
      categoryName: resource.category_name,
      capacity: resource.capacity,
      location: resource.location,
      status: resource.status,
    },
    conflicts,
    priorityEvaluation,
    alternativeResources,
    alternativeTimeSlots,
  };
}

export type UserRole = 'ADMIN' | 'DEPARTMENT' | 'RESOURCE_MANAGER';

export type BookingStatus = 'PENDING' | 'CONFIRMED' | 'REJECTED' | 'CANCELLED' | 'CONFLICT_HOLD';

export interface UserAccount {
  id: number;
  full_name: string;
  email: string;
  role: UserRole;
  department_id: number | null;
  department_name: string | null;
  avatar_title: string;
  created_at?: string;
}

export interface Department {
  id: number;
  name: string;
  code: string;
  head_name: string;
  contact_email: string;
  building: string;
  active_status: number;
  created_at: string;
}

export interface ResourceCategory {
  id: number;
  name: string;
  description: string;
  icon_key: string;
}

export interface Resource {
  id: number;
  name: string;
  category_id: number;
  category_name: string;
  capacity: number;
  location: string;
  building: string;
  floor: string;
  map_x: number;
  map_y: number;
  status: 'AVAILABLE' | 'MAINTENANCE';
  manager_user_id: number | null;
  manager_name: string | null;
  equipment_notes: string;
  image_url: string;
  created_at: string;
}

export interface BookingPriority {
  id: number;
  level: number;
  name: string;
  description: string;
  auto_escalate: number;
  override_requires_admin: number;
}

export interface Booking {
  id: number;
  booking_code: string;
  resource_id: number;
  resource_name: string;
  category_name: string;
  resource_location: string;
  department_id: number;
  department_name: string;
  department_code: string;
  requested_by_user_id: number;
  requested_by_name: string;
  booking_date: string;
  start_time: string;
  end_time: string;
  participants: number;
  purpose: string;
  priority_level: number;
  priority_name: string;
  additional_requirements: string;
  bundle_group_id: string | null;
  is_shared: number;
  status: BookingStatus;
  conflict_notes: string;
  qr_token: string;
  created_at: string;
  updated_at: string;
}

export interface ConflictRecord {
  id: number;
  incoming_booking_id: number;
  existing_booking_id: number;
  resource_id: number;
  booking_date: string;
  overlap_start: string;
  overlap_end: string;
  incoming_priority: number;
  existing_priority: number;
  recommended_winner_booking_id: number | null;
  resolution_action: string;
  explanation: string;
  resolved_by_user_id: number | null;
  resolved_at: string | null;
  created_at: string;
  incoming_booking_code: string;
  incoming_purpose: string;
  incoming_start_time: string;
  incoming_end_time: string;
  incoming_status: string;
  incoming_department: string;
  existing_booking_code: string;
  existing_purpose: string;
  existing_start_time: string;
  existing_end_time: string;
  existing_status: string;
  existing_department: string;
  resource_name: string;
  resource_location: string;
  resolved_by_name: string | null;
}

export interface ReschedulingRequest {
  id: number;
  booking_id: number;
  booking_code: string;
  resource_id: number;
  resource_name: string;
  department_id: number;
  department_name: string;
  purpose: string;
  requested_by_user_id: number;
  requested_by_name: string;
  original_date: string;
  original_start_time: string;
  original_end_time: string;
  new_date: string;
  new_start_time: string;
  new_end_time: string;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  conflict_detected: number;
  created_at: string;
  reviewed_at: string | null;
}

export interface CancellationRecord {
  id: number;
  booking_id: number;
  booking_code: string;
  booking_date: string;
  start_time: string;
  end_time: string;
  resource_name: string;
  department_name: string;
  cancelled_by_name: string;
  reason: string;
  cancelled_at: string;
}

export interface NotificationItem {
  id: number;
  recipient_user_id: number | null;
  recipient_department_id: number | null;
  recipient_role: string | null;
  type: string;
  title: string;
  message: string;
  related_booking_id: number | null;
  is_read: number;
  created_at: string;
}

export interface UtilizationEntry {
  id: number;
  resource_id: number;
  resource_name: string;
  category_name: string;
  capacity: number;
  resource_status: string;
  period_date: string;
  booked_hours: number;
  available_hours: number;
  utilization_pct: number;
  booking_count: number;
}

export interface MaintenanceRecord {
  id: number;
  resource_id: number;
  resource_name: string;
  resource_location: string;
  title: string;
  description: string;
  start_date: string;
  end_date: string;
  technician: string;
  status: 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED';
  created_at: string;
}

export interface EquipmentItem {
  id: number;
  name: string;
  asset_tag: string;
  resource_id: number | null;
  resource_name: string | null;
  category: string;
  condition_status: 'OPTIMAL' | 'FAIR' | 'SERVICE_DUE';
  handover_status: 'IN_STORAGE' | 'CHECKED_OUT' | 'RETURNED';
  assigned_to_department_id: number | null;
  assigned_department_name: string | null;
  last_checked_at: string;
}

export interface QrCheckinRecord {
  id: number;
  booking_id: number;
  booking_code: string;
  purpose: string;
  booking_date: string;
  start_time: string;
  end_time: string;
  resource_name: string;
  department_name: string;
  qr_token: string;
  checked_in_at: string;
  verified_by_name: string | null;
  notes: string;
}

export interface WaitlistEntry {
  id: number;
  resource_id: number;
  resource_name: string;
  department_id: number;
  department_name: string;
  requested_by_name: string;
  booking_date: string;
  start_time: string;
  end_time: string;
  participants: number;
  purpose: string;
  priority_level: number;
  status: 'WAITING' | 'NOTIFIED' | 'PROMOTED' | 'CANCELLED';
  created_at: string;
}

export interface ResourceSwapRecord {
  id: number;
  proposing_booking_id: number;
  target_booking_id: number;
  proposing_booking_code: string;
  proposing_resource_name: string;
  proposing_department_name: string;
  proposing_date: string;
  proposing_start_time: string;
  proposing_end_time: string;
  target_booking_code: string;
  target_resource_name: string;
  target_department_name: string;
  target_date: string;
  target_start_time: string;
  target_end_time: string;
  proposed_by_name: string;
  reason: string;
  status: 'PENDING' | 'COMPLETED' | 'DECLINED';
  created_at: string;
}

export interface AuditLogRecord {
  id: number;
  user_id: number | null;
  user_name: string | null;
  user_email: string | null;
  user_role: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  details: string;
  created_at: string;
}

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

export interface WorkspaceData {
  departments: Department[];
  categories: ResourceCategory[];
  resources: Resource[];
  priorities: BookingPriority[];
  bookings: Booking[];
  conflictRecords: ConflictRecord[];
  reschedulingRequests: ReschedulingRequest[];
  cancellationHistory: CancellationRecord[];
  notifications: NotificationItem[];
  utilization: UtilizationEntry[];
  maintenance: MaintenanceRecord[];
  equipment: EquipmentItem[];
  qrCheckins: QrCheckinRecord[];
  waitlist: WaitlistEntry[];
  resourceSwaps: ResourceSwapRecord[];
  auditLogs: AuditLogRecord[];
  users: UserAccount[];
}

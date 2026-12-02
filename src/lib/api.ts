import type { ConflictAnalysisResult, UserAccount, WorkspaceData } from '../types';

let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (inMemoryToken) {
    headers.Authorization = `Bearer ${inMemoryToken}`;
  }
  const response = await fetch(url, { ...options, headers });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) {
    const err = new Error(data.error || `Request failed (${response.status})`) as Error & {
      status?: number;
      payload?: unknown;
    };
    err.status = response.status;
    err.payload = data;
    throw err;
  }
  return data;
}

export interface AuthStatusResponse {
  setupRequired: boolean;
  envPasscodeActive: boolean;
  accounts: UserAccount[];
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  return request<AuthStatusResponse>('/api/auth/status');
}

export async function loginAccount(
  email: string,
  password: string
): Promise<{ token: string; user: UserAccount }> {
  const data = await request<{ token: string; user: UserAccount }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  setAuthToken(data.token);
  return data;
}

export async function registerAccount(payload: {
  fullName: string;
  email: string;
  password: string;
  departmentId: number;
}): Promise<{ token: string; user: UserAccount }> {
  const data = await request<{ token: string; user: UserAccount }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setAuthToken(data.token);
  return data;
}

export async function requestPasswordReset(
  email: string
): Promise<{ ok: boolean; message: string; previewResetCode?: string }> {
  return request('/api/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export async function resetPasswordWithCode(payload: {
  email: string;
  code: string;
  newPassword: string;
}): Promise<{ ok: boolean; message: string }> {
  return request('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateUserProfile(payload: {
  fullName?: string;
  avatarTitle?: string;
  currentPassword?: string;
  newPassword?: string;
}): Promise<{ user: UserAccount }> {
  return request('/api/auth/profile', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function fetchBootstrap(): Promise<WorkspaceData> {
  return request<WorkspaceData>('/api/bootstrap');
}

export async function checkBookingConflict(payload: {
  resourceId: number;
  bookingDate: string;
  startTime: string;
  endTime: string;
  participants: number;
  priorityLevel: number;
  excludeBookingId?: number;
}): Promise<ConflictAnalysisResult> {
  return request<ConflictAnalysisResult>('/api/bookings/check-conflict', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function createBooking(payload: {
  resourceId: number;
  departmentId?: number;
  bookingDate: string;
  startTime: string;
  endTime: string;
  participants: number;
  purpose: string;
  priorityLevel: number;
  additionalRequirements?: string;
  escalateConflict?: boolean;
  isShared?: boolean;
}): Promise<{ booking: unknown; analysis: ConflictAnalysisResult }> {
  return request('/api/bookings', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function createMultiResourceBooking(payload: {
  resourceIds: number[];
  departmentId?: number;
  bookingDate: string;
  startTime: string;
  endTime: string;
  participants: number;
  purpose: string;
  priorityLevel: number;
  additionalRequirements?: string;
}): Promise<{ ok: boolean; bundleGroupId: string }> {
  return request('/api/bookings/multi', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function approveBooking(bookingId: number): Promise<{ ok: boolean }> {
  return request(`/api/bookings/${bookingId}/approve`, { method: 'POST' });
}

export async function rejectBooking(bookingId: number, reason: string): Promise<{ ok: boolean }> {
  return request(`/api/bookings/${bookingId}/reject`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export async function cancelBooking(bookingId: number, reason: string): Promise<{ ok: boolean }> {
  return request(`/api/bookings/${bookingId}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export async function toggleBookingShared(bookingId: number, isShared: boolean): Promise<void> {
  await request(`/api/bookings/${bookingId}/share`, {
    method: 'PATCH',
    body: JSON.stringify({ isShared }),
  });
}

export async function requestReschedule(
  bookingId: number,
  payload: { newDate: string; newStartTime: string; newEndTime: string; reason: string }
): Promise<{ ok: boolean; analysis: ConflictAnalysisResult }> {
  return request(`/api/bookings/${bookingId}/reschedule`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function approveReschedule(requestId: number): Promise<{ ok: boolean }> {
  return request(`/api/rescheduling/${requestId}/approve`, { method: 'POST' });
}

export async function rejectReschedule(requestId: number): Promise<{ ok: boolean }> {
  return request(`/api/rescheduling/${requestId}/reject`, { method: 'POST' });
}

export async function overrideConflict(conflictId: number, note: string): Promise<{ ok: boolean }> {
  return request(`/api/conflicts/${conflictId}/override`, {
    method: 'POST',
    body: JSON.stringify({ note }),
  });
}

export async function dismissConflict(conflictId: number): Promise<{ ok: boolean }> {
  return request(`/api/conflicts/${conflictId}/dismiss`, { method: 'POST' });
}

export async function proposeSwap(payload: {
  proposingBookingId: number;
  targetBookingId: number;
  reason: string;
}): Promise<{ ok: boolean }> {
  return request('/api/swaps', { method: 'POST', body: JSON.stringify(payload) });
}

export async function acceptSwap(swapId: number): Promise<{ ok: boolean }> {
  return request(`/api/swaps/${swapId}/accept`, { method: 'POST' });
}

export async function declineSwap(swapId: number): Promise<{ ok: boolean }> {
  return request(`/api/swaps/${swapId}/decline`, { method: 'POST' });
}

export async function joinWaitlist(payload: {
  resourceId: number;
  bookingDate: string;
  startTime: string;
  endTime: string;
  participants: number;
  purpose: string;
  priorityLevel: number;
  departmentId?: number;
}): Promise<{ ok: boolean }> {
  return request('/api/waitlist', { method: 'POST', body: JSON.stringify(payload) });
}

export async function promoteWaitlist(waitlistId: number): Promise<{ ok: boolean; bookingCode: string }> {
  return request(`/api/waitlist/${waitlistId}/promote`, { method: 'POST' });
}

export async function verifyQrPass(qrToken: string, notes?: string): Promise<{ ok: boolean; bookingCode: string }> {
  return request('/api/qr/verify', { method: 'POST', body: JSON.stringify({ qrToken, notes }) });
}

export async function addEquipment(payload: {
  name: string;
  assetTag: string;
  resourceId?: number | null;
  category: string;
}): Promise<{ ok: boolean }> {
  return request('/api/equipment', { method: 'POST', body: JSON.stringify(payload) });
}

export async function updateEquipment(
  id: number,
  payload: { conditionStatus?: string; handoverStatus?: string; assignedToDepartmentId?: number | null }
): Promise<{ ok: boolean }> {
  return request(`/api/equipment/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
}

export async function addMaintenance(payload: {
  resourceId: number;
  title: string;
  description: string;
  startDate: string;
  endDate: string;
  technician: string;
}): Promise<{ ok: boolean }> {
  return request('/api/maintenance', { method: 'POST', body: JSON.stringify(payload) });
}

export async function updateMaintenance(
  id: number,
  status: 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED'
): Promise<{ ok: boolean }> {
  return request(`/api/maintenance/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) });
}

export async function createResource(payload: {
  name: string;
  categoryId: number;
  capacity: number;
  location: string;
  building: string;
  floor: string;
  status: 'AVAILABLE' | 'MAINTENANCE';
  equipmentNotes: string;
}): Promise<{ resource: unknown }> {
  return request('/api/resources', { method: 'POST', body: JSON.stringify(payload) });
}

export async function updateResource(
  resourceId: number,
  payload: Partial<{
    name: string;
    categoryId: number;
    capacity: number;
    location: string;
    building: string;
    floor: string;
    status: 'AVAILABLE' | 'MAINTENANCE';
    equipmentNotes: string;
  }>
): Promise<{ resource: unknown }> {
  return request(`/api/resources/${resourceId}`, { method: 'PATCH', body: JSON.stringify(payload) });
}

export async function deleteResource(resourceId: number): Promise<{ ok: boolean }> {
  return request(`/api/resources/${resourceId}`, { method: 'DELETE' });
}

export async function createDepartment(payload: {
  name: string;
  code: string;
  headName: string;
  contactEmail: string;
  building: string;
}): Promise<{ department: unknown }> {
  return request('/api/departments', { method: 'POST', body: JSON.stringify(payload) });
}

export async function updateDepartment(
  departmentId: number,
  payload: Partial<{
    name: string;
    code: string;
    headName: string;
    contactEmail: string;
    building: string;
    activeStatus: number;
  }>
): Promise<{ department: unknown }> {
  return request(`/api/departments/${departmentId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function createUserAccount(payload: {
  fullName: string;
  email: string;
  password: string;
  role: 'ADMIN' | 'DEPARTMENT' | 'RESOURCE_MANAGER';
  departmentId?: number | null;
  avatarTitle?: string;
}): Promise<{ user: UserAccount }> {
  return request('/api/users', { method: 'POST', body: JSON.stringify(payload) });
}

export async function updatePriorityRule(
  level: number,
  payload: { autoEscalate?: boolean }
): Promise<{ priority: unknown }> {
  return request(`/api/priorities/${level}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function askAiBookingAssistant(prompt: string): Promise<{
  reply: string;
  suggestedResourceName?: string;
  suggestedDate?: string;
  suggestedStartTime?: string;
  suggestedEndTime?: string;
  suggestedPriorityLevel?: number;
}> {
  return request('/api/ai/assistant', { method: 'POST', body: JSON.stringify({ prompt }) });
}

export async function generateAiEventPlan(payload: {
  eventTitle: string;
  eventDescription: string;
  attendees: number;
  targetDate: string;
}): Promise<{
  summary: string;
  sessions: Array<{
    sessionTitle: string;
    recommendedResourceName: string;
    date: string;
    startTime: string;
    endTime: string;
    participants: number;
    priorityLevel: number;
    equipmentNeeded: string;
  }>;
}> {
  return request('/api/ai/event-planner', { method: 'POST', body: JSON.stringify(payload) });
}

export async function markNotificationRead(id: number): Promise<void> {
  await request(`/api/notifications/${id}/read`, { method: 'PATCH' });
}

export async function markAllNotificationsRead(): Promise<void> {
  await request('/api/notifications/read-all', { method: 'POST' });
}

export interface ReportRow {
  booking_code: string;
  booking_date: string;
  start_time: string;
  end_time: string;
  resource_name: string;
  category_name: string;
  department_name: string;
  purpose: string;
  priority_level: number;
  priority_name: string;
  participants: number;
  status: string;
}

export async function fetchReport(period: 'daily' | 'weekly' | 'monthly'): Promise<{
  period: string;
  generatedAt: string;
  startDate: string;
  rows: ReportRow[];
}> {
  return request(`/api/reports?period=${encodeURIComponent(period)}`);
}

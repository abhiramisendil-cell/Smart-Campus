import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import { runBookingAssistant, runEventPlanner } from './ai.ts';
import {
  getDb,
  logAudit,
  persistDb,
  queryAll,
  queryOne,
  runExec,
  syncResourceUtilization,
  withTransaction,
} from './db.ts';
import {
  analyzeBookingConflict,
  timeToMinutes,
  timesOverlap,
} from './conflictEngine.ts';
import {
  hashPassword,
  hashResetToken,
  requireAuth,
  requireRole,
  signSessionToken,
  verifyPassword,
  type AuthenticatedRequest,
} from './security.ts';

function isValidTimeFormat(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function isValidDateFormat(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function generateBookingCode(): string {
  const num = Math.floor(200 + Math.random() * 799);
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `CMP-2026-${num}${suffix}`;
}

function generateQrToken(bookingCode: string): string {
  return `QR-${bookingCode}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

export function createApiRouter() {
  const router = express.Router();

  // ============================================================================
  // AUTHENTICATION
  // ============================================================================

  router.get('/auth/status', async (_req: Request, res: Response) => {
    try {
      const db = await getDb();
      const accounts = queryAll(
        db,
        `SELECT u.id, u.full_name, u.email, u.role, u.department_id,
                d.name AS department_name, u.avatar_title
         FROM users u
         LEFT JOIN departments d ON d.id = u.department_id
         ORDER BY CASE u.role WHEN 'ADMIN' THEN 1 WHEN 'RESOURCE_MANAGER' THEN 2 ELSE 3 END, u.id ASC`
      );
      res.json({ setupRequired: false, envPasscodeActive: false, accounts });
    } catch (error) {
      console.error('Auth status error:', error);
      res.status(500).json({ error: 'Unable to verify auth status.' });
    }
  });

  router.post('/auth/login', async (req: Request, res: Response) => {
    try {
      const { email, password } = req.body as { email?: string; password?: string };
      if (!email || !password) {
        res.status(400).json({ error: 'Username/email and password are required.' });
        return;
      }

      const db = await getDb();
      const user = queryOne<{
        id: number;
        full_name: string;
        email: string;
        password_hash: string;
        role: 'ADMIN' | 'DEPARTMENT' | 'RESOURCE_MANAGER';
        department_id: number | null;
        department_name: string | null;
        avatar_title: string;
      }>(
        db,
        `SELECT u.id, u.full_name, u.email, u.password_hash, u.role, u.department_id,
                d.name AS department_name, u.avatar_title
         FROM users u
         LEFT JOIN departments d ON d.id = u.department_id
         WHERE LOWER(u.email) = ?`,
        [email.trim().toLowerCase()]
      );

      if (!user || !verifyPassword(password, user.password_hash)) {
        res.status(401).json({ error: 'Invalid credentials. Please verify your username and password.' });
        return;
      }

      const token = signSessionToken({
        userId: user.id,
        email: user.email,
        role: user.role,
        departmentId: user.department_id,
      });

      withTransaction(db, () => {
        logAudit(db, user.id, 'USER_LOGIN', 'USER', user.id, `${user.email} signed in (${user.role}).`);
      });

      res.json({
        token,
        user: {
          id: user.id,
          full_name: user.full_name,
          email: user.email,
          role: user.role,
          department_id: user.department_id,
          department_name: user.department_name,
          avatar_title: user.avatar_title,
        },
      });
    } catch (error) {
      console.error('Login error:', error);
      res.status(500).json({ error: 'Authentication failed. Please try again.' });
    }
  });

  router.post('/auth/register', async (req: Request, res: Response) => {
    try {
      const { fullName, email, password, departmentId } = req.body as {
        fullName?: string;
        email?: string;
        password?: string;
        departmentId?: number;
      };
      if (!fullName || !email || !password || password.length < 6) {
        res.status(400).json({
          error: 'Full name, valid email, and password (min 6 characters) are required.',
        });
        return;
      }

      const db = await getDb();
      const existing = queryOne<{ id: number }>(
        db,
        `SELECT id FROM users WHERE LOWER(email) = ?`,
        [email.trim().toLowerCase()]
      );
      if (existing) {
        res.status(409).json({ error: 'An account with that email already exists.' });
        return;
      }

      const deptId = departmentId ? Number(departmentId) : 1;
      const passwordHash = hashPassword(password);
      const created = withTransaction(db, () => {
        const result = runExec(
          db,
          `INSERT INTO users (full_name, email, password_hash, role, department_id, avatar_title)
           VALUES (?, ?, ?, 'DEPARTMENT', ?, 'Department Coordinator')`,
          [fullName.trim(), email.trim().toLowerCase(), passwordHash, deptId]
        );
        logAudit(db, result.lastInsertRowid, 'USER_REGISTERED', 'USER', result.lastInsertRowid, `Department user ${email} registered.`);
        return queryOne<{
          id: number;
          full_name: string;
          email: string;
          role: 'ADMIN' | 'DEPARTMENT' | 'RESOURCE_MANAGER';
          department_id: number | null;
          department_name: string | null;
          avatar_title: string;
        }>(
          db,
          `SELECT u.id, u.full_name, u.email, u.role, u.department_id,
                  d.name AS department_name, u.avatar_title
           FROM users u
           LEFT JOIN departments d ON d.id = u.department_id
           WHERE u.id = ?`,
          [result.lastInsertRowid]
        );
      });

      if (!created) {
        res.status(500).json({ error: 'Could not create account.' });
        return;
      }

      const token = signSessionToken({
        userId: created.id,
        email: created.email,
        role: created.role,
        departmentId: created.department_id,
      });

      res.status(201).json({ token, user: created });
    } catch (error) {
      console.error('Register error:', error);
      res.status(500).json({ error: 'Registration failed.' });
    }
  });

  router.post('/auth/forgot-password', async (req: Request, res: Response) => {
    try {
      const { email } = req.body as { email?: string };
      if (!email) {
        res.status(400).json({ error: 'Email is required.' });
        return;
      }
      const db = await getDb();
      const user = queryOne<{ id: number; email: string }>(
        db,
        `SELECT id, email FROM users WHERE LOWER(email) = ?`,
        [email.trim().toLowerCase()]
      );
      if (!user) {
        res.status(404).json({ error: 'No campus account found for that email address.' });
        return;
      }

      const code = String(crypto.randomInt(100000, 999999));
      const tokenHash = hashResetToken(code);
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

      withTransaction(db, () => {
        runExec(
          db,
          `UPDATE users SET reset_token_hash = ?, reset_token_expires = ? WHERE id = ?`,
          [tokenHash, expiresAt, user.id]
        );
      });

      res.json({
        ok: true,
        message: 'Verification code issued (valid 15 minutes).',
        previewResetCode: code,
      });
    } catch (error) {
      console.error('Forgot password error:', error);
      res.status(500).json({ error: 'Could not process password reset request.' });
    }
  });

  router.post('/auth/reset-password', async (req: Request, res: Response) => {
    try {
      const { email, code, newPassword } = req.body as {
        email?: string;
        code?: string;
        newPassword?: string;
      };
      if (!email || !code || !newPassword || newPassword.length < 6) {
        res.status(400).json({ error: 'Email, code, and new password (min 6 chars) are required.' });
        return;
      }
      const db = await getDb();
      const user = queryOne<{
        id: number;
        reset_token_hash: string | null;
        reset_token_expires: string | null;
      }>(
        db,
        `SELECT id, reset_token_hash, reset_token_expires FROM users WHERE LOWER(email) = ?`,
        [email.trim().toLowerCase()]
      );
      if (!user || !user.reset_token_hash || !user.reset_token_expires) {
        res.status(400).json({ error: 'No active reset request found.' });
        return;
      }
      if (new Date(user.reset_token_expires).getTime() < Date.now()) {
        res.status(400).json({ error: 'Verification code expired.' });
        return;
      }
      if (hashResetToken(code.trim()) !== user.reset_token_hash) {
        res.status(400).json({ error: 'Invalid verification code.' });
        return;
      }

      const nextHash = hashPassword(newPassword);
      withTransaction(db, () => {
        runExec(
          db,
          `UPDATE users SET password_hash = ?, reset_token_hash = NULL, reset_token_expires = NULL WHERE id = ?`,
          [nextHash, user.id]
        );
        logAudit(db, user.id, 'PASSWORD_RESET', 'USER', user.id, 'Password updated via reset token.');
      });

      res.json({ ok: true, message: 'Password updated successfully.' });
    } catch (error) {
      console.error('Reset password error:', error);
      res.status(500).json({ error: 'Failed to reset password.' });
    }
  });

  router.patch('/auth/profile', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { fullName, avatarTitle, currentPassword, newPassword } = req.body as {
        fullName?: string;
        avatarTitle?: string;
        currentPassword?: string;
        newPassword?: string;
      };
      const db = await getDb();
      const existing = queryOne<{ id: number; password_hash: string }>(
        db,
        `SELECT id, password_hash FROM users WHERE id = ?`,
        [req.auth!.userId]
      );
      if (!existing) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      let updatedPasswordHash = existing.password_hash;
      if (newPassword && newPassword.trim().length > 0) {
        if (newPassword.trim().length < 6) {
          res.status(400).json({ error: 'New password must be at least 6 characters.' });
          return;
        }
        if (!verifyPassword(currentPassword ?? '', existing.password_hash)) {
          res.status(400).json({ error: 'Current password is incorrect.' });
          return;
        }
        updatedPasswordHash = hashPassword(newPassword.trim());
      }

      const updatedUser = withTransaction(db, () => {
        runExec(
          db,
          `UPDATE users
           SET full_name = COALESCE(NULLIF(?, ''), full_name),
               avatar_title = COALESCE(NULLIF(?, ''), avatar_title),
               password_hash = ?
           WHERE id = ?`,
          [fullName?.trim() ?? '', avatarTitle?.trim() ?? '', updatedPasswordHash, req.auth!.userId]
        );
        return queryOne(
          db,
          `SELECT u.id, u.full_name, u.email, u.role, u.department_id,
                  d.name AS department_name, u.avatar_title
           FROM users u
           LEFT JOIN departments d ON d.id = u.department_id
           WHERE u.id = ?`,
          [req.auth!.userId]
        );
      });

      res.json({ user: updatedUser });
    } catch (error) {
      console.error('Profile update error:', error);
      res.status(500).json({ error: 'Failed to update profile.' });
    }
  });

  // ============================================================================
  // WORKSPACE BOOTSTRAP
  // ============================================================================

  router.get('/bootstrap', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const db = await getDb();
      const auth = req.auth!;

      const departments = queryAll(db, `SELECT * FROM departments ORDER BY name ASC`);
      const categories = queryAll(db, `SELECT * FROM categories ORDER BY id ASC`);
      const resources = queryAll(
        db,
        `SELECT r.*, c.name AS category_name, u.full_name AS manager_name
         FROM resources r
         JOIN categories c ON c.id = r.category_id
         LEFT JOIN users u ON u.id = r.manager_user_id
         ORDER BY r.id ASC`
      );
      const priorities = queryAll(db, `SELECT * FROM booking_priorities ORDER BY level ASC`);
      const bookings = queryAll(
        db,
        `SELECT b.*, r.name AS resource_name, c.name AS category_name, r.location AS resource_location,
                d.name AS department_name, d.code AS department_code,
                u.full_name AS requested_by_name, bp.name AS priority_name
         FROM bookings b
         JOIN resources r ON r.id = b.resource_id
         JOIN categories c ON c.id = r.category_id
         JOIN departments d ON d.id = b.department_id
         JOIN users u ON u.id = b.requested_by_user_id
         JOIN booking_priorities bp ON bp.level = b.priority_level
         ORDER BY b.booking_date DESC, b.start_time ASC, b.id DESC`
      );
      const conflictRecords = queryAll(
        db,
        `SELECT cr.*,
                ib.booking_code AS incoming_booking_code, ib.purpose AS incoming_purpose,
                ib.start_time AS incoming_start_time, ib.end_time AS incoming_end_time,
                ib.status AS incoming_status, idp.name AS incoming_department,
                eb.booking_code AS existing_booking_code, eb.purpose AS existing_purpose,
                eb.start_time AS existing_start_time, eb.end_time AS existing_end_time,
                eb.status AS existing_status, edp.name AS existing_department,
                r.name AS resource_name, r.location AS resource_location,
                ru.full_name AS resolved_by_name
         FROM conflict_records cr
         JOIN bookings ib ON ib.id = cr.incoming_booking_id
         JOIN departments idp ON idp.id = ib.department_id
         JOIN bookings eb ON eb.id = cr.existing_booking_id
         JOIN departments edp ON edp.id = eb.department_id
         JOIN resources r ON r.id = cr.resource_id
         LEFT JOIN users ru ON ru.id = cr.resolved_by_user_id
         ORDER BY cr.id DESC`
      );
      const reschedulingRequests = queryAll(
        db,
        `SELECT rr.*, b.booking_code, b.resource_id, r.name AS resource_name,
                b.department_id, d.name AS department_name, b.purpose,
                u.full_name AS requested_by_name
         FROM rescheduling rr
         JOIN bookings b ON b.id = rr.booking_id
         JOIN resources r ON r.id = b.resource_id
         JOIN departments d ON d.id = b.department_id
         JOIN users u ON u.id = rr.requested_by_user_id
         ORDER BY rr.id DESC`
      );
      const cancellationHistory = queryAll(
        db,
        `SELECT ch.*, b.booking_code, b.booking_date, b.start_time, b.end_time,
                r.name AS resource_name, d.name AS department_name,
                u.full_name AS cancelled_by_name
         FROM cancellation_history ch
         JOIN bookings b ON b.id = ch.booking_id
         JOIN resources r ON r.id = b.resource_id
         JOIN departments d ON d.id = b.department_id
         JOIN users u ON u.id = ch.cancelled_by_user_id
         ORDER BY ch.id DESC`
      );
      const notifications = queryAll(
        db,
        `SELECT * FROM notifications
         WHERE (recipient_user_id = ?)
            OR (recipient_role = ? AND (recipient_department_id IS NULL OR recipient_department_id = ?))
            OR (? = 'ADMIN')
         ORDER BY id DESC
         LIMIT 60`,
        [auth.userId, auth.role, auth.departmentId ?? -1, auth.role]
      );
      const utilization = queryAll(
        db,
        `SELECT ru.*, r.name AS resource_name, c.name AS category_name, r.capacity, r.status AS resource_status
         FROM resource_utilization ru
         JOIN resources r ON r.id = ru.resource_id
         JOIN categories c ON c.id = r.category_id
         ORDER BY ru.period_date DESC`
      );
      const maintenance = queryAll(
        db,
        `SELECT m.*, r.name AS resource_name, r.location AS resource_location
         FROM maintenance m
         JOIN resources r ON r.id = m.resource_id
         ORDER BY m.id DESC`
      );
      const equipment = queryAll(
        db,
        `SELECT e.*, r.name AS resource_name, d.name AS assigned_department_name
         FROM equipment e
         LEFT JOIN resources r ON r.id = e.resource_id
         LEFT JOIN departments d ON d.id = e.assigned_to_department_id
         ORDER BY e.id ASC`
      );
      const qrCheckins = queryAll(
        db,
        `SELECT qc.*, b.booking_code, b.purpose, b.booking_date, b.start_time, b.end_time,
                r.name AS resource_name, d.name AS department_name, u.full_name AS verified_by_name
         FROM qr_checkins qc
         JOIN bookings b ON b.id = qc.booking_id
         JOIN resources r ON r.id = b.resource_id
         JOIN departments d ON d.id = b.department_id
         LEFT JOIN users u ON u.id = qc.verified_by_user_id
         ORDER BY qc.id DESC`
      );
      const waitlist = queryAll(
        db,
        `SELECT w.*, r.name AS resource_name, d.name AS department_name, u.full_name AS requested_by_name
         FROM waitlist w
         JOIN resources r ON r.id = w.resource_id
         JOIN departments d ON d.id = w.department_id
         JOIN users u ON u.id = w.requested_by_user_id
         ORDER BY w.priority_level ASC, w.id ASC`
      );
      const resourceSwaps = queryAll(
        db,
        `SELECT rs.*,
                pb.booking_code AS proposing_booking_code, pr.name AS proposing_resource_name,
                pd.name AS proposing_department_name, pb.booking_date AS proposing_date,
                pb.start_time AS proposing_start_time, pb.end_time AS proposing_end_time,
                tb.booking_code AS target_booking_code, tr.name AS target_resource_name,
                td.name AS target_department_name, tb.booking_date AS target_date,
                tb.start_time AS target_start_time, tb.end_time AS target_end_time,
                u.full_name AS proposed_by_name
         FROM resource_swaps rs
         JOIN bookings pb ON pb.id = rs.proposing_booking_id
         JOIN resources pr ON pr.id = pb.resource_id
         JOIN departments pd ON pd.id = pb.department_id
         JOIN bookings tb ON tb.id = rs.target_booking_id
         JOIN resources tr ON tr.id = tb.resource_id
         JOIN departments td ON td.id = tb.department_id
         JOIN users u ON u.id = rs.proposed_by_user_id
         ORDER BY rs.id DESC`
      );
      const auditLogs =
        auth.role === 'ADMIN'
          ? queryAll(
              db,
              `SELECT al.*, u.full_name AS user_name, u.email AS user_email, u.role AS user_role
               FROM audit_logs al
               LEFT JOIN users u ON u.id = al.user_id
               ORDER BY al.id DESC
               LIMIT 80`
            )
          : [];
      const users =
        auth.role === 'ADMIN'
          ? queryAll(
              db,
              `SELECT u.id, u.full_name, u.email, u.role, u.department_id,
                      d.name AS department_name, u.avatar_title, u.created_at
               FROM users u
               LEFT JOIN departments d ON d.id = u.department_id
               ORDER BY u.id ASC`
            )
          : [];

      res.json({
        departments,
        categories,
        resources,
        priorities,
        bookings,
        conflictRecords,
        reschedulingRequests,
        cancellationHistory,
        notifications,
        utilization,
        maintenance,
        equipment,
        qrCheckins,
        waitlist,
        resourceSwaps,
        auditLogs,
        users,
      });
    } catch (error) {
      console.error('Bootstrap error:', error);
      res.status(500).json({ error: 'Failed to load CAMPUSORA workspace.' });
    }
  });

  // ============================================================================
  // CONFLICT DETECTION, SINGLE & MULTI-RESOURCE BOOKINGS
  // ============================================================================

  router.post('/bookings/check-conflict', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { resourceId, bookingDate, startTime, endTime, participants, priorityLevel, excludeBookingId } =
        req.body as {
          resourceId: number;
          bookingDate: string;
          startTime: string;
          endTime: string;
          participants?: number;
          priorityLevel?: number;
          excludeBookingId?: number;
        };

      if (
        !resourceId ||
        !isValidDateFormat(String(bookingDate)) ||
        !isValidTimeFormat(String(startTime)) ||
        !isValidTimeFormat(String(endTime))
      ) {
        res.status(400).json({ error: 'Invalid resource, date, or time format.' });
        return;
      }
      if (timeToMinutes(startTime) >= timeToMinutes(endTime)) {
        res.status(400).json({ error: 'End time must be after start time.' });
        return;
      }

      const db = await getDb();
      const analysis = analyzeBookingConflict(db, {
        resourceId: Number(resourceId),
        bookingDate,
        startTime,
        endTime,
        participants: Number(participants || 1),
        priorityLevel: Number(priorityLevel || 5),
        excludeBookingId: excludeBookingId ? Number(excludeBookingId) : undefined,
      });
      res.json(analysis);
    } catch (error) {
      console.error('Check conflict error:', error);
      res.status(500).json({ error: 'Failed to analyze conflict.' });
    }
  });

  router.post('/bookings', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const auth = req.auth!;
      const {
        resourceId,
        departmentId,
        bookingDate,
        startTime,
        endTime,
        participants,
        purpose,
        priorityLevel,
        additionalRequirements,
        escalateConflict,
        isShared,
      } = req.body as {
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
      };

      if (
        !resourceId ||
        !isValidDateFormat(String(bookingDate)) ||
        !isValidTimeFormat(String(startTime)) ||
        !isValidTimeFormat(String(endTime)) ||
        !purpose?.trim()
      ) {
        res.status(400).json({ error: 'All required booking fields must be valid.' });
        return;
      }
      if (timeToMinutes(startTime) >= timeToMinutes(endTime)) {
        res.status(400).json({ error: 'End time must be after start time.' });
        return;
      }

      const resolvedDeptId =
        auth.role === 'DEPARTMENT' && auth.departmentId
          ? auth.departmentId
          : Number(departmentId || auth.departmentId || 1);
      const safePriority = Math.min(5, Math.max(1, Number(priorityLevel || 5)));
      const safeParticipants = Math.max(1, Number(participants || 1));
      const db = await getDb();

      const outcome = withTransaction(db, () => {
        const analysis = analyzeBookingConflict(db, {
          resourceId: Number(resourceId),
          bookingDate,
          startTime,
          endTime,
          participants: safeParticipants,
          priorityLevel: safePriority,
        });

        if (!analysis.requestedResource) {
          return { status: 404 as const, payload: { error: 'Requested resource not found.' } };
        }
        if (analysis.maintenanceBlocked) {
          return {
            status: 400 as const,
            payload: { error: `${analysis.requestedResource.name} is under maintenance.`, analysis },
          };
        }
        if (analysis.capacityExceeded) {
          return {
            status: 400 as const,
            payload: {
              error: `Participants (${safeParticipants}) exceed ${analysis.requestedResource.name} capacity (${analysis.requestedResource.capacity}).`,
              analysis,
            },
          };
        }
        if (analysis.hasConflict && !escalateConflict) {
          return { status: 409 as const, payload: { error: 'BOOKING CONFLICT DETECTED!', analysis } };
        }

        const bookingCode = generateBookingCode();
        const qrToken = generateQrToken(bookingCode);
        const initialStatus = analysis.hasConflict
          ? 'CONFLICT_HOLD'
          : auth.role === 'ADMIN' || auth.role === 'RESOURCE_MANAGER'
            ? 'CONFIRMED'
            : 'PENDING';
        const conflictNotes = analysis.hasConflict
          ? analysis.priorityEvaluation?.explanation ?? 'Priority conflict escalated.'
          : '';

        const inserted = runExec(
          db,
          `INSERT INTO bookings (
            booking_code, resource_id, department_id, requested_by_user_id,
            booking_date, start_time, end_time, participants, purpose,
            priority_level, additional_requirements, is_shared, status, conflict_notes, qr_token
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            bookingCode,
            Number(resourceId),
            resolvedDeptId,
            auth.userId,
            bookingDate,
            startTime,
            endTime,
            safeParticipants,
            purpose.trim(),
            safePriority,
            (additionalRequirements ?? '').trim(),
            isShared ? 1 : 0,
            initialStatus,
            conflictNotes,
            qrToken,
          ]
        );
        const newBookingId = inserted.lastInsertRowid;

        if (analysis.hasConflict) {
          const primaryConflict = analysis.conflicts[0];
          const winnerId =
            analysis.priorityEvaluation?.winner === 'INCOMING'
              ? newBookingId
              : primaryConflict.existingBookingId;
          runExec(
            db,
            `INSERT INTO conflict_records (
              incoming_booking_id, existing_booking_id, resource_id, booking_date,
              overlap_start, overlap_end, incoming_priority, existing_priority,
              recommended_winner_booking_id, resolution_action, explanation
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              newBookingId,
              primaryConflict.existingBookingId,
              Number(resourceId),
              bookingDate,
              primaryConflict.overlapStart,
              primaryConflict.overlapEnd,
              safePriority,
              primaryConflict.existingPriorityLevel,
              winnerId,
              analysis.priorityEvaluation?.requiresAdminOverride ? 'PENDING_ADMIN_OVERRIDE' : 'PENDING_REVIEW',
              conflictNotes,
            ]
          );
          runExec(
            db,
            `INSERT INTO notifications (recipient_role, type, title, message, related_booking_id)
             VALUES ('ADMIN', 'CONFLICT_DETECTED', ?, ?, ?)`,
            [
              `Conflict Escalated: ${analysis.requestedResource.name}`,
              `${bookingCode} (${bookingDate} ${startTime}–${endTime}) overlaps ${primaryConflict.existingBookingCode}.`,
              newBookingId,
            ]
          );
          runExec(
            db,
            `INSERT INTO notifications (recipient_department_id, recipient_role, type, title, message, related_booking_id)
             VALUES (?, 'DEPARTMENT', 'CONFLICT_DETECTED', ?, ?, ?)`,
            [
              resolvedDeptId,
              `Conflict Hold Logged (${bookingCode})`,
              `Your request for ${analysis.requestedResource.name} (${bookingDate} ${startTime}–${endTime}) overlaps ${primaryConflict.conflictingDepartment} and is awaiting Admin review.`,
              newBookingId,
            ]
          );
          if (primaryConflict.conflictingDepartmentId !== resolvedDeptId) {
            runExec(
              db,
              `INSERT INTO notifications (recipient_department_id, recipient_role, type, title, message, related_booking_id)
               VALUES (?, 'DEPARTMENT', 'CONFLICT_NOTICE', ?, ?, ?)`,
              [
                primaryConflict.conflictingDepartmentId,
                `Scheduling Overlap Notice (${primaryConflict.existingBookingCode})`,
                `Another department submitted a conflicting priority request (${bookingCode}) for ${analysis.requestedResource.name}. Your confirmed slot remains protected unless overridden by an Administrator.`,
                primaryConflict.existingBookingId,
              ]
            );
          }
        } else {
          runExec(
            db,
            `INSERT INTO notifications (recipient_role, type, title, message, related_booking_id)
             VALUES ('RESOURCE_MANAGER', 'BOOKING_SUBMITTED', ?, ?, ?)`,
            [
              `${initialStatus === 'CONFIRMED' ? 'Confirmed' : 'New Request'}: ${analysis.requestedResource.name}`,
              `${bookingCode} on ${bookingDate} (${startTime}–${endTime}) · ${purpose.trim()}`,
              newBookingId,
            ]
          );
        }

        logAudit(
          db,
          auth.userId,
          analysis.hasConflict ? 'BOOKING_CONFLICT_ESCALATED' : 'BOOKING_CREATED',
          'BOOKING',
          bookingCode,
          `${analysis.requestedResource.name} booked for ${bookingDate} ${startTime}–${endTime} (${initialStatus}).`
        );
        syncResourceUtilization(db);
        const createdBooking = queryOne(db, `SELECT * FROM bookings WHERE id = ?`, [newBookingId]);
        return { status: 201 as const, payload: { booking: createdBooking, analysis } };
      });

      res.status(outcome.status).json(outcome.payload);
    } catch (error) {
      console.error('Create booking error:', error);
      res.status(500).json({ error: 'Failed to create reservation.' });
    }
  });

  // Multi-Resource Bundle Booking (atomic transaction across multiple resources)
  router.post('/bookings/multi', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const auth = req.auth!;
      const {
        resourceIds,
        departmentId,
        bookingDate,
        startTime,
        endTime,
        participants,
        purpose,
        priorityLevel,
        additionalRequirements,
      } = req.body as {
        resourceIds: number[];
        departmentId?: number;
        bookingDate: string;
        startTime: string;
        endTime: string;
        participants: number;
        purpose: string;
        priorityLevel: number;
        additionalRequirements?: string;
      };

      if (
        !Array.isArray(resourceIds) ||
        resourceIds.length < 2 ||
        !isValidDateFormat(String(bookingDate)) ||
        !isValidTimeFormat(String(startTime)) ||
        !isValidTimeFormat(String(endTime)) ||
        !purpose?.trim()
      ) {
        res.status(400).json({ error: 'Select at least 2 resources, valid date/time, and purpose.' });
        return;
      }

      const resolvedDeptId =
        auth.role === 'DEPARTMENT' && auth.departmentId
          ? auth.departmentId
          : Number(departmentId || auth.departmentId || 1);
      const bundleGroupId = `BND-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const db = await getDb();

      const outcome = withTransaction(db, () => {
        const conflictSummaries: string[] = [];
        for (const rId of resourceIds) {
          const analysis = analyzeBookingConflict(db, {
            resourceId: Number(rId),
            bookingDate,
            startTime,
            endTime,
            participants: Math.max(1, Number(participants || 1)),
            priorityLevel: Number(priorityLevel || 3),
          });
          if (!analysis.requestedResource) {
            conflictSummaries.push(`Resource #${rId} not found.`);
          } else if (analysis.maintenanceBlocked) {
            conflictSummaries.push(`${analysis.requestedResource.name} is under maintenance.`);
          } else if (analysis.hasConflict) {
            conflictSummaries.push(
              `${analysis.requestedResource.name} conflicts with ${analysis.conflicts[0].conflictingDepartment} (${analysis.conflicts[0].existingTime}).`
            );
          }
        }

        if (conflictSummaries.length > 0) {
          return {
            status: 409 as const,
            payload: { error: `Multi-resource conflict: ${conflictSummaries.join(' ')}` },
          };
        }

        const initialStatus =
          auth.role === 'ADMIN' || auth.role === 'RESOURCE_MANAGER' ? 'CONFIRMED' : 'PENDING';
        const createdIds: number[] = [];

        for (const rId of resourceIds) {
          const code = generateBookingCode();
          const qrToken = generateQrToken(code);
          const inserted = runExec(
            db,
            `INSERT INTO bookings (
              booking_code, resource_id, department_id, requested_by_user_id,
              booking_date, start_time, end_time, participants, purpose,
              priority_level, additional_requirements, bundle_group_id, status, qr_token
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              code,
              Number(rId),
              resolvedDeptId,
              auth.userId,
              bookingDate,
              startTime,
              endTime,
              Math.max(1, Number(participants || 1)),
              purpose.trim(),
              Math.min(5, Math.max(1, Number(priorityLevel || 3))),
              (additionalRequirements ?? '').trim(),
              bundleGroupId,
              initialStatus,
              qrToken,
            ]
          );
          createdIds.push(inserted.lastInsertRowid);
        }

        logAudit(
          db,
          auth.userId,
          'MULTI_RESOURCE_BOOKED',
          'BUNDLE',
          bundleGroupId,
          `Booked ${resourceIds.length} synchronized resources for ${purpose.trim()} on ${bookingDate}.`
        );
        syncResourceUtilization(db);
        return { status: 201 as const, payload: { ok: true, bundleGroupId, createdIds } };
      });

      res.status(outcome.status).json(outcome.payload);
    } catch (error) {
      console.error('Multi-resource booking error:', error);
      res.status(500).json({ error: 'Multi-resource booking failed.' });
    }
  });

  // Approve / Reject / Cancel / Share
  router.post(
    '/bookings/:id/approve',
    requireAuth,
    requireRole('ADMIN', 'RESOURCE_MANAGER'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const bookingId = Number(req.params.id);
        const db = await getDb();
        const result = withTransaction(db, () => {
          const booking = queryOne<{
            id: number;
            booking_code: string;
            resource_id: number;
            department_id: number;
            booking_date: string;
            start_time: string;
            end_time: string;
            status: string;
          }>(db, `SELECT * FROM bookings WHERE id = ?`, [bookingId]);
          if (!booking) return { status: 404 as const, payload: { error: 'Booking not found.' } };
          if (booking.status === 'CONFIRMED') return { status: 200 as const, payload: { ok: true } };

          const resource = queryOne<{ name: string; status: string }>(
            db,
            `SELECT name, status FROM resources WHERE id = ?`,
            [booking.resource_id]
          );
          if (resource?.status === 'MAINTENANCE') {
            return { status: 400 as const, payload: { error: `${resource.name} is under maintenance.` } };
          }

          const confirmedSameDay = queryAll<{
            id: number;
            booking_code: string;
            start_time: string;
            end_time: string;
            department_name: string;
          }>(
            db,
            `SELECT b.id, b.booking_code, b.start_time, b.end_time, d.name AS department_name
             FROM bookings b JOIN departments d ON d.id = b.department_id
             WHERE b.resource_id = ? AND b.booking_date = ? AND b.status = 'CONFIRMED' AND b.id != ?`,
            [booking.resource_id, booking.booking_date, booking.id]
          );
          const overlap = confirmedSameDay.find((c) =>
            timesOverlap(booking.start_time, booking.end_time, c.start_time, c.end_time)
          );
          if (overlap) {
            return {
              status: 409 as const,
              payload: {
                error: `Cannot approve: overlaps confirmed ${overlap.booking_code} (${overlap.department_name}, ${overlap.start_time}–${overlap.end_time}).`,
              },
            };
          }

          runExec(
            db,
            `UPDATE bookings SET status = 'CONFIRMED', updated_at = datetime('now') WHERE id = ?`,
            [booking.id]
          );
          runExec(
            db,
            `INSERT INTO notifications (recipient_department_id, recipient_role, type, title, message, related_booking_id)
             VALUES (?, 'DEPARTMENT', 'BOOKING_APPROVED', ?, ?, ?)`,
            [
              booking.department_id,
              `Booking Approved (${booking.booking_code})`,
              `${resource?.name ?? 'Resource'} confirmed for ${booking.booking_date} (${booking.start_time}–${booking.end_time}).`,
              booking.id,
            ]
          );
          logAudit(db, req.auth!.userId, 'BOOKING_APPROVED', 'BOOKING', booking.booking_code, `Approved reservation ${booking.booking_code}.`);
          syncResourceUtilization(db);
          return { status: 200 as const, payload: { ok: true } };
        });
        res.status(result.status).json(result.payload);
      } catch (error) {
        console.error('Approve booking error:', error);
        res.status(500).json({ error: 'Approval failed.' });
      }
    }
  );

  router.post(
    '/bookings/:id/reject',
    requireAuth,
    requireRole('ADMIN', 'RESOURCE_MANAGER'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const bookingId = Number(req.params.id);
        const { reason } = req.body as { reason?: string };
        const db = await getDb();
        withTransaction(db, () => {
          const booking = queryOne<{ id: number; booking_code: string; department_id: number }>(
            db,
            `SELECT id, booking_code, department_id FROM bookings WHERE id = ?`,
            [bookingId]
          );
          if (!booking) return;
          runExec(
            db,
            `UPDATE bookings SET status = 'REJECTED', conflict_notes = COALESCE(NULLIF(?, ''), conflict_notes), updated_at = datetime('now') WHERE id = ?`,
            [reason?.trim() ?? '', booking.id]
          );
          runExec(
            db,
            `INSERT INTO notifications (recipient_department_id, recipient_role, type, title, message, related_booking_id)
             VALUES (?, 'DEPARTMENT', 'BOOKING_REJECTED', ?, ?, ?)`,
            [
              booking.department_id,
              `Booking Declined (${booking.booking_code})`,
              reason?.trim() || 'Declined by campus scheduling office.',
              booking.id,
            ]
          );
          logAudit(db, req.auth!.userId, 'BOOKING_REJECTED', 'BOOKING', booking.booking_code, reason?.trim() || 'Rejected');
          syncResourceUtilization(db);
        });
        res.json({ ok: true });
      } catch (error) {
        console.error('Reject error:', error);
        res.status(500).json({ error: 'Failed to reject booking.' });
      }
    }
  );

  router.post('/bookings/:id/cancel', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const bookingId = Number(req.params.id);
      const { reason } = req.body as { reason?: string };
      if (!reason?.trim()) {
        res.status(400).json({ error: 'Cancellation reason is required.' });
        return;
      }
      const auth = req.auth!;
      const db = await getDb();

      const result = withTransaction(db, () => {
        const booking = queryOne<{
          id: number;
          booking_code: string;
          department_id: number;
          resource_id: number;
          booking_date: string;
          start_time: string;
          end_time: string;
          status: string;
        }>(db, `SELECT * FROM bookings WHERE id = ?`, [bookingId]);
        if (!booking) return { status: 404 as const, payload: { error: 'Booking not found.' } };
        if (auth.role === 'DEPARTMENT' && auth.departmentId !== booking.department_id) {
          return { status: 403 as const, payload: { error: 'Cannot cancel another department booking.' } };
        }

        runExec(db, `UPDATE bookings SET status = 'CANCELLED', updated_at = datetime('now') WHERE id = ?`, [
          booking.id,
        ]);
        runExec(
          db,
          `INSERT INTO cancellation_history (booking_id, cancelled_by_user_id, reason) VALUES (?, ?, ?)`,
          [booking.id, auth.userId, reason.trim()]
        );

        // Notify Smart Waitlist entries for that resource/date!
        const waitingList = queryAll<{ id: number; department_id: number }>(
          db,
          `SELECT id, department_id FROM waitlist
           WHERE resource_id = ? AND booking_date = ? AND status = 'WAITING'`,
          [booking.resource_id, booking.booking_date]
        );
        for (const w of waitingList) {
          runExec(db, `UPDATE waitlist SET status = 'NOTIFIED' WHERE id = ?`, [w.id]);
          runExec(
            db,
            `INSERT INTO notifications (recipient_department_id, recipient_role, type, title, message)
             VALUES (?, 'DEPARTMENT', 'NEW_SLOT_AVAILABLE', ?, ?)`,
            [
              w.department_id,
              'Waitlist Alert: Slot Released',
              `A cancelled slot on ${booking.booking_date} (${booking.start_time}–${booking.end_time}) is now available to claim.`,
            ]
          );
        }

        logAudit(db, auth.userId, 'BOOKING_CANCELLED', 'BOOKING', booking.booking_code, reason.trim());
        syncResourceUtilization(db);
        return { status: 200 as const, payload: { ok: true } };
      });

      res.status(result.status).json(result.payload);
    } catch (error) {
      console.error('Cancel error:', error);
      res.status(500).json({ error: 'Cancellation failed.' });
    }
  });

  router.patch('/bookings/:id/share', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const bookingId = Number(req.params.id);
      const { isShared } = req.body as { isShared: boolean };
      const db = await getDb();
      withTransaction(db, () => {
        runExec(db, `UPDATE bookings SET is_shared = ? WHERE id = ?`, [isShared ? 1 : 0, bookingId]);
        logAudit(db, req.auth!.userId, 'RESOURCE_SHARING_TOGGLED', 'BOOKING', bookingId, `Sharing set to ${Boolean(isShared)}.`);
      });
      res.json({ ok: true });
    } catch (error) {
      console.error('Share toggle error:', error);
      res.status(500).json({ error: 'Failed to update sharing flag.' });
    }
  });

  // ============================================================================
  // RESCHEDULING
  // ============================================================================

  router.post('/bookings/:id/reschedule', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const bookingId = Number(req.params.id);
      const { newDate, newStartTime, newEndTime, reason } = req.body as {
        newDate: string;
        newStartTime: string;
        newEndTime: string;
        reason: string;
      };
      if (
        !isValidDateFormat(String(newDate)) ||
        !isValidTimeFormat(String(newStartTime)) ||
        !isValidTimeFormat(String(newEndTime)) ||
        !reason?.trim()
      ) {
        res.status(400).json({ error: 'Valid new date, time range, and reason are required.' });
        return;
      }

      const auth = req.auth!;
      const db = await getDb();

      const result = withTransaction(db, () => {
        const booking = queryOne<{
          id: number;
          booking_code: string;
          resource_id: number;
          department_id: number;
          booking_date: string;
          start_time: string;
          end_time: string;
          participants: number;
          priority_level: number;
        }>(db, `SELECT * FROM bookings WHERE id = ?`, [bookingId]);
        if (!booking) return { status: 404 as const, payload: { error: 'Booking not found.' } };
        if (auth.role === 'DEPARTMENT' && auth.departmentId !== booking.department_id) {
          return { status: 403 as const, payload: { error: 'Cannot reschedule another department booking.' } };
        }

        const analysis = analyzeBookingConflict(db, {
          resourceId: booking.resource_id,
          bookingDate: newDate,
          startTime: newStartTime,
          endTime: newEndTime,
          participants: booking.participants,
          priorityLevel: booking.priority_level,
          excludeBookingId: booking.id,
        });
        if (analysis.hasConflict || analysis.maintenanceBlocked) {
          return {
            status: 409 as const,
            payload: { error: 'Target reschedule slot conflicts or is under maintenance.', analysis },
          };
        }

        runExec(
          db,
          `INSERT INTO rescheduling (
            booking_id, requested_by_user_id, original_date, original_start_time, original_end_time,
            new_date, new_start_time, new_end_time, reason, status, conflict_detected
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', 0)`,
          [
            booking.id,
            auth.userId,
            booking.booking_date,
            booking.start_time,
            booking.end_time,
            newDate,
            newStartTime,
            newEndTime,
            reason.trim(),
          ]
        );
        logAudit(db, auth.userId, 'RESCHEDULE_REQUESTED', 'BOOKING', booking.booking_code, `Requested move to ${newDate} ${newStartTime}–${newEndTime}.`);
        return { status: 201 as const, payload: { ok: true, analysis } };
      });

      res.status(result.status).json(result.payload);
    } catch (error) {
      console.error('Reschedule error:', error);
      res.status(500).json({ error: 'Rescheduling failed.' });
    }
  });

  router.post(
    '/rescheduling/:id/approve',
    requireAuth,
    requireRole('ADMIN', 'RESOURCE_MANAGER'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const reqId = Number(req.params.id);
        const db = await getDb();
        const result = withTransaction(db, () => {
          const rr = queryOne<{
            id: number;
            booking_id: number;
            new_date: string;
            new_start_time: string;
            new_end_time: string;
            status: string;
          }>(db, `SELECT * FROM rescheduling WHERE id = ?`, [reqId]);
          if (!rr || rr.status !== 'PENDING') {
            return { status: 404 as const, payload: { error: 'Pending reschedule request not found.' } };
          }
          const booking = queryOne<{
            id: number;
            booking_code: string;
            resource_id: number;
            department_id: number;
            participants: number;
            priority_level: number;
          }>(db, `SELECT * FROM bookings WHERE id = ?`, [rr.booking_id]);
          if (!booking) return { status: 404 as const, payload: { error: 'Booking missing.' } };

          const analysis = analyzeBookingConflict(db, {
            resourceId: booking.resource_id,
            bookingDate: rr.new_date,
            startTime: rr.new_start_time,
            endTime: rr.new_end_time,
            participants: booking.participants,
            priorityLevel: booking.priority_level,
            excludeBookingId: booking.id,
          });
          if (analysis.hasConflict) {
            return { status: 409 as const, payload: { error: 'Target slot now conflicts.', analysis } };
          }

          runExec(
            db,
            `UPDATE bookings SET booking_date = ?, start_time = ?, end_time = ?, status = 'CONFIRMED', updated_at = datetime('now') WHERE id = ?`,
            [rr.new_date, rr.new_start_time, rr.new_end_time, booking.id]
          );
          runExec(
            db,
            `UPDATE rescheduling SET status = 'APPROVED', reviewed_by_user_id = ?, reviewed_at = datetime('now') WHERE id = ?`,
            [req.auth!.userId, rr.id]
          );
          logAudit(db, req.auth!.userId, 'RESCHEDULE_APPROVED', 'BOOKING', booking.booking_code, `Moved to ${rr.new_date} ${rr.new_start_time}–${rr.new_end_time}.`);
          syncResourceUtilization(db);
          return { status: 200 as const, payload: { ok: true } };
        });
        res.status(result.status).json(result.payload);
      } catch (error) {
        console.error('Approve reschedule error:', error);
        res.status(500).json({ error: 'Failed to approve reschedule.' });
      }
    }
  );

  router.post(
    '/rescheduling/:id/reject',
    requireAuth,
    requireRole('ADMIN', 'RESOURCE_MANAGER'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const reqId = Number(req.params.id);
        const db = await getDb();
        withTransaction(db, () => {
          runExec(
            db,
            `UPDATE rescheduling SET status = 'REJECTED', reviewed_by_user_id = ?, reviewed_at = datetime('now') WHERE id = ?`,
            [req.auth!.userId, reqId]
          );
        });
        res.json({ ok: true });
      } catch (error) {
        console.error('Reject reschedule error:', error);
        res.status(500).json({ error: 'Failed to reject reschedule.' });
      }
    }
  );

  // ============================================================================
  // PRIORITY OVERRIDES, SWAPS & WAITLIST
  // ============================================================================

  router.post(
    '/conflicts/:id/override',
    requireAuth,
    requireRole('ADMIN'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const conflictId = Number(req.params.id);
        const { note } = req.body as { note?: string };
        const auth = req.auth!;
        const db = await getDb();

        const result = withTransaction(db, () => {
          const cr = queryOne<{
            id: number;
            incoming_booking_id: number;
            existing_booking_id: number;
            resource_id: number;
            booking_date: string;
          }>(db, `SELECT * FROM conflict_records WHERE id = ?`, [conflictId]);
          if (!cr) return { status: 404 as const, payload: { error: 'Conflict record not found.' } };

          const incoming = queryOne<{
            id: number;
            booking_code: string;
            department_id: number;
            priority_level: number;
          }>(db, `SELECT * FROM bookings WHERE id = ?`, [cr.incoming_booking_id]);
          const existing = queryOne<{
            id: number;
            booking_code: string;
            department_id: number;
            priority_level: number;
          }>(db, `SELECT * FROM bookings WHERE id = ?`, [cr.existing_booking_id]);
          if (!incoming || !existing) return { status: 404 as const, payload: { error: 'Booking missing.' } };

          const overrideReason =
            note?.trim() ||
            `Admin Priority Override: Priority ${incoming.priority_level} (${incoming.booking_code}) supersedes Priority ${existing.priority_level} (${existing.booking_code}).`;

          runExec(
            db,
            `UPDATE bookings SET status = 'CANCELLED', conflict_notes = ?, updated_at = datetime('now') WHERE id = ?`,
            [overrideReason, existing.id]
          );
          runExec(
            db,
            `INSERT INTO cancellation_history (booking_id, cancelled_by_user_id, reason) VALUES (?, ?, ?)`,
            [existing.id, auth.userId, overrideReason]
          );
          runExec(
            db,
            `UPDATE bookings SET status = 'CONFIRMED', conflict_notes = ?, updated_at = datetime('now') WHERE id = ?`,
            [overrideReason, incoming.id]
          );
          runExec(
            db,
            `UPDATE conflict_records SET resolution_action = 'ADMIN_OVERRIDE_APPROVED', explanation = ?, resolved_by_user_id = ?, resolved_at = datetime('now') WHERE id = ?`,
            [overrideReason, auth.userId, cr.id]
          );
          runExec(
            db,
            `INSERT INTO notifications (recipient_department_id, recipient_role, type, title, message, related_booking_id)
             VALUES (?, 'DEPARTMENT', 'BOOKING_APPROVED', ?, ?, ?)`,
            [incoming.department_id, `Priority Override Confirmed (${incoming.booking_code})`, overrideReason, incoming.id]
          );
          runExec(
            db,
            `INSERT INTO notifications (recipient_department_id, recipient_role, type, title, message, related_booking_id)
             VALUES (?, 'DEPARTMENT', 'ALTERNATIVE_SUGGESTED', ?, ?, ?)`,
            [existing.department_id, `Reallocation Notice (${existing.booking_code})`, overrideReason, existing.id]
          );
          logAudit(db, auth.userId, 'ADMIN_PRIORITY_OVERRIDE', 'CONFLICT', cr.id, overrideReason);
          syncResourceUtilization(db);
          return { status: 200 as const, payload: { ok: true } };
        });

        res.status(result.status).json(result.payload);
      } catch (error) {
        console.error('Override error:', error);
        res.status(500).json({ error: 'Override failed.' });
      }
    }
  );

  router.post(
    '/conflicts/:id/dismiss',
    requireAuth,
    requireRole('ADMIN', 'RESOURCE_MANAGER'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const conflictId = Number(req.params.id);
        const db = await getDb();
        withTransaction(db, () => {
          const cr = queryOne<{ id: number; incoming_booking_id: number }>(
            db,
            `SELECT id, incoming_booking_id FROM conflict_records WHERE id = ?`,
            [conflictId]
          );
          if (!cr) return;
          runExec(db, `UPDATE bookings SET status = 'REJECTED' WHERE id = ?`, [cr.incoming_booking_id]);
          runExec(
            db,
            `UPDATE conflict_records SET resolution_action = 'KEPT_EXISTING_BOOKING', resolved_by_user_id = ?, resolved_at = datetime('now') WHERE id = ?`,
            [req.auth!.userId, cr.id]
          );
          logAudit(db, req.auth!.userId, 'CONFLICT_RETAINED_EXISTING', 'CONFLICT', cr.id, 'Retained existing booking.');
        });
        res.json({ ok: true });
      } catch (error) {
        console.error('Dismiss error:', error);
        res.status(500).json({ error: 'Failed to dismiss conflict.' });
      }
    }
  );

  // Smart Resource Swap
  router.post('/swaps', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { proposingBookingId, targetBookingId, reason } = req.body as {
        proposingBookingId: number;
        targetBookingId: number;
        reason: string;
      };
      if (!proposingBookingId || !targetBookingId || proposingBookingId === targetBookingId) {
        res.status(400).json({ error: 'Select two distinct bookings to propose a swap.' });
        return;
      }
      const db = await getDb();
      withTransaction(db, () => {
        runExec(
          db,
          `INSERT INTO resource_swaps (proposing_booking_id, target_booking_id, proposed_by_user_id, reason)
           VALUES (?, ?, ?, ?)`,
          [Number(proposingBookingId), Number(targetBookingId), req.auth!.userId, (reason || 'Optimize room capacity').trim()]
        );
        logAudit(db, req.auth!.userId, 'SWAP_PROPOSED', 'SWAP', `${proposingBookingId}<->${targetBookingId}`, reason || 'Proposed swap.');
      });
      res.status(201).json({ ok: true });
    } catch (error) {
      console.error('Swap error:', error);
      res.status(500).json({ error: 'Failed to propose resource swap.' });
    }
  });

  router.post('/swaps/:id/accept', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const swapId = Number(req.params.id);
      const db = await getDb();
      const result = withTransaction(db, () => {
        const swap = queryOne<{
          id: number;
          proposing_booking_id: number;
          target_booking_id: number;
          status: string;
        }>(db, `SELECT * FROM resource_swaps WHERE id = ?`, [swapId]);
        if (!swap || swap.status !== 'PENDING') {
          return { status: 404 as const, payload: { error: 'Pending swap not found.' } };
        }
        const b1 = queryOne<{ id: number; resource_id: number; booking_code: string }>(
          db,
          `SELECT id, resource_id, booking_code FROM bookings WHERE id = ?`,
          [swap.proposing_booking_id]
        );
        const b2 = queryOne<{ id: number; resource_id: number; booking_code: string }>(
          db,
          `SELECT id, resource_id, booking_code FROM bookings WHERE id = ?`,
          [swap.target_booking_id]
        );
        if (!b1 || !b2) return { status: 404 as const, payload: { error: 'Bookings not found.' } };

        runExec(db, `UPDATE bookings SET resource_id = ?, status = 'CONFIRMED', updated_at = datetime('now') WHERE id = ?`, [b2.resource_id, b1.id]);
        runExec(db, `UPDATE bookings SET resource_id = ?, status = 'CONFIRMED', updated_at = datetime('now') WHERE id = ?`, [b1.resource_id, b2.id]);
        runExec(db, `UPDATE resource_swaps SET status = 'COMPLETED', resolved_at = datetime('now') WHERE id = ?`, [swap.id]);
        logAudit(db, req.auth!.userId, 'SWAP_COMPLETED', 'SWAP', swap.id, `Swapped ${b1.booking_code} and ${b2.booking_code}.`);
        syncResourceUtilization(db);
        return { status: 200 as const, payload: { ok: true } };
      });
      res.status(result.status).json(result.payload);
    } catch (error) {
      console.error('Accept swap error:', error);
      res.status(500).json({ error: 'Failed to execute resource swap.' });
    }
  });

  router.post('/swaps/:id/decline', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const swapId = Number(req.params.id);
      const db = await getDb();
      withTransaction(db, () => {
        runExec(db, `UPDATE resource_swaps SET status = 'DECLINED', resolved_at = datetime('now') WHERE id = ?`, [swapId]);
      });
      res.json({ ok: true });
    } catch (error) {
      console.error('Decline swap error:', error);
      res.status(500).json({ error: 'Failed to decline swap.' });
    }
  });

  // Smart Waitlist
  router.post('/waitlist', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const auth = req.auth!;
      const { resourceId, bookingDate, startTime, endTime, participants, purpose, priorityLevel, departmentId } =
        req.body as {
          resourceId: number;
          bookingDate: string;
          startTime: string;
          endTime: string;
          participants: number;
          purpose: string;
          priorityLevel: number;
          departmentId?: number;
        };
      const resolvedDeptId =
        auth.role === 'DEPARTMENT' && auth.departmentId
          ? auth.departmentId
          : Number(departmentId || auth.departmentId || 1);
      const db = await getDb();
      withTransaction(db, () => {
        runExec(
          db,
          `INSERT INTO waitlist (resource_id, department_id, requested_by_user_id, booking_date, start_time, end_time, participants, purpose, priority_level)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            Number(resourceId),
            resolvedDeptId,
            auth.userId,
            bookingDate,
            startTime,
            endTime,
            Math.max(1, Number(participants || 10)),
            purpose.trim(),
            Number(priorityLevel || 3),
          ]
        );
        logAudit(db, auth.userId, 'WAITLIST_JOINED', 'WAITLIST', resourceId, `Joined waitlist for ${bookingDate} ${startTime}–${endTime}.`);
      });
      res.status(201).json({ ok: true });
    } catch (error) {
      console.error('Waitlist error:', error);
      res.status(500).json({ error: 'Failed to join waitlist.' });
    }
  });

  router.post('/waitlist/:id/promote', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const wId = Number(req.params.id);
      const db = await getDb();
      const result = withTransaction(db, () => {
        const w = queryOne<{
          id: number;
          resource_id: number;
          department_id: number;
          requested_by_user_id: number;
          booking_date: string;
          start_time: string;
          end_time: string;
          participants: number;
          purpose: string;
          priority_level: number;
        }>(db, `SELECT * FROM waitlist WHERE id = ?`, [wId]);
        if (!w) return { status: 404 as const, payload: { error: 'Waitlist entry not found.' } };

        const analysis = analyzeBookingConflict(db, {
          resourceId: w.resource_id,
          bookingDate: w.booking_date,
          startTime: w.start_time,
          endTime: w.end_time,
          participants: w.participants,
          priorityLevel: w.priority_level,
        });
        if (analysis.hasConflict || analysis.maintenanceBlocked) {
          return { status: 409 as const, payload: { error: 'Slot is still occupied or under maintenance.' } };
        }

        const code = generateBookingCode();
        const qrToken = generateQrToken(code);
        runExec(
          db,
          `INSERT INTO bookings (
            booking_code, resource_id, department_id, requested_by_user_id,
            booking_date, start_time, end_time, participants, purpose,
            priority_level, status, qr_token
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CONFIRMED', ?)`,
          [
            code,
            w.resource_id,
            w.department_id,
            w.requested_by_user_id,
            w.booking_date,
            w.start_time,
            w.end_time,
            w.participants,
            w.purpose,
            w.priority_level,
            qrToken,
          ]
        );
        runExec(db, `UPDATE waitlist SET status = 'PROMOTED' WHERE id = ?`, [w.id]);
        logAudit(db, req.auth!.userId, 'WAITLIST_PROMOTED', 'BOOKING', code, `Promoted waitlist #${w.id} to ${code}.`);
        syncResourceUtilization(db);
        return { status: 200 as const, payload: { ok: true, bookingCode: code } };
      });
      res.status(result.status).json(result.payload);
    } catch (error) {
      console.error('Promote waitlist error:', error);
      res.status(500).json({ error: 'Failed to promote waitlist entry.' });
    }
  });

  // ============================================================================
  // QR CHECK-IN, EQUIPMENT HANDOVER, MAINTENANCE TRACKER
  // ============================================================================

  router.post(
    '/qr/verify',
    requireAuth,
    requireRole('ADMIN', 'RESOURCE_MANAGER'),
    async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { qrToken, notes } = req.body as { qrToken: string; notes?: string };
      if (!qrToken?.trim()) {
        res.status(400).json({ error: 'QR pass token or booking code is required.' });
        return;
      }
      const db = await getDb();
      const result = withTransaction(db, () => {
        const clean = qrToken.trim();
        const booking = queryOne<{
          id: number;
          booking_code: string;
          qr_token: string;
          status: string;
          resource_id: number;
        }>(
          db,
          `SELECT id, booking_code, qr_token, status, resource_id FROM bookings WHERE UPPER(qr_token) = ? OR UPPER(booking_code) = ?`,
          [clean.toUpperCase(), clean.toUpperCase()]
        );
        if (!booking) {
          return { status: 404 as const, payload: { error: 'No matching digital resource pass found.' } };
        }
        if (booking.status !== 'CONFIRMED') {
          return {
            status: 400 as const,
            payload: { error: `Booking ${booking.booking_code} is ${booking.status}, not CONFIRMED.` },
          };
        }
        const existingCheckin = queryOne(db, `SELECT id FROM qr_checkins WHERE booking_id = ?`, [booking.id]);
        if (existingCheckin) {
          return { status: 409 as const, payload: { error: `Pass ${booking.booking_code} is already checked in.` } };
        }
        runExec(
          db,
          `INSERT INTO qr_checkins (booking_id, qr_token, verified_by_user_id, notes) VALUES (?, ?, ?, ?)`,
          [booking.id, booking.qr_token || booking.booking_code, req.auth!.userId, (notes || 'Verified at venue entry.').trim()]
        );
        logAudit(db, req.auth!.userId, 'QR_CHECKIN_VERIFIED', 'QR_PASS', booking.booking_code, `Verified QR check-in for ${booking.booking_code}.`);
        return { status: 201 as const, payload: { ok: true, bookingCode: booking.booking_code } };
      });
      res.status(result.status).json(result.payload);
    } catch (error) {
      console.error('QR verify error:', error);
      res.status(500).json({ error: 'QR verification failed.' });
    }
  });

  router.post(
    '/equipment',
    requireAuth,
    requireRole('ADMIN', 'RESOURCE_MANAGER'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { name, assetTag, resourceId, category } = req.body as {
          name: string;
          assetTag: string;
          resourceId?: number | null;
          category: string;
        };
        if (!name?.trim() || !assetTag?.trim()) {
          res.status(400).json({ error: 'Equipment name and asset tag are required.' });
          return;
        }
        const db = await getDb();
        withTransaction(db, () => {
          runExec(
            db,
            `INSERT INTO equipment (name, asset_tag, resource_id, category) VALUES (?, ?, ?, ?)`,
            [name.trim(), assetTag.trim().toUpperCase(), resourceId ? Number(resourceId) : null, (category || 'General').trim()]
          );
          logAudit(db, req.auth!.userId, 'EQUIPMENT_ADDED', 'EQUIPMENT', assetTag.trim().toUpperCase(), `Added ${name.trim()}.`);
        });
        res.status(201).json({ ok: true });
      } catch (error) {
        console.error('Create equipment error:', error);
        res.status(500).json({ error: 'Failed to add equipment.' });
      }
    }
  );

  router.patch(
    '/equipment/:id',
    requireAuth,
    requireRole('ADMIN', 'RESOURCE_MANAGER'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const eqId = Number(req.params.id);
        const { conditionStatus, handoverStatus, assignedToDepartmentId } = req.body as {
          conditionStatus?: string;
          handoverStatus?: string;
          assignedToDepartmentId?: number | null;
        };
        const db = await getDb();
        withTransaction(db, () => {
          runExec(
            db,
            `UPDATE equipment
             SET condition_status = COALESCE(NULLIF(?, ''), condition_status),
                 handover_status = COALESCE(NULLIF(?, ''), handover_status),
                 assigned_to_department_id = ?,
                 last_checked_at = datetime('now')
             WHERE id = ?`,
            [
              conditionStatus ?? '',
              handoverStatus ?? '',
              assignedToDepartmentId !== undefined ? assignedToDepartmentId : null,
              eqId,
            ]
          );
          logAudit(db, req.auth!.userId, 'EQUIPMENT_UPDATED', 'EQUIPMENT', eqId, `Condition: ${conditionStatus || 'unchanged'}, Handover: ${handoverStatus || 'unchanged'}.`);
        });
        res.json({ ok: true });
      } catch (error) {
        console.error('Update equipment error:', error);
        res.status(500).json({ error: 'Failed to update equipment.' });
      }
    }
  );

  router.post(
    '/maintenance',
    requireAuth,
    requireRole('ADMIN', 'RESOURCE_MANAGER'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { resourceId, title, description, startDate, endDate, technician } = req.body as {
          resourceId: number;
          title: string;
          description: string;
          startDate: string;
          endDate: string;
          technician: string;
        };
        if (!resourceId || !title?.trim() || !startDate || !endDate) {
          res.status(400).json({ error: 'Resource, title, and date window are required.' });
          return;
        }
        const db = await getDb();
        withTransaction(db, () => {
          runExec(
            db,
            `INSERT INTO maintenance (resource_id, title, description, start_date, end_date, technician, status)
             VALUES (?, ?, ?, ?, ?, ?, 'IN_PROGRESS')`,
            [Number(resourceId), title.trim(), (description || '').trim(), startDate, endDate, (technician || 'Facilities Team').trim()]
          );
          runExec(db, `UPDATE resources SET status = 'MAINTENANCE' WHERE id = ?`, [Number(resourceId)]);
          logAudit(db, req.auth!.userId, 'MAINTENANCE_STARTED', 'RESOURCE', resourceId, `${title.trim()} (${startDate} to ${endDate}).`);
        });
        res.status(201).json({ ok: true });
      } catch (error) {
        console.error('Create maintenance error:', error);
        res.status(500).json({ error: 'Failed to log maintenance.' });
      }
    }
  );

  router.patch(
    '/maintenance/:id',
    requireAuth,
    requireRole('ADMIN', 'RESOURCE_MANAGER'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const mId = Number(req.params.id);
        const { status } = req.body as { status: 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' };
        const db = await getDb();
        withTransaction(db, () => {
          const m = queryOne<{ id: number; resource_id: number }>(
            db,
            `SELECT id, resource_id FROM maintenance WHERE id = ?`,
            [mId]
          );
          if (!m) return;
          runExec(db, `UPDATE maintenance SET status = ? WHERE id = ?`, [status, mId]);
          if (status === 'COMPLETED') {
            runExec(db, `UPDATE resources SET status = 'AVAILABLE' WHERE id = ?`, [m.resource_id]);
          } else if (status === 'IN_PROGRESS') {
            runExec(db, `UPDATE resources SET status = 'MAINTENANCE' WHERE id = ?`, [m.resource_id]);
          }
          logAudit(db, req.auth!.userId, 'MAINTENANCE_UPDATED', 'MAINTENANCE', mId, `Status updated to ${status}.`);
        });
        res.json({ ok: true });
      } catch (error) {
        console.error('Update maintenance error:', error);
        res.status(500).json({ error: 'Failed to update maintenance status.' });
      }
    }
  );

  // ============================================================================
  // RESOURCE, DEPARTMENT, USER & PRIORITY CRUD
  // ============================================================================

  router.post(
    '/resources',
    requireAuth,
    requireRole('ADMIN'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { name, categoryId, capacity, location, building, floor, status, equipmentNotes } = req.body as {
          name: string;
          categoryId: number;
          capacity: number;
          location: string;
          building: string;
          floor: string;
          status?: string;
          equipmentNotes?: string;
        };
        if (!name?.trim() || !categoryId || !capacity || !location?.trim()) {
          res.status(400).json({ error: 'Name, category, capacity, and location are required.' });
          return;
        }
        const db = await getDb();
        const created = withTransaction(db, () => {
          const result = runExec(
            db,
            `INSERT INTO resources (name, category_id, capacity, location, building, floor, map_x, map_y, status, manager_user_id, equipment_notes)
             VALUES (?, ?, ?, ?, ?, ?, 50, 50, ?, 2, ?)`,
            [
              name.trim(),
              Number(categoryId),
              Math.max(1, Number(capacity)),
              location.trim(),
              (building || 'Main Campus').trim(),
              (floor || '1st Floor').trim(),
              status === 'MAINTENANCE' ? 'MAINTENANCE' : 'AVAILABLE',
              (equipmentNotes || '').trim(),
            ]
          );
          logAudit(db, req.auth!.userId, 'RESOURCE_ADDED', 'RESOURCE', result.lastInsertRowid, `Added ${name.trim()}.`);
          return queryOne(db, `SELECT * FROM resources WHERE id = ?`, [result.lastInsertRowid]);
        });
        res.status(201).json({ resource: created });
      } catch (error) {
        console.error('Create resource error:', error);
        res.status(500).json({ error: 'Failed to add resource.' });
      }
    }
  );

  router.patch(
    '/resources/:id',
    requireAuth,
    requireRole('ADMIN', 'RESOURCE_MANAGER'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const resourceId = Number(req.params.id);
        const { name, categoryId, capacity, location, building, floor, status, equipmentNotes } = req.body as {
          name?: string;
          categoryId?: number;
          capacity?: number;
          location?: string;
          building?: string;
          floor?: string;
          status?: string;
          equipmentNotes?: string;
        };
        const db = await getDb();
        const updated = withTransaction(db, () => {
          runExec(
            db,
            `UPDATE resources
             SET name = COALESCE(NULLIF(?, ''), name),
                 category_id = COALESCE(?, category_id),
                 capacity = COALESCE(?, capacity),
                 location = COALESCE(NULLIF(?, ''), location),
                 building = COALESCE(NULLIF(?, ''), building),
                 floor = COALESCE(NULLIF(?, ''), floor),
                 status = COALESCE(NULLIF(?, ''), status),
                 equipment_notes = COALESCE(?, equipment_notes)
             WHERE id = ?`,
            [
              name?.trim() ?? '',
              categoryId ? Number(categoryId) : null,
              capacity ? Math.max(1, Number(capacity)) : null,
              location?.trim() ?? '',
              building?.trim() ?? '',
              floor?.trim() ?? '',
              status === 'AVAILABLE' || status === 'MAINTENANCE' ? status : '',
              equipmentNotes !== undefined ? equipmentNotes.trim() : null,
              resourceId,
            ]
          );
          logAudit(db, req.auth!.userId, 'RESOURCE_UPDATED', 'RESOURCE', resourceId, `Updated resource #${resourceId}.`);
          return queryOne(db, `SELECT * FROM resources WHERE id = ?`, [resourceId]);
        });
        res.json({ resource: updated });
      } catch (error) {
        console.error('Update resource error:', error);
        res.status(500).json({ error: 'Failed to update resource.' });
      }
    }
  );

  router.delete(
    '/resources/:id',
    requireAuth,
    requireRole('ADMIN'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const resourceId = Number(req.params.id);
        const db = await getDb();
        withTransaction(db, () => {
          runExec(db, `DELETE FROM resources WHERE id = ?`, [resourceId]);
          logAudit(db, req.auth!.userId, 'RESOURCE_DELETED', 'RESOURCE', resourceId, `Deleted resource #${resourceId}.`);
          syncResourceUtilization(db);
        });
        res.json({ ok: true });
      } catch (error) {
        console.error('Delete resource error:', error);
        res.status(500).json({ error: 'Failed to delete resource.' });
      }
    }
  );

  router.post(
    '/departments',
    requireAuth,
    requireRole('ADMIN'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { name, code, headName, contactEmail, building } = req.body as {
          name: string;
          code: string;
          headName: string;
          contactEmail: string;
          building: string;
        };
        if (!name?.trim() || !code?.trim() || !headName?.trim() || !contactEmail?.trim()) {
          res.status(400).json({ error: 'All department fields are required.' });
          return;
        }
        const db = await getDb();
        const dept = withTransaction(db, () => {
          const result = runExec(
            db,
            `INSERT INTO departments (name, code, head_name, contact_email, building) VALUES (?, ?, ?, ?, ?)`,
            [name.trim(), code.trim().toUpperCase(), headName.trim(), contactEmail.trim().toLowerCase(), (building || 'Main Block').trim()]
          );
          logAudit(db, req.auth!.userId, 'DEPARTMENT_CREATED', 'DEPARTMENT', result.lastInsertRowid, `Created ${name.trim()}.`);
          return queryOne(db, `SELECT * FROM departments WHERE id = ?`, [result.lastInsertRowid]);
        });
        res.status(201).json({ department: dept });
      } catch (error) {
        console.error('Create department error:', error);
        res.status(500).json({ error: 'Failed to create department.' });
      }
    }
  );

  router.patch(
    '/departments/:id',
    requireAuth,
    requireRole('ADMIN'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const deptId = Number(req.params.id);
        const { name, code, headName, contactEmail, building, activeStatus } = req.body as {
          name?: string;
          code?: string;
          headName?: string;
          contactEmail?: string;
          building?: string;
          activeStatus?: number;
        };
        const db = await getDb();
        const dept = withTransaction(db, () => {
          runExec(
            db,
            `UPDATE departments
             SET name = COALESCE(NULLIF(?, ''), name),
                 code = COALESCE(NULLIF(?, ''), code),
                 head_name = COALESCE(NULLIF(?, ''), head_name),
                 contact_email = COALESCE(NULLIF(?, ''), contact_email),
                 building = COALESCE(NULLIF(?, ''), building),
                 active_status = COALESCE(?, active_status)
             WHERE id = ?`,
            [
              name?.trim() ?? '',
              code?.trim().toUpperCase() ?? '',
              headName?.trim() ?? '',
              contactEmail?.trim().toLowerCase() ?? '',
              building?.trim() ?? '',
              activeStatus !== undefined ? Number(activeStatus) : null,
              deptId,
            ]
          );
          logAudit(db, req.auth!.userId, 'DEPARTMENT_UPDATED', 'DEPARTMENT', deptId, `Updated department #${deptId}.`);
          return queryOne(db, `SELECT * FROM departments WHERE id = ?`, [deptId]);
        });
        res.json({ department: dept });
      } catch (error) {
        console.error('Update department error:', error);
        res.status(500).json({ error: 'Failed to update department.' });
      }
    }
  );

  router.post(
    '/users',
    requireAuth,
    requireRole('ADMIN'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { fullName, email, password, role, departmentId, avatarTitle } = req.body as {
          fullName: string;
          email: string;
          password: string;
          role: 'ADMIN' | 'DEPARTMENT' | 'RESOURCE_MANAGER';
          departmentId?: number | null;
          avatarTitle?: string;
        };
        if (!fullName?.trim() || !email?.trim() || !password || password.length < 6) {
          res.status(400).json({ error: 'Name, email, and password (min 6 chars) are required.' });
          return;
        }
        const safeRole = ['ADMIN', 'DEPARTMENT', 'RESOURCE_MANAGER'].includes(role) ? role : 'DEPARTMENT';
        const db = await getDb();
        const created = withTransaction(db, () => {
          const result = runExec(
            db,
            `INSERT INTO users (full_name, email, password_hash, role, department_id, avatar_title)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
              fullName.trim(),
              email.trim().toLowerCase(),
              hashPassword(password),
              safeRole,
              safeRole === 'DEPARTMENT' ? Number(departmentId || 1) : null,
              (avatarTitle || 'Campus Coordinator').trim(),
            ]
          );
          return queryOne(
            db,
            `SELECT u.id, u.full_name, u.email, u.role, u.department_id,
                    d.name AS department_name, u.avatar_title, u.created_at
             FROM users u
             LEFT JOIN departments d ON d.id = u.department_id
             WHERE u.id = ?`,
            [result.lastInsertRowid]
          );
        });
        res.status(201).json({ user: created });
      } catch (error) {
        console.error('Create user error:', error);
        res.status(500).json({ error: 'Failed to create account.' });
      }
    }
  );

  router.patch(
    '/priorities/:level',
    requireAuth,
    requireRole('ADMIN'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const level = Number(req.params.level);
        const { autoEscalate } = req.body as { autoEscalate?: boolean };
        const db = await getDb();
        const updated = withTransaction(db, () => {
          runExec(
            db,
            `UPDATE booking_priorities SET auto_escalate = COALESCE(?, auto_escalate) WHERE level = ?`,
            [autoEscalate !== undefined ? (autoEscalate ? 1 : 0) : null, level]
          );
          return queryOne(db, `SELECT * FROM booking_priorities WHERE level = ?`, [level]);
        });
        res.json({ priority: updated });
      } catch (error) {
        console.error('Priority update error:', error);
        res.status(500).json({ error: 'Failed to update priority.' });
      }
    }
  );

  // ============================================================================
  // GEMINI AI ASSISTANT & EVENT PLANNER (Server-side @google/genai)
  // ============================================================================

  router.post('/ai/assistant', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { prompt } = req.body as { prompt?: string };
      if (!prompt?.trim()) {
        res.status(400).json({ error: 'Prompt is required.' });
        return;
      }
      const db = await getDb();
      const resources = queryAll<{ name: string; capacity: number; location: string; status: string }>(
        db,
        `SELECT name, capacity, location, status FROM resources`
      );
      const bookings = queryAll<{
        resource_name: string;
        booking_date: string;
        start_time: string;
        end_time: string;
        status: string;
      }>(
        db,
        `SELECT r.name AS resource_name, b.booking_date, b.start_time, b.end_time, b.status
         FROM bookings b JOIN resources r ON r.id = b.resource_id
         WHERE b.status IN ('CONFIRMED', 'PENDING')`
      );
      const resourcesSummary = resources
        .map((r) => `- ${r.name} (Cap ${r.capacity}, ${r.location}, Status: ${r.status})`)
        .join('\n');
      const bookingsSummary = bookings
        .map((b) => `- ${b.resource_name}: ${b.booking_date} ${b.start_time}-${b.end_time} (${b.status})`)
        .join('\n');

      const result = await runBookingAssistant({
        prompt: prompt.trim(),
        resourcesSummary,
        bookingsSummary,
      });
      res.json(result);
    } catch (error: unknown) {
      console.error('AI assistant error:', error);
      const message = error instanceof Error ? error.message : 'AI assistant request failed.';
      res.status(502).json({ error: message });
    }
  });

  router.post('/ai/event-planner', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { eventTitle, eventDescription, attendees, targetDate } = req.body as {
        eventTitle: string;
        eventDescription: string;
        attendees: number;
        targetDate: string;
      };
      if (!eventTitle?.trim() || !eventDescription?.trim()) {
        res.status(400).json({ error: 'Event title and description are required.' });
        return;
      }
      const db = await getDb();
      const resources = queryAll<{ name: string; capacity: number; location: string; status: string }>(
        db,
        `SELECT name, capacity, location, status FROM resources WHERE status = 'AVAILABLE'`
      );
      const resourcesSummary = resources
        .map((r) => `- ${r.name} (Cap ${r.capacity}, ${r.location})`)
        .join('\n');

      const plan = await runEventPlanner({
        eventTitle: eventTitle.trim(),
        eventDescription: eventDescription.trim(),
        attendees: Math.max(1, Number(attendees || 50)),
        targetDate: targetDate || new Date().toISOString().slice(0, 10),
        resourcesSummary,
      });
      res.json(plan);
    } catch (error: unknown) {
      console.error('AI event planner error:', error);
      const message = error instanceof Error ? error.message : 'AI event planner request failed.';
      res.status(502).json({ error: message });
    }
  });

  // ============================================================================
  // NOTIFICATIONS & REPORTS
  // ============================================================================

  router.patch('/notifications/:id/read', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const auth = req.auth!;
      const notifId = Number(req.params.id);
      const db = await getDb();
      runExec(
        db,
        `UPDATE notifications SET is_read = 1
         WHERE id = ?
           AND (
             recipient_user_id = ?
             OR (recipient_role = ? AND (recipient_department_id IS NULL OR recipient_department_id = ?))
             OR (? = 'ADMIN')
           )`,
        [notifId, auth.userId, auth.role, auth.departmentId ?? -1, auth.role]
      );
      persistDb(db);
      res.json({ ok: true });
    } catch (error) {
      console.error('Mark notification read error:', error);
      res.status(500).json({ error: 'Failed to mark notification read.' });
    }
  });

  router.post('/notifications/read-all', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const auth = req.auth!;
      const db = await getDb();
      runExec(
        db,
        `UPDATE notifications SET is_read = 1
         WHERE (recipient_user_id = ?)
            OR (recipient_role = ? AND (recipient_department_id IS NULL OR recipient_department_id = ?))
            OR (? = 'ADMIN')`,
        [auth.userId, auth.role, auth.departmentId ?? -1, auth.role]
      );
      persistDb(db);
      res.json({ ok: true });
    } catch (error) {
      console.error('Read all notifications error:', error);
      res.status(500).json({ error: 'Failed to mark all notifications read.' });
    }
  });

  router.get('/reports', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const period = String(req.query.period || 'weekly');
      const daysBack = period === 'daily' ? 1 : period === 'monthly' ? 30 : 7;
      const now = new Date();
      const start = new Date(now);
      start.setDate(start.getDate() - daysBack);
      const startStr = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;

      const db = await getDb();
      const rows = queryAll(
        db,
        `SELECT b.booking_code, b.booking_date, b.start_time, b.end_time,
                r.name AS resource_name, c.name AS category_name,
                d.name AS department_name, b.purpose, b.priority_level,
                bp.name AS priority_name, b.participants, b.status
         FROM bookings b
         JOIN resources r ON r.id = b.resource_id
         JOIN categories c ON c.id = r.category_id
         JOIN departments d ON d.id = b.department_id
         JOIN booking_priorities bp ON bp.level = b.priority_level
         WHERE b.booking_date >= ?
         ORDER BY b.booking_date DESC, b.start_time ASC`,
        [startStr]
      );
      res.json({ period, generatedAt: new Date().toISOString(), startDate: startStr, rows });
    } catch (error) {
      console.error('Reports error:', error);
      res.status(500).json({ error: 'Failed to generate report.' });
    }
  });

  return router;
}

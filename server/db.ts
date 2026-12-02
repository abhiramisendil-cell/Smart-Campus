import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';
import { hashPassword } from './security.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'campusora.db');
const SCHEMA_VERSION = 2;

let dbInstance: Database | null = null;
let initPromise: Promise<Database> | null = null;

export function persistDb(db: Database): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const binary = db.export();
  const tempFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tempFile, Buffer.from(binary));
  fs.renameSync(tempFile, DB_FILE);
}

export function queryAll<T = Record<string, unknown>>(
  db: Database,
  sql: string,
  params: SqlValue[] = []
): T[] {
  const stmt = db.prepare(sql);
  try {
    if (params.length > 0) {
      stmt.bind(params);
    }
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    return rows;
  } finally {
    stmt.free();
  }
}

export function queryOne<T = Record<string, unknown>>(
  db: Database,
  sql: string,
  params: SqlValue[] = []
): T | undefined {
  const rows = queryAll<T>(db, sql, params);
  return rows[0];
}

export function runExec(
  db: Database,
  sql: string,
  params: SqlValue[] = []
): { lastInsertRowid: number; changes: number } {
  const stmt = db.prepare(sql);
  try {
    if (params.length > 0) {
      stmt.bind(params);
    }
    stmt.step();
  } finally {
    stmt.free();
  }
  const idRow = queryOne<{ id: number }>(db, 'SELECT last_insert_rowid() AS id');
  const changesRow = queryOne<{ changes: number }>(db, 'SELECT changes() AS changes');
  return {
    lastInsertRowid: Number(idRow?.id ?? 0),
    changes: Number(changesRow?.changes ?? 0),
  };
}

export function withTransaction<T>(db: Database, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    persistDb(db);
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore rollback errors
    }
    throw error;
  }
}

export function logAudit(
  db: Database,
  userId: number | null,
  action: string,
  entityType: string,
  entityId: string | number,
  details: string
): void {
  runExec(
    db,
    `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?)`,
    [userId, action, entityType, String(entityId), details]
  );
}

function getRelativeDate(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function createSchema(db: Database): void {
  db.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS departments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      code TEXT NOT NULL UNIQUE,
      head_name TEXT NOT NULL,
      contact_email TEXT NOT NULL,
      building TEXT NOT NULL,
      active_status INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('ADMIN', 'DEPARTMENT', 'RESOURCE_MANAGER')),
      department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
      avatar_title TEXT NOT NULL DEFAULT 'Campus Coordinator',
      reset_token_hash TEXT,
      reset_token_expires TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL,
      icon_key TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS resources (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
      capacity INTEGER NOT NULL CHECK (capacity > 0),
      location TEXT NOT NULL,
      building TEXT NOT NULL,
      floor TEXT NOT NULL,
      map_x INTEGER NOT NULL DEFAULT 50,
      map_y INTEGER NOT NULL DEFAULT 50,
      status TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE', 'MAINTENANCE')),
      manager_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      equipment_notes TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS booking_priorities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      level INTEGER NOT NULL UNIQUE CHECK (level BETWEEN 1 AND 5),
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      auto_escalate INTEGER NOT NULL DEFAULT 0,
      override_requires_admin INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_code TEXT NOT NULL UNIQUE,
      resource_id INTEGER NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
      department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
      requested_by_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      booking_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      participants INTEGER NOT NULL CHECK (participants > 0),
      purpose TEXT NOT NULL,
      priority_level INTEGER NOT NULL REFERENCES booking_priorities(level),
      additional_requirements TEXT NOT NULL DEFAULT '',
      bundle_group_id TEXT,
      is_shared INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED', 'CONFLICT_HOLD')),
      conflict_notes TEXT NOT NULL DEFAULT '',
      qr_token TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS conflict_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      incoming_booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      existing_booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      resource_id INTEGER NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
      booking_date TEXT NOT NULL,
      overlap_start TEXT NOT NULL,
      overlap_end TEXT NOT NULL,
      incoming_priority INTEGER NOT NULL,
      existing_priority INTEGER NOT NULL,
      recommended_winner_booking_id INTEGER,
      resolution_action TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
      explanation TEXT NOT NULL,
      resolved_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      resolved_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipient_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      recipient_department_id INTEGER REFERENCES departments(id) ON DELETE CASCADE,
      recipient_role TEXT,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      related_booking_id INTEGER REFERENCES bookings(id) ON DELETE SET NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS maintenance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      resource_id INTEGER NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      technician TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED', 'IN_PROGRESS', 'COMPLETED')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS equipment (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      asset_tag TEXT NOT NULL UNIQUE,
      resource_id INTEGER REFERENCES resources(id) ON DELETE SET NULL,
      category TEXT NOT NULL,
      condition_status TEXT NOT NULL DEFAULT 'OPTIMAL' CHECK (condition_status IN ('OPTIMAL', 'FAIR', 'SERVICE_DUE')),
      handover_status TEXT NOT NULL DEFAULT 'IN_STORAGE' CHECK (handover_status IN ('IN_STORAGE', 'CHECKED_OUT', 'RETURNED')),
      assigned_to_department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
      last_checked_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS rescheduling (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      requested_by_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      original_date TEXT NOT NULL,
      original_start_time TEXT NOT NULL,
      original_end_time TEXT NOT NULL,
      new_date TEXT NOT NULL,
      new_start_time TEXT NOT NULL,
      new_end_time TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
      conflict_detected INTEGER NOT NULL DEFAULT 0,
      reviewed_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      reviewed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS resource_utilization (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      resource_id INTEGER NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
      period_date TEXT NOT NULL,
      booked_hours REAL NOT NULL DEFAULT 0,
      available_hours REAL NOT NULL DEFAULT 12,
      utilization_pct REAL NOT NULL DEFAULT 0,
      booking_count INTEGER NOT NULL DEFAULT 0,
      UNIQUE(resource_id, period_date)
    );

    CREATE TABLE IF NOT EXISTS qr_checkins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      qr_token TEXT NOT NULL UNIQUE,
      checked_in_at TEXT NOT NULL DEFAULT (datetime('now')),
      verified_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      notes TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      details TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cancellation_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      cancelled_by_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reason TEXT NOT NULL,
      cancelled_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS waitlist (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      resource_id INTEGER NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
      department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
      requested_by_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      booking_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      participants INTEGER NOT NULL,
      purpose TEXT NOT NULL,
      priority_level INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'WAITING' CHECK (status IN ('WAITING', 'NOTIFIED', 'PROMOTED', 'CANCELLED')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS resource_swaps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      proposing_booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      target_booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      proposed_by_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'COMPLETED', 'DECLINED')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      resolved_at TEXT
    );
  `);
}

function seedDemoData(db: Database): void {
  const existing = queryOne<{ count: number }>(db, 'SELECT COUNT(*) AS count FROM departments');
  if ((existing?.count ?? 0) > 0) {
    return;
  }

  const today = getRelativeDate(0);
  const tomorrow = getRelativeDate(1);
  const day2 = getRelativeDate(2);
  const day3 = getRelativeDate(3);
  const yesterday = getRelativeDate(-1);
  const twoDaysAgo = getRelativeDate(-2);
  const threeDaysAgo = getRelativeDate(-3);
  const fourDaysAgo = getRelativeDate(-4);

  withTransaction(db, () => {
    // 1. Departments
    const departmentsData = [
      ['Computer Science', 'CSE', 'Dr. Arjun Nair', 'cs@campusora.com', 'Turing Block'],
      ['Commerce', 'COM', 'Prof. Meera Krishnan', 'commerce@campusora.com', 'Adam Smith Wing'],
      ['Management', 'MGT', 'Dr. Rohan Deshmukh', 'management@campusora.com', 'Executive Center'],
      ['Mathematics', 'MAT', 'Dr. Kavita Iyer', 'math@campusora.com', 'Euler Hall'],
      ['Electronics', 'ECE', 'Prof. Siddharth Verma', 'ece@campusora.com', 'Maxwell Tower'],
    ];
    for (const [name, code, head, email, building] of departmentsData) {
      runExec(
        db,
        `INSERT INTO departments (name, code, head_name, contact_email, building) VALUES (?, ?, ?, ?, ?)`,
        [name, code, head, email, building]
      );
    }

    // 2. Users with scrypt-hashed demo passwords requested by prompt
    const adminHash = hashPassword('Admin@123');
    const deptHash = hashPassword('Campus@123');
    const managerHash = hashPassword('Manager@123');

    const usersData: Array<[string, string, string, string, number | null, string]> = [
      ['Dr. Elena Vance', 'admin@campusora.com', adminHash, 'ADMIN', null, 'Administrator'],
      ['Marcus Sterling', 'manager@campusora.com', managerHash, 'RESOURCE_MANAGER', null, 'Resource Manager'],
      ['Dr. Arjun Nair', 'cs@campusora.com', deptHash, 'DEPARTMENT', 1, 'Computer Science Dept'],
      ['Prof. Meera Krishnan', 'commerce@campusora.com', deptHash, 'DEPARTMENT', 2, 'Commerce Dept'],
      ['Dr. Rohan Deshmukh', 'management@campusora.com', deptHash, 'DEPARTMENT', 3, 'Management Dept'],
      ['Dr. Kavita Iyer', 'math@campusora.com', deptHash, 'DEPARTMENT', 4, 'Mathematics Dept'],
      ['Prof. Siddharth Verma', 'ece@campusora.com', deptHash, 'DEPARTMENT', 5, 'Electronics Dept'],
    ];
    for (const [fullName, email, pwHash, role, deptId, title] of usersData) {
      runExec(
        db,
        `INSERT INTO users (full_name, email, password_hash, role, department_id, avatar_title) VALUES (?, ?, ?, ?, ?, ?)`,
        [fullName, email, pwHash, role, deptId, title]
      );
    }

    // 3. Categories
    const categoriesData = [
      ['Seminar Halls', 'Large tiered auditoriums and academic presentation venues', 'building'],
      ['Laboratories', 'High-density computing and technical hardware laboratories', 'cpu'],
      ['Projectors & AV', 'Portable 4K laser projection and wireless presentation kits', 'projector'],
      ['Conference Rooms', 'Executive boardrooms and departmental council chambers', 'users'],
      ['Classrooms', 'Interactive digital whiteboards and hybrid lecture suites', 'monitor'],
    ];
    for (const [name, desc, icon] of categoriesData) {
      runExec(
        db,
        `INSERT INTO categories (name, description, icon_key) VALUES (?, ?, ?)`,
        [name, desc, icon]
      );
    }

    // 4. Resources with campus map coordinates (map_x, map_y percentages)
    const resourcesData: Array<
      [string, number, number, string, string, string, number, number, string, number, string, string]
    > = [
      [
        'Seminar Hall 1',
        1,
        180,
        'Main Academic Block · Ground Wing',
        'Main Academic Block',
        'Ground Floor',
        32,
        28,
        'AVAILABLE',
        2,
        'Dual 4K Laser Projectors, Line-Array Audio, Recording Booth',
        '/src/assets/images/seminar_hall_preview_1796186011216.jpg',
      ],
      [
        'Seminar Hall 2',
        1,
        120,
        'Innovation Center · Level 2',
        'Innovation Center',
        '2nd Floor',
        56,
        24,
        'AVAILABLE',
        2,
        'Wireless Casting, Lecture Capture Camera, 120 Tiered Seats',
        '/src/assets/images/seminar_hall_preview_1796186011216.jpg',
      ],
      [
        'Computer Lab 1',
        2,
        64,
        'Turing Block · Room 204',
        'Turing Block',
        '2nd Floor',
        66,
        46,
        'AVAILABLE',
        2,
        '64 Dual-Monitor Workstations, 10Gbps Fiber',
        '/src/assets/images/computer_lab_preview_1796186010868.jpg',
      ],
      [
        'Computer Lab 2',
        2,
        48,
        'Turing Block · Room 302',
        'Turing Block',
        '3rd Floor',
        76,
        60,
        'AVAILABLE',
        2,
        '48 GPU Compute Nodes, CUDA & Data Science Stack',
        '/src/assets/images/computer_lab_preview_1796186010868.jpg',
      ],
      [
        'Projector 1',
        3,
        1,
        'Central AV Desk · Bay A',
        'Main Academic Block',
        '1st Floor',
        24,
        58,
        'AVAILABLE',
        2,
        'Epson EB-L630U 6200-Lumen Laser Projector + Tripod Kit',
        '',
      ],
      [
        'Projector 2',
        3,
        1,
        'Central AV Desk · Bay B',
        'Main Academic Block',
        '1st Floor',
        22,
        72,
        'MAINTENANCE',
        2,
        'Optoma UHD Short-Throw Unit · Lamp Calibration',
        '',
      ],
      [
        'Conference Room',
        4,
        28,
        'Executive Center · Suite 401',
        'Executive Center',
        '4th Floor',
        74,
        78,
        'AVAILABLE',
        2,
        '4K Polycom Telepresence, Acoustic Glass, Boardroom Table',
        '',
      ],
      [
        'Digital Classroom',
        5,
        75,
        'Euler Hall · Room 108',
        'Euler Hall',
        '1st Floor',
        45,
        68,
        'AVAILABLE',
        2,
        'Interactive 86-inch Touch Display, Hybrid Zoom Ceiling Mics',
        '',
      ],
    ];
    for (const r of resourcesData) {
      runExec(
        db,
        `INSERT INTO resources (
          name, category_id, capacity, location, building, floor,
          map_x, map_y, status, manager_user_id, equipment_notes, image_url
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        r
      );
    }

    // 5. Booking Priorities
    const prioritiesData: Array<[number, string, string, number, number]> = [
      [1, 'Academic Examinations', 'End-semester exams, viva voce, and proctored assessments.', 1, 1],
      [2, 'Important Academic Activities', 'Accreditation reviews, keynote symposia, core labs.', 1, 1],
      [3, 'Official College Events', 'Convocations, assemblies, and inter-collegiate events.', 0, 1],
      [4, 'Student Project Activities', 'Capstone demos, robotics workshops, and hackathons.', 0, 1],
      [5, 'Regular Department Meetings', 'Routine faculty stand-ups and internal reviews.', 0, 1],
    ];
    for (const [level, name, desc, autoEsc, adminOverride] of prioritiesData) {
      runExec(
        db,
        `INSERT INTO booking_priorities (level, name, description, auto_escalate, override_requires_admin)
         VALUES (?, ?, ?, ?, ?)`,
        [level, name, desc, autoEsc, adminOverride]
      );
    }

    // 6. Bookings (rich set across categories & statuses)
    const bookingsData: Array<
      [string, number, number, number, string, string, string, number, string, number, string, number, string, string, string]
    > = [
      [
        'CMP-2026-101',
        1,
        2,
        4,
        today,
        '11:00',
        '13:00',
        140,
        'Commerce Mid-Term Briefing',
        5,
        'Podium mic & 2 wireless handhelds',
        0,
        'CONFIRMED',
        '',
        'QR-CMP-101-A9F2',
      ],
      [
        'CMP-2026-102',
        1,
        1,
        3,
        today,
        '10:00',
        '12:00',
        165,
        'AI & Innovation Seminar',
        1,
        'Exam clock display & dual 4K projection',
        0,
        'CONFLICT_HOLD',
        'Priority 1 Academic Examination overlaps Commerce Priority 5 briefing (11:00–12:00).',
        'QR-CMP-102-B7C4',
      ],
      [
        'CMP-2026-103',
        3,
        1,
        3,
        today,
        '09:00',
        '11:30',
        58,
        'Distributed Systems Practical Exam',
        1,
        'Docker sandbox image preloaded',
        0,
        'CONFIRMED',
        '',
        'QR-CMP-103-C4E1',
      ],
      [
        'CMP-2026-104',
        4,
        5,
        7,
        today,
        '14:00',
        '16:30',
        42,
        'Workshop on Data Science',
        2,
        'GPU cluster & Python notebooks',
        1,
        'CONFIRMED',
        '',
        'QR-CMP-104-D8A0',
      ],
      [
        'CMP-2026-105',
        7,
        3,
        5,
        today,
        '15:00',
        '17:00',
        22,
        'Department Meeting',
        5,
        'Polycom bridge',
        0,
        'PENDING',
        '',
        'QR-CMP-105-E1F9',
      ],
      [
        'CMP-2026-106',
        8,
        4,
        6,
        today,
        '10:00',
        '12:00',
        68,
        'Linear Algebra Honors Colloquium',
        2,
        'Stylus calibration for touch board',
        1,
        'CONFIRMED',
        '',
        'QR-CMP-106-F2B3',
      ],
      [
        'CMP-2026-107',
        2,
        3,
        5,
        tomorrow,
        '09:30',
        '12:30',
        95,
        'Annual Entrepreneurship Summit',
        3,
        'Stage lighting & livestream encoder',
        0,
        'CONFIRMED',
        '',
        'QR-CMP-107-G7D5',
      ],
      [
        'CMP-2026-108',
        3,
        4,
        6,
        tomorrow,
        '13:00',
        '15:00',
        45,
        'Numerical Computing Capstone',
        4,
        'JupyterHub sandbox',
        0,
        'PENDING',
        '',
        'QR-CMP-108-H6C8',
      ],
      [
        'CMP-2026-109',
        5,
        2,
        4,
        tomorrow,
        '10:00',
        '13:00',
        1,
        'FinTech Case Study Pitch',
        4,
        'HDMI-C adapter + extension reel',
        0,
        'CONFIRMED',
        '',
        'QR-CMP-109-J5E2',
      ],
      [
        'CMP-2026-110',
        1,
        5,
        7,
        day2,
        '10:00',
        '13:00',
        150,
        'IEEE Robotics Symposium',
        3,
        'Dual projection & stage risers',
        0,
        'CONFIRMED',
        '',
        'QR-CMP-110-K4A7',
      ],
      [
        'CMP-2026-111',
        7,
        1,
        3,
        day3,
        '11:00',
        '12:30',
        18,
        'AI Curriculum Committee Sync',
        5,
        'Whiteboard markers',
        0,
        'PENDING',
        '',
        'QR-CMP-111-L3F1',
      ],
      [
        'CMP-2026-112',
        2,
        2,
        4,
        yesterday,
        '14:00',
        '16:00',
        105,
        'Corporate Taxation Lecture',
        2,
        'Recording enabled',
        0,
        'CONFIRMED',
        '',
        'QR-CMP-112-M2C9',
      ],
      [
        'CMP-2026-113',
        4,
        1,
        3,
        twoDaysAgo,
        '09:00',
        '12:00',
        46,
        'ML Model Benchmarking Sprint',
        4,
        'GPU cluster reservation',
        0,
        'CONFIRMED',
        '',
        'QR-CMP-113-N1B4',
      ],
      [
        'CMP-2026-114',
        8,
        3,
        5,
        threeDaysAgo,
        '10:00',
        '13:00',
        62,
        'Operations Analytics Lab',
        2,
        'Hybrid Zoom mic',
        0,
        'CONFIRMED',
        '',
        'QR-CMP-114-P8D6',
      ],
      [
        'CMP-2026-115',
        8,
        3,
        5,
        fourDaysAgo,
        '15:00',
        '16:30',
        50,
        'Supply Chain Simulation Debrief',
        5,
        'None',
        0,
        'CANCELLED',
        '',
        'QR-CMP-115-Q9E0',
      ],
    ];

    for (const b of bookingsData) {
      runExec(
        db,
        `INSERT INTO bookings (
          booking_code, resource_id, department_id, requested_by_user_id,
          booking_date, start_time, end_time, participants, purpose,
          priority_level, additional_requirements, is_shared, status, conflict_notes, qr_token
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        b
      );
    }

    // 7. Conflict Record
    runExec(
      db,
      `INSERT INTO conflict_records (
        incoming_booking_id, existing_booking_id, resource_id, booking_date,
        overlap_start, overlap_end, incoming_priority, existing_priority,
        recommended_winner_booking_id, resolution_action, explanation
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        2,
        1,
        1,
        today,
        '11:00',
        '12:00',
        1,
        5,
        2,
        'PENDING_ADMIN_OVERRIDE',
        'Priority 1 (Academic Examinations — Computer Science) overlaps Priority 5 (Regular Department Meetings — Commerce) on Seminar Hall 1. Existing confirmed booking stays protected until Admin override.',
      ]
    );

    // 8. Maintenance
    runExec(
      db,
      `INSERT INTO maintenance (resource_id, title, description, start_date, end_date, technician, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        6,
        'Projector Maintenance',
        'Laser phosphor optical calibration and thermal fan replacement for Projector 2.',
        today,
        day2,
        'R. Kulkarni (AV Engineering)',
        'IN_PROGRESS',
      ]
    );
    runExec(
      db,
      `INSERT INTO maintenance (resource_id, title, description, start_date, end_date, technician, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        3,
        'Workstation BIOS & GPU Driver Patch',
        'Scheduled weekend patch window across 64 workstations in Computer Lab 1.',
        day3,
        day3,
        'Systems Infrastructure Team',
        'SCHEDULED',
      ]
    );

    // 9. Equipment Inventory
    const equipmentData: Array<[string, string, number | null, string, string, string, number | null]> = [
      ['Epson EB-L630U 4K Laser Projector', 'AV-PROJ-001', 5, 'Projection', 'OPTIMAL', 'CHECKED_OUT', 2],
      ['Optoma UHD Short-Throw Unit', 'AV-PROJ-002', 6, 'Projection', 'SERVICE_DUE', 'IN_STORAGE', null],
      ['Sennheiser Dual Wireless Mic Kit', 'AV-AUD-014', 1, 'Audio', 'OPTIMAL', 'IN_STORAGE', 1],
      ['Polycom Studio X50 Telepresence', 'AV-CONF-009', 7, 'Conferencing', 'OPTIMAL', 'IN_STORAGE', null],
      ['NVIDIA RTX Workstation Node Bank', 'IT-GPU-048', 4, 'Computing', 'OPTIMAL', 'IN_STORAGE', 5],
      ['Wacom Interactive 86" Pen Kit', 'AV-CLS-021', 8, 'Classroom Tech', 'FAIR', 'IN_STORAGE', 4],
    ];
    for (const eq of equipmentData) {
      runExec(
        db,
        `INSERT INTO equipment (name, asset_tag, resource_id, category, condition_status, handover_status, assigned_to_department_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        eq
      );
    }

    // 10. Rescheduling & Cancellation
    runExec(
      db,
      `INSERT INTO rescheduling (
        booking_id, requested_by_user_id, original_date, original_start_time, original_end_time,
        new_date, new_start_time, new_end_time, reason, status, conflict_detected
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        7,
        5,
        tomorrow,
        '09:30',
        '12:30',
        day2,
        '14:00',
        '17:00',
        'Keynote speaker arrives afternoon of Day 2.',
        'PENDING',
        0,
      ]
    );

    runExec(
      db,
      `INSERT INTO cancellation_history (booking_id, cancelled_by_user_id, reason) VALUES (?, ?, ?)`,
      [15, 5, 'Faculty speaker rescheduled travel itinerary.']
    );

    // 11. QR Check-in sample
    runExec(
      db,
      `INSERT INTO qr_checkins (booking_id, qr_token, verified_by_user_id, notes) VALUES (?, ?, ?, ?)`,
      [3, 'QR-CMP-103-C4E1', 2, 'Lab doors unlocked and 58 student seats verified at 08:52.']
    );

    // 12. Smart Waitlist sample
    runExec(
      db,
      `INSERT INTO waitlist (resource_id, department_id, requested_by_user_id, booking_date, start_time, end_time, participants, purpose, priority_level, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [1, 4, 6, today, '11:00', '13:00', 110, 'National Mathematics Olympiad Orientation', 2, 'WAITING']
    );

    // 13. Smart Resource Swap sample
    runExec(
      db,
      `INSERT INTO resource_swaps (proposing_booking_id, target_booking_id, proposed_by_user_id, reason, status)
       VALUES (?, ?, ?, ?, ?)`,
      [2, 7, 3, 'Computer Science requests Seminar Hall 1 exam continuity while offering Seminar Hall 2 alternative coordination.', 'PENDING']
    );

    // 14. Notifications
    const notifsData: Array<[number | null, number | null, string | null, string, string, string, number | null]> = [
      [
        null,
        null,
        'ADMIN',
        'CONFLICT_DETECTED',
        'Seminar Hall 1 — Conflict Detected',
        'Computer Science (Academic Examination) overlaps Commerce (10:00–12:00). Review in Priority Engine.',
        2,
      ],
      [
        null,
        null,
        'ADMIN',
        'MAINTENANCE_ALERT',
        'Projector 2 Maintenance Active',
        `Scheduled calibration active through ${day2}. Alternative Projector 1 is available.`,
        null,
      ],
      [
        null,
        null,
        'ADMIN',
        'NEW_SLOT_AVAILABLE',
        'New Slot Available — Seminar Hall 2',
        'Seminar Hall 2 has unbooked morning and afternoon windows today.',
        null,
      ],
      [
        null,
        1,
        'DEPARTMENT',
        'CONFLICT_DETECTED',
        'Priority Escalation Logged (CMP-2026-102)',
        'Your Seminar Hall 1 exam booking overlaps Commerce. Awaiting Administrator priority override.',
        2,
      ],
      [
        null,
        null,
        'RESOURCE_MANAGER',
        'RESCHEDULE_REQUEST',
        'Rescheduling Request Pending',
        'Management requested moving CMP-2026-107 (Seminar Hall 2) to Day 2 afternoon.',
        7,
      ],
    ];
    for (const n of notifsData) {
      runExec(
        db,
        `INSERT INTO notifications (recipient_user_id, recipient_department_id, recipient_role, type, title, message, related_booking_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        n
      );
    }

    // 15. Audit Logs
    logAudit(db, 1, 'SYSTEM_SEED', 'DATABASE', 'v2', 'CAMPUSORA relational schema initialized with realistic campus dataset.');
    logAudit(db, 3, 'BOOKING_CONFLICT_ESCALATED', 'BOOKING', 'CMP-2026-102', 'Priority 1 Academic Examination flagged overlapping reservation on Seminar Hall 1.');
    logAudit(db, 2, 'QR_CHECKIN_VERIFIED', 'QR_PASS', 'QR-CMP-103-C4E1', 'Verified entry for Computer Lab 1 Distributed Systems Practical Exam.');

    syncResourceUtilization(db);
  });
}

export function syncResourceUtilization(db: Database): void {
  db.exec('DELETE FROM resource_utilization;');
  const rows = queryAll<{
    resource_id: number;
    booking_date: string;
    start_time: string;
    end_time: string;
  }>(
    db,
    `SELECT resource_id, booking_date, start_time, end_time
     FROM bookings
     WHERE status = 'CONFIRMED'`
  );

  const grouped = new Map<string, { resourceId: number; date: string; hours: number; count: number }>();
  for (const row of rows) {
    const [sh, sm] = row.start_time.split(':').map(Number);
    const [eh, em] = row.end_time.split(':').map(Number);
    const duration = Math.max(0.5, (eh * 60 + em - (sh * 60 + sm)) / 60);
    const key = `${row.resource_id}::${row.booking_date}`;
    const current = grouped.get(key) ?? {
      resourceId: row.resource_id,
      date: row.booking_date,
      hours: 0,
      count: 0,
    };
    current.hours += duration;
    current.count += 1;
    grouped.set(key, current);
  }

  for (const item of grouped.values()) {
    const pct = Math.min(100, Math.round((item.hours / 12) * 1000) / 10);
    runExec(
      db,
      `INSERT INTO resource_utilization (resource_id, period_date, booked_hours, available_hours, utilization_pct, booking_count)
       VALUES (?, ?, ?, 12, ?, ?)`,
      [item.resourceId, item.date, Math.round(item.hours * 10) / 10, pct, item.count]
    );
  }
}

export async function getDb(): Promise<Database> {
  if (dbInstance) {
    return dbInstance;
  }
  if (!initPromise) {
    initPromise = (async () => {
      const SQL = await initSqlJs({
        locateFile: (file: string) => path.resolve(process.cwd(), 'node_modules/sql.js/dist', file),
      });
      let db: Database;
      let shouldReset = false;
      if (fs.existsSync(DB_FILE)) {
        const fileBuffer = fs.readFileSync(DB_FILE);
        db = new SQL.Database(fileBuffer);
        const verRow = queryOne<{ user_version: number }>(db, 'PRAGMA user_version;');
        if ((verRow?.user_version ?? 0) < SCHEMA_VERSION) {
          db.close();
          shouldReset = true;
        }
      } else {
        shouldReset = true;
      }

      if (shouldReset) {
        db = new SQL.Database();
      }
      db!.exec('PRAGMA foreign_keys = ON;');
      createSchema(db!);
      seedDemoData(db!);
      db!.exec(`PRAGMA user_version = ${SCHEMA_VERSION};`);
      persistDb(db!);
      dbInstance = db!;
      return db!;
    })();
  }
  return initPromise;
}

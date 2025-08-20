/* Mini Leave Management System - Express + SQLite */
require('dotenv').config();
const express = require('express');
const morgan = require('morgan');
const cors = require('cors');
const { openDb, run, get, all } = require('./src/db');
const { isValid, parseISO, isAfter, isBefore, isEqual, formatISO } = require('date-fns');
const { z } = require('zod');

const app = express();
app.use(express.json());
app.use(morgan('dev'));
app.use(cors());

const PORT = process.env.PORT || 3000;
const DATABASE_URL = process.env.DATABASE_URL || './leave.db';
const ANNUAL_LEAVE_DAYS = parseInt(process.env.ANNUAL_LEAVE_DAYS || '20', 10);
const LEAVE_CYCLE_YEAR = parseInt(process.env.LEAVE_CYCLE_YEAR || new Date().getFullYear(), 10);

// Helpers
function workingDaysInclusive(startDate, endDate) {
  // Count Mon-Fri days inclusive between two Date objects
  let count = 0;
  let d = new Date(startDate);
  while (d <= endDate) {
    const day = d.getDay(); // 0=Sun,6=Sat
    if (day !== 0 && day !== 6) count++;
    d.setDate(d.getDate() + 1);
  }
  return count;
}

function toISODate(dateStr) {
  // Accept 'YYYY-MM-DD' or ISO datetime; normalize to 'YYYY-MM-DD'
  const d = parseISO(dateStr);
  if (!isValid(d)) return null;
  return formatISO(d, { representation: 'date' });
}

/** Schemas for validation using zod */
const employeeSchema = z.object({
  name: z.string().min(1),
  email: z.string().email(),
  department: z.string().min(1),
  joiningDate: z.string().refine(s => isValid(parseISO(s)), { message: 'Invalid date' })
});

const leaveApplySchema = z.object({
  employeeId: z.number().int().positive(),
  startDate: z.string().refine(s => isValid(parseISO(s)), { message: 'Invalid startDate' }),
  endDate: z.string().refine(s => isValid(parseISO(s)), { message: 'Invalid endDate' }),
  reason: z.string().min(1).max(500).optional().default(''),
  type: z.enum(['ANNUAL', 'SICK', 'UNPAID']).optional().default('ANNUAL')
});

/** Initialize DB */
app.get('/health', async (req, res) => {
  try {
    const db = await openDb(DATABASE_URL);
    await db.get('SELECT 1');
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

/** Create employee */
app.post('/employees', async (req, res) => {
  const parse = employeeSchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: parse.error.flatten() });

  const { name, email, department, joiningDate } = parse.data;
  try {
    const db = await openDb(DATABASE_URL);
    const exists = await get(db, 'SELECT id FROM employees WHERE email = ?', [email]);
    if (exists) return res.status(409).json({ error: 'Employee with this email already exists' });

    const stmt = await run(db,
      'INSERT INTO employees (name, email, department, joiningDate) VALUES (?, ?, ?, ?)',
      [name, email, department, toISODate(joiningDate)]
    );
    const employee = await get(db, 'SELECT * FROM employees WHERE id = ?', [stmt.lastID]);
    res.status(201).json(employee);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/** List employees (for testing) */
app.get('/employees', async (_req, res) => {
  try {
    const db = await openDb(DATABASE_URL);
    const rows = await all(db, 'SELECT * FROM employees ORDER BY id DESC');
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/** Apply for leave */
app.post('/leaves/apply', async (req, res) => {
  const parse = leaveApplySchema.safeParse({
    ...req.body,
    employeeId: typeof req.body.employeeId === 'string' ? parseInt(req.body.employeeId, 10) : req.body.employeeId
  });
  if (!parse.success) return res.status(400).json({ error: parse.error.flatten() });

  const { employeeId, startDate, endDate, reason, type } = parse.data;
  const startISO = toISODate(startDate);
  const endISO = toISODate(endDate);
  const s = parseISO(startISO), e = parseISO(endISO);

  if (isAfter(s, e)) return res.status(400).json({ error: 'Invalid dates: endDate is before startDate' });

  try {
    const db = await openDb(DATABASE_URL);
    const emp = await get(db, 'SELECT * FROM employees WHERE id = ?', [employeeId]);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    const join = parseISO(emp.joiningDate);
    if (isBefore(s, join)) return res.status(400).json({ error: 'Cannot apply for leave before joining date' });

    // Overlapping check with existing PENDING or APPROVED leaves
    const overlap = await get(db, `
      SELECT id FROM leaves 
      WHERE employeeId = ? AND status IN ('PENDING','APPROVED')
        AND NOT (date(endDate) < date(?) OR date(startDate) > date(?))
    `, [employeeId, startISO, endISO]);
    if (overlap) return res.status(409).json({ error: 'Overlapping leave exists (pending/approved)' });

    // Compute working day count
    const daysRequested = workingDaysInclusive(s, e);

    // Balance check (only for ANNUAL; SICK/UNPAID not counted against annual)
    let available = ANNUAL_LEAVE_DAYS;
    const approved = await get(db, `
      SELECT COALESCE(SUM(days),0) as used FROM leaves
      WHERE employeeId = ? AND status = 'APPROVED' AND type = 'ANNUAL' AND strftime('%Y', startDate) = ?
    `, [employeeId, String(LEAVE_CYCLE_YEAR)]);

    available -= (approved?.used || 0);
    if (type === 'ANNUAL' && daysRequested > available) {
      return res.status(400).json({ error: `Insufficient balance. Requested ${daysRequested}, available ${available}` });
    }

    const stmt = await run(db,
      `INSERT INTO leaves (employeeId, startDate, endDate, days, reason, type, status, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, 'PENDING', datetime('now'))`,
      [employeeId, startISO, endISO, daysRequested, reason, type]
    );
    const row = await get(db, 'SELECT * FROM leaves WHERE id = ?', [stmt.lastID]);
    res.status(201).json(row);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/** Approve/Reject */
app.post('/leaves/:id/approve', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  try {
    const db = await openDb(DATABASE_URL);
    const leave = await get(db, 'SELECT * FROM leaves WHERE id = ?', [id]);
    if (!leave) return res.status(404).json({ error: 'Leave request not found' });
    if (leave.status !== 'PENDING') return res.status(400).json({ error: 'Only PENDING leaves can be approved' });

    // Balance re-check for annual before approving (in case other approvals happened)
    if (leave.type === 'ANNUAL') {
      const approved = await get(db, `
        SELECT COALESCE(SUM(days),0) as used FROM leaves
        WHERE employeeId = ? AND status = 'APPROVED' AND type = 'ANNUAL' AND strftime('%Y', startDate) = ?
      `, [leave.employeeId, String(LEAVE_CYCLE_YEAR)]);
      let available = ANNUAL_LEAVE_DAYS - (approved?.used || 0);
      if (leave.days > available) {
        return res.status(400).json({ error: `Insufficient balance at approval time. Needed ${leave.days}, available ${available}` });
      }
    }

    await run(db, "UPDATE leaves SET status = 'APPROVED', decidedAt = datetime('now') WHERE id = ?", [id]);
    const updated = await get(db, 'SELECT * FROM leaves WHERE id = ?', [id]);
    res.json(updated);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/leaves/:id/reject', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  try {
    const db = await openDb(DATABASE_URL);
    const leave = await get(db, 'SELECT * FROM leaves WHERE id = ?', [id]);
    if (!leave) return res.status(404).json({ error: 'Leave request not found' });
    if (leave.status !== 'PENDING') return res.status(400).json({ error: 'Only PENDING leaves can be rejected' });

    await run(db, "UPDATE leaves SET status = 'REJECTED', decidedAt = datetime('now') WHERE id = ?", [id]);
    const updated = await get(db, 'SELECT * FROM leaves WHERE id = ?', [id]);
    res.json(updated);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/** List leaves (for testing) */
app.get('/leaves', async (_req, res) => {
  try {
    const db = await openDb(DATABASE_URL);
    const rows = await all(db, 'SELECT * FROM leaves ORDER BY id DESC');
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/** Get leave balance for employee (annual) */
app.get('/employees/:id/leave-balance', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  try {
    const db = await openDb(DATABASE_URL);
    const emp = await get(db, 'SELECT * FROM employees WHERE id = ?', [id]);
    if (!emp) return res.status(404).json({ error: 'Employee not found' });

    const approved = await get(db, `
      SELECT COALESCE(SUM(days),0) as used FROM leaves
      WHERE employeeId = ? AND status = 'APPROVED' AND type = 'ANNUAL' AND strftime('%Y', startDate) = ?
    `, [id, String(LEAVE_CYCLE_YEAR)]);

    const used = approved?.used || 0;
    const balance = ANNUAL_LEAVE_DAYS - used;
    res.json({
      employeeId: id,
      year: LEAVE_CYCLE_YEAR,
      annualAllowance: ANNUAL_LEAVE_DAYS,
      used,
      balance
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/** 404 */
app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.listen(PORT, async () => {
  const db = await openDb(DATABASE_URL);
  // initialize tables if not present
  await run(db, `CREATE TABLE IF NOT EXISTS employees (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    department TEXT NOT NULL,
    joiningDate TEXT NOT NULL
  )`);
  await run(db, `CREATE TABLE IF NOT EXISTS leaves (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employeeId INTEGER NOT NULL,
    startDate TEXT NOT NULL,
    endDate TEXT NOT NULL,
    days INTEGER NOT NULL,
    reason TEXT,
    type TEXT NOT NULL CHECK (type IN ('ANNUAL','SICK','UNPAID')),
    status TEXT NOT NULL CHECK (status IN ('PENDING','APPROVED','REJECTED')),
    createdAt TEXT NOT NULL,
    decidedAt TEXT,
    FOREIGN KEY (employeeId) REFERENCES employees(id)
  )`);
  console.log(`Server listening on http://localhost:${PORT}`);
});

require('dotenv').config();
const { openDb, run } = require('../src/db');

const DATABASE_URL = process.env.DATABASE_URL || './leave.db';

(async () => {
  const db = await openDb(DATABASE_URL);
  await run(db, `DROP TABLE IF EXISTS leaves`);
  await run(db, `DROP TABLE IF EXISTS employees`);
  await run(db, `CREATE TABLE employees (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    department TEXT NOT NULL,
    joiningDate TEXT NOT NULL
  )`);
  await run(db, `CREATE TABLE leaves (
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
  console.log('Database initialized.');
  process.exit(0);
})().catch(err => {
  console.error(err);
  process.exit(1);
});

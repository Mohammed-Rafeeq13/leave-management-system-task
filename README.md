# Mini Leave Management System (Node.js + Express + SQLite)

This is a small MVP of a Leave Management System for a startup with ~50 employees.

## Features
- Add employees
- Apply for leave
- Approve / Reject leave
- Get leave balance per employee
- Edge cases handled: 
  - applying before joining date
  - more days than available balance
  - overlapping leave requests (with PENDING/APPROVED)
  - employee not found
  - invalid dates (end before start)
  - re-check balance at approval to avoid race conditions
  - unique email constraint

## Tech
- Node.js + Express
- SQLite (`sqlite3` via node-sqlite for async/await)
- Data validation: `zod`
- Logging: `morgan`
- Config: `.env`

Default annual leave allowance: **20 days** (Mon–Fri working days only).
Leave cycle year: **2025** (override with `LEAVE_CYCLE_YEAR`).

> NOTE: Working days exclude Saturdays and Sundays. Public holidays are **not** configured in this MVP.

## Quick Start

```bash
# 1) Install dependencies
npm install

# 2) (Optional) Set env vars
cp .env.example .env
# edit .env if needed

# 3) Initialize DB (optional - server also auto-creates tables)
npm run initdb

# 4) Start server
npm start
# Server runs at http://localhost:${PORT:-3000}
```

## API Endpoints

### Health
`GET /health` → `{ ok: true }`

### Add Employee
`POST /employees`
```json
{
  "name": "Asha Rao",
  "email": "asha@acme.com",
  "department": "Engineering",
  "joiningDate": "2025-01-15"
}
```

### List Employees (test)
`GET /employees`

### Apply for Leave
`POST /leaves/apply`
```json
{
  "employeeId": 1,
  "startDate": "2025-01-20",
  "endDate": "2025-01-23",
  "reason": "Family event",
  "type": "ANNUAL"  // ANNUAL | SICK | UNPAID
}
```

### Approve Leave
`POST /leaves/:id/approve`

### Reject Leave
`POST /leaves/:id/reject`

### List Leaves (test)
`GET /leaves`

### Leave Balance (Annual)
`GET /employees/:id/leave-balance`

## Sample cURL
```bash
# Add employee
curl -s -X POST http://localhost:3000/employees   -H 'Content-Type: application/json'   -d '{"name":"Asha Rao","email":"asha@acme.com","department":"Engineering","joiningDate":"2025-01-15"}'

# Apply leave
curl -s -X POST http://localhost:3000/leaves/apply   -H 'Content-Type: application/json'   -d '{"employeeId":1,"startDate":"2025-01-20","endDate":"2025-01-23","reason":"Family event","type":"ANNUAL"}'

# Approve
curl -s -X POST http://localhost:3000/leaves/1/approve

# Balance
curl -s http://localhost:3000/employees/1/leave-balance | jq
```

## High-Level Design
See `HLD.md` and `architecture_diagram.png`

### Scaling from 50 → 500 employees
- Move to Postgres/MySQL; add indexes and migrations.
- Containerize and run multiple app instances behind a load balancer.
- Add authentication & roles (HR/Admin) and audit logs.
- Introduce background jobs for notifications (email/Slack).
- Add holidays calendar and carry-forward rules.
- Replace working-day calc with a dedicated service or lib including holidays.
- Implement E2E tests and CI.

## Assumptions
- Single time-off policy: **Annual = 20 days** per year; SICK/UNPAID do not reduce annual balance.
- Leave cycle is the `LEAVE_CYCLE_YEAR` value (defaults to current year).
- Weekends (Sat/Sun) are non-working; holidays not modeled.

## Potential Improvements
- Soft delete & history for employees and leaves.
- Attachments to leave requests.
- Admin dashboard UI.
- Email notifications and approval workflows.
- Pagination & filtering on listing endpoints.
- Auth (JWT/OAuth) and SSO.

## Screenshots
Not included (API-only MVP). You can test with Postman; a collection is provided.

## License
MIT

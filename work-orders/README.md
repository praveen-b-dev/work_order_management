# Work Order Management API

A TypeScript REST service for assigning and tracking maintenance work. Built with Node.js 24, Express 5, Mongoose, MongoDB and Zod.

## Quick verification

Use Node.js 24 and npm from the directory containing package.json.

```sh
npm ci
npm run check
npm run build
npm test
npm run demo
```

The demo calls all eight routes over HTTP and prints the status of each step. Tests and demo start their own temporary MongoDB 7.0.24 process on loopback and remove its data afterward. No .env or existing database is needed. The first run downloads a MongoDB binary. If downloads are restricted, set MONGOMS_SYSTEM_BINARY to an installed mongod executable before running. On Windows PowerShell, for example, use `$env:MONGOMS_SYSTEM_BINARY = "C:\Program Files\MongoDB\Server\7.0\bin\mongod.exe"` if that is its actual path.

## Start a persistent local service

1. Start MongoDB locally or prepare a development database on Atlas.
2. Run `npm run setup` once. It creates a private .env with a random 32-byte signing secret and refuses to overwrite an existing file.
3. Check MONGO_URI in .env. The default is mongodb://127.0.0.1:27017/work_orders. Use a dedicated database with permission to create indexes. Keep .env out of version control.
4. Run `npm run dev` for watch mode, or `npm run build` then `npm start` for compiled JavaScript. The API listens at http://127.0.0.1:3000 by default.
5. Register separate accounts for a supervisor and technician. Record the technician's id. Stop the service and promote the supervisor from a trusted terminal using the command below. Restart the API and log in. Role changes are an offline operator action to avoid racing assignment requests.

```sh
npm run role -- supervisor@example.com Admin
```

The role command accepts Admin, Manager or Technician. Use an account you control and verify its identity first. Never promote an unverified public signup on the strength of its email alone.

## Contract and policy decisions

The brief leaves role details and the transition graph open. This implementation assumes one organization.

| Action | Admin | Manager | Technician |
| --- | --- | --- | --- |
| Create, assign or edit | Yes | Yes | No |
| List and read | All active | All active | Only assigned to self |
| Start and complete | Yes | Yes | Only assigned to self |
| Close completed work | Yes | Yes | No |
| Soft delete | Yes | No | No |

All work order routes require `Authorization: Bearer <accessToken>`. Send JSON bodies with Content-Type application/json. Registration and login accept only email and password. Passwords require at least 12 characters and at most 72 UTF-8 bytes. Registration always creates a Technician.

| Method | Path | Success | Body or result |
| --- | --- | --- | --- |
| POST | /api/auth/register | 201 | Returns id, email, role |
| POST | /api/auth/login | 200 | Returns accessToken, id, role |
| POST | /api/work-orders | 201 | Full details below, optional assignedTo |
| GET | /api/work-orders | 200 | items, page, limit, total |
| GET | /api/work-orders/:id | 200 | One visible order |
| PUT | /api/work-orders/:id | 200 | Replace editable details, preserve omitted assignee |
| PATCH | /api/work-orders/:id/status | 200 | One status value |
| DELETE | /api/work-orders/:id | 204 | Empty response, sets deletedAt |

Use the returned order's **_id** in URLs. The human-facing workOrderCode is searchable. Use a technician's registration **id** as assignedTo.

### Sample requests for Postman

Register, then log in with the same body. Use your own password in place of the example.

```json
{ "email": "supervisor@example.com", "password": "Replace-this-demo-passphrase!" }
```

Create an Open work order using the supervisor's token.

```json
{
  "subject": "Inspect air conditioner",
  "description": "Check airflow in meeting room",
  "priority": "High",
  "dueDate": "2030-01-15T09:00:00+05:30"
}
```

Send the same four fields with PUT and add `"assignedTo": "<technician id>"`. Supplying assignedTo at creation also works. Due dates require an ISO timestamp with a timezone. Past dates are accepted so overdue work can be recorded.

**Open → Assigned → In Progress → Completed → Closed**

Assignment automatically moves Open to Assigned. Reassignment is allowed only before work starts. PUT cannot clear an existing assignment or set status. Completed and Closed details are read-only. PATCH advances one step at a time, starting with the following body.

```json
{ "status": "In Progress" }
```

Then send Completed, followed by Closed using a supervisor token. Invalid transitions return 409.

### List example

`GET /api/work-orders?search=air&priority=High&status=In%20Progress&sort=dueDate&order=asc&page=1&limit=10`

- Filter by status, priority (Low, Medium, High), assignedTo or createdBy. Filters only narrow the caller's visible set.
- Search uses MongoDB text search on subject and description. A search beginning with WO- uses an exact code lookup. Text search matches indexed words, with MongoDB's stemming and stop words.
- Sort by createdAt (default), updatedAt, dueDate or subject. Direction is asc or desc (default), with _id as a stable tie-breaker. Pages start at 1 and stop at 10000. Limit defaults to 20 and caps at 100.
- Errors return JSON with an error string and optional validation issues. Codes include 400 invalid input, 401 invalid authentication, 403 forbidden action, 404 hidden or missing order, 409 conflict, 413 body too large and 429 rate limit.

## Design notes

- src/app.ts composes middleware. src/server.ts owns the connection and listener. Tests import the app without starting the persistent server.
- src/auth.ts checks JWT algorithm, issuer, audience and expiry. Tokens expire after 15 minutes. A database read retrieves the current role on every authenticated request. Passwords use bcrypt cost 12. Login uses the same error for an unknown email or bad password.
- src/domain.ts holds the transition policy. src/validation.ts allowlists writable fields and query parameters. src/orders.ts applies visibility to both list and single-record operations. src/errors.ts translates exceptions to HTTP responses.
- src/db.ts declares schemas and indexes. Startup waits for index creation. A random UUID plus a unique index protects work order codes across concurrent writers, including deleted records. A forced collision returns 409. Codes have no sequence requirement.
- Mongoose optimistic concurrency checks document versions on save. Two writers that read the same version cannot both overwrite it. This protects the read-to-save window. Detecting stale edits from a much earlier client GET would require an explicit version precondition such as If-Match.
- Compound indexes support the default active list, technician list and status/due-date view. Additional sorts may require in-memory sorting. Count and page are separate reads and can differ briefly under concurrent writes.

## Deployment boundaries

This is a single-process local service. Before exposing it, configure HTTPS, restricted database credentials, a secret manager, email verification or invitations, audit records and monitoring. Check proxy trust against the actual network topology. The IP rate limits (120 requests/minute overall, 10/minute for auth) use process memory and need a shared store for multiple replicas. Token revocation, tenant isolation, recovery workflows and distributed load testing are outside this implementation.

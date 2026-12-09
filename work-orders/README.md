# Work Order Management API

A maintenance team uses this REST API to report a problem, assign a technician, track the repair and verify the result. A technician can mark a repair **Completed**. A manager or administrator then reviews it and marks it **Closed**.

**Node.js 24 · TypeScript · Express 5 · MongoDB Atlas · Mongoose · Zod · Render**

[Quick start](#quick-start) · [Permissions](#permissions) · [Role assignment](#role-assignment) · [API reference](#api-reference) · [Postman](#postman) · [Local setup](#local-setup) · [Render deployment](#render-deployment) · [Design and tests](#design-and-tests)

## Quick start

### Run the full workflow without credentials

From the directory containing `package.json`, use Node.js 24 and npm.

```sh
npm ci
npm run demo
```

The demo starts a temporary MongoDB instance, creates two test accounts and calls all eight endpoints over HTTP. It prints each status code, ends with `204 DELETE` and removes the temporary database. It requires no Atlas account or `.env`. The first run downloads a MongoDB binary.

### Try the hosted API

| Environment | Server origin |
| --- | --- |
| Render | `https://work-order-management-api.onrender.com` |
| Local development | `http://127.0.0.1:3000` |

Replace `https://work-order-management-api.onrender.com` with the service URL from the Render dashboard. Append the paths below directly to the origin. To check that the API is reachable without creating data, send this request without a token.

```sh
curl -i "https://work-order-management-api.onrender.com/api/work-orders"
```

Expect **401** and `{"error":"Missing or invalid token"}`. This confirms that the request reached authentication middleware. The root path `/` returns **404**. On a free Render instance, the first request after an idle period may take about a minute.

For a hosted review, use the Admin, Manager and Technician accounts listed in [Role assignment](#role-assignment) to log in and obtain an access token. A new public account starts as a Technician and sees an empty list until assigned work. The local demo exercises role permissions without requiring shared hosted credentials.

## Permissions

| Action | Admin | Manager | Technician |
| --- | --- | --- | --- |
| Create, edit or assign | Yes | Yes | No |
| List and view details | All visible orders | All visible orders | Own assignments only |
| Start or complete | Yes | Yes | Own assignments only |
| Close completed work | Yes | Yes | No |
| Soft-delete | Yes | No | No |

All roles exclude soft-deleted records. A technician requesting another person's order receives **404**. A role that cannot perform an operation, such as a technician attempting to create work, receives **403**.

### Work order lifecycle

```mermaid
flowchart LR
    A[Open] -->|Assign technician| B[Assigned]
    B -->|Start| C[In Progress]
    C -->|Finish| D[Completed]
    D -->|Review| E[Closed]
```

Creating an order with an assignee starts it at **Assigned**. For an existing **Open** order, assignment happens through PUT. PATCH advances one step from **Assigned** onward. Skipping, repeating or reversing a step returns **409**.

## Role assignment

Role assignment differs between local development and the hosted service.

### Local service

For local development, register the accounts first, then use the role-assignment command from the project root. Replace the example emails with the exact email addresses you registered.

```sh
npm run role -- admin@example.com Admin
npm run role -- manager@example.com Manager
npm run dev
```

Keep using this command whenever you need to promote or change a locally registered account's role. The Technician role is the default for newly registered accounts, so no promotion command is needed for technicians. Run the role command against the intended local database. The command blocks promotion while an account has unfinished or unclosed assignments.

### Hosted service

For now, use the following shared review accounts to log in to the hosted API and obtain an access token.

| Role | Email | Password |
| --- | --- | --- |
| Admin | `admin@workorder.com` | `WorkOrder@2026!` |
| Manager | `manager@workorder.com` | `WorkOrder@2026!` |
| Technician | `technician@workorder.com` | `WorkOrder@2026!` |

Send a login request for the account whose role you want to test:

```http
POST https://work-order-management-api.onrender.com/api/auth/login
Content-Type: application/json

{
  "email": "admin@workorder.com",
  "password": "WorkOrder@2026!"
}
```

The response includes an `accessToken`, the user's `id` and `role`. Copy the `accessToken` and send it on protected work-order requests using:

```http
Authorization: Bearer <accessToken>
```

Repeat the login request with the Manager or Technician email to obtain a token for that role. Keep each role's token separate. These are shared temporary review credentials; replace the password and use individual accounts before production use. Do not commit production credentials or token values to the repository.

## API reference

| Method | Path | Successful response |
| --- | --- | --- |
| POST | `/api/auth/register` | 201 · New Technician account |
| POST | `/api/auth/login` | 200 · Access token, user ID and role |
| POST | `/api/work-orders` | 201 · Created work order |
| GET | `/api/work-orders` | 200 · Page of visible orders |
| GET | `/api/work-orders/:id` | 200 · One visible order |
| PUT | `/api/work-orders/:id` | 200 · Updated order |
| PATCH | `/api/work-orders/:id/status` | 200 · Order with its new status |
| DELETE | `/api/work-orders/:id` | 204 · Empty body |

**Request conventions**

- Use `Content-Type: application/json` on requests with a body. GET and DELETE take no body.
- Send `Authorization: Bearer <accessToken>` on every work-order request. Registration and login are public.
- Replace `:id` with the order's `_id`. Use the technician's login `id` for `assignedTo`. The generated `workOrderCode` is a searchable reference.
- IDs, timestamps and credentials below are illustrative. Use values from your own responses. Examples marked **excerpt** show selected fields from a full response.

### 1. Register a technician

```http
POST /api/auth/register
Content-Type: application/json

{
  "email": "tech@example.com",
  "password": "<unique-technician-passphrase>"
}
```

**201 Created**

```json
{
  "id": "665000000000000000000002",
  "email": "tech@example.com",
  "role": "Technician"
}
```

Choose a unique password of at least 12 characters and at most 72 UTF-8 bytes. Emails are trimmed and lowercased. A duplicate email returns **409**. Supplying a `role` field returns **400**. See [Local setup](#local-setup) to provision a reviewer account.

### 2. Log in

```http
POST /api/auth/login
Content-Type: application/json

{
  "email": "tech@example.com",
  "password": "<unique-technician-passphrase>"
}
```

**200 OK**

```json
{
  "accessToken": "<signed-jwt>",
  "id": "665000000000000000000002",
  "role": "Technician"
}
```

Repeat with the Admin account. Keep both tokens separate. Tokens expire after **15 minutes**. Log in again to obtain a fresh token. In the following examples, `<admin-token>` and `<tech-token>` refer to the respective login results.

### 3. Create an order

An Admin reports weak airflow in a meeting room. Leave out `assignedTo` to create an open order.

```http
POST /api/work-orders
Authorization: Bearer <admin-token>
Content-Type: application/json

{
  "subject": "Inspect AC",
  "description": "Check airflow in meeting room",
  "priority": "High",
  "dueDate": "2030-01-15T09:00:00+05:30"
}
```

**201 Created**

```json
{
  "_id": "665000000000000000000003",
  "workOrderCode": "WO-e2c3bf18-97ad-477b-9fd6-a6bd9ec18ac7",
  "subject": "Inspect AC",
  "description": "Check airflow in meeting room",
  "priority": "High",
  "status": "Open",
  "assignedTo": null,
  "dueDate": "2030-01-15T03:30:00.000Z",
  "createdBy": "665000000000000000000001",
  "deletedAt": null,
  "createdAt": "2026-12-09T08:00:00.000Z",
  "updatedAt": "2026-12-09T08:00:00.000Z"
}
```

Save the returned `_id` for steps 5–8. The response expresses the same due time in UTC.

| Request field | Rules for POST and PUT |
| --- | --- |
| `subject` | Required, 1–160 characters after trimming |
| `description` | Required, 1–4,000 characters after trimming |
| `priority` | Required, `Low`, `Medium` or `High` |
| `dueDate` | Required, ISO 8601 timestamp with UTC or an explicit offset |
| `assignedTo` | Optional, 24-digit hexadecimal ID of an existing Technician. An open order may use null. |

The server sets the creator, status, code and timestamps. Unknown fields are rejected.

### 4. List, search and filter

```http
GET /api/work-orders?search=airflow&status=Open&priority=High&sort=dueDate&order=asc&page=1&limit=10
Authorization: Bearer <admin-token>
```

**200 OK · excerpt** — Each item includes the full order fields shown in step 3.

```json
{
  "items": [
    {
      "_id": "665000000000000000000003",
      "subject": "Inspect AC",
      "status": "Open",
      "priority": "High"
    }
  ],
  "page": 1,
  "limit": 10,
  "total": 1
}
```

| Parameter | Accepted values and defaults |
| --- | --- |
| `page`, `limit` | Page 1–10,000, default 1. Page size 1–100, default 20. |
| `search` | 1–100 characters. MongoDB text search covers subject and description. A value starting with `WO-` performs an exact code lookup. |
| `priority`, `status` | Use the exact priority or lifecycle label. Encode spaces as in `status=In%20Progress`. |
| `assignedTo`, `createdBy` | User IDs. Filters can only narrow the caller's visible records. |
| `sort`, `order` | Sort by `createdAt` (default), `updatedAt`, `dueDate` or `subject`. Direction is `desc` (default) or `asc`. |

For an unfiltered page, use `GET /api/work-orders`. The `total` counts matching visible orders across all pages.

### 5. Get one order

```http
GET /api/work-orders/665000000000000000000003
Authorization: Bearer <admin-token>
```

**200 OK** returns the full document from step 3. Try the same request with the technician's token before assignment. It returns **404**. Repeat it after step 6 to see **200**.

### 6. Update details and assign a technician

```http
PUT /api/work-orders/665000000000000000000003
Authorization: Bearer <admin-token>
Content-Type: application/json

{
  "subject": "Inspect AC",
  "description": "Check airflow and clean filter",
  "priority": "High",
  "dueDate": "2030-01-15T09:00:00+05:30",
  "assignedTo": "665000000000000000000002"
}
```

**200 OK · excerpt**

```json
{
  "_id": "665000000000000000000003",
  "description": "Check airflow and clean filter",
  "assignedTo": "665000000000000000000002",
  "status": "Assigned"
}
```

Send all four required detail fields on each PUT. Omitting `assignedTo` preserves the current assignment. An assigned order cannot be unassigned. Reassignment is allowed before work starts. Completed and Closed orders reject edits with **409**.

### 7. Start, complete and close

```http
PATCH /api/work-orders/665000000000000000000003/status
Authorization: Bearer <tech-token>
Content-Type: application/json

{"status":"In Progress"}
```

Send three requests to the same URL in this order, including the first request shown above. Each returns **200** with the updated order.

| Step | Token | JSON body | Resulting status |
| --- | --- | --- | --- |
| Start | Assigned Technician | `{"status":"In Progress"}` | In Progress |
| Finish | Assigned Technician | `{"status":"Completed"}` | Completed |
| Approve | Admin or Manager | `{"status":"Closed"}` | Closed |

**Permission check** — Before approval, try closing the completed order with the technician token. The API returns **403** and the order stays Completed. Switch to the Admin token to close it.

### 8. Soft-delete the test order

```http
DELETE /api/work-orders/665000000000000000000003
Authorization: Bearer <admin-token>
```

**204 No Content** has an empty body. Use only an order created for this test. The API sets `deletedAt`, excludes the record from results and returns **404** on subsequent reads and writes. The original record and its unique code remain in MongoDB.

## Postman

Import `Work-Orders.postman_collection.json` into Postman. Log in separately as Admin and Technician, then set these collection variables locally.

| Variable | Value |
| --- | --- |
| `baseUrl` | `https://<your-service>.onrender.com/api/work-orders` or `http://127.0.0.1:3000/api/work-orders` |
| `adminToken` | Admin's raw `accessToken`, without the Bearer prefix |
| `techToken` | Technician's raw `accessToken` |
| `techId` | The same technician's login `id` |

Run all **20 requests** in order. The collection saves `testOrderId` and `testOrderCode` automatically. Its **29 assertions** cover success responses, invalid requests, role restrictions, lifecycle conflicts and deletion. A successful run leaves one soft-deleted test record. Keep credentials and token values out of shared exports.

## Local setup

For a persistent development database, start local MongoDB or use an isolated Atlas database. Run these commands from the project root.

```sh
npm ci
npm run setup
```

The setup command generates a random signing key and creates `.env` once. If the file exists, edit it directly. Keep it out of version control.

| Variable | Configuration |
| --- | --- |
| `MONGO_URI` | Defaults in the setup template to `mongodb://127.0.0.1:27017/work_orders`. For Atlas, use its generated URI with the database name and connection options. |
| `JWT_SECRET` | 64 hexadecimal characters representing 32 random bytes. Use a separate secret per environment. |
| `PORT` | Defaults to `3000` locally. Use the hosting platform's port in deployment. |

Start with `npm run dev`. For a compiled build, run `npm run build` followed by `npm start`.

### Provision roles

See [Role assignment](#role-assignment) for the local role-assignment commands. Register separate accounts you control and verify the identities before granting privileges. Stop the development server, then run the role command from a trusted terminal pointed at the intended database.

```sh
npm run role -- admin@example.com Admin
npm run role -- manager@example.com Manager
npm run dev
```

Use the emails you registered. The Technician account requires no promotion. Role changes are an operator action. There is no public role-management route. The command blocks promotion while an account holds unfinished or unclosed assignments.

## Render deployment

The Node.js web service runs on Render and connects to MongoDB Atlas. Clients receive only the HTTPS service URL and application-level credentials.

| Render setting | Value |
| --- | --- |
| Service | Web Service · Node.js 24 |
| Root directory | Directory containing `package.json` |
| Build command | `npm ci --include=dev && npm run build` |
| Start command | `npm start` |
| Environment | `MONGO_URI`, `JWT_SECRET`, `NODE_ENV=production` and the platform-provided `PORT` |

1. **Check the listener.** Render requires `0.0.0.0`. If deploying the local version that binds only to `127.0.0.1`, update the listener in `src/server.ts` before deployment. Preserve the existing database initialization and shutdown handlers.
2. **Configure Atlas.** Restrict the application user to the target database with read/write and index creation permissions. Add the service's outbound IP ranges from Render's **Connect → Outbound** panel to the Atlas IP access list. Keep TLS enabled.
3. **Set secrets in Render.** Use a fresh signing secret and an Atlas URI for this deployment. Never commit a populated `.env`. Keep database credentials separate from the reviewer accounts.
4. **Verify deployment.** Run the unauthenticated GET check above, then log in and request a list with a valid token. A **200** list response verifies an authenticated database read.

For a single build that supports both environments, replace the original `app.listen` block inside the `try` block in `src/server.ts`.

```ts
const host = process.env.RENDER === 'true' ? '0.0.0.0' : '127.0.0.1';
const server = app.listen(config.PORT, host, () => {
  console.log('Listening on port', config.PORT);
});
```

Deployment references · [Render web services](https://render.com/docs/web-services) · [Outbound addresses](https://render.com/docs/outbound-ip-addresses) · [Free instance behavior](https://render.com/docs/free) · [Atlas connection troubleshooting](https://www.mongodb.com/docs/atlas/troubleshoot-connection/)

## Errors

Errors use a JSON `error` field. Validation failures can also include `issues` with a field path and message. For example, trying to finish an Assigned order before starting it returns **409**.

```json
{"error":"Invalid status transition"}
```

| Code | What to check |
| --- | --- |
| 400 | Malformed ID, invalid field, unsupported query parameter or non-technician assignee |
| 401 | Missing, expired or invalid token, or incorrect login credentials |
| 403 | Role does not allow the action |
| 404 | Unknown route, missing order, hidden assignment or deleted order |
| 409 | Duplicate email or code, invalid transition, prohibited edit or concurrent save. Re-read the order before retrying. |
| 413 / 415 | JSON body exceeds 32 KB or uses unsupported encoding |
| 429 | Request limit reached. Check the response headers before retrying. |
| 500 | Unexpected server error. Review the service logs without disclosing secrets. |

## Design and tests

| Concern | Implementation |
| --- | --- |
| Startup and HTTP | `src/server.ts` connects and waits for indexes before listening. `src/app.ts` assembles middleware independently so tests can import the app. |
| Identity | `src/auth.ts` hashes passwords with bcrypt at cost 12. It verifies the JWT algorithm, issuer, audience and expiry, then reads the current role from MongoDB. |
| Authorization | `src/orders.ts` combines the visibility rule with user filters. A technician cannot widen access through an `assignedTo` query. |
| Input and workflow | `src/validation.ts` defines strict Zod schemas. `src/domain.ts` defines legal transitions independently of HTTP. `src/errors.ts` translates failures into HTTP responses. |
| Persistence | `src/db.ts` defines unique, text and compound indexes. Compound indexes support recent orders, technician queues and status/due-date queries. |

### Concurrent requests

- **Creating orders.** The server generates a UUID with a `WO-` prefix. A unique MongoDB index rejects duplicate codes even if two processes generate the same value. The test suite creates 24 orders concurrently, then forces a duplicate to exercise the index.
- **Updating orders.** Mongoose optimistic concurrency checks the version at save time. If two requests start the same order, one succeeds and the other receives **409**. This covers overlapping server operations. Detecting a stale client edit from an earlier GET would require an additional precondition such as `If-Match`.

### Verification commands

```sh
npm run check
npm run build
npm test
npm run demo
```

The 10 integration tests in `test/api.test.ts` use Node's test runner, Supertest and a temporary MongoDB process. They cover authentication, permission boundaries, validation, search, concurrency, role changes, rate limits and soft deletion. If the binary download is restricted, point `MONGOMS_SYSTEM_BINARY` to a compatible local `mongod` executable.

### Operating limits

The service assumes a single organization. Helmet sets response headers. The in-memory request limits are 120 requests per minute overall and 10 per minute across authentication routes, keyed by the client IP Express sees. Check proxy trust on the hosting platform because users behind a proxy may share one limit. Multiple replicas require a shared limiter store for a common quota.

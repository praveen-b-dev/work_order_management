import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import mongoose from 'mongoose';
import { temporaryDatabase } from '../scripts/temporary-db.ts';
import { connect, User, Order } from '../src/db.ts';

process.env.JWT_SECRET = randomBytes(32).toString('hex');
process.env.MONGO_URI = 'mongodb://127.0.0.1/unused';
const { app } = await import('../src/app.ts');
const api = request(app);
const base = '/api/work-orders';
const creds = { email: 'tech@example.com', password: 'Test-Phrase-2048!' };
const input = { subject: 'Repair compressor', description: 'Check cooling circuit',
  priority: 'High', dueDate: '2030-01-01T10:00:00Z' };
let mongo: Awaited<ReturnType<typeof temporaryDatabase>>;
let admin: string, manager: string, tech: string, techId: string, otherId: string;

async function login(email: string) {
  const { body } = await api.post('/api/auth/login').send({ ...creds, email }).expect(200);
  return 'Bearer ' + body.accessToken;
}
async function create(fields = {}) {
  const { body } = await api.post(base).set('Authorization', manager).send({ ...input, ...fields }).expect(201);
  return body;
}

before(async () => {
  mongo = await temporaryDatabase();
  await connect(mongo.getUri());
  const { body } = await api.post('/api/auth/register').send(creds).expect(201);
  assert.equal(body.role, 'Technician');
  assert.ok(!('passwordHash' in body));
  techId = body.id;
  const saved = await User.findById(techId).select('+passwordHash').orFail();
  assert.match(saved.passwordHash, /^\$2[ab]\$/);
  for (const role of ['Admin', 'Manager', 'Technician'] as const) {
    const user = await User.create({ email: role.toLowerCase() + '@example.com', role, passwordHash: saved.passwordHash });
    otherId = user.id;
  }
  admin = await login('admin@example.com');
  manager = await login('manager@example.com');
  tech = await login(creds.email);
});
after(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

test('public registration rejects privilege escalation, duplicate email and long passwords', async () => {
  const register = (extra: object) => api.post('/api/auth/register').send({ ...creds, ...extra });
  await register({ role: 'Admin' }).expect(400);
  await register({ email: creds.email.toUpperCase() }).expect(409);
  await register({ password: '🙂'.repeat(20) }).expect(400);
  await api.post('/api/auth/login').send({ ...creds, password: 'incorrect-password' }).expect(401);
});

test('rejects missing, modified and expired credentials', async () => {
  await api.get(base).expect(401);
  await api.get(base).set('Authorization', tech + 'xyz').expect(401);
  const { default: jwt } = await import('jsonwebtoken');
  const expired = jwt.sign({}, process.env.JWT_SECRET!, {
    issuer: 'work-orders-api', audience: 'work-orders', subject: techId, expiresIn: -1,
  });
  await api.get(base).set('Authorization', 'Bearer ' + expired).expect(401);
});

test('validation blocks server fields, invalid IDs, unknown assignees and query operators', async () => {
  const post = (extra: object) => api.post(base).set('Authorization', admin).send({ ...input, ...extra });
  await post({ createdBy: techId }).expect(400);
  await post({ dueDate: 'tomorrow' }).expect(400);
  await post({ assignedTo: new mongoose.Types.ObjectId().toString() }).expect(400);
  await post({ assignedTo: (await User.findOne({ role: 'Admin' }).orFail()).id }).expect(400);
  await api.get(base + '/bad').set('Authorization', manager).expect(400);
  await api.get(base + '?status[$ne]=Closed').set('Authorization', manager).expect(400);
  await api.get(base + '?limit=101').set('Authorization', manager).expect(400);
  await api.post(base).set('Authorization', admin).type('json').send('{').expect(400);
});

test('technician cannot access another assignment by ID, query or mutation', async () => {
  const other = await create({ assignedTo: otherId });
  const url = base + '/' + other._id;
  await api.post(base).set('Authorization', tech).send(input).expect(403);
  await api.get(url).set('Authorization', tech).expect(404);
  await api.patch(url + '/status').set('Authorization', tech).send({ status: 'In Progress' }).expect(404);
  await api.put(url).set('Authorization', tech).send(input).expect(403);
  const result = await api.get(base).set('Authorization', tech).query({ assignedTo: otherId }).expect(200);
  assert.equal(result.body.total, 0);
});

test('assignment, progress, completion and manager closure enforce the lifecycle', async () => {
  const order = await create();
  const url = base + '/' + order._id;
  const update = (fields: object) => api.put(url).set('Authorization', manager).send({ ...input, ...fields });
  const move = (token: string, status: string) =>
    api.patch(url + '/status').set('Authorization', token).send({ status });
  assert.equal(order.status, 'Open');
  await move(manager, 'Assigned').expect(409);
  await update({ status: 'Closed' }).expect(400);
  assert.equal((await update({ assignedTo: techId }).expect(200)).body.status, 'Assigned');
  await api.get(url).set('Authorization', tech).expect(200);
  await move(tech, 'Completed').expect(409);
  const simultaneous = await Promise.all([move(tech, 'In Progress'), move(tech, 'In Progress')]);
  assert.deepEqual(simultaneous.map(r => r.status).sort(), [200, 409]);
  await update({ assignedTo: otherId }).expect(409);
  await move(tech, 'Completed').expect(200);
  await move(tech, 'Closed').expect(403);
  await move(manager, 'Closed').expect(200);
  await move(admin, 'Open').expect(409);
  await update({}).expect(409);
});

test('soft deletion preserves history and blocks subsequent reads and writes', async () => {
  const order = await create();
  const url = base + '/' + order._id;
  await api.delete(url).set('Authorization', manager).expect(403);
  const stale = await Order.findById(order._id).orFail();
  await api.delete(url).set('Authorization', admin).expect(204);
  await api.get(url).set('Authorization', admin).expect(404);
  await api.put(url).set('Authorization', admin).send(input).expect(404);
  const result = await api.get(base).set('Authorization', admin).query({ search: order.workOrderCode });
  assert.equal(result.body.total, 0);
  assert.ok((await Order.findById(order._id).orFail()).deletedAt);
  stale.subject = 'Stale change';
  await assert.rejects(stale.save(), mongoose.Error.VersionError);
});

test('text and code search, filters, sorting and pagination work together', async () => {
  for (const letter of ['A', 'B', 'C']) await create({ subject: 'Hydraulics ' + letter, priority: 'Low' });
  const result = await api.get(base).set('Authorization', manager).query({
    page: 2, limit: 1, sort: 'subject', order: 'asc', priority: 'Low', status: 'Open', search: 'Hydraulics',
  }).expect(200);
  assert.equal(result.body.total, 3);
  assert.equal(result.body.items[0].subject, 'Hydraulics B');
  const code = result.body.items[0].workOrderCode;
  const exact = await api.get(base).set('Authorization', manager).query({ search: code }).expect(200);
  assert.equal(exact.body.total, 1);
});

test('24 parallel creates produce unique codes and the database rejects a forced duplicate', async () => {
  const batch = await Promise.all(Array.from({ length: 24 }, () => create()));
  assert.equal(new Set(batch.map(o => o.workOrderCode)).size, 24);
  const { _id, ...duplicate } = batch[0];
  await assert.rejects(Order.create(duplicate), { code: 11000 });
});

test('a role change takes effect on the next request with the same JWT', async () => {
  await User.updateOne({ _id: techId }, { role: 'Manager' });
  try {
    await api.post(base).set('Authorization', tech).send(input).expect(201);
  } finally {
    await User.updateOne({ _id: techId }, { role: 'Technician' });
  }
  await api.post(base).set('Authorization', tech).send(input).expect(403);
});

test('request body and authentication rate limits return JSON errors', async () => {
  await api.post(base).set('Authorization', admin).send({ description: 'a'.repeat(33000) }).expect(413);
  let result;
  for (let i = 0; i < 11; i++) {
    result = await api.post('/api/auth/login').send({});
    if (result.status === 429) break;
  }
  assert.equal(result?.status, 429);
  assert.equal(result?.body.error, 'Too many requests');
});

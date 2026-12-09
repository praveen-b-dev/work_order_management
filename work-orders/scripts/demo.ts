import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import mongoose from 'mongoose';
import { temporaryDatabase } from './temporary-db.ts';
import { connect, User } from '../src/db.ts';

const mongo = await temporaryDatabase();
process.env.MONGO_URI = mongo.getUri();
process.env.JWT_SECRET = randomBytes(32).toString('hex');
process.env.PORT = '3000';
const { app } = await import('../src/app.ts');
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
if (!address || typeof address === 'string') throw new Error('No local address');
const url = 'http://127.0.0.1:' + address.port + '/api';

async function call(method: string, path: string, token = '', data?: object) {
  const response = await fetch(url + path, {
    method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify(data),
  });
  const body = response.status === 204 ? {} : await response.json();
  console.log(response.status, method, path, body.status ?? body.role ?? body.error ?? '');
  if (!response.ok) throw new Error(body.error);
  return body;
}

async function account(role: 'Admin' | 'Technician') {
  const email = role.toLowerCase() + '@example.com';
  const credentials = { email, password: randomBytes(18).toString('hex') };
  await call('POST', '/auth/register', '', credentials);
  // Simulate the offline role command only inside this disposable database.
  if (role === 'Admin') await User.updateOne({ email }, { role });
  return call('POST', '/auth/login', '', credentials);
}

try {
  await connect(process.env.MONGO_URI);
  const admin = await account('Admin');
  const tech = await account('Technician');
  const details = {
    subject: 'Inspect air conditioner', description: 'Check airflow in meeting room',
    priority: 'High', dueDate: new Date(Date.now() + 86400000).toISOString(),
  };
  const order = await call('POST', '/work-orders', admin.accessToken, details);
  const path = '/work-orders/' + order._id;
  await call('PUT', path, admin.accessToken, { ...details, assignedTo: tech.id });
  await call('GET', '/work-orders?priority=High', tech.accessToken);
  await call('GET', path, tech.accessToken);
  for (const status of ['In Progress', 'Completed']) {
    await call('PATCH', path + '/status', tech.accessToken, { status });
  }
  await call('PATCH', path + '/status', admin.accessToken, { status: 'Closed' });
  await call('DELETE', path, admin.accessToken);
} finally {
  server.close();
  await mongoose.disconnect();
  await mongo.stop();
}

import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const template = readFileSync('.env.example', 'utf8');
writeFileSync('.env', template.replace('JWT_SECRET=', 'JWT_SECRET=' + randomBytes(32).toString('hex')),
  { flag: 'wx', mode: 0o600 });
console.log('Created .env. Change MONGO_URI if using a remote database.');

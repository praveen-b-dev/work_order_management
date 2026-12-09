import { Router, type RequestHandler } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config } from './config.ts';
import { User } from './db.ts';
import { ApiError, type Actor, type Role } from './domain.ts';

declare global {
  namespace Express {
    interface Locals { actor: Actor }
  }
}

const credentials = z.strictObject({
  email: z.string().trim().max(254).toLowerCase().pipe(z.email()),
  password: z.string().min(12).refine(p => Buffer.byteLength(p) <= 72, 'Maximum 72 UTF-8 bytes'),
});
const claims = { issuer: 'work-orders-api', audience: 'work-orders' };
const cost = 12;
const dummyHash = await bcrypt.hash('unused fallback', cost);
export const auth = Router();

auth.post('/register', async (req, res) => {
  const { email, password } = credentials.parse(req.body);
  const user = await User.create({ email, passwordHash: await bcrypt.hash(password, cost) });
  res.status(201).json({ id: user.id, email, role: user.role });
});

auth.post('/login', async (req, res) => {
  const { email, password } = credentials.parse(req.body);
  const user = await User.findOne({ email }).select('+passwordHash');
  const matches = await bcrypt.compare(password, user?.passwordHash ?? dummyHash);
  if (!user || !matches) throw new ApiError(401, 'Invalid credentials');
  const accessToken = jwt.sign({}, config.JWT_SECRET, {
    ...claims, subject: user.id, algorithm: 'HS256', expiresIn: '15m',
  });
  res.json({ accessToken, id: user.id, role: user.role });
});

export const authenticate: RequestHandler = async (req, res, next) => {
  const token = /^Bearer (\S+)$/i.exec(req.get('authorization') ?? '')?.[1];
  const denied = new ApiError(401, 'Missing or invalid token');
  if (!token) throw denied;
  let payload;
  try {
    payload = jwt.verify(token, config.JWT_SECRET, { ...claims, algorithms: ['HS256'] });
  } catch {
    throw denied;
  }
  if (typeof payload === 'string' || !payload.exp || !/^[a-f0-9]{24}$/.test(payload.sub ?? '')) throw denied;
  const user = await User.findById(payload.sub).select('role');
  if (!user) throw denied;
  res.locals.actor = { id: user.id, role: user.role };
  next();
};

export function allow(...roles: Role[]): RequestHandler {
  return (_req, res, next) => {
    if (!roles.includes(res.locals.actor.role)) throw new ApiError(403, 'Forbidden');
    next();
  };
}

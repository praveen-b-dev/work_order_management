import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { auth, authenticate } from './auth.ts';
import { orders } from './orders.ts';
import { errors } from './errors.ts';

const limit = (requests: number) => rateLimit({
  windowMs: 60_000, limit: requests, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: 'Too many requests' },
});

export const app = express();
app.use(helmet(), limit(120));
app.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
app.use(express.json({ limit: '32kb', inflate: false }));
app.use('/api/auth', limit(10), auth);
app.use('/api/work-orders', authenticate, orders);
app.use((_req, res) => res.status(404).json({ error: 'Route not found' }));
app.use(errors);

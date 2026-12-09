import type { ErrorRequestHandler } from 'express';
import mongoose from 'mongoose';
import { ZodError } from 'zod';
import { ApiError } from './domain.ts';

export const errors: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof ZodError) {
    return res.status(400).json({ error: 'Invalid request', issues: err.issues.map(i =>
      ({ field: i.path.join('.'), message: i.message })) });
  }
  if (err instanceof ApiError) return res.status(err.status).json({ error: err.message });
  if (err instanceof mongoose.Error.VersionError || err?.code === 11000) {
    return res.status(409).json({ error: 'Duplicate or concurrent modification' });
  }
  if ([400, 413, 415].includes(err?.status)) {
    return res.status(err.status).json({ error: 'Invalid or unsupported request' });
  }
  console.error('Unhandled error', err?.name);
  res.status(500).json({ error: 'Internal server error' });
};

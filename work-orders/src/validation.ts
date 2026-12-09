import { z } from 'zod';
import { priorities, statuses } from './domain.ts';

export const id = z.string().regex(/^[a-f\d]{24}$/i, 'Expected a MongoDB ID');
export const details = z.strictObject({
  subject: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1).max(4000),
  priority: z.enum(priorities),
  dueDate: z.iso.datetime({ offset: true }).transform(value => new Date(value)).pipe(z.date()),
  assignedTo: id.nullable().optional(),
});
export const change = z.strictObject({ status: z.enum(statuses) });
export const query = z.strictObject({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sort: z.enum(['createdAt', 'updatedAt', 'dueDate', 'subject']).default('createdAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
  search: z.string().trim().min(1).max(100).optional(),
  status: z.enum(statuses).optional(),
  priority: z.enum(priorities).optional(),
  assignedTo: id.optional(),
  createdBy: id.optional(),
});

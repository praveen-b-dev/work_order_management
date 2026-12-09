import { z } from 'zod';

const settings = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  MONGO_URI: z.string().regex(/^mongodb(\+srv)?:\/\/.+/),
  JWT_SECRET: z.string().regex(/^[a-f0-9]{64}$/i),
}).safeParse(process.env);

if (!settings.success) {
  throw new Error('Check environment variables: ' + settings.error.issues.map(i => i.path.join('.')).join(', '));
}
export const config = settings.data;

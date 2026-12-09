import mongoose from 'mongoose';
import { app } from './app.ts';
import { config } from './config.ts';
import { connect } from './db.ts';

try {
  await connect(config.MONGO_URI);
  const host = process.env.RENDER === 'true'
  ? '0.0.0.0'
  : '127.0.0.1';

  const server = app.listen(config.PORT, host, () => {
    console.log(`Server running on ${host}:${config.PORT}`);
  });
  const shutdown = () => server.close(() => void mongoose.disconnect());
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
} catch (error) {
  if (error instanceof Error) {
    console.error('Error Name:', error.name);
    console.error('Error Message:', error.message);
  }
  await mongoose.disconnect();
  process.exitCode = 1;
}

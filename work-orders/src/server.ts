import mongoose from 'mongoose';
import { app } from './app.ts';
import { config } from './config.ts';
import { connect } from './db.ts';

try {
  await connect(config.MONGO_URI);
  const server = app.listen(config.PORT, '127.0.0.1', () => {
    console.log('Listening on http://127.0.0.1:' + config.PORT);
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

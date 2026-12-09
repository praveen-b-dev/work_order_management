import { MongoMemoryServer } from 'mongodb-memory-server-core';

export function temporaryDatabase() {
  return MongoMemoryServer.create({
    binary: { version: '7.0.24' },
    instance: { args: process.platform === 'win32' ? [] : ['--nounixsocket'] },
  });
}

import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { startExecutionGateway } from './lib/execution-gateway';

const isMain =
  Boolean(process.argv[1]) &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);

if (isMain) {
  try {
    const server = startExecutionGateway();
    const shutdown = () => {
      server.close(() => process.exit(0));
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Could not start the execution gateway.');
    process.exit(1);
  }
}

export { createExecutionGateway, startExecutionGateway } from './lib/execution-gateway';

import { existsSync } from 'node:fs';
import { createApp } from './app.ts';
import { loadAssets } from './assets.ts';
import { loadConfig } from './config.ts';
import { Store } from './store.ts';

const config = loadConfig(process.env);
const folder = new URL('../../dist', import.meta.url).pathname;
// Without a build, e.g. during development, only the API is served.
const assets = existsSync(folder) ? loadAssets(folder) : new Map();
const store = new Store(config.databaseFile);
const server = createApp({ store, hosts: config.hosts, version: config.version, assets });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close(() => store.close());
    server.closeIdleConnections();
  });
}

server.listen(config.port, () => {
  console.log(`vacday-plan ${config.version} listens on port ${config.port}`);
});

import { existsSync } from 'node:fs';
import { createApp } from './app.ts';
import { loadAssets } from './assets.ts';
import { Backups } from './backup/backups.ts';
import { Cloud } from './backup/cloud.ts';
import { BackupService } from './backup/service.ts';
import { loadConfig } from './config.ts';
import { Store } from './store.ts';

const config = loadConfig(process.env);
const folder = new URL('../../dist', import.meta.url).pathname;
// Without a build, e.g. during development, only the API is served.
const assets = existsSync(folder) ? loadAssets(folder) : new Map();
const backups = new Backups(config.backupFolder);
const store = new Store(config.databaseFile, (old) => {
  console.log('Backed up before the upgrade to', backups.create(old, 'upgrade'));
});
const google = { login: 'https://oauth2.googleapis.com', api: 'https://www.googleapis.com' };
const cloud = new Cloud(config.cloudFile, google, {
  list: () => backups.list(),
  read: (name) => backups.read(name),
});
const backup = new BackupService(store, backups, cloud);
const server = createApp({ store, backup, hosts: config.hosts, version: config.version, assets });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    backup.stop();
    server.close(() => store.close());
    server.closeIdleConnections();
  });
}

backup.start();
server.listen(config.port, () => {
  console.log(`vacday-plan ${config.version} listens on port ${config.port}`);
});

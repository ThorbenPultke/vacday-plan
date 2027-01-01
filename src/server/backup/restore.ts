// Run by hand, also while the app is running: node src/server/backup/restore.ts [backup]
import { copyFileSync, rmSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { loadConfig } from '../config.ts';
import { Store } from '../store.ts';
import { Backups } from './backups.ts';

/** Replaces all data with a backup, which may be from an older version. Saves the current state. */
export function restore(databaseFile: string, backups: Backups, name: string): string {
  const copy = `${databaseFile}.restore`;
  const remove = () => {
    for (const suffix of ['', '-wal', '-shm']) rmSync(copy + suffix, { force: true });
  };
  remove();
  const store = new Store(databaseFile);
  try {
    copyFileSync(backups.pathOf(name), copy);
    // Opening it brings it to the current version.
    new Store(copy).close();
    const saved = backups.create(store, 'restore');
    store.replaceWith(copy);
    return saved;
  } finally {
    store.close();
    remove();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const config = loadConfig(process.env);
  const backups = new Backups(config.backupFolder);
  const [name] = process.argv.slice(2);
  if (name) {
    console.log('Saved the current state as', restore(config.databaseFile, backups, name));
    console.log('Restored. Reload the app in the browser.');
  } else {
    console.log(
      backups
        .list()
        .map((backup) => backup.name)
        .join('\n') || 'There are no backups.',
    );
  }
}

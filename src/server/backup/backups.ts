import { closeSync, fsyncSync, openSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Store } from '../store.ts';

export const backupKinds = ['daily', 'upgrade', 'manual', 'restore'] as const;
export type BackupKind = (typeof backupKinds)[number];

export interface Backup {
  name: string;
  kind: BackupKind;
  at: string;
  bytes: number;
}

/** How many to keep. Backups made by hand are never deleted. */
const KEEP: Record<BackupKind, number> = { daily: 14, upgrade: 5, restore: 5, manual: Infinity };

const PATTERN = /^vacday-plan-(daily|upgrade|manual|restore)-(\d{8}T\d{6})Z\.sqlite$/;

export function backupName(kind: BackupKind, now: Date): string {
  const stamp = now.toISOString().slice(0, 19).replace(/[-:]/g, '');
  return `vacday-plan-${kind}-${stamp}Z.sqlite`;
}

/** Null for files that are not backups. */
export function parseBackup(name: string, bytes: number): Backup | null {
  const [, kind, stamp] = PATTERN.exec(name) ?? [];
  if (!kind || !stamp) return null;
  const at = stamp.replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)/, '$1-$2-$3T$4:$5:$6Z');
  return { name, kind: kind as BackupKind, at, bytes };
}

export const newestFirst = (a: Backup, b: Backup) => (a.at < b.at ? 1 : -1);

/** Expects the newest first. */
export const expired = (backups: Backup[]): Backup[] =>
  backupKinds.flatMap((kind) => backups.filter((backup) => backup.kind === kind).slice(KEEP[kind]));

function verify(file: string) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const row = db.prepare('PRAGMA quick_check').get() as { quick_check: string };
    if (row.quick_check !== 'ok') throw new Error(`The backup is damaged: ${row.quick_check}`);
    db.prepare('SELECT count(*) FROM people').get();
  } finally {
    db.close();
  }
}

/** The backups in one folder. */
export class Backups {
  readonly #folder: string;

  constructor(folder: string) {
    this.#folder = folder;
  }

  /** Newest first. */
  list(): Backup[] {
    return readdirSync(this.#folder)
      .flatMap((name) => {
        const backup = PATTERN.test(name) && parseBackup(name, statSync(this.pathOf(name)).size);
        return backup ? [backup] : [];
      })
      .sort(newestFirst);
  }

  pathOf(name: string): string {
    if (!PATTERN.test(name)) throw new Error(`Not a backup: ${name}`);
    return join(this.#folder, name);
  }

  read(name: string): Promise<Buffer> {
    return readFile(this.pathOf(name));
  }

  /** The name only appears once the backup is complete and readable. */
  create(store: Store, kind: BackupKind): string {
    const name = backupName(kind, new Date());
    const part = `${this.pathOf(name)}.part`;
    rmSync(part, { force: true });
    try {
      store.copyTo(part);
      verify(part);
      const file = openSync(part, 'r+');
      fsyncSync(file);
      closeSync(file);
      renameSync(part, this.pathOf(name));
    } finally {
      rmSync(part, { force: true });
    }
    for (const old of expired(this.list())) rmSync(this.pathOf(old.name));
    return name;
  }
}

import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PersonInput } from '../../shared/vacation.ts';
import { Store } from '../store.ts';
import { backupName, Backups } from './backups.ts';
import { Cloud } from './cloud.ts';
import { restore } from './restore.ts';
import { BackupService } from './service.ts';

const anna: PersonInput = {
  name: 'Anna',
  color: 0,
  years: {
    2027: {
      days: 30,
      carryOver: 0,
      extra: 0,
      region: 'NW',
      workdays: [0, 1, 2, 3, 4],
      weeklyHours: 40,
      eves: 'half',
    },
  },
};
const trip = {
  title: 'Sea',
  comment: '',
  start: '2027-08-02',
  end: '2027-08-06',
  startHalf: false,
  endHalf: false,
  people: [1],
  overtime: [],
};

let root: string;
let file: string;
let backups: Backups;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'vacday-'));
  file = join(root, 'db.sqlite');
  backups = new Backups(root);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

afterEach(() => {
  rmSync(root, { recursive: true });
  vi.restoreAllMocks();
});

/** A database as version 0.1.0 wrote it during its development. */
function writeOldDatabase(path: string) {
  const db = new DatabaseSync(path);
  db.exec(
    `CREATE TABLE people (id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL) STRICT;
     CREATE TABLE periods (id TEXT PRIMARY KEY, updated_at INTEGER NOT NULL, data TEXT NOT NULL) STRICT;
     PRAGMA user_version = 1;`,
  );
  const old = {
    name: 'Ben',
    color: 1,
    region: 'BE',
    workdays: [0, 1],
    evesFree: true,
    allowances: { 2026: { days: 28, carryOver: 1 }, 2027: { days: 30, carryOver: 2 } },
  };
  db.prepare('INSERT INTO people (data) VALUES (?)').run(JSON.stringify(old));
  const oldTrip: Partial<typeof trip> = { ...trip };
  delete oldTrip.overtime;
  db.prepare(`INSERT INTO periods VALUES ('a', 5, ?)`).run(JSON.stringify(oldTrip));
  db.close();
}

it('keeps data across restarts', () => {
  const first = new Store(file);
  first.createPerson(anna);
  first.savePeriod(trip);
  first.close();
  const second = new Store(file);
  expect(second.read()).toMatchObject({ people: [anna], periods: [trip] });
  second.close();
});

it('upgrades older data, after a backup', () => {
  writeOldDatabase(file);
  const store = new Store(file, (old) => backups.create(old, 'upgrade'));
  const rules = { region: 'BE', workdays: [0, 1], eves: 'free', extra: 0, weeklyHours: 40 };
  const years = {
    2026: { days: 28, carryOver: 1, ...rules },
    2027: { days: 30, carryOver: 2, ...rules },
  };
  expect(store.read().people).toEqual([{ id: 1, name: 'Ben', color: 1, years }]);
  expect(store.read().periods).toEqual([{ ...trip, id: 'a', updatedAt: 5 }]);
  store.close();
  expect(backups.list()).toMatchObject([{ kind: 'upgrade' }]);
  // Only once.
  new Store(file, () => expect.unreachable()).close();
});

it('restores a backup while the app is running, and saves the state before', () => {
  const store = new Store(file);
  store.createPerson(anna);
  store.savePeriod(trip);
  const name = backups.create(store, 'manual');
  store.deletePerson(1);
  store.createPerson({ ...anna, name: 'Clara' });

  const saved = restore(file, backups, name);
  expect(store.read()).toMatchObject({ people: [{ name: 'Anna' }], periods: [trip] });
  restore(file, backups, saved);
  expect(store.read()).toMatchObject({ people: [{ name: 'Clara' }], periods: [] });
  store.close();
  expect(readdirSync(root).filter((entry) => entry.includes('.restore'))).toEqual([]);
});

it('restores a backup of an older version', () => {
  const name = backupName('daily', new Date());
  writeOldDatabase(join(root, name));
  const store = new Store(file);
  restore(file, backups, name);
  expect(store.read().people).toMatchObject([{ name: 'Ben', years: { 2027: { eves: 'free' } } }]);
  store.close();
});

it('changes nothing when a backup is damaged', () => {
  const store = new Store(file);
  store.createPerson(anna);
  const name = backupName('daily', new Date());
  writeFileSync(join(root, name), 'not a database');
  expect(() => restore(file, backups, name)).toThrow();
  expect(() => restore(file, backups, '../db.sqlite')).toThrow('Not a backup');
  expect(store.read().people).toHaveLength(1);
  store.close();
});

it('makes one daily backup, and keeps those of two weeks', async () => {
  const store = new Store(file);
  for (let day = 1; day <= 16; day += 1) {
    writeFileSync(join(root, backupName('daily', new Date(Date.UTC(2026, 0, day)))), '');
  }
  const cloud = new Cloud(join(root, 'google.json'), { login: '', api: '' }, backups);
  const service = new BackupService(store, backups, cloud);
  await service.runDaily();
  await service.runDaily();
  const list = backups.list();
  expect(list).toHaveLength(14);
  expect(list[0]?.at.slice(0, 10)).toBe(new Date().toISOString().slice(0, 10));
  expect(service.status()).toMatchObject({ failed: false });
  store.close();
});

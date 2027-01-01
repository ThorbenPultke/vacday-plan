import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { Region } from '../shared/holidays.ts';
import {
  DEFAULT_DAYS,
  DEFAULT_WEEKLY_HOURS,
  findConflict,
  type EveRule,
  type Period,
  type PeriodInput,
  type Person,
  type PersonInput,
  type State,
  type YearRules,
} from '../shared/vacation.ts';

export class NotFound extends Error {}
export class Conflict extends Error {}

/** Up to version 1 of the database, the rules of a person were the same in all years. */
interface OldPerson {
  name: string;
  color: number;
  region: Region;
  workdays: number[];
  evesFree: boolean;
  allowances: Record<string, { days: number; carryOver: number }>;
}

function moveRulesIntoYears(db: DatabaseSync) {
  const rows = db.prepare('SELECT id, data FROM people').all() as { id: number; data: string }[];
  for (const { id, data } of rows) {
    const { name, color, region, workdays, evesFree, allowances } = JSON.parse(data) as OldPerson;
    const entries = Object.entries(allowances);
    if (entries.length === 0) {
      entries.push([String(new Date().getFullYear()), { days: DEFAULT_DAYS, carryOver: 0 }]);
    }
    const eves: EveRule = evesFree ? 'free' : 'half';
    const years = Object.fromEntries(
      entries.map(([year, allowance]) => [year, { ...allowance, region, workdays, eves }]),
    );
    const person = { name, color, years };
    db.prepare('UPDATE people SET data = ? WHERE id = ?').run(JSON.stringify(person), id);
  }
}

/** Up to version 2, there was neither special leave nor overtime. */
function addOvertime(db: DatabaseSync) {
  const rows = db.prepare('SELECT id, data FROM people').all() as { id: number; data: string }[];
  for (const { id, data } of rows) {
    const person = JSON.parse(data) as PersonInput;
    for (const [year, rules] of Object.entries(person.years)) {
      const added: Partial<YearRules> = { extra: 0, weeklyHours: DEFAULT_WEEKLY_HOURS };
      person.years[year] = { ...rules, ...added };
    }
    db.prepare('UPDATE people SET data = ? WHERE id = ?').run(JSON.stringify(person), id);
  }
  db.exec(`UPDATE periods SET data = json_set(data, '$.overtime', json('[]'))`);
}

/** Each entry runs once, in order. Only ever append. */
const migrations: ((db: DatabaseSync) => void)[] = [
  (db) =>
    db.exec(
      `CREATE TABLE people (
         id INTEGER PRIMARY KEY AUTOINCREMENT,
         data TEXT NOT NULL
       ) STRICT;
       CREATE TABLE periods (
         id TEXT PRIMARY KEY,
         updated_at INTEGER NOT NULL,
         data TEXT NOT NULL
       ) STRICT;`,
    ),
  moveRulesIntoYears,
  addOvertime,
];

/** Everything is read at once: a household has a few people and some dozen periods a year. */
export class Store {
  readonly #db: DatabaseSync;

  /** `beforeUpgrade` runs before the data of an older version is changed. */
  constructor(file: string, beforeUpgrade?: (store: Store) => void) {
    // Waits for a restore, which runs in a process of its own.
    this.#db = new DatabaseSync(file, { timeout: 5000 });
    this.#db.exec('PRAGMA journal_mode = WAL');
    const row = this.#db.prepare('PRAGMA user_version').get() as { user_version: number };
    const current = row.user_version;
    if (current > migrations.length) {
      throw new Error('The database was written by a newer version of the app.');
    }
    if (current > 0 && current < migrations.length) beforeUpgrade?.(this);
    migrations.slice(current).forEach((migrate, index) => {
      this.#transaction(() => {
        migrate(this.#db);
        this.#db.exec(`PRAGMA user_version = ${current + index + 1}`);
      });
    });
  }

  /** Writes a complete copy into a new file. */
  copyTo(file: string) {
    this.#db.prepare('VACUUM INTO ?').run(file);
  }

  /** Replaces all data with that of another database of the same version. */
  replaceWith(file: string) {
    this.#db.prepare('ATTACH ? AS other').run(file);
    try {
      this.#transaction(() => {
        this.#db.exec(
          `DELETE FROM people; INSERT INTO people SELECT * FROM other.people;
           DELETE FROM periods; INSERT INTO periods SELECT * FROM other.periods;`,
        );
      });
    } finally {
      this.#db.exec('DETACH other');
    }
  }

  close() {
    this.#db.close();
  }

  read(): State {
    const people = this.#db.prepare('SELECT id, data FROM people ORDER BY id').all() as {
      id: number;
      data: string;
    }[];
    const periods = this.#db.prepare('SELECT id, updated_at, data FROM periods').all() as {
      id: string;
      updated_at: number;
      data: string;
    }[];
    return {
      people: people.map(({ id, data }) => ({ ...(JSON.parse(data) as PersonInput), id })),
      periods: periods
        .map(({ id, updated_at, data }) => ({
          ...(JSON.parse(data) as PeriodInput),
          id,
          updatedAt: updated_at,
        }))
        .sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end)),
    };
  }

  createPerson(input: PersonInput): Person {
    const { lastInsertRowid } = this.#db
      .prepare('INSERT INTO people (data) VALUES (?)')
      .run(JSON.stringify(input));
    return { ...input, id: Number(lastInsertRowid) };
  }

  updatePerson(id: number, input: PersonInput): Person {
    return this.#transaction(() => {
      const { changes } = this.#db
        .prepare('UPDATE people SET data = ? WHERE id = ?')
        .run(JSON.stringify(input), id);
      if (changes === 0) throw new NotFound();
      // Calendar notes depend on the person, so their entries count as changed.
      for (const period of this.read().periods) {
        if (period.people.includes(id)) this.#write(period.id, period);
      }
      return { ...input, id };
    });
  }

  /** Also deletes the periods that nobody else takes part in. */
  deletePerson(id: number) {
    this.#transaction(() => {
      const { changes } = this.#db.prepare('DELETE FROM people WHERE id = ?').run(id);
      if (changes === 0) throw new NotFound();
      for (const period of this.read().periods) {
        if (!period.people.includes(id)) continue;
        const people = period.people.filter((other) => other !== id);
        const overtime = period.overtime.filter((other) => other !== id);
        if (people.length === 0) this.deletePeriod(period.id);
        else this.#write(period.id, { ...period, people, overtime });
      }
    });
  }

  /** With the ID of a deleted period, this brings it back. */
  savePeriod(input: PeriodInput, id: string = randomUUID()): Period {
    const { people, periods } = this.read();
    if (!input.people.every((person) => people.some((other) => other.id === person))) {
      throw new NotFound();
    }
    if (findConflict(input, periods, id)) throw new Conflict();
    return this.#write(id, input);
  }

  deletePeriod(id: string) {
    const { changes } = this.#db.prepare('DELETE FROM periods WHERE id = ?').run(id);
    if (changes === 0) throw new NotFound();
  }

  #transaction<T>(action: () => T): T {
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      this.#db.exec('COMMIT');
      return result;
    } catch (error) {
      this.#db.exec('ROLLBACK');
      throw error;
    }
  }

  #write(id: string, input: PeriodInput): Period {
    const updatedAt = Date.now();
    const { title, comment, start, end, startHalf, endHalf, people, overtime } = input;
    const data = { title, comment, start, end, startHalf, endHalf, people, overtime };
    this.#db
      .prepare(
        `INSERT INTO periods (id, updated_at, data) VALUES (?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET updated_at = excluded.updated_at, data = excluded.data`,
      )
      .run(id, updatedAt, JSON.stringify(data));
    return { ...data, id, updatedAt };
  }
}

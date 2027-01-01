import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {
  findConflict,
  type Period,
  type PeriodInput,
  type Person,
  type PersonInput,
  type State,
} from '../shared/vacation.ts';

export class NotFound extends Error {}
export class Conflict extends Error {}

/** Each entry runs once, in order. Only ever append. */
const migrations = [
  `CREATE TABLE people (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     data TEXT NOT NULL
   ) STRICT;
   CREATE TABLE periods (
     id TEXT PRIMARY KEY,
     updated_at INTEGER NOT NULL,
     data TEXT NOT NULL
   ) STRICT;`,
];

/** Everything is read at once: a household has a few people and some dozen periods a year. */
export class Store {
  readonly #db: DatabaseSync;

  constructor(file: string) {
    this.#db = new DatabaseSync(file);
    this.#db.exec('PRAGMA journal_mode = WAL');
    const row = this.#db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (row.user_version > migrations.length) {
      throw new Error('The database was written by a newer version of the app.');
    }
    migrations.slice(row.user_version).forEach((sql, index) => {
      const version = row.user_version + index + 1;
      this.#db.exec(`BEGIN; ${sql} PRAGMA user_version = ${version}; COMMIT;`);
    });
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
        if (people.length === 0) this.deletePeriod(period.id);
        else this.#write(period.id, { ...period, people });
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
    this.#db.exec('BEGIN');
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
    const { title, comment, start, end, startHalf, endHalf, people } = input;
    const data = { title, comment, start, end, startHalf, endHalf, people };
    this.#db
      .prepare(
        `INSERT INTO periods (id, updated_at, data) VALUES (?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET updated_at = excluded.updated_at, data = excluded.data`,
      )
      .run(id, updatedAt, JSON.stringify(data));
    return { ...data, id, updatedAt };
  }
}

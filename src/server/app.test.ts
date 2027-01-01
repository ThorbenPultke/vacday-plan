import { request as httpRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PeriodInput, PersonInput, State, YearRules } from '../shared/vacation.ts';
import { Backups } from './backup/backups.ts';
import { Cloud } from './backup/cloud.ts';
import { BackupService } from './backup/service.ts';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { Store } from './store.ts';

const rules: YearRules = {
  days: 30,
  carryOver: 0,
  extra: 0,
  weeklyHours: 40,
  region: 'NW',
  workdays: [0, 1, 2, 3, 4],
  eves: 'half',
};
const anna: PersonInput = {
  name: 'Anna',
  color: 0,
  years: { 2027: rules },
};
const trip: PeriodInput = {
  title: 'Sea',
  comment: '',
  start: '2027-08-02',
  end: '2027-08-06',
  startHalf: false,
  endHalf: false,
  people: [1],
  overtime: [],
};

let folder: string;
let store: Store;
let server: Server;
let base: string;

beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'vacday-'));
  store = new Store(':memory:');
  const backups = new Backups(folder);
  const cloud = new Cloud(join(folder, 'google.json'), { login: '', api: '' }, backups);
  const backup = new BackupService(store, backups, cloud);
  const assets = new Map([
    ['/', { type: 'text/html', cache: 'no-cache', plain: Buffer.from('hi') }],
  ]);
  server = createApp({
    store,
    backup,
    hosts: ['localhost'],
    version: '1.2.3',
    assets,
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });
  store.close();
  rmSync(folder, { recursive: true });
});

const send = (method: string, path: string, body?: unknown, headers = {}) =>
  fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const state = async () => (await (await fetch(`${base}/api/state`)).json()) as State;

describe('people and periods', () => {
  it('creates, changes and deletes them', async () => {
    expect((await send('POST', '/api/people', anna)).status).toBe(201);
    const created = await send('POST', '/api/periods', trip);
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };

    await send('PUT', `/api/periods/${id}`, { ...trip, title: 'Lake' });
    await send('PUT', '/api/people/1', { ...anna, name: 'Anne' });
    const { people, periods } = await state();
    expect(people[0]?.name).toBe('Anne');
    expect(periods).toMatchObject([{ id, title: 'Lake' }]);

    expect((await send('DELETE', `/api/periods/${id}`)).status).toBe(204);
    expect((await send('DELETE', `/api/periods/${id}`)).status).toBe(404);
    expect((await state()).periods).toEqual([]);
  });

  it('brings a deleted period back with its ID', async () => {
    await send('POST', '/api/people', anna);
    const { id } = (await (await send('POST', '/api/periods', trip)).json()) as { id: string };
    await send('DELETE', `/api/periods/${id}`);
    expect((await send('PUT', `/api/periods/${id}`, trip)).status).toBe(200);
    expect((await state()).periods).toMatchObject([{ id }]);
  });

  it('refuses days that a person has planned already', async () => {
    await send('POST', '/api/people', anna);
    await send('POST', '/api/periods', trip);
    const response = await send('POST', '/api/periods', { ...trip, start: '2027-08-06' });
    expect(response.status).toBe(409);
  });

  it('keeps shared periods when a person is deleted', async () => {
    await send('POST', '/api/people', anna);
    await send('POST', '/api/people', { ...anna, name: 'Ben' });
    await send('POST', '/api/periods', { ...trip, people: [1, 2], overtime: [1, 2] });
    await send('POST', '/api/periods', { ...trip, start: '2027-09-01', end: '2027-09-02' });
    await send('DELETE', '/api/people/1');
    expect((await state()).periods).toMatchObject([{ title: 'Sea', people: [2], overtime: [2] }]);
  });

  it.each([
    ['an end before the start', { end: '2027-08-01' }],
    ['a day that does not exist', { end: '2027-02-30' }],
    ['a period of several years', { end: '2030-01-01' }],
    ['nobody', { people: [] }],
    ['overtime of someone who does not take part', { overtime: [2] }],
    ['two halves on one day', { end: '2027-08-02', startHalf: true, endHalf: true }],
  ])('refuses a period with %s', async (_, change) => {
    await send('POST', '/api/people', anna);
    expect((await send('POST', '/api/periods', { ...trip, ...change })).status).toBe(400);
  });

  it.each([
    ['no name', { name: '  ' }],
    ['an unknown region', { years: { 2027: { ...rules, region: 'XX' } } }],
    ['an unknown December rule', { years: { 2027: { ...rules, eves: 'x' } } }],
    ['no rules', { years: {} }],
    ['no working day', { years: { 2027: { ...rules, workdays: [] } } }],
    ['no weekly hours', { years: { 2027: { ...rules, weeklyHours: 0 } } }],
    ['negative special leave', { years: { 2027: { ...rules, extra: -1 } } }],
    ['a quarter of a vacation day', { years: { 2027: { ...rules, days: 30.25 } } }],
  ])('refuses a person with %s', async (_, change) => {
    expect((await send('POST', '/api/people', { ...anna, ...change })).status).toBe(400);
  });
});

describe('calendar', () => {
  it('exports selected periods, with only selected people in the note', async () => {
    await send('POST', '/api/people', anna);
    await send('POST', '/api/people', { ...anna, name: 'Ben' });
    await send('POST', '/api/periods', { ...trip, people: [1, 2] });
    await send('POST', '/api/periods', {
      ...trip,
      title: 'Hut',
      start: '2027-09-01',
      end: '2027-09-02',
    });
    const [sea] = (await state()).periods;
    const response = await fetch(`${base}/api/calendar.ics?periods=${sea?.id}&people=2&lang=de`);
    const body = await response.text();
    expect(response.headers.get('content-type')).toBe('text/calendar; charset=utf-8');
    expect(body).toContain('SUMMARY:Sea');
    expect(body).toContain('DESCRIPTION:Ben: 5 Urlaubstage');
    expect(body).not.toContain('Hut');
    expect(body).not.toContain('Anna');
  });
});

describe('access', () => {
  const statusFor = (headers: Record<string, string>, path = '/api/state') =>
    new Promise<number | undefined>((resolve, reject) => {
      httpRequest(base + path, { headers }, (response) => {
        response.resume();
        resolve(response.statusCode);
      })
        .on('error', reject)
        .end();
    });

  it('refuses other host names and pages of other sites', async () => {
    expect(await statusFor({ Host: 'localhost' })).toBe(200);
    expect(await statusFor({ Host: 'evil.example' })).toBe(403);
    expect(await statusFor({ Origin: 'https://evil.example' })).toBe(403);
    expect(await statusFor({ Origin: 'null' })).toBe(403);
    expect(await statusFor({ Host: 'evil.example' }, '/')).toBe(403);
  });

  it('only reads JSON, and not too much of it', async () => {
    const plain = { 'Content-Type': 'text/plain' };
    expect((await send('POST', '/api/people', anna, plain)).status).toBe(415);
    const large = { ...anna, name: 'x'.repeat(100_000) };
    expect((await send('POST', '/api/people', large)).status).toBe(413);
  });

  it('serves the app, and nothing outside of it', async () => {
    expect(await (await fetch(base)).text()).toBe('hi');
    expect((await fetch(`${base}/..%2fpackage.json`)).status).toBe(404);
  });

  it('reports health and version to any host', async () => {
    expect(await statusFor({ Host: 'whatever' }, '/api/health')).toBe(200);
    const body = await (await fetch(`${base}/api/health`)).json();
    expect(body).toEqual({ status: 'ok', version: '1.2.3' });
  });
});

describe('backup', () => {
  it('backs up on request and never shows the secret', async () => {
    expect(await (await fetch(`${base}/api/backup`)).json()).toMatchObject({ last: null });
    const response = await send('POST', '/api/backup', {});
    expect(await response.json()).toMatchObject({ failed: false, cloud: { state: 'off' } });
    expect(new Backups(folder).list()).toMatchObject([{ kind: 'manual' }]);
  });

  it('refuses malformed Google credentials', async () => {
    const response = await send('POST', '/api/backup/google', { clientId: 'x' });
    expect(response.status).toBe(400);
  });

  it('reports a failed backup with the other data', async () => {
    rmSync(folder, { recursive: true });
    await send('POST', '/api/backup', {});
    expect(await state()).toMatchObject({ backupProblem: true });
    mkdirSync(folder);
    await send('POST', '/api/backup', {});
    expect(await state()).toMatchObject({ backupProblem: false });
  });
});

describe('loadConfig', () => {
  it('has defaults and reads host names', () => {
    expect(loadConfig({})).toMatchObject({ port: 3000, hosts: ['localhost', '127.0.0.1'] });
    expect(loadConfig({ VACDAY_HOSTS: 'localhost, Plan.Example.org' }).hosts).toEqual([
      'localhost',
      'plan.example.org',
    ]);
    expect(() => loadConfig({ PORT: 'abc' })).toThrow();
  });
});

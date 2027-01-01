import { createServer, type Server } from 'node:http';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { backupName, newestFirst, parseBackup } from './backups.ts';
import { Cloud, planUpload } from './cloud.ts';

const day = (number: number) => backupName('daily', new Date(Date.UTC(2026, 0, number, 3)));
const FOLDER = 'application/vnd.google-apps.folder';

interface File {
  name: string;
  mimeType: string;
  parents?: string[];
  appProperties?: { app: string };
  data: Buffer;
}

/** Answers like Google, as far as it is used here. */
let server: Server;
let directory: string;
let base: string;
let files: Map<string, File>;
let uploads: { id: string; file: File; data: Buffer }[];
let signedIn: boolean;
let revoked: boolean;
let apiEnabled: boolean;
let forms: URLSearchParams[];
let local: Map<string, Buffer>;

beforeEach(async () => {
  [files, uploads, forms] = [new Map(), [], []];
  [signedIn, revoked, apiEnabled] = [false, false, true];
  local = new Map([[day(1), Buffer.from('first')]]);
  directory = mkdtempSync(join(tmpdir(), 'google-'));
  server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks);
    const url = new URL(request.url ?? '', base);
    const answer = (status: number, value: unknown, headers = {}) => {
      response.writeHead(status, { 'content-type': 'application/json', ...headers });
      response.end(value === undefined ? undefined : JSON.stringify(value));
    };
    if (url.pathname === '/device/code') {
      return answer(200, {
        device_code: 'device',
        user_code: 'ABCD',
        verification_url: 'https://example.org',
        expires_in: 60,
        interval: 0.01,
      });
    }
    if (url.pathname === '/token') {
      const form = new URLSearchParams(body.toString());
      forms.push(form);
      if (form.get('client_secret') !== 'secret') return answer(401, { error: 'invalid_client' });
      const tokens = { access_token: 'access', expires_in: 0 };
      if (form.has('device_code')) {
        return signedIn
          ? answer(200, { ...tokens, refresh_token: 'refresh' })
          : answer(428, { error: 'authorization_pending' });
      }
      const valid = !revoked && form.get('refresh_token') === 'refresh';
      return valid ? answer(200, tokens) : answer(400, { error: 'invalid_grant' });
    }
    if (request.method === 'PUT') {
      const upload = uploads[Number(url.searchParams.get('upload_id'))];
      const [, start, total] =
        /^bytes (\d+)-\d+\/(\d+)$/.exec(request.headers['content-range'] ?? '') ?? [];
      if (!upload || upload.data.length !== Number(start)) return answer(400, {});
      // Google may keep less than it was sent.
      const complete = Number(start) + body.length === Number(total);
      const kept = complete ? body : body.subarray(0, body.length - 256 * 1024);
      upload.data = Buffer.concat([upload.data, kept]);
      if (!complete) {
        return answer(308, undefined, { range: `bytes=0-${upload.data.length - 1}` });
      }
      files.set(upload.id, { ...upload.file, data: upload.data });
      return answer(200, { id: upload.id, size: String(upload.data.length) });
    }
    if (request.headers.authorization !== 'Bearer access') return answer(401, {});
    if (!apiEnabled) return answer(403, { error: { message: 'Drive API has not been used' } });
    const id = url.pathname.split('/files/')[1];
    if (url.pathname.startsWith('/upload/')) {
      const file = id ? files.get(id) : { data: Buffer.alloc(0), ...JSON.parse(body.toString()) };
      if (!file) return answer(404, {});
      uploads.push({ id: id ?? `file-${uploads.length}`, file, data: Buffer.alloc(0) });
      return answer(200, undefined, {
        location: `${base}/session?upload_id=${uploads.length - 1}`,
      });
    }
    if (request.method === 'DELETE' && id) {
      files.delete(id);
      return response.writeHead(204).end();
    }
    if (request.method === 'POST') {
      files.set('folder', { data: Buffer.alloc(0), ...JSON.parse(body.toString()) });
      return answer(200, { id: 'folder' });
    }
    const query = url.searchParams.get('q') ?? '';
    const folders = query.includes(`mimeType = '${FOLDER}'`);
    const all = [...files].filter(([, file]) =>
      folders ? query.includes(`value='${file.appProperties?.app}'`) : file.mimeType !== FOLDER,
    );
    // One file per page.
    const page = Number(url.searchParams.get('pageToken') ?? 0);
    answer(200, {
      files: all
        .slice(page, page + 1)
        .map(([key, { name, data }]) => ({ id: key, name, size: String(data.length) })),
      ...(page + 1 < all.length && { nextPageToken: String(page + 1) }),
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  server.close();
  rmSync(directory, { recursive: true });
  vi.restoreAllMocks();
});

const listed = (entries: [string, Buffer][]) =>
  entries.flatMap(([name, data]) => parseBackup(name, data.length) ?? []).sort(newestFirst);

const open = () =>
  new Cloud(
    join(directory, 'google.json'),
    { login: base, api: base },
    {
      list: () => listed([...local]),
      read: async (name) => local.get(name) ?? Buffer.alloc(0),
    },
  );
const app = { clientId: 'app' };

async function connected() {
  const drive = open();
  await drive.connect({ ...app, clientSecret: 'secret' });
  expect(drive.status()).toMatchObject({
    state: 'connecting',
    code: { userCode: 'ABCD', url: 'https://example.org' },
  });
  signedIn = true;
  await vi.waitFor(() => expect(drive.status().files).toBe(1));
  return drive;
}
const stored = (name: string) => [...files.values()].filter((file) => file.name === name);

it('connects with a code and uploads into one folder', async () => {
  await connected();
  expect(stored('Vacday Plan')).toMatchObject([{ mimeType: FOLDER }]);
  expect(stored(day(1))).toMatchObject([{ parents: ['folder'], data: Buffer.from('first') }]);

  // In several parts, after a restart, into the folder that is already there.
  const large = Buffer.alloc(25 * 1024 * 1024, 'abc');
  local.set(day(2), large);
  const restarted = open();
  await restarted.upload();
  expect(stored(day(2))).toHaveLength(1);
  expect(stored(day(2))[0]?.data.equals(large)).toBe(true);
  expect(stored('Vacday Plan')).toHaveLength(1);
  expect(restarted.status()).toMatchObject({ files: 2, failed: false });
  await restarted.upload();
  expect(uploads).toHaveLength(2);
});

it('leaves the folder of another app in the same Google project alone', async () => {
  const other = { name: 'Fit-Track', mimeType: FOLDER, data: Buffer.alloc(0) };
  files.set('other', { ...other, appProperties: { app: 'other' } });
  await connected();
  expect(stored(day(1))).toMatchObject([{ parents: ['folder'] }]);
});

it('replaces an incomplete file instead of adding a second one', async () => {
  const drive = await connected();
  local.set(day(1), Buffer.from('first, but longer'));
  await drive.upload();
  expect(stored(day(1)).map(({ data }) => data.toString())).toEqual(['first, but longer']);
});

it('deletes old backups, but nothing when the local folder is lost', async () => {
  const drive = await connected();
  for (let number = 2; number <= 16; number += 1) local.set(day(number), Buffer.from('later'));
  await drive.upload();
  expect(drive.status().files).toBe(14);
  local.clear();
  await drive.upload();
  expect(files.size).toBe(14 + 1);
});

it('signs in again without the secret, which Google shows only once', async () => {
  const drive = await connected();
  revoked = true;
  await drive.upload();
  expect(drive.status()).toMatchObject({ state: 'expired', clientId: 'app' });
  expect(JSON.stringify(drive.status())).not.toContain('secret');
  revoked = false;
  await drive.connect(app);
  await vi.waitFor(() => expect(drive.status().state).toBe('connected'));
  expect(forms.at(-1)?.get('client_secret')).toBe('secret');
});

it('shows a wrong secret and a Drive API that is turned off', async () => {
  const drive = open();
  await drive.connect({ ...app, clientSecret: 'wrong' });
  await vi.waitFor(() => expect(drive.status().state).toBe('off'));
  expect(drive.status()).toMatchObject({ failed: true });

  [apiEnabled, signedIn] = [false, true];
  await drive.connect({ ...app, clientSecret: 'secret' });
  await vi.waitFor(() => expect(drive.status().failed).toBe(true));
  expect(drive.status()).toMatchObject({ state: 'connected', files: 0, lastUpload: null });
});

it('forgets the sign-in when disconnected, also in the middle of connecting', async () => {
  const drive = await connected();
  drive.disconnect();
  expect(existsSync(join(directory, 'google.json'))).toBe(false);
  signedIn = false;
  await drive.connect({ ...app, clientSecret: 'secret' });
  drive.disconnect();
  signedIn = true;
  await new Promise((resolve) => setTimeout(resolve, 60));
  expect(drive.status()).toMatchObject({ state: 'off', code: null, files: 0 });
  expect(stored(day(1))).toHaveLength(1);
});

it('uploads a file again that is incomplete', () => {
  const local = listed([[day(1), Buffer.from('first')]]);
  const remote = listed([[day(1), Buffer.from('fir')]]).map((file) => ({ ...file, id: 'x' }));
  expect(planUpload(local, remote).upload).toEqual(local);
});

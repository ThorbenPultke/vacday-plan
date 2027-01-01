import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import type { CloudConnect, CloudStatus } from '../../shared/backup.ts';
import { expired, newestFirst, type Backup } from './backups.ts';
import { DriveFiles, SCOPE, type RemoteFile } from './google-drive.ts';

interface Stored {
  clientId: string;
  clientSecret: string;
  /** Null when the sign-in is no longer accepted. */
  refreshToken: string | null;
  lastUpload: string | null;
  files: number;
}

interface Source {
  list: () => Backup[];
  read: (name: string) => Promise<Buffer>;
}

export interface GoogleUrls {
  login: string;
  api: string;
}

interface Tokens {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
}

/** The sign-in was withdrawn or ran out, so only the user can help. */
class SignInError extends Error {}

/**
 * What to change in Google Drive. The same number of backups is kept as here, but counted over
 * both places: if the local folder is lost, nothing is deleted.
 */
export function planUpload(local: Backup[], remote: RemoteFile[]) {
  const complete = remote.filter(({ name, bytes }) =>
    local.every((file) => file.name !== name || file.bytes === bytes),
  );
  const stored = new Set(complete.map(({ name }) => name));
  const missing = local.filter(({ name }) => !stored.has(name));
  const old = new Set(expired([...complete, ...missing].sort(newestFirst)).map(({ name }) => name));
  return {
    upload: missing.filter(({ name }) => !old.has(name)),
    remove: complete.filter(({ name }) => old.has(name)),
  };
}

/** Copies the backups to Google Drive once the user has connected it. */
export class Cloud {
  readonly #path: string;
  readonly #urls: GoogleUrls;
  readonly #source: Source;
  #stored: Stored | null;
  #code: CloudStatus['code'] = null;
  #failed = false;
  #access: { token: string; until: number } | null = null;
  /** Goes up with every connect and disconnect, so that older work cannot save anything. */
  #session = 0;
  #running: Promise<void> | null = null;

  constructor(path: string, urls: GoogleUrls, source: Source) {
    this.#path = path;
    this.#urls = urls;
    this.#source = source;
    this.#stored = read(path);
  }

  status(): CloudStatus {
    let state: CloudStatus['state'] = 'off';
    if (this.#code) state = 'connecting';
    else if (this.#stored) state = this.#stored.refreshToken ? 'connected' : 'expired';
    return {
      state,
      clientId: this.#stored?.clientId ?? null,
      code: this.#code,
      lastUpload: this.#stored?.lastUpload ?? null,
      files: this.#stored?.files ?? 0,
      failed: this.#failed,
    };
  }

  /** Asks for a code. The user enters it in any browser, so Google needs no address of this app. */
  async connect({ clientId, clientSecret }: CloudConnect): Promise<void> {
    const session = ++this.#session;
    this.#code = null;
    this.#failed = true;
    // Google shows the secret only once, so signing in again works without it.
    const kept = this.#stored?.clientId === clientId ? this.#stored.clientSecret : '';
    const answer = await login(`${this.#urls.login}/device/code`, {
      client_id: clientId,
      scope: SCOPE,
    });
    if (!answer.ok) throw new Error(`Google refused to give a code: ${answer.error}`);
    if (session !== this.#session) return;
    const { device_code, user_code, verification_url, expires_in, interval } =
      answer.body as unknown as {
        device_code: string;
        user_code: string;
        verification_url: string;
        expires_in: number;
        interval?: number;
      };
    const expires = Date.now() + expires_in * 1000;
    this.#failed = false;
    this.#code = { userCode: user_code, url: verification_url };
    const app = { clientId, clientSecret: clientSecret ?? kept };
    this.#waitForUser(session, app, device_code, expires, interval ?? 5)
      .catch((error: unknown) => {
        console.error('Connecting Google Drive failed:', error);
        if (session === this.#session) this.#failed = true;
      })
      .finally(() => {
        if (session === this.#session) this.#code = null;
      });
  }

  /** Forgets the sign-in. The uploaded files stay. */
  disconnect() {
    this.#session += 1;
    this.#stored = null;
    this.#code = null;
    this.#access = null;
    this.#failed = false;
    rmSync(this.#path, { force: true });
  }

  /** Brings Google Drive up to date. Never fails, but shows the problem in the status. */
  async upload(): Promise<void> {
    if (!this.#stored?.refreshToken) return;
    // A backup made meanwhile needs another round.
    while (this.#running) await this.#running;
    const session = this.#session;
    this.#running = this.#transfer(session)
      .then(() => {
        if (session === this.#session) this.#failed = false;
      })
      .catch((error: unknown) => {
        console.error('Uploading the backups failed:', error);
        if (session !== this.#session) return;
        this.#failed = true;
        if (error instanceof SignInError) this.#save(session, { refreshToken: null });
      })
      .finally(() => {
        this.#running = null;
      });
    await this.#running;
  }

  async #transfer(session: number) {
    const files = new DriveFiles(this.#urls.api, (method, url, body) =>
      this.#call(session, method, url, body),
    );
    const remote = await files.list();
    const { upload, remove } = planUpload(this.#source.list(), remote);
    // Oldest first, so that an interruption leaves no gap.
    for (const { name } of upload.toReversed()) {
      if (session !== this.#session) return;
      const data = await this.#source.read(name);
      const size = await files.put(name, data, remote.find((file) => file.name === name)?.id);
      if (size !== data.length) throw new Error(`${name} is incomplete in Google Drive`);
      console.log(`Uploaded ${name} to Google Drive`);
    }
    for (const { id } of remove) await files.remove(id);
    const uploaded = new Set([...remote, ...upload].map(({ name }) => name));
    this.#save(session, {
      files: uploaded.size - remove.length,
      ...(upload.length > 0 && { lastUpload: new Date().toISOString() }),
    });
  }

  async #call(session: number, method: string, url: string, body?: object) {
    const token = await this.#accessToken(session);
    // Meanwhile another account may be connected, which must not get these files.
    if (session !== this.#session) throw new Error('The connection was changed');
    const response = await fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body && { 'content-type': 'application/json; charset=UTF-8' }),
      },
      ...(body && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(60_000),
    });
    // Somebody may have deleted the file in Google Drive.
    if (response.ok || (method === 'DELETE' && response.status === 404)) return response;
    if (response.status === 401) this.#access = null;
    // Says for example that the Drive API is not turned on.
    const reason = (await response.text().catch(() => '')).slice(0, 500);
    throw new Error(
      `${method} ${url.split('?')[0]} was answered with ${response.status} ${reason}`,
    );
  }

  async #accessToken(session: number): Promise<string> {
    if (this.#access && this.#access.until > Date.now()) return this.#access.token;
    if (!this.#stored?.refreshToken) throw new Error('Nothing is connected');
    const { clientId, clientSecret, refreshToken } = this.#stored;
    const answer = await login(`${this.#urls.login}/token`, {
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });
    if (!answer.ok) {
      const message = `Google refused the sign-in: ${answer.error}`;
      throw answer.error === 'invalid_grant' ? new SignInError(message) : new Error(message);
    }
    return this.#keep(session, answer.body as unknown as Tokens);
  }

  async #waitForUser(
    session: number,
    app: Pick<Stored, 'clientId' | 'clientSecret'>,
    deviceCode: string,
    expires: number,
    interval: number,
  ) {
    let seconds = interval;
    while (session === this.#session) {
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000).unref());
      if (session !== this.#session) return;
      if (Date.now() > expires) throw new Error('Nobody entered the code');
      const answer = await login(`${this.#urls.login}/token`, {
        client_id: app.clientId,
        client_secret: app.clientSecret,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        device_code: deviceCode,
      });
      if (session !== this.#session) return;
      if (answer.ok) {
        this.#stored = { ...app, refreshToken: null, lastUpload: null, files: 0 };
        this.#keep(session, answer.body as unknown as Tokens);
        this.#code = null;
        console.log('Connected Google Drive');
        void this.upload();
        return;
      }
      if (answer.error === 'slow_down') seconds += 5;
      else if (answer.error !== 'authorization_pending') throw new Error(answer.error);
    }
  }

  #keep(session: number, tokens: Tokens): string {
    if (session === this.#session) {
      this.#access = {
        token: tokens.access_token,
        until: Date.now() + (tokens.expires_in - 120) * 1000,
      };
      if (tokens.refresh_token) this.#save(session, { refreshToken: tokens.refresh_token });
    }
    return tokens.access_token;
  }

  #save(session: number, change: Partial<Stored>) {
    if (session !== this.#session || !this.#stored) return;
    this.#stored = { ...this.#stored, ...change };
    const data = JSON.stringify(this.#stored);
    writeFileSync(`${this.#path}.new`, data, { mode: 0o600, flush: true });
    renameSync(`${this.#path}.new`, this.#path);
  }
}

function read(path: string): Stored | null {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Stored;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return null;
  }
}

async function login(url: string, form: Record<string, string>) {
  const response = await fetch(url, {
    method: 'POST',
    body: new URLSearchParams(form),
    signal: AbortSignal.timeout(30_000),
  });
  const body = (await response.json()) as Record<string, unknown>;
  return { ok: response.ok, body, error: String(body.error ?? response.status) };
}

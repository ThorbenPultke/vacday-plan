import { parseBackup, type Backup } from './backups.ts';

/** Google wants multiples of 256 KiB. */
const CHUNK = 10 * 1024 * 1024;
const MARK = 'vacday-plan';
const FOLDER = 'application/vnd.google-apps.folder';

/** Only files that this app has created. The others do not even show up in a search. */
export const SCOPE = 'https://www.googleapis.com/auth/drive.file';

export interface RemoteFile extends Backup {
  id: string;
}

/** Sends a signed-in request and fails unless it succeeds. */
export type Call = (method: string, url: string, body?: object) => Promise<Response>;

interface Page {
  files: { id: string; name: string; size?: string }[];
  nextPageToken?: string;
}

/** Sends a file in parts. The address itself is the permission, so there is no token. */
async function putParts(url: string, data: Buffer): Promise<number> {
  let start = 0;
  while (start < data.length) {
    const part = data.subarray(start, start + CHUNK);
    const response = await fetch(url, {
      method: 'PUT',
      headers: { 'content-range': `bytes ${start}-${start + part.length - 1}/${data.length}` },
      body: new Uint8Array(part),
      redirect: 'manual',
      signal: AbortSignal.timeout(10 * 60_000),
    });
    if (response.status === 308) {
      // Google wants more, and says how much it has kept.
      const [, last] = /^bytes=0-(\d+)$/.exec(response.headers.get('range') ?? '') ?? [];
      if (!last || Number(last) < start) throw new Error('The upload does not move on');
      start = Number(last) + 1;
      continue;
    }
    if (!response.ok) throw new Error(`An upload was answered with ${response.status}`);
    return Number(((await response.json()) as { size?: string }).size);
  }
  throw new Error('The upload was not completed');
}

/** The backups in Google Drive during one upload. */
export class DriveFiles {
  readonly #api: string;
  readonly #call: Call;
  #folder: Promise<string> | undefined;

  constructor(api: string, call: Call) {
    this.#api = api;
    this.#call = call;
  }

  async list(): Promise<RemoteFile[]> {
    const found: RemoteFile[] = [];
    let token: string | undefined;
    do {
      const page = await this.#search(`mimeType != '${FOLDER}'`, token);
      for (const { id, name, size } of page.files) {
        const backup = parseBackup(name, Number(size));
        if (backup) found.push({ ...backup, id });
      }
      token = page.nextPageToken;
    } while (token);
    return found;
  }

  /** Returns the size that arrived. */
  async put(name: string, data: Buffer, replaces: string | undefined): Promise<number> {
    const upload = `${this.#api}/upload/drive/v3/files`;
    const query = 'uploadType=resumable&fields=id,size';
    // Google allows several files of the same name, so an existing one is named by its ID.
    const session = replaces
      ? await this.#call('PATCH', `${upload}/${replaces}?${query}`, {})
      : await this.#call('POST', `${upload}?${query}`, {
          name,
          mimeType: 'application/octet-stream',
          parents: [await (this.#folder ??= this.#findFolder())],
        });
    const address = session.headers.get('location');
    if (!address) throw new Error('Google Drive gave no address for the upload');
    return putParts(address, data);
  }

  async remove(id: string): Promise<void> {
    await this.#call('DELETE', `${this.#api}/drive/v3/files/${id}`);
  }

  async #search(q: string, pageToken?: string): Promise<Page> {
    const query = new URLSearchParams({
      q: `trashed = false and ${q}`,
      fields: 'nextPageToken,files(id,name,size)',
      orderBy: 'createdTime',
      pageSize: '1000',
      ...(pageToken && { pageToken }),
    });
    return (await (await this.#call('GET', `${this.#api}/drive/v3/files?${query}`)).json()) as Page;
  }

  /**
   * The mark finds the folder again after it was renamed or moved. It also tells it apart from
   * the folder of another app, such as Fit-Track, that uses the same Google project.
   */
  async #findFolder(): Promise<string> {
    const [found] = (
      await this.#search(
        `mimeType = '${FOLDER}' and appProperties has { key='app' and value='${MARK}' }`,
      )
    ).files;
    if (found) return found.id;
    const folder = { name: 'Vacday Plan', mimeType: FOLDER, appProperties: { app: MARK } };
    const created = await this.#call('POST', `${this.#api}/drive/v3/files`, folder);
    return ((await created.json()) as { id: string }).id;
  }
}

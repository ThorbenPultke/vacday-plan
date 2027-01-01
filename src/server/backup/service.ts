import type { BackupStatus, CloudConnect } from '../../shared/backup.ts';
import type { Store } from '../store.ts';
import type { Backups, BackupKind } from './backups.ts';
import type { Cloud } from './cloud.ts';

const HALF_HOUR = 30 * 60_000;

/** Makes the backups and keeps Google Drive up to date. */
export class BackupService {
  readonly #store: Store;
  readonly #backups: Backups;
  readonly #cloud: Cloud;
  #failed = false;
  #timer: NodeJS.Timeout | undefined;

  constructor(store: Store, backups: Backups, cloud: Cloud) {
    this.#store = store;
    this.#backups = backups;
    this.#cloud = cloud;
  }

  /** Also retries what has failed, and catches up when the server was off at night. */
  start() {
    void this.runDaily();
    this.#timer = setInterval(() => void this.runDaily(), HALF_HOUR);
  }

  stop() {
    clearInterval(this.#timer);
  }

  async runDaily(): Promise<void> {
    const today = new Date().toISOString().slice(0, 10);
    this.#attempt(() => {
      const done = this.#backups
        .list()
        .some(({ kind, at }) => kind === 'daily' && at.startsWith(today));
      if (!done) this.#create('daily');
    });
    await this.#cloud.upload();
  }

  /** The upload goes on in the background. */
  backUpNow(): BackupStatus {
    this.#attempt(() => this.#create('manual'));
    void this.#cloud.upload();
    return this.status();
  }

  async connect(request: CloudConnect): Promise<BackupStatus> {
    await this.#cloud.connect(request).catch((error: unknown) => console.error(error));
    return this.status();
  }

  disconnect(): BackupStatus {
    this.#cloud.disconnect();
    return this.status();
  }

  status(): BackupStatus {
    let last: BackupStatus['last'] = null;
    try {
      const [latest] = this.#backups.list();
      if (latest) last = { at: latest.at, bytes: latest.bytes };
    } catch {
      this.#failed = true;
    }
    return { last, failed: this.#failed, cloud: this.#cloud.status() };
  }

  #create(kind: BackupKind) {
    console.log('Backed up to', this.#backups.create(this.#store, kind));
  }

  #attempt(work: () => void) {
    try {
      work();
      this.#failed = false;
    } catch (error) {
      console.error('The backup failed:', error);
      this.#failed = true;
    }
  }
}

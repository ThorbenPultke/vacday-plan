import type { BackupStatus, CloudConnect } from '../shared/backup.ts';
import type { Period, PeriodInput, Person, PersonInput, State } from '../shared/vacation.ts';

export type AppState = State & { version: string; backupProblem: boolean };

export class ApiError extends Error {}

async function call<T>(method: string, path: string, body?: unknown, timeout = 35_000): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    method,
    signal: AbortSignal.timeout(timeout),
    ...(body === undefined
      ? {}
      : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    const { code } = (await response.json().catch(() => ({}))) as { code?: string };
    throw new ApiError(code ?? 'internal');
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

// The number grows when older copies no longer fit to the app.
const STORAGE_KEY = 'vacday.state.2';
localStorage.removeItem('vacday.state');

/** The last state that this device has seen, to read it without a connection. */
export function storedState(): (AppState & { savedAt: string }) | null {
  const stored = localStorage.getItem(STORAGE_KEY);
  return stored ? (JSON.parse(stored) as AppState & { savedAt: string }) : null;
}

async function loadState(): Promise<AppState & { savedAt: string }> {
  // Away from home, a request may hang for a long time.
  const state = await call<AppState>('GET', 'state', undefined, 8000);
  const stored = { ...state, savedAt: new Date().toISOString() };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
  return stored;
}

export const api = {
  state: loadState,
  savePerson: (input: PersonInput, id?: number) =>
    id === undefined
      ? call<Person>('POST', 'people', input)
      : call<Person>('PUT', `people/${id}`, input),
  deletePerson: (id: number) => call<undefined>('DELETE', `people/${id}`),
  savePeriod: (input: PeriodInput, id?: string) =>
    id === undefined
      ? call<Period>('POST', 'periods', input)
      : call<Period>('PUT', `periods/${id}`, input),
  backup: () => call<BackupStatus>('GET', 'backup'),
  backUpNow: () => call<BackupStatus>('POST', 'backup', {}),
  connectGoogle: (input: CloudConnect) => call<BackupStatus>('POST', 'backup/google', input),
  disconnectGoogle: () => call<BackupStatus>('DELETE', 'backup/google'),
  deletePeriod: (id: string) => call<undefined>('DELETE', `periods/${id}`),
};

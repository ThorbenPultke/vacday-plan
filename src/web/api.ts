import type { Period, PeriodInput, Person, PersonInput, State } from '../shared/vacation.ts';

export class ApiError extends Error {}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    method,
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

export const api = {
  state: () => call<State & { version: string }>('GET', 'state'),
  savePerson: (input: PersonInput, id?: number) =>
    id === undefined
      ? call<Person>('POST', 'people', input)
      : call<Person>('PUT', `people/${id}`, input),
  deletePerson: (id: number) => call<undefined>('DELETE', `people/${id}`),
  savePeriod: (input: PeriodInput, id?: string) =>
    id === undefined
      ? call<Period>('POST', 'periods', input)
      : call<Period>('PUT', `periods/${id}`, input),
  deletePeriod: (id: string) => call<undefined>('DELETE', `periods/${id}`),
};

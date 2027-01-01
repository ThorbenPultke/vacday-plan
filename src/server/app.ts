import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { calendarOf, languages, type Language } from '../shared/calendar.ts';
import { needsAttention } from '../shared/backup.ts';
import { InvalidInput, parseConnect, parsePeriod, parsePerson } from '../shared/validate.ts';
import type { Asset } from './assets.ts';
import type { BackupService } from './backup/service.ts';
import { Conflict, NotFound, type Store } from './store.ts';

const MAX_BODY = 64 * 1024;

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
  }
}

interface Options {
  store: Store;
  backup: BackupService;
  hosts: string[];
  version: string;
  assets: Map<string, Asset>;
}

const hostnameOf = (url: string) => (URL.canParse(url) ? new URL(url).hostname : null);

async function readJson(request: IncomingMessage): Promise<unknown> {
  if (!request.headers['content-type']?.startsWith('application/json')) {
    throw new HttpError(415, 'json_expected');
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, 'too_large');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    throw new HttpError(400, 'invalid_json');
  }
}

export function createApp({ store, backup, hosts, version, assets }: Options) {
  const allowed = new Set(hosts);

  /**
   * Profiles have no password, so any website opened at home could otherwise use this API through
   * the visitor's browser. Only requests to, and from pages on, the configured hosts are accepted.
   */
  function guardHost({ headers }: IncomingMessage) {
    const host = hostnameOf(`http://${headers.host ?? ''}`);
    const originHost = headers.origin === undefined ? host : hostnameOf(headers.origin);
    if (!host || !originHost || !allowed.has(host) || !allowed.has(originHost)) {
      throw new HttpError(403, 'host_not_allowed');
    }
  }

  function json(response: ServerResponse, status: number, body?: unknown) {
    response.writeHead(status, {
      'Cache-Control': 'no-store',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json; charset=utf-8' }),
    });
    response.end(body === undefined ? undefined : JSON.stringify(body));
  }

  function calendar(response: ServerResponse, query: URLSearchParams) {
    const ids = (name: string) => new Set(query.get(name)?.split(',') ?? []);
    const periodIds = ids('periods');
    const peopleIds = ids('people');
    const language = query.get('lang') as Language;
    const { people, periods } = store.read();
    const body = calendarOf(
      periods.filter((period) => periodIds.has(period.id)),
      people.filter((person) => peopleIds.has(String(person.id))),
      languages.includes(language) ? language : 'en',
    );
    response.writeHead(200, {
      'Content-Type': 'text/calendar; charset=utf-8',
      // "inline" lets Safari on iPhones offer to add the events right away.
      'Content-Disposition': 'inline; filename="vacation.ics"',
      'Cache-Control': 'no-store',
    });
    response.end(body);
  }

  function asset(request: IncomingMessage, response: ServerResponse, path: string) {
    const found = assets.get(path);
    if (!found) throw new HttpError(404, 'not_found');
    const accepted = String(request.headers['accept-encoding'] ?? '');
    const encoding = (['br', 'gzip'] as const).find(
      (name) => accepted.includes(name) && found[name],
    );
    response.writeHead(200, {
      'Content-Type': found.type,
      'Cache-Control': found.cache,
      Vary: 'Accept-Encoding',
      ...(encoding ? { 'Content-Encoding': encoding } : {}),
    });
    response.end((encoding && found[encoding]) ?? found.plain);
  }

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const route = `${request.method === 'HEAD' ? 'GET' : request.method} ${url.pathname}`;
    if (route === 'GET /api/health') return json(response, 200, { status: 'ok', version });

    guardHost(request);
    if (route === 'GET /api/state') {
      const backupProblem = needsAttention(backup.status());
      return json(response, 200, { ...store.read(), version, backupProblem });
    }
    if (route === 'GET /api/calendar.ics') return calendar(response, url.searchParams);
    if (route === 'POST /api/people') {
      return json(response, 201, store.createPerson(parsePerson(await readJson(request))));
    }
    if (route === 'POST /api/periods') {
      return json(response, 201, store.savePeriod(parsePeriod(await readJson(request))));
    }
    if (route === 'GET /api/backup') return json(response, 200, backup.status());
    if (route === 'POST /api/backup') {
      await readJson(request);
      return json(response, 200, backup.backUpNow());
    }
    if (route === 'POST /api/backup/google') {
      return json(response, 200, await backup.connect(parseConnect(await readJson(request))));
    }
    if (route === 'DELETE /api/backup/google') return json(response, 200, backup.disconnect());
    const person = /^(PUT|DELETE) \/api\/people\/(\d{1,15})$/.exec(route);
    if (person) {
      const id = Number(person[2]);
      if (person[1] === 'PUT') {
        return json(response, 200, store.updatePerson(id, parsePerson(await readJson(request))));
      }
      store.deletePerson(id);
      return json(response, 204);
    }
    const period = /^(PUT|DELETE) \/api\/periods\/([0-9a-f-]{36})$/.exec(route);
    if (period?.[2]) {
      if (period[1] === 'PUT') {
        const input = parsePeriod(await readJson(request));
        return json(response, 200, store.savePeriod(input, period[2]));
      }
      store.deletePeriod(period[2]);
      return json(response, 204);
    }
    if (route.startsWith('GET ')) return asset(request, response, url.pathname);
    throw new HttpError(404, 'not_found');
  }

  function fail(response: ServerResponse, error: unknown) {
    if (response.headersSent) return response.destroy();
    if (error instanceof HttpError) return json(response, error.status, { code: error.message });
    if (error instanceof InvalidInput) {
      return json(response, 400, { code: 'invalid', field: error.message });
    }
    if (error instanceof NotFound) return json(response, 404, { code: 'not_found' });
    if (error instanceof Conflict) return json(response, 409, { code: 'overlap' });
    console.error(error);
    return json(response, 500, { code: 'internal' });
  }

  return createServer((request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    handle(request, response).catch((error: unknown) => fail(response, error));
  });
}

import { readFile } from 'node:fs/promises';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import type { PersonInput, State, YearRules } from '../src/shared/vacation.ts';

const year = 2027;

const person = (name: string, color = 0, change: Partial<YearRules> = {}): PersonInput => ({
  name,
  color,
  years: {
    [year]: {
      days: 30,
      carryOver: 0,
      extra: 0,
      weeklyHours: 40,
      region: 'NW',
      workdays: [0, 1, 2, 3, 4],
      eves: 'half',
      ...change,
    },
  },
});

async function reset(request: APIRequestContext, people: PersonInput[] = []) {
  const state = (await (await request.get('/api/state')).json()) as State;
  for (const { id } of state.people) await request.delete(`/api/people/${id}`);
  for (const data of people) await request.post('/api/people', { data });
}

async function openApp(page: Page) {
  await page.clock.setFixedTime(new Date(`${year}-01-04T10:00:00`));
  await page.goto('/');
}

const day = (page: Page, date: string) => page.locator(`[data-day="${date}"]`);
const card = (page: Page, name: string) => page.locator('.person', { hasText: name });
const costs = (page: Page, name: string) => page.locator('.costs > div', { hasText: name });

test('sets up the first person and plans a vacation with two clicks in the calendar', async ({
  page,
  request,
}) => {
  await reset(request);
  await openApp(page);
  await expect(page.getByLabel(`Vacation days in ${year}`)).toHaveValue('30');
  await page.getByLabel('Name').fill('Anna');
  await page.getByLabel('Public holidays').selectOption('North Rhine-Westphalia');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(card(page, 'Anna')).toContainText('30 left');

  await day(page, '2027-05-24').click();
  await expect(page.getByText('Now pick the last day')).toBeVisible();
  await day(page, '2027-05-30').hover();
  await expect(page.locator('.bar')).toContainText('Anna: 4 days');
  await day(page, '2027-05-30').click();
  await page.keyboard.type('Lake');
  await page.keyboard.press('Enter');

  // Monday to Sunday with Corpus Christi.
  await expect(card(page, 'Anna')).toContainText('26 left');
  await expect(page.locator('.entry')).toContainText('Lake');
  await page.reload();
  await expect(card(page, 'Anna')).toContainText('4 of 30 days planned');
});

test('plans by dragging, with half days and different rules per person', async ({
  page,
  request,
}) => {
  await reset(request, [person('Anna'), person('Ben', 1, { region: 'BE', eves: 'free' })]);
  await openApp(page);
  await day(page, '2027-12-20').hover();
  await page.mouse.down();
  await day(page, '2027-12-31').hover();
  await page.mouse.up();

  await expect(costs(page, 'Anna')).toContainText('9 days');
  await expect(costs(page, 'Ben')).toContainText('8 days');
  await page.getByLabel('Only from noon').check();
  await expect(costs(page, 'Anna')).toContainText('8.5 days');
  await page.getByLabel('Last day').fill('2028-01-07');
  await expect(costs(page, 'Anna')).toContainText('21.5 left in 2027');
  await expect(costs(page, 'Anna')).toContainText('25 left in 2028');
});

test('takes overtime instead of vacation days, per person', async ({ page, request }) => {
  const partTime = { workdays: [0, 1, 2], weeklyHours: 20 };
  await reset(request, [person('Anna', 0, { weeklyHours: 38.5 }), person('Ben', 1, partTime)]);
  await openApp(page);
  await day(page, '2027-08-02').click();
  await day(page, '2027-08-06').click();
  const overtime = (name: string) => costs(page, name).getByText('Overtime');
  await overtime('Anna').click();
  await expect(costs(page, 'Anna')).toContainText('38.5 h');
  await expect(costs(page, 'Ben')).toContainText('3 days');
  await overtime('Ben').click();
  await expect(costs(page, 'Ben')).toContainText('20 h');
  await overtime('Ben').click();
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(card(page, 'Anna')).toContainText('30 left');
  await expect(card(page, 'Anna')).toContainText('38.5 h overtime');
  await expect(card(page, 'Ben')).toContainText('27 left');
  await expect(page.locator('.entry')).toContainText('Anna: 38.5 h overtime');
  await expect(page.locator('.entry')).toContainText('Ben: 3 days');

  // Leaving and joining again starts with vacation days.
  await page.locator('.entry').click();
  await page.getByRole('checkbox', { name: 'Anna' }).click({ force: true });
  await expect(overtime('Anna')).toBeHidden();
  await page.getByRole('checkbox', { name: 'Anna' }).click({ force: true });
  await expect(costs(page, 'Anna')).toContainText('25 left in 2027');
});

test('special leave adds days to one year only', async ({ page, request }) => {
  await reset(request, [person('Anna')]);
  await openApp(page);
  await page.getByRole('button', { name: 'Edit Anna' }).click();
  await page.getByLabel(`Special leave in ${year}`).fill('2');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(card(page, 'Anna')).toContainText('32 left');
  await page.getByRole('button', { name: 'Next year' }).click();
  await expect(card(page, 'Anna')).toContainText('30 left');
});

test('the rule for 24 and 31 December changes what they cost', async ({ page, request }) => {
  await reset(request, [person('Anna')]);
  await request.post('/api/periods', {
    data: {
      title: 'Christmas',
      comment: '',
      start: '2027-12-24',
      end: '2027-12-31',
      startHalf: false,
      endHalf: false,
      people: [((await (await request.get('/api/state')).json()) as State).people[0]?.id],
      overtime: [],
    },
  });
  await openApp(page);
  await expect(card(page, 'Anna')).toContainText('25 left');
  await page.getByRole('button', { name: 'Edit Anna' }).click();
  await page.getByLabel('Full holidays').check();
  await page.getByLabel(`Vacation days in ${year}`).fill('28');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(card(page, 'Anna')).toContainText('24 left');
  await page.getByRole('button', { name: 'Edit Anna' }).click();
  await page.getByLabel('Normal working days').check();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(card(page, 'Anna')).toContainText('22 left');
});

test('a new state leaves earlier years as they were', async ({ page, request }) => {
  await reset(request, [person('Anna')]);
  const { people } = (await (await request.get('/api/state')).json()) as State;
  // Corpus Christi is a holiday in North Rhine-Westphalia, but not in Berlin.
  for (const date of ['2026-06-04', '2027-05-27', '2028-06-15']) {
    const dates = { start: date, end: date, startHalf: false, endHalf: false };
    const data = { title: date, comment: '', ...dates, people: [people[0]?.id], overtime: [] };
    await request.post('/api/periods', { data });
  }
  await openApp(page);
  await page.getByRole('button', { name: 'Edit Anna' }).click();
  await page.getByLabel('Public holidays').selectOption('Berlin');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(card(page, 'Anna')).toContainText('1 of 30');
  await page.getByRole('button', { name: 'Next year' }).click();
  await expect(card(page, 'Anna')).toContainText('1 of 30');
  await page.getByRole('button', { name: 'Previous year' }).click();
  await page.getByRole('button', { name: 'Previous year' }).click();
  await expect(card(page, 'Anna')).toContainText('0 of 30');
});

test('backs up, and shows the steps to connect Google Drive', async ({ page, request }) => {
  await reset(request, [person('Anna')]);
  await openApp(page);
  await page.getByRole('button', { name: 'Backups' }).click();
  await page.getByRole('button', { name: 'Back up now' }).click();
  await expect(page.getByText('Last backup')).toBeVisible();

  // Stands in for the server, as connecting needs an account at Google.
  let state = 'off';
  await page.route('**/api/backup{,/google}', async (route) => {
    if (route.request().method() === 'POST') state = 'connecting';
    const code = { userCode: 'ABCD-EFGH', url: 'https://www.google.com/device' };
    const cloud = { clientId: null, lastUpload: null, files: 3, failed: false, state };
    const connecting = state === 'connecting' ? code : null;
    await route.fulfill({
      json: { last: null, failed: false, cloud: { ...cloud, code: connecting } },
    });
  });
  const connect = page.getByRole('button', { name: 'Connect Google Drive' });
  await expect(connect).toBeDisabled();
  await page.getByLabel('Client ID').fill('123-abc.apps.googleusercontent.com');
  await page.getByLabel('Client secret').fill('GOCSPX-0123456789');
  await connect.click();
  await expect(page.getByText('ABCD-EFGH')).toBeVisible();
  state = 'connected';
  await expect(page.getByText('3 backups')).toBeVisible();
});

test('exports to a calendar file with the days of selected people', async ({ page, request }) => {
  await reset(request, [person('Anna'), person('Ben', 1)]);
  await openApp(page);
  await day(page, '2027-08-02').click();
  await day(page, '2027-08-13').click();
  await page.getByLabel('Title').fill('Sea');
  await page.getByLabel('Comment').fill('Ferry at 9:00');
  await page.getByRole('button', { name: 'Save' }).click();

  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const note = page.locator('.note');
  await expect(note).toHaveText('Ferry at 9:00\n\nAnna: 10 vacation days\nBen: 10 vacation days');
  await page.locator('dialog .pill', { hasText: 'Ben' }).click();
  await expect(note).toHaveText('Ferry at 9:00\n\nAnna: 10 vacation days');

  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Export file' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('vacation.ics');
  const calendar = await readFile(await file.path(), 'utf8');
  expect(calendar).toContain('DTSTART;VALUE=DATE:20270802');
  expect(calendar).toContain('DTEND;VALUE=DATE:20270814');
  expect(calendar).toContain('Anna: 10');
  expect(calendar).not.toContain('Ben');
});

test('refuses days planned twice, and undoes deleting', async ({ page, request }) => {
  await reset(request, [person('Anna')]);
  await openApp(page);
  for (const date of ['2027-08-02', '2027-08-06']) await day(page, date).click();
  await page.getByLabel('Title').fill('Sea');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(card(page, 'Anna')).toContainText('25 left');

  await page.getByRole('button', { name: 'Plan vacation' }).click();
  await page.getByLabel('First day').fill('2027-08-05');
  await expect(page.getByRole('alert')).toContainText('Anna already planned “Sea”');
  await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
  await page.keyboard.press('Escape');

  await day(page, '2027-08-04').click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(card(page, 'Anna')).toContainText('30 left');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(card(page, 'Anna')).toContainText('25 left');
});

test('shows one profile, and remembers it', async ({ page, request }) => {
  await reset(request, [person('Anna'), person('Ben', 1)]);
  await openApp(page);
  await page.getByRole('button', { name: 'Show only Ben' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Show only Ben' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Plan vacation' }).click();
  await expect(page.getByRole('checkbox', { name: 'Ben' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Anna' })).not.toBeChecked();
});

test('can be used with the keyboard only', async ({ page, request }) => {
  await reset(request, [person('Anna')]);
  await openApp(page);
  await day(page, '2027-01-04').focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
  await expect(page.locator('.bar')).toContainText('Anna: 5 days');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('First day')).toHaveValue('2027-01-11');
  await expect(page.getByLabel('Last day')).toHaveValue('2027-01-15');
});

for (const scheme of ['light', 'dark'] as const) {
  test(`follows the ${scheme} mode of the system`, async ({ page, request }) => {
    await reset(request, [person('Anna')]);
    await page.emulateMedia({ colorScheme: scheme });
    await openApp(page);
    await expect(page.locator('body')).toHaveCSS(
      'background-color',
      scheme === 'light' ? 'rgb(243, 245, 244)' : 'rgb(17, 20, 19)',
    );
  });
}

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('plans with two taps and never scrolls sideways', async ({ page, request }) => {
    await reset(request, [person('Anna'), person('Ben', 1)]);
    await openApp(page);
    await day(page, '2027-01-11').tap();
    await day(page, '2027-01-15').tap();
    await page.getByRole('button', { name: 'Save' }).tap();
    await expect(card(page, 'Anna')).toContainText('25 left');
    await expect(page.locator('.entry')).toBeHidden();
    await page.getByRole('button', { name: 'Planned' }).tap();
    await expect(page.locator('.entry')).toContainText('11–15 Jan');
    await expect(page.locator('.year')).toBeHidden();
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBe(390);
  });

  test('opens at the current month', async ({ page, request }) => {
    await reset(request, [person('Anna')]);
    await page.clock.setFixedTime(new Date(`${year}-09-15T10:00:00`));
    await page.goto('/');
    await expect(day(page, '2027-09-01')).toBeInViewport();
    await page.getByRole('button', { name: 'Planned' }).tap();
    await page.getByRole('button', { name: 'Calendar', exact: true }).tap();
    await expect(day(page, '2027-09-01')).toBeInViewport();
  });

  test('explains how to add it to the Home Screen of an iPhone', async ({ browser, request }) => {
    await reset(request, [person('Anna')]);
    const page = await browser.newPage({ userAgent: 'Mozilla/5.0 (iPhone) Safari/604.1' });
    await openApp(page);
    await page.getByRole('button', { name: 'Install app' }).click();
    await expect(page.getByText('Add to Home Screen')).toBeVisible();
    await page.close();
  });

  test('hands the file to the share sheet when installed', async ({ page, request }) => {
    await reset(request, [person('Anna')]);
    // Stands in for an installed app on an iPhone.
    await page.addInitScript(() => {
      const shared = { title: '', text: '' };
      Object.assign(window, { shared });
      Object.defineProperty(navigator, 'standalone', { value: true });
      Object.defineProperty(navigator, 'canShare', { value: () => true });
      Object.defineProperty(navigator, 'share', {
        value: async ({ files: [file] }: { files: File[] }) => {
          shared.title = file?.name ?? '';
          shared.text = (await file?.text()) ?? '';
        },
      });
    });
    await openApp(page);
    await day(page, '2027-01-11').tap();
    await day(page, '2027-01-15').tap();
    await page.getByRole('button', { name: 'Save' }).tap();
    await page.getByRole('button', { name: 'Export', exact: true }).tap();
    await page.getByRole('link', { name: 'Export file' }).tap();
    await expect(page.locator('dialog')).toBeHidden();
    const shared = await page.evaluate(
      () => (window as unknown as { shared: { title: string; text: string } }).shared,
    );
    expect(shared.title).toBe('vacation.ics');
    expect(shared.text).toContain('Anna: 5 vacation days');
  });
});

test('can be installed, and shows the last state without a connection', async ({
  page,
  context,
  request,
}) => {
  await reset(request, [person('Anna')]);
  await openApp(page);
  await expect(card(page, 'Anna')).toContainText('30 left');
  await page.evaluate(() => navigator.serviceWorker.ready);
  const session = await context.newCDPSession(page);
  const { installabilityErrors } = await session.send('Page.getInstallabilityErrors');
  // Test browsers are always incognito, where nothing can be installed.
  expect(installabilityErrors.filter(({ errorId }) => errorId !== 'in-incognito')).toEqual([]);

  await context.setOffline(true);
  await page.reload();
  await expect(card(page, 'Anna')).toContainText('30 left');
  await expect(page.getByText('No connection to the server')).toBeVisible();
  await day(page, '2027-08-02').click();
  await day(page, '2027-08-02').click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('The server cannot be reached.')).toBeVisible();
  await expect(page.locator('dialog')).toBeVisible();

  await context.setOffline(false);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(card(page, 'Anna')).toContainText('29 left');
  await expect(page.getByText('No connection to the server')).toBeHidden();
});

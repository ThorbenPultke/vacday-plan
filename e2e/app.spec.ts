import { readFile } from 'node:fs/promises';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import type { PersonInput, State } from '../src/shared/vacation.ts';

const year = 2027;

const person = (name: string, change: Partial<PersonInput> = {}): PersonInput => ({
  name,
  color: 0,
  region: 'NW',
  workdays: [0, 1, 2, 3, 4],
  evesFree: false,
  allowances: { [year]: { days: 30, carryOver: 0 } },
  ...change,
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
  await reset(request, [person('Anna'), person('Ben', { color: 1, region: 'BE', evesFree: true })]);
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

test('the checkbox for 24 and 31 December changes what they cost', async ({ page, request }) => {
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
    },
  });
  await openApp(page);
  await expect(card(page, 'Anna')).toContainText('25 left');
  await page.getByRole('button', { name: 'Edit Anna' }).click();
  await page.getByLabel('24 and 31 December are full holidays').check();
  await page.getByLabel(`Vacation days in ${year}`).fill('28');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(card(page, 'Anna')).toContainText('24 left');
});

test('exports to a calendar file with the days of selected people', async ({ page, request }) => {
  await reset(request, [person('Anna'), person('Ben', { color: 1 })]);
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
  await reset(request, [person('Anna'), person('Ben', { color: 1 })]);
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
    await reset(request, [person('Anna'), person('Ben', { color: 1 })]);
    await openApp(page);
    await day(page, '2027-01-11').tap();
    await day(page, '2027-01-15').tap();
    await page.getByRole('button', { name: 'Save' }).tap();
    await expect(card(page, 'Anna')).toContainText('25 left');
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBe(390);
  });
});

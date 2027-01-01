# Vacday Plan

A small self-hosted planner for vacation days. It knows weekends, public holidays and everyone's
working days, and shows how many vacation days each person has left.

<img src="docs/images/year-light.png" width="800" alt="Year calendar with planned vacations and the days left per person">

## Features

- Year calendar: drag over days, or click the first and the last one, to plan a vacation
- One profile per person, without passwords; a click shows only that person
- Vacation days per person and year, 30 by default, plus days left over from the year before
- Public holidays of every German state, working days for part-time work, and half days
- 24 and 31 December are free or cost half a vacation day each, by a checkbox per person
- Export to Apple Calendar, with the comment and the vacation days of the people you select
- Light and dark mode from the system settings; English and German from the browser language

## Run

Only Docker is required. To build and run from source:

```bash
docker compose -f deploy/compose.yml -f deploy/compose.build.yml up --build --detach --wait
```

Open <http://localhost:8090>. To run a published release instead, leave out
`-f deploy/compose.build.yml` and `--build`.

By default, only this machine can open the app. For other devices at home, copy
[deploy/.env.example](deploy/.env.example) to `deploy/.env`, set `VACDAY_BIND` to the LAN address
of the server, and add that address to `VACDAY_HOSTS`.

**There are no passwords: everyone who can open the address can read and change everything.** Do
not make it reachable from the internet.

## Export to Apple Calendar

"Export" creates one `.ics` file with an all-day entry per vacation. On a Mac, open the file; on an
iPhone, open the app in Safari. Entries keep their ID, so calendars that support it update them
when a file is imported again. A vacation deleted here has to be deleted in the calendar by hand.

## How days are counted

- Free: weekends or other days without work, and public holidays. Everything else costs one day.
- 24 and 31 December cost half a day, or nothing if they are full holidays at work.
- A vacation across New Year is split between both years.
- A year without own settings takes over the vacation days of the year before, but no leftover days.
- Some towns have holidays of their own. Bavaria, Saxony and Thuringia have a variant for that.

## Backup

All data is in one SQLite file in the volume `vacday-plan_data`. To copy it while the app runs:

```bash
docker compose -f deploy/compose.yml exec app node -e "new (require('node:sqlite').DatabaseSync)('/data/vacday-plan.sqlite').exec(\"VACUUM INTO '/data/backup.sqlite'\")"
```

```bash
docker compose -f deploy/compose.yml cp app:/data/backup.sqlite .
```

Delete `/data/backup.sqlite` before the next backup, as it is not overwritten.

## Develop

Use Node.js 26, or replace `npm` with `./scripts/npm` to run it through Docker.

| Command                                       | Purpose                                                                   |
| --------------------------------------------- | ------------------------------------------------------------------------- |
| `npm run lint`, `format`, `typecheck`, `test` | Checks that need no services                                              |
| `./scripts/e2e`                               | Browser tests against the app in `E2E_BASE_URL`; they **delete its data** |
| `npm run dev:server`, `npm run dev:web`       | Development servers                                                       |

The server has no npm dependencies: Node.js runs the TypeScript sources and includes SQLite. The web
app uses Preact. Both share the rules in `src/shared`.

## Releases

Pull requests are squash-merged and their titles follow
[Conventional Commits](https://www.conventionalcommits.org). Release-please collects them in a
release pull request. Merging that one publishes the release, its notes and the Docker image.

One-time GitHub setup:

- Settings → Actions → General: allow GitHub Actions to create pull requests.
- Settings → General: allow only squash merging, using the pull request title.

# Vacday Plan

A small self-hosted planner for vacation days. It knows weekends, public holidays and everyone's
working days, and shows how many vacation days each person has left.

<img src="docs/images/year-light.png" width="800" alt="Year calendar with planned vacations and the days left per person">

## Features

- Year calendar: drag over days, or click the first and the last one, to plan a vacation
- One profile per person, without passwords; a click shows only that person
- Vacation days per person and year, 30 by default, plus days left over from the year before
  and special leave
- Overtime instead of vacation days, chosen per person, with the hours it takes
- Public holidays of every German state, working days for part-time work, and half days
- 24 and 31 December cost nothing, half a vacation day or a whole one each, set per person
- Export to Apple Calendar, with the comment and the days or overtime of the people you select
- Daily backups, optionally copied to Google Drive
- Made for phones too: can be installed on iOS and Android, and shows the last state offline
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

## Use it on your phone

Open the address on the phone and add it to the Home Screen. It then starts like an app, without
the browser around it.

- **iPhone and iPad:** in Safari, tap Share, then "Add to Home Screen".
- **Android:** in Chrome, tap "Install app" at the end of the page, or use the menu.

Installing on Android and reading the plan without a connection need HTTPS, provided by a reverse
proxy in front of the app. Without it, iPhones can still add the app, but it only starts at home.

1. In `deploy/.env`, set `VACDAY_BIND` to the server's LAN address and add the public name to
   `VACDAY_HOSTS`, for example `localhost,vacation.example.org`. Start the app again.
2. Adapt [deploy/nginx.conf.example](deploy/nginx.conf.example) for your nginx. Keep its rules that
   limit access to private networks: there are no passwords.
3. Point the DNS name to the LAN address of nginx. Some routers, such as FRITZ!Box, need an
   exception for names that resolve to local addresses (DNS rebind protection).
4. Open the new address and install the app from there.

Each device keeps a copy of the last state for reading offline. Changes need a connection.

## Export to Apple Calendar

"Export" creates one `.ics` file with an all-day entry per vacation. On a Mac, open the file; on an
iPhone, open the app in Safari. Entries keep their ID, so calendars that support it update them
when a file is imported again. A vacation deleted here has to be deleted in the calendar by hand.

## How days are counted

- Free: weekends or other days without work, and public holidays. Everything else costs one day.
- 24 and 31 December cost nothing, half a day or a whole one, depending on the employer.
- A vacation across New Year is split between both years.
- Overtime: a day off takes the hours per week divided by the working days per week, so 7.7 hours
  for 38.5 hours on five days. It does not reduce the vacation days. The app does not know how much
  overtime anyone has.
- Special leave and days left over only count in their year.
- State, working days, hours, December and vacation days are set per year. A change applies from the year
  shown on, until a year with settings of its own. Earlier years stay as they are.
- Some towns have holidays of their own. Bavaria, Saxony and Thuringia have a variant for that.

## Backups

A backup is made every day, when "Back up now" is pressed under Backups at the end of the page, and
before an update changes the database. The last 14 daily backups are kept, and all made by hand.

They are in the Docker volume `vacday-plan_backups`, or in the folder set as `VACDAY_BACKUPS`. Both
are usually on the same disk as the data, so **copy them elsewhere regularly**, or connect Google
Drive.

To go back to a backup, run this first without a name to list them:

```bash
docker compose -f deploy/compose.yml exec app node src/server/backup/restore.ts <backup>
```

The current state is saved first, so a restore can be undone the same way. To restore a backup from
Google Drive, copy it into the folder first.

### Backups in Google Drive

Every backup is uploaded right after it is made, and Google Drive keeps as many as the server. If
the folder on the server is lost, the copies stay. They are not encrypted by the app.

Vacday Plan only gets access to files it has created itself. It puts them in a folder `Vacday Plan`,
which you can rename or move. Google asks for a client ID, which you create once, for free:

1. Create a project in the [Google Cloud console](https://console.cloud.google.com/projectcreate).
2. Turn on the [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com)
   in it.
3. Open [Google Auth platform](https://console.cloud.google.com/auth/overview) and choose "Get
   started". Enter a name such as `Vacday Plan` and your email address, and select "External".
4. Under Audience, choose **"Publish app"**. Otherwise Google ends the sign-in after 7 days. This
   publishes nothing of yours: it only lets the sign-in last.
5. Under Clients, create a client of the type "TVs and Limited Input devices". Copy its client ID and
   client secret right away, as Google shows the secret only once.
6. Enter both under Backups, then enter the code it shows at Google.

If you already connected Fit-Track to Google Drive, skip steps 1 to 4 and create only another client
in the same project. Each app keeps to its own folder.

Disconnecting deletes the sign-in from the server, but no files.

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

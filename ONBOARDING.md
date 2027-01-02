# FitTerritory: onboarding guide

Start here if you are new to the project. It explains what the product does, how the
code is organised, how to run and test it, and what is still to be done.

**Contents:**
[1. The product](#1-the-product) ·
[2. Architecture](#2-architecture) ·
[3. Run it locally](#3-run-it-locally) ·
[4. Repository map](#4-repository-map) ·
[5. How a walk becomes territory](#5-how-a-walk-becomes-territory) ·
[6. Game rules](#6-game-rules) ·
[7. Data model](#7-data-model) ·
[8. API](#8-api) ·
[9. Frontend](#9-frontend) ·
[10. Configuration](#10-configuration) ·
[11. Security and privacy](#11-security-and-privacy) ·
[12. Tests](#12-tests) ·
[13. Deployment](#13-deployment) ·
[14. Conventions](#14-conventions) ·
[15. What is left to do](#15-what-is-left-to-do) ·
[16. Troubleshooting](#16-troubleshooting)

---

## 1. The product

FitTerritory is a location-based fitness game played in a mobile browser.

1. You record a walk or run with GPS.
2. The path you walked becomes ground you own on a map, called a **base** (or territory).
3. If someone else walks over your base, they **capture** the part they covered and you
   get an alert.
4. Distance, new bases and captures earn points. Streaks and leaderboards reward coming back.

You do **not** need to walk a closed loop. An open path claims a ribbon about 30 m wide. A
route that returns to its start also claims the area inside.

### Words used in the code

| Term | Meaning |
| --- | --- |
| Activity | One recorded walk or run |
| Point | One GPS reading in an activity |
| Territory / base | A polygon owned by one user |
| Claim | The polygon built from the current walk |
| Capture | Taking ground from a rival. Also the name of the ownership-history table |
| Defended | A walk that touched your own base and extended it (the UI says "Updated") |
| Shared | Two people claimed the same ground within 60 seconds, so both keep it |
| Split | A rival walked through a base and left it in separate pieces |
| Receipt | The saved result of finishing an activity, returned again on a retry |
| Mock / Draw | A fake route drawn on the map, for development only |

## 2. Architecture

```
Browser (React single-page app)
   |  /api/*  JSON + JWT bearer token
   v
ASP.NET Core API  ----->  OpenStreetMap Nominatim (city name lookup)
   |  EF Core + Npgsql
   v
PostgreSQL + PostGIS

Browser  ----->  tiles.openfreemap.org (map tiles, no key)
```

In production one container serves both the API and the built frontend from the same origin.
In development, Vite serves the frontend and proxies `/api` to the API.

| Area | Technology |
| --- | --- |
| Backend | .NET 10, ASP.NET Core controllers, EF Core 10 |
| Geometry | NetTopologySuite in C#, PostGIS in the database, SRID 4326 |
| Auth | JWT bearer tokens, BCrypt password hashes |
| Frontend | React 18, React Router 7, Vite 6, MapLibre GL 5, plain CSS |
| Tests | xUnit for the backend, Node's built-in runner for the frontend |

The backend uses four layers. Dependencies point inwards only.

| Project | Contains | May depend on |
| --- | --- | --- |
| `FitTerritory.Domain` | Entities and enums | Geometry types only |
| `FitTerritory.Application` | Game rules, services, DTOs, interfaces | Domain |
| `FitTerritory.Infrastructure` | `AppDbContext`, migrations | Application, Domain |
| `FitTerritory.Api` | Controllers, startup, middleware, rate limits | Application, Infrastructure |

A request goes: controller → service interface → service → `IAppDbContext` → PostgreSQL.
Controllers stay thin; **rules belong in the Application layer**.

## 3. Run it locally

You need the [.NET 10 SDK](https://dotnet.microsoft.com/download), Node.js 22 or newer, and
PostgreSQL **with PostGIS**. Docker is the easiest way to get the database:

```powershell
docker run --name ftpg -e POSTGRES_PASSWORD=postgres -p 5432:5432 -d postgis/postgis
```

Start the API from the repository root. It creates the database and applies migrations itself:

```powershell
dotnet run --project src/FitTerritory.Api --launch-profile http
```

Start the frontend in a second terminal:

```powershell
cd frontend
npm install
npm run dev
```

Open <http://localhost:5173> and create an account. The API listens on
<http://localhost:5240>, with interactive API docs at `/scalar/v1` (development only).

**Testing without walking.** Start the API with mock routes enabled. *Record → Developer
tools → Draw test route* then lets you tap a route on the map:

```powershell
$env:Activity__AllowMockActivities = "true"
dotnet run --project src/FitTerritory.Api --launch-profile http
```

**Testing on a phone.** Browsers allow GPS only on HTTPS or `localhost`. Opening the laptop's
LAN address over plain HTTP shows the app but cannot record. Use an HTTPS tunnel.

## 4. Repository map

```
src/FitTerritory.Domain/Entities            User, Activity, ActivityPoint, Territory, Capture, Notification, Friendship, ...
src/FitTerritory.Application/Services
    ActivityService.cs                      start, upload, clean, validate and complete activities
    TerritoryService.cs                     claims, captures, splits, sharing, nearby search
    GeoService.cs                           distance, area, polygon building
    AuthService.cs                          register, login, profile
    LeaderboardService.cs                   points / distance / bases rankings
    NotificationService.cs                  in-app alerts; hands pushes to PushQueue after the commit
    FriendService.cs                        requests, invite links, blocking, scores between friends
    PushService.cs, WebPushClient.cs        who gets a phone notification and when; sending it
    ReverseGeocoder.cs                      coordinates to city name
src/FitTerritory.Application/Common
    ActivitySettings.cs, TerritorySettings.cs   every tunable rule, with comments
    VehicleTrimmer.cs                       removes vehicle travel from a route
    LocalDay.cs                             streak rules in the user's local day
    Levels.cs                               points needed for each level
    AppException.cs                         errors that are safe to show to users
src/FitTerritory.Infrastructure/Data        AppDbContext and Migrations
src/FitTerritory.Api                        Program.cs, Controllers, Middleware, Extensions/RateLimits.cs
tests/FitTerritory.Tests                    RuleTests (no database), ApiTests (needs PostGIS)
frontend/src
    api.js, auth.jsx, theme.jsx             API client, session, light/dark theme
    gpsFilter.js                            cleans GPS, live and again on finish
    recordingStorage.js                     crash-safe local backup of a recording
    mapConfig.js                            map style and territory/route layers
    pages/, components/                     screens and shared UI
Dockerfile                                  builds frontend + API into one image
```

Suggested reading order: `ActivityService.CompleteAsync`, `TerritoryService.ProcessLoopAsync`,
`GeoService.BuildTrackTerritory`, then `frontend/src/pages/Record.jsx`.

## 5. How a walk becomes territory

**In the browser** (`Record.jsx`)

1. `watchPosition` delivers readings. `createGpsTracker` waits for three that agree, drops
   inaccurate or impossible ones, smooths the rest, and holds still while the person does.
2. Every new reading is added to IndexedDB, so a crash or reload does not lose the walk.
   A screen wake lock keeps the phone awake where the browser supports it.
   **Pause** stops GPS and the timer.
3. On **Stop & save**, `cleanRoute` smooths the whole recording again. It can look ahead as
   well as back, so the saved distance is more accurate than, and can differ from, the live one.
4. Nothing is sent to the server until then. Three calls run in order:
   `start`, `PUT points`, `complete`. All three can be retried safely.

**On the server** (`ActivityService.CompleteAsync`, one database transaction)

1. Lock this activity. If it is already finished, return the stored receipt.
2. Clean the points: drop accuracy worse than 40 m and jumps faster than 12 m/s.
3. Remove vehicle travel. Walks and runs before and after a ride are kept, with a break where the ride was.
4. Find gaps: more than 60 s without GPS *and* more than 50 m moved. They split the route
   (`RouteBreaks`) and are not drawn, counted or claimed. `gpsFilter.js` uses the same rule.
   Then work out distance, duration (minus pauses), and start and end from GPS timestamps.
5. Plan the claim and look up its city, *before* the shared lock because this is an external call.
6. Take the global territory lock.
7. Reject the activity if there is no usable route, the average speed is too high, the
   recording is too old, or it overlaps an activity already saved.
8. Apply the claim in `TerritoryService.ProcessLoopAsync`. `PlanClaimAsync` built it in step 5,
   without the hidden areas around the start and finish (`PrivacyZones`):
   - give up ground in protected bases and bases that were barely touched;
   - take the walked part of other rival bases, and keep every leftover piece with its owner;
   - merge the claim with your own touching bases;
   - write history and alerts.
9. Add points, update the streak and this week's group score, store the receipt, commit, then send pushes.

**Why the global lock?** Two people can claim the same empty ground at once, when no row
exists yet to lock. Completing one activity at a time is correct and simple, but limits
throughput. Never make network calls while holding it.

## 6. Game rules

The values live in `appsettings.json` under `Activity` and `Territory`.

| Rule | Value |
| --- | --- |
| Points for distance | 100 per km |
| Closed-route bonus | 50 (at least 500 m and 5 minutes, ending within 80 m of the start) |
| New base / capture / extend own base | 100 / 150 / 40 |
| Minimum distance to claim | 200 m, arriving within 24 hours (a later walk earns distance points only) |
| Ribbon width | about 30 m (15 m each side) |
| Hidden from bases | about 100 m around each start and finish; distance and points still count |
| Ride | over 20 km/h across a 25 s window, for more than 60 s in one go. It is cut out. The longest walk counts, and others of at least 100 m and 1 minute at up to 12 km/h |
| Loops | every space the walked ribbon encloses is filled: one loop, a figure of 8, or a loop on the way. A loop is never closed by a ride |
| Giant loop | more than 2 km² inside one loop (`GiantLoopSqM`). It wins the free land inside; other players lose only the strip that was walked |
| Fading land | after 45 days without a walk the owner is told and the land is drawn pale; 15 days later it becomes free. Any saved walk keeps it all (`LandFade.cs`, run hourly by `PushWorker`) |
| Names | common rude words are refused for bases and players (`NameFilter.cs`); older names stay |
| Maximum average speed | 8 m/s |
| Only a ride | less than 100 m of walking or running is left beside a ride |
| Computed GPS | readings that follow perfect steps with one fixed accuracy, as some fake-GPS apps send |
| Takeover points | once per rival and local day; the land still changes hands every time |
| Smallest ground that changes hands | 300 m² |
| Smallest piece an owner keeps | 300 m² |
| Sharing window | 60 s |
| Capture cooldown | 0 hours (off) |
| GPS gap | over 60 s without GPS and over 50 m moved; at most 200 per route |
| Bases from a route with gaps | the largest area, plus every other one holding 200 m of walking |
| Points per activity | at most 50,000 GPS points |
| Oldest recording accepted | 30 days |

A streak grows by one for each consecutive **local** calendar day with at least 250 m of completed activities in all (`LocalDay.StreakMeters`).
Walking and running are one activity, with one Start button: people switch as often as they like.
`ActivityType` stays in the database for older apps and recordings, but nothing depends on it. The GPS
cleaning follows the pace instead (`agilityByPace` in `gpsFilter.js`).

A recording that is only a ride or has computed GPS is saved as `Rejected` with a `RejectCode` (`fast` or
`gps`). It stays in the player's list, but gives no points, land or streak.

One missed day in any seven is a rest day and does not end it; two missed days in a row always do.

Level `n` starts at `100 * n * (n - 1)` points: 0, 200, 600, 1,200, 2,000 and so on.

Badges, personal bests and weekly totals are worked out from saved activities each time they are
asked for, using the completion receipt for bases and captures. Losing a base never removes a badge.

The first activity of a week (Monday to Sunday in the player's local days) puts them in the lowest
numbered weekly group with fewer than 30 players. The group counts points earned that week.
The browser sends its UTC offset for this. A missed day resets it.

## 7. Data model

| Table | Purpose | Notes |
| --- | --- | --- |
| `Users` | Account, points, streak, city | Email is unique; usernames are not |
| `WeeklyScores` | Points per player and week, with the group number | Written only inside the completion transaction |
| `Activities` | One walk or run | `RouteLine` is the accepted path; `CompletionReceiptJson` is the receipt |
| `ActivityPoints` | Cleaned GPS points sent by the app | Never cleaned up, so this grows fastest |
| `ActivityRawTracks` | Original phone readings, one row per activity | Only for improving old routes later; exact location data, so never expose it |
| `Territories` | Bases | One polygon each, may contain holes; `Version` guards concurrent edits |
| `Captures` | Ownership history | Deleted together with its base |
| `Notifications` | In-app alerts | |
| `Friendships` | Friends and open requests | One row per pair, ids in order; a declined request stays, so it cannot be repeated |
| `UserBlocks` | Who blocked whom | Stops requests and invite links, not play on the same map |
| `RivalScores` | How often one player took land from another | Written inside the claim transaction, because `Captures` disappears with its base |
| `PasswordResets` | The open reset code of a player, hashed | One row per player; 10 minutes, 5 tries, 5 emails a day |
| `PushSubscriptions`, `PushSettings` | Browsers that accept notifications, and what each player wants | A browser belongs to whoever signed in there last |
| `PushKeys` | The key pair for web push, made on first use | Never change it: every subscription would stop working |

Coordinates are stored as **longitude, latitude** (X, Y). Times are UTC.

After changing an entity, add a migration. This does not need a running database:

```powershell
dotnet tool install --global dotnet-ef
dotnet ef migrations add <Name> -p src/FitTerritory.Infrastructure -s src/FitTerritory.Api -o Data/Migrations
```

The API applies pending migrations at startup.

Three things keep reads fast, so preserve them when changing queries:

- Nearby search uses `IsWithinDistance`, which can use the spatial index. Comparing `Distance()` scans every base.
- The distance leaderboard groups activities once and reads only the `(UserId, Status)` index, which also
  stores `DistanceMeters`. This relies on PostgreSQL's autovacuum, which is on by default. After a bulk
  import, run `VACUUM ANALYZE`.
- The API compresses its responses (Brotli or gzip).

## 8. API

Everything except register and login needs `Authorization: Bearer <token>`.
Errors look like `{ "error": "message" }`.

| Method and route | Purpose |
| --- | --- |
| `POST /api/auth/register`, `POST /api/auth/login` | Returns a JWT |
| `GET /api/auth/options` | Whether passwords can be reset here, so the app knows to show the link |
| `POST /api/auth/forgot`, `/forgot/check`, `/forgot/reset` | Email a code; check it; set a new password and sign in |
| `POST /api/auth/password` | Change the password (needs the present one); every other device is signed out |
| `GET /api/auth/contents`, `POST /api/auth/delete` | What deleting would remove; delete the account (needs the password) |
| `POST /api/errors` | The app reports a broken screen. No sign-in, 10 a minute per IP |
| `GET /api/auth/me?utcOffsetMinutes=` | Profile, points and current streak |
| `GET /api/progress?utcOffsetMinutes=` | Level, streak, bests, badges, this week and last week |
| `GET /api/progress/weekly-group?utcOffsetMinutes=` | This week's group and last week's place |
| `PUT /api/auth/profile` | Change display name or city |
| `PUT /api/auth/device-token` | Save a push token (not used by the web app yet) |
| `GET /api/activities/rules` | Limits the recorder shows to the user |
| `GET /api/activities/summary?from=&to=` | Totals for a day and all time |
| `GET /api/activities/mine?limit=` | Completed activities, 100 at most |
| `POST /api/activities/start` | Create an activity (safe to retry with the same client ID) |
| `POST /api/activities/{id}/points` | Append points |
| `PUT /api/activities/{id}/points` | Replace all points (what the web app uses) |
| `POST /api/activities/{id}/complete?utcOffsetMinutes=&pausedSeconds=` | Finish and get the receipt |
| `GET /api/territories/mine` | Your bases |
| `GET /api/territories/nearby?lat=&lng=&radius=` | Bases near a position, 20 km at most |
| `GET /api/territories/player/{userId}` | One player's bases, newest first, 100 at most |
| `GET /api/territories/lost` | Land taken in the last two weeks and not answered yet |
| `PUT /api/territories/{id}/name` | Name your own base (2 to 24 letters) |
| `GET /api/territories/{id}`, `GET /api/territories/{id}/history` | One base, and its history |
| `GET /api/leaderboard?metric=&scope=&city=&limit=` | `points`, `distance` or `bases`; `global` or `city` |
| `GET /api/notifications?unreadOnly=` | Alerts |
| `PUT /api/notifications/{id}/read`, `PUT /api/notifications/read-all` | Mark as read |
| `GET /api/friends?utcOffsetMinutes=`, `GET /api/friends/ids` | Friends with scores and requests; only ids, for colouring maps |
| `PUT` / `DELETE /api/friends/{userId}` | Ask or accept; remove or decline |
| `PUT` / `DELETE /api/friends/{userId}/block` | Block; unblock |
| `POST /api/friends/invite?renew=`, `POST /api/friends/join` | Your invite link's code; become friends with a code |
| `GET /api/friends/invite/{code}` | Who sent an invite. No sign-in, so it returns only the name |
| `GET /api/push`, `PUT /api/push/choices` | Public key and choices |
| `PUT /api/push/device`, `POST /api/push/device/remove` | Turn notifications on or off for one browser |

## 9. Frontend

| Route | Screen |
| --- | --- |
| `/login`, `/register` | Sign in, sign up |
| `/` | Today, territory preview, recent activity |
| `/j/{code}` | What a friend sees after tapping an invite link |
| `/map` | Your bases (green), friends' (gold) and rivals' (violet) |
| `/map?base={id}` | One base, opened from an alert or a phone notification |
| `/leaderboard` | Third tab under Bases, also behind the trophy at the top; tapping a player opens their bases on the map |
| `/progress` | Level, streak, week with sharing, bests and badges; opened from Home and Profile |
| `/map?player={userId}` | One player's bases, opened from the leaderboard |
| `/record` | Record, recover, save |
| `/bases` | Your bases with history, and past activities |
| `/alerts`, `/profile`, `/settings` | Alerts; profile and appearance; notifications, sound and vibration |

- There is no state library: pages load their own data through `api.js`.
- The token is in `localStorage`. A 401 signs the user out but keeps unfinished recordings.
- Badges already announced are kept in `localStorage` (`ft-badges-<userId>`), so a new phone does not repeat old ones.
- Colours are CSS variables in `styles.css`; dark mode overrides them. Use the variables: orange for actions and the route, green for your bases, gold for friends, violet for rivals, red only for errors.
- Below 1000 px the menu is a glass bar floating over the page. `--nav-space` in `styles.css` is the room it needs; anything fixed to the bottom must sit above it. Wider screens use a side menu.
- `/map` and `/record` are full-screen maps with floating panels (`map-screens.css`). `useMapSheet.js` tells the map which part a panel covers.
- After a save, `ActivityResult.jsx` shows the result. A new, taken or stronger base plays as a short scene in `WinStage.jsx`, on the recording page's own map; it can be skipped, is not played with reduced motion, and shows flat land on slow phones. `ShareCard.jsx` and `shareImage.js` make a picture to share. Pictures leave the app, so they show only the parts of a route inside bases, never the start or finish, a map or a place name. Keep it that way.
- Home opens on `HomeMap.jsx` with one target, chosen by `land.js` from nearby bases. Land claimed in the last hour is skipped because the server protects it. Home never asks for location by itself (`useHere.js`).
- `landEstimate.js` shades the land a walk could win. It copies the server's rules only as an estimate; the server decides the real area. `landMap.js` draws land on any map as raised glass (`glassLand`), the same height on screen at every zoom, so maps with land are tilted. Home always frames the person and the target, then the nearest other bases; `frame` in `HomeMap.jsx` corrects for the tilt. A radar marks the target for 35 seconds, then a veil fades the rest of the map.
- A walk finished without internet stays on the phone with its `pending` upload. `Outbox.jsx` sends it from any page; `sendRecording.js` holds the steps. Only one walk is kept per account, so the next one starts after it is sent.
- A walk that stopped by itself can go on within 30 minutes and 200 m (`CarryOn.jsx`). The time between counts as a pause.
- `loopHint.js` guides people back to their start. Its distance follows `LoopClosureMeters` in `GeoService.cs`; change both together.
- The weekly goal (`WeekGoal.jsx`, 1 to 100 km, picked with `Wheel.jsx`) and "guide seen" are kept on the device only, not on the server.
- The maps' locate button is `locateControl.js`, not MapLibre's own: that one waits for a new GPS reading even when the position is known.
- The map library is most of the code, so `mapPages.jsx` loads it separately and fetches it in the background. Do not import `maplibre-gl`, `MapView`, `Record` or `HomeMap` from other screens.
- Files under `/assets` are cached for a year because their names change with their content; `index.html` is checked on every visit.
- `glass.css` holds the glass look for buttons, menus and floating panels, and the shadows that raise blocks off the page. It loads last, from `main.jsx`. Text and lists stay on solid backgrounds.
- Maps look for the person at once (`location.js`), without waiting for map tiles. Phones can restart a page's graphics, so read map sources through `mapSource` and redraw on every `style.load`.
- Only one tab per account can record, enforced with the Web Locks API.
- More detail on recovery and map tiles is in [`frontend/README.md`](frontend/README.md).

## 10. Configuration

Settings come from `appsettings.json`, then `appsettings.Development.json`, then environment
variables. Use a double underscore for nesting.

| Variable | Needed | Meaning |
| --- | --- | --- |
| `ConnectionStrings__Default` | Production | PostgreSQL connection string |
| `Jwt__Secret` | **Production** | At least 32 random bytes. The API refuses to start without it, or with the public development key |
| `PORT` | Set by the host | Port to listen on |
| `RateLimits__AuthPerMinute` | Optional | Sign-in attempts per IP (20) |
| `RateLimits__ActivitiesPerMinute` | Optional | Activity requests per user (120) |
| `RateLimits__SocialPerMinute` | Optional | Friend, name and notification changes per user (40) |
| `RateLimits__InvitesPerMinute` | Optional | Invite links opened per IP (30) |
| `Email__ApiKey` | For email | Key of a Brevo account. Without it "Forgot password?" stays hidden and nothing is sent |
| `Email__From` | For email | Sender address on a domain verified in Brevo |
| `Email__OwnerAddress` | Optional | Where error alerts go |
| `Activity__CheckFakeGps` | Optional | Turns the computed-GPS check off (`false`) |
| `Activity__AllowMockActivities` | Optional | Enables drawn routes; ignored outside Development |
| `ASPNETCORE_FORWARDEDHEADERS_ENABLED` | Set in the Dockerfile | Reads the visitor's IP from the proxy |

Generate a secret in PowerShell:

```powershell
$b = New-Object byte[] 48; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b)
```

Changing `Jwt__Secret` signs everyone out. Never commit real secrets.

## 11. Security and privacy

In place: hashed passwords, signing-key checks at startup, rate limits, upload limits,
per-user ownership checks, and generic messages for unexpected errors.

Know these limits before a public launch:

- **Bases show where people walk.** Any signed-in user can see every base and its owner, and the
  leaderboard opens any player's bases directly. `PrivacyZones` cuts a 100 m circle out of a claim
  around each start and finish, and around both sides of a long gap. The circle is shifted by a
  secret but repeatable amount, so its centre is not the front door. It still shows roughly which
  neighbourhood someone starts in. The shift depends on `Jwt:Secret`.
- **Bases claimed before that rule still show everything** until they are trimmed: back up, set
  `Territory__TrimOldBases` to `preview`, read the log, set it to `apply`, then remove it.
- `User.PrivacyLevel` exists but nothing uses it: nobody can hide their bases completely.
- **GPS data comes from the client and can be faked.** The checks stop casual cheating and
  resubmitting a walk. They cannot prove that someone was really there.
- Tokens last 30 days. Each carries the player's `TokenVersion`; a password reset raises it, and deleting
  the account removes it, so older tokens stop working. `SessionGuard` remembers the answer for up to
  five minutes per server, so with several servers it can take that long.
- Email addresses are not verified at sign-up. Someone who mistypes theirs cannot reset the password.
- Error emails are cleaned of addresses, ids and coordinates, and limited to 10 a day.
- The centre of each claim is sent to Nominatim to find the city.

## 12. Tests

```powershell
# Frontend
cd frontend
npm test
npm run build

# Backend rules (API tests are skipped without a database)
dotnet test

# Backend including API tests: use a disposable database, the tests write to it
$env:FITTERRITORY_TEST_DB = "Host=localhost;Database=fitterritory_test;Username=postgres;Password=postgres"
dotnet test
```

`RuleTests.cs` covers vehicle trimming, streaks, key checks and geometry. `ProgressTests.cs` covers
rest days, levels, badges, weeks and groups. `SafetyTests.cs` covers fair play, password reset, account
deletion and error alerts. `ApiTests.cs` runs
the real API against PostGIS: claims, captures, splits, holes, duplicates, parallel
requests, leaderboards and limits. Add a test with every rule change.

## 13. Deployment

```powershell
docker build -t fitterritory .
docker run -p 8080:8080 -e PORT=8080 -e Jwt__Secret=<secret> -e ConnectionStrings__Default=<connection> fitterritory
```

The Dockerfile targets hosts such as Render that set `PORT`; Supabase and Neon both offer PostGIS.

- Set `Jwt__Secret` **before** deploying, or the container exits at startup.
- Deploy the API and frontend together. The single image does this.
- Startup changes the database it points to. Back up production first.
- Do not run old and new versions side by side: they must share the same locking rules.

## 14. Conventions

- Put rules and limits in the settings classes, not inline.
- Throw `AppException` for a mistake the user can fix (returned as 400). Any other exception
  is treated as a bug: it is logged and returned as a generic 500.
- Anything that changes points, streaks or territory must run inside the completion
  transaction while holding the territory lock.
- Queue pushes with `Notify` and call `SendPendingPushes` after the commit. A background worker delivers them, at most 3 a day and not at night, so nobody waits.
- `sw.js` is only for notifications. Do not let it store or answer requests: old app files would stay on phones.
- Keep `start`, `PUT points` and `complete` safe to retry. The app relies on it.
- Never connect GPS points across a period that was not recorded.
- Comments explain *why*, not *what*.

## 15. What is left to do

**Before a public launch**

1. Privacy: trim the bases claimed before privacy zones (section 11), and enforce `PrivacyLevel`.
2. Set up email (section 10), then decide on verifying addresses at sign-up and on password rules.
3. Continuous integration that runs both test suites. There is none today.
4. Decide on a capture cooldown. It is off; takeover points are limited to once per rival and day.

**Product gaps**

5. Streak reminders need a running server: one that sleeps in the evening sends none.
6. Routes are not matched to streets, so a line can still be 5-10 m off near buildings. Matching
   needs a paid or self-hosted service.
7. History is deleted when a base is fully captured or merged.
8. The map loads bases around one position and does not load more as you pan.
9. No installable or offline app, and no native background tracking.

**Technical debt**

10. Unused code: `HexGrid`, `BuildHexTerritory`, `OverlapFraction`, `EnergyPoints`, the
    overlap thresholds, `MinAreaSqMeters` and the Redis package. Remove it or use it.
11. `ActivityPoints` and `ActivityRawTracks` grow forever. Decide how long to keep them.
12. The global territory lock limits throughput. Lock by map area if traffic grows.
13. The ribbon is slightly narrower east-west away from the equator (degrees, not metres).
14. The frontend ships as one bundle of about 1.3 MB (about 376 KB compressed). Load map pages on demand.
15. Nominatim and OpenFreeMap are free services with no guarantee. Review before scaling.

## 16. Troubleshooting

| Problem | Fix |
| --- | --- |
| `Jwt:Secret must be at least 32 bytes` | Set `Jwt__Secret`, or run with the `http` launch profile for development |
| `extension "postgis" is not available` | Use a PostgreSQL build that includes PostGIS |
| `Failed to connect to 127.0.0.1:5432` | Start the database or fix `ConnectionStrings__Default` |
| The page loads but every API call fails | The API is not running on port 5240 |
| GPS never starts | Use HTTPS or `localhost`, and allow precise location |
| "Too many requests" | Wait a minute, or raise `RateLimits__AuthPerMinute` locally |
| "Recording overlaps an activity" | That time range was already saved for this account |
| No territory after a walk | The accepted distance must reach 200 m; the result screen gives the reason |

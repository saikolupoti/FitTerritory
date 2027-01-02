# FitTerritory Web

React + Vite + MapLibre GL frontend for the FitTerritory game, using OpenFreeMap
OpenStreetMap-based vector maps with light/dark styles and no map API key.

## Prerequisites
- Node.js 22+ (`node -v`)
- The API running locally at `http://localhost:5240`
  (from repo root: `dotnet run --project src/FitTerritory.Api --launch-profile http`)

## Run
```powershell
cd frontend
npm install
npm run dev
```
Open http://localhost:5173

Vite proxies `/api` to the local API. In production the API serves the built
frontend from the same origin.

## Features
- **Login / Register** — JWT stored in localStorage. An authenticated 401 ends the
  expired session without deleting unfinished recordings; sign in to the same
  account to recover them. Responses from an older token cannot clear a newer login.
- **Appearance** — white-first blue interface with Auto / Light / Dark modes.
- **Home** — start walking, view today's completed distance/time, preview owned
  territory, and browse recent activity. Daily totals use the device's local-day
  boundaries and server-side aggregates rather than a truncated history list.
- **Map** — your bases are green and rivals' are violet, which most color-blind
  people can tell apart. Orange is for actions and your route.
- **Record** — pause/resume, a followed orange route, live distance/time/pace, GPS quality, and estimated claim eligibility
  from `/api/activities/rules`. Open routes can claim ribbon territory; no loop is
  required. The server remains authoritative for accepted distance and claims.
- **Results** — explain Created / Updated / Shared / Captured / No claim and
  display the server-processed route. Closed-route bonus status is secondary.
- **Recovery** — unfinished routes and frozen save requests are backed up in
  IndexedDB for the signed-in account. Home and Record offer recovery after a
  reload or interrupted session. A walk can go on within 30 minutes and 200 m of where it stopped; otherwise recovery submits only the already-recorded
  portion; distance inside the untracked gap is never counted. Save or discard the old
  route before starting another.
- **Saving** — a stable `clientActivityId` accompanies `POST /activities/start`,
  so retrying a lost start response reuses the activity. The server activity ID,
  final points, and upload acknowledgement are persisted before proceeding.
  `PUT /activities/{id}/points` replaces the final batch without appending it
  twice. Completion retries show "Already saved"; persisted receipts show the
  original points without implying that rewards were awarded again. Legacy
  activities without receipts do not display invented original rewards.
  `hasOriginalReceipt` distinguishes a stored receipt from the legacy fallback;
  `isReplay` alone does not mean the original points are unavailable.
- **Bases** — your owned territories + per-base capture history.
- **Activities** — latest 50 completed routes, with readable route details.
- **Leaderboards** — points / distance / bases, global or city scope.
- **Profile** — edit display name/city, choose a device-local avatar, change
  appearance, and log out. Photo upload and private territory controls are not
  implemented.
- **Alerts** — notifications (e.g. "someone captured your base"), mark read / read-all.
  The topbar bell shows an unread badge (polls every 20s).

## Notes
- Recording holds a screen wake lock where the browser supports it. Keep the Record
  screen open: background browsers may suspend GPS. This is not
  native locked-screen tracking. Local backup does not recreate locations that
  were never received. A force-close can lose a write that has not yet completed.
  This is not an offline-installable app; reopening the UI may require a network
  connection before the local recovery screen can load.
- Recovery requires IndexedDB and the Web Locks API in a secure context
  (HTTPS or localhost). Only one recording tab per account can own a draft.
  Storage failures stop recording with an explicit error; keep the tab open and
  retry saving rather than assuming the latest points have been backed up.
- Drafts contain precise coordinates in this browser profile, not an encrypted
  vault. They remain after logout for same-account recovery and are deleted after
  a confirmed completion or explicit discard. Clearing site data, private-mode
  cleanup, browser eviction, or changing devices can remove access to them.
- **Developer tools / Draw test route** is shown only when the server's rules
  explicitly allow mock activities. Simulated routes are not real GPS recordings.
  The server disables mocks outside Development. Local opt-in requires
  `Activity__AllowMockActivities=true` in a Development environment.
- Multipart territory geometry, capture-history retention, sharing-time
  semantics, production push delivery, password recovery, photo uploads, and
  privacy enforcement remain separate work. Claim minimums and sharing/capture
  rule values have not changed.
- Deploy the API and frontend together: daily summaries, claim rules, accepted
  routes, and explicit completion replay status require the updated API.
- Config: API base URL is in `src/api.js` (`BASE`).

## Map provider

Home's territory preview, Explore, and Record share `src/mapConfig.js`.
They use [OpenFreeMap](https://openfreemap.org/quick_start/), not CARTO's
key-required raster endpoints. Roads, water, buildings, parks, and labels have
separate light/dark colors that follow the app's Auto/Light/Dark setting.
Theme switches change only basemap paint; GPS points, camera position,
territory shapes, ownership colors, and rewards are unchanged.

The browser needs access to `https://tiles.openfreemap.org` for the TileJSON,
vector tiles, and font glyphs. No key or paid account is required. The public
service has no SLA; reassess hosting before a larger public rollout. Retain
visible OpenMapTiles/OpenStreetMap attribution on maps and exported media.

Previously exported screenshots and videos contain the old map pixels.
Changing the app does not update those files; recapture them before rendering
a new demo. A Vite development server picks up source changes; production
and Vite preview require rebuilding the frontend.

## Reliability update deployment

The backend migration `20260909152831_AddActivityCompletionReceipt` adds the
nullable `Activities.CompletionReceiptJson` JSONB column. It must be applied
before the updated API processes activities. Existing finalized activities
remain readable but cannot acquire reward receipts retroactively.

Activity mutations use transaction-scoped PostgreSQL locks. Completions share a
coarse database lock so different users cannot concurrently apply overlapping
claims or lose point/streak updates. This favors correctness over throughput for
the personal project. Do not run old and new API instances accepting activity
mutations together: the old version does not participate in this locking protocol.
Use a coordinated rollout and the existing migration procedure. API startup
currently applies migrations automatically, so starting the API can modify its
configured database.

Concurrent completions and retries are covered by `tests/FitTerritory.Tests`
against a real PostGIS database. Device push delivery remains best-effort,
not a durable notification outbox.

## Focused regression tests

The GPS filter and recovery-schema checks use Node's built-in test runner:

```powershell
npm test
```

## Logo files

The logo lives in `public/icons`. The glass version is used for the home-screen icons and the sign-in screens; the flat version (`logo-small.png`, `favicon.png`) is for the top bar, side menu and browser tab, where fine detail would blur. `public/site.webmanifest` lists the Android icons.

# FitTerritory Web

React + Vite + MapLibre GL frontend for the FitTerritory game, using CARTO
raster basemaps with OpenStreetMap attribution and no map API key.

## Prerequisites
- Node.js 18+ (`node -v`)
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
- **Login / Register** — JWT stored in localStorage.
- **Appearance** — white-first blue interface with Auto / Light / Dark modes.
- **Home** — start walking, view today's completed distance/time, preview owned
  territory, and browse recent activity. Daily totals use the device's local-day
  boundaries and server-side aggregates rather than a truncated history list.
- **Map** — your bases are green and rivals' are red, independently of the blue
  interface and route accent.
- **Record** — live distance/time/pace, GPS quality, and estimated claim eligibility
  from `/api/activities/rules`. Open routes can claim ribbon territory; no loop is
  required. The server remains authoritative for accepted distance and claims.
- **Results** — explain Created / Updated / Shared / Captured / No claim and
  display the server-processed route. Closed-route bonus status is secondary.
- **Saving** — retains the server activity ID during an in-page retry, uses
  `PUT /activities/{id}/points` to replace the final batch without appending it
  twice, and retries completion on that ID. A replay is labelled "Already saved";
  historical activities do not store a complete original reward receipt.
- **Bases** — your owned territories + per-base capture history.
- **Activities** — latest 50 completed routes, with readable route details.
- **Leaderboards** — points / distance / bases, global or city scope.
- **Profile** — edit display name/city, choose a device-local avatar, change
  appearance, and log out. Photo upload and private territory controls are not
  implemented.
- **Alerts** — notifications (e.g. "someone captured your base"), mark read / read-all.
  The topbar bell shows an unread badge (polls every 20s).

## Notes
- Keep the Record screen open: background browsers may suspend GPS. Unsaved
  recordings are still held in memory, not durable offline storage. Refreshing,
  closing the tab, or leaving the page can lose them.
- **Developer tools / Draw test route** sends simulated `isMock: true` points.
  This existing backend bypass is not production-hardened; do not mistake drawn
  routes for real GPS recordings.
- This UI update does not resolve all multiplayer concurrency, multipart
  geometry, capture-history, or privacy issues. It does not change the claim
  minimum or sharing/capture rules.
- Deploy the API and frontend together: daily summaries, claim rules, accepted
  routes, and explicit completion replay status require the updated API.
- Config: API base URL is in `src/api.js` (`BASE`).

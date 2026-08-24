# FitTerritory Web (Phase 4)

React + Vite + MapLibre GL frontend for the FitTerritory game. Zero-cost stack:
free OpenStreetMap tiles, no map API key required.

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

> The API allows CORS from `http://localhost:5173`. If you change the Vite port,
> update the CORS origins in `src/FitTerritory.Api/Program.cs`.

## Features
- **Login / Register** — JWT stored in localStorage.
- **Map** (OpenStreetMap):
  - See territories — your bases are green, rivals' are red.
  - **Record walk (GPS)** — uses the browser's live geolocation to trace a real loop.
  - **Draw loop** — tap the map to place vertices (great for testing on a laptop).
  - On finish it calls `start → points → complete`; shows Created / Captured / Defended,
    distance, points, and overlap.
- **Bases** — your owned territories + per-base capture history.
- **Ranks** — points / distance / bases leaderboards, global or city scope.
- **Alerts** — notifications (e.g. "someone captured your base"), mark read / read-all.
  The bottom-nav bell shows an unread badge (polls every 20s).

## Notes
- "Draw loop" points are sent with `isMock: true` and synthetic timestamps ~30s apart,
  so the backend computes a sensible duration.
- To test a **capture**, log in as user A and claim a base, then log in as user B and
  walk/draw an overlapping loop (≥75% overlap) over the same spot.
- Config: API base URL is in `src/api.js` (`BASE`).

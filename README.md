# FitTerritory

A location-based fitness game: walk/run a closed loop → it becomes an ownable **Territory (Base)**.
Others running a matching loop **capture** it → the previous owner is notified. Points, streaks and
leaderboards reward consistency, not just distance.

> **Status:** Phase 1 — fitness tracker backend (auth + activity tracking + loop detection).
> Territory capture, leaderboards, and notifications come in later phases.

## Tech stack (100% free tier)

| Layer            | Choice                                             |
| ---------------- | -------------------------------------------------- |
| Backend          | ASP.NET Core Web API (.NET 10, C#)                 |
| Data access      | EF Core + Npgsql + NetTopologySuite                |
| Database         | PostgreSQL + PostGIS (local, or Supabase/Neon free)|
| Auth             | JWT bearer                                          |
| Mobile (later)   | Flutter + MapLibre + OpenStreetMap                  |
| Push (later)     | Firebase Cloud Messaging                            |
| Cache (later)    | Redis (Upstash free)                                |

## Solution layout

```
src/
├── FitTerritory.Domain          # Entities + enums (no dependencies)
├── FitTerritory.Application      # Services, DTOs, interfaces (business logic)
├── FitTerritory.Infrastructure   # EF Core DbContext, migrations, PostGIS
└── FitTerritory.Api              # Controllers, DI, auth, entry point
```

## Prerequisites

- [.NET 10 SDK](https://dotnet.microsoft.com/download)
- A PostgreSQL database **with the PostGIS extension**. Pick one:
  - **Local:** install PostgreSQL + PostGIS, or run via Docker:
    `docker run --name ftpg -e POSTGRES_PASSWORD=postgres -p 5432:5432 -d postgis/postgis`
  - **Cloud (free):** create a [Supabase](https://supabase.com) or [Neon](https://neon.tech)
    project (both include PostGIS) and copy the connection string.

## Configure

Set the connection string in `src/FitTerritory.Api/appsettings.json` → `ConnectionStrings:Default`,
or override with an environment variable:

```
ConnectionStrings__Default=Host=...;Port=5432;Database=fitterritory;Username=...;Password=...
```

Also change `Jwt:Secret` to your own value (min 32 chars) before any real use.

## Run

```powershell
# from the repository root
dotnet build

# apply the database schema (creates tables + PostGIS extension)
dotnet-ef database update -p src/FitTerritory.Infrastructure -s src/FitTerritory.Api

# start the API
dotnet run --project src/FitTerritory.Api
```

Open the OpenAPI document at `/openapi/v1.json` (Development).

## API (Phase 1)

| Method | Route                          | Auth | Purpose                         |
| ------ | ------------------------------ | ---- | ------------------------------- |
| POST   | `/api/auth/register`           | —    | Create account, returns JWT     |
| POST   | `/api/auth/login`              | —    | Login, returns JWT              |
| PUT    | `/api/auth/device-token`       | JWT  | Save FCM device token           |
| POST   | `/api/activities/start`        | JWT  | Start an activity               |
| POST   | `/api/activities/{id}/points`  | JWT  | Upload a batch of GPS points    |
| POST   | `/api/activities/{id}/complete`| JWT  | Finish → distance + loop detect |

Send the token as `Authorization: Bearer <token>` for protected routes.

## Next phases

- **Phase 2:** loop → polygon → Territory ownership.
- **Phase 3:** capture, cooldown, points, leaderboards, FCM notifications.
- **Phase 4:** privacy zones, anti-cheat, offline sync, deployment.

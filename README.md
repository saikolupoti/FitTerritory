# FitTerritory

A location-based fitness game: walk or run anywhere and the ground you cover becomes an ownable
**Territory (Base)**. Others who walk over it **capture** it, and the previous owner is alerted.
Points, streaks and leaderboards reward consistency, not just distance.

> **New here? Read [ONBOARDING.md](ONBOARDING.md)** for the architecture, game rules, API,
> tests, deployment and open work.

## Tech stack (100% free tier)

| Layer            | Choice                                             |
| ---------------- | -------------------------------------------------- |
| Backend          | ASP.NET Core Web API (.NET 10, C#)                 |
| Data access      | EF Core + Npgsql + NetTopologySuite                |
| Database         | PostgreSQL + PostGIS (local, or Supabase/Neon free)|
| Auth             | JWT bearer                                          |
| Web app          | React + Vite + MapLibre + OpenStreetMap             |
| Push (later)     | Firebase Cloud Messaging                            |
| Cache (later)    | Redis (Upstash free)                                |

## Solution layout

```
src/
├── FitTerritory.Domain          # Entities + enums (no dependencies)
├── FitTerritory.Application      # Services, DTOs, interfaces (business logic)
├── FitTerritory.Infrastructure   # EF Core DbContext, migrations, PostGIS
└── FitTerritory.Api              # Controllers, DI, auth, entry point
tests/FitTerritory.Tests          # Rule tests and API tests
frontend/                         # React web app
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

Development uses a public signing key. Anywhere else, set `Jwt__Secret` to a private random value
of at least 32 bytes; the API refuses to start without it.

## Run

```powershell
# from the repository root
dotnet build

# start the API (creates and migrates the database automatically)
dotnet run --project src/FitTerritory.Api --launch-profile http

# start the web app in a second terminal
cd frontend
npm install
npm run dev
```

Open the OpenAPI document at `/openapi/v1.json` (Development).

The full endpoint list is in [ONBOARDING.md](ONBOARDING.md#8-api).

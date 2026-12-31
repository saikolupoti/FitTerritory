# syntax=docker/dockerfile:1

# ---------- 1. Build the React web app ----------
FROM node:24-alpine AS frontend
WORKDIR /fe
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# ---------- 2. Build & publish the .NET API ----------
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY src/ ./src/
RUN dotnet restore src/FitTerritory.Api/FitTerritory.Api.csproj
RUN dotnet publish src/FitTerritory.Api/FitTerritory.Api.csproj \
    -c Release -o /app/publish /p:UseAppHost=false

# ---------- 3. Runtime: API serves the web app from wwwroot ----------
FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS final
WORKDIR /app
COPY --from=build /app/publish ./
# The compiled SPA is served as static files by the API (same origin, no CORS).
COPY --from=frontend /fe/dist ./wwwroot
ENV ASPNETCORE_ENVIRONMENT=Production
# Disable config reload-on-change: the native inotify file watcher .NET attaches
# to appsettings.json can segfault (exit 139) in some container kernels. We never
# hot-edit config in a container, so turn it off; also force the managed polling
# watcher as a belt-and-suspenders fallback for any other file watching.
ENV DOTNET_hostBuilder__reloadConfigOnChange=false
ENV DOTNET_USE_POLLING_FILE_WATCHER=true
# Behind the platform's proxy, take the client IP from X-Forwarded-For so login
# rate limits apply per visitor. Unset this if the container is exposed directly.
ENV ASPNETCORE_FORWARDEDHEADERS_ENABLED=true
# Render (and most PaaS) inject the listening port via $PORT; Program.cs honors it.
EXPOSE 8080
ENTRYPOINT ["dotnet", "FitTerritory.Api.dll"]

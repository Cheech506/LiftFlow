# LF-037 — Shared backend and hosted web app

Base commit: 52f47d4. The app stays on client 0.7.0 (Expo SDK 54 and the same native application IDs). The API is now 0.4.0. No schema migration beyond existing Alembic 0003 is needed. This batch keeps the existing workout UI and functions and adds explicit first-time data linking, revision-guarded snapshot sync, and a production web bundle.

## Architecture

iPhone/Android and browser → private Tailscale HTTPS (host) → Docker web (Nginx, Expo web bundle, same-origin /api/ reverse proxy) → FastAPI → PostgreSQL. SQLite on native and IndexedDB on web act as local/offline caches. Native login uses SecureStore. Browser stays on one HTTPS origin; browser credentials are in same-origin localStorage and workout data is in IndexedDB. The directly published API is loopback-only for local development.

## 1. Verify on Mac before promoting

```bash
cd ~/LiftFlow
git status --short
npm ci
npm run check
npm run web:build
```

If using the existing Expo development client, run `npm start` to load updated JavaScript. No new native packages or application IDs. Do not reset the iPhone, delete/reinstall the app, or change its bundle identifier. Export a JSON backup from the device containing your actual training history before doing anything with its data. If your real history is in Strong, import it on that device using the existing importer and verify counts first.

To run without a Mac or Metro later, install a signed native release/preview build (the Mac/Xcode device signing workflow is separate from Docker). For local Xcode build, keep the existing app/bundle ID and signing settings; use the Release configuration and confirm it launches with Metro closed.

## 2. Test Docker locally, then deploy on MEDIA01

Work from the existing LiftFlow Compose directory so the project name and named PostgreSQL volume stay the same. On the server, inspect existing containers/ports and save the current .env securely. If an old database exists, back it up first using your established PostgreSQL backup process; do not create a second empty volume by changing the Compose project name. A sample logical backup from the same project directory (saves to the host, not the container):

```bash
docker compose ps
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > liftflow-before-lf037.sql
```

Treat that dump as private workout/account data. Verify it is nonempty; the user's workout app JSON backup is separately useful.

Keep your existing .env and matching database credentials. New installations only: copy .env.example, replace the placeholder with a unique strong database password, set LIFTFLOW_ENVIRONMENT=production. Use loopback defaults LIFTFLOW_API_HOST=127.0.0.1 and LIFTFLOW_WEB_HOST=127.0.0.1. Set LIFTFLOW_API_PORT / LIFTFLOW_WEB_PORT to free ports if existing services use 8080 / 8082. Do not publish PostgreSQL. If an existing .env has an older API host binding, change it to loopback for Serve.

```bash
docker compose up --build -d --wait
docker compose ps
npm run server:verify
curl http://127.0.0.1:8082/api/v1/server-info
```

Adjust the curl port if overridden. The API responds with 0.4.0, authentication/backupImport/sync/webApp true. Verify the previous server UUID and owner are unchanged. Never run docker compose down --volumes or delete the PostgreSQL volume.

## 3. Private access via Tailscale

On MEDIA01, verify Tailscale is running, HTTPS certificates are enabled in the tailnet, and your phone has Tailscale connected. Check existing service rules before adding a new one — WeekFlow or Jellyfin may already be using ports.

```bash
tailscale serve status
```

If 8443 is unused, use it as a separate LiftFlow HTTPS listener (leave existing listeners unchanged):

```bash
sudo tailscale serve --bg --https=8443 http://127.0.0.1:8082
tailscale serve status
```

If that port is occupied, pick another unused HTTPS port and check your tailnet access policy. Use the exact URL printed by Tailscale, including the port, in both the browser and the iPhone's Connect screen. Browser login defaults to its own origin in the hosted build. Avoid public port forwarding and Tailscale Funnel. Tailnet access policy should allow only your authorized devices/users. See https://tailscale.com/docs/reference/tailscale-cli/serve for CLI options.

## 4. First data link — preserve your real workouts

1. Start on the device with your complete data (typically iPhone/simulator or the browser where you imported Strong). Open Settings and export its JSON backup.
2. Sign in to the server owner. In Settings → Self-hosted server, choose Sync now to check the server.
3. If the server is empty, choose Initialize server from this device. LiftFlow saves a local safety snapshot, uploads with baseRevision=0, reads the data back and verifies identity before linking. If the server already contains workouts, do not overwrite it; first determine which copy is correct and export both copies as appropriate.
4. Open the private web URL on a fresh browser, sign in as the same owner. If the server has data, choose Use server data in Settings. This replaces only this device's local copy after a safety backup. Export any meaningful local data first. Repeat for additional devices.
5. When linked, ordinary local edits trigger a check after a short debounce. Other devices check at most about 15 seconds later while open or on return to foreground. Sync now requests an immediate check.
6. If disconnected, continue to log on your signed-in phone. On reconnection the app compares the last acknowledged revision and local/server hashes, uploads only if the server copy was unchanged, or downloads if only the server changed.
7. If both changed, sync stops and the device shows a conflict. It does **not** merge unrelated edits or silently overwrite either copy. Export the local JSON before using the server copy; reconcile the unsynced workout manually or with the appropriate existing import/re-entry workflow. Never restore a whole older JSON onto a linked client unless intentionally replacing shared data. Avoid editing the same active workout on two devices or using several concurrent tabs on one browser profile.

## 5. Acceptance checklist before marking stable

- [ ] npm run check and npm run web:build pass.
- [ ] npm run server:verify passes on a machine with Docker.
- [ ] Existing server UUID/owner and PostgreSQL volume are retained.
- [ ] Initial full history upload/readback matches exercise, template, session and set counts and known PRs.
- [ ] Browser can sign in over Tailscale HTTPS; /api/v1/health works on the same origin.
- [ ] Create a test exercise on iPhone; confirm in web within ~15 seconds or Sync now.
- [ ] Edit test exercise on browser; confirm on iPhone; remove test exercise.
- [ ] Create a routine and complete a test workout; check History and Progress on both.
- [ ] Disconnect the phone from Tailscale, make a test edit, reconnect, confirm sync.
- [ ] Make different edits while phone is offline and browser is connected; reconnection displays conflict, not overwrite. Export local backup, then resolve.
- [ ] Restart Docker without deleting volumes; sign in and verify data/identity persist.
- [ ] Verify browser deep links and a refresh work. Confirm native app after relaunch.
- [ ] Confirm standalone signed build works with Mac and Metro closed; check offline behavior.
- [ ] Commit on dev only after validating. Promote to main after successful acceptance.

## Scope and trade-offs

This is a guarded full-snapshot sync implementation rather than incremental row-level updates or a conflict merge engine. The relational server schema remains exactly the previous schema. No new native dependency was added. A server read uses a shared owner lock so a concurrent replacement cannot return mixed revisions. A write requires the caller's current base revision; the database serializes replacements. The server is authoritative for acknowledged data, but local offline changes are preserved separately until acknowledged. Use one active editing device at a time; conflicts must be resolved intentionally.

The client and API unit/contract checks and the release web bundling were executed in the development environment; live Docker/PostgreSQL and actual iPhone/Tailscale deployment require local acceptance testing.

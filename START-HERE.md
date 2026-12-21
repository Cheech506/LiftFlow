# Start Here — LF-037

LiftFlow keeps its existing iPhone/Android screens and workout functionality, with a shared FastAPI/PostgreSQL backend, Docker-hosted web app, and offline device caches.

Follow [docs/LF037-BACKEND-CONSOLIDATION.md](docs/LF037-BACKEND-CONSOLIDATION.md) in order for code validation, preserving your current PostgreSQL volume, private Tailscale serving, and linking your data. **Do not initialize an empty server from a new browser if your real workout history is on your phone.**

Quick local development (in the existing repository):

```bash
npm ci
npm run check
npm run web:build
# Preserve your existing .env; use a unique password for a fresh install.
test -f .env || cp .env.example .env
docker compose up --build -d --wait
npm run server:verify
```

- Browser: http://127.0.0.1:8082
- Simulator API: http://127.0.0.1:8080
- iPhone and remote browser: use the private Tailscale HTTPS address printed by Serve.
- Existing development client: `npm start`; no new native dependencies were added.
- Standalone device build: create a signed release/preview build after validating on the development client.
- Never commit .env, Apple signing information, generated native projects, or database contents.

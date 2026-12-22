# DevCraft Mentorship Backend

Early-stage Express + TypeScript backend scaffold for DevCraft Mentorship booking and session listings (currently backed by in-memory mock data in `src/data/mockData.ts`).

## Stack

- Node.js 24.x LTS, TypeScript 5, Express 4

## Setup

1. Install dependencies from the lockfile:
   ```sh
   npm ci
   ```
2. Copy `.env.example` to `.env` (sets `PORT=5005` cleanly to avoid conflicting with Auth port `5000`, and `CLIENT_URL`). Never commit `.env`.
3. Start development server:
   ```sh
   npm run dev
   ```

## Scripts

- `npm run dev` — Run with `tsx watch src/server.ts`
- `npm run build` — Compile TypeScript into `dist/`
- `npm start` — Run compiled `dist/server.js`
- `npm run typecheck` — Run `tsc --noEmit`
- `npm run lint` — Run ESLint
- `npm run format:check` — Check formatting with Prettier
- `npm test` — Run API smoke tests (`node --import tsx --test`)

## Current Endpoints

- `GET /api/health`
- `GET /api/mentors?search=...`
- `GET /api/sessions?status=...`
- `POST /api/book-mentor`

## Docker

```sh
docker build -t devcraft-mentorship-backend:local .
```

## Contributing & Security

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md). Authentication/JWKS and database persistence must be implemented before production Compose integration.

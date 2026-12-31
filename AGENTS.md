# Day 40

A side build started in spare time on Day 26 (Monday 7 December 2026), parked as `day40`. Not a scheduled build day, so there is no Superthread board.

- **Form factor:** web app plus Worker API.
- **Live at:** https://build40for40.com/day40/.
- **Licence:** MIT (`LICENSE`).

Shared 40 for 40 context, services and rules live in `../AGENTS.md`.

## Layout

A pnpm workspace.

- `packages/crossword`: lays words out on a grid, portrait where it can so squares stay big on a phone. Pure TypeScript with tests. The same words and seed always give the same grid, so "Try another layout" is just a new seed.
- `workers/api`: the API Worker `day40-api`, at `build40for40.com/day40/api/*`, with the `day40` D1 database (schema in `migrations/`).
- `apps/landing`: plain HTML, CSS and JS served by the Worker `day40`. `public/day40/` holds the game (`index.html`, `play.js`, `play.css`) and the Ghost embed (`embed.js`). `public/day40/admin/` is the admin.

`pnpm-workspace.yaml` lists the packages, the only lockfile is the root `pnpm-lock.yaml`, and the pnpm version is pinned in the root `package.json`. Run `pnpm install` from the root and `pnpm --filter <package> add <dep>` to add a dependency. Never npm or yarn, and never a `package-lock.json`.

## How it works

1. The admin names a crossword, writes questions and answers (or pastes them from a spreadsheet) and saves. The grid builds itself. Answers that don't fit are flagged, never dropped silently.
2. The admin's status switch is Draft or Ready (`published` in the database). It only says whether the embed may show the crossword: Ghost never tells us when a post goes out. Setting it to Ready freezes a copy of the grid (`live`) with a version number. Clue and hint edits reach that copy on save. Changed answers don't until the admin gives readers the new grid, which bumps the version, so saved games never point at the wrong squares.
3. The admin copies the embed code into an HTML card in a Ghost post. **Ghost does the scheduling and the paywall.** We do neither, and there is deliberately no public list of puzzles.
4. Once the Ghost post's link is saved on a puzzle, the bare `build40for40.com/day40/?p=<id>` page only points people to that post.

Every embed names one puzzle. A bare `?embed` with no id still shows the latest, for the first embeds.

## Ghost embed and members

`embed.js` runs on the Ghost page. It makes the iframe, sizes it, tells the game how far the reader has scrolled (so the clue bar stays in view), and passes over Ghost's member entitlement token from `/members/api/entitlements/`. The API checks that token against the site's public keys (`member.ts`) and saves progress under the member's random uuid. Never send the identity token (`/members/api/session/`), and never store an email. Guests' progress stays in their browser, and they're asked to join when they finish.

`GHOST_URL` in `workers/api/wrangler.jsonc` is the one Ghost site whose members can save.

## API

Public: `GET /play` (latest), `GET /play/:id`, `POST /play/:id/event` (start, finish, rate). With a Ghost token: `GET|PUT /play/:id/save`.

Admin: `POST /admin/login`, `/admin/verify`, `/admin/logout`, `GET /admin/me`, `GET|POST /admin/quizzes`, `GET|PUT|DELETE /admin/quizzes/:id`, `GET /admin/quizzes/:id/preview`, `POST /admin/quizzes/:id/shuffle`, `/publish` and `/unpublish`.

## Admin sign in

WorkOS emails a 6-digit code (Magic Auth on the shared production client, so there's no redirect URI to add). Anyone with an address at `ADMIN_DOMAIN` can sign in. To let someone else in, add their email to the `admins` table in D1, never to this repo. Without `WORKOS_API_KEY` sign in answers 503 and the admin stays shut.

## Commands

- `pnpm test` and `pnpm typecheck` across the workspace.
- `pnpm dev`: the pages at http://localhost:8787/day40/. `pnpm dev:api`: the API at http://localhost:8788/day40/api/. The pages call `/day40/api` on their own origin, so put a proxy in front of both to click through locally.
- Locally, copy `workers/api/.dev.vars.example` to `.dev.vars`: `DEV_ADMIN=1` skips the admin sign in. Apply the schema with `pnpm --filter api wrangler d1 migrations apply day40 --local`.
- Run wrangler as `pnpm --filter <package> wrangler <args>`, never `npx wrangler`.

## CI and CD

`.github/workflows/ci.yml` runs on every PR and every push to `main`. `check` typechecks, tests, dry-runs both Workers and comments a preview link for the pages (preview pages can't reach the API). Pushes to `main` apply D1 migrations and deploy the API first, with `WORKOS_API_KEY` from the organisation secret, then the pages. `main` requires `check`, so changes go through PRs with auto-merge.

## The problem

Lawrence runs The Companion, a sci-fi site on Ghost, and wants a crossword its readers play every week and share.

## Decided

- It's called The Companion Crossword. The admin writes every question. No AI writing.
- The aim is awareness: the current week's puzzle is free, the archive and bonus puzzles are for paid members. Ghost controls that.
- Hints are free for everyone. The result card gives nothing away: green for no help, yellow for help.
- Leaderboards, streaks and other quiz formats can wait. Questions are stored apart from the grid so other formats can use them.
- The first two puzzles (`credit` set) were written from Wikipedia and keep their CC BY-SA credit line.

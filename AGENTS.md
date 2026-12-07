# Day 40

A side build started in spare time on Day 26 (Monday 7 December 2026), parked as `day40`. Not a scheduled build day, so there is no Superthread board.

- **Form factor:** web app plus Worker API.
- **Live at:** https://build40for40.com/day40/.
- **Licence:** MIT (`LICENSE`).

Shared 40 for 40 context, services and rules live in `../AGENTS.md`.

## Layout

A pnpm workspace.

- `packages/crossword`: lays words out on a grid. Pure TypeScript with tests. The same words and seed always give the same grid, so "reshuffle" is just a new seed. `validate()` checks a layout has no clashes and no accidental extra words.
- `workers/api`: the API Worker `day40-api`, at `build40for40.com/day40/api/*`, with the `day40` D1 database (schema in `migrations/`).
- `apps/landing`: plain HTML served by the Worker `day40`. `public/day40/index.html` is the member crossword, `public/day40/admin/` is the admin editor.

`pnpm-workspace.yaml` lists the packages, the only lockfile is the root `pnpm-lock.yaml`, and the pnpm version is pinned in the root `package.json`. Run `pnpm install` from the root and `pnpm --filter <package> add <dep>` to add a dependency. Never npm or yarn, and never a `package-lock.json`.

## How a puzzle is made

1. The admin types a topic. `POST /day40/api/admin/puzzles` searches Wikipedia and takes the plain text of the top three pages.
2. Claude writes 32 entries from that text only, each with an answer, a clue and an evidence sentence copied from the source.
3. A mechanical check drops any entry whose evidence isn't really in the source, whose evidence doesn't contain the answer, or whose clue gives the answer away (`filterCandidates`, tested).
4. A second Claude call fact checks every clue against the source and drops the doubtful ones.
5. The first 22 survivors go on the grid. The rest are kept as checked spares the admin can swap in.
6. The admin edits, removes, adds or reshuffles, then publishes. Members always get the latest published puzzle, and earlier ones stay playable.

Wikipedia text is CC BY-SA, so the member page credits the source pages.

## API

Public, cached for a minute: `GET /puzzle` (latest published), `GET /puzzle/:id`, `GET /puzzles`.

Admin, behind Cloudflare Access: `GET /admin/me`, `GET|POST /admin/puzzles`, `GET|PUT|DELETE /admin/puzzles/:id`, `POST /admin/puzzles/:id/publish` and `/unpublish`.

## Admin sign in (Cloudflare Access)

The Worker checks the `Cf-Access-Jwt-Assertion` header itself (signature, audience, issuer, expiry), so an admin route stays shut even if Access is misconfigured. Until `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` are set in `workers/api/wrangler.jsonc`, every admin route answers 503.

To switch it on, in the Cloudflare dashboard (Zero Trust, Access, Applications), add a self-hosted application covering both `build40for40.com/day40/admin` and `build40for40.com/day40/api/admin`, with a policy that allows only the admin's email. Then put the team domain (`<team>.cloudflareaccess.com`) and the application's audience tag in those two vars and merge. Neither is a secret.

## Commands

- `pnpm test` and `pnpm typecheck` across the workspace.
- `pnpm dev`: the pages at http://localhost:8787/day40/. `pnpm dev:api`: the API at http://localhost:8788/day40/api/. The pages call `/day40/api` on their own origin, so put a proxy in front of both to click through locally.
- Locally, copy `workers/api/.dev.vars.example` to `.dev.vars`: `DEV_ADMIN=1` skips the Access check, and generating needs an `ANTHROPIC_API_KEY`. Apply the schema with `pnpm --filter api wrangler d1 migrations apply day40 --local`.
- Run wrangler as `pnpm --filter <package> wrangler <args>`, never `npx wrangler`.

## CI and CD

`.github/workflows/ci.yml` runs on every PR and every push to `main`. `check` typechecks, tests, dry-runs both Workers and comments a preview link for the pages (preview pages can't reach the API). Pushes to `main` apply D1 migrations and deploy the API first, with `ANTHROPIC_API_KEY` from the organisation secret, then the pages. `main` requires `check`, so changes go through PRs with auto-merge.

## The problem

Lawrence runs a sci-fi website and wants a crossword game for its members, starting with Stargate SG-1: pick a topic, an AI writes the puzzle, an admin fixes anything wrong, then publishes it.

## What we're building

Two people use it. The admin (Lawrence, behind Cloudflare Access) generates a draft crossword from a topic, edits the clues and answers, and publishes. Members play the latest published puzzle on a phone.

## Decided

- Admin only behind Cloudflare Access, no member accounts. Members play from a public page.
- Facts come from Wikipedia text, never the model's memory, and every clue is checked twice before the admin sees it.
- Served at `build40for40.com/day40/` for now. A `build40for40.com/crossword` address needs a route or redirect in `site`.

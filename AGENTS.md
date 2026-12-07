# Day 40

A side build started in spare time on Day 26 (Monday 7 December 2026), parked as `day40`. Not a scheduled build day, so there is no Superthread board.

- **Form factor:** web app plus Worker API.
- **Live at:** https://build40for40.com/day40/.
- **Licence:** MIT (`LICENSE`).

Shared 40 for 40 context, services and rules live in `../AGENTS.md`.

## Layout

A pnpm workspace, so the day can add artifacts without restructuring.

- `apps/landing`: the landing page. Plain HTML in `public/day40/`, served as static assets by a Cloudflare Worker named `day40`. The folder is named after the URL path so the files match it.
- `apps/`, `workers/` and `packages/`: where the day's other apps, Workers and shared code go.

`pnpm-workspace.yaml` lists the packages, the only lockfile is the root `pnpm-lock.yaml`, and the pnpm version is pinned in the root `package.json`. Run `pnpm install` from the root and `pnpm --filter <package> add <dep>` to add a dependency. Never npm or yarn, and never a `package-lock.json`. A new dependency with an install script needs an entry under `allowBuilds` in `pnpm-workspace.yaml`.

## Commands

- `pnpm dev`: the landing page at http://localhost:8787/day40/.
- `pnpm run deploy`: deploy the landing page as the `40for40` wrangler profile. CI does this on every push to `main`.
- Run wrangler as `pnpm --filter landing wrangler <args>`, never `npx wrangler`.

## CI and CD

`.github/workflows/ci.yml` runs on every PR and every push to `main`. PRs get a preview link in a comment once the Worker exists, which is after the first deploy. Pushes to `main` deploy the landing page. Deploys use the `CLOUDFLARE_API_TOKEN` organisation secret.

## The problem

Lawrence runs a sci-fi website and wants a crossword game for its members, starting with Stargate SG-1: pick a topic, an AI writes the puzzle, an admin fixes anything wrong, then publishes it.

## What we're building

Two people use it. The admin (Lawrence, behind Cloudflare Access) generates a draft crossword from a topic, edits the clues and answers, and publishes. Members play the latest published puzzle on a phone.

## Decided

Don't record architecture, design or tech choices here until the team has made them.

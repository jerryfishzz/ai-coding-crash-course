# Repository Guidelines

## Project Structure & Module Organization

- `app/routes/` contains React Router pages, loaders, and actions; register routes in `app/routes.ts`.
- `app/services/` holds domain logic; `app/db/` defines the Drizzle schema and SQLite connection.
- `app/components/` contains React components, including shared UI in `ui/`; `app/lib/` holds utilities.
- `drizzle/` stores migrations; `scripts/` contains seed tooling; `app/test/` provides test helpers.
- `public/` contains served assets. `lessons/`, `reference/`, and `learning-records/` contain learning material; `assets/` supports lesson pages.
- `request-logger/` is separate agent-request inspection tooling with its own tests and documentation.

## Build, Test, and Development Commands

Use Node.js 22+ and run commands from the repository root:

- `npm ci` — install locked dependencies.
- `npm run db:migrate` — apply pending migrations to `data.db`.
- `npm run db:seed` — recreate the database and insert demo data, replacing existing local data.
- `npm run dev` — start development at `http://localhost:5173`.
- `npm run build` / `npm start` — build and serve production output.
- `npm run typecheck` — generate route types and check TypeScript.
- `npm test` / `npm run test:watch` — run Vitest once or interactively.

## Coding Style & Naming Conventions

Use strict TypeScript and `~/` imports for `app/`. Follow `.prettierrc`: two-space indentation, double quotes, semicolons, and an 80-column target. Check changed files with `npx prettier --check <files>`.

Use PascalCase component exports, kebab-case component filenames, and camelCase service filenames such as `courseService.ts`. Follow existing route filenames, including `$slug` and `$courseId` parameters.

## Testing Guidelines

Colocate Vitest tests as `*.test.ts` or `*.test.tsx`. Run a focused suite with `npm test -- app/services/courseService.test.ts`.

Database tests use `createTestDb()` and `seedBaseData()` from `app/test/setup.ts`, with an isolated, migrated in-memory SQLite database. Follow existing `~/db` mocking patterns. DOM tests opt into jsdom using `// @vitest-environment jsdom`. Cover changed behavior, authorization failures, and database constraints; no numeric coverage threshold is configured.

## Commit & Pull Request Guidelines

History mixes imperative subjects with `feat:`, `fix:`, and `chore:` prefixes; prefer these prefixes with an optional scope such as `fix(request-logger): ...`. Keep commits focused.

PRs should explain the change and motivation, link relevant issues, report validation, and include screenshots for visible UI changes.

## Agent & Configuration Notes

Before schema, migration, or seed edits—or troubleshooting migration/seeding failures—read [database-migrations](.agents/skills/database-migrations/SKILL.md). Before changing request-logger tooling, read [its guide](request-logger/CLAUDE.md).

Keep `.env`, local SQLite files, and captured request logs out of commits.

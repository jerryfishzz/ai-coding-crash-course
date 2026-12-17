# Tools

## Commands

- `npx drizzle-kit studio`

  Open Drizzle Studio web application

- `npx skills@latest add mattpocock/skills`

  Install or update the specified skills package

  Latest 1.11.0. Source: <https://www.aihero.dev/skills>

- `npx skills update -g`

  Update all globally installed skills packages to their latest versions

## Codex Context window customization

`~/.codex/config.toml`

In the first section before the project name line, add:

`model_context_window = 1050000`

## Migration Steps

1. Update `app/db/schema.ts`
2. Run `npm run db:generate`
3. Inspect the generated SQL in `drizzle/`
4. Run `npm run db:migrate`

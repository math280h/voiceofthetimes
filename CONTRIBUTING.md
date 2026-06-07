# Contributing to Voice of The Times

Thanks for your interest in contributing! This is a small Discord bot, and
contributions of all sizes are welcome: bug reports, documentation fixes, and
features alike.

## Getting started

1. Fork and clone the repository.
2. Install dependencies: `bun install`
3. Copy `.env.example` to `.env` and fill in your own Discord bot credentials
   (see the [README](README.md#setup) for how to obtain them).
4. Start the database: `docker compose up -d`
5. Run the bot in watch mode: `bun run dev`

You'll need your own test Discord server and bot application. Never commit a
real bot token; `.env` is gitignored for this reason.

## Before opening a pull request

Please make sure the following all pass locally:

```bash
bun run typecheck   # TypeScript type checking
bun run lint        # Biome lint
bun run format      # Biome formatting (use format:fix to apply)
bun test            # Unit tests
```

If you change behaviour in the side-effect-free helpers (`channels.ts`,
`categories.ts`, `logFormat.ts`), please add or update the matching
`*.test.ts` file.

## Guidelines

- Keep changes focused; one logical change per pull request.
- Match the surrounding code style; Biome enforces formatting.
- Update the `README.md` if you change configuration options or commands.
- Be kind. See our [Code of Conduct](CODE_OF_CONDUCT.md).

## Reporting bugs

Open an issue describing what you expected, what happened, and the steps to
reproduce it. Include relevant log output (with any tokens or IDs redacted).

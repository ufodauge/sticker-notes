<!--VITE PLUS START-->

# Using Vite+, the Unified Toolchain for the Web

This project is using Vite+, a unified toolchain built on top of Vite, Rolldown, Vitest, tsdown, Oxlint, Oxfmt, and Vite Task. Vite+ wraps runtime management, package management, and frontend tooling in a single global CLI called `vp`. Vite+ is distinct from Vite, but it invokes Vite through `vp dev` and `vp build`.

## Vite+ Workflow

`vp` is a global binary that handles the full development lifecycle. Run `vp help` to print a list of commands and `vp <command> --help` for information about a specific command.

### Start

- create - Create a new project from a template
- migrate - Migrate an existing project to Vite+
- config - Configure hooks and agent integration
- staged - Run linters on staged files
- install (`i`) - Install dependencies
- env - Manage Node.js versions

### Develop

- dev - Run the development server
- check - Run format, lint, and TypeScript type checks
- lint - Lint code
- fmt - Format code
- test - Run tests

### Execute

- run - Run monorepo tasks
- exec - Execute a command from local `node_modules/.bin`
- dlx - Execute a package binary without installing it as a dependency
- cache - Manage the task cache

### Build

- build - Build for production
- pack - Build libraries
- preview - Preview production build

### Manage Dependencies

Vite+ automatically detects and wraps the underlying package manager such as pnpm, npm, or Yarn through the `packageManager` field in `package.json` or package manager-specific lockfiles.

- add - Add packages to dependencies
- remove (`rm`, `un`, `uninstall`) - Remove packages from dependencies
- update (`up`) - Update packages to latest versions
- dedupe - Deduplicate dependencies
- outdated - Check for outdated packages
- list (`ls`) - List installed packages
- why (`explain`) - Show why a package is installed
- info (`view`, `show`) - View package information from the registry
- link (`ln`) / unlink - Manage local package links
- pm - Forward a command to the package manager

### Maintain

- upgrade - Update `vp` itself to the latest version

These commands map to their corresponding tools. For example, `vp dev --port 3000` runs Vite's dev server and works the same as Vite. `vp test` runs JavaScript tests through the bundled Vitest. The version of all tools can be checked using `vp --version`. This is useful when researching documentation, features, and bugs.

## Common Pitfalls

- **Using the package manager directly:** Do not use pnpm, npm, or Yarn directly. Vite+ can handle all package manager operations.
- **Always use Vite commands to run tools:** Don't attempt to run `vp vitest` or `vp oxlint`. They do not exist. Use `vp test` and `vp lint` instead.
- **Running scripts:** Vite+ commands take precedence over `package.json` scripts. If there is a `test` script defined in `scripts` that conflicts with the built-in `vp test` command, run it using `vp run test`.
- **Do not install Vitest, Oxlint, Oxfmt, or tsdown directly:** Vite+ wraps these tools. They must not be installed directly. You cannot upgrade these tools by installing their latest versions. Always use Vite+ commands.
- **Use Vite+ wrappers for one-off binaries:** Use `vp dlx` instead of package-manager-specific `dlx`/`npx` commands.
- **Import JavaScript modules from `vite-plus`:** Instead of importing from `vite` or `vitest`, all modules should be imported from the project's `vite-plus` dependency. For example, `import { defineConfig } from 'vite-plus';` or `import { expect, test, vi } from 'vite-plus/test';`. You must not install `vitest` to import test utilities.
- **Type-Aware Linting:** There is no need to install `oxlint-tsgolint`, `vp lint --type-aware` works out of the box.

## Review Checklist for Agents

- [ ] Run `vp install` after pulling remote changes and before getting started.
- [ ] Run `vp check` and `vp test` to validate changes.
<!--VITE PLUS END-->

# Project notes

- Git hooks are config-based (Git 2.54+): enable once per clone with `git config set --local include.path ../.githooks/hooks.gitconfig`. pre-commit runs `vp check`; pre-push runs `vp run verify` and the full e2e (2 workers: WebKit times out under heavier load). Do not bypass them. CI runs the checks and unit tests only (e2e timing was not stable there); the e2e gate is the pre-push hook.

- When a decision changes how the app looks or behaves, update in the same commit the documents that describe it: the UI conventions skill, `docs/m0-decisions.md` (mark the row "のちに変更"), the ideas docs, `docs/progress.md`. A retired feature goes into `RETIRED` in `tools/docs-drift.test.ts`; docs may then name it only on a line saying it was removed.
- What happens in the album goes through one stream: emit an `AppEvent` (`src/core/events.ts`) on `events` (`src/data/events.ts`) where the thing is done, never infer it from store changes. Guided sequences (the tutorials, an exchange) are data in `src/core/flows.ts`; reactions to events live in `src/ui/app/reactions.ts` or the flow's own store. The debug build's flow view (debug menu → 流れを見る) draws them live.
- Spec and milestones: `docs/plan.md`. Decisions: `docs/m0-decisions.md`. Status and remaining device checks: `docs/progress.md`. What is left to improve: `docs/improvements.md`; the code refactor in progress: `docs/refactor-plan.md`.
- The default scene is the 3D desk (`src/ui/room/`, `docs/room-3d.md`); the flat 2D desk is the fallback (`?flat`, no WebGL, slow devices). Model and texture files: `public/room/` with `docs/room-assets.md` (regenerate with `vp run gen:room`).
- Work in a git worktree (subagents): set `E2E_PORT` to a free port (another checkout may hold 4173), and run only the specs you touch with one worker while others run e2e. A Windows checkout may come out CRLF while `vp check` wants LF: `vp check --fix` and commit only real changes.
- UI work: load the `ui-conventions` skill (`.claude/skills/ui-conventions/SKILL.md`) first.
- `src/core` is pure (no DOM / browser storage; enforced by lint). `src/data` wraps browser APIs. `src/ui` is React, in folders by role: `app/` (the shell both desks share, the desk choice, the toolbar, overlays, reactions), `shared/` (leaf pieces: Dialog, StickerView, messages, `createStore`, the clock), `album/`, `things/` (pocket, drawer), `desk2d/` (the flat desk), `room/` (the 3D desk), `dialogs/`, `tutorial/`, `effects/`, `debug/`.
- No effect-fired async: Suspense (`use`), browser events (`data/inbox.ts`), ref-callback cleanup, AbortController. `useEffect` only inside `src/ui/effects/` with a cleanup (custom rules in `lint/plugin.js`).
- `test/vectors/payload-v1.json` is part of payload v1: never change it. Palette contents (`src/core/palette-data.ts`) may change while the app is unpublished; once announced, the contents of each ID are frozen (new IDs only, 32-ID cap).
- The frame-time measurements (`e2e/scale.spec.ts`) run in their own projects (`chromium-perf`, `webkit-perf`), in a Playwright process of their own before the rest (the pre-push hook), one at a time: after minutes of e2e (and beside the room's software-drawn WebGL tests) they measured the machine's load, not the app.
- Verify: `vp run verify` (= `vp check` + `tsc -b --runExternalCode` + React Compiler bail-out check + `vp test run`); E2E: `vp run test:e2e`.
- CSS Modules are typed by the local TS content mapper `tools/css-modules-content-mapper` (no generated .d.ts). Editors must allow external code for it (TS 7 `runExternalCode`).
- The debug menu exists only in the dev server and in builds made with `VITE_DEBUG=1` (the e2e build sets it). Gate debug code on the build-time constant `__DEBUG__` (a Vite `define` in `vite.config.ts`, typed in `src/env.d.ts`), not on `import.meta.env`: it is a literal in every module, so a plain `vp build` (the deploy) leaves the debug code, its lazy chunks and its words out. Keep debug-only words in `debugText`, not `t`.

# Pomodoro Timer

A free, open-source macOS Pomodoro timer whose session end and break feel like a calm ritual.
Electron + React + TypeScript. Architecture and conventions: `docs/architecture-map.md`; decisions:
`docs/adr/`; plan: `docs/roadmap.md`.

## Commands

- `npm run dev` — run the app with hot reload
- `npm run build` — bundle main, preload and renderer into `out/`
- `npm test` — Vitest unit tests (node project for `src/shared` + `src/main`, jsdom project for the renderer)
- `npm run test:e2e` — build, then the Playwright `_electron` boot smoke test in `e2e/`
- `npm run lint` · `npm run typecheck` (`tsc --noEmit`, node + web configs) · `npm run format`
- `npm run dist:mac` — unsigned macOS `.dmg` into `dist/`

Inside VS Code (or any Electron-based host) `ELECTRON_RUN_AS_NODE=1` may be set in the shell; unset
it before launching the app by hand. The e2e test strips it itself.

## Process boundary

- `src/shared/` — pure TypeScript: no Electron, DOM, React or `node:` imports (enforced by ESLint).
- `src/main/` — owns the timer, windows, notifications and persistence.
- `src/preload/` — builds `window.api` from the IPC contract; no business logic. Emitted as
  CommonJS (`index.cjs`) because the renderer is sandboxed.
- `src/renderer/` — React UI; `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
  Reaches the system only through `window.api`.

## Timer truth

The timer state lives in main (ADR-0002). Remaining time is derived from stored timestamps
(`startedAt`, `pausedAt`, duration), never from counting ticks. The rules live in
`src/shared/timer.ts` (created by the Focus timer core step), unit-tested with fake timers; the
renderer only displays the state main broadcasts on `timer:state`.

## Session-end ritual

- The ritual rules are pure and live in `src/shared/ritual.ts`, separate from the timer rules.
- `src/main/ritual-controller.ts` holds the ritual state and runs its effects;
  `src/main/ritual-windows.ts` owns its two windows (ADR-0004).
- The ritual windows load the one renderer bundle with `?view=invitation` or `?view=sunset`;
  `src/renderer/src/Root.tsx` picks the screen.

## IPC contract

- Every renderer → main call is declared once in `InvokeContract` in `src/shared/ipc.ts`, with its
  channel in `invokeChannels`. Never hand-write a channel string anywhere else.
- Main registers handlers only in `src/main/ipc.ts`. Handlers return values; the registrar wraps
  them in `Result` (`src/shared/result.ts`) and turns unexpected throws into `{ ok: false, error }`
  after logging.
- Add the method to the `api` object in `src/preload/index.ts`; `Api` keeps it type-checked.
- `src/shared` domain functions return results for expected failures instead of throwing.

## Scoped rules

- Persistence: main owns all saved data, only through `src/main/store.ts`. Read
  `.claude/rules/persistence.md` before adding any.
- UI: design values come from `tokens.css`. Details: `.claude/rules/ui-styling.md`.

## Tests

Vitest, `*.test.ts(x)` next to the subject. Renderer components use Testing Library on jsdom.
Store tests use a real temp directory.

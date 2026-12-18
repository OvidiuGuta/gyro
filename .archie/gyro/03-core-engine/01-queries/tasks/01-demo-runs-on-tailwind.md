# 01 — Demo runs on Tailwind

**Epic:** 3.1
**Status:** done
**Label:** ready-for-agent
**Blocked by:** None — can start immediately
**Integration:** deferred to #9
**Builds:** Dependencies: Tailwind (latest stable) for the demo's styling, with no component library (ADR-0006).

**Demoable outcome:** The demo is styled with Tailwind utility classes, in dark mode, and still lists the tasks it lists today.

- [x] The demo renders with Tailwind styles applied, on a dark background.
- [x] The demo still lists the seed tasks, and the existing e2e spec still passes.
- [x] Tailwind does not appear in the built `ng-gyro` package or its dependencies.
- [x] Lint, typecheck, tests, build and size all pass.

## Proof

_Built on:_ 06f2e7f

- The demo renders with Tailwind styles applied, on a dark background — diff: `projects/demo/src/styles.css:2` imports Tailwind scanning the demo's sources, `projects/demo/src/index.html:10` sets `bg-zinc-950` · app: opened `/` → dark zinc page, violet title, amber/emerald open and done counters, coloured status dots.
- The demo still lists the seed tasks, and the existing e2e spec still passes — test: `projects/demo/src/app/app.spec.ts` › `lists the titles of the tasks served by GET /api/tasks`, passing; `e2e/tasks.spec.ts`, passing unchanged · app: `/` lists the three seed tasks.
- Tailwind does not appear in the built `ng-gyro` package or its dependencies — diff: `projects/demo/.postcssrc.json` lives in the demo's folder, which the library builder never reads; `grep -ril tailwind dist/ng-gyro` finds nothing and its peers are only `@angular/core` and `@angular/common`. not driven: a build artefact, nothing on screen.
- Lint, typecheck, tests, build and size all pass — gates: `pnpm lint`, `typecheck`, `test`, `build`, `size` (193 B core), `e2e`, all green.

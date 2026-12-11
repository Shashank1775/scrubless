# AI-Powered Workflow Story

Scrubless was built by a small team of coding agents working in parallel, each owning its own files, with JetBrains tools as the place to run, inspect and verify their work. This is the draft write-up for the bonus prize. Every `TODO(you)` needs your own screenshot, step or number. Keep only what actually happened.

## The team

| Role | What it did | Where it ran |
|---|---|---|
| Lead (architect) | Read the data cheaply (first and last envelopes of a few feeds, the meta CSVs), wrote the shared contracts (`pipeline/contracts.py`, `web/src/data/types.ts`), the one `evidence()` implementation with its test, the design tokens and the file-ownership map in ARCHITECTURE.md | TODO(you): Air session, terminal or other surface |
| Builder A: pipeline | Streaming ingest (stdlib zstd, 4 workers), the DuckDB load, the JSON export with its built-in checks, `sql/checks.sql`, the PyCharm and DataGrip configurations | TODO(you) |
| Builder B: map and reel | The data-drawn floorplan, heat layer, freehand lasso, and the 2D reel with onion skin | TODO(you) |
| Builder C: scout board | Filters, ranked tendency rows, anti-strat templates, self-scout, the app shell | TODO(you) |
| Integrator | Ran the full demo path in a browser, fixed integration problems once at the root, wrote README, SETUP and this draft | TODO(you) |

## How the work was split

1. **Contracts first.** The lead froze the export schema in two mirrored files (Python TypedDicts and TypeScript types) before any builder started. Contract changes had to be additive and made in both files.
2. **Disjoint ownership.** Each builder owned a set of files (table in ARCHITECTURE.md). Three builders worked at the same time without merge conflicts, and the builder reports listed every cross-team request instead of editing someone else's file.
3. **One implementation of every rule.** Every k/n, Wilson interval and baseline in the UI goes through `evidence()`, and every event filter through `inScope()`. The board and the lasso can't disagree about a number.
4. **Milestones for parallelism.** The pipeline builder shipped a small export first (the featured teams' series, ingested in seconds) so the web builders worked on real data from the start, then ran the full corpus in the background.

## Guardrails we gave the agents

- **Data license.** The data is read by path (`STL_DATA_DIR`), all derived output goes to gitignored folders, nothing is uploaded, committed or published, and the README's `git ls-files` check guards every push. TODO(you): screenshot of the check printing nothing.
- **AI tools and training (license 4(c)).** TODO(you): screenshots showing model training turned off in Claude and in any JetBrains AI tool you used.
- **Shared machine.** At most 4 worker processes, streaming only, never decompressing the corpus to disk.
- **"Ponytail" coding rules.** Smallest code that fully works, no speculative options, one implementation per rule, tests only where logic is risky (Wilson interval, point-in-polygon, round and side reconstruction, track sampling, ranking).

## What the integrator caught

These are the kind of cross-team problems a single agent would not see in its own files:

- **License risk in the build.** `vite build` copied the whole local export (hundreds of MB of derived data) into `dist/`. Fixed in `web/vite.config.ts`: the build copies the data only when it is the judge excerpt.
- **Duplicated presentation rules.** Date formatting, the evidence-grade mark and the keyboard-hint style each had two or three versions across builders. Each now has one implementation (`lib/format.ts`, `GradeMark`, one `kbd` rule in `theme.css`).
- **Layout clash.** On phones, the app shell fixed the map's height shorter than the map needed. The map section now sizes itself.
- **A suspicious number, checked.** One league baseline looked too high (a Viper wall cast from the same spot in almost every round). One query against the pipeline's DuckDB file (the same file the DataGrip data source opens) showed a real buy-phase setup cast from one fixed position, not a bug.

## JetBrains in the loop

- TODO(you): **JetBrains Air.** The agent sessions view with the parallel sessions (screenshot), and which agent ran where (Claude Code, Junie if used).
- TODO(you): **PyCharm.** The `Pipeline: ingest` and `Pipeline: export` run configurations with their printed summaries (screenshot).
- TODO(you): **DataGrip.** The `scrubless.duckdb` data source and `sql/checks.sql` results: the integrity gate (games whose rebuilt score differs from the official one) returning no rows, events per kind, Op holders per team (screenshot).
- TODO(you): **WebStorm.** `Web: test` (Vitest) passing, and `Web: dev` serving the app (screenshot).

## Numbers worth quoting

- Full ingest: 494 s wall time on 4 workers. The featured-team milestone (22 series) took 8 s.
- Full export: 34–43 s at 645 MB peak memory; about 313 MB of JSON locally, against about 3.3 MB for the judge excerpt.
- Tests: 1 pipeline test (a synthetic two-round feed covering the side swap, a supplement join, a reversed kill, a plant and the score check) and 8 web tests.
- TODO(you): series, games passing the integrity gate, rounds and events per kind, from the summary `ingest.py` prints.
- TODO(you): agent wall-clock time against your own hands-on time.

## What we would do differently

Draft; edit to taste:

- Positions in the feed are event-driven snapshots, not movement samples, so the reel interpolates between updates and dims stale dots. A movement feed would make the reel exact.
- Operator holders are read at freeze end; players who pick up an Op mid-round are not counted.
- The judge excerpt holds only the featured teams' games, so an opponent scouted there has a single map behind each number. Local full mode has every team's games.
- TODO(you)

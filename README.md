# Scrubless

VALORANT scouting where every number opens its own film.

A coach picks an opponent, a map and a side. Scrubless ranks that team's habits: where they place utility, who holds the Operator and where, where the first fight happens. Each habit comes with k of n rounds, a 90% Wilson interval, the league rate for the same question, and an evidence grade. Press Play and you watch exactly those rounds, back to back, as 2D replays.

The map works the same way. Draw around any spot on the data-drawn floorplan, pick an event type (placed utility, smokes, flashes, recon, Op position, Op kills and deaths, first contact, plants, kills, deaths), and the count updates with its interval and league rate. Play shows those rounds. Turn on Self-scout to see the same board for Cloud9 or Cloud9 GC: what opponents will find on us.

Built for the Sky's The Limit 2026 Cloud9 x JetBrains hackathon, Category 1 (VALORANT and Game Changers tactical scouting). It covers both featured blueprints: utility placement and ability analysis, and the Operator tendency profiler.

## What a coach sees

- **Scout board.** Ranked tendency rows, placed utility first. Every row shows k/n, a strip with the 90% interval and the league tick, a grade (solid, fair, thin), the maps and date range behind it, and one anti-strat line from fixed templates (no generated text). The Operator row adds the main holder, the setup area per round-time window, and the median time of the first Op kill.
- **Filters.** Team, map, side, player, agent, patch and round time (0–20 s, 20–40 s, 40 s+).
- **Map.** A floorplan drawn from where players actually stood, a heat layer for the picked event type, and a freehand lasso. The selected row's events are drawn in yellow.
- **Reel.** Players as dots with trails, casts, kills and plants as glyphs, the in-game round clock, a rail of the clips. Keys: Space play/pause, ←/→ clip, ↑/↓ speed, O onion skin (all clips at once, aligned on the moment that counted), Esc close.

Positions come from game events, not continuous tracking, so the reel dims a dot when its last update is more than 2 s old and labels 1 Hz sources.

## How it uses JetBrains tools

- **PyCharm** runs the pipeline from shared run configurations in `.idea/runConfigurations/`: `Pipeline: ingest`, `Pipeline: export`, `Pipeline: export (judge)`, `Pipeline: tests`. They are shell configs running `uv`, so they work on any machine with `uv` on the PATH.
- **DataGrip** opens the pipeline's DuckDB file through the shared data source in `.idea/dataSources.xml` (`.derived/scrubless.duckdb`, no credentials). `sql/checks.sql` holds the integrity gate (games whose rebuilt round wins differ from the official score), events per kind, Op holders per team and side, track sample gaps, and the exported Op positions.
- **WebStorm** runs `Web: dev` (Vite) and `Web: test` (Vitest).
- **Coding agents** built the project as a team with disjoint file ownership. [AI_SHOWCASE.md](AI_SHOWCASE.md) describes the workflow and where JetBrains Air fits in.

## Architecture

```
GRID data clone (read-only, STL_DATA_DIR)
  │  val/series.csv, meta/games.csv: pick series, keep session_valid games
  │  val/events_<id>_grid.jsonl.zst: streamed line by line (stdlib compression.zstd)
  │  val-ability-supplements/<id>.jsonl.zst: cast 3D position and aim
  ▼
pipeline/ingest.py      4 worker processes, one series per task, one cached CSV per series and table
  ▼
.derived/scrubless.duckdb   games, players, rounds, events, tracks, op_holders (+ op_hold view)
  ▼
pipeline/export.py      callout areas, floor raster, per-round tracks; checks every export rule
  ▼
web/public/data/        index.json, maps/<map>/{map.json, events.json, tracks/<game>.json}
  ▼
web/ (React + Vite + TypeScript, fully static; every query runs in the browser)
```

- Every k/n, interval and baseline in the UI comes from one function, `evidence()` in `web/src/lib/stats.ts`. Board rows and the lasso both call it. One filter function, `inScope()`, decides which events a scope allows.
- A game is exported only if the round wins rebuilt from its feed match the official score in `meta/games.csv`.
- Callout names come from valorant-api.com as plain text in game coordinates. No game art is used: the floorplan is drawn from player positions.

[ARCHITECTURE.md](ARCHITECTURE.md) has the export schema, the data findings and the file map.

## Run it

You need [`uv`](https://docs.astral.sh/uv/), Python 3.14 or newer (for the standard-library `compression.zstd`; `uv` installs it), Node 20 or newer, and a local clone of the hackathon's GRID data starter. By default the pipeline looks for it next to this repo:

```
devpost-sprint/
├── grid-data/stl-hackathon-2026-grid-starter/   the data clone (never inside this repo)
└── scrubless/                                    this repo
```

Anywhere else, point `STL_DATA_DIR` at it:

```bash
export STL_DATA_DIR=/path/to/stl-hackathon-2026-grid-starter
```

Then:

```bash
cd pipeline
uv sync
uv run python ingest.py       # every series with a valid game; about 8 min on 4 workers, cached per series
uv run python export.py       # full export into web/public/data (about 40 s, about 310 MB)
cd ../web
npm install
npm run dev                   # open the printed URL
```

`ingest.py` skips series it has already cached in `.derived/rows/`; delete that folder to rebuild from the feeds. `export.py --judge` writes only the featured teams' Lotus games instead (about 3 MB).

Checks:

```bash
cd pipeline && uv run python -m unittest
cd web && npx tsc -b && npm run lint && npm test
```

### Build for hosting

`npm run build` copies `web/public/data` into `dist/` only when that folder holds the judge excerpt (`export.py --judge`). A full export never reaches `dist/`, so a build made after a full export contains the app and no data. To build the hosted demo, run `uv run python export.py --judge` first, then `npm run build`. Run `export.py` again afterwards to get the full data back for local use.

## Data license

Match data is by GRID and Cloud9, used under the hackathon's data license: only to build, demo and have this project judged, during the hackathon. This repo contains no data. The pipeline reads the clone by path, and everything it derives (`.derived/`, `web/public/data/`, `dist/`) is gitignored. Before every push, check:

```bash
git ls-files | grep -Ei '\.(zst|jsonl|parquet|sqlite|duckdb|csv)$|stl-hackathon-2026-grid-starter|public/data|\.derived'   # must print nothing
```

Not endorsed by Riot Games. VALORANT is a trademark of Riot Games, Inc. Team and map names appear as plain text only.

The code is MIT licensed ([LICENSE](LICENSE)). The MIT license does not cover the data.

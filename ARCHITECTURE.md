# Scrubless architecture

Every scouting number opens its own film. A coach picks an opponent, map and side and gets ranked tendency cards, each with k of n rounds, a 90% Wilson interval, a league baseline and an evidence grade. Lasso any spot on a data-drawn floorplan to count an event type there, then play exactly those rounds as back-to-back 2D replays.

## Components

```
GRID clone (read-only, ../grid-data/stl-hackathon-2026-grid-starter, env STL_DATA_DIR)
  val/series.csv, meta/games.csv  ── pick series, valid games, scores
  val/events_<sid>_grid.jsonl.zst ── stream line by line (compression.zstd)
  val-ability-supplements/<sid>.jsonl.zst ── cast 3D position + aim, joined on grid_event_id
        │
        ▼
pipeline/ingest.py   Pool(4), one series per task, pure rows_from_feed() per feed
        │  .derived/rows/<table>/<sid>.csv   (per-series cache; delete to rebuild)
        ▼
.derived/scrubless.duckdb   games, players, rounds, events, tracks, op_holders  (DataGrip)
        │
pipeline/export.py [--judge]   op_hold samples, callout areas, floor raster, JSON
        │  valorant-api.com/v1/maps -> .derived/valorant-api-maps.json (callout names only, no art)
        ▼
web/public/data/   index.json, maps/<map>/{map.json, events.json, tracks/<gameId>.json}
        │
        ▼
web/ (React 19 + Vite 6 + TS, fully static; every query runs in the browser)
  App shell + filters + tendency cards  ──onPlay(clips)──▶  Reel (2D replay, onion-skin)
  MapView: floorplan + heat + lasso ─────onPlay(clips)──▶
  lib/stats.evidence() is the only k/n + Wilson + baseline implementation; cards and lasso both call it.
  lib/stats.inScope() is the only event-level filter (team, side, player, agent, patch, time); heat layers use it too.
```

Everything under `.derived/` and `web/public/data/` is derived GRID data: gitignored, never committed, never uploaded.

## Data findings (inspected Dec 11 2026; clone EXIT 0, 2.6 GB)

- 857 VAL series, 2,081 games (1,983 with `session_valid=True`), 160 VAL teams. Maps by games: haven 419, lotus 338, split 233, ascent 190, pearl 182, bind 140, sunset 140, icebox 119, fracture 94, corrode 86, breeze 81, abyss 56, summit 3.
- Featured teams: **Cloud9** (team 79, VCT Americas 2025, 45 games; lotus 13, haven 8; opponents NRG 8, G2 7, Sentinels 7, MIBR 6, Leviatan 5) and **Cloud9 GC** (team 3429, GC NA Split 2 2026, 9 series / 21 games; lotus 7, haven 4; opponents :3, SEN Otters, HIMMERS 3 each). Lotus is the demo map: most-played by both teams and 330 valid games league-wide.
- Envelope `{id, correlationId, occurredAt, seriesId, sequenceNumber, events[]}`. A 3-map series is ~5k envelopes, ~1 MB compressed, parses in ~3.7 s with stdlib json. The full corpus ingested in 494 s on 4 workers.
- **No movement events.** Every event's `seriesState` (partial or full) lists all 10 players with `position {x, y}` (cm, same frame as `map.bounds`). Tracks are therefore event-driven snapshots: live-round gaps p50 0.35 s, p90 4.1 s, p99 16.6 s (GC 2026); p90 3.5 s, p99 11.9 s (VCT 2025). We keep at most 2 Hz and the reel dims a dot when its nearest sample is more than 2 s away.
- Round lifecycle: `game-started-round` (target id `round-N`, buy phase starts, full state) -> `round-ended-freezetime` (live start, full state with every player's `inventory.items[].id`, `character.id`, team `side`) -> `player-completed-plantBomb` (full) -> `team-won-round` (actor = winning team, `actor.stateDelta.round.winType`) -> `game-ended-round` (full). Clock `game.clock.currentSeconds` counts down: 30 buy, 100 round, 45 after plant. Our `t` = seconds since freeze end; negative = buy phase.
- Casts: `player-used-ability`, `target.id` = ability id (e.g. `trapwire`), `actor.state.{teamId, side, game.position}`. GRID's 2D cast position lags; the supplement's `interpolated.position`/`view` is used when `quality` is `ok` or `missing_after`, the nearer frame for `gap_exceeded`, else GRID's position. Supplement quality corpus-wide: ok 1,498,686, gap_exceeded 17,853, missing_after 294. Frame spacing 200 ms (5 Hz) except VCT Americas 2025 at 1000 ms. `in_grid=false` casts (mostly buy-phase signatures) are skipped.
- Ability ids per agent (from supplements x rosters): Cypher trapwire/spycam/cyber-cage, Killjoy alarmbot/turret/nanoswarm, Chamber trademark/rendezvous/headhunter, Vyse shear/arc-rose/razorvine, Deadlock sonic-sensor/barrier-mesh/gravnet, Sova recon-bolt/owl-drone/shock-bolt, Fade haunt/prowler/seize, Omen dark-cover/paranoia/shrouded-step, Viper toxic-screen/poison-cloud/snake-bite, Astra nebula-dissipate (+ passive `stars`, ignored). Categories live in `pipeline/contracts.py` only.
- Kills: `player-killed-player`; killer weapon = the single key of `actor.stateDelta.game.weaponKills` (`operator`, `vandal`, ...). Both players' positions are on `actor/target.state.game.position`. Damage (`player-damaged-player`) carries both positions too, which gives "first contact".
- Operator: no weapon pickups in the feed (only `spike` pickups/drops), so Op holders = players with `operator` in inventory at freeze end. Shortcut: mid-round Op pickups are ignored.
- Reversals: `-!` events carry `revertedEventId`; drop the reverted ids per series. Whole rolled-back games (`series-!started-game`) are absent from `meta/games.csv`, so joining on valid game ids removes them. VCT 2025 feeds have reversals (285 `player-!used-ability` in one series); the GC series inspected had none.
- valorant-api.com callouts are in GRID game coordinates for every map in the data (Lotus 28: "A Main", "C Mound", ...). All maps share the minimap convention screen right = +y, screen up = +x (`lib/geo.projection`).

## File map and ownership

| Path | Owner | What |
|---|---|---|
| `pipeline/contracts.py` | lead (frozen) | paths, DuckDB schema, kinds, ability categories, export TypedDicts |
| `web/src/data/types.ts`, `data/load.ts` | lead (frozen) | export types, `EVENT_TYPES`, fetch + decode + cache |
| `web/src/lib/{geo,stats,format}.ts` + `stats.test.ts` | lead (frozen) | projection, point-in-polygon, Wilson, grade, `evidence()`, labels, dates, plurals |
| `web/src/theme.css`, `web/src/main.tsx` | lead (frozen) | design tokens, fonts |
| `pipeline/ingest.py`, `export.py`, `test_ingest.py`, `pyproject.toml`, `sql/`, `.idea/` | builder A | pipeline + JetBrains evidence |
| `web/src/map/`, `web/src/reel/` | builder B | floorplan, heat, lasso, reel |
| `web/src/App.tsx`, `web/src/app.css`, `web/src/board/`, `web/index.html` | builder C | shell, filters, tendency cards, anti-strat |
| `web/vite.config.ts` | integrator | build; data copied to `dist/` only for the judge excerpt |
| `ARCHITECTURE.md`, `README.md`, `SETUP.md`, `AI_SHOWCASE.md`, `LICENSE` (MIT, code only) | lead / integrator | docs |

Contract changes: additive only, in both `contracts.py` and `types.ts`, reported by whoever makes them.

## Export schema (web/public/data/)

- `index.json` -> `DataIndex { mode: 'full'|'judge', generatedAt, featuredTeamIds, teams: {id: name}, maps: [{map, games, rounds}] }`
- `maps/<map>/map.json` -> `MapData { map, bounds, floor {cell, minX, minY, nx, ny, v[ix*ny+iy] 0..255}, callouts [{name, x, y}], games [GameInfo], rounds [RoundInfo] }`
  - `GameInfo { id, seriesId, date, event, patch, hz: 1|5, teams: [id, id], players: {id: {name, team, agent}} }`
  - `RoundInfo { g (game index), n, att, def, win, winType, plant, op: [player ids], len }`
- `maps/<map>/events.json` -> `[round index, t, kind, player, x, y, ability, weapon, op 0|1, area, aimX, aimY][]`, decoded once by `data/load.ts` into `GameEvent` (team, side and agent resolved).
- `maps/<map>/tracks/<gameId>.json` -> `{ "<n>": { t: [s], p: { playerId: [x0, y0, x1, y1, ...] } } }`, loaded per clip.

Kinds: `placeable, smoke, flash, recon` (cast origin), `kill` (killer), `death` (victim), `first_contact` (both players of the round's first enemy damage), `plant` (planter), `op_hold` (Op holder sampled every 5 s, 0 to 90 s, until death). `op` = kill with an Operator, or subject held one. The lasso picker is `EVENT_TYPES` in `types.ts`.

Judge build (`export.py --judge`): only `JUDGE_MAPS` games involving `FEATURED_TEAMS` (the license's "small excerpts reasonably necessary to demonstrate"). Baselines then cover featured matches only and the UI says so. It is never uploaded by this project. `web/vite.config.ts` copies `public/data` into `dist/` only when `index.json` says `judge`, so a build after a full export ships no data.

## Demo path

1. `cd pipeline && uv run python ingest.py && uv run python export.py`
2. `cd web && npm run dev`, open the app: Lotus, opponent = a Cloud9 GC opponent, side Defense.
3. Top card: a placed-utility habit with k/n, CI whisker vs league tick, grade; press Play to watch those rounds back to back.
4. Lasso a site entrance, pick "Op position" or "Placed utility": k of n vs league updates; Play reel; press O for onion-skin.
5. Toggle Self-scout: the same board for Cloud9 / Cloud9 GC ("what opponents will find on us").

## JetBrains evidence plan

- PyCharm: `.idea/runConfigurations` for ingest, export and pipeline tests (shell configs running `uv run`, portable across machines).
- DataGrip: `.idea/dataSources.xml` points a DuckDB data source at `$PROJECT_DIR$/.derived/scrubless.duckdb`; `sql/checks.sql` holds the integrity and sanity queries (integrity gate failures, events per kind, Op holders per round). Close the DataGrip connection while ingest rebuilds the file (DuckDB single-writer lock).
- WebStorm: run configs for `npm run dev` and `npm run test` (Vitest).
- `AI_SHOWCASE.md`: the agent-team workflow, with TODO markers for the user's own JetBrains Air screenshots and steps.

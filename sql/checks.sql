-- Scrubless integrity and sanity checks. Run in DataGrip against the 'scrubless.duckdb' data source
-- (.derived/scrubless.duckdb, built by pipeline/ingest.py). Close the connection before re-running ingest:
-- DuckDB allows one writer. The op_hold view is created by pipeline/export.py.

-- 1. Integrity gate failures: games whose rebuilt round wins differ from meta/games.csv scores (never exported).
SELECT g.series_id, g.game_id, g.map, g.event, g.team1_id, g.team2_id,
       count(r.n) AS rounds_kept,
       count(r.n) FILTER (r.win_team_id = g.team1_id) AS team1_wins,
       count(r.n) FILTER (r.win_team_id = g.team2_id) AS team2_wins
FROM games g LEFT JOIN rounds r USING (game_id)
WHERE NOT g.score_ok
GROUP BY ALL
ORDER BY g.event, g.series_id;

-- 2. Rounds per game vs scores, with the round-number range (gaps show dropped rounds).
SELECT g.game_id, g.map, g.score_ok, count(*) AS rounds, min(r.n) AS first_n, max(r.n) AS last_n,
       count(*) FILTER (r.win_team_id = g.team1_id) AS team1_wins,
       count(*) FILTER (r.win_team_id = g.team2_id) AS team2_wins,
       count(*) FILTER (r.plant) AS plants, round(avg(r.live_s), 1) AS avg_live_s
FROM games g JOIN rounds r USING (game_id)
GROUP BY ALL
ORDER BY g.score_ok, g.map;

-- 3. Events per kind per map (gate-passing games), with the share that carries a supplement aim.
SELECT g.map, e.kind, count(*) AS events, round(count(*) / count(DISTINCT (e.game_id, e.n)), 2) AS per_round,
       round(avg((e.aim_x IS NOT NULL)::INT), 2) AS with_aim, round(avg((e.t < 0)::INT), 2) AS buy_phase
FROM events e JOIN games g USING (game_id)
WHERE g.score_ok
GROUP BY ALL
ORDER BY g.map, events DESC;

-- 4. Operator holders per team-round at freeze end (Op buy rate per team and side).
SELECT g.map, p.team_id, CASE WHEN p.team_id = r.att_team_id THEN 'att' ELSE 'def' END AS side,
       count(DISTINCT (r.game_id, r.n)) AS team_rounds_with_op, count(*) AS holder_rounds
FROM op_holders o
JOIN rounds r USING (game_id, n)
JOIN players p USING (game_id, player_id)
JOIN games g USING (game_id)
WHERE g.score_ok
GROUP BY ALL
ORDER BY team_rounds_with_op DESC;

-- 5. Track samples per round and live-phase sample gaps (event-driven positions, thinned to <= 2 Hz).
WITH s AS (SELECT DISTINCT game_id, n, t FROM tracks),
     per_round AS (SELECT game_id, n, count(*) AS samples FROM s GROUP BY ALL),
     gaps AS (SELECT t - lag(t) OVER (PARTITION BY game_id, n ORDER BY t) AS gap FROM s QUALIFY t >= 0)
SELECT 'samples per round' AS metric, quantile_cont(samples, [0.1, 0.5, 0.9, 0.99]) AS p10_p50_p90_p99 FROM per_round
UNION ALL
SELECT 'live gap (s)', quantile_cont(gap, [0.1, 0.5, 0.9, 0.99]) FROM gaps WHERE gap IS NOT NULL;

-- 6. Op positions as exported (first sample per 5 s while alive), per map.
SELECT g.map, count(*) AS op_hold_samples, count(DISTINCT (o.game_id, o.n, o.player_id)) AS holder_rounds
FROM op_hold o JOIN games g USING (game_id)
WHERE g.score_ok
GROUP BY ALL
ORDER BY op_hold_samples DESC;

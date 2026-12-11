"""DuckDB -> web/public/data in the contract layout (contracts.py / web/src/data/types.ts). score_ok games only.

uv run python export.py [--judge]   # --judge: JUDGE_MAPS games involving FEATURED_TEAMS only (the license's small excerpt)
"""
import json
import math
import shutil
import sys
import urllib.request
from collections import Counter, defaultdict
from datetime import UTC, datetime
from itertools import groupby

import duckdb

from contracts import CALLOUTS_CACHE, CALLOUTS_URL, DB_PATH, FEATURED_TEAMS, FLOOR_CELL, JUDGE_MAPS, OP_HOLD_EVERY, OP_HOLD_UNTIL, WEB_DATA
from ingest import read_csv

# Operator holders' positions: their first track sample per OP_HOLD_EVERY bucket, 0..OP_HOLD_UNTIL s, before they die.
# Kept as a view in the DuckDB file so it can be inspected in DataGrip.
OP_HOLD_VIEW = f"""
CREATE OR REPLACE VIEW op_hold AS
SELECT game_id, n, t, player_id, x, y
FROM tracks
JOIN op_holders USING (game_id, n, player_id)
LEFT JOIN (SELECT game_id, n, player_id, min(t) AS died FROM events WHERE kind = 'death' GROUP BY ALL) d USING (game_id, n, player_id)
WHERE t BETWEEN 0 AND {OP_HOLD_UNTIL} AND (died IS NULL OR t < died)
QUALIFY row_number() OVER (PARTITION BY game_id, n, player_id, floor(t / {OP_HOLD_EVERY}) ORDER BY t) = 1
"""


def callouts():
    """{map: [Callout]} from valorant-api.com (plain-text names in game cm, no art), cached in .derived."""
    try:
        if not CALLOUTS_CACHE.exists():
            req = urllib.request.Request(CALLOUTS_URL, headers={'User-Agent': 'scrubless-pipeline'})
            CALLOUTS_CACHE.write_bytes(urllib.request.urlopen(req, timeout=20).read())
        maps = json.loads(CALLOUTS_CACHE.read_text())['data']
    except Exception as ex:
        print(f'WARNING: no callouts ({ex!r}); areas will be null', file=sys.stderr)
        return {}
    return {m['displayName'].lower(): [{'name': f"{c['superRegionName']} {c['regionName']}", 'x': c['location']['x'], 'y': c['location']['y']}
                                       for c in m.get('callouts') or []] for m in maps}


def write(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, separators=(',', ':')))
    return path.stat().st_size


def round_track(rows):
    """One round's (t, player, x, y) samples -> RoundTrack. A player absent from a sample keeps its previous (else next) position."""
    ts = sorted({r[0] for r in rows})
    col = {t: i for i, t in enumerate(ts)}
    p = defaultdict(lambda: [None] * len(ts))
    for t, pid, x, y in rows:
        p[pid][col[t]] = (int(x), int(y))
    for pid, a in p.items():
        last = next(v for v in a if v)
        for i, v in enumerate(a):
            last = a[i] = v or last
        p[pid] = [c for v in a for c in v]
    return {'t': [round(t, 1) for t in ts], 'p': dict(p)}


def export_map(db, m, cs):
    q = lambda sql: db.execute(sql, {'m': m}).fetchall()
    games = q('SELECT game_id, series_id, started_at, event, patch, hz, team1_id, team2_id, min_x, min_y, max_x, max_y '
              'FROM export_games WHERE map = $m ORDER BY started_at, game_id')
    gi = {g[0]: i for i, g in enumerate(games)}
    roster = defaultdict(dict)
    for gid, pid, name, team, agent in q('SELECT game_id, player_id, name, team_id, agent FROM players JOIN export_games USING (game_id) WHERE map = $m'):
        roster[gid][pid] = {'name': name, 'team': team, 'agent': agent}
    ops = defaultdict(list)
    for gid, n, pid in q('SELECT game_id, n, player_id FROM op_holders JOIN export_games USING (game_id) WHERE map = $m ORDER BY ALL'):
        ops[gid, n].append(pid)
    rounds = [{'g': gi[gid], 'n': n, 'att': att, 'def': de, 'win': win, 'winType': wt, 'plant': plant, 'op': ops[gid, n], 'len': round(ls, 1)}
              for gid, n, att, de, win, wt, plant, ls in q('SELECT game_id, n, att_team_id, def_team_id, win_team_id, win_type, plant, live_s '
                                                           'FROM rounds JOIN export_games USING (game_id) WHERE map = $m ORDER BY started_at, game_id, n')]
    ri = {(games[r['g']][0], r['n']): i for i, r in enumerate(rounds)}
    for r in rounds:
        g = games[r['g']]
        assert {r['att'], r['def']} == {g[6], g[7]}, f"round {g[0]}/{r['n']}: att/def are not the game's teams"

    near = lambda x, y: min(cs, key=lambda c: (c['x'] - x) ** 2 + (c['y'] - y) ** 2)['name'] if cs else None
    r2 = lambda v: None if v is None else round(v, 2)
    events = []
    for gid, n, t, kind, pid, x, y, ability, weapon, op, ax, ay in q(
            'SELECT game_id, n, t, kind, player_id, x, y, ability, weapon, op, aim_x, aim_y FROM events JOIN export_games USING (game_id) WHERE map = $m '
            "UNION ALL SELECT game_id, n, t, 'op_hold', player_id, x, y, NULL, NULL, true, NULL, NULL FROM op_hold JOIN export_games USING (game_id) WHERE map = $m"):
        assert pid in roster[gid], f'event player {pid} not in game {gid} players'
        events.append([ri[gid, n], round(t, 1), kind, pid, int(x), int(y), ability, weapon, int(op), near(x, y), r2(ax), r2(ay)])
    events.sort(key=lambda e: e[:2])

    b = {'minX': min(g[8] for g in games), 'minY': min(g[9] for g in games), 'maxX': max(g[10] for g in games), 'maxY': max(g[11] for g in games)}
    nx, ny = math.ceil((b['maxX'] - b['minX']) / FLOOR_CELL), math.ceil((b['maxY'] - b['minY']) / FLOOR_CELL)
    counts = db.execute('SELECT floor((x - $x0) / $c)::INT, floor((y - $y0) / $c)::INT, count(*) FROM tracks JOIN export_games USING (game_id) '
                        'WHERE map = $m GROUP BY ALL', {'m': m, 'x0': b['minX'], 'y0': b['minY'], 'c': FLOOR_CELL}).fetchall()
    top = math.log1p(max((c for *_, c in counts), default=1))
    v = [0] * (nx * ny)
    for ix, iy, c in counts:
        if c >= 2 and 0 <= ix < nx and 0 <= iy < ny:
            v[ix * ny + iy] = round(255 * math.log1p(c) / top)

    out = WEB_DATA / 'maps' / m
    size = Counter()
    ns = defaultdict(list)  # game id -> its exported round numbers
    for gid, n in ri:
        ns[gid].append(n)
    for gid, *_ in games:
        rows = db.execute('SELECT n, t, player_id, x, y FROM tracks WHERE game_id = ? ORDER BY n, t', [gid]).fetchall()
        tracks = {str(n): round_track([r[1:] for r in rs]) for n, rs in groupby(rows, key=lambda r: r[0])}
        for n in ns[gid]:
            tr = tracks.get(str(n))
            assert tr and all(len(a) == 2 * len(tr['t']) for a in tr['p'].values()), f'tracks {gid}/{n} missing or misaligned'
        size['tracks'] += write(out / 'tracks' / f'{gid}.json', tracks)
    size['map'] = write(out / 'map.json', {
        'map': m, 'bounds': b, 'floor': {'cell': FLOOR_CELL, 'minX': b['minX'], 'minY': b['minY'], 'nx': nx, 'ny': ny, 'v': v}, 'callouts': cs,
        'games': [{'id': gid, 'seriesId': sid, 'date': started[:10], 'event': event, 'patch': patch, 'hz': hz, 'teams': [t1, t2], 'players': roster[gid]}
                  for gid, sid, started, event, patch, hz, t1, t2, *_ in games],
        'rounds': rounds})
    size['events'] = write(out / 'events.json', events)
    print(f"{m:9} {len(games):4} games {len(rounds):6} rounds {len(events):8} events | map.json {size['map'] / 1e6:6.2f} MB, "
          f"events.json {size['events'] / 1e6:6.2f} MB, tracks {size['tracks'] / 1e6:7.2f} MB ({len(games)} files)", flush=True)
    return {'map': m, 'games': len(games), 'rounds': len(rounds)}, {t for g in games for t in g[6:8]}


def main(judge):
    shutil.rmtree(WEB_DATA, ignore_errors=True)
    names = {r['team_id']: r['name'] for r in read_csv('meta/teams.csv') if r['title'] == 'val'}
    featured = [tid for tid, name in names.items() if name in FEATURED_TEAMS]
    cs = callouts()
    db = duckdb.connect(DB_PATH)
    db.execute(OP_HOLD_VIEW)
    db.execute('CREATE TEMP TABLE export_games AS SELECT * FROM games WHERE score_ok AND (NOT $judge OR '
               '(list_contains($maps, map) AND (list_contains($feat, team1_id) OR list_contains($feat, team2_id))))',
               {'judge': judge, 'maps': list(JUDGE_MAPS), 'feat': featured})
    summaries, teams = [], set()
    for (m,) in db.execute('SELECT map FROM export_games GROUP BY map ORDER BY count(*) DESC, map').fetchall():
        if m not in cs:
            print(f'WARNING: no callouts for {m}; areas will be null', file=sys.stderr)
        s, ts = export_map(db, m, cs.get(m, []))
        summaries.append(s)
        teams |= ts
    write(WEB_DATA / 'index.json', {
        'mode': 'judge' if judge else 'full', 'generatedAt': datetime.now(UTC).isoformat(timespec='seconds'),
        'featuredTeamIds': [t for t in featured if t in teams], 'teams': {t: names.get(t, t) for t in sorted(teams)}, 'maps': summaries})
    total = sum(f.stat().st_size for f in WEB_DATA.rglob('*') if f.is_file())
    print(f"\n{'judge' if judge else 'full'} export: {len(summaries)} maps, {sum(s['games'] for s in summaries)} games, "
          f"{sum(s['rounds'] for s in summaries)} rounds, {total / 1e6:.1f} MB in {WEB_DATA}")
    for t in featured:
        print(f'\n{names[t]} ({t}): map, games, attack rounds, defense rounds')
        for row in db.execute('SELECT map, count(DISTINCT game_id), count(*) FILTER (att_team_id = $t), count(*) FILTER (def_team_id = $t) '
                              'FROM export_games LEFT JOIN rounds USING (game_id) WHERE $t IN (team1_id, team2_id) GROUP BY map ORDER BY 2 DESC, map',
                              {'t': t}).fetchall():
            print('  {:9} {:3} {:4} {:4}'.format(*row))


if __name__ == '__main__':
    main('--judge' in sys.argv[1:])

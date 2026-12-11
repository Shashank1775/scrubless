"""GRID VALORANT feeds -> per-series CSVs in ROWS_DIR -> DuckDB at DB_PATH.

uv run python ingest.py [series_id ...]   # no args: every series with a session_valid game
Series whose CSVs all exist are skipped; delete .derived/rows to rebuild. Reads the GRID clone by path only.
"""
import csv
import json
import sys
import time
from collections import Counter, defaultdict
from compression import zstd
from datetime import datetime
from functools import cache
from math import hypot, inf
from multiprocessing import Pool

import duckdb

from contracts import ABILITY_KIND, DATA_DIR, DB_PATH, ROWS_DIR, SCHEMA, TRACK_MIN_DT, WORKERS


def jsonl(path):
    with zstd.open(path, 'rt', encoding='utf-8') as f:
        for line in f:
            yield json.loads(line)


def read_csv(rel):
    with open(DATA_DIR / rel, newline='', encoding='utf-8') as f:
        return list(csv.DictReader(f))


def xy(p):
    return (round(p['x']), round(p['y'])) if p else None


def at(side):
    """Position of an event's actor or target player."""
    return xy(side['state'].get('game', {}).get('position'))


def cast_at(e, supplement):
    """Cast origin and unit 2D aim from the supplement when usable, else GRID's lagging 2D position and no aim."""
    s = supplement.get(e['id'])
    f = s and (min(s['frame_before'], s['frame_after'], key=lambda fr: abs(fr['offset_ms']))
               if s['quality'] == 'gap_exceeded' else s['interpolated'])  # missing_both: interpolated is null
    if not f:
        return at(e['actor']), None
    v = f['view']
    m = hypot(v['x'], v['y'])
    return xy(f['position']), ((round(v['x'] / m, 3), round(v['y'] / m, 3)) if m else None)


def rows_from_feed(envelopes, games, supplement, hz):
    """Pure core: one series feed -> {table: [row tuples in SCHEMA column order]}.

    games: valid game id -> meta/games.csv row plus 'event'; supplement: grid_event_id -> in_grid supplement record.
    Facts are buffered first because '-!' reversals (round-level ones included) are only applied at series end.
    """
    facts = defaultdict(list)  # game id -> [(event id, ts, occurredAt, type, data, [(player, x, y)])] in stream order
    players = defaultdict(dict)  # game id -> {player id: (name, team id, agent)} from full states
    bounds, reverted, gid = {}, set(), None
    for env in envelopes:
        ts = datetime.fromisoformat(env['occurredAt']).timestamp()
        for e in env['events']:
            typ = e['type']
            if '-!' in typ:
                reverted.add(e.get('revertedEventId'))
                continue
            gs = (e.get('seriesState') or {}).get('games')
            g = gs[-1] if gs else {}
            gid = g.get('id', gid)
            if gid not in games:  # also drops rolled-back games, which meta/games.csv omits
                continue
            teams = g.get('teams') or []
            if g and e.get('includesFullState'):
                b = g['map']['bounds']
                bounds[gid] = (b['min']['x'], b['min']['y'], b['max']['x'], b['max']['y'])
                players[gid] |= {p['id']: (p['name'], t['id'], p['character']['id']) for t in teams for p in t['players'] if p.get('character')}
            a, tg, data = e['actor'], e['target'], None
            if typ == 'game-started-round':
                data = int(tg['id'].removeprefix('round-'))
            elif typ == 'round-ended-freezetime':
                ops = [p['id'] for t in teams for p in t['players'] if any(i['id'] == 'operator' for i in (p.get('inventory') or {}).get('items', []))]
                data = ({t['side']: t['id'] for t in teams}, ops)
            elif typ == 'team-won-round':
                data = (a['id'], a['stateDelta']['round'].get('winType'))
            elif typ == 'player-completed-plantBomb':
                data = (a['id'], at(a))
            elif typ == 'player-used-ability' and tg['id'] in ABILITY_KIND:
                data = (a['id'], tg['id'], *cast_at(e, supplement))
            elif typ == 'player-killed-player':
                data = (a['id'], at(a), tg['id'], at(tg), next(iter(a['stateDelta']['game'].get('weaponKills') or {}), None))
            elif typ == 'player-damaged-player' and a['state'].get('teamId') != tg['state'].get('teamId'):
                data = (a['id'], at(a), tg['id'], at(tg))
            pos = [(p['id'], *xy(p['position'])) for t in teams for p in t.get('players', []) if p.get('position')]
            facts[gid].append((e['id'], ts, env['occurredAt'], typ, data, pos))

    out = {t: [] for t in SCHEMA}
    for gid, meta in games.items():
        rounds, cur = {}, None  # round window: game-started-round .. game-ended-round
        for eid, ts, occurred, typ, data, pos in facts[gid]:
            if eid in reverted:
                continue
            if typ == 'game-started-round':
                cur = rounds[data] = {'facts': [], 'tracks': [], 'last': -inf}
            elif cur is None:
                continue
            elif typ == 'round-ended-freezetime':
                cur['live'] = (ts, occurred, *data)
            elif typ == 'team-won-round':
                cur['win'] = data
            elif data:
                cur['facts'].append((ts, typ, data))
            cur['end'] = ts
            if pos and ts - cur['last'] >= TRACK_MIN_DT:
                cur['last'] = ts
                cur['tracks'].append((ts, pos))
            if typ == 'game-ended-round':
                cur = None

        wins = Counter()
        for n, r in sorted(rounds.items()):
            if 'live' not in r or 'win' not in r:
                continue
            live, live_at, sides, ops = r['live']
            win, win_type = r['win']
            wins[win] += 1
            plant = contact = False
            for ts, typ, d in r['facts']:
                t = round(ts - live, 3)
                hits = []  # (kind, player, position, ability, weapon, aim)
                if typ == 'player-used-ability':
                    hits = [(ABILITY_KIND[d[1]], d[0], d[2], d[1], None, d[3])]
                elif typ == 'player-killed-player':
                    hits = [('kill', d[0], d[1], None, d[4], None), ('death', d[2], d[3], None, d[4], None)]
                elif typ == 'player-completed-plantBomb':
                    plant, hits = True, [('plant', d[0], d[1], None, None, None)]
                elif typ == 'player-damaged-player' and t >= 0 and not contact:
                    contact, hits = True, [('first_contact', d[0], d[1], None, None, None), ('first_contact', d[2], d[3], None, None, None)]
                for kind, pid, p, ability, weapon, aim in hits:
                    if p:  # op: a kill with an Operator, otherwise the subject held one at freeze end
                        op = weapon == 'operator' if kind == 'kill' else pid in ops
                        out['events'].append((gid, n, t, kind, pid, *p, ability, weapon, op, *(aim or (None, None))))
            out['rounds'].append((gid, n, sides.get('attacker'), sides.get('defender'), win, win_type, live_at, round(r['end'] - live, 3), plant))
            out['op_holders'] += [(gid, n, pid) for pid in ops]
            out['tracks'] += [(gid, n, round(ts - live, 3), *p) for ts, pos in r['tracks'] for p in pos]

        ok = wins[meta['team1_id']] == int(meta['team1_score']) and wins[meta['team2_id']] == int(meta['team2_score'])
        out['games'].append((gid, meta['series_id'], meta['map'], meta['patch'], meta['started_at'], meta['event'], hz,
                             meta['team1_id'], meta['team2_id'], *bounds.get(gid, (None,) * 4), ok))
        out['players'] += [(gid, pid, *v) for pid, v in players[gid].items()]
    return out


@cache
def index():
    """(series.csv rows by id, {series id: {valid game id: meta/games.csv row + event}})."""
    series = {r['series_id']: r for r in read_csv('val/series.csv')}
    games = defaultdict(dict)
    for r in read_csv('meta/games.csv'):
        if r['title'] == 'val' and r['session_valid'] == 'True':
            games[r['series_id']][r['game_id']] = r | {'event': series[r['series_id']]['event']}
    return series, games


def ingest_series(sid):
    """One series -> its cached CSVs; returns (sid, message). A bad feed fails its own series, not the whole run."""
    paths = {t: ROWS_DIR / t / f'{sid}.csv' for t in SCHEMA}
    if all(p.exists() for p in paths.values()):
        return sid, 'cached'
    try:
        series, games = index()
        s = series[sid]
        sup = {r['grid_event_id']: r for r in jsonl(DATA_DIR / s['ability_supplement']) if r['in_grid']} if s['ability_supplement'] else {}
        rows = rows_from_feed(jsonl(DATA_DIR / s['file']), games[sid], sup, 1 if s['event'].startswith('VCT Americas') else 5)
        for t, p in paths.items():
            p.parent.mkdir(parents=True, exist_ok=True)
            tmp = p.with_suffix('.tmp')
            with open(tmp, 'w', newline='', encoding='utf-8') as f:
                w = csv.writer(f)
                w.writerow(c for c, _ in SCHEMA[t])
                w.writerows(rows[t])
            tmp.replace(p)
    except Exception as ex:
        return sid, f'FAILED {ex!r}'
    return sid, f"{len(rows['games'])} games, {len(rows['rounds'])} rounds"


def build_db():
    DB_PATH.parent.mkdir(exist_ok=True)
    DB_PATH.unlink(missing_ok=True)
    DB_PATH.with_name(DB_PATH.name + '.wal').unlink(missing_ok=True)
    db = duckdb.connect(DB_PATH)
    for t, cols in SCHEMA.items():
        spec = ', '.join(f"'{c}': '{ty}'" for c, ty in cols)
        db.execute(f"CREATE TABLE {t} AS SELECT * FROM read_csv('{ROWS_DIR / t}/*.csv', header=true, columns={{{spec}}})")
    return db


def main(sids):
    t0 = time.time()
    series, games = index()
    sids = sids or [s for s in series if games.get(s)]
    failed = []
    with Pool(min(WORKERS, len(sids))) as pool:
        for i, (sid, msg) in enumerate(pool.imap_unordered(ingest_series, sids), 1):
            print(f'[{i}/{len(sids)} {time.time() - t0:5.0f}s] {sid}: {msg}', flush=True)
            if msg.startswith('FAILED'):
                failed.append(sid)
    db = build_db()
    one = lambda sql: db.execute(sql).fetchone()
    print(f"\nseries {one('SELECT count(DISTINCT series_id) FROM games')[0]}, games {one('SELECT count(*) FROM games')[0]}, "
          f"score_ok {one('SELECT count(*) FILTER (score_ok) FROM games')[0]}, rounds {one('SELECT count(*) FROM rounds')[0]}, "
          f"tracks rows {one('SELECT count(*) FROM tracks')[0]}")
    print('events per kind:', dict(db.execute('SELECT kind, count(*) FROM events GROUP BY kind ORDER BY 2 DESC').fetchall()))
    print(f'failed series: {failed or "none"}; wall {time.time() - t0:.0f}s; db {DB_PATH}')


if __name__ == '__main__':
    main(sys.argv[1:])

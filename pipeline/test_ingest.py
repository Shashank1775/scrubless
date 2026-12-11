"""rows_from_feed on a hand-written feed (synthetic values only). Run: uv run python -m unittest"""
import unittest

from ingest import rows_from_feed

G = 'g1'


def full(sides, ops=()):
    """Full seriesState: teams A (players a1, a2) and B (b1, b2) on the given sides; `ops` hold an Operator."""
    teams = [{'id': t, 'side': side, 'players': [
        {'id': p, 'name': p.upper(), 'character': {'id': 'cypher'}, 'position': {'x': 100.0, 'y': 200.0},
         'inventory': {'items': [{'id': 'operator' if p in ops else 'vandal'}]}} for p in (t.lower() + '1', t.lower() + '2')]}
        for t, side in sides.items()]
    return {'games': [{'id': G, 'map': {'bounds': {'min': {'x': 0, 'y': -10}, 'max': {'x': 50, 'y': 60}}}, 'teams': teams}]}


def player(pid, team, x=1.0):
    return {'type': 'player', 'id': pid, 'state': {'teamId': team, 'game': {'position': {'x': x, 'y': 2.0}}}}


def env(sec, *events):
    return {'occurredAt': f'2026-01-01T00:{sec // 60:02d}:{sec % 60:02d}.000Z', 'events': list(events)}


def ev(eid, typ, actor=None, target=None, state=None, **extra):
    return {'id': eid, 'type': typ, 'actor': actor or {}, 'target': target or {}, 'seriesState': state or {'games': [{'id': G}]},
            'includesFullState': state is not None, **extra}


def round_events(n, t0, sides, winner, ops=(), mid=()):
    s = full(sides, ops)
    return [env(t0, ev(f's{n}', 'game-started-round', target={'id': f'round-{n}'}, state=s)),
            env(t0 + 30, ev(f'f{n}', 'round-ended-freezetime', state=s)),
            *mid,
            env(t0 + 90, ev(f'w{n}', 'team-won-round', actor={'id': winner, 'stateDelta': {'round': {'winType': 'opponentEliminated'}}})),
            env(t0 + 95, ev(f'e{n}', 'game-ended-round', target={'id': f'round-{n}'}, state=s))]


class RowsFromFeed(unittest.TestCase):
    def test_two_rounds(self):
        r1 = round_events(1, 0, {'A': 'attacker', 'B': 'defender'}, 'A', ops=('b1',), mid=[
            env(40, ev('k1', 'player-killed-player', actor=player('a1', 'A') | {'stateDelta': {'game': {'weaponKills': {'vandal': 1}}}},
                       target=player('b1', 'B'))),
            env(41, ev('rk1', 'player-!killed-player', revertedEventId='k1')),
            env(60, ev('p1', 'player-completed-plantBomb', actor=player('a2', 'A'), state=full({'A': 'attacker', 'B': 'defender'}))),
        ])
        r2 = round_events(2, 100, {'A': 'defender', 'B': 'attacker'}, 'B', mid=[
            env(120, ev('c1', 'player-used-ability', actor=player('a1', 'A'), target={'id': 'trapwire'})),  # buy phase
            env(135, ev('d1', 'player-damaged-player', actor=player('b1', 'B', 7.0), target=player('a2', 'A', 8.0))),
        ])
        sup = {'c1': {'quality': 'ok', 'interpolated': {'position': {'x': 11.0, 'y': 22.0}, 'view': {'x': 3.0, 'y': 4.0, 'z': 1.0}}}}
        meta = {G: {'series_id': 's', 'map': 'lotus', 'patch': '1.0', 'started_at': '2026-01-01T00:00:00Z', 'event': 'E',
                    'team1_id': 'A', 'team2_id': 'B', 'team1_score': '1', 'team2_score': '1'}}
        out = rows_from_feed(r1 + r2, meta, sup, 5)

        self.assertEqual([(n, att, de, win, plant) for _, n, att, de, win, _, _, _, plant in out['rounds']],
                         [(1, 'A', 'B', 'A', True), (2, 'B', 'A', 'B', False)])
        self.assertTrue(out['games'][0][-1])  # score_ok
        kinds = [(e[1], e[3]) for e in out['events']]
        self.assertNotIn((1, 'kill'), kinds)  # reverted
        self.assertIn((1, 'plant'), kinds)
        self.assertEqual(sorted(k for n, k in kinds if n == 2), ['first_contact', 'first_contact', 'placeable'])
        cast = next(e for e in out['events'] if e[3] == 'placeable')
        self.assertEqual(cast[2], -10.0)  # buy phase: t before freeze end
        self.assertEqual(cast[5:7] + cast[10:], (11, 22, 0.6, 0.8))  # supplement position, 2D-renormalised aim
        self.assertEqual(out['op_holders'], [(G, 1, 'b1')])
        self.assertEqual({p[1] for p in out['players']}, {'a1', 'a2', 'b1', 'b2'})


if __name__ == '__main__':
    unittest.main()

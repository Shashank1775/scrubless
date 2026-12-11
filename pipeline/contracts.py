"""The one place for pipeline paths, DuckDB schema, event kinds, ability categories and the export JSON shape.

Mirrors web/src/data/types.ts: change both together. Export files are gitignored derived data (GRID license).
"""
import os
from pathlib import Path
from typing import Literal, TypedDict

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get('STL_DATA_DIR', ROOT.parent / 'grid-data' / 'stl-hackathon-2026-grid-starter'))
DERIVED = ROOT / '.derived'
DB_PATH = DERIVED / 'scrubless.duckdb'
ROWS_DIR = DERIVED / 'rows'  # per-series CSV cache: rows/<table>/<series_id>.csv
CALLOUTS_CACHE = DERIVED / 'valorant-api-maps.json'  # plain-text callout names + positions, no art
CALLOUTS_URL = 'https://valorant-api.com/v1/maps'
WEB_DATA = ROOT / 'web' / 'public' / 'data'
WORKERS = 4  # shared 16 GB machine

FEATURED_TEAMS = ('Cloud9', 'Cloud9 GC')  # meta/teams.csv names (val): self-scout + judge build
JUDGE_MAPS = ('lotus',)  # judge build = featured teams' games on these maps only (license: small excerpt)

TRACK_MIN_DT = 0.5  # s between kept position snapshots per round (<= 2 Hz)
OP_HOLD_EVERY = 5.0  # s between op_hold samples of an Operator holder
OP_HOLD_UNTIL = 90.0  # s after freeze end
FLOOR_CELL = 64  # cm per floorplan raster cell

Kind = Literal['placeable', 'smoke', 'flash', 'recon', 'kill', 'death', 'first_contact', 'plant', 'op_hold']

# GRID ability id -> cast kind. Casts not listed (movement, damage, heals, ultimates) are dropped.
PLACEABLE = (
    'trapwire', 'spycam',  # Cypher
    'alarmbot', 'turret', 'nanoswarm',  # Killjoy
    'trademark', 'rendezvous',  # Chamber
    'shear', 'arc-rose', 'razorvine',  # Vyse
    'sonic-sensor', 'barrier-mesh',  # Deadlock
    'chokehold', 'interceptor',  # Veto
)
SMOKE = ('dark-cover', 'sky-smoke', 'nebula-dissipate', 'toxic-screen', 'poison-cloud', 'cyber-cage', 'cove', 'high-tide', 'ruse')
FLASH = ('flashpoint', 'curveball', 'blindside', 'leer', 'flash-drive', 'guiding-light', 'paranoia', 'dizzy')
RECON = ('recon-bolt', 'owl-drone', 'haunt', 'prowler', 'trailblazer', 'stealth-drone', 'zero-point')
ABILITY_KIND: dict[str, Kind] = (
    {a: 'placeable' for a in PLACEABLE} | {a: 'smoke' for a in SMOKE} | {a: 'flash' for a in FLASH} | {a: 'recon' for a in RECON}
)

# DuckDB tables in DB_PATH. Column order = CSV column order in ROWS_DIR. One row per (game, round n) etc.
SCHEMA: dict[str, tuple[tuple[str, str], ...]] = {
    'games': (
        ('game_id', 'VARCHAR'), ('series_id', 'VARCHAR'), ('map', 'VARCHAR'), ('patch', 'VARCHAR'),
        ('started_at', 'VARCHAR'), ('event', 'VARCHAR'), ('hz', 'INTEGER'),
        ('team1_id', 'VARCHAR'), ('team2_id', 'VARCHAR'),
        ('min_x', 'DOUBLE'), ('min_y', 'DOUBLE'), ('max_x', 'DOUBLE'), ('max_y', 'DOUBLE'),
        ('score_ok', 'BOOLEAN'),  # integrity gate: rebuilt round wins == meta/games.csv scores
    ),
    'players': (('game_id', 'VARCHAR'), ('player_id', 'VARCHAR'), ('name', 'VARCHAR'), ('team_id', 'VARCHAR'), ('agent', 'VARCHAR')),
    'rounds': (
        ('game_id', 'VARCHAR'), ('n', 'INTEGER'), ('att_team_id', 'VARCHAR'), ('def_team_id', 'VARCHAR'),
        ('win_team_id', 'VARCHAR'), ('win_type', 'VARCHAR'), ('live_at', 'VARCHAR'), ('live_s', 'DOUBLE'), ('plant', 'BOOLEAN'),
    ),
    # t = seconds since this round's freeze end (negative = buy phase). x/y = game cm.
    'events': (
        ('game_id', 'VARCHAR'), ('n', 'INTEGER'), ('t', 'DOUBLE'), ('kind', 'VARCHAR'), ('player_id', 'VARCHAR'),
        ('x', 'DOUBLE'), ('y', 'DOUBLE'), ('ability', 'VARCHAR'), ('weapon', 'VARCHAR'), ('op', 'BOOLEAN'),
        ('aim_x', 'DOUBLE'), ('aim_y', 'DOUBLE'),
    ),
    'tracks': (('game_id', 'VARCHAR'), ('n', 'INTEGER'), ('t', 'DOUBLE'), ('player_id', 'VARCHAR'), ('x', 'DOUBLE'), ('y', 'DOUBLE')),
    'op_holders': (('game_id', 'VARCHAR'), ('n', 'INTEGER'), ('player_id', 'VARCHAR')),
}

# ---- Export JSON (web/public/data/), mirrored by web/src/data/types.ts ----
# index.json                         DataIndex
# maps/<map>/map.json                MapData
# maps/<map>/events.json             list[EventTuple]
# maps/<map>/tracks/<game_id>.json   GameTracks


class MapSummary(TypedDict):
    map: str
    games: int
    rounds: int


class DataIndex(TypedDict):
    mode: Literal['full', 'judge']
    generatedAt: str  # ISO UTC
    featuredTeamIds: list[str]  # FEATURED_TEAMS present in the export
    teams: dict[str, str]  # team id -> name
    maps: list[MapSummary]  # most games first


class Bounds(TypedDict):
    minX: float
    minY: float
    maxX: float
    maxY: float


class Floor(TypedDict):
    cell: int  # cm
    minX: float
    minY: float
    nx: int  # cells along game x
    ny: int  # cells along game y
    v: list[int]  # occupancy 0..255 (log-scaled), v[ix * ny + iy]


class Callout(TypedDict):
    name: str  # "A Main"
    x: float
    y: float


class PlayerInfo(TypedDict):
    name: str
    team: str  # team id
    agent: str  # GRID character id, e.g. "kay/o"


class GameInfo(TypedDict):
    id: str
    seriesId: str
    date: str  # YYYY-MM-DD
    event: str
    patch: str
    hz: Literal[1, 5]  # position sample rate class (VCT Americas 2025 = 1)
    teams: list[str]  # [team1 id, team2 id] as in meta/games.csv
    players: dict[str, PlayerInfo]


# g: index into MapData.games; n: round number (1-based); att/def/win: team ids;
# op: player ids holding an Operator at freeze end; len: live seconds, freeze end -> round end
RoundInfo = TypedDict('RoundInfo', {
    'g': int, 'n': int, 'att': str, 'def': str, 'win': str, 'winType': str, 'plant': bool, 'op': list[str], 'len': float,
})


class MapData(TypedDict):
    map: str
    bounds: Bounds
    floor: Floor
    callouts: list[Callout]
    games: list[GameInfo]
    rounds: list[RoundInfo]  # ordered by game, then n


# [round index, t, kind, player id, x, y, ability, weapon, op 0/1, area, aimX, aimY]
EventTuple = tuple[int, float, Kind, str, int, int, str | None, str | None, int, str | None, float | None, float | None]


class RoundTrack(TypedDict):
    t: list[float]  # sample times, seconds since freeze end
    p: dict[str, list[int]]  # player id -> [x0, y0, x1, y1, ...] aligned with t


GameTracks = dict[str, RoundTrack]  # round number (as string key) -> track

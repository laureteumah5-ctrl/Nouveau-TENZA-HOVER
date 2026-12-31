"""Fills the Dakar tiles with the buildings of Overture Maps (OpenStreetMap, Microsoft and Google
footprints: many times more than OpenStreetMap alone). Roads and water stay as build.mjs made them.

usage: python3 scripts/dakar/buildings.py <overture-buildings.parquet>
(the parquet: theme=buildings/type=building of an Overture release, over -17.55,14.63,-17.17,14.82)
"""
import gzip, json, math, struct, sys
from pathlib import Path
import pyarrow.parquet as pq

OUT = Path(__file__).resolve().parents[2] / 'public/worlds/dakar'
LON0, LAT0 = -17.4, 14.72
SX, SZ = 111320 * math.cos(math.radians(LAT0)), 111320
AIR_X = (-17.4911405 - LON0) * SX  # the airport's ground: kept clear


def outer_rings(wkb):
    """The outer ring of each polygon of a WKB (Multi)Polygon."""
    def read(o):
        e = '<' if wkb[o] else '>'
        kind = struct.unpack_from(e + 'I', wkb, o + 1)[0] % 1000
        o += 5
        n = struct.unpack_from(e + 'I', wkb, o)[0]
        o += 4
        rings = []
        if kind == 3:
            for i in range(n):
                k = struct.unpack_from(e + 'I', wkb, o)[0]
                o += 4
                if i == 0:
                    v = struct.unpack_from(e + 'd' * (2 * k), wkb, o)
                    rings.append(list(zip(v[0::2], v[1::2])))
                o += 16 * k
        elif kind == 6:
            for _ in range(n):
                r, o = read(o)
                rings += r
        return rings, o
    return read(0)[0]


def simplify(p, tol=0.6):
    """Drops the corners that bend the wall by less than `tol` metres."""
    i = 0
    while len(p) > 3 and i < len(p):
        a, b, c = p[i - 1], p[i], p[(i + 1) % len(p)]
        d = math.hypot(c[0] - a[0], c[1] - a[1])
        off = abs((c[0] - a[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (c[1] - a[1])) / d if d > 0.01 else 0
        if off < tol:
            del p[i]
        else:
            i += 1
    return p


def area(p):
    return abs(sum(p[i - 1][0] * p[i][1] - p[i][0] * p[i - 1][1] for i in range(len(p)))) / 2


def height(h, floors, a, x, z):
    if h and h > 2:
        return min(h, 90)
    if floors:
        return min(floors * 3.2 + 0.4, 90)
    k = int(abs(x * 7 + z * 13)) % 10
    # (the Plateau, the business centre, stands taller)
    if math.hypot(x + 4600, z + 3200) < 1300 and a > 150:
        return 10 + k * 1.6
    if a < 30:
        return 3.4
    return (3.6, 6.6, 6.6, 6.6, 9.8, 9.8, 9.8, 13, 3.6, 6.6)[k]


def main():
    man = json.loads((OUT / 'world.json').read_text())
    size, x0, z0 = man['tileSize'], man['tileOrigin']['x'], man['tileOrigin']['z']
    box = man['localBox']
    tiles = {}
    t = pq.read_table(sys.argv[1], columns=['geometry', 'height', 'num_floors'])
    total = 0
    for wkb, h, floors in zip(*(t.column(c).to_pylist() for c in ('geometry', 'height', 'num_floors'))):
        for ring in outer_rings(wkb):
            p = [((lon - LON0) * SX, (lat - LAT0) * SZ) for lon, lat in ring[:-1]]
            if len(p) < 3:
                continue
            p = simplify(p)
            a = area(p)
            cx, cz = sum(q[0] for q in p) / len(p), sum(q[1] for q in p) / len(p)
            if a < 14 or not (box['x0'] <= cx <= box['x1'] and box['z0'] <= cz <= box['z1']):
                continue
            if AIR_X - 180 < cx < AIR_X + 60 and 1500 < cz < 4600:
                continue
            key = f"{int((cx - x0) // size)}_{int((cz - z0) // size)}"
            tall = height(h, floors, a, cx, cz)
            tiles.setdefault(key, []).append(
                [round(tall * 10), 0 if a < 160 else 1, [[round(x * 10), round(z * 10)] for x, z in p]])
            total += 1
    known = set(man['tiles'])
    for key in sorted(known | set(tiles)):
        f = OUT / f'tile-{key}.json.gz'
        data = json.loads(gzip.decompress(f.read_bytes())) if key in known else {'roads': [], 'buildings': [], 'water': []}
        data['buildings'] = tiles.get(key, [])
        f.write_bytes(gzip.compress(json.dumps(data, separators=(',', ':')).encode(), 9, mtime=0))
    man['tiles'] = sorted(known | set(tiles))
    man['counts']['buildings'] = total
    man['attribution'] = '© OpenStreetMap contributors, Overture Maps Foundation'
    (OUT / 'world.json').write_text(json.dumps(man, ensure_ascii=False, separators=(',', ':')))
    print(total, 'buildings in', len(man['tiles']), 'tiles')


main()

#!/usr/bin/env python3
"""The Loop (downtown Chicago) as src/data/loop.ts, from Overture Maps' open data.

  pip install pyarrow && python3 scripts/chicago/loop.py [buildings.parquet]

The 8 x 8 blocks between Wacker Drive, Van Buren Street and Michigan Avenue go
on the game's 8 x 8 central blocks (60 m apart): each block's buildings are
fitted in its 28 m of lots, drawn on a grid of 1 m and cut in boxes (the
game's walls are boxes); heights are halved. Data (c) OpenStreetMap
contributors, Overture Maps Foundation (ODbL); heights partly USGS lidar.
"""
import collections, concurrent.futures as cf, json, math, os, struct, sys
import pyarrow as pa, pyarrow.compute as pc, pyarrow.fs as fs, pyarrow.parquet as pq

RELEASE = 'overturemaps-us-west-2/release/2026-12-16.0/theme=buildings/type=building/'
W, S, E, N = -87.6385, 41.8755, -87.6235, 41.8880
LON0, LAT0 = -87.62780, 41.88206  # State and Madison: the zero of Chicago's addresses
KX, KY = 111320 * math.cos(math.radians(41.881)), 111132
# The middle of the streets, metres from there (east, north)
AVENUES = [-740, -644, -500, -395, -255, -135, 0, 120, 293]  # Wacker, Franklin, Wells, LaSalle, Clark, Dearborn, State, Wabash, Michigan
STREETS = [540, 400, 262, 120, -28, -172, -313, -454, -596]  # Wacker, Lake, Randolph, Washington, Madison, Monroe, Adams, Jackson, Van Buren
LOT, HIGH = 28, 0.5
STYLES = ['glass', 'limestone', 'brick', 'office', 'steel']
STEEL = ['Willis Tower', 'Kluczynski', 'Dirksen', 'Daley Center', 'Metcalfe', 'Loop Station', '200 South Wacker', '55 West Monroe', 'One Financial Place']
STONE = ['City Hall', 'Board of Trade', 'Macy', 'Marshall Field', 'Civic Opera', 'Palmer House', 'LaSalle', 'Theatre', 'Theater', 'Carson', 'Sullivan Center', 'Reliance', 'Santa Fe', 'Railway Exchange', 'Cultural Center', 'Temple', 'Pittsfield', 'Mather', 'Jewelers', 'Federal Reserve', 'Bank', 'Marquette', 'Franklin Center', 'Hotel']
BRICK = ['Monadnock', 'Rookery', 'Fisher', 'Old Colony', 'Manhattan', 'Gage', 'Brooks', 'Berghoff']


def fetch(path):
    s3 = fs.S3FileSystem(anonymous=True, region='us-west-2')
    def look(p):
        f = pq.ParquetFile(s3.open_input_file(p)); md = f.metadata
        ix = {md.schema.column(i).path: i for i in range(md.num_columns)}
        st = lambda g, k: md.row_group(g).column(ix['bbox.' + k]).statistics
        gs = [g for g in range(md.num_row_groups) if st(g, 'xmin').min <= E and st(g, 'xmax').max >= W and st(g, 'ymin').min <= N and st(g, 'ymax').max >= S]
        return f.read_row_groups(gs) if gs else None
    files = [f.path for f in s3.get_file_info(fs.FileSelector(RELEASE)) if f.path.endswith('.parquet')]
    with cf.ThreadPoolExecutor(24) as ex:
        t = pa.concat_tables([t for t in ex.map(look, files) if t is not None], promote_options='permissive')
    b = t.column('bbox').combine_chunks()
    keep = pc.and_(pc.and_(pc.less_equal(b.field('xmin'), E), pc.greater_equal(b.field('xmax'), W)), pc.and_(pc.less_equal(b.field('ymin'), N), pc.greater_equal(b.field('ymax'), S)))
    pq.write_table(t.filter(keep), path)


def ring(w):
    """Outer ring of a WKB (multi)polygon, metres from State and Madison."""
    e = '<' if w[0] == 1 else '>'
    o = 5
    if struct.unpack_from(e + 'I', w, 1)[0] % 1000 == 6: o += 9
    n = struct.unpack_from(e + 'I', w, o + 4)[0]
    pts = [struct.unpack_from(e + '2d', w, o + 8 + 16 * i) for i in range(n)]
    return [((a - LON0) * KX, (b - LAT0) * KY) for a, b in pts]


def inside(p, x, y):
    c = False
    for (ax, ay), (bx, by) in zip(p, p[1:] + p[:1]):
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax: c = not c
    return c


def area(p):
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(p, p[1:] + p[:1]))) / 2


def boxes(cells):
    """A set of 1 m cells as few rectangles (x, z, w, d), the biggest first."""
    cells, out = set(cells), []
    while cells:
        best = None
        for x, z in cells:
            w = 0
            while (x + w, z) in cells: w += 1
            for ww in range(w, 0, -1):
                d = 0
                while all((x + i, z + d) in cells for i in range(ww)): d += 1
                if not best or ww * d > best[2] * best[3]: best = (x, z, ww, d)
        x, z, w, d = best
        cells -= {(x + i, z + j) for i in range(w) for j in range(d)}
        if min(w, d) >= 2 and w * d >= 9: out.append(best)
    return out


def cell(v, lines):
    return next((i for i in range(8) if min(lines[i], lines[i + 1]) <= v < max(lines[i], lines[i + 1])), None)


def style(name, h, i):
    for words, s in ((STEEL, 'steel'), (BRICK, 'brick'), (STONE, 'limestone')):
        if name and any(k.lower() in name.lower() for k in words): return s
    r = (i * 2654435761 % 997) / 997
    if h > 150: return 'glass' if r < 0.7 else 'office'
    if h > 60: return 'glass' if r < 0.3 else 'limestone' if r < 0.6 else 'office'
    return 'brick' if r < 0.4 else 'limestone' if r < 0.75 else 'office'


def main():
    src = sys.argv[1] if len(sys.argv) > 1 else 'chicago-buildings.parquet'
    if not os.path.exists(src): fetch(src)
    blocks = collections.defaultdict(list)
    for r in pq.read_table(src, columns=['names', 'height', 'num_floors', 'geometry', 'is_underground']).to_pylist():
        if r['is_underground']: continue
        p = ring(r['geometry'])
        cx, cy = (min(q[0] for q in p) + max(q[0] for q in p)) / 2, (min(q[1] for q in p) + max(q[1] for q in p)) / 2
        i, j = cell(cx, AVENUES), cell(cy, STREETS)
        if i is None or j is None or area(p) < 90: continue
        h = r['height'] or (r['num_floors'] or 3) * 3.8
        blocks[(i, j)].append(((r['names'] or {}).get('primary'), h, p))
    out, named = {}, []
    for (i, j), bs in sorted(blocks.items()):
        x0, x1 = min(q[0] for b in bs for q in b[2]), max(q[0] for b in bs for q in b[2])
        y0, y1 = min(q[1] for b in bs for q in b[2]), max(q[1] for b in bs for q in b[2])
        bs.sort(key=lambda b: -b[1])
        own = collections.defaultdict(list)
        for z in range(LOT):
            for x in range(LOT):
                px, py = x0 + (x + 0.5) / LOT * (x1 - x0), y1 - (z + 0.5) / LOT * (y1 - y0)
                k = next((k for k, b in enumerate(bs) if inside(b[2], px, py)), None)
                if k is not None: own[k].append((x, z))
        key, l = f'{-210 + 60 * i},{-210 + 60 * j}', []
        for k, cells in sorted(own.items()):
            n, h, _ = bs[k]
            s = STYLES.index(style(n, h, i * 1000 + j * 100 + k))
            bx = boxes(cells)
            for x, z, w, d in bx: l.append([x + w / 2 - LOT / 2, z + d / 2 - LOT / 2, w, d, max(5, round(h * HIGH, 1)), s])
            if n and bx: named.append((round(h), n, key))
        if l: out[key] = l
    g = lambda v: f'{v:g}'
    print('// Made by scripts/chicago/loop.py: do not edit. The buildings of the Loop (Chicago), by block of the game:')
    print('// boxes [x, z, width, depth, height, style] (m, from the middle of the block; style: LOOP_STYLES).')
    print('// Data © OpenStreetMap contributors, Overture Maps Foundation, under the ODbL (openstreetmap.org/copyright).')
    print(f"export const LOOP_STYLES = {json.dumps(STYLES)} as const;".replace('"', "'"))
    print('export const LOOP_BOXES: Record<string, [number, number, number, number, number, number][]> = {')
    for k, l in out.items(): print(f"  '{k}': [{', '.join('[' + ', '.join(g(v) for v in b) + ']' for b in l)}],")
    print('};')
    print(len(out), 'blocks', sum(map(len, out.values())), 'boxes', file=sys.stderr)
    for n in sorted(named, reverse=True): print(n, file=sys.stderr)


main()

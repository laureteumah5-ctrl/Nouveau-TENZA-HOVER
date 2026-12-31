#!/usr/bin/env python3
"""Yaounde (or Dakar), life size, as public/worlds/<city>/, from open data (run after fetch.py and raster.py, in their folder).

  python3 scripts/yaounde/build.py <data folder> <repo> [yaounde|dakar]

Frame: metres from the Poste Centrale, x to the east, z to the south. Streets, buildings,
trees, walls, lamps: (c) OpenStreetMap contributors, Overture Maps Foundation (ODbL); footprints
also Google Open Buildings and Microsoft; heights: Google Open Buildings 2.5D Temporal (CC BY 4.0);
relief: Copernicus DEM GLO-30 ((c) DLR e.V., Airbus, provided under COPERNICUS by the EU and ESA);
ground colours: Copernicus Sentinel-2 (2024).
"""
import collections, json, math, os, struct, sys
import numpy as np, pyarrow.parquet as pq, rasterio, shapely
from PIL import Image
from pyproj import Transformer
from scipy import ndimage as nd
from shapely import STRtree, wkb
import shapely.ops
from shapely.geometry import LineString, Point, Polygon

SRC, REPO = sys.argv[1], sys.argv[2]
CITY = sys.argv[3] if len(sys.argv) > 3 else 'yaounde'
# Each town: its centre, the metres in a degree north, its area, its playable box, its UTM zone; `sea`: the ocean
# is drawn from the relief and the satellite; `clear`: rectangles (x0, x1, z0, z1) left without buildings.
CFG = {
    'yaounde': dict(lon0=11.5205, lat0=3.8607, ky=110574, wsen=(11.44, 3.79, 11.58, 3.94), box=(-8600, 6600, -8700, 7800), epsg=32632, sea=False, clear=[]),
    # (Place de l'Indépendance's neighbourhood is the centre of the old frame: kept so the airport stays put)
    'dakar': dict(lon0=-17.4, lat0=14.72, ky=110650, wsen=(-17.545, 14.655, -17.33, 14.80), box=(-15500, 7400, -8700, 7100), epsg=32628, sea=True,
                  clear=[(-10650, -9050, -3050, -2200), (-8900, -8150, -4300, -550)]),  # the terminal and its aprons, the runway
}[CITY]
OUT = os.path.join(REPO, 'public/worlds', CITY)
os.makedirs(OUT, exist_ok=True)
LON0, LAT0 = CFG['lon0'], CFG['lat0']
KX, KY = 111320 * math.cos(math.radians(LAT0)), CFG['ky']
W, S, E, N = CFG['wsen']
X0, X1, Z0, Z1 = CFG['box']  # the playable box
STEP = 25
TILE, PACK = 500, 4  # building tiles, tiles per side of a file
T = lambda name, cols=None: pq.read_table(os.path.join(SRC, name + '.parquet'), columns=cols).to_pylist()


def local(g):
    return shapely.transform(g, lambda c: np.column_stack([(c[:, 0] - LON0) * KX, -(c[:, 1] - LAT0) * KY]))


to_utm = Transformer.from_crs(4326, CFG['epsg'], always_xy=True)


def sampler(arr, x0, y1, px, order=1):
    """arr sampled at local points (a raster in UTM 32N)."""
    def f(x, z):
        e, n = to_utm.transform(LON0 + np.asarray(x) / KX, LAT0 - np.asarray(z) / KY)
        return nd.map_coordinates(arr, [(y1 - n) / px - 0.5, (e - x0) / px - 0.5], order=order, mode='nearest')
    return f


# --- Relief: the surface model brought down to the ground (its buildings and trees taken off) ---------------
nx, nz = (X1 - X0) // STEP + 1, (Z1 - Z0) // STEP + 1
gx, gz = np.meshgrid(X0 + STEP * np.arange(nx), Z0 + STEP * np.arange(nz))
with rasterio.open(os.path.join(SRC, 'dem.tif')) as r:
    dem = r.read(1).astype('f4')
    inv = ~r.transform
col, row = inv * (LON0 + gx / KX, LAT0 - gz / KY)
h = nd.map_coordinates(dem, [row - 0.5, col - 0.5], order=1, mode='nearest')
h = nd.gaussian_filter(nd.percentile_filter(h, 25, size=5), 1.7)
if CFG['sea']: h = np.maximum(h, 0)  # (heights from the sea's level)
base = 0.0 if CFG['sea'] else float(math.floor(h.min()))
h -= base

# --- Streets ------------------------------------------------------------------------------------------------
CLASS = {'motorway': 0, 'trunk': 1, 'primary': 2, 'secondary': 3, 'tertiary': 4, 'residential': 5, 'living_street': 5, 'unclassified': 5, 'unknown': 5, 'service': 6,
         'track': 7, 'path': 7, 'footway': 7, 'steps': 7, 'pedestrian': 7}
HALF = [5.4, 4.8, 4.6, 4.0, 3.5, 3.0, 2.6, 1.0]
segs = []
use = collections.Counter()
for r in T('roads', ['subtype', 'class', 'names', 'road_surface', 'connectors', 'access_restrictions', 'speed_limits', 'geometry']):
    if r['subtype'] != 'road' or r['class'] not in CLASS: continue
    g = local(wkb.loads(r['geometry']))
    c = shapely.get_coordinates(g)
    if (c[:, 0].max() < X0 + 20) or (c[:, 0].min() > X1 - 20) or (c[:, 1].max() < Z0 + 20) or (c[:, 1].min() > Z1 - 20): continue
    sf = collections.Counter((s['value'] or 'unknown') for s in (r['road_surface'] or []))
    k = CLASS[r['class']]
    paved = (sf.most_common(1)[0][0] in ('paved', 'paving_stones')) if sf else k <= 4
    one = any(a['access_type'] == 'denied' and (a['when'] or {}).get('heading') == 'backward' and not a['between'] for a in (r['access_restrictions'] or []))
    rev = any(a['access_type'] == 'denied' and (a['when'] or {}).get('heading') == 'forward' and not a['between'] for a in (r['access_restrictions'] or []))
    name = ((r['names'] or {}).get('primary') or '').strip()
    sp = [int(s['max_speed']['value']) for s in (r['speed_limits'] or []) if s.get('max_speed')]
    cs = sorted((q['at'], q['connector_id']) for q in (r['connectors'] or []))
    for _, q in cs: use[q] += 1
    segs.append(dict(g=g, k=k, paved=paved, one=one, rev=rev and not one, name=name, sp=min(sp) if sp else 0, cs=cs))
print('segments', len(segs))
nodes, edges = {}, []
for s in segs:
    L = s['g'].length
    cut = [q for q in s['cs'] if use[q[1]] > 1 or q[0] <= 1e-9 or q[0] >= 1 - 1e-9]
    if L < 0.5: continue
    for (a, ia), (b, ib) in zip(cut, cut[1:]):
        if (b - a) * L < 0.2: continue
        part = shapely.ops.substring(s['g'], a, b, normalized=True) if hasattr(shapely, 'ops') else None
        pts = shapely.get_coordinates(part)
        nodes[ia], nodes[ib] = tuple(pts[0]), tuple(pts[-1])
        if s['rev']: pts, ia2, ib2 = pts[::-1], ib, ia
        else: ia2, ib2 = ia, ib
        edges.append(dict(a=ia2, b=ib2, pts=pts, k=s['k'], paved=s['paved'], one=s['one'] or s['rev'], name=s['name'], sp=s['sp']))
print('edges', len(edges))
inbox = lambda p: X0 + 12 < p[0] < X1 - 12 and Z0 + 12 < p[1] < Z1 - 12
edges = [e for e in edges if all(inbox(p) for p in e['pts'])]


def merge_two(edges):
    """Edges put end to end where only two of the same street meet."""
    at = collections.defaultdict(list)
    for i, e in enumerate(edges): at[e['a']].append(i); at[e['b']].append(i)
    alive = [True] * len(edges)
    for n in list(at):
        l = [i for i in at[n] if alive[i]]
        if len(l) != 2 or l[0] == l[1]: continue
        e, f = edges[l[0]], edges[l[1]]
        if any(e[q] != f[q] for q in ('k', 'paved', 'one', 'name')): continue
        if e['one']:
            if e['a'] == n and f['b'] == n: e, f, l = f, e, l[::-1]
            if not (e['b'] == n and f['a'] == n): continue
        else:
            if e['a'] == n: e['a'], e['b'], e['pts'] = e['b'], e['a'], e['pts'][::-1]
            if f['b'] == n: f['a'], f['b'], f['pts'] = f['b'], f['a'], f['pts'][::-1]
        if e['a'] == f['b']: continue  # (a loop)
        e['pts'] = np.vstack([e['pts'], f['pts'][1:]]); e['b'] = f['b']; e['sp'] = e['sp'] or f['sp']
        alive[l[1]] = False
        at[f['b']] = [l[0] if q == l[1] else q for q in at[f['b']]]
    return [e for e, a in zip(edges, alive) if a]


def contract(edges, least):
    """Junctions a few metres apart made one."""
    par = {}
    def find(q):
        while par.get(q, q) != q: q = par[q]
        return q
    lim = lambda e: least + (2.5 if e['k'] <= 3 else 0)
    for e in sorted(edges, key=lambda e: LineString(e['pts']).length):
        if e['k'] < 7 and LineString(e['pts']).length < lim(e):
            a, b = find(e['a']), find(e['b'])
            if a != b: par[a] = b
    grp = collections.defaultdict(list)
    for q in {v for e in edges for v in (e['a'], e['b'])}: grp[find(q)].append(q)
    pos = {}
    for r, l in grp.items(): pos[r] = tuple(np.mean([nodes[q] for q in l], axis=0))
    out = []
    for e in edges:
        a, b = find(e['a']), find(e['b'])
        p = np.array(e['pts'], 'f8')
        if a == b and LineString(p).length < 25: continue
        p[0], p[-1] = pos[a], pos[b]
        out.append({**e, 'a': a, 'b': b, 'pts': p})
    nodes.update(pos)
    return out


edges = merge_two(edges)
for _ in range(2): edges = merge_two(contract(edges, 9))
# (two edges between the same junctions, one on the other: one of them)
seen, keep = {}, []
for e in sorted(edges, key=lambda e: e['k']):
    key = (min(e['a'], e['b']), max(e['a'], e['b']))
    L = LineString(e['pts'])
    if any(abs(L.length - q.length) < 6 and L.hausdorff_distance(q) < 5 for q in seen.get(key, [])): continue
    seen.setdefault(key, []).append(L); keep.append(e)
edges = keep
for e in edges:
    g = LineString(e['pts']).simplify(0.45)
    e['pts'] = shapely.get_coordinates(g); e['len'] = g.length
edges = [e for e in edges if e['len'] > 3]
# what a car can reach and come back from (one-way streets followed): the biggest strongly connected part
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
ids = {q: i for i, q in enumerate(sorted({v for e in edges for v in (e['a'], e['b'])}))}
A, B = [], []
for e in edges:
    if e['k'] >= 7: continue
    A.append(ids[e['a']]); B.append(ids[e['b']])
    if not e['one']: A.append(ids[e['b']]); B.append(ids[e['a']])
_, lab = connected_components(coo_matrix((np.ones(len(A)), (A, B)), shape=(len(ids),) * 2), connection='strong')
big = collections.Counter(lab[A]).most_common(1)[0][0]
for e in edges: e['net'] = e['k'] < 7 and lab[ids[e['a']]] == big and lab[ids[e['b']]] == big and e['a'] != e['b']
print('edges', len(edges), 'net', sum(e['net'] for e in edges), 'km', round(sum(e['len'] for e in edges if e['net']) / 1000), 'junctions', len(ids))

# --- Buildings ------------------------------------------------------------------------------------------------
hz = np.load(os.path.join(SRC, 'heights.npz'))
Hs, Ps = hz['H'], hz['P']
tall = nd.maximum_filter(np.where(Ps > 0.35, Hs, 0), 3)
at_h = sampler(tall, float(hz['X0']), float(hz['Y1']), 2, 0)
bt = pq.read_table(os.path.join(SRC, 'buildings.parquet'), columns=['geometry', 'height', 'num_floors', 'names', 'class', 'subtype'])
geo = local(shapely.from_wkb(bt.column('geometry').to_pylist()))
bh, bf, bn, bc = (bt.column(q).to_pylist() for q in ('height', 'num_floors', 'names', 'class'))
roads = [LineString(e['pts']) for e in edges]
tree = STRtree(roads)
# the room each street has between the buildings: its half width
polys = shapely.make_valid(shapely.simplify(geo, 0.35))
centre_in = np.array([X0 + 5 < p.x < X1 - 5 and Z0 + 5 < p.y < Z1 - 5 for p in shapely.centroid(polys)])
btree = STRtree(polys)
for i, e in enumerate(edges):
    want = HALF[e['k']] * (0.8 if e['one'] and e['k'] >= 1 else 1) * (1 if e['paved'] or e['k'] >= 5 else 0.9)
    if e['k'] < 7:
        L = roads[i]
        near = btree.query(L, predicate='dwithin', distance=want + 0.6)
        if len(near):
            # (90 % of the way clear: what stands out is cut back below)
            pts = shapely.line_interpolate_point(L, np.arange(2, max(3, L.length - 1), 4))
            d = np.min([shapely.distance(pts, polys[j]) for j in near], axis=0)
            want = max(min(want, 2.3 if e['k'] >= 5 else 3.2), min(want, float(np.percentile(d, 10)) - 0.4))
    e['half'] = round(want, 1)
wide = shapely.buffer(np.array(roads), np.array([e['half'] + (0.5 if e['k'] < 7 else 0.1) for e in edges]), quad_segs=2)
wtree = STRtree(wide)
hit = collections.defaultdict(list)
for bi, ri in zip(*wtree.query(polys, predicate='intersects')): hit[bi].append(ri)
sat = np.load(os.path.join(SRC, 'sat.npz'))
sx, sy = float(sat['X0']), float(sat['Y1'])
rgb = [sampler(sat['TCI'][c].astype('f4'), sx, sy, 10) for c in range(3)]
rng = np.random.default_rng(5)
tiles = collections.defaultdict(list)
named, stats, cut, lost = [], [], 0, 0
KIND = {'church': 3, 'cathedral': 3, 'chapel': 3, 'mosque': 4, 'school': 2, 'university': 2, 'college': 2, 'hospital': 2, 'public': 2, 'government': 2, 'civic': 2, 'office': 2,
        'hotel': 2, 'commercial': 1, 'retail': 1, 'kiosk': 1, 'supermarket': 1, 'hangar': 5, 'industrial': 5, 'warehouse': 5, 'garage': 5, 'roof': 6}
main = STRtree([r for r, e in zip(roads, edges) if e['k'] <= 4])
clear = [shapely.box(a, c, b, d) for a, b, c, d in CFG['clear']]
for i in np.nonzero(centre_in)[0]:
    p = polys[i]
    if any(p.intersects(q) for q in clear): lost += 1; continue
    if i in hit:
        p = shapely.difference(p, shapely.union_all(wide[hit[i]])); cut += 1
    if p.geom_type != 'Polygon':
        parts = [q for q in getattr(p, 'geoms', []) if q.geom_type == 'Polygon']
        if not parts: lost += 1; continue
        p = max(parts, key=lambda q: q.area)
    if p.area < 7 or p.buffer(-0.9).is_empty: lost += 1; continue
    p = shapely.geometry.polygon.orient(Polygon(p.exterior).simplify(0.3), 1)
    c = shapely.get_coordinates(p)[:-1]
    if len(c) < 3: lost += 1; continue
    if len(c) > 60: c = shapely.get_coordinates(Polygon(c).simplify(1.2))[:-1][:250]
    o = p.representative_point()
    s = shapely.get_coordinates(p.segmentize(3))
    v = np.append(at_h(np.append(s[:, 0], o.x), np.append(s[:, 1], o.y)), at_h([p.centroid.x], [p.centroid.y]))
    H = float(np.percentile(v, 80)) if v.max() > 1 else 3.2
    a = p.area
    if bh[i]: H = float(bh[i])
    elif bf[i]: H = bf[i] * 3.2 + 0.6
    # (the satellite sees 4 m wide: a small hut next to a block is not a tower)
    elif a < 40: H = min(H, 4.2)
    elif a < 90: H = min(H, 8)
    elif a < 160: H = min(H, 14)
    H = max(2.6, min(120, H))
    k = KIND.get(bc[i], 0)
    if k == 0 and a > 700 and H < 7.5 and not bn[i]: k = 5
    if k == 0 and a < 420 and len(main.query(p, predicate='dwithin', distance=11)): k = 1
    q = np.array([float(f([o.x], [o.y])[0]) for f in rgb])
    # the roof's tint: the satellite's on the large ones, else the usual ones of the town
    if a > 260: tone = q / max(1, q.mean())
    else: tone = q / max(1, q.mean()) * 0.5 + 0.5
    u = rng.random()
    if tone[0] > 1.13: rc = 1 if u < 0.8 else 2  # rust, red
    elif tone[2] > 1.07: rc = 3 if u < 0.8 else 0  # blue
    else: rc = 0 if u < 0.5 else 1 if u < 0.76 else 4 if u < 0.88 else 2 if u < 0.94 else 3 if u < 0.975 else 5
    tx, tz = int((o.x - X0) // TILE), int((o.y - Z0) // TILE)
    ox, oz = X0 + TILE * (tx + 0.5), Z0 + TILE * (tz + 0.5)
    pts = np.clip(np.round((c - [ox, oz]) * 20), -32000, 32000).astype('<i2')
    tiles[tx, tz].append(struct.pack('<BBBB', k | rc << 4, len(pts), min(255, round(H * 2)), int(rng.integers(256))) + pts.tobytes())
    stats.append((H, a))
    if bn[i] and (a > 120 or H > 9): named.append([bn[i]['primary'], round(o.x), round(o.y), round(H)])
print('buildings', len(stats), 'cut', cut, 'lost', lost, 'heights', np.percentile([s[0] for s in stats], [5, 50, 90, 99, 99.9]))

# --- What stands along the streets: trees, walls, lamps, poles ------------------------------------------------
solid = STRtree([Polygon(shapely.get_coordinates(q)) if q.geom_type == 'Polygon' else q.convex_hull for q in polys])
def points(rows, gap):
    g = shapely.points([(q.x, q.y) for q in rows])
    ok = np.ones(len(g), bool)
    ok[wtree.query(shapely.buffer(g, gap), predicate='intersects')[0]] = False
    ok[solid.query(g, predicate='within')[0]] = False
    return [(q.x, q.y) for q, k in zip(g, ok) if k and X0 + 6 < q.x < X1 - 6 and Z0 + 6 < q.y < Z1 - 6]
land = T('land', ['class', 'geometry'])
trees = points([local(wkb.loads(q['geometry'])) for q in land if q['class'] == 'tree'], 0.3)
infra = T('infra', ['class', 'geometry'])
lamps = points([local(wkb.loads(q['geometry'])) for q in infra if q['class'] == 'street_lamp'], 0.05)
poles = points([local(wkb.loads(q['geometry'])) for q in infra if q['class'] in ('power_pole', 'utility_pole')], 0.05)
walls = []
allwide = [local(wkb.loads(q['geometry'])).simplify(0.5) for q in infra if q['class'] == 'wall' and True]
for g in allwide:
    for l in ([g] if g.geom_type == 'LineString' else [LineString(g.exterior)] if g.geom_type == 'Polygon' else []):
        w = wtree.query(l, predicate='intersects')
        if len(w): l = shapely.difference(l, shapely.union_all(wide[w]))
        for q in (l.geoms if hasattr(l, 'geoms') else [l]):
            if q.geom_type != 'LineString' or q.length < 2.5: continue
            c = shapely.get_coordinates(q)
            if all(inbox(p) for p in c): walls.append(c)
print('trees', len(trees), 'lamps', len(lamps), 'poles', len(poles), 'walls', len(walls))
# the woods, thick: more trees than those mapped one by one
woods = [local(wkb.loads(q['geometry'])) for q in land if q['class'] in ('wood', 'forest') and q['geometry'] and wkb.loads(q['geometry']).geom_type == 'Polygon']
wt = STRtree(woods)
gxs, gzs = np.meshgrid(np.arange(X0 + 8, X1 - 8, 11.0), np.arange(Z0 + 8, Z1 - 8, 11.0))
cand = np.column_stack([gxs.ravel(), gzs.ravel()]) + rng.uniform(-4.5, 4.5, (gxs.size, 2))
g = shapely.points(cand); ins = np.unique(wt.query(g, predicate='within')[0])
extra = points([q for q in g[ins]], 1.2)
print('trees of the woods', len(extra))
props = collections.defaultdict(lambda: [[], [], [], []])
def put(x, z):
    tx, tz = int((x - X0) // TILE), int((z - Z0) // TILE)
    return props[tx, tz], X0 + TILE * (tx + 0.5), Z0 + TILE * (tz + 0.5)
q16 = lambda v: max(-32000, min(32000, round(v * 20)))
for kind, l in ((0, trees + extra), (1, lamps), (2, poles)):
    for x, z in l:
        P, ox, oz = put(x, z); P[kind].append(struct.pack('<hh', q16(x - ox), q16(z - oz)))
for c in walls:
    P, ox, oz = put(*c[0]); c = c[:60]
    P[3].append(struct.pack('<B', len(c)) + b''.join(struct.pack('<hh', q16(x - ox), q16(z - oz)) for x, z in c))

# --- The packs: 2 km squares of 4 x 4 tiles -------------------------------------------------------------------
ntx, ntz = math.ceil((X1 - X0) / TILE), math.ceil((Z1 - Z0) / TILE)
packs = []
for f in os.listdir(OUT): os.remove(os.path.join(OUT, f))
for px in range(math.ceil(ntx / PACK)):
    for pz in range(math.ceil(ntz / PACK)):
        head, body = b'', b''
        for i in range(PACK * PACK):
            t = (px * PACK + i % PACK, pz * PACK + i // PACK)
            b = b''.join(tiles.get(t, []))
            p = props.get(t, [[], [], [], []])
            head += struct.pack('<7I', len(body), len(tiles.get(t, [])), len(b), *(len(q) for q in p))
            blob = b + b''.join(b''.join(q) for q in p)
            body += blob
        if body:
            open(os.path.join(OUT, f'b{px}_{pz}.bin'), 'wb').write(head + body); packs.append(f'{px}_{pz}')

# --- Streets, relief, ground, water ----------------------------------------------------------------------------
names = sorted({e['name'] for e in edges if e['name']})
ni = {n: i + 1 for i, n in enumerate(names)}
used = sorted({v for e in edges for v in (e['a'], e['b'])}); nid = {q: i for i, q in enumerate(used)}
pos = np.zeros((len(used), 2)); 
for e in edges: pos[nid[e['a']]], pos[nid[e['b']]] = e['pts'][0], e['pts'][-1]
buf = struct.pack('<II', len(used), len(edges)) + np.round(pos * 10).astype('<i4').tobytes()
edges.sort(key=lambda e: (not e['net'],))
for e in edges:
    fl = e['k'] | (8 if e['paved'] else 0) | (16 if e['one'] else 0) | (32 if e['net'] else 0)
    p = np.round(e['pts'] * 10).astype('i8')
    buf += struct.pack('<IIBBHBB', nid[e['a']], nid[e['b']], fl, round(e['half'] * 10), ni.get(e['name'], 0), e['sp'], min(255, len(p)))
    p = p[:255] if len(p) <= 255 else p[np.linspace(0, len(p) - 1, 255).round().astype(int)]
    buf += np.diff(p, axis=0).astype('<i2').tobytes()
open(os.path.join(OUT, 'streets.bin'), 'wb').write(buf)
hq = np.round(h * 100).astype('<u2')
nir, red = sampler(sat['B08'][0].astype('f4'), sx, sy, 10), sampler(sat['B04'][0].astype('f4'), sx, sy, 10)
a, b = nir(gx.ravel(), gz.ravel()), red(gx.ravel(), gz.ravel())
veg = np.clip(((a - b) / np.maximum(1, a + b) - 0.12) / 0.55, 0, 1).reshape(gx.shape)
sea = b''
if CFG['sea']:
    # the ocean: low and dark in the near infrared, joined to the edge of the box (not a pond inland)
    wet = (h < 1.2) & ((a < 900) | ((b - a) > 0)).reshape(gx.shape)
    wet = nd.binary_opening(wet, iterations=1)
    lab, n = nd.label(wet)
    edge = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    ocean = np.isin(lab, list(edge))
    ocean = nd.binary_closing(ocean, iterations=2) & (h < 2)
    # (nothing that the maps put on land: a street or a building is never in the sea)
    for e in edges:
        for x, z in e['pts']:
            ix, iz = round((x - X0) / STEP), round((z - Z0) / STEP)
            ocean[max(0, iz - 1):iz + 2, max(0, ix - 1):ix + 2] = False
    print('sea', round(ocean.mean() * 100, 1), '% of the box')
    sea = ocean.astype('u1').tobytes()
open(os.path.join(OUT, 'relief.bin'), 'wb').write(struct.pack('<HHHhh', nx, nz, STEP, X0, Z0) + hq.tobytes() + np.round(nd.gaussian_filter(veg, 0.6) * 255).astype('u1').tobytes() + sea)
M = 10
mx, mz = np.meshgrid(np.arange(X0 + M / 2, X1, M), np.arange(Z0 + M / 2, Z1, M))
pic = np.stack([f(mx.ravel(), mz.ravel()).reshape(mx.shape) for f in rgb], -1)
lo, hi = np.percentile(pic, [1, 99.3])
pic = np.clip((pic - lo) / (hi - lo), 0, 1) ** 0.82
Image.fromarray((pic * 255).astype('u1')).save(os.path.join(OUT, 'ground.webp'), quality=80)
water = []
for q in T('water', ['class', 'geometry', 'names']):
    g = local(wkb.loads(q['geometry']))
    nm = (q['names'] or {}).get('primary') if q['names'] else None
    if q['class'] in ('swimming_pool', 'wastewater', 'waterfall'): continue
    if g.geom_type == 'Polygon' and g.area > 60 and inbox(g.centroid.coords[0]):
        water.append(dict(n=nm, a=1, p=[[round(x, 1), round(z, 1)] for x, z in shapely.get_coordinates(g.simplify(1))[:-1] if inbox((x, z))]))
    elif g.geom_type == 'LineString' and q['class'] in ('river', 'canal') and g.length > 15:
        c = [[round(x, 1), round(z, 1)] for x, z in shapely.get_coordinates(g.simplify(1.2)) if inbox((x, z))]
        if len(c) > 1: water.append(dict(n=nm, a=0, p=c))
pitch = [[[round(x, 1), round(z, 1)] for x, z in shapely.get_coordinates(local(wkb.loads(q['geometry'])).simplify(1))[:-1]] for q in T('landuse', ['class', 'geometry']) if q['class'] == 'pitch' and all(inbox(p) for p in shapely.get_coordinates(local(wkb.loads(q['geometry']))))]
json.dump(dict(v=1, base=base, sea=bool(CFG['sea']), box=[X0, X1, Z0, Z1], tile=TILE, pack=PACK, packs=packs, names=names, water=water, pitches=pitch, buildings=len(stats), named=named),
          open(os.path.join(OUT, 'world.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
print('alt', base, base + h.max()); print({f: os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT) if f[0] != 'b' or f == 'b2_2.bin'}, 'total', sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT)))

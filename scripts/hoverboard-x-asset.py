"""Builds the HOVERBOARD-X model of the game from the designer's GLB.

    python3 scripts/hoverboard-x-asset.py path/to/fortnite_hoverboard.glb

Writes src/assets/models/hoverboardXModel.ts (the model as a GLB, gzipped and
base64 in a module: read with no network request).

"Fortnite Hoverboard" by Whitend (Sketchfab), CC-BY-4.0: credited in README.md.

The geometry, its materials and their colours are the file's own, primitive
for primitive; nothing is redrawn or simplified. Only the placement changes:

- the node transforms are applied, so every part sits where the file puts it;
- the game's frame: up is +Y, the nose (the end away from the rear thrusters)
  faces +Z, the game's forward; uniform scale so that the board is LENGTH
  metres long (the proportions stay);
- its origin where the rider's feet go: the top of the deck is 0.07 above it,
  as on every deck of the game.

Positions are stored on 16 bits and normals on 8 bits, each part within its own
box (the loader reads them back as they were).
"""
import base64
import gzip
import json
import math
import os
import struct
import sys

LENGTH = 2.6   # m, the board in the game (the classic decks are 2.3 m)
FEET = 0.07    # the rider's feet above the origin (as on every deck)
THRUSTERS = ('Point.015', 'Point.016')  # the two rear thrusters' locators in the file
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'assets', 'models', 'hoverboardXModel.ts')
FMT = {5126: 'f', 5125: 'I', 5123: 'H', 5121: 'B', 5120: 'b', 5122: 'h'}
NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


def parse_glb(path):
    b = open(path, 'rb').read()
    magic, _, _ = struct.unpack_from('<III', b, 0)
    if magic != 0x46546C67:
        raise ValueError('not a GLB file')
    jl, = struct.unpack_from('<I', b, 12)
    j = json.loads(b[20:20 + jl])
    binary = b[20 + jl + 8:]
    return j, binary


def trs(n):
    if 'matrix' in n:
        return list(n['matrix'])
    tx, ty, tz = n.get('translation', [0, 0, 0])
    sx, sy, sz = n.get('scale', [1, 1, 1])
    x, y, z, w = n.get('rotation', [0, 0, 0, 1])
    R = [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w),
         2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w),
         2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)]
    s = [sx, sy, sz]
    M = [0.0] * 16
    for c in range(3):
        for r in range(3):
            M[c * 4 + r] = R[c * 3 + r] * s[c]
    M[12], M[13], M[14], M[15] = tx, ty, tz, 1.0
    return M


def mul(A, B):
    return [sum(A[k * 4 + r] * B[c * 4 + k] for k in range(4)) for c in range(4) for r in range(4)]


def inverse3(M):
    a, b, c = M[0], M[4], M[8]
    d, e, f = M[1], M[5], M[9]
    g, h, i = M[2], M[6], M[10]
    det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
    if abs(det) < 1e-12:
        raise ValueError('singular node transform')
    inv = [(e * i - f * h), -(b * i - c * h), (b * f - c * e),
           -(d * i - f * g), (a * i - c * g), -(a * f - c * d),
           (d * h - e * g), -(a * h - b * g), (a * e - b * d)]
    return [v / det for v in inv]  # row-major of the inverse (of the 3x3 with columns M[0..10])


class Reader:
    def __init__(self, j, binary):
        self.j, self.bin = j, binary

    def acc(self, idx):
        a = self.j['accessors'][idx]
        bv = self.j['bufferViews'][a['bufferView']]
        off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        n = NCOMP[a['type']]
        fmt = FMT[a['componentType']]
        size = struct.calcsize('<' + fmt) * n
        stride = bv.get('byteStride', size)
        out = []
        for k in range(a['count']):
            v = struct.unpack_from('<' + fmt * n, self.bin, off + k * stride)
            out.append(v if n > 1 else v[0])
        return out


def read_parts(j, binary):
    """every primitive with its world-space positions, normals, indices and material"""
    parent = {}
    for i, n in enumerate(j['nodes']):
        for c in n.get('children', []):
            parent[c] = i

    def world(i):
        M = trs(j['nodes'][i])
        return M if i not in parent else mul(world(parent[i]), M)

    R = Reader(j, binary)
    parts = []
    for i, n in enumerate(j['nodes']):
        if 'mesh' not in n:
            continue
        W = world(i)
        inv = inverse3(W)  # normals: inverse transpose of the linear part
        for k, p in enumerate(j['meshes'][n['mesh']]['primitives']):
            P = R.acc(p['attributes']['POSITION'])
            N = R.acc(p['attributes']['NORMAL'])
            I = R.acc(p['indices']) if 'indices' in p else list(range(len(P)))
            pos = [(W[0] * x + W[4] * y + W[8] * z + W[12], W[1] * x + W[5] * y + W[9] * z + W[13], W[2] * x + W[6] * y + W[10] * z + W[14]) for x, y, z in P]
            nrm = []
            for x, y, z in N:
                # inverse transpose: row r of inv · (x,y,z)
                v = (inv[0] * x + inv[1] * y + inv[2] * z, inv[3] * x + inv[4] * y + inv[5] * z, inv[6] * x + inv[7] * y + inv[8] * z)
                l = math.sqrt(v[0] ** 2 + v[1] ** 2 + v[2] ** 2) or 1.0
                nrm.append((v[0] / l, v[1] / l, v[2] / l))
            parts.append({'name': f"{n['name']}_{k}", 'node': n['name'], 'pos': pos, 'nrm': nrm, 'idx': I, 'mat': p.get('material')})
    loc = {}
    for i, n in enumerate(j['nodes']):
        if n.get('name') in THRUSTERS:
            W = world(i)
            loc[n['name']] = (W[12], W[13], W[14])
    return parts, loc


def build(path):
    j, binary = parse_glb(path)
    parts, loc = read_parts(j, binary)
    lo = [math.inf] * 3
    hi = [-math.inf] * 3
    for p in parts:
        for q in p['pos']:
            for k in range(3):
                lo[k] = min(lo[k], q[k])
                hi[k] = max(hi[k], q[k])
    # the frame: the board's length is the world X; the rear is where the thrusters are (the +X end)
    S = LENGTH / (hi[0] - lo[0])
    mx = (lo[0] + hi[0]) / 2
    mz = (lo[2] + hi[2]) / 2
    top = hi[1]

    def to_game(p):
        x, y, z = p
        return ((z - mz) * S, (y - top) * S + FEET, -(x - mx) * S)

    def dir_to_game(n):
        x, y, z = n
        return (z, y, -x)

    return j, parts, loc, to_game, dir_to_game, S, lo, hi


def to_glb(j, parts, to_game, dir_to_game):
    """GLB: one node per primitive (its box, quantised), the file's materials as they are."""
    bin_ = bytearray()
    views, accs, meshes, nodes = [], [], [], []

    def view(data, target=34962):
        off = len(bin_)
        bin_.extend(data)
        bin_.extend(b'\0' * ((4 - len(bin_) % 4) % 4))
        views.append({'buffer': 0, 'byteOffset': off, 'byteLength': len(data), 'target': target})
        return len(views) - 1

    def acc(data, count, typ, comp, normalized=False, target=34962):
        a = {'bufferView': view(data, target), 'componentType': comp, 'count': count, 'type': typ}
        if normalized:
            a['normalized'] = True
        accs.append(a)
        return len(accs) - 1

    triangles = 0
    for p in parts:
        g = [to_game(q) for q in p['pos']]
        gn = [dir_to_game(n) for n in p['nrm']]
        mn = [min(v[k] for v in g) for k in range(3)]
        mx = [max(v[k] for v in g) for k in range(3)]
        span = [max(mx[k] - mn[k], 1e-6) for k in range(3)]
        P = b''.join(struct.pack('<HHH', *(round((v[k] - mn[k]) / span[k] * 65535) for k in range(3))) for v in g)
        N = b''.join(struct.pack('<bbb', *(max(-127, min(127, round(v[k] * 127))) for k in range(3))) for v in gn)
        I = struct.pack(f'<{len(p["idx"])}I', *p['idx'])
        ap = acc(P, len(g), 'VEC3', 5123, normalized=True)
        an = acc(N, len(gn), 'VEC3', 5120, normalized=True)
        ai = acc(I, len(p['idx']), 'SCALAR', 5125, target=34963)
        prim = {'attributes': {'POSITION': ap, 'NORMAL': an}, 'indices': ai, 'mode': 4}
        if p['mat'] is not None:
            prim['material'] = p['mat']
        meshes.append({'name': p['name'], 'primitives': [prim]})
        nodes.append({'name': p['name'], 'mesh': len(meshes) - 1, 'translation': mn, 'scale': span})
        triangles += len(p['idx']) // 3
    gltf = {'asset': {'version': '2.0', 'generator': 'tenza hoverboard-x-asset.py'}, 'scene': 0,
            'scenes': [{'nodes': list(range(len(nodes)))}], 'nodes': nodes, 'meshes': meshes,
            'materials': j['materials'], 'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': len(bin_)}]}
    js = json.dumps(gltf, separators=(',', ':')).encode()
    js += b' ' * ((4 - len(js) % 4) % 4)
    body = bytes(bin_)
    glb = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(body)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(body), 0x004E4942) + body
    return glb, triangles


def main():
    if len(sys.argv) != 2:
        print(__doc__)
        sys.exit(1)
    j, parts, loc, to_game, dir_to_game, S, lo, hi = build(sys.argv[1])
    glb, triangles = to_glb(j, parts, to_game, dir_to_game)
    gz = gzip.compress(glb, 9)
    g = [to_game(q) for p in parts for q in p['pos']]
    bottom = min(v[1] for v in g)
    top = max(v[1] for v in g)
    width = max(v[0] for v in g) - min(v[0] for v in g)
    thr = {k: [round(c, 4) for c in to_game(loc[k])] for k in THRUSTERS}
    with open(OUT, 'w') as f:
        f.write("// TENZA HOVERBOARD-X model: the \"Fortnite Hoverboard\" by Whitend (Sketchfab), CC-BY-4.0.\n")
        f.write("// Generated by scripts/hoverboard-x-asset.py from the GLB. Do not edit: regenerate.\n")
        f.write("// GLB, gzip, base64 (%d bytes uncompressed).\n" % len(glb))
        f.write("export const HOVER_X_BOTTOM = %.4f;\n" % bottom)
        f.write("export const HOVER_X_TOP = %.4f;\n" % top)
        f.write("export const HOVER_X_WIDTH = %.4f;\n" % width)
        f.write("export const HOVER_X_TRIANGLES = %d;\n" % triangles)
        f.write("export const HOVER_X_PARTS = %d;\n" % len(parts))
        f.write("export const HOVER_X_THRUSTERS: Record<string, [number, number, number]> = %s;\n" % json.dumps(thr))
        f.write("export default '%s';\n" % base64.b64encode(gz).decode())
    print(f"{len(parts)} primitives, {triangles} triangles, {len(glb)} bytes GLB, {len(gz)} bytes gzip, scale {S:.4f}, "
          f"bottom {bottom:.3f}, top {top:.3f}, width {width:.3f}, length {LENGTH} -> {OUT}")


if __name__ == '__main__':
    main()

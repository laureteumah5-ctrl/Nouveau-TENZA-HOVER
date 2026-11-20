"""Builds the HOVERBOARD-X model of the game from the designer's Blender file.

    python3 scripts/hoverboard-x-asset.py path/to/Hoverboard.blend

Writes src/assets/models/hoverboardXModel.ts (the model as a GLB, gzipped and
base64 in a module: read with no network request). The geometry is the file's
own, triangle for triangle (nothing decimated, nothing re-drawn); the model is
only moved and scaled into the game:

- Blender's Z (up) becomes the game's Y (up); the nose (the -X end of the
  file, the rear thrusters at +X) faces +Z, the game's forward;
- uniform scale so that the board is LENGTH metres long (the proportions stay);
- its origin where the rider's feet go: the deck's top surface (the top of the
  file's main body) is 0.07 above it, as on every deck of the game.

Materials: the file has no colours of its own (its materials are the default
grey; the vertex colours are the baked grey shading), so the model keeps them
as they are. Positions and normals are stored quantised (16 and 8 bits, each
part within its own box) and the vertices shared by identical corners merged:
the file's ~150 000 triangles weigh about a third of what they did.
"""
import base64
import gzip
import json
import math
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from blend_reader import BlendFile, Struct  # noqa: E402

LENGTH = 2.6          # m, the board in the game (the classic decks are 2.3 m)
FEET = 0.07           # the rider's feet above the origin (as on every deck)
SKIP = ('Smoke',)     # simulation domains, not geometry
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'assets', 'models', 'hoverboardXModel.ts')


def meshes(B):
    """(name, transform matrix, mesh struct, bytes) of every mesh object"""
    for old, buf in B.blocks_of('OB\x00\x00'):
        ob = Struct(B, 'Object', buf, 0)
        if ob.get('type') != 1:
            continue
        name = B.id_name(buf, 'Object')
        if name.startswith('OB' + SKIP[0]):
            continue
        data = B.block_bytes(ob.get('data'))
        if data is None:
            continue
        yield name, ob.get('obmat'), data[1]


def corners(B, mesh_bytes):
    """triangles of one mesh in its own (world) space: [(pos, normal, colour), ...]"""
    m = Struct(B, 'Mesh', mesh_bytes, 0)
    nv, npoly = m.get('totvert'), m.get('totpoly')
    mv = B.block_bytes(m.get('mvert'))[1]
    mp = B.block_bytes(m.get('mpoly'))[1]
    ml = B.block_bytes(m.get('mloop'))[1]
    e = B.end
    loopcol = None
    lay = Struct(B, 'CustomData', mesh_bytes, m.lay['ldata'][0])
    cnt, layers = lay.get('totlayer'), B.block_bytes(lay.get('layers'))
    if layers and cnt:
        cb = layers[1]
        sz = B.size_of('CustomDataLayer')
        for i in range(cnt):
            L = Struct(B, 'CustomDataLayer', cb, i * sz)
            if L.get('type') == 17:  # per-loop colours (RGBA bytes)
                d = B.block_bytes(L.get('data'))
                if d:
                    loopcol = d[1]
    co = [struct.unpack_from(e + 'fff', mv, i * 20) for i in range(nv)]
    no = [struct.unpack_from(e + 'hhh', mv, i * 20 + 12) for i in range(nv)]
    out = []
    for p in range(npoly):
        ls = struct.unpack_from(e + 'i', mp, p * 12)[0]
        lt = struct.unpack_from(e + 'i', mp, p * 12 + 4)[0]
        smooth = bool(mp[p * 12 + 9] & 1)
        loops = [struct.unpack_from(e + 'I', ml, (ls + k) * 8)[0] for k in range(lt)]
        for k in range(1, lt - 1):
            ids = (loops[0], loops[k], loops[k + 1])
            ks = (0, k, k + 1)
            pts = [co[i] for i in ids]
            if smooth:
                nrm = []
                for i in ids:
                    q = no[i]
                    l = math.sqrt(q[0] ** 2 + q[1] ** 2 + q[2] ** 2) or 1.0
                    nrm.append((q[0] / l, q[1] / l, q[2] / l))
            else:
                ux, uy, uz = (pts[1][j] - pts[0][j] for j in range(3))
                vx, vy, vz = (pts[2][j] - pts[0][j] for j in range(3))
                f = (uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx)
                l = math.sqrt(f[0] ** 2 + f[1] ** 2 + f[2] ** 2) or 1.0
                nrm = [(f[0] / l, f[1] / l, f[2] / l)] * 3
            for j in range(3):
                if loopcol is None:
                    c = (204, 204, 204)
                else:
                    o = (ls + ks[j]) * 4
                    c = (loopcol[o], loopcol[o + 1], loopcol[o + 2])
                out.append((pts[j], nrm[j], c))
    return out


def to_game(p, n, mid):
    """Blender (bx, by, bz) → game (x, y, z): Z up, the nose (-bx) to +z; uniform scale; feet on the deck's top."""
    s = mid['scale']
    x, y, z = p
    return ((-(y - mid['y']) * s), ((z - mid['top']) * s + FEET), (-(x - mid['x']) * s))


def normal_to_game(n):
    x, y, z = n
    return (-y, z, -x)


def build(path):
    B = BlendFile(path)
    parts = []
    lo = [math.inf] * 3
    hi = [-math.inf] * 3
    for name, M, mesh in meshes(B):
        tris = corners(B, mesh)
        if not tris:
            continue
        # world space (the object's matrix: axes in 0..2, 4..6, 8..10, translation 12..14)
        def world(p):
            return (M[12] + p[0] * M[0] + p[1] * M[4] + p[2] * M[8],
                    M[13] + p[0] * M[1] + p[1] * M[5] + p[2] * M[9],
                    M[14] + p[0] * M[2] + p[1] * M[6] + p[2] * M[10])
        parts.append((name, [(world(t[0]), t[1], t[2]) for t in tris]))
        for pos, _, _ in parts[-1][1]:
            for k in range(3):
                lo[k] = min(lo[k], pos[k])
                hi[k] = max(hi[k], pos[k])
    # the whole board: centred on its middle (x, y), its top (the deck) at FEET
    scale = LENGTH / (hi[0] - lo[0])
    mid = {'x': (lo[0] + hi[0]) / 2, 'y': (lo[1] + hi[1]) / 2, 'top': 0.0, 'scale': scale}
    # the deck's top: the top of the main body (the big cube of the file)
    body = [p[2] for name, tris in parts if name == 'OBCube' for p in (t[0] for t in tris)]
    mid['top'] = max(body) if body else hi[2]
    return B, parts, mid, lo, hi


def to_glb(parts, mid):
    """GLB with one node per part; positions (16 bit) and normals (8 bit) normalised within a node's box."""
    bin_ = bytearray()
    views, accs, meshes_, nodes = [], [], [], []

    def view(data, target=34962):
        off = len(bin_)
        bin_.extend(data)
        bin_.extend(b'\0' * ((4 - len(bin_) % 4) % 4))
        views.append({'buffer': 0, 'byteOffset': off, 'byteLength': len(data), 'target': target})
        return len(views) - 1

    def acc(data, count, typ, comp, normalized=False, mn=None, mx=None, target=34962):
        a = {'bufferView': view(data, target), 'componentType': comp, 'count': count, 'type': typ}
        if normalized:
            a['normalized'] = True
        if mn is not None:
            a['min'] = mn
            a['max'] = mx
        accs.append(a)
        return len(accs) - 1

    thrusters = {}
    for name, tris in parts:
        g = [(to_game(p, n, mid), normal_to_game(n), c) for p, n, c in tris]
        mn = [min(v[0][k] for v in g) for k in range(3)]
        mx = [max(v[0][k] for v in g) for k in range(3)]
        span = [max(mx[k] - mn[k], 1e-6) for k in range(3)]
        index = {}
        verts = []
        idx = []
        for pos, nrm, col in g:
            q = tuple(round((pos[k] - mn[k]) / span[k] * 65535) for k in range(3))
            nn = tuple(max(-127, min(127, round(nrm[k] * 127))) for k in range(3))
            key = (q, nn, col)
            i = index.get(key)
            if i is None:
                i = index[key] = len(verts)
                verts.append(key)
            idx.append(i)
        P = b''.join(struct.pack('<HHH', *v[0]) for v in verts)
        N = b''.join(struct.pack('<bbb', *v[1]) for v in verts)
        C = b''.join(struct.pack('<BBB', *v[2]) for v in verts)
        I = struct.pack(f'<{len(idx)}I', *idx)
        ap = acc(P, len(verts), 'VEC3', 5123, normalized=True)
        an = acc(N, len(verts), 'VEC3', 5120, normalized=True)
        ac = acc(C, len(verts), 'VEC3', 5121, normalized=True)
        ai = acc(I, len(idx), 'SCALAR', 5125, target=34963)
        meshes_.append({'name': name, 'primitives': [{'attributes': {'POSITION': ap, 'NORMAL': an, 'COLOR_0': ac}, 'indices': ai, 'mode': 4}]})
        # (the loader reads the 16-bit positions as 0 … 1: the node's box maps them back)
        nodes.append({'name': name, 'mesh': len(meshes_) - 1, 'translation': mn, 'scale': span})
        thrusters[name] = [round((mn[k] + mx[k]) / 2, 4) for k in range(3)]
    gltf = {'asset': {'version': '2.0', 'generator': 'tenza hoverboard-x-asset.py'}, 'scene': 0,
            'scenes': [{'nodes': list(range(len(nodes)))}], 'nodes': nodes, 'meshes': meshes_,
            'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': len(bin_)}]}
    js = json.dumps(gltf, separators=(',', ':')).encode()
    js += b' ' * ((4 - len(js) % 4) % 4)
    body = bytes(bin_)
    glb = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(body)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(body), 0x004E4942) + body
    return glb, thrusters


def main():
    if len(sys.argv) != 2:
        print(__doc__)
        sys.exit(1)
    B, parts, mid, lo, hi = build(sys.argv[1])
    glb, thrusters = to_glb(parts, mid)
    gz = gzip.compress(glb, 9)
    body_min = min(to_game(p, n, mid)[1] for name, tris in parts for p, n, c in tris)
    body_max = max(to_game(p, n, mid)[1] for name, tris in parts for p, n, c in tris)
    width = max(to_game(p, n, mid)[0] for name, tris in parts for p, n, c in tris) - min(to_game(p, n, mid)[0] for name, tris in parts for p, n, c in tris)
    with open(OUT, 'w') as f:
        f.write('// TENZA HOVER-X model (the designer\'s Hoverboard.blend): generated by scripts/hoverboard-x-asset.py.\n')
        f.write('// Do not edit: regenerate. GLB, gzip, base64 (%d bytes uncompressed).\n' % len(glb))
        f.write("export const HOVER_X_BOTTOM = %.4f;\n" % body_min)
        f.write("export const HOVER_X_TOP = %.4f;\n" % body_max)
        f.write("export const HOVER_X_WIDTH = %.4f;\n" % width)
        f.write("export const HOVER_X_TRIANGLES = %d;\n" % (sum(len(t) for _, t in parts) // 3))
        f.write("export const HOVER_X_PARTS = %d;\n" % len(parts))
        f.write("export const HOVER_X_THRUSTERS: Record<string, [number, number, number]> = %s;\n" % json.dumps(thrusters))
        f.write("export default '%s';\n" % base64.b64encode(gz).decode())
    print(f"{len(parts)} parts, {len(glb)} bytes GLB, {len(gz)} bytes gzip, scale {mid['scale']:.4f}, "
          f"bottom {body_min:.3f}, top {body_max:.3f}, width {width:.3f}, length {LENGTH} -> {OUT}")


if __name__ == '__main__':
    main()

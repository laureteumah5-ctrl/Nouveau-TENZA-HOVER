"""Regenerates src/assets/models/cityModels.ts from the designer's city models
(tenza_city.blend, and city_npcs.py, the script that built it):

    blender -b --factory-startup -P scripts/city-assets.py -- tenza_city.blend city_npcs.py
    (or any Python with the bpy module: python scripts/city-assets.py tenza_city.blend city_npcs.py)

What the game takes, in its own axes (y up, everything facing +z):
- the 5 cars of the .blend (sedan, taxi, police, SUV, van), as they are: per car the
  paint (coloured in the game with its palette), the glass, the trim, the lights and
  the police light bar; one wheel (tyre + rim), placed and spun by the game;
- the 5 story NPCs of the .blend as they stand (helmets, visors, accessories),
  without their hover deck (the game keeps its own), and their wireframe marker;
- the passers-by (walker, jogger, cyclist, hoverboarder) rebuilt with city_npcs.py's
  own person() in a neutral pose (arms and legs straight down) and cut at their
  joints (torso, head, upper arms, forearms, thighs, shins, feet) so the game can
  animate them; one head per hairstyle, the headband, the bike helmet, the
  backpack; the bike in three parts (frame, a wheel, the crank);
- dense parts lightened (Decimate) so that dozens of them can be drawn at once.
Colours: fixed parts carry their colour per vertex (sRGB bytes); the parts the
game colours per person (skin, shirt, trousers, hair, soles) carry a channel.
Output: gzip + base64 of a small binary (JSON header, int16 positions, int8
normals, uint8 colours / channels, uint16/32 indices).
"""
import bpy, os, sys, json, gzip, base64, math
import numpy as np
from mathutils import Matrix, Vector

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
BLEND, SCRIPT = args[0], args[1]
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'src', 'assets', 'models', 'cityModels.ts')

bpy.ops.wm.open_mainfile(filepath=os.path.abspath(BLEND))
scene = bpy.context.scene

# city_npcs.py's builders (person, bike, materials…) without its scenes / renders
src = open(SCRIPT, encoding='utf-8').read()
src = src[:src.index('def make_scene')]
src = '\n'.join(l for l in src.splitlines() if not l.startswith('sys.stdout = sys.stderr') and 'read_factory_settings' not in l)
NS = {'__file__': os.path.abspath(SCRIPT), '__name__': 'city_npcs'}
exec(compile(src, 'city_npcs.py', 'exec'), NS)

# the cars and story NPCs are evaluated in the active scene
for name in ('Vehicules', 'PNJ_Histoire', 'PNJ_Marqueurs'):
    c = bpy.data.collections[name]
    if c.name not in scene.collection.children:
        scene.collection.children.link(c)

# Blender (z up, facing -y) → game (y up, facing +z)
TO_GAME = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))

MESHES = []  # (key, dict)

def hex_of(material):
    """sRGB colour of a material: city_npcs.py names them <kind>_<RRGGBB>."""
    base = material.name.split('.')[0]
    return int(base.rsplit('_', 1)[1], 16)

def kind_of(material):
    return material.name.split('.')[0].rsplit('_', 1)[0]

def center(obj, frame):
    """Centre of obj's bounding box in `frame` (city_npcs.py bakes each part's place in its mesh)."""
    inv = frame.inverted() @ obj.matrix_world
    pts = [inv @ Vector(b) for b in obj.bound_box]
    return sum(pts, Vector()) / 8

def evaluated(obj, ratio):
    """Triangles of obj with its modifiers (and a Decimate to `ratio`), as a temporary mesh."""
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(obj.evaluated_get(dg), preserve_all_data_layers=False, depsgraph=dg)
    if ratio < 1.0 and len(me.polygons) > 24:
        tmp = bpy.data.objects.new('_dec', me)
        scene.collection.objects.link(tmp)
        mod = tmp.modifiers.new('dec', 'DECIMATE')
        mod.ratio = ratio
        mod.use_collapse_triangulate = True
        bpy.context.view_layer.update()
        dg = bpy.context.evaluated_depsgraph_get()
        me2 = bpy.data.meshes.new_from_object(tmp.evaluated_get(dg), depsgraph=dg)
        bpy.data.objects.remove(tmp)
        bpy.data.meshes.remove(me)
        me = me2
    return me

class Part:
    """Triangles gathered for one game mesh, in its frame (game axes)."""
    def __init__(self):
        self.pos, self.nor, self.col, self.chan, self.idx = [], [], [], [], []

    def add(self, obj, frame, ratio=1.0, rgb=None, chan=255):
        me = evaluated(obj, ratio)
        me.calc_loop_triangles()
        M = TO_GAME @ frame.inverted() @ obj.matrix_world
        R = M.to_3x3()
        n = len(me.vertices)
        co = np.empty(n * 3, np.float32)
        me.vertices.foreach_get('co', co)
        co = co.reshape(-1, 3)
        Mn = np.array(M)
        co = co @ Mn[:3, :3].T + Mn[:3, 3]
        nl = len(me.loops)
        lv = np.empty(nl, np.int32)
        me.loops.foreach_get('vertex_index', lv)
        cn = np.empty(nl * 3, np.float32)
        me.corner_normals.foreach_get('vector', cn)
        cn = cn.reshape(-1, 3) @ np.array(R).T
        cn /= np.maximum(1e-9, np.linalg.norm(cn, axis=1))[:, None]
        tri = np.empty(len(me.loop_triangles) * 3, np.int32)
        me.loop_triangles.foreach_get('loops', tri)
        # one vertex per (position, normal), shared by the triangles
        key = np.concatenate([lv[:, None].astype(np.float64), np.round(cn * 64)], axis=1)
        uniq, inv = np.unique(key[tri], axis=0, return_inverse=True)
        first = np.zeros(len(uniq), np.int64)
        first[inv[::-1]] = np.arange(len(inv))[::-1]
        loops = tri[first]
        base = sum(len(p) for p in self.pos)
        self.pos.append(co[lv[loops]])
        self.nor.append(cn[loops])
        self.idx.append(inv.astype(np.int64) + base)
        m = obj.data.materials[0] if obj.data.materials else None
        # parts coloured by the game per person: white here (the game's colour multiplies it)
        c = 0xFFFFFF if chan != 255 else rgb if rgb is not None else (hex_of(m) if m else 0xFFFFFF)
        self.col.append(np.tile(np.array([(c >> 16) & 255, (c >> 8) & 255, c & 255], np.uint8), (len(loops), 1)))
        self.chan.append(np.full(len(loops), chan, np.uint8))
        bpy.data.meshes.remove(me)

    def tris(self):
        return sum(len(i) for i in self.idx) // 3

def emit(key, part, colors=True, channels=False):
    if not part.pos:
        print('  (empty)', key)
        return
    pos = np.concatenate(part.pos)
    MESHES.append((key, dict(pos=pos, nor=np.concatenate(part.nor), idx=np.concatenate(part.idx),
                             col=np.concatenate(part.col) if colors else None, chan=np.concatenate(part.chan) if channels else None)))
    print(f'  {key:28s} {part.tris():6d} tris')

def base_name(o):
    return o.name.split('.')[0]

# ----------------------------------------------------------------------------------------------
# Cars
# ----------------------------------------------------------------------------------------------
WHEEL_PARTS = {'Pneu', 'Jante', 'Moyeu', 'Rayon'}
CAR_RATIO = {'Poignee': 0.25, 'Texte_POLICE': 0.45, 'Texte_TAXI': 0.6, 'Retroviseur': 0.5, 'Pare_Chocs': 0.6, 'Phare': 0.6,
             'Feu_Arriere': 0.6, 'Calandre': 0.7, 'Carrosserie': 0.85}
print('cars')
for kind in ('sedan', 'taxi', 'police', 'suv', 'van'):
    root = bpy.data.objects[f'Voiture_{kind}']
    F = root.matrix_world.copy()
    parts = {k: Part() for k in ('paint', 'glass', 'trim', 'lights', 'barRed', 'barBlue')}
    for o in root.children_recursive:
        if o.type != 'MESH' or o.hide_render or base_name(o) in WHEEL_PARTS or not o.data.materials:
            continue
        k = kind_of(o.data.materials[0])
        group = {'Peinture': 'paint', 'Vitre': 'glass', 'Phare': 'lights', 'Feu_Arriere': 'lights', 'Enseigne_Taxi': 'lights',
                 'Gyro_Rouge': 'barRed', 'Gyro_Bleu': 'barBlue'}.get(k, 'trim')
        parts[group].add(o, F, CAR_RATIO.get(base_name(o), 1.0))
    for g, p in parts.items():
        emit(f'car/{kind}/{g}', p, colors=g in ('trim', 'lights'))
    if kind == 'sedan':
        # one wheel (the front one on the +x side), centred on its axle
        W, L = 2.0, 4.5
        c = Vector((W / 2 - 0.17, -0.32 * L, 0.36))
        WF = F @ Matrix.Translation(c)
        tyre, rim = Part(), Part()
        for o in root.children_recursive:
            if o.type != 'MESH' or base_name(o) not in WHEEL_PARTS:
                continue
            if (center(o, F) - c).length > 0.45:
                continue
            (rim if base_name(o) == 'Jante' else tyre).add(o, WF, {'Pneu': 0.3, 'Jante': 0.3, 'Moyeu': 0.4}.get(base_name(o), 1.0))
        emit('car/wheel/tyre', tyre)
        emit('car/wheel/rim', rim, colors=False)

# ----------------------------------------------------------------------------------------------
# Story NPCs (as they stand in the .blend), their deck left out
# ----------------------------------------------------------------------------------------------
DECK = {'Plateau_Hover', 'LED_Plateau', 'Emetteur'}
def is_emissive(m):
    return any(n.type == 'EMISSION' for n in m.node_tree.nodes)
def is_alpha(m):
    return any(n.type == 'BSDF_TRANSPARENT' for n in m.node_tree.nodes)
print('story NPCs')
for name in ('Kaelen', 'Nova', 'Lyra', 'Sora', 'Riku'):
    root = bpy.data.objects[f'PNJ_{name}']
    F = root.matrix_world.copy()
    parts = {k: Part() for k in ('lit', 'shiny', 'glow', 'holo')}
    for o in root.children_recursive:
        if o.type != 'MESH' or base_name(o) in DECK or not o.data.materials:
            continue
        m = o.data.materials[0]
        k = kind_of(m)
        g = 'holo' if is_alpha(m) else 'glow' if is_emissive(m) else 'shiny' if k in ('Casque', 'Outil', 'Tablette', 'Couleur_PNJ') else 'lit'
        parts[g].add(o, F, 0.3 if base_name(o) == 'Capuche' else 0.5 if base_name(o) in ('Torse', 'Bassin', 'Blouse_Pans', 'Chaussure_L', 'Chaussure_R') else 1.0)
    for g, p in parts.items():
        if p.pos:
            emit(f'story/{name.lower()}/{g}', p)
mk = bpy.data.objects['Marqueur_Kaelen']
p = Part()
p.add(mk, Matrix.Translation(center(mk, Matrix.Identity(4))))
emit('story/marker', p, colors=False)

# ----------------------------------------------------------------------------------------------
# Passers-by: city_npcs.py's person() in a neutral pose, cut at the joints
# ----------------------------------------------------------------------------------------------
coll = bpy.data.collections.new('Passants_Neutres')
scene.collection.children.link(coll)
HIPS = 0.92
NEUTRAL = dict(hips=HIPS, lean=0.0, foot_L=(-0.095, 0, 0.04), foot_R=(0.095, 0, 0.04), hand_L=(-0.19, 0, 0.87), hand_R=(0.19, 0, 0.87))
two_bone = NS['two_bone']
# joints (Blender axes): same construction as person()
HIP = Vector((0, 0, HIPS))
HEAD = Vector((0, 0, HIPS + 0.8))
JOINTS = {}
for s, tag in ((-1, 'L'), (1, 'R')):
    S = Vector((0.19 * s, 0, HIPS + 0.5))
    E, Wr = two_bone(S, Vector(NEUTRAL[f'hand_{tag}']), 0.28, 0.27, (0.3 * s, 0.6, -0.2))
    J = Vector((0.095 * s, 0, HIPS - 0.02))
    K, A = two_bone(J, Vector(NEUTRAL[f'foot_{tag}']), 0.44, 0.42, (0, -1, 0))
    JOINTS[tag] = dict(S=S, E=E, J=J, K=K, A=A)
print('joints', {t: {k: tuple(round(x, 4) for x in v) for k, v in d.items()} for t, d in JOINTS.items()})

SKIN, SHIRT, PANTS, HAIR, SOLE, FIXED = 0, 1, 2, 3, 4, 255
def channel(m):
    k = kind_of(m)
    return {'Peau': SKIN, 'Haut': SHIRT, 'Manche': SHIRT, 'Pantalon': PANTS, 'Cheveux': HAIR, 'Sourcil': HAIR, 'Semelle': SOLE}.get(k, FIXED)
RATIO = {'Cheveux': 0.07, 'Afro': 0.07, 'Casquette': 0.08, 'Chignon': 0.35, 'Cheveux_Longs': 0.25, 'Torse': 0.3, 'Bassin': 0.35,
         'Tete': 0.38, 'Oeil': 0.35, 'Oreille': 0.4, 'Nez': 0.5, 'Bandeau': 0.4, 'Casque_Velo': 0.1, 'Sac_a_dos': 0.3}
def ratio_of(n):
    b = n[:-2] if n[-2:] in ('_L', '_R') else n
    if b in ('Epaule', 'Coude', 'Genou', 'Main'):
        return 0.4
    if b in ('Chaussure', 'Semelle'):
        return 0.35
    return RATIO.get(b, 1.0)

def frame_at(p):
    return Matrix.Translation(p)

def segment_of(n):
    """Joint (and side) a part of person() hangs from."""
    side = n[-1] if n[-2:] in ('_L', '_R') else ''
    b = n[:-2] if side else n
    if b in ('Torse', 'Bassin', 'Cou'):
        return 'torso', ''
    if b in ('Epaule', 'Bras', 'Manche'):
        return 'uarm', side
    if b in ('Coude', 'AvantBras', 'Main'):
        return 'farm', side
    if b in ('Cuisse', 'Genou'):
        return 'thigh', side
    if b == 'Tibia':
        return 'shin', side
    if b in ('Semelle', 'Chaussure'):
        return 'foot', side
    return 'head', ''

FRAMES = {'torso': frame_at(HIP), 'head': frame_at(HEAD)}
for tag, j in JOINTS.items():
    FRAMES[('uarm', tag)] = frame_at(j['S'])
    FRAMES[('farm', tag)] = frame_at(j['E'])
    FRAMES[('thigh', tag)] = frame_at(j['J'])
    FRAMES[('shin', tag)] = frame_at(j['K'])
    FRAMES[('foot', tag)] = frame_at(j['A'])

def person(name, **kw):
    out = NS['person'](coll, name, (0, 0, 0), pose=NEUTRAL, **kw)
    bpy.context.view_layer.update()
    return out['root']

print('passers-by')
SIDE = {'L': 'n', 'R': 'p'}  # side of the body: negative / positive x
walker = person('P_short', hair='short')
jogger = person('P_afro', hair='afro', short_sleeves=True)
HEADS = {'short': walker, 'afro': jogger, 'bun': person('P_bun', hair='bun'), 'long': person('P_long', hair='long'), 'cap': person('P_cap', hair='cap')}
for style, root in HEADS.items():
    p = Part()
    for o in root.children_recursive:
        if o.type == 'MESH' and segment_of(base_name(o))[0] == 'head':
            p.add(o, FRAMES['head'], ratio_of(base_name(o)), chan=channel(o.data.materials[0]))
    emit(f'ped/head/{style}', p, channels=True)
for sleeves, root in (('long', walker), ('short', jogger)):
    for seg in ('uarm', 'farm'):
        for tag in ('L', 'R'):
            p = Part()
            for o in root.children_recursive:
                if o.type == 'MESH' and segment_of(base_name(o)) == (seg, tag):
                    p.add(o, FRAMES[(seg, tag)], ratio_of(base_name(o)), chan=channel(o.data.materials[0]))
            emit(f'ped/{seg}_{sleeves}/{SIDE[tag]}', p, channels=True)
p = Part()
for o in walker.children_recursive:
    if o.type == 'MESH' and segment_of(base_name(o)) == ('torso', ''):
        p.add(o, FRAMES['torso'], ratio_of(base_name(o)), chan=channel(o.data.materials[0]))
emit('ped/torso', p, channels=True)
for seg in ('thigh', 'shin', 'foot'):
    for tag in ('L', 'R'):
        p = Part()
        for o in walker.children_recursive:
            if o.type == 'MESH' and segment_of(base_name(o)) == (seg, tag):
                p.add(o, FRAMES[(seg, tag)], ratio_of(base_name(o)), chan=channel(o.data.materials[0]))
        emit(f'ped/{seg}/{SIDE[tag]}', p, channels=True)

# Accessories, as city_npcs.py puts them (backpack, headband, bike helmet)
MT = Matrix.Translation(HIP)
MH = Matrix.Translation(HEAD)
acc = NS['empty']('Accessoires', coll)
xf, place, add, mat = NS['xf'], NS['place'], NS['add'], NS['mat']
bm_box, bm_torus, hair_cap = NS['bm_box'], NS['bm_torus'], NS['hair_cap']
pack = add('Sac_a_dos', xf(place(bm_box(0.26, 0.13, 0.32), (0, 0.19, 0.3)), MT), mat('Sac', 0x374151, 0.6), acc, coll, bevel=0.04, subsurf=1)
band = add('Bandeau', xf(place(bm_torus(0.165, 0.014, 32, 8), (0, 0, 0.075), scale=(1, 0.97, 1)), MH), mat('Bandeau', 0xF8FAFC, 0.6), acc, coll)
helm = add('Casque_Velo', xf(place(hair_cap(0.172, 0.0, 0.0), (0, 0.01, 0.02), scale=(1.0, 1.08, 1.05)), MH),
           mat('Casque_Velo', 0xF8FAFC, 0.3, coat=0.8), acc, coll, solidify=0.025, subsurf=1)
bpy.context.view_layer.update()
for key, o, frame in (('ped/pack', pack, FRAMES['torso']), ('ped/headband', band, FRAMES['head']), ('ped/helmet', helm, FRAMES['head'])):
    p = Part()
    p.add(o, frame, ratio_of(base_name(o)))
    emit(key, p)

# Bike: frame, one wheel (centred on its axle), the crank (centred on its axle)
bk = NS['empty']('Velo', coll)
NS['bike'](coll, bk)
bpy.context.view_layer.update()
frame, wheel, crank = Part(), Part(), Part()
WHEEL_C = Vector((0, -0.55, 0.36))
CRANK_C = Vector((0, 0.05, 0.36))
for o in bk.children_recursive:
    if o.type != 'MESH':
        continue
    b = base_name(o)
    if b in ('Roue_Velo', 'Jante_Velo', 'Moyeu_Velo', 'Rayon_Velo'):
        if (center(o, Matrix.Identity(4)) - WHEEL_C).length < 0.4:
            wheel.add(o, Matrix.Translation(WHEEL_C), 0.4 if b == 'Roue_Velo' else 0.6)
    elif b in ('Plateau', 'Manivelle', 'Pedale'):
        crank.add(o, Matrix.Translation(CRANK_C), 0.5 if b == 'Plateau' else 1.0)
    else:
        frame.add(o, Matrix.Identity(4), 0.6 if b == 'Selle' else 1.0)
emit('bike/frame', frame)
emit('bike/wheel', wheel)
emit('bike/crank', crank)

# ----------------------------------------------------------------------------------------------
# Pack: header (JSON) + binary
# ----------------------------------------------------------------------------------------------
header, blobs, off = [], [], 0
def push(arr):
    global off
    b = arr.tobytes()
    pad = (-len(b)) % 4
    blobs.append(b + b'\0' * pad)
    start = off
    off += len(b) + pad
    return start
for key, d in MESHES:
    pos, nor, idx = d['pos'], d['nor'], d['idx']
    lo, hi = pos.min(axis=0), pos.max(axis=0)
    q = np.round((pos - lo) / np.maximum(hi - lo, 1e-6) * 65535 - 32768).astype(np.int16)
    e = dict(key=key, v=len(pos), i=len(idx), min=[round(float(x), 6) for x in lo], max=[round(float(x), 6) for x in hi])
    e['pos'] = push(q)
    e['nor'] = push(np.round(nor * 127).astype(np.int8))
    if d['col'] is not None:
        e['col'] = push(d['col'])
    if d['chan'] is not None:
        e['chan'] = push(d['chan'])
    big = len(pos) > 65535
    e['idx'] = push(idx.astype(np.uint32 if big else np.uint16))
    e['i32'] = big
    header.append(e)
hjson = json.dumps(dict(meshes=header), separators=(',', ':')).encode()
pad = (-len(hjson)) % 4
data = len(hjson + b' ' * pad).to_bytes(4, 'little') + hjson + b' ' * pad + b''.join(blobs)
gz = gzip.compress(data, 9)
with open(OUT, 'w') as f:
    f.write('// TENZA city models (cars, passers-by, story NPCs): generated by scripts/city-assets.py from\n')
    f.write(f'// tenza_city.blend and city_npcs.py. Do not edit: regenerate. ({len(data)} bytes uncompressed)\n')
    f.write(f"export default '{base64.b64encode(gz).decode()}';\n")
total = sum(len(d['idx']) for _, d in MESHES) // 3
print(f'{len(MESHES)} meshes, {total} triangles, {len(data)} bytes → gzip {len(gz)} → {OUT}')

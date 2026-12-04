# -*- coding: utf-8 -*-
"""
TENZA NEW YEAR EDITION 2027 - hoverboard construit a 100 % avec bpy / bmesh.

Aucune IA de generation 3D, aucun modele importe : toute la geometrie est
calculee ici (grilles, revolutions, extrusions, balayages, modificateurs).

Lancement (Blender 5.2) :
    blender.exe -b --factory-startup --python build_tenza_hoverboard.py -- <dossier_sortie>

Produit :
    TENZA_NEW_YEAR_2027.blend   (texte, modificateurs et materiaux modifiables)
    TENZA_NEW_YEAR_2027.glb     (modele complet + materiaux + animations)
    textures/*.png              (textures carbone et grip generees)

Conventions :
    unites = metres, nez de la planche vers -Y Blender (= +Z glTF, l'avant glTF),
    roues tournant autour de leur axe X local (pivot = centre de l'essieu).
"""
import bpy, bmesh, math, os, sys, random, json, struct
import numpy as np
from mathutils import Vector, Matrix
from bpy_extras import anim_utils

# --------------------------------------------------------------------------
# Sorties
# --------------------------------------------------------------------------
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT_DIR = os.path.abspath(argv[0]) if argv else os.path.abspath(
    os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
TEX_DIR = os.path.join(OUT_DIR, 'textures')
os.makedirs(TEX_DIR, exist_ok=True)
BLEND_PATH = os.path.join(OUT_DIR, 'TENZA_NEW_YEAR_2027.blend')
GLB_PATH = os.path.join(OUT_DIR, 'TENZA_NEW_YEAR_2027.glb')

FPS, FRAME_START, FRAME_END = 24, 1, 180
REST_FRAME = 72          # tout est allume, feux d'artifice pas encore lances
TAU = 2 * math.pi


def log(*a):
    print('[TENZA]', *a)


# --------------------------------------------------------------------------
# Remise a zero de la scene
# --------------------------------------------------------------------------
for coll in (bpy.data.objects, bpy.data.meshes, bpy.data.curves, bpy.data.materials,
             bpy.data.cameras, bpy.data.lights, bpy.data.images, bpy.data.actions,
             bpy.data.worlds, bpy.data.lightprobes):
    for idb in list(coll):
        coll.remove(idb)
for c in list(bpy.data.collections):
    bpy.data.collections.remove(c)

sc = bpy.context.scene
sc.name = 'TENZA_Presentation'
sc.unit_settings.system = 'METRIC'
sc.unit_settings.scale_length = 1.0
sc.render.fps = FPS
sc.frame_start, sc.frame_end = FRAME_START, FRAME_END


def new_coll(name, parent=None):
    c = bpy.data.collections.new(name)
    (parent or sc.collection).children.link(c)
    return c


MODEL = new_coll('TENZA_NEW_YEAR_2027')
STUDIO = new_coll('STUDIO_PRESENTATION')
CAMS = new_coll('Cameras', STUDIO)
LIGHTS = new_coll('Lights', STUDIO)
SET = new_coll('Set', STUDIO)

# --------------------------------------------------------------------------
# Outils generiques (bmesh)
# --------------------------------------------------------------------------
I4 = Matrix.Identity(4)


def V(*a):
    return Vector(a)


def basis(loc, X, Y):
    """Matrice : X local -> X, Y local -> (Y orthogonalise), Z = X x Y."""
    X = Vector(X).normalized()
    Z = X.cross(Vector(Y)).normalized()
    Y = Z.cross(X).normalized()
    M = Matrix((X, Y, Z)).transposed().to_4x4()
    M.translation = Vector(loc)
    return M


def basis_z(loc, Z, Yhint):
    """Matrice : Z local -> Z, Y local aussi proche que possible de Yhint."""
    Z = Vector(Z).normalized()
    X = Vector(Yhint).cross(Z)
    if X.length < 1e-6:
        X = Vector((0, 1, 0)).cross(Z)
    X.normalize()
    Y = Z.cross(X).normalized()
    M = Matrix((X, Y, Z)).transposed().to_4x4()
    M.translation = Vector(loc)
    return M


def axis_pt(axis, a, u, v):
    if axis == 'X':
        return Vector((a, u, v))
    if axis == 'Y':
        return Vector((v, a, u))
    return Vector((u, v, a))


def revolve(bm, prof, segs=48, axis='X', closed=True, mat=0, M=I4,
            angle=TAU, start=0.0, cap_ends=False):
    """Revolution d'un profil (a = position sur l'axe, r = rayon)."""
    full = abs(angle - TAU) < 1e-9
    nst = segs if full else segs + 1
    rings = []
    for a, r in prof:
        if r <= 1e-9:
            v = bm.verts.new(M @ axis_pt(axis, a, 0.0, 0.0))
            rings.append([v] * nst)
        else:
            rings.append([bm.verts.new(M @ axis_pt(
                axis, a, r * math.cos(start + angle * s / segs),
                r * math.sin(start + angle * s / segs))) for s in range(nst)])
    faces = []
    npf = len(prof)
    for i in range(npf if closed else npf - 1):
        A, B = rings[i], rings[(i + 1) % npf]
        for s in range(segs):
            s2 = (s + 1) % nst
            uniq = []
            for v in (A[s], A[s2], B[s2], B[s]):
                if v not in uniq:
                    uniq.append(v)
            if len(uniq) >= 3:
                try:
                    f = bm.faces.new(uniq)
                    f.material_index = mat
                    faces.append(f)
                except ValueError:
                    pass
    if cap_ends and not full:
        for idx in (0, nst - 1):
            vs = []
            for ring in rings:
                if ring[idx] not in vs:
                    vs.append(ring[idx])
            if len(vs) >= 3:
                f = bm.faces.new(vs)
                f.material_index = mat
                faces.append(f)
    return faces


def torus(bm, R, r, a0=0.0, seg=48, segr=10, axis='X', M=I4, mat=0,
          angle=TAU, start=0.0, cap=False):
    prof = [(a0 + r * math.cos(TAU * k / segr), R + r * math.sin(TAU * k / segr))
            for k in range(segr)]
    return revolve(bm, prof, seg, axis, True, mat, M, angle, start, cap_ends=cap)


def prism(bm, pts, z0, z1, M=I4, mat=0):
    """Extrusion d'un contour 2D (sens anti-horaire) entre z0 et z1."""
    bot = [bm.verts.new(M @ Vector((x, y, z0))) for x, y in pts]
    top = [bm.verts.new(M @ Vector((x, y, z1))) for x, y in pts]
    fs = [bm.faces.new(top), bm.faces.new(bot[::-1])]
    n = len(pts)
    for k in range(n):
        fs.append(bm.faces.new((bot[k], bot[(k + 1) % n], top[(k + 1) % n], top[k])))
    for f in fs:
        f.material_index = mat
    return fs


def rect(w, h, cx=0.0, cy=0.0):
    return [(cx - w / 2, cy - h / 2), (cx + w / 2, cy - h / 2),
            (cx + w / 2, cy + h / 2), (cx - w / 2, cy + h / 2)]


def rrect(w, h, r, seg=3, cx=0.0, cy=0.0):
    r = min(r, w / 2 - 1e-6, h / 2 - 1e-6)
    pts = []
    for ox, oy, a0 in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90),
                       (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)):
        for s in range(seg + 1):
            a = math.radians(a0 + 90 * s / seg)
            pts.append((cx + ox + r * math.cos(a), cy + oy + r * math.sin(a)))
    return pts


def ngon(n, r, rot=90.0):
    return [(r * math.cos(math.radians(rot + 360 * k / n)),
             r * math.sin(math.radians(rot + 360 * k / n))) for k in range(n)]


def circle2d(r, n=10):
    return [(r * math.cos(TAU * k / n), r * math.sin(TAU * k / n)) for k in range(n)]


def loft(bm, rings, closed_path=False, cap=True, mat=0):
    vr = [[bm.verts.new(p) for p in ring] for ring in rings]
    m, n = len(rings[0]), len(vr)
    fs = []
    for i in range(n if closed_path else n - 1):
        A, B = vr[i], vr[(i + 1) % n]
        for k in range(m):
            fs.append(bm.faces.new((A[k], A[(k + 1) % m], B[(k + 1) % m], B[k])))
    if cap and not closed_path:
        fs.append(bm.faces.new(vr[0][::-1]))
        fs.append(bm.faces.new(vr[-1]))
    for f in fs:
        f.material_index = mat
    return fs


def sweep_rings(path, profile, ups=None, closed_path=False):
    """Anneaux de section le long d'un chemin (u = cote, v = haut)."""
    n = len(path)
    rings = []
    for i in range(n):
        if closed_path:
            t = path[(i + 1) % n] - path[i - 1]
        else:
            t = path[min(i + 1, n - 1)] - path[max(i - 1, 0)]
        t.normalize()
        up = ups[i] if ups else Vector((0, 0, 1))
        nv = t.cross(up)
        if nv.length < 1e-8:
            nv = t.cross(Vector((1, 0, 0)))
        nv.normalize()
        bv = nv.cross(t).normalized()
        rings.append([path[i] + nv * u + bv * v for u, v in profile])
    return rings


def star_prism(bm, r_out, r_in, depth, M=I4, mat=0, points=5):
    """Etoile a facettes (centre sureleve), plan XY, epaisseur vers +Z."""
    pts = []
    for k in range(points * 2):
        a = math.pi / 2 + k * math.pi / points
        r = r_out if k % 2 == 0 else r_in
        pts.append((r * math.cos(a), r * math.sin(a)))
    tc = bm.verts.new(M @ Vector((0, 0, depth)))
    bc = bm.verts.new(M @ Vector((0, 0, 0)))
    top = [bm.verts.new(M @ Vector((x, y, depth * 0.55))) for x, y in pts]
    bot = [bm.verts.new(M @ Vector((x, y, 0))) for x, y in pts]
    n = len(pts)
    fs = []
    for k in range(n):
        k2 = (k + 1) % n
        fs.append(bm.faces.new((tc, top[k], top[k2])))
        fs.append(bm.faces.new((bc, bot[k2], bot[k])))
        fs.append(bm.faces.new((bot[k], bot[k2], top[k2], top[k])))
    for f in fs:
        f.material_index = mat
    return fs


def spark_shape(bm, L, w, M=I4, mat=0):
    """Octaedre etire selon Z (etincelle / fusee)."""
    vs = [bm.verts.new(M @ Vector(p)) for p in
          ((0, 0, L), (0, 0, -L * 0.45), (w, 0, 0), (0, w, 0), (-w, 0, 0), (0, -w, 0))]
    top, bot, ring = vs[0], vs[1], vs[2:]
    for k in range(4):
        a, b = ring[k], ring[(k + 1) % 4]
        bm.faces.new((top, a, b)).material_index = mat
        bm.faces.new((bot, b, a)).material_index = mat


def bm_smooth(bm, angle_deg):
    bm.normal_update()
    lim = math.radians(angle_deg)
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        if e.is_manifold:
            e.smooth = e.calc_face_angle(0.0) <= lim


def mesh_from_bm(name, bm, mats, smooth=None, recalc=True):
    if recalc:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    if smooth is not None:
        bm_smooth(bm, smooth)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    return me


def obj(name, data, parent=None, M=None, coll=None):
    o = bpy.data.objects.new(name, data)
    (coll or MODEL).objects.link(o)
    if parent is not None:
        o.parent = parent
    if M is not None:
        o.matrix_basis = M
    return o


def mk(name, bm, mats, parent, M=None, smooth=None, recalc=True):
    return obj(name, mesh_from_bm(name + '_Mesh', bm, mats, smooth, recalc), parent, M)


def empty(name, parent=None, loc=(0, 0, 0), disp='PLAIN_AXES', size=0.04, coll=None):
    o = bpy.data.objects.new(name, None)
    (coll or MODEL).objects.link(o)
    o.empty_display_type = disp
    o.empty_display_size = size
    o.parent = parent
    o.location = loc
    return o


def bevel(o, width, segs=2, angle=30.0, limit=True, harden=True):
    m = o.modifiers.new('Bevel', 'BEVEL')
    m.width = width
    m.segments = segs
    m.limit_method = 'ANGLE' if limit else 'NONE'
    m.angle_limit = math.radians(angle)
    m.harden_normals = harden
    m.miter_outer = 'MITER_ARC'
    return m


def smooth_all(o):
    for p in o.data.polygons:
        p.use_smooth = True


# --------------------------------------------------------------------------
# Textures procedurales (numpy) -> PNG -> empaquetees dans le .blend
# --------------------------------------------------------------------------
def lin_to_srgb(c):
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(np.clip(c, 0, None), 1 / 2.4) - 0.055)


def height_to_normal(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5 * strength
    n = np.stack([-dx, -dy, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


def blur(a, axis, k=4):
    out = a.copy()
    for s in range(1, k + 1):
        out += np.roll(a, s, axis) + np.roll(a, -s, axis)
    return out / (2 * k + 1)


def gen_carbon(N=512, cells=16):
    cs = N // cells
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
    ci = (yy // cs).astype(np.int32)
    cj = (xx // cs).astype(np.int32)
    fy = (yy - ci * cs + 0.5) / cs
    fx = (xx - cj * cs + 0.5) / cs
    horiz = ((ci + cj) % 4) < 2                 # serge 2/2
    across = np.where(horiz, fy, fx)
    bulge = np.sin(np.pi * across)
    nz = np.random.default_rng(11).random((N, N)).astype(np.float32)
    streak = np.where(horiz, blur(nz, 1), blur(nz, 0))
    sheen = np.where(horiz, 1.0, 0.6)
    lin = 0.010 + 0.060 * (bulge ** 1.5) * sheen * (0.6 + 0.8 * streak)
    col = np.stack([lin * 0.92, lin * 0.97, lin * 1.10], -1)
    return lin_to_srgb(np.clip(col, 0, 1)), height_to_normal(bulge * 0.85 + 0.15 * streak, 3.0)


def gen_grip(N=512, period=32):
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
    g1 = np.abs(np.sin(np.pi * (xx + yy) / period))
    g2 = np.abs(np.sin(np.pi * (xx - yy) / period))
    knurl = np.minimum(g1, g2) ** 0.6           # moletage en diamant antiderapant
    grain = np.random.default_rng(5).random((N, N)).astype(np.float32)
    grain_b = (grain + np.roll(grain, 1, 0) + np.roll(grain, 1, 1)
               + np.roll(grain, -1, 0) + np.roll(grain, -1, 1)) / 5
    sparkle = (grain > 0.986).astype(np.float32)
    lin = 0.010 + 0.016 * knurl + 0.010 * grain_b + 0.045 * sparkle
    col = np.stack([lin, lin * 1.0, lin * 1.06], -1)
    return lin_to_srgb(np.clip(col, 0, 1)), height_to_normal(knurl * 0.7 + grain_b * 0.6, 4.0)


def image_from_array(name, arr, non_color=False):
    h, w, _ = arr.shape
    img = bpy.data.images.new(name, w, h, alpha=True)
    if non_color:
        img.colorspace_settings.name = 'Non-Color'
    rgba = np.ones((h, w, 4), np.float32)
    rgba[..., :3] = arr
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = os.path.join(TEX_DIR, name + '.png')
    img.file_format = 'PNG'
    img.save()
    img.pack()
    return img


log('Textures procedurales...')
_c, _cn = gen_carbon()
IMG_CARBON = image_from_array('T_Carbon_Twill_Color', _c)
IMG_CARBON_N = image_from_array('T_Carbon_Twill_Normal', _cn, True)
_g, _gn = gen_grip()
IMG_GRIP = image_from_array('T_Grip_AntiSlip_Color', _g)
IMG_GRIP_N = image_from_array('T_Grip_AntiSlip_Normal', _gn, True)

# --------------------------------------------------------------------------
# Materiaux (Principled BSDF + Emission)
# --------------------------------------------------------------------------
def principled(name, base, metallic=0.0, rough=0.5, emis=None, emis_str=0.0,
               coat=0.0, coat_rough=0.03, spec=0.5, aniso=0.0):
    m = bpy.data.materials.new(name)
    b = m.node_tree.nodes['Principled BSDF']
    ins = b.inputs
    ins['Base Color'].default_value = (*base, 1)
    ins['Metallic'].default_value = metallic
    ins['Roughness'].default_value = rough
    ins['Specular IOR Level'].default_value = spec
    if emis:
        ins['Emission Color'].default_value = (*emis, 1)
        ins['Emission Strength'].default_value = emis_str
    if coat:
        ins['Coat Weight'].default_value = coat
        ins['Coat Roughness'].default_value = coat_rough
    if aniso:
        ins['Anisotropic'].default_value = aniso
    m.diffuse_color = (*(emis or base), 1)
    m.metallic, m.roughness = metallic, rough
    return m


def add_image_maps(m, img_col, img_nrm, nrm_strength):
    nt = m.node_tree
    b = nt.nodes['Principled BSDF']
    t1 = nt.nodes.new('ShaderNodeTexImage')
    t1.image, t1.location = img_col, (-700, 300)
    t2 = nt.nodes.new('ShaderNodeTexImage')
    t2.image, t2.location = img_nrm, (-700, -150)
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nm.location = (-350, -150)
    nm.inputs['Strength'].default_value = nrm_strength
    nt.links.new(t1.outputs['Color'], b.inputs['Base Color'])
    nt.links.new(t2.outputs['Color'], nm.inputs['Color'])
    nt.links.new(nm.outputs['Normal'], b.inputs['Normal'])


def emission_only(name, col, strength):
    m = bpy.data.materials.new(name)
    nt = m.node_tree
    nt.nodes.remove(nt.nodes['Principled BSDF'])
    em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Color'].default_value = (*col, 1)
    em.inputs['Strength'].default_value = strength
    nt.links.new(em.outputs['Emission'], nt.nodes['Material Output'].inputs['Surface'])
    m.diffuse_color = (*col, 1)
    return m


LED_ON, GOLD_GLOW_ON, POWER_ON = 6.0, 2.0, 6.0   # intensites au repos (GLB)

M_CARBON = principled('Carbon_Fiber_Black', (0.02, 0.02, 0.022), 0.0, 0.32, coat=1.0, coat_rough=0.04)
add_image_maps(M_CARBON, IMG_CARBON, IMG_CARBON_N, 0.6)
M_GOLD = principled('Metallic_Gold', (1.0, 0.72, 0.30), 1.0, 0.22)
M_LED = principled('Electric_Blue_LED', (0.0, 0.08, 0.35), 0.0, 0.2,
                   emis=(0.0, 0.38, 1.0), emis_str=LED_ON)
M_RUBBER = principled('Rubber_Black', (0.012, 0.012, 0.013), 0.0, 0.82, spec=0.3)
M_TITAN = principled('Titanium_Silver', (0.62, 0.62, 0.65), 1.0, 0.27, aniso=0.3)
M_GOLDGLOW = principled('Golden_Emission', (1.0, 0.70, 0.25), 1.0, 0.18,
                        emis=(1.0, 0.62, 0.15), emis_str=GOLD_GLOW_ON)
M_GRIP = principled('Grip_Tape_AntiSlip', (0.02, 0.02, 0.022), 0.0, 0.95, spec=0.25)
add_image_maps(M_GRIP, IMG_GRIP, IMG_GRIP_N, 1.0)
M_POWER = principled('Power_Button_Glow', (0.0, 0.08, 0.35), 0.0, 0.2,
                     emis=(0.05, 0.55, 1.0), emis_str=POWER_ON)

# --------------------------------------------------------------------------
# Polices (Windows) - le texte reste un objet Texte modifiable
# --------------------------------------------------------------------------
def load_font(path):
    try:
        f = bpy.data.fonts.load(path, check_existing=True)
        f.pack()
        return f
    except Exception as e:
        log('police indisponible', path, e)
        return None


FONT_LOGO = load_font(r'C:\Windows\Fonts\AGENCYB.TTF') or load_font(r'C:\Windows\Fonts\bahnschrift.ttf')
FONT_SMALL = load_font(r'C:\Windows\Fonts\bahnschrift.ttf') or FONT_LOGO

# --------------------------------------------------------------------------
# Hierarchie
# --------------------------------------------------------------------------
ROOT = empty('TENZA_NEW_YEAR_2027', None, disp='ARROWS', size=0.25)
G = {}
for gname in ('MAIN_DECK', 'TOP_SURFACE', 'FRONT_WHEELS', 'REAR_WHEELS', 'WHEEL_MOTORS',
              'SUSPENSION', 'BATTERY_SYSTEM', 'POWER_BUTTON', 'LED_SYSTEM', 'TENZA_LOGO',
              'NEW_YEAR_DETAILS'):
    G[gname] = empty(gname, ROOT, size=0.06)

# --------------------------------------------------------------------------
# Forme du deck (fonction analytique partagee par toutes les pieces du dessus)
# --------------------------------------------------------------------------
DECK_B, DECK_A, DECK_YC = 0.50, 0.135, 0.38      # demi-longueur, demi-largeur, debut des arrondis
KICK_Y0, KICK_K = 0.33, 1.56                     # extremites relevees (z += k*d^2)
DECK_Z0, CONCAVE, DECK_T = 0.155, 0.005, 0.026   # hauteur du dessus, concave, epaisseur
GRIP_INSET, GRIP_LIFT, GRIP_T = 0.014, 0.0003, 0.0012
AXLE_Y, AXLE_Z, WHEEL_X, TRUCK_Y = 0.32, 0.055, 0.158, 0.305


def hw_mid(y):
    return DECK_A * (1.0 - 0.06 * (y / DECK_YC) ** 2)


def deck_top_z(x, y):
    z = DECK_Z0 + CONCAVE * (x / DECK_A) ** 2
    d = abs(y) - KICK_Y0
    if d > 0:
        z += KICK_K * d * d
    return z


def grip_top(x, y):
    return deck_top_z(x, y) + GRIP_LIFT + GRIP_T


def deck_normal(x, y):
    dzdx = 2 * CONCAVE * x / DECK_A ** 2
    d = abs(y) - KICK_Y0
    dzdy = 2 * KICK_K * d * math.copysign(1.0, y) if d > 0 else 0.0
    return Vector((-dzdx, -dzdy, 1.0)).normalized()


def outline_rows(inset=0.0, n_mid=44, n_cap=16, tip_ratio=0.12):
    b = DECK_B - inset
    hc = hw_mid(DECK_YC) - inset
    th_max = math.acos(tip_ratio)
    caps = [(DECK_YC + (b - DECK_YC) * math.sin(th_max * k / n_cap),
             hc * math.cos(th_max * k / n_cap)) for k in range(1, n_cap + 1)]
    mids = []
    for i in range(n_mid + 1):
        y = -DECK_YC + 2 * DECK_YC * i / n_mid
        mids.append((y, hw_mid(y) - inset))
    return [(-y, h) for y, h in reversed(caps)] + mids + caps


def outline_loop2d(rows):
    right = [(h, y) for y, h in rows]
    left = [(-h, y) for y, h in reversed(rows)]
    return right + [(0.0, rows[-1][0])] + left + [(0.0, rows[0][0])]


def sheet(rows, cols, zf, uvf=None):
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new('UVMap')
    grid = []
    for y, h in rows:
        grid.append([bm.verts.new((h * (-1 + 2 * j / cols), y, zf(h * (-1 + 2 * j / cols), y)))
                     for j in range(cols + 1)])
    for i in range(len(grid) - 1):
        for j in range(cols):
            bm.faces.new((grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]))
    bm.normal_update()
    for f in bm.faces:
        if f.normal.z < 0:
            f.normal_flip()
        f.smooth = True
        if uvf:
            for lp in f.loops:
                lp[uvl].uv = uvf(lp.vert.co.x, lp.vert.co.y)
    return bm


log('MAIN_DECK...')
# ---------------------------- MAIN_DECK -----------------------------------
ROWS_DECK = outline_rows(0.0)
bm = sheet(ROWS_DECK, 18, deck_top_z, lambda x, y: ((x + y) / 0.06, (y - x) / 0.06))
DECK = mk('Deck_Body', bm, [M_CARBON], G['MAIN_DECK'], recalc=False)
sol = DECK.modifiers.new('Solidify', 'SOLIDIFY')
sol.thickness, sol.offset, sol.use_even_offset, sol.use_quality_normals = DECK_T, -1.0, True, True
bevel(DECK, 0.0035, 3, 30)

# Bords metalliques dores : bande balayee tout autour du chant du deck
loop = outline_loop2d(ROWS_DECK)
path, ups = [], []
for x, y in loop:
    n = deck_normal(x, y)
    path.append(Vector((x, y, deck_top_z(x, y))) - n * (DECK_T * 0.5))
    ups.append(n)
band_prof = rrect(0.0036, 0.0146, 0.0012, 3, cx=0.0011, cy=0.0)
bm = bmesh.new()
loft(bm, sweep_rings(path, band_prof, ups, closed_path=True), closed_path=True)
mk('Deck_Gold_Rim', bm, [M_GOLD], G['MAIN_DECK'], smooth=35)

# Boulons dores lateraux (details mecaniques sur le chant)
bm = bmesh.new()
for sx in (1, -1):
    for y in (-0.2, -0.07, 0.07, 0.2):
        x = sx * hw_mid(y)
        n = deck_normal(x, y)
        mid = Vector((x, y, deck_top_z(x, y))) - n * (DECK_T * 0.5)
        o = Vector((sx, 0, 0))
        M = basis_z(mid + o * 0.0027, o, (0, 0, 1))
        loft(bm, [[M @ Vector((px, py, z)) for px, py in ngon(6, r, 0)]
                  for r, z in ((0.0029, 0.0), (0.0029, 0.0009), (0.0021, 0.0015))])
mk('Deck_Side_Bolts', bm, [M_GOLD], G['MAIN_DECK'], smooth=20)

# Ailerons aerodynamiques (diffuseur) sous le nez et la queue
bm = bmesh.new()
for s in (1, -1):
    for xf in (-0.06, -0.02, 0.02, 0.06):
        rings = []
        K = 12
        for k in range(K + 1):
            y = s * (0.365 + 0.105 * k / K)
            n = deck_normal(xf, y)
            base = Vector((xf, y, deck_top_z(xf, y))) - n * (DECK_T - 0.0012)
            bot = base - n * (0.0015 + 0.0085 * math.sin(math.pi * k / K) ** 0.7)
            rings.append([base + V(-0.0014, 0, 0), base + V(0.0014, 0, 0),
                          bot + V(0.0008, 0, 0), bot + V(-0.0008, 0, 0)])
        loft(bm, rings)
mk('Deck_Aero_Fins', bm, [M_TITAN], G['MAIN_DECK'], smooth=30)

log('TOP_SURFACE...')
# ---------------------------- TOP_SURFACE ---------------------------------
ROWS_GRIP = outline_rows(GRIP_INSET)
bm = sheet(ROWS_GRIP, 16, lambda x, y: deck_top_z(x, y) + GRIP_LIFT, lambda x, y: (x / 0.05, y / 0.05))
GRIP = mk('Grip_Pad_AntiSlip', bm, [M_GRIP], G['TOP_SURFACE'], recalc=False)
sol = GRIP.modifiers.new('Solidify', 'SOLIDIFY')
sol.thickness, sol.offset, sol.use_even_offset = GRIP_T, 1.0, True
bevel(GRIP, 0.0005, 1, 30)

# Nervures antiderapantes sur les kicks
rib_prof = [(0.003, -0.0006), (0.003, 0.0006)] + \
    [(0.003 * math.cos(math.radians(a)), 0.0006 + 0.0016 * math.sin(math.radians(a)))
     for a in (30, 60, 90, 120, 150)] + [(-0.003, 0.0006), (-0.003, -0.0006)]
bm = bmesh.new()
for s in (1, -1):
    for y0 in (0.375, 0.40, 0.425, 0.45):
        y = s * y0
        xs = [-0.055 + 0.11 * i / 12 for i in range(13)]
        p = [Vector((x, y, grip_top(x, y) - 0.0002)) for x in xs]
        loft(bm, sweep_rings(p, rib_prof, [deck_normal(x, y) for x in xs]))
mk('Grip_Kick_Ribs', bm, [M_RUBBER], G['TOP_SURFACE'], smooth=40)

# Tetes de vis des trucks (visibles sur le dessus)
bm = bmesh.new()
for x in (-0.022, 0.022):
    for s in (1, -1):
        for yy in (0.282, 0.328):
            y = s * yy
            M = Matrix.Translation((x, y, grip_top(x, y) - 0.0002))
            revolve(bm, [(0.0, 0.0), (0.0, 0.0045), (0.0009, 0.0045), (0.0016, 0.0036), (0.0018, 0.0)],
                    24, 'Z', False, 0, M)
            prism(bm, ngon(6, 0.0019, 0), 0.0016, 0.00195, M, 1)
mk('Truck_Bolts_Top', bm, [M_GOLD, M_RUBBER], G['TOP_SURFACE'], smooth=40)

log('Roues...')
# ---------------------------- ROUES ---------------------------------------
def tire_profile():
    W, RIN, ROUT, RC = 0.025, 0.0345, 0.055, 0.009
    pts = [(-W, RIN), (-W, ROUT - RC)]
    for k in range(1, 6):
        a = math.radians(180 - 90 * k / 6)
        pts.append((-W + RC + RC * math.cos(a), ROUT - RC + RC * math.sin(a)))
    pts.append((-W + RC, ROUT))
    for gx in (-0.007, 0.007):                    # rainures de bande de roulement
        pts += [(gx - 0.0014, ROUT), (gx - 0.0010, ROUT - 0.0018),
                (gx + 0.0010, ROUT - 0.0018), (gx + 0.0014, ROUT)]
    pts.append((W - RC, ROUT))
    for k in range(1, 6):
        a = math.radians(90 - 90 * k / 6)
        pts.append((W - RC + RC * math.cos(a), ROUT - RC + RC * math.sin(a)))
    pts += [(W, ROUT - RC), (W, RIN)]
    return pts


bm = bmesh.new()
revolve(bm, tire_profile(), 64, 'X', True)
TIRE_ME = mesh_from_bm('Wheel_Tire_Mesh', bm, [M_RUBBER], smooth=40)

bm = bmesh.new()
revolve(bm, [(-0.0275, 0.030), (-0.0275, 0.039), (-0.025, 0.040), (-0.025, 0.0345), (0.025, 0.0345),
             (0.025, 0.040), (0.0275, 0.039), (0.0275, 0.030), (0.024, 0.029), (-0.024, 0.029)],
        48, 'X', True)                                             # jante / tonneau
revolve(bm, [(-0.0265, 0.0), (-0.0265, 0.0085), (-0.025, 0.011), (0.019, 0.011),
             (0.0205, 0.0095), (0.0205, 0.0)], 32, 'X', False)     # moyeu
for k in range(6):                                                 # rayons turbine
    phi = TAU * k / 6
    ends = []
    for r, ang, hw, x0, x1 in ((0.0095, phi, 0.0042, 0.006, 0.0195),
                               (0.0300, phi + math.radians(16), 0.0027, 0.010, 0.0215)):
        c = Vector((0, r * math.cos(ang), r * math.sin(ang)))
        t = Vector((0, -math.sin(ang), math.cos(ang)))
        ends.append([Vector((x0, 0, 0)) + c - t * hw, Vector((x0, 0, 0)) + c + t * hw,
                     Vector((x1, 0, 0)) + c + t * hw, Vector((x1, 0, 0)) + c - t * hw])
    loft(bm, ends)
RIM_ME = mesh_from_bm('Wheel_Rim_Mesh', bm, [M_GOLD], smooth=35)

bm = bmesh.new()
torus(bm, 0.0345, 0.0013, a0=0.0277, seg=48, segr=10, axis='X')
LEDRING_ME = mesh_from_bm('Wheel_LED_Ring_Mesh', bm, [M_LED], smooth=60)

bm = bmesh.new()
revolve(bm, [(0.0215, 0.0), (0.0215, 0.0095), (0.0233, 0.0093), (0.0252, 0.0082),
             (0.0266, 0.0062), (0.0274, 0.0035), (0.0277, 0.0)], 32, 'X', False, 0)
star_prism(bm, 0.0058, 0.0025, 0.002, basis_z((0.0265, 0, 0), (1, 0, 0), (0, 0, 1)), 1)
CAP_ME = mesh_from_bm('Wheel_Cap_Mesh', bm, [M_TITAN, M_GOLD], smooth=40)

WHEEL_PIVOTS = {}
for key, x, y, grp in (('FL', WHEEL_X, -AXLE_Y, 'FRONT_WHEELS'), ('FR', -WHEEL_X, -AXLE_Y, 'FRONT_WHEELS'),
                       ('RL', WHEEL_X, AXLE_Y, 'REAR_WHEELS'), ('RR', -WHEEL_X, AXLE_Y, 'REAR_WHEELS')):
    piv = empty('Wheel_' + key, G[grp], (x, y, AXLE_Z), 'PLAIN_AXES', 0.07)
    Ml = Matrix.Rotation(0.0 if x > 0 else math.pi, 4, 'Z')   # face exterieure vers l'exterieur
    obj('Wheel_%s_Tire' % key, TIRE_ME, piv, Ml)
    obj('Wheel_%s_Rim' % key, RIM_ME, piv, Ml)
    obj('Wheel_%s_LED_Ring' % key, LEDRING_ME, piv, Ml)
    obj('Wheel_%s_Hub_Cap' % key, CAP_ME, piv, Ml)
    WHEEL_PIVOTS[key] = piv

log('Moteurs...')
# ---------------------------- WHEEL_MOTORS --------------------------------
prof = [(-0.0205, 0.0), (-0.0205, 0.021), (-0.019, 0.0245), (-0.0175, 0.0262)]
for k in range(8):
    xa = -0.016 + k * 0.004
    prof += [(xa, 0.0262), (xa, 0.0279), (xa + 0.0022, 0.0279), (xa + 0.0022, 0.0262)]
prof += [(0.0175, 0.0262), (0.019, 0.0245), (0.0205, 0.021), (0.0205, 0.0)]
bm = bmesh.new()
revolve(bm, prof, 32, 'X', False, 0)
torus(bm, 0.0252, 0.0011, a0=0.0188, seg=32, segr=8, axis='X', mat=1)
MOTOR_ME = mesh_from_bm('Wheel_Motor_Mesh', bm, [M_TITAN, M_GOLD], smooth=40)
MOTOR_X = 0.1085
MOTORS = {}
for key, x, y in (('FL', MOTOR_X, -AXLE_Y), ('FR', -MOTOR_X, -AXLE_Y),
                  ('RL', MOTOR_X, AXLE_Y), ('RR', -MOTOR_X, AXLE_Y)):
    M = Matrix.Translation((x, y, AXLE_Z)) @ Matrix.Rotation(0.0 if x > 0 else math.pi, 4, 'Z')
    MOTORS[key] = obj('Motor_' + key, MOTOR_ME, G['WHEEL_MOTORS'], M)

log('SUSPENSION...')
# ---------------------------- SUSPENSION (trucks) -------------------------
DECK_BOTTOM = DECK_Z0 - DECK_T


def shock_meshes():
    T = Vector((0.03, 0.0, 0.1215))
    B = Vector((0.072, 0.015, 0.0655))
    L = (T - B).length
    bm = bmesh.new()
    revolve(bm, [(0.0, 0.0), (0.0, 0.0042), (0.55 * L, 0.0042), (0.57 * L, 0.0026), (0.57 * L, 0.0)],
            20, 'Z', False, 0)                                    # corps d'amortisseur
    revolve(bm, [(0.5 * L, 0.0), (0.5 * L, 0.0018), (L, 0.0018), (L, 0.0)], 14, 'Z', False, 0)  # tige
    for zc in (0.0, L):                                           # rotules dorees
        revolve(bm, [(zc - 0.0028, 0.0), (zc - 0.0028, 0.0045), (zc + 0.0028, 0.0045), (zc + 0.0028, 0.0)],
                18, 'Z', False, 1)
    shock = mesh_from_bm('Suspension_Shock_Mesh', bm, [M_TITAN, M_GOLD], smooth=40)
    bm = bmesh.new()
    turns, n = 7, 7 * 20 + 1
    hp = [Vector((0.0062 * math.cos(TAU * turns * i / (n - 1)), 0.0062 * math.sin(TAU * turns * i / (n - 1)),
                  0.08 * L + 0.84 * L * i / (n - 1))) for i in range(n)]
    loft(bm, sweep_rings(hp, circle2d(0.0011, 8)))
    spring = mesh_from_bm('Suspension_Spring_Mesh', bm, [M_GOLD], smooth=60)
    return shock, spring


SHOCK_ME, SPRING_ME = shock_meshes()
for tag, s in (('F', -1), ('R', 1)):
    yb, ya = s * TRUCK_Y, s * AXLE_Y
    # platine de fixation
    bm = bmesh.new()
    prism(bm, rect(0.075, 0.08), -0.0035, 0.0035)
    o = mk('Truck_%s_Baseplate' % tag, bm, [M_TITAN], G['SUSPENSION'],
           Matrix.Translation((0, yb, DECK_BOTTOM + 0.0005 - 0.0035)))
    bevel(o, 0.002, 2, 40)
    # boitier de pivot
    bm = bmesh.new()
    loft(bm, [[V(x, yb + y, 0.098) for x, y in rect(0.034, 0.040)],
              [V(x, yb + y, DECK_BOTTOM - 0.006) for x, y in rect(0.044, 0.054)]])
    o = mk('Truck_%s_Pivot_Housing' % tag, bm, [M_TITAN], G['SUSPENSION'])
    bevel(o, 0.0015, 2, 40)
    # silentbloc
    bm = bmesh.new()
    revolve(bm, [(0.084, 0.0), (0.084, 0.0095), (0.0855, 0.011), (0.0975, 0.011), (0.099, 0.0095), (0.099, 0.0)],
            24, 'Z', False, 0, Matrix.Translation((0, yb + s * 0.006, 0)))
    mk('Truck_%s_Bushing' % tag, bm, [M_RUBBER], G['SUSPENSION'], smooth=40)
    # hanger (support de roues) + liseré doré
    bm = bmesh.new()
    prism(bm, rect(0.176, 0.022, 0, ya), AXLE_Z - 0.0085, AXLE_Z + 0.0105)
    loft(bm, [[V(x, ya + y, AXLE_Z + 0.008) for x, y in rect(0.040, 0.024)],
              [V(x, yb + s * 0.006 + y, 0.0865) for x, y in rect(0.028, 0.020)]])
    o = mk('Truck_%s_Hanger' % tag, bm, [M_TITAN], G['SUSPENSION'])
    bevel(o, 0.0015, 2, 40)
    bm = bmesh.new()
    prism(bm, rect(0.12, 0.004, 0, AXLE_Z + 0.001), -0.0004, 0.0008,
          basis((0, ya + s * 0.011, 0), (-s, 0, 0), (0, 0, 1)))
    mk('Truck_%s_Hanger_Gold_Stripe' % tag, bm, [M_GOLD], G['SUSPENSION'])
    # essieu
    bm = bmesh.new()
    revolve(bm, [(-0.18, 0.0), (-0.18, 0.0045), (0.18, 0.0045), (0.18, 0.0)], 20, 'X', False, 0,
            Matrix.Translation((0, ya, AXLE_Z)))
    mk('Truck_%s_Axle' % tag, bm, [M_TITAN], G['SUSPENSION'], smooth=40)
    # amortisseurs + ressorts
    for side, sx in (('L', 1), ('R', -1)):
        Tp = Vector((sx * 0.03, yb, DECK_BOTTOM - 0.0075))
        Bp = Vector((sx * 0.072, ya, AXLE_Z + 0.0105))
        M = basis_z(Bp, Tp - Bp, (0, 1, 0))
        obj('Shock_%s%s' % (tag, side), SHOCK_ME, G['SUSPENSION'], M)
        obj('Spring_%s%s' % (tag, side), SPRING_ME, G['SUSPENSION'], M)

log('BATTERY_SYSTEM...')
# ---------------------------- BATTERY_SYSTEM ------------------------------
BAT_Z0, BAT_Z1 = 0.090, DECK_BOTTOM + 0.0015
bm = bmesh.new()
uvl = bm.loops.layers.uv.new('UVMap')
prism(bm, rect(0.17, 0.43), BAT_Z0, BAT_Z1)
bm.normal_update()
for f in bm.faces:
    nx, ny, nz = (abs(c) for c in f.normal)
    for lp in f.loops:
        co = lp.vert.co
        lp[uvl].uv = ((co.x, co.y) if nz >= max(nx, ny) else (co.y, co.z) if nx >= ny else (co.x, co.z))
        lp[uvl].uv = (lp[uvl].uv[0] / 0.06, lp[uvl].uv[1] / 0.06)
o = mk('Battery_Box', bm, [M_CARBON], G['BATTERY_SYSTEM'])
bevel(o, 0.007, 4, limit=False)
smooth_all(o)

bm = bmesh.new()
for s in (1, -1):
    prism(bm, rect(0.176, 0.012, 0, s * 0.2195), BAT_Z0 - 0.0025, BAT_Z1 - 0.001)
o = mk('Battery_Endcaps', bm, [M_TITAN], G['BATTERY_SYSTEM'])
bevel(o, 0.003, 2, limit=False)
smooth_all(o)

bm = bmesh.new()
for s in (1, -1):
    for z in (0.097, 0.104, 0.111, 0.118):
        prism(bm, rect(0.12, 0.002, 0, s * 0.2262), z - 0.00175, z + 0.00175)
mk('Battery_Endcap_Vents', bm, [M_RUBBER], G['BATTERY_SYSTEM'])

bm = bmesh.new()
for s in (1, -1):
    for yy in (0.135, 0.15, 0.165, 0.18, 0.195):
        prism(bm, rect(0.13, 0.004, 0, s * yy), BAT_Z0 - 0.0045, BAT_Z0 + 0.0005)
o = mk('Battery_Cooling_Fins', bm, [M_TITAN], G['BATTERY_SYSTEM'])
bevel(o, 0.0008, 1, 40)

bm = bmesh.new()
for x in (-0.07, 0.07):
    for y in (-0.115, 0.0, 0.115):
        M = Matrix.Translation((x, y, BAT_Z0 + 0.0003))
        revolve(bm, [(0.0, 0.0), (0.0, 0.0035), (-0.0007, 0.0035), (-0.0013, 0.0026), (-0.0015, 0.0)],
                20, 'Z', False, 0, M)
        prism(bm, ngon(6, 0.0015, 0), -0.00158, -0.00140, M, 1)
mk('Battery_Screws', bm, [M_GOLD, M_RUBBER], G['BATTERY_SYSTEM'], smooth=40)

# port de charge (face arriere)
bm = bmesh.new()
Mp = Matrix.Translation((0.05, 0.2255, 0.108))
revolve(bm, [(0.0, 0.0), (0.0, 0.0065), (0.0040, 0.0065), (0.0045, 0.0055), (0.0045, 0.0)], 24, 'Y', False, 0, Mp)
torus(bm, 0.0066, 0.0009, a0=0.0012, seg=24, segr=8, axis='Y', M=Mp, mat=1)
revolve(bm, [(0.0045, 0.0), (0.0045, 0.0040), (0.0048, 0.0040), (0.0048, 0.0)], 20, 'Y', False, 2, Mp)
mk('Charging_Port', bm, [M_TITAN, M_GOLD, M_RUBBER], G['BATTERY_SYSTEM'], smooth=40)


def bez(p0, p1, p2, p3, n=18):
    return [(1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t * t * p2 + t ** 3 * p3
            for t in (i / (n - 1) for i in range(n))]


bm_c, bm_k = bmesh.new(), bmesh.new()
for sx in (1, -1):
    for s in (1, -1):
        p0 = V(sx * 0.055, s * 0.2255, 0.100)
        p3 = V(sx * 0.100, s * 0.300, 0.0745)
        pts = bez(p0, p0 + V(0, s * 0.03, -0.002), p3 + V(-sx * 0.015, -s * 0.03, 0.012), p3)
        loft(bm_c, sweep_rings(pts, circle2d(0.0026, 10)))
        for pa, pb in ((pts[0], pts[1]), (pts[-1], pts[-2])):          # connecteurs dores
            d = (pb - pa).normalized()
            revolve(bm_k, [(0.0, 0.0), (0.0, 0.0040), (0.007, 0.0040), (0.0085, 0.0031), (0.0085, 0.0)],
                    16, 'Z', False, 0, basis_z(pa - d * 0.001, d, (0, 0, 1)))
mk('Battery_Cables', bm_c, [M_RUBBER], G['BATTERY_SYSTEM'], smooth=60)
mk('Battery_Connectors', bm_k, [M_GOLD], G['BATTERY_SYSTEM'], smooth=40)

log('POWER_BUTTON...')
# ---------------------------- POWER_BUTTON --------------------------------
PANEL_TOP = DECK_Z0 + GRIP_LIFT + GRIP_T + 0.0021
bm = bmesh.new()
prism(bm, rrect(0.058, 0.126, 0.012, 4, 0, 0.035), PANEL_TOP - 0.0028, PANEL_TOP - 0.0003)
uvl = bm.loops.layers.uv.new('UVMap')
for f in bm.faces:
    for lp in f.loops:
        lp[uvl].uv = ((lp.vert.co.x + lp.vert.co.y) / 0.06, (lp.vert.co.y - lp.vert.co.x) / 0.06)
mk('PowerButton_Panel', bm, [M_CARBON], G['POWER_BUTTON'], smooth=30)
bm = bmesh.new()
_po, _pi = rrect(0.064, 0.132, 0.015, 4, 0, 0.035), rrect(0.057, 0.125, 0.0115, 4, 0, 0.035)
loft(bm, [[V(x, y, z) for x, y in pts] for pts, z in
          ((_po, PANEL_TOP - 0.0026), (_po, PANEL_TOP + 0.0004), (_pi, PANEL_TOP + 0.0004), (_pi, PANEL_TOP - 0.0026))],
     closed_path=True)
o = mk('PowerButton_Panel_Frame', bm, [M_TITAN], G['POWER_BUTTON'], smooth=30)
bevel(o, 0.0003, 1, 30)

BTN = Vector((0.0, 0.0, PANEL_TOP))
bm = bmesh.new()
revolve(bm, [(0.0, 0.0135), (0.0, 0.0175), (0.0013, 0.0175), (0.0021, 0.0165), (0.0021, 0.0135)],
        48, 'Z', True, 0, Matrix.Translation(BTN - V(0, 0, 0.0002)))
mk('PowerButton_Bezel', bm, [M_GOLD], G['POWER_BUTTON'], smooth=40)

bm = bmesh.new()
revolve(bm, [(0.0, 0.0), (0.0, 0.0128), (0.0018, 0.0128), (0.0024, 0.0118), (0.0028, 0.008), (0.0030, 0.0)],
        40, 'Z', False, 0)
BTN_CAP = mk('PowerButton_Cap', bm, [M_TITAN], G['POWER_BUTTON'], Matrix.Translation(BTN), smooth=40)

bm = bmesh.new()
revolve(bm, [(0.0027, 0.0055), (0.0027, 0.0068), (0.0035, 0.0068), (0.0035, 0.0055)], 30, 'Z', True, 0,
        I4, math.radians(300), math.radians(210), cap_ends=True)
prism(bm, rect(0.0076, 0.0013, -0.005, 0.0), 0.0027, 0.0037)
BTN_SYMBOL = mk('PowerButton_Symbol', bm, [M_POWER], BTN_CAP)

bm = bmesh.new()
torus(bm, 0.01315, 0.0005, a0=0.0, seg=48, segr=8, axis='Z')
BTN_RING = mk('PowerButton_LED_Ring', bm, [M_POWER], G['POWER_BUTTON'],
              Matrix.Translation(BTN + V(0, 0, 0.0009)), smooth=60)

# indicateur de batterie : cadre dore + 5 barres LED
bm = bmesh.new()
for w, h, cx, cy in ((0.0016, 0.064, -0.0155, 0.0615), (0.0016, 0.064, 0.0155, 0.0615),
                     (0.0326, 0.0016, 0.0, 0.0297), (0.0326, 0.0016, 0.0, 0.0933),
                     (0.012, 0.0032, 0.0, 0.0957)):
    prism(bm, rect(w, h, cx, cy), PANEL_TOP - 0.0002, PANEL_TOP + 0.0013)
mk('Battery_Indicator_Frame', bm, [M_GOLD], G['POWER_BUTTON'])
BARS = []
for i in range(5):
    bm = bmesh.new()
    prism(bm, rrect(0.026, 0.0078, 0.0015, 2), -0.0002, 0.0011)
    BARS.append(mk('Battery_Indicator_Bar_%d' % (i + 1), bm, [M_LED], G['POWER_BUTTON'],
                   Matrix.Translation((0.0, 0.0377 + i * 0.0115, PANEL_TOP))))

log('LED_SYSTEM...')
# ---------------------------- LED_SYSTEM ----------------------------------
rows_led = outline_rows(0.0072)
lp2 = outline_loop2d(rows_led)
path = [Vector((x, y, deck_top_z(x, y) + 0.0001)) for x, y in lp2]
led_prof = [(0.0016 * math.cos(math.radians(a)), -0.0004 + 0.0018 * math.sin(math.radians(a)))
            for a in range(0, 181, 30)]
bm = bmesh.new()
loft(bm, sweep_rings(path, led_prof, [deck_normal(x, y) for x, y in lp2], closed_path=True), closed_path=True)
LED_TOP = mk('LED_Top_Inlay', bm, [M_LED], G['LED_SYSTEM'], smooth=60)

LED_UNDER = []
for side, sx in (('Left', 1), ('Right', -1)):
    xb = sx * 0.112
    zb = deck_top_z(xb, 0.0) - DECK_T
    bm = bmesh.new()
    prism(bm, rect(0.009, 0.494, 0, 0.245), -0.003, 0.0012)
    o = mk('LED_Underglow_Housing_%s' % side, bm, [M_TITAN], G['LED_SYSTEM'],
           Matrix.Translation((xb, -0.245, zb)))
    bevel(o, 0.0008, 1, 40)
    bm = bmesh.new()
    prism(bm, rrect(0.0056, 0.49, 0.0027, 3, 0, 0.245), -0.0048, -0.0026)
    LED_UNDER.append(mk('LED_Underglow_%s' % side, bm, [M_LED], G['LED_SYSTEM'],
                        Matrix.Translation((xb, -0.245, zb)), smooth=50))

LED_BARS = []
for name, s in (('LED_Nose_Bar', -1), ('LED_Tail_Bar', 1)):
    y = s * 0.452
    n = deck_normal(0.0, y)
    pb = Vector((0, y, deck_top_z(0, y))) - n * DECK_T
    M = basis_z(pb, -n, (0, -s, 0))          # Z local vers le bas, Y local vers l'exterieur
    bm = bmesh.new()
    prism(bm, rect(0.125, 0.012), -0.0004, 0.0022)
    o = mk(name.replace('_Bar', '_Housing'), bm, [M_TITAN], G['LED_SYSTEM'], M)
    bevel(o, 0.0008, 1, 40)
    bm = bmesh.new()
    prism(bm, rrect(0.11, 0.0065, 0.003, 3), 0.0018, 0.0042)
    LED_BARS.append(mk(name, bm, [M_LED], G['LED_SYSTEM'], M, smooth=50))

MOTOR_LEDS = []
for key, mo in MOTORS.items():
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.0021)
    p = mo.matrix_basis.translation + V(0, 0, 0.0279 + 0.0008)
    MOTOR_LEDS.append(mk('LED_Motor_Status_' + key, bm, [M_LED], G['LED_SYSTEM'],
                         Matrix.Translation(p), smooth=80))

log('TENZA_LOGO + NEW_YEAR_DETAILS...')
# ---------------------------- TEXTES / LOGO -------------------------------
TOP_ROT = basis((0, 0, 0), (0, 1, 0), (-1, 0, 0))      # lecture vers +Y, haut des lettres vers -X
BOTTOM_ROT = basis((0, 0, 0), (0, 1, 0), (1, 0, 0))    # sous la planche, face vers le bas


def text_obj(name, body, font, size, extrude, bev, mat, parent, res=4, spacing=1.0):
    cu = bpy.data.curves.new(name + '_Text', 'FONT')
    cu.body = body
    if font:
        cu.font = font
    cu.size, cu.extrude = size, extrude
    cu.bevel_depth, cu.bevel_resolution, cu.resolution_u = bev, 2, res
    cu.align_x, cu.align_y = 'CENTER', 'CENTER'
    cu.space_character = spacing
    cu.materials.append(mat)
    return obj(name, cu, parent)


def place_text(o, rot, cx, cy, z):
    o.matrix_basis = Matrix.Translation((cx, cy, z)) @ rot
    bpy.context.view_layer.update()
    bb = [Vector(c) for c in o.bound_box]
    lc = sum(bb, Vector()) / 8.0
    wc = rot.to_3x3() @ Vector((lc.x, lc.y, 0.0))
    o.matrix_basis = Matrix.Translation((cx - wc.x, cy - wc.y, z)) @ rot


LOGO_Y = -0.17
EMB_X, TXT_X, ED_X = -0.0375, 0.0155, 0.053

t_logo = text_obj('TENZA_Logo_Text', 'TENZA', FONT_LOGO, 0.075, 0.0011, 0.0004, M_GOLDGLOW,
                  G['TENZA_LOGO'], 5, 1.08)
place_text(t_logo, TOP_ROT, TXT_X, LOGO_Y, grip_top(0.04, LOGO_Y) + 0.0015 - 0.0002)

# embleme geometrique : badge hexagonal + ailes, coeur "T" lumineux
EMB_POS = Vector((EMB_X, LOGO_Y, grip_top(EMB_X - 0.02, LOGO_Y) - 0.0002))
EMB_M = Matrix.Translation(EMB_POS) @ TOP_ROT
bm = bmesh.new()
outer, inner = ngon(6, 0.021, 90), ngon(6, 0.0165, 90)
loft(bm, [[V(x, y, z) for x, y in pts] for pts, z in ((outer, 0.0), (outer, 0.0022), (inner, 0.0022), (inner, 0.0))],
     closed_path=True)
for sgn in (1, -1):
    prism(bm, [(sgn * 0.0235, -0.0012), (sgn * 0.052, -0.0004), (sgn * 0.052, 0.0004), (sgn * 0.0235, 0.0016)]
          if sgn > 0 else
          [(sgn * 0.0235, 0.0016), (sgn * 0.052, 0.0004), (sgn * 0.052, -0.0004), (sgn * 0.0235, -0.0012)],
          0.0, 0.0015)
    prism(bm, [(sgn * 0.0245, -0.0058), (sgn * 0.044, -0.0052), (sgn * 0.044, -0.0046), (sgn * 0.0245, -0.0040)]
          if sgn > 0 else
          [(sgn * 0.0245, -0.0040), (sgn * 0.044, -0.0046), (sgn * 0.044, -0.0052), (sgn * 0.0245, -0.0058)],
          0.0, 0.0012)
EMB_FRAME = mk('TENZA_Logo_Emblem_Frame', bm, [M_GOLD], G['TENZA_LOGO'], EMB_M, smooth=25)

bm = bmesh.new()
prism(bm, rect(0.021, 0.0042, 0, 0.0064), 0.0, 0.0028)
prism(bm, [(-0.0032, 0.0046), (0.0, -0.0118), (0.0032, 0.0046)], 0.0, 0.0028)
prism(bm, [(-0.0022, 0.0002), (0.0, -0.0118), (0.0022, 0.0002)], 0.0028, 0.0034)
EMB_CORE = mk('TENZA_Logo_Emblem_Core', bm, [M_GOLDGLOW], G['TENZA_LOGO'], EMB_M, smooth=25)

bm = bmesh.new()
torus(bm, 0.026, 0.0009, a0=0.0, seg=48, segr=8, axis='Z')
EMB_HALO = mk('TENZA_Logo_Halo', bm, [M_GOLDGLOW], G['TENZA_LOGO'],
              Matrix.Translation(EMB_POS + V(0, 0, 0.0012)), smooth=60)

t_ed = text_obj('NewYear_Edition_Text', 'NEW YEAR EDITION 2027', FONT_SMALL, 0.0165, 0.0004, 0.00015,
                M_TITAN, G['NEW_YEAR_DETAILS'], 2, 1.15)
t_ed.data.bevel_resolution = 1
place_text(t_ed, TOP_ROT, ED_X, LOGO_Y, grip_top(ED_X + 0.008, LOGO_Y) + 0.00055 - 0.0001)

t_2027 = text_obj('NewYear_2027_Text', '2027', FONT_LOGO, 0.095, 0.0012, 0.0004, M_GOLDGLOW,
                  G['NEW_YEAR_DETAILS'], 5, 1.12)
place_text(t_2027, TOP_ROT, 0.0, 0.19, grip_top(0.035, 0.19) + 0.0016 - 0.0002)

# dessous (boitier batterie)
t_under = text_obj('TENZA_Logo_Underside', 'TENZA', FONT_LOGO, 0.05, 0.0005, 0.0002, M_GOLD,
                   G['TENZA_LOGO'], 4, 1.08)
place_text(t_under, BOTTOM_ROT, 0.012, 0.0, BAT_Z0 - 0.0007 + 0.0001)
t_under_ed = text_obj('NewYear_Edition_Underside', 'NEW YEAR EDITION 2027', FONT_SMALL, 0.011, 0.0003,
                      0.0001, M_GOLD, G['NEW_YEAR_DETAILS'], 2, 1.15)
t_under_ed.data.bevel_resolution = 1
place_text(t_under_ed, BOTTOM_ROT, -0.03, 0.0, BAT_Z0 - 0.0004 + 0.0001)

# etoiles decoratives (une etoile = un objet, pour l'animation de scintillement)
bm = bmesh.new()
star_prism(bm, 1.0, 0.45, 0.18)
STAR_ME = mesh_from_bm('NewYear_Star_Mesh', bm, [M_GOLD], smooth=10)
STARS = []
for i, (x, y, r) in enumerate(((-0.085, -0.405, 0.012), (0.085, -0.405, 0.012), (-0.085, 0.405, 0.012),
                               (0.085, 0.405, 0.012), (0.0, 0.305, 0.0125), (-0.058, 0.135, 0.0075),
                               (0.058, 0.25, 0.0075), (-0.0375, -0.262, 0.0065), (-0.0375, -0.078, 0.0065))):
    n = deck_normal(x, y)
    M = basis_z(Vector((x, y, grip_top(x, y) - 0.0003)), n, (-1, 0, 0)) @ Matrix.Scale(r, 4)
    STARS.append(obj('NewYear_Star_%02d' % (i + 1), STAR_ME, G['NEW_YEAR_DETAILS'], M))
for i, (x, y, r) in enumerate(((0.012, 0.078, 0.008), (0.012, -0.078, 0.008))):
    M = basis_z(Vector((x, y, BAT_Z0 + 0.0002)), (0, 0, -1), (1, 0, 0)) @ Matrix.Scale(r, 4)
    obj('NewYear_Star_Underside_%02d' % (i + 1), STAR_ME, G['NEW_YEAR_DETAILS'], M)

# feux d'artifice dores (caches au repos : echelle ~0)
FW = empty('Golden_Fireworks', G['NEW_YEAR_DETAILS'], size=0.05)
bm = bmesh.new()
spark_shape(bm, 0.02, 0.0055)
SPARK_ME = mesh_from_bm('Firework_Spark_Mesh', bm, [M_GOLDGLOW])
bm = bmesh.new()
spark_shape(bm, 0.03, 0.006)
ROCKET_ME = mesh_from_bm('Firework_Rocket_Mesh', bm, [M_GOLDGLOW])
bm = bmesh.new()
bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
FLASH_ME = mesh_from_bm('Firework_Flash_Mesh', bm, [M_GOLDGLOW], smooth=80)

HIDE = 0.001
BURSTS = [  # centre, image d'explosion, nb, rayon, depart fusee, image de lancement
    (V(-0.02, -0.22, 0.55), 96, 26, 0.20, (-0.085, -0.405), 78),
    (V(0.03, 0.22, 0.62), 112, 26, 0.22, (0.085, 0.405), 94),
    (V(0.0, 0.0, 0.78), 130, 36, 0.30, (0.0, 0.19), 110),
]
FW_OBJS = []   # (objet, liste de cles)
rng = random.Random(2027)
for bi, (cen, fb, nsp, R, (sx0, sy0), fl) in enumerate(BURSTS):
    start = Vector((sx0, sy0, grip_top(sx0, sy0) + 0.01))
    d = (cen - start).normalized()
    ro = obj('Firework_Rocket_%d' % (bi + 1), ROCKET_ME, FW, basis_z(start, d, (0, 1, 0)) @ Matrix.Scale(HIDE, 4))
    FW_OBJS.append((ro, [(fl - 1, start, HIDE), (fl, start, 1.0), (fb - 2, cen - d * 0.02, 1.0), (fb, cen, HIDE)]))
    fo = obj('Firework_Flash_%d' % (bi + 1), FLASH_ME, FW, Matrix.Translation(cen) @ Matrix.Scale(HIDE, 4))
    FW_OBJS.append((fo, [(fb - 1, cen, HIDE), (fb + 1, cen, 0.045 + 0.01 * bi), (fb + 6, cen, HIDE)]))
    for k in range(nsp):
        z = 1 - 2 * (k + 0.5) / nsp
        rr = math.sqrt(max(0.0, 1 - z * z))
        ph = k * math.pi * (3 - math.sqrt(5)) + rng.uniform(-0.25, 0.25)
        dv = Vector((rr * math.cos(ph), rr * math.sin(ph), z)).normalized()
        sp = R * rng.uniform(0.85, 1.1)
        so = obj('Firework_Spark_B%d_%02d' % (bi + 1, k + 1), SPARK_ME, FW,
                 basis_z(cen, dv, (0, 0, 1) if abs(dv.z) < 0.95 else (0, 1, 0)) @ Matrix.Scale(HIDE, 4))
        g = V(0, 0, 1)
        FW_OBJS.append((so, [(fb - 1, cen, HIDE), (fb, cen, 0.7),
                             (fb + 10, cen + dv * sp * 0.75 - g * 0.01, 1.0),
                             (fb + 22, cen + dv * sp - g * 0.06, 0.75),
                             (fb + 32, cen + dv * sp * 1.08 - g * 0.13, HIDE)]))

# --------------------------------------------------------------------------
# ANIMATIONS
# --------------------------------------------------------------------------
log('Animations...')


def bind(idb, act, id_type='OBJECT'):
    ad = idb.animation_data_create()
    ad.action = act
    slot = act.slots.new(id_type=id_type, name=idb.name)
    ad.action_slot = slot
    return slot


def fcurves_of(idb):
    ad = idb.animation_data
    cb = anim_utils.action_get_channelbag_for_slot(ad.action, ad.action_slot)
    return list(cb.fcurves) if cb else []


def set_interp(idb, interp):
    for fc in fcurves_of(idb):
        for kp in fc.keyframe_points:
            kp.interpolation = interp


def key_scale(o, frame, s):
    o.scale = s if isinstance(s, (tuple, list, Vector)) else (s, s, s)
    o.keyframe_insert('scale', frame=frame)


def key_loc(o, frame, p):
    o.location = p
    o.keyframe_insert('location', frame=frame)


# 1) Rotation independante des 4 roues (1 tour / seconde, boucle parfaite)
for key, piv in WHEEL_PIVOTS.items():
    act = bpy.data.actions.new('Wheel_%s_Spin' % key)
    bind(piv, act)
    piv.rotation_euler = (0, 0, 0)
    piv.keyframe_insert('rotation_euler', index=0, frame=1)
    piv.rotation_euler = (TAU, 0, 0)
    piv.keyframe_insert('rotation_euler', index=0, frame=1 + FPS)
    set_interp(piv, 'LINEAR')
    for fc in fcurves_of(piv):
        fc.modifiers.new('CYCLES')
    piv.rotation_euler = (0, 0, 0)

# 2) Bouton Power : appui + anneau LED
act = bpy.data.actions.new('TENZA_PowerButton_Press')
bind(BTN_CAP, act)
key_loc(BTN_CAP, 1, BTN)
key_loc(BTN_CAP, 4, BTN - V(0, 0, 0.0013))
key_loc(BTN_CAP, 8, BTN)
bind(BTN_SYMBOL, act)
for f, s in ((1, 1.0), (5, 0.85), (9, 1.18), (12, 1.0)):
    key_scale(BTN_SYMBOL, f, s)
bind(BTN_RING, act)
for f, s in ((5, HIDE), (8, 1.12), (11, 1.0)):
    key_scale(BTN_RING, f, s)

# 3) Allumage des LED (compatible glTF : apparition par echelle / montee)
act = bpy.data.actions.new('TENZA_LED_PowerOn')
for o in LED_UNDER:
    bind(o, act)
    key_scale(o, 10, (1, HIDE, 1))
    key_scale(o, 26, (1, 1, 1))
    set_interp(o, 'LINEAR')
for o, f0 in zip(LED_BARS, (12, 22)):
    bind(o, act)
    key_scale(o, f0, (HIDE, 1, 1))
    key_scale(o, f0 + 6, (1, 1, 1))
for i, key in enumerate(('FL', 'FR', 'RL', 'RR')):
    o = bpy.data.objects['Wheel_%s_LED_Ring' % key]
    bind(o, act)
    f0 = 16 + 2 * i
    key_scale(o, f0, HIDE)
    key_scale(o, f0 + 5, 1.15)
    key_scale(o, f0 + 8, 1.0)
bind(LED_TOP, act)
key_loc(LED_TOP, 14, (0, 0, -0.004))
key_loc(LED_TOP, 30, (0, 0, 0))
for i, o in enumerate(MOTOR_LEDS):
    bind(o, act)
    key_scale(o, 20 + i, HIDE)
    key_scale(o, 24 + i, 1.0)
for i, o in enumerate(BARS):
    bind(o, act)
    key_scale(o, 30 + 3 * i, HIDE)
    key_scale(o, 33 + 3 * i, 1.1)
    key_scale(o, 35 + 3 * i, 1.0)

# 4) Animation lumineuse du logo TENZA
act = bpy.data.actions.new('TENZA_Logo_Glow')
bind(EMB_CORE, act)
base_rot = EMB_CORE.rotation_euler.copy()
for f, extra in ((30, 0.0), (54, TAU)):
    EMB_CORE.rotation_euler = (base_rot.x, base_rot.y, base_rot.z + extra)
    EMB_CORE.keyframe_insert('rotation_euler', index=2, frame=f)
bind(EMB_FRAME, act)
for f, s in ((30, 1.0), (42, 1.18), (54, 1.0)):
    key_scale(EMB_FRAME, f, s)
bind(t_logo, act)
for f, s in ((32, 1.0), (44, 1.06), (56, 1.0)):
    key_scale(t_logo, f, s)
bind(EMB_HALO, act)
for f, s in ((35, HIDE), (36, 0.4), (52, 2.4), (53, HIDE)):
    key_scale(EMB_HALO, f, s)

# 5) Golden Fireworks
act = bpy.data.actions.new('TENZA_Golden_Fireworks')
for o, keys in FW_OBJS:
    bind(o, act)
    for f, p, s in keys:
        key_loc(o, f, p)
        key_scale(o, f, s)
for i, o in enumerate(STARS):
    bind(o, act)
    r = o.scale[0]
    for fb in (96, 112, 130):
        f0 = fb + (i % 4)
        key_scale(o, f0, r)
        key_scale(o, f0 + 4, r * 1.45)
        key_scale(o, f0 + 10, r)
bind(t_2027, act)
for fb in (96, 112, 130):
    key_scale(t_2027, fb + 2, 1.0)
    key_scale(t_2027, fb + 6, 1.12)
    key_scale(t_2027, fb + 14, 1.0)


# Animations d'intensite lumineuse des materiaux (rendu Blender)
def anim_emission(mat, keys):
    nt = mat.node_tree
    act = bpy.data.actions.new('MAT_%s_Emission' % mat.name)
    bind(nt, act, 'NODETREE')
    sock = nt.nodes['Principled BSDF'].inputs['Emission Strength']
    for f, v in keys:
        sock.default_value = v
        sock.keyframe_insert('default_value', frame=f)


anim_emission(M_POWER, [(1, 0.0), (5, 0.0), (8, 14.0), (14, POWER_ON)])
anim_emission(M_LED, [(1, 0.0), (11, 0.0), (13, 7.0), (14, 1.0), (16, 9.0), (17, 2.5), (24, 11.0), (36, LED_ON)])
anim_emission(M_GOLDGLOW, [(1, 0.0), (30, 0.0), (42, 12.0), (56, GOLD_GLOW_ON),
                           (96, GOLD_GLOW_ON), (97, 7.0), (108, GOLD_GLOW_ON),
                           (112, GOLD_GLOW_ON), (113, 7.0), (124, GOLD_GLOW_ON),
                           (130, GOLD_GLOW_ON), (131, 9.0), (146, GOLD_GLOW_ON)])

# --------------------------------------------------------------------------
# SCENE DE PRESENTATION
# --------------------------------------------------------------------------
log('Studio...')
WORLD_COL = (0.004, 0.005, 0.009)
world = bpy.data.worlds.new('Studio_Dark_World')
sc.world = world
if world.node_tree is None:
    world.use_nodes = True
bg = world.node_tree.nodes.get('Background')
bg.inputs['Color'].default_value = (*WORLD_COL, 1)
bg.inputs['Strength'].default_value = 1.0

# sol reflechissant (fondu vers le noir, transparent vu de dessous pour la vue de dessous)
m = bpy.data.materials.new('Studio_Floor_Reflective')
nt = m.node_tree
b = nt.nodes['Principled BSDF']
b.inputs['Base Color'].default_value = (0.008, 0.009, 0.012, 1)
b.inputs['Roughness'].default_value = 0.16
b.inputs['Specular IOR Level'].default_value = 0.8
tc = nt.nodes.new('ShaderNodeTexCoord')
vl = nt.nodes.new('ShaderNodeVectorMath')
vl.operation = 'LENGTH'
mr = nt.nodes.new('ShaderNodeMapRange')
mr.inputs['From Min'].default_value, mr.inputs['From Max'].default_value = 1.8, 6.5
em = nt.nodes.new('ShaderNodeEmission')
em.inputs['Color'].default_value = (*WORLD_COL, 1)
mix1 = nt.nodes.new('ShaderNodeMixShader')
geo = nt.nodes.new('ShaderNodeNewGeometry')
tr = nt.nodes.new('ShaderNodeBsdfTransparent')
mix2 = nt.nodes.new('ShaderNodeMixShader')
L = nt.links
L.new(tc.outputs['Object'], vl.inputs[0])
L.new(vl.outputs['Value'], mr.inputs['Value'])
L.new(mr.outputs['Result'], mix1.inputs['Fac'])
L.new(b.outputs['BSDF'], mix1.inputs[1])
L.new(em.outputs['Emission'], mix1.inputs[2])
L.new(geo.outputs['Backfacing'], mix2.inputs['Fac'])
L.new(mix1.outputs['Shader'], mix2.inputs[1])
L.new(tr.outputs['BSDF'], mix2.inputs[2])
L.new(mix2.outputs['Shader'], nt.nodes['Material Output'].inputs['Surface'])
M_FLOOR = m
bm = bmesh.new()
bmesh.ops.create_circle(bm, cap_ends=True, segments=96, radius=7.0)
bm.normal_update()
for f in bm.faces:
    if f.normal.z < 0:
        f.normal_flip()
obj('Studio_Floor', mesh_from_bm('Studio_Floor_Mesh', bm, [M_FLOOR], recalc=False), None,
    Matrix.Translation((0, 0, -0.0004)), SET)

# anneaux neon (Emission) en arriere-plan
M_NEON_B = emission_only('Studio_Neon_Blue', (0.05, 0.35, 1.0), 7.0)
M_NEON_G = emission_only('Studio_Neon_Gold', (1.0, 0.60, 0.15), 5.0)
HERO_LOC = Vector((1.55, -1.75, 0.95))
for name, R, pos, mat in (('Studio_Neon_Ring_Blue', 1.05, V(-1.7, 1.9, 1.05), M_NEON_B),
                          ('Studio_Neon_Ring_Gold', 1.35, V(-2.15, 2.35, 1.2), M_NEON_G)):
    bm = bmesh.new()
    torus(bm, R, 0.012, 0.0, 128, 12, 'Z')
    face = HERO_LOC - pos
    face.z = 0
    obj(name, mesh_from_bm(name + '_Mesh', bm, [mat], smooth=60), None, basis_z(pos, face, (0, 0, 1)), SET)

# boites a lumiere invisibles a la camera (reflets sur l'or / le titane)
M_SOFT = emission_only('Studio_Softbox', (1.0, 0.97, 0.92), 1.6)
for name, pos, size in (('Studio_Softbox_Top', V(0.4, -0.6, 2.2), (2.2, 1.2)),
                        ('Studio_Softbox_Side', V(2.2, 0.3, 1.0), (1.4, 0.8))):
    bm = bmesh.new()
    prism(bm, rect(*size), 0.0, 0.001)
    o = obj(name, mesh_from_bm(name + '_Mesh', bm, [M_SOFT]), None,
            basis_z(pos, Vector((0, 0, 0.1)) - pos, (0, 0, 1)), SET)
    o.visible_camera = False
    o.visible_shadow = False


def area_light(name, loc, target, energy, color, size, size_y=None, shape='SQUARE'):
    ld = bpy.data.lights.new(name, 'AREA')
    ld.energy, ld.color = energy, color
    ld.shape = 'RECTANGLE' if size_y else shape
    ld.size = size
    if size_y:
        ld.size_y = size_y
    o = obj(name, ld, None, basis_z(Vector(loc), Vector(loc) - Vector(target), (0, 0, 1)), LIGHTS)
    o.visible_camera = False
    return o


T0 = (0, 0, 0.12)
area_light('Light_Key_Softbox', (1.6, -1.9, 2.3), T0, 220, (1.0, 0.96, 0.9), 1.2)
FILL = area_light('Light_Fill_Cool', (-2.0, -1.4, 1.2), T0, 70, (0.85, 0.9, 1.0), 2.0)
RIM_B = area_light('Light_Rim_Blue', (-1.6, 1.9, 0.7), T0, 260, (0.15, 0.45, 1.0), 1.0, 0.3)
RIM_G = area_light('Light_Rim_Gold', (1.7, 1.8, 0.7), T0, 260, (1.0, 0.68, 0.25), 1.0, 0.3)
TOPL = area_light('Light_Top_Soft', (0, 0, 2.6), (0, 0, 0), 90, (1.0, 1.0, 1.0), 2.5, shape='DISK')
UNDL = area_light('Light_Under_Fill', (0, 0, -0.8), (0, 0, 0.2), 9, (0.8, 0.85, 1.0), 1.6)
UNDL.data.specular_factor = 0.25
# liaison de lumiere : contre-jours, remplissage, zenith et dessous n'eclairent que la planche (pas de tache sur le sol miroir)
LL = bpy.data.collections.new('LightLink_Model_Only')
LL.children.link(MODEL)
for o in (RIM_B, RIM_G, FILL, TOPL, UNDL):
    try:
        o.light_linking.receiver_collection = LL
    except Exception as e:
        log('liaison de lumiere indisponible :', e)
        o.data.specular_factor = 0.35
UG = bpy.data.lights.new('Light_Underglow_Blue', 'POINT')
UG.color, UG.shadow_soft_size, UG.specular_factor = (0.1, 0.45, 1.0), 0.09, 0.0
for i, (x, y) in enumerate(((0.135, -0.14), (0.135, 0.14), (-0.135, -0.14), (-0.135, 0.14))):
    obj('Light_Underglow_Blue_%d' % (i + 1), UG, None, Matrix.Translation((x, y, 0.07)), LIGHTS)
act = bpy.data.actions.new('STUDIO_Underglow_PowerOn')
bind(UG, act, 'LIGHT')
for f, v in ((10, 0.0), (26, 0.9)):
    UG.energy = v
    UG.keyframe_insert('energy', frame=f)

try:
    pr = bpy.data.lightprobes.new('Studio_Reflection_Probe', 'SPHERE')
    obj('Studio_Reflection_Probe', pr, None, Matrix.Translation((0, 0, 0.3)), SET)
    pr.influence_distance = 3.0
except Exception as e:
    log('sonde de reflexion ignoree :', e)


# cameras
def camera(name, loc, target, up=(0, 0, 1), lens=50.0, ortho=None):
    cd = bpy.data.cameras.new(name)
    cd.lens = lens
    cd.clip_start, cd.clip_end = 0.01, 50.0
    if ortho:
        cd.type, cd.ortho_scale = 'ORTHO', ortho
    loc, f = Vector(loc), (Vector(target) - Vector(loc)).normalized()
    Z = -f
    X = Vector(up).cross(Z).normalized()
    Y = Z.cross(X)
    M = Matrix((X, Y, Z)).transposed().to_4x4()
    M.translation = loc
    return obj(name, cd, None, M, CAMS)


CAM_HERO = camera('CAM_Hero_3-4', HERO_LOC, (0.0, 0.02, 0.10), lens=65)
camera('CAM_Top', (0, 0, 3.2), (0, 0, 0), up=(-1, 0, 0), ortho=1.25)
camera('CAM_Front', (0, -3.0, 0.11 + 3.0 * math.tan(math.radians(3))), (0, 0, 0.11), ortho=0.6)
camera('CAM_Rear', (0, 3.0, 0.11 + 3.0 * math.tan(math.radians(3))), (0, 0, 0.11), ortho=0.6)
camera('CAM_Side', (3.0, 0, 0.12 + 3.0 * math.tan(math.radians(8))), (0, 0, 0.12), ortho=1.25)
camera('CAM_Bottom', (0, 0, -3.0), (0, 0, 0.1), up=(1, 0, 0), ortho=1.25)
camera('CAM_Fireworks_Wide', (2.1, -2.5, 0.8), (0, 0, 0.42), lens=35)
sc.camera = CAM_HERO

# rendu
sc.render.engine = 'BLENDER_EEVEE'
sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = 1920, 1080, 100
ee = sc.eevee
for attr, val in (('taa_render_samples', 64), ('use_raytracing', True), ('use_shadows', True),
                  ('use_gtao', True), ('use_fast_gi', True)):
    if hasattr(ee, attr):
        try:
            setattr(ee, attr, val)
        except Exception:
            pass
try:
    ee.ray_tracing_options.resolution_scale = '1'
except Exception:
    pass
cy = sc.cycles
cy.samples, cy.use_denoising, cy.device = 128, True, 'CPU'
sc.view_settings.view_transform = 'AgX'
for look in ('AgX - Medium High Contrast', 'Medium High Contrast', 'AgX - Punchy', 'Punchy'):
    try:
        sc.view_settings.look = look
        break
    except Exception:
        continue

# compositeur : bloom sur les LED et l'or emissif
try:
    ng = bpy.data.node_groups.new('TENZA_Compositor', 'CompositorNodeTree')
    ng.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    rl = ng.nodes.new('CompositorNodeRLayers')
    gl = ng.nodes.new('CompositorNodeGlare')
    go = ng.nodes.new('NodeGroupOutput')
    gl.inputs['Type'].default_value = 'Bloom'
    gl.inputs['Quality'].default_value = 'High'
    gl.inputs['Threshold'].default_value = 1.6
    gl.inputs['Strength'].default_value = 0.3
    gl.inputs['Size'].default_value = 0.22
    ng.links.new(rl.outputs['Image'], gl.inputs['Image'])
    ng.links.new(gl.outputs['Image'], go.inputs[0])
    sc.compositing_node_group = ng
    sc.render.use_compositing = True
except Exception as e:
    log('compositeur ignore :', e)

sc.frame_set(REST_FRAME)

# --------------------------------------------------------------------------
# VERIFICATION DE LA GEOMETRIE
# --------------------------------------------------------------------------
log('Verification...')
REQUIRED = ['TENZA_NEW_YEAR_2027', 'MAIN_DECK', 'TOP_SURFACE', 'FRONT_WHEELS', 'REAR_WHEELS', 'WHEEL_MOTORS',
            'SUSPENSION', 'BATTERY_SYSTEM', 'POWER_BUTTON', 'LED_SYSTEM', 'TENZA_LOGO', 'NEW_YEAR_DETAILS']
report = {'missing_groups': [n for n in REQUIRED if n not in bpy.data.objects], 'objects': {}, 'issues': []}
for n in REQUIRED[1:]:
    if bpy.data.objects[n].parent != ROOT:
        report['issues'].append('%s pas sous la racine' % n)
dg = bpy.context.evaluated_depsgraph_get()
tot_t = 0
mins, maxs = Vector((1e9,) * 3), Vector((-1e9,) * 3)
for o in MODEL.all_objects:
    if o.type not in ('MESH', 'FONT'):
        continue
    ev = o.evaluated_get(dg)
    me = ev.to_mesh()
    bmv = bmesh.new()
    bmv.from_mesh(me)
    nonman = sum(1 for e in bmv.edges if not e.is_manifold)
    degen = sum(1 for f in bmv.faces if f.calc_area() < 1e-12)
    vol = bmv.calc_volume(signed=True)
    tris = sum(len(f.verts) - 2 for f in bmv.faces)
    visible = min(o.matrix_world.to_scale()) > 0.01
    if visible:
        for v in bmv.verts:
            w = o.matrix_world @ v.co
            mins = Vector(map(min, mins, w))
            maxs = Vector(map(max, maxs, w))
    bmv.free()
    ev.to_mesh_clear()
    mats = list(o.data.materials)
    tot_t += tris
    report['objects'][o.name] = dict(tris=tris, nonmanifold=nonman, degenerate=degen, volume=round(vol, 9))
    if tris == 0:
        report['issues'].append('%s : maillage vide' % o.name)
    if not mats or any(m is None for m in mats):
        report['issues'].append('%s : materiau manquant' % o.name)
    if o.type == 'MESH' and vol < -1e-10:
        report['issues'].append('%s : normales inversees (volume %.3g)' % (o.name, vol))
    if degen:
        report['issues'].append('%s : %d faces degenerees' % (o.name, degen))
report['bbox_min'] = [round(c, 4) for c in mins]
report['bbox_max'] = [round(c, 4) for c in maxs]
report['size_m'] = [round(c, 4) for c in (maxs - mins)]
report['total_triangles'] = tot_t
# axes des roues : le pneu doit etre centre sur le pivot
for key, piv in WHEEL_PIVOTS.items():
    tire = bpy.data.objects['Wheel_%s_Tire' % key]
    c = sum((tire.matrix_world @ Vector(b) for b in tire.bound_box), Vector()) / 8
    if (c - piv.matrix_world.translation).length > 1e-4:
        report['issues'].append('roue %s decentree' % key)
report['actions'] = {a.name: [round(a.frame_range[0]), round(a.frame_range[1]), len(a.slots)]
                     for a in bpy.data.actions}
report['materials'] = sorted(m.name for m in bpy.data.materials)
with open(os.path.join(OUT_DIR, 'build_report.json'), 'w', encoding='utf-8') as fh:
    json.dump(report, fh, indent=1)
log('groupes manquants :', report['missing_groups'])
log('taille (m) :', report['size_m'], 'min', report['bbox_min'])
log('triangles :', tot_t, '| objets maillage :', len(report['objects']))
log('problemes :', report['issues'] or 'aucun')

# --------------------------------------------------------------------------
# SAUVEGARDE .blend (texte et modificateurs restent modifiables)
# --------------------------------------------------------------------------
bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH, compress=True)
log('Enregistre :', BLEND_PATH)

# --------------------------------------------------------------------------
# EXPORT .glb  (copie de travail en memoire : texte -> maillage, materiaux figes)
# --------------------------------------------------------------------------
dg = bpy.context.evaluated_depsgraph_get()
for o in [o for o in MODEL.all_objects if o.type == 'FONT']:
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    name, act, slot = o.name, None, None
    if o.animation_data:
        act, slot = o.animation_data.action, o.animation_data.action_slot
    n = bpy.data.objects.new(name + '__mesh', me)
    MODEL.objects.link(n)
    n.parent = o.parent
    n.matrix_basis = o.matrix_basis.copy()
    if act:
        ad = n.animation_data_create()
        ad.action = act
        ad.action_slot = slot
    bpy.data.objects.remove(o)
    n.name = name
for mat, val in ((M_LED, LED_ON), (M_GOLDGLOW, GOLD_GLOW_ON), (M_POWER, POWER_ON)):
    if mat.node_tree.animation_data:
        mat.node_tree.animation_data.action = None
    mat.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = val
sc.frame_set(REST_FRAME)
for o in bpy.context.view_layer.objects:
    o.select_set(False)
for o in MODEL.all_objects:
    o.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=GLB_PATH, export_format='GLB', use_selection=True, export_apply=True,
    export_yup=True, export_texcoords=True, export_normals=True, export_materials='EXPORT',
    export_image_format='AUTO', export_cameras=False, export_lights=False,
    export_animations=True, export_animation_mode='ACTIONS', export_merge_animation='ACTION',
    export_anim_slide_to_zero=True, export_force_sampling=True, export_optimize_animation_size=True)
log('Exporte :', GLB_PATH, '%.2f Mo' % (os.path.getsize(GLB_PATH) / 1e6))

# lecture du GLB pour controle
with open(GLB_PATH, 'rb') as fh:
    data = fh.read()
ln = struct.unpack('<I', data[12:16])[0]
gj = json.loads(data[20:20 + ln])
node_names = {nd.get('name') for nd in gj.get('nodes', [])}
log('GLB : %d noeuds, %d maillages, %d materiaux, %d images, %d animations' % (
    len(gj.get('nodes', [])), len(gj.get('meshes', [])), len(gj.get('materials', [])),
    len(gj.get('images', [])), len(gj.get('animations', []))))
for an in gj.get('animations', []):
    log('   anim', an['name'], len(an['channels']), 'canaux')
log('GLB groupes manquants :', [n for n in REQUIRED if n not in node_names] or 'aucun')
log('GLB materiaux :', sorted(m['name'] for m in gj.get('materials', [])))
log('TERMINE')

# -*- coding: utf-8 -*-
"""TENZA NEW YEAR EDITION 2027 — cinematic POWER ON animation (9 s at 24 fps).

    blender -b TENZA_NEW_YEAR_2027.blend --python tenza_power_on.py -- [--audio <dir>] [--render <frames dir>]

Opens the existing project, animates the EXISTING model (no geometry is changed:
only copies of its emissive materials get an animated glow), adds a camera, a
few lights, golden particles and the titles, then saves everything as a
SEPARATE project, TENZA_NEW_YEAR_2027_POWER_ON.blend, next to the original
(the original file is never written).

Timeline (frames at 24 fps)
  PHASE 1  STANDBY      0–2 s   (1–48)    everything dark, slow approach from the top
  PHASE 2  ACTIVATION   2–3 s   (49–72)   the power button, a blue pulse runs along the sides, LEDs start
  PHASE 3  ENERGY       3–5 s   (73–120)  full LEDs, wheels light up, gold details glow, orbit
  PHASE 4  TENZA        5–7 s   (121–168) the TENZA logo lights up left to right, NEW YEAR EDITION 2027, gold particles
  PHASE 5  READY        7–9 s   (169–216) final three-quarter shot, TENZA NEW YEAR EDITION 2027 · SYSTEM ONLINE

Everything is keyframed and stays editable: the glow of each group is driven by
a few "PO_*" Value nodes inside its material (Level, Sweep, Pulse...).
"""
import bpy, math, os, sys
from mathutils import Vector, Euler

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default

# (run with the bpy Python module instead of the Blender app: the .blend is given after --)
_blend = next((a for a in argv if a.endswith('.blend')), None)
if _blend and not bpy.data.filepath:
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(_blend))

FPS = 24
F = lambda s: int(round(s * FPS)) + 1          # seconds -> frame
END = F(9.0) - 1                                 # 216
SRC = bpy.data.filepath
OUT_BLEND = os.path.join(os.path.dirname(SRC), 'TENZA_NEW_YEAR_2027_POWER_ON.blend')

scene = bpy.context.scene
scene.render.fps = FPS
scene.frame_start, scene.frame_end = 1, END
O = bpy.data.objects

# Power button (centre of the deck) and the TENZA logo, from the model itself
def centre(names):
    pts = [O[n].matrix_world @ Vector(c) for n in names if n in O for c in O[n].bound_box]
    return sum(pts, Vector()) / max(1, len(pts))
BTN = centre(['PowerButton_Cap', 'PowerButton_LED_Ring'])
LOGO = centre(['TENZA_Logo_Text', 'TENZA_Logo_Emblem_Core'])
Y2027 = centre(['NewYear_2027_Text'])

# ---------------------------------------------------------------------------------------------
# 0. Keep the original animations in the file (fake users), clear them from what we animate
# ---------------------------------------------------------------------------------------------
for a in bpy.data.actions:
    a.use_fake_user = True
board = O['TENZA_NEW_YEAR_2027']
press = bpy.data.actions.get('TENZA_PowerButton_Press')
for o in [board, *board.children_recursive]:
    ad = o.animation_data
    if ad and ad.action and ad.action is press:
        # the press of the button, moved to just before 2 s (a copy: the original action stays as it was)
        cp = press.copy(); cp.name = 'PO_PowerButton_Press'
        ad.action = cp
        for fc in getattr(cp, 'fcurves', []) or []:
            for k in fc.keyframe_points:
                k.co.x += F(1.85) - 1; k.handle_left.x += F(1.85) - 1; k.handle_right.x += F(1.85) - 1
        continue
    if ad:
        o.animation_data_clear()
# the golden fireworks of the presentation scene: hidden here (the particles take their place)
for o in O['NEW_YEAR_DETAILS'].children_recursive:
    if o.name.startswith(('Golden_Fireworks', 'Firework_')):
        o.hide_render = True; o.hide_viewport = True
for m in bpy.data.materials:
    if m.node_tree and m.node_tree.animation_data:
        m.node_tree.animation_data_clear()

# ---------------------------------------------------------------------------------------------
# 1. Animated glow: copies of the emissive materials with a few PO_* controls
# ---------------------------------------------------------------------------------------------
def key(socket_owner, value, frame, interp='BEZIER'):
    socket_owner.default_value = value
    socket_owner.keyframe_insert('default_value', frame=frame)

def glow_material(src_name, new_name, objects, base_strength, color=None, axis=1, origin=0.0, mode='sweep'):
    """A copy of material `src_name` on `objects`, its emission strength =
    base × (Level × reveal mask + Pulse × band at the sweep front + Wave × band of a travelling wave).
    reveal mask: lit where |pos - origin| < Sweep (mode 'sweep': outwards from origin) or pos < Sweep ('scan')."""
    src = bpy.data.materials[src_name]
    m = src.copy(); m.name = new_name
    nt = m.node_tree; N, L = nt.nodes, nt.links
    p = next(n for n in N if n.type == 'BSDF_PRINCIPLED')
    if color is not None:
        p.inputs['Emission Color'].default_value = (*color, 1)
    def val(name, v):
        n = N.new('ShaderNodeValue'); n.name = n.label = name; n.outputs[0].default_value = v; return n
    def math(op, a, b=None, clamp=False):
        n = N.new('ShaderNodeMath'); n.operation = op; n.use_clamp = clamp
        for i, x in enumerate((a, b)):
            if x is None: continue
            if isinstance(x, (int, float)): n.inputs[i].default_value = x
            else: L.new(x, n.inputs[i])
        return n.outputs[0]
    lvl, swp, pul, wav, wpos = val('PO_Level', 0), val('PO_Sweep', 0), val('PO_Pulse', 0), val('PO_Wave', 0), val('PO_WavePos', -1)
    geo = N.new('ShaderNodeNewGeometry'); sep = N.new('ShaderNodeSeparateXYZ'); L.new(geo.outputs['Position'], sep.inputs[0])
    c = sep.outputs[axis]
    d = math('ABSOLUTE', math('SUBTRACT', c, origin)) if mode == 'sweep' else math('SUBTRACT', c, origin)
    mask = math('MULTIPLY', math('SUBTRACT', swp.outputs[0], d), 25, clamp=True)
    band = math('EXPONENT', math('MULTIPLY', math('POWER', math('MULTIPLY', math('SUBTRACT', d, swp.outputs[0]), 28), 2), -1))
    wband = math('EXPONENT', math('MULTIPLY', math('POWER', math('MULTIPLY', math('SUBTRACT', c, wpos.outputs[0]), 10), 2), -1))
    s = math('ADD', math('ADD', math('MULTIPLY', lvl.outputs[0], mask), math('MULTIPLY', pul.outputs[0], band)), math('MULTIPLY', wav.outputs[0], wband))
    L.new(math('MULTIPLY', s, base_strength), p.inputs['Emission Strength'])
    for o in objects:
        ob = O.get(o)
        if not ob: continue
        for slot in ob.material_slots:
            if slot.material is src: slot.material = m
    return {k: n.outputs[0] for k, n in (('level', lvl), ('sweep', swp), ('pulse', pul), ('wave', wav), ('wavepos', wpos))}

def ramp(sock, keys):
    for fr, v in keys:
        key(sock, v, fr)

GOLD = (1.0, 0.70, 0.28)
strips = glow_material('Electric_Blue_LED', 'PO_LED_Strips',
                       ['LED_Nose_Bar', 'LED_Tail_Bar', 'LED_Top_Inlay', 'LED_Underglow_Left', 'LED_Underglow_Right'], 6.0, origin=BTN.y)
wheels = glow_material('Electric_Blue_LED', 'PO_LED_Wheels',
                       ['Wheel_FL_LED_Ring', 'Wheel_FR_LED_Ring', 'Wheel_RL_LED_Ring', 'Wheel_RR_LED_Ring',
                        'LED_Motor_Status_FL', 'LED_Motor_Status_FR', 'LED_Motor_Status_RL', 'LED_Motor_Status_RR'], 6.0, origin=0.0)
# (the battery bars fill one after the other, along the row they make)
_bars = [O[f'Battery_Indicator_Bar_{i}'] for i in range(1, 6)]
_bc = [centre([b.name]) for b in _bars]
BAR_AXIS = 0 if abs(_bc[0].x - _bc[-1].x) > abs(_bc[0].y - _bc[-1].y) else 1
_lo = min(c[BAR_AXIS] for c in _bc); BAR_SPAN = max(c[BAR_AXIS] for c in _bc) - _lo
battery = glow_material('Electric_Blue_LED', 'PO_LED_Battery', [b.name for b in _bars], 5.0, axis=BAR_AXIS, origin=_lo - 0.006, mode='scan')
button = glow_material('Power_Button_Glow', 'PO_PowerButton', ['PowerButton_LED_Ring', 'PowerButton_Symbol'], 6.0, origin=BTN.y)
logo = glow_material('Golden_Emission', 'PO_Gold_Logo', ['TENZA_Logo_Text', 'TENZA_Logo_Emblem_Core', 'TENZA_Logo_Halo'], 3.0,
                     origin=LOGO.y - 0.075, mode='scan')
y2027 = glow_material('Golden_Emission', 'PO_Gold_2027', ['NewYear_2027_Text'], 3.0, origin=Y2027.y - 0.07, mode='scan')
edition = glow_material('Titanium_Silver', 'PO_Edition_Text', ['NewYear_Edition_Text'], 1.6, color=(1.0, 0.86, 0.62), origin=-1.0, mode='scan')
gold_users = [o.name for o in O if o.type in ('MESH', 'FONT') and any(s.material and s.material.name == 'Metallic_Gold' for s in o.material_slots)]
trims = glow_material('Metallic_Gold', 'PO_Gold_Trims', gold_users, 0.45, color=GOLD, origin=0.0)

# PHASE 2 — the button lights (a blink, then steady), the battery bars fill, a blue pulse runs out along the sides
ramp(button['sweep'], [(1, 1)])
ramp(button['level'], [(1, 0), (F(2.0), 0), (F(2.04), 1.4), (F(2.12), 0.25), (F(2.2), 1.2), (F(2.5), 1.0), (F(8.9), 1.0)])
ramp(battery['level'], [(1, 1)])
ramp(battery['sweep'], [(1, -0.02), (F(2.15), -0.02), (F(2.85), BAR_SPAN + 0.02)])
ramp(strips['sweep'], [(1, 0), (F(2.1), 0), (F(2.95), 0.62)])
ramp(strips['pulse'], [(1, 0), (F(2.1), 0), (F(2.18), 3.0), (F(2.85), 2.2), (F(3.05), 0)])
ramp(strips['level'], [(1, 0), (F(2.1), 0), (F(2.95), 0.3), (F(3.3), 0.6), (F(4.0), 1.0), (F(8.9), 1.0)])
# PHASE 3 — wheels, gold details, an energy wave along the deck (blue then gold)
ramp(wheels['sweep'], [(1, 1)])
ramp(wheels['level'], [(1, 0), (F(3.1), 0), (F(3.2), 1.6), (F(3.5), 0.9), (F(4.2), 1.0), (F(8.9), 1.0)])
ramp(trims['sweep'], [(1, 1)])
ramp(trims['level'], [(1, 0), (F(3.4), 0), (F(4.8), 1.0), (F(8.9), 1.0)])
for g, t0, amp in ((strips, 3.3, 1.6), (trims, 3.9, 4.0)):
    ramp(g['wave'], [(1, 0), (F(t0), 0), (F(t0 + 0.2), amp), (F(t0 + 1.3), amp), (F(t0 + 1.5), 0)])
    ramp(g['wavepos'], [(1, -0.7), (F(t0), -0.7), (F(t0 + 1.5), 0.7)])
# PHASE 4 — the TENZA logo, left to right, then NEW YEAR EDITION 2027 and the 2027
ramp(logo['level'], [(1, 1.2)])
ramp(logo['sweep'], [(1, 0), (F(5.0), 0), (F(5.9), 0.17)])
ramp(logo['pulse'], [(1, 0), (F(5.0), 0), (F(5.1), 2.0), (F(5.9), 2.0), (F(6.1), 0)])
ramp(edition['level'], [(1, 1)])
ramp(edition['sweep'], [(1, 0), (F(5.7), 0), (F(6.5), 2.0)])
ramp(y2027['level'], [(1, 1.2)])
ramp(y2027['sweep'], [(1, 0), (F(6.0), 0), (F(6.7), 0.15)])
ramp(y2027['pulse'], [(1, 0), (F(6.0), 0), (F(6.1), 1.6), (F(6.7), 1.6), (F(6.9), 0)])
# PHASE 5 — a last swell of everything at 7 s
for g in (strips, wheels, trims):
    ramp(g['wave'], [(F(6.95), 0), (F(7.05), 1.2), (F(7.6), 0)])
    ramp(g['wavepos'], [(F(6.95), 0.0), (F(7.6), 0.0)])
for g in (strips, wheels):
    pass

# ---------------------------------------------------------------------------------------------
# 2. The studio: dark at first, its lights and neon rings coming up with the board
# ---------------------------------------------------------------------------------------------
def light_ramp(name, keys):
    o = O.get(name)
    if not o: return
    base = o.data.energy
    for fr, k in keys:
        o.data.energy = base * k; o.data.keyframe_insert('energy', frame=fr)
for n in ('Light_Key_Softbox', 'Light_Fill_Cool', 'Light_Top_Soft', 'Light_Under_Fill'):
    light_ramp(n, [(1, 0.05), (F(2.0), 0.08), (F(3.5), 0.3), (F(5.0), 0.45), (F(7.0), 1.0)])
light_ramp('Light_Rim_Blue', [(1, 0.12), (F(2.0), 0.12), (F(3.2), 1.0)])
light_ramp('Light_Rim_Gold', [(1, 0.06), (F(4.8), 0.06), (F(6.2), 1.0)])
for i in range(1, 5):
    light_ramp(f'Light_Underglow_Blue_{i}', [(1, 0), (F(2.3 + i * 0.12), 0), (F(3.4), 1.2), (F(4.2), 1.0)])
for mat, t0, t1 in (('Studio_Neon_Blue', 3.0, 4.4), ('Studio_Neon_Gold', 5.0, 6.4)):
    m = bpy.data.materials.get(mat)
    if not m: continue
    em = next(n for n in m.node_tree.nodes if n.type == 'EMISSION')
    s = em.inputs['Strength']; base = s.default_value
    ramp(s, [(1, 0), (F(t0), 0), (F(t1), base)])
# the studio's softboxes (lit surfaces, not lights): dim at first too
for o in O:
    if not o.name.startswith('Studio_Softbox'): continue
    for slot in o.material_slots:
        m = slot.material
        if not m or not m.node_tree or m.get('po_ramped'): continue
        m['po_ramped'] = True
        for n in m.node_tree.nodes:
            sock = n.inputs.get('Strength') if n.type == 'EMISSION' else n.inputs.get('Emission Strength') if n.type == 'BSDF_PRINCIPLED' else None
            if sock is not None and not sock.is_linked and sock.default_value > 0:
                b0 = sock.default_value
                ramp(sock, [(1, b0 * 0.03), (F(2.0), b0 * 0.05), (F(5.0), b0 * 0.15), (F(7.0), b0)])
w = scene.world
bg = next((n for n in w.node_tree.nodes if n.type == 'BACKGROUND'), None)
if bg:
    b = bg.inputs['Strength'].default_value
    ramp(bg.inputs['Strength'], [(1, b * 0.15), (F(3.0), b * 0.3), (F(7.0), b)])

# the blue pulse lights up the floor as it runs along the sides
for sgn in (1, -1):
    bpy.ops.object.light_add(type='POINT', location=(0, BTN.y, 0.1))
    pl = bpy.context.object; pl.name = f'PO_Pulse_Light_{"Front" if sgn > 0 else "Rear"}'
    pl.data.color = (0.15, 0.5, 1.0); pl.data.shadow_soft_size = 0.05
    for fr, y, e in ((1, BTN.y, 0), (F(2.1), BTN.y, 0), (F(2.2), BTN.y + sgn * 0.06, 6), (F(2.9), BTN.y + sgn * 0.55, 4), (F(3.05), BTN.y + sgn * 0.6, 0)):
        pl.location.y = y; pl.keyframe_insert('location', index=1, frame=fr)
        pl.data.energy = e; pl.data.keyframe_insert('energy', frame=fr)

# ---------------------------------------------------------------------------------------------
# 3. Golden particles round the board (phase 4 on)
# ---------------------------------------------------------------------------------------------
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=1, location=(0, 0, -5))
spark = bpy.context.object; spark.name = 'PO_Gold_Spark'
sm = bpy.data.materials.new('PO_Gold_Spark'); sm.use_nodes = True
nt = sm.node_tree; nt.nodes.clear()
em = nt.nodes.new('ShaderNodeEmission'); em.inputs['Color'].default_value = (1.0, 0.75, 0.32, 1); em.inputs['Strength'].default_value = 40
out = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(em.outputs[0], out.inputs[0])
spark.data.materials.append(sm)
spark.hide_render = True  # (only its particles render)
bpy.ops.mesh.primitive_uv_sphere_add(radius=1, location=(0, 0, 0.2))
emitter = bpy.context.object; emitter.name = 'PO_Particle_Emitter'
emitter.scale = (0.42, 0.75, 0.22)
emitter.show_instancer_for_render = False; emitter.show_instancer_for_viewport = False
ps = emitter.modifiers.new('PO_Gold_Particles', 'PARTICLE_SYSTEM').particle_system.settings
ps.count = 170; ps.frame_start = F(5.0); ps.frame_end = F(8.2); ps.lifetime = 52; ps.lifetime_random = 0.5
ps.emit_from = 'VOLUME'; ps.normal_factor = 0.03; ps.object_align_factor = (0, 0, 0.03); ps.factor_random = 0.03
ps.brownian_factor = 0.015; ps.effector_weights.gravity = 0.0; ps.use_rotations = False
ps.render_type = 'OBJECT'; ps.instance_object = spark; ps.particle_size = 0.0026; ps.size_random = 0.7
ps.display_method = 'DOT'

# ---------------------------------------------------------------------------------------------
# 4. The camera: top view, power button, orbit, TENZA logo, final three-quarter shot
# ---------------------------------------------------------------------------------------------
cam_data = bpy.data.cameras.new('CAM_PowerOn'); cam = O.new('CAM_PowerOn', cam_data)
scene.collection.objects.link(cam); scene.camera = cam
cam_data.clip_start = 0.01; cam_data.dof.use_dof = True
def look(pos, target, roll=0.0):
    d = Vector(target) - Vector(pos)
    q = d.to_track_quat('-Z', 'Y')
    e = q.to_euler(); e.rotate_axis('Z', roll) if roll else None
    return q.to_euler()
def key_cam(fr, pos, target, lens, fstop, roll=None, rot=None):
    cam.location = pos
    cam.rotation_euler = rot if rot is not None else look(pos, target)
    cam.keyframe_insert('location', frame=fr); cam.keyframe_insert('rotation_euler', frame=fr)
    cam_data.lens = lens; cam_data.keyframe_insert('lens', frame=fr)
    cam_data.dof.focus_distance = (Vector(pos) - Vector(target)).length; cam_data.dof.keyframe_insert('focus_distance', frame=fr)
    cam_data.dof.aperture_fstop = fstop; cam_data.dof.keyframe_insert('aperture_fstop', frame=fr)
lerp = lambda a, b, t: tuple(x + (y - x) * t for x, y in zip(a, b))
ease = lambda t: t * t * (3 - 2 * t)
shots = []
# A  top view, slow approach (the board across the picture)
for fr in range(1, F(2.0), 4):
    t = ease((fr - 1) / (F(2.0) - 2))
    p = (0.0, lerp((0.04,), (0.0,), t)[0], 2.35 - 0.8 * t)
    key_cam(fr, p, (0, 0, 0.15), 50, 11, rot=Euler((0.0, 0.0, math.pi / 2)))
key_cam(F(2.0) - 1, (0.0, 0.0, 1.55), (0, 0, 0.15), 50, 11, rot=Euler((0.0, 0.0, math.pi / 2)))
# B  close on the power button
for fr in range(F(2.0), F(3.0), 3):
    t = ease((fr - F(2.0)) / (F(3.0) - F(2.0) - 1))
    p = lerp((BTN.x + 0.20, BTN.y + 0.30, BTN.z + 0.24), (BTN.x + 0.15, BTN.y + 0.22, BTN.z + 0.18), t)
    key_cam(fr, p, (BTN.x, BTN.y - 0.02, BTN.z), 60, 2.2)
key_cam(F(3.0) - 1, (BTN.x + 0.15, BTN.y + 0.22, BTN.z + 0.18), (BTN.x, BTN.y - 0.02, BTN.z), 60, 2.2)
# C  slow orbit round the board
for fr in range(F(3.0), F(5.0), 3):
    t = (fr - F(3.0)) / (F(5.0) - F(3.0) - 1)
    a = math.radians(-35 + 115 * ease(t)); r = 1.25 - 0.15 * t; h = 0.55 - 0.1 * t
    key_cam(fr, (r * math.sin(a), -r * math.cos(a), h), (0, 0, 0.1), 42, 8)
key_cam(F(5.0) - 1, (1.1 * math.sin(math.radians(80)), -1.1 * math.cos(math.radians(80)), 0.45), (0, 0, 0.1), 42, 8)
# D  close on the TENZA logo, sliding along it
for fr in range(F(5.0), F(7.0), 3):
    t = ease((fr - F(5.0)) / (F(7.0) - F(5.0) - 1))
    p = lerp((LOGO.x + 0.24, LOGO.y + 0.16, LOGO.z + 0.26), (LOGO.x + 0.24, LOGO.y - 0.12, LOGO.z + 0.22), t)
    key_cam(fr, p, (LOGO.x, LOGO.y + 0.02 - 0.04 * t, LOGO.z), 58, 2.4)
key_cam(F(7.0) - 1, (LOGO.x + 0.24, LOGO.y - 0.12, LOGO.z + 0.22), (LOGO.x, LOGO.y - 0.02, LOGO.z), 58, 2.4)
# E  final three-quarter product shot (held)
for fr in range(F(7.0), END + 1, 4):
    t = ease(min(1, (fr - F(7.0)) / (END - F(7.0))))
    p = lerp((1.25, -1.42, 0.80), (1.12, -1.27, 0.71), t)
    key_cam(fr, p, (0, 0, 0.0), 50, 16)
key_cam(END, (1.12, -1.27, 0.71), (0, 0, 0.0), 50, 16)

# ---------------------------------------------------------------------------------------------
# 5. The titles: TENZA NEW YEAR EDITION 2027 / SYSTEM ONLINE (with the camera, fading in at 7 s)
# ---------------------------------------------------------------------------------------------
def title(name, body, size, y, color, strength, spacing, t0):
    cu = bpy.data.curves.new(name, 'FONT'); cu.body = body; cu.size = size
    cu.align_x = 'CENTER'; cu.align_y = 'CENTER'; cu.space_character = spacing
    ob = O.new(name, cu); scene.collection.objects.link(ob)
    ob.parent = cam; ob.location = (0, y, -1.0)
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; nt.nodes.clear()
    em = nt.nodes.new('ShaderNodeEmission'); em.inputs['Color'].default_value = (*color, 1); em.inputs['Strength'].default_value = strength
    tr = nt.nodes.new('ShaderNodeBsdfTransparent'); mix = nt.nodes.new('ShaderNodeMixShader'); mix.name = mix.label = 'PO_Fade'
    outn = nt.nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(tr.outputs[0], mix.inputs[1]); nt.links.new(em.outputs[0], mix.inputs[2]); nt.links.new(mix.outputs[0], outn.inputs[0])
    ramp(mix.inputs[0], [(1, 0), (F(t0), 0), (F(t0 + 0.55), 1)])
    cu.materials.append(m)
    # (a slow rise into place)
    for fr, yy in ((F(t0), y - 0.008), (F(t0 + 0.8), y)):
        ob.location.y = yy; ob.keyframe_insert('location', index=1, frame=fr)
    return ob
title('PO_Title', 'TENZA NEW YEAR EDITION 2027', 0.036, -0.128, (1.0, 0.93, 0.78), 2.2, 1.12, 7.0)
title('PO_Subtitle', 'SYSTEM ONLINE', 0.016, -0.162, (0.35, 0.72, 1.0), 3.0, 1.9, 7.35)

# ---------------------------------------------------------------------------------------------
# 6. Render settings, the bloom, the sound strips (Video Sequencer), save as a separate project
# ---------------------------------------------------------------------------------------------
r = scene.render
r.resolution_x, r.resolution_y = 1920, 1080
r.resolution_percentage = int(arg('--percent', 100))
scene.eevee.taa_render_samples = int(arg('--samples', 64))
nt = scene.compositing_node_group
if nt:
    for n in nt.nodes:
        if n.type == 'GLARE':
            n.inputs['Strength'].default_value = 0.42; n.inputs['Threshold'].default_value = 1.2
audio = arg('--audio')
if audio:
    se = scene.sequence_editor or scene.sequence_editor_create()
    strips_coll = se.strips if hasattr(se, 'strips') else se.sequences
    for name, fr, ch in (('TENZA_STARTUP_MUSIC.wav', 1, 1), ('TENZA_POWER_ON.wav', F(1.98), 2)):
        p = os.path.join(audio, name)
        if os.path.exists(p):
            st = strips_coll.new_sound(name, p, ch, fr)
            # (relative to the project: keep the audio folder next to the .blend)
            st.sound.filepath = bpy.path.relpath(p, start=os.path.dirname(OUT_BLEND))
if hasattr(r.image_settings, 'media_type'):
    r.image_settings.media_type = 'VIDEO'   # (Blender 5)
r.image_settings.file_format = 'FFMPEG'
r.ffmpeg.format = 'MPEG4'; r.ffmpeg.codec = 'H264'; r.ffmpeg.constant_rate_factor = 'HIGH'; r.ffmpeg.audio_codec = 'AAC'
r.filepath = '//render/TENZA_NEW_YEAR_2027_POWER_ON.mp4'
scene.frame_set(1)
bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND, copy=False)
print('[TENZA] saved', OUT_BLEND)

frames = arg('--render')
if frames:
    # frames as PNG (they are encoded with the sound afterwards)
    if hasattr(r.image_settings, 'media_type'):
        r.image_settings.media_type = 'IMAGE'
    r.image_settings.file_format = 'PNG'
    first, last = int(arg('--from', 1)), int(arg('--to', END))
    for fr in range(first, last + 1):
        scene.frame_set(fr)
        r.filepath = os.path.join(frames, f'f{fr:04d}.png')
        if not os.path.exists(r.filepath):
            bpy.ops.render.render(write_still=True)
            print('[TENZA] frame', fr, flush=True)

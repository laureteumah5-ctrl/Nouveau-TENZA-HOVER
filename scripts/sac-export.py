# Export the designer's backpack (Sac_A_Dos_3_Raretes.blend) in its three rarities, on the
# game's 12 joints like the character (same rig and weight mapping as pilot-export.py), WEBP textures.
# usage: python sac-export.py Sac_A_Dos_3_Raretes.blend public/models   (bpy, or blender -b -P)
import bpy, sys
from mathutils import Vector
bpy.ops.wm.open_mainfile(filepath=sys.argv[-2])
out = sys.argv[-1]
S = Vector((0.170, 0.015, 1.415)); d1 = Vector((0.50, -0.02, -0.866)).normalized(); E = S + d1 * 0.290
d2 = Vector((0.45, -0.12, -0.885)).normalized(); W = E + d2 * 0.255
HIP = Vector((0.092, 0.005, 0.935)); KNEE = Vector((0.105, -0.008, 0.500)); ANK = Vector((0.115, 0.018, 0.090))
def mx(v, s): return Vector((v.x * s, v.y, v.z))
bones = {'Torso': (Vector((0, 0, 1.0)), Vector((0, 0, 1.45))), 'Head': (Vector((0, 0, 1.53)), Vector((0, 0, 1.76)))}
for side, s in (('L', 1), ('R', -1)):
    bones['UpperArm_' + side] = (mx(S, s), mx(E, s))
    bones['Forearm_' + side] = (mx(E, s), mx(W + d2 * 0.08, s))
    bones['Thigh_' + side] = (mx(HIP, s), mx(KNEE, s))
    bones['Shin_' + side] = (mx(KNEE, s), mx(ANK, s))
    bones['Foot_' + side] = (mx(ANK, s), mx(ANK + Vector((0, -0.2, -0.05)), s))
arm_data = bpy.data.armatures.new('PilotRig')
arm = bpy.data.objects.new('PilotRig', arm_data)
bpy.context.scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
for n, (h, t) in bones.items():
    b = arm_data.edit_bones.new(n); b.head = h; b.tail = t
bpy.ops.object.mode_set(mode='OBJECT')
bpy.data.objects['TENZA_Rig'].data.pose_position = 'REST'

def target(g):
    side = g[-1] if g.endswith(('.L', '.R')) else ''
    base = g[:-2] if side else g
    if base in ('Hips', 'Spine', 'Chest', 'Shoulder'): return {'Torso': 1}
    if base == 'Neck': return {'Torso': 0.5, 'Head': 0.5}
    if base == 'Head': return {'Head': 1}
    if base == 'Arm': return {'UpperArm_' + side: 1}
    if base in ('UpLeg',): return {'Thigh_' + side: 1}
    if base == 'Leg': return {'Shin_' + side: 1}
    if base in ('Foot', 'Toe'): return {'Foot_' + side: 1}
    return {'Forearm_' + side: 1}  # ForeArm, Hand, fingers

for k in ('Commun', 'Rare', 'Legendaire'):
    o = bpy.data.objects['Sac_A_Dos_' + k]
    names = {g.index: g.name for g in o.vertex_groups}
    acc = []
    for v in o.data.vertices:
        w = {}
        for ge in v.groups:
            for b, f in target(names[ge.group]).items():
                w[b] = w.get(b, 0) + ge.weight * f
        tot = sum(w.values())
        acc.append({b: x / tot for b, x in w.items() if x / tot > 1e-3} if tot > 0 else {'Torso': 1})
    o.vertex_groups.clear()
    vg = {n: o.vertex_groups.new(name=n) for n in bones}
    for i, w in enumerate(acc):
        for b, x in w.items(): vg[b].add([i], x, 'REPLACE')
    mw = o.matrix_world.copy()
    o.parent = arm; o.matrix_world = mw
    o.modifiers.clear()
    m = o.modifiers.new('Armature', 'ARMATURE'); m.object = arm
    print(o.name, 'max influences', max(len(w) for w in acc))
    for x in bpy.context.view_layer.objects: x.select_set(False)
    o.select_set(True); arm.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.context.scene.frame_set(0)
    bpy.ops.export_scene.gltf(filepath=f'{out}/sac-a-dos-{k.lower()}.glb', export_format='GLB', use_selection=True, export_apply=False,
        export_yup=True, export_texcoords=True, export_normals=True, export_materials='EXPORT', export_image_format='WEBP',
        export_image_quality=82, export_cameras=False, export_lights=False, export_skins=True, export_def_bones=False,
        export_morph=(k == 'Legendaire'), export_morph_normal=False, export_animations=(k == 'Legendaire'),
        export_animation_mode='ACTIONS', export_force_sampling=True, export_vertex_color='NONE')

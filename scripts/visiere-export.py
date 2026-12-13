# Export the designer's visor (Visiere_3_Raretes.blend) in its three rarities, WEBP textures inside each file.
# usage: python visiere-export.py Visiere_3_Raretes.blend public/models   (bpy, or blender -b -P)
import bpy, sys
bpy.ops.wm.open_mainfile(filepath=sys.argv[-2])
out = sys.argv[-1]
sc = bpy.context.scene
for k in ('Commun', 'Rare', 'Legendaire'):
    for o in bpy.context.view_layer.objects: o.select_set(False)
    objs = [bpy.data.objects['Visiere_' + k]] + ([bpy.data.objects['Scan_Holo_Legendaire']] if k == 'Legendaire' else [])
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    sc.frame_set(0)
    bpy.ops.export_scene.gltf(filepath=f'{out}/visiere-{k.lower()}.glb', export_format='GLB', use_selection=True, export_apply=True,
        export_yup=True, export_texcoords=True, export_normals=True, export_materials='EXPORT', export_image_format='WEBP',
        export_image_quality=82, export_cameras=False, export_lights=False, export_animations=(k == 'Legendaire'),
        export_animation_mode='ACTIONS', export_force_sampling=True)

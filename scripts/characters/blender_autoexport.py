"""Live link from Blender to the character playground.

Open your character .blend in Blender, go to the Scripting tab, open this
file and press Run (once per Blender session). From then on, every Ctrl+S
also exports the model with the game's settings (woman.glb if the .blend's
name has "woman" in it, man.glb for "man", else base.glb), and the
playground at http://localhost:5173/characters/ (`bun run dev`) reloads
the model by itself a moment later.

Change OUT below to export somewhere else, e.g. a second model to compare.
To make the .blend in the first place:
    blender -b -P scripts/characters/build_base.py -- --gender female --blend woman.blend
    blender -b -P scripts/characters/build_base.py -- --gender male --blend man.blend
"""

import os

import bpy
from bpy.app.handlers import persistent

# The repo's public/characters/base.glb, found next to this script when it
# was opened from the repo; otherwise set the full path here.
_here = os.path.dirname(bpy.data.texts[-1].filepath) if bpy.data.texts and bpy.data.texts[-1].filepath else os.getcwd()
DIR = os.path.abspath(os.path.join(_here, '..', '..', 'public', 'characters'))
OUT = None  # set a full path here to always export there


def target():
    if OUT:
        return OUT
    name = os.path.basename(bpy.data.filepath).lower()
    return os.path.join(DIR, 'woman.glb' if 'woman' in name else 'man.glb' if 'man' in name else 'base.glb')


def export(*_):
    out = target()
    os.makedirs(os.path.dirname(out), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out,
        export_format='GLB',
        export_animation_mode='NLA_TRACKS',
        export_morph=True,
        export_morph_normal=False,
        export_skins=True,
        export_yup=True,
        export_apply=False,
        export_force_sampling=True,
        export_def_bones=False,
    )
    print('Naka Naka: exported', out)


@persistent
def _on_save(*_):
    try:
        export()
    except Exception as e:  # keep saving working even if the export fails
        print('Naka Naka: export failed:', e)


# Run once: replace any earlier copy of the handler, then export right away.
bpy.app.handlers.save_post[:] = [h for h in bpy.app.handlers.save_post if getattr(h, '__name__', '') != '_on_save']
bpy.app.handlers.save_post.append(_on_save)
export()

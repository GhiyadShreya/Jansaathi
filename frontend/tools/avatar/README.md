# Avatar build tools

How `public/avatar-saathi.glb` and `public/avatar-animations.glb` were made. Run these
only to rebuild them; the app just loads the two files.

Setup (any scratch folder): `npm i @gltf-transform/core@4 @gltf-transform/extensions@4 @gltf-transform/functions@4 meshoptimizer`
and `pip install pillow numpy`.

## Outfit (saree)

1. Extract the original outfit textures `outfit-newbalance-02-v2-f-{top,bottom,footwear}-D` from
   `source/avatar.glb` as `top.webp`, `bottom.webp`, `footwear.webp` into a folder `tex/`.
   (Start from the originals: their shading is what `uniform.py` keeps.)
2. `python uniform.py tex tex/new`: crimson blouse with a gold neckline trim; from the waist down
   the top carries the saree's print, so the drape appears to wrap the hips. Dark shoes.
3. `node bake.mjs public/avatar-saathi.glb tex/new public/avatar-saathi.glb`: swaps them in. It also
   works on a freshly optimised source, whose textures still have their original names:
   `npx @gltf-transform/cli optimize source/avatar.glb avatar.min.glb --compress meshopt --texture-compress webp`.

The rest of the saree is built in code (`addUniform` in `src/components/AvatarCanvas.tsx`): the
skirt (fitted to the legs, pleated at the front, gold border at the hem; the trousers are hidden
under it) and the pallu (right hip, across the chest, over the left shoulder). The print and
colours (`SAREE`) are drawn there too; keep them in step with `uniform.py` if you change them.

## Animations

From `public/models/animations.glb` of
[wass08/r3f-virtual-girlfriend-frontend](https://github.com/wass08/r3f-virtual-girlfriend-frontend)
(Mixamo clips on the same Ready Player Me skeleton as our avatar):

1. Remove its unused `KHR_draco_mesh_compression` entry from `extensionsRequired`/`extensionsUsed`.
2. `node trim-animations.mjs animations.glb trimmed.glb Idle Talking_0 Talking_1 Talking_2 Laughing`
3. `node compress-animations.mjs trimmed.glb public/avatar-animations.glb` (5.5 MB → 250 KB, meshopt).

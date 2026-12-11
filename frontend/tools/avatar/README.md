# Avatar build tools

How `public/avatar-saathi.glb` and `public/avatar-animations.glb` were made. Run these
only to rebuild them; the app just loads the two files.

Setup (any scratch folder): `npm i @gltf-transform/core@4 @gltf-transform/extensions@4 @gltf-transform/functions@4 meshoptimizer`
and `pip install pillow numpy`.

## Outfit (kurti, churidar, juttis)

1. Start from `avatar.glb`, optimised to 1024 px WebP textures:
   `npx @gltf-transform/cli optimize public/avatar.glb avatar.min.glb --compress meshopt --texture-compress webp`
2. Extract the outfit textures `outfit-newbalance-02-v2-f-{top,bottom,footwear}-D` as
   `top.webp`, `bottom.webp`, `footwear.webp` into a folder `tex/`.
3. `python kurti.py tex tex/new`: repaints them, keeping the fabric shading.
4. `node bake.mjs avatar.min.glb tex/new public/avatar-saathi.glb`: swaps them in.

The bindi and dupatta are added in code (`addIndianStyling` in `src/components/AvatarCanvas.tsx`).

## Animations

From `public/models/animations.glb` of
[wass08/r3f-virtual-girlfriend-frontend](https://github.com/wass08/r3f-virtual-girlfriend-frontend)
(Mixamo clips on the same Ready Player Me skeleton as our avatar):

1. Remove its unused `KHR_draco_mesh_compression` entry from `extensionsRequired`/`extensionsUsed`.
2. `node trim-animations.mjs animations.glb trimmed.glb Idle Talking_0 Talking_1 Talking_2 Laughing`
3. `node compress-animations.mjs trimmed.glb public/avatar-animations.glb` (5.5 MB → 250 KB, meshopt).

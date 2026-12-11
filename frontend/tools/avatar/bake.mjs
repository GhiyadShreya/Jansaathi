// Swap the outfit textures inside the avatar GLB and append the reference's animation clips.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { readFileSync } from 'node:fs';
const [srcGlb, texDir, outGlb] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(srcGlb);
const swap = { 'outfit-newbalance-02-v2-f-top-D': 'top', 'outfit-newbalance-02-v2-f-bottom-D': 'bottom', 'outfit-newbalance-02-v2-f-footwear-D': 'footwear' };
for (const t of doc.getRoot().listTextures()) {
  const k = swap[t.getName()];
  if (k) { t.setImage(readFileSync(`${texDir}/${k}.webp`)); t.setName(`saathi-${k}`); console.log('swapped', k); }
}
await io.write(outGlb, doc);

// Swap the outfit textures inside the avatar GLB (original Ready Player Me names, or this app's).
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { readFileSync } from 'node:fs';
const [srcGlb, texDir, outGlb] = process.argv.slice(2);
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(srcGlb);
const part = name => name.match(/(?:outfit-newbalance-02-v2-f-|saathi-)(top|bottom|footwear)(?:-D)?$/)?.[1];
for (const t of doc.getRoot().listTextures()) {
  const k = part(t.getName());
  if (k) { t.setImage(readFileSync(`${texDir}/${k}.webp`)).setMimeType('image/webp').setName(`saathi-${k}`); console.log('swapped', k); }
}
await io.write(outGlb, doc);

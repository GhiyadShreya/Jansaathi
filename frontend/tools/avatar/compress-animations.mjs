import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt, resample } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
const [src, out] = process.argv.slice(2);
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(src);
await doc.transform(resample({ tolerance: 5e-4 }), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
await io.write(out, doc);
for (const a of doc.getRoot().listAnimations()) {
  const t = Math.max(...a.listSamplers().map(s => s.getInput().getMax([])[0]));
  console.log(a.getName(), t.toFixed(1) + 's');
}

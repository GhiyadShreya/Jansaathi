import { NodeIO } from '@gltf-transform/core';
import { resample, prune, dedup } from '@gltf-transform/functions';
const [src, out, ...keep] = process.argv.slice(2);
const io = new NodeIO();
const doc = await io.read(src);
const root = doc.getRoot();
for (const a of root.listAnimations()) {
  if (!keep.includes(a.getName())) { a.dispose(); continue; }
  for (const ch of a.listChannels()) {
    const n = ch.getTargetNode()?.getName() || '';
    // drop leaf "_end" bones (not in our avatar) and translation tracks except the hips
    if (n.endsWith('_end') || (ch.getTargetPath() === 'translation' && n !== 'Hips') || ch.getTargetPath() === 'scale') {
      ch.getSampler()?.dispose(); ch.dispose();
    }
  }
}
await doc.transform(resample({ tolerance: 1e-4 }), prune(), dedup());
await io.write(out, doc);
for (const a of doc.getRoot().listAnimations()) console.log(a.getName(), a.listChannels().length, 'channels');

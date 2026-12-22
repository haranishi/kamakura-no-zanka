import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { buildStage, sha256 } from './stage.mjs';
import { groundImages, heightField } from './heightfield.mjs';
import { png } from './png.mjs';

function jsonBytes(value) {
  const json = JSON.stringify(value, (key, v) => {
    if (typeof v === 'number' && !Number.isFinite(v)) throw Error('Non-finite scene value');
    if (typeof v === 'string' && /^(?:\/|[a-z]:[\\/])|\/Users\/|:\/\/|\S+@\S+\.\S+/i.test(v)) {
      throw Error('Private path or address in scene');
    }
    return v;
  });
  return Buffer.from(json + '\n');
}

export async function exportScene({ worlds, map, out, size = 2017 }) {
  const { scene, data, inputs } = await buildStage(worlds, map, size);
  const { raw, preview, clamped } = heightField(data, size, scene.world.landscape.origin_m.up);
  scene.world.landscape.clamped = clamped;
  const sceneBytes = jsonBytes(scene);
  const outputs = {};
  mkdirSync(out, { recursive: true });
  function emit(name, bytes) {
    writeFileSync(join(out, name), bytes);
    outputs[name] = { sha256: sha256(bytes), bytes: bytes.length };
  }
  emit('scene.json', sceneBytes);
  emit('height_r16.raw', raw);
  emit('height_preview.png', png(size, preview));
  for (const [name, image] of groundImages(data, size)) emit(name, image);
  const manifest = { schema: scene.schema, inputs, outputs };
  writeFileSync(join(out, 'manifest.json'), jsonBytes(manifest));
  return { manifest, clamped };
}

async function main() {
  const string = { type: 'string' };
  const { values } = parseArgs({ options: { worlds: string, map: string, out: string, size: string } });
  for (const key of ['worlds', 'map', 'out']) if (!values[key]) throw Error('Missing --' + key);
  const size = Number(values.size ?? 2017);
  const { manifest, clamped } = await exportScene({ ...values, size });
  console.log(`${manifest.schema} ${values.map} ${size}x${size} clamped=${clamped} files=${Object.keys(manifest.outputs).length + 1}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    // Node filesystem and argument errors may contain private absolute paths.
    console.error('export-ue:', error.code ?? error.message);
    process.exitCode = 1;
  });
}

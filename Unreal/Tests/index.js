// Node 24 resolves an explicit directory as a module, without discovering its tests.
import { readdirSync } from 'node:fs';

for (const name of readdirSync(new URL('.', import.meta.url)).sort()) {
  if (name.endsWith('.test.mjs')) await import('./' + name);
}

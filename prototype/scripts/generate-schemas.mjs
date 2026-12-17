// Writes schemas/*.schema.json from src/core/schema.ts. Run it after changing a schema.
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const folder = new URL('../schemas/', import.meta.url);
const source = fileURLToPath(new URL('./render-schemas.ts', import.meta.url));

const { module } = await runnerImport(source, { configFile: false, logLevel: 'error' });
const files = module.renderSchemas();

await mkdir(folder, { recursive: true });
for (const [name, content] of Object.entries(files)) {
  await writeFile(new URL(name, folder), content);
}
console.log(`Wrote ${Object.keys(files).length} files to schemas/`);

// Fails the build when the app outgrows the download limits in technical-spec.md, "Quality bar".
import { readdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const MAX_SCRIPT_BYTES = 150_000;
const MAX_TOTAL_BYTES = 5_000_000;
const dist = fileURLToPath(new URL('../dist', import.meta.url));

/** sw.js and its Workbox runtime load in the background, not with the page. */
const isServiceWorker = (path) => /^(sw|workbox-[\w-]+)\.js$/.test(basename(path));

async function readFiles(folder) {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  return Promise.all(
    entries
      .filter((entry) => entry.isFile())
      .map(async (entry) => {
        const path = join(entry.parentPath, entry.name);
        return { path, content: await readFile(path) };
      }),
  );
}

const sum = (files, size) => files.reduce((total, file) => total + size(file.content), 0);
const gzipped = (content) => gzipSync(content).length;
const kb = (bytes) => `${(bytes / 1000).toFixed(1)} KB`;

const files = await readFiles(dist);
const scripts = files.filter((file) => file.path.endsWith('.js'));
const pageBytes = sum(scripts.filter((file) => !isServiceWorker(file.path)), gzipped);
const workerBytes = sum(scripts.filter((file) => isServiceWorker(file.path)), gzipped);
const totalBytes = sum(files, (content) => content.length);

if (pageBytes === 0) {
  console.error('No JavaScript in dist/. Run "npx vite build" first.');
  process.exit(1);
}

console.log(`JavaScript, compressed:     ${kb(pageBytes)} of ${kb(MAX_SCRIPT_BYTES)}`);
console.log(`Service worker, compressed: ${kb(workerBytes)} (not counted above)`);
console.log(`Whole app, uncompressed:    ${kb(totalBytes)} of ${kb(MAX_TOTAL_BYTES)}`);

if (pageBytes > MAX_SCRIPT_BYTES || totalBytes > MAX_TOTAL_BYTES) {
  console.error('The app is over its size limit.');
  process.exit(1);
}

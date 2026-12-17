// Renders the app icons in public/ from public/icon.svg. Run it after editing the SVG.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const publicFile = (name) => fileURLToPath(new URL(`../public/${name}`, import.meta.url));

/** A maskable icon fills the whole square: the device cuts out its own shape. */
const squareOff = (svg) => svg.replace(/(<rect id="background"[^>]*?) rx="\d+"/, '$1');

async function render(browser, svg, size) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${svg}`);
  const png = await page.screenshot({ omitBackground: true });
  await page.close();
  return png;
}

const svg = await readFile(publicFile('icon.svg'), 'utf8');
const browser = await chromium.launch();
try {
  await writeFile(publicFile('icon-192.png'), await render(browser, svg, 192));
  await writeFile(publicFile('icon-512.png'), await render(browser, svg, 512));
  await writeFile(publicFile('icon-maskable-512.png'), await render(browser, squareOff(svg), 512));
} finally {
  await browser.close();
}
console.log('Wrote 3 icons to public/');

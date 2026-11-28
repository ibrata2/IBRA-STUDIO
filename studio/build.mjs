// Bundles the editor into one self-contained dist/index.html that every host app loads.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const dev = process.argv.includes('--dev');
const js = await build({ entryPoints: ['src/main.js'], bundle: true, format: 'iife', minify: !dev, target: ['chrome110', 'safari16'], write: false, legalComments: 'none' });
const css = await build({ entryPoints: ['src/style.css'], bundle: true, minify: !dev, write: false });
const html = readFileSync('src/index.html', 'utf8')
  .replace('/*CSS*/', () => css.outputFiles[0].text)
  .replace('/*JS*/', () => js.outputFiles[0].text.replace(/<\/script/g, '<\\/script'));
mkdirSync('dist', { recursive: true });
writeFileSync('dist/index.html', html);
console.log('dist/index.html', (html.length / 1024).toFixed(0) + ' KB');

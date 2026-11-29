// End-to-end check: build a small project in the real editor, export it, and verify the MP4.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
import { writeFileSync } from 'node:fs';
import path from 'node:path';
const here = path.dirname(new URL(import.meta.url).pathname), out = path.join(here, 'out');
import { mkdirSync } from 'node:fs'; mkdirSync(out, { recursive: true });
const mobile = process.argv.includes('--mobile');
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: mobile ? { width: 390, height: 800 } : { width: 1440, height: 860 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await page.goto('file://' + path.join(here, '../dist/index.html'));
await page.waitForSelector('.size');
await page.screenshot({ path: path.join(out, mobile ? 'm-home.png' : 'home.png') });
await page.click('.size:nth-child(2)');                     // 9:16 project
await page.waitForSelector('.editor');
const files = ['a.webm', 'b.webm', 'pic.png', 'music.ogg'].map((f) => path.join(here, 'media', f));
await page.setInputFiles('body > input[type=file]', files);
await page.waitForFunction(() => window.IBRA.S.media.size === 4, null, { timeout: 30000 });
const r = await page.evaluate(async () => {
  const { S, addMediaClip, seek } = window.IBRA, ms = [...S.media.values()];
  const by = (n) => ms.find((m) => m.name === n);
  const a = addMediaClip(by('a.webm')), b = addMediaClip(by('b.webm')), p = addMediaClip(by('pic.png')), mu = addMediaClip(by('music.ogg'), 0);
  b.tr = 'slideL'; p.tr = 'fade'; a.preset = 'cinema'; a.kf = [{ t: 0, x: 0, y: 0, scale: 1, rot: 0, op: 1 }, { t: 3, x: 0, y: 0, scale: 1.4, rot: 5, op: 1 }];
  return { media: ms.map((m) => [m.name, m.kind, +m.dur.toFixed(2), m.w, m.h, !!m.thumb]), tracks: S.project.tracks.map((t) => [t.kind, t.clips.map((c) => [c.type, +c.start.toFixed(2), +c.dur.toFixed(2)])]) };
});
console.log(JSON.stringify(r));
await page.click('.tab:nth-child(3)', { force: true }).catch(() => {});
await page.evaluate(() => { window.IBRA.seek(0.5); });
// text, effect and split through the real buttons / shortcuts
await page.evaluate(() => document.querySelector('.editor').dataset.sheet = 'lib');
await page.evaluate(() => document.querySelector('.lib .tab:nth-child(3)').click()); await page.click('.lib .card .card-th');   // Add text
await page.evaluate(() => { document.querySelector('.editor').dataset.sheet = ''; window.IBRA.S.sel = null; window.IBRA.seek(2); });
await page.keyboard.press('s');                            // split everything at 2s
await page.keyboard.press('Control+z'); await page.keyboard.press('Control+y');
await page.evaluate(() => window.IBRA.seek(4.2));
await page.waitForTimeout(700);
await page.screenshot({ path: path.join(out, mobile ? 'm-editor.png' : 'editor.png') });
const state = await page.evaluate(() => window.IBRA.S.project.tracks.map((t) => `${t.kind}:${t.clips.length}`).join(' '));
console.log('tracks', state);
// play a little to make sure live playback advances
await page.evaluate(() => window.IBRA.seek(0)); await page.keyboard.press('Space'); await page.waitForTimeout(1200);
const played = await page.evaluate(() => window.IBRA.S.time); await page.keyboard.press('Space');
console.log('played to', played.toFixed(2));
const t0 = Date.now();
const res = await page.evaluate(async () => {
  const r = await window.IBRA.exportVideo({ res: '480p', fps: 30, quality: 0.5 });
  const buf = new Uint8Array(await r.blob.arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return { codec: r.codec, audio: r.audio, w: r.w, h: r.h, size: buf.length, b64: btoa(s) };
});
writeFileSync(path.join(out, 'export.mp4'), Buffer.from(res.b64, 'base64'));
console.log('export', res.codec, res.audio, res.w + 'x' + res.h, res.size, 'bytes in', ((Date.now() - t0) / 1000).toFixed(1) + 's');
console.log(errors.length ? 'ERRORS\n' + errors.join('\n') : 'no page errors');
await browser.close();

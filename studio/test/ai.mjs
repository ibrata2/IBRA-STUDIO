// Smart editing tools on real files: pauses, scenes, enhance, transitions, and a full auto montage that is then exported.
import { createRequire } from 'node:module';
import path from 'node:path'; import { writeFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const here = path.dirname(new URL(import.meta.url).pathname), M = (f) => path.join(here, 'media', f);
const browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 1456, height: 819 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.addInitScript(() => localStorage.setItem('ibra.lang', 'ar'));
await page.goto('file://' + path.join(here, '../dist/index.html')); await page.click('.banner'); await page.waitForSelector('.editor');
await page.setInputFiles('body > input[type=file]', ['talk.webm', 'scenes.webm', 'a.webm', 'pic.png', 'beat.ogg'].map(M));
await page.waitForFunction(() => window.IBRA.S.media.size === 5, null, { timeout: 30000 });
const run = async (sub, before) => {
  await page.click('.lib .tab:nth-child(2)');
  const idx = await page.$$eval('.lib .subnav > *', (n, s) => n.findIndex((x) => x.textContent.trim() === s), sub);
  await page.click(`.lib .subnav > :nth-child(${idx + 1})`);
  if (before) await before();
  const t0 = Date.now(); await page.click('#aigo');
  await page.waitForFunction(() => document.querySelector('#aigo')?.textContent.trim() !== 'إلغاء', null, { timeout: 120000 });
  return `${await page.$eval('#aistatus', (n) => n.textContent)}  (${((Date.now() - t0) / 1000).toFixed(1)}s)`;
};
const tl = () => page.evaluate(() => window.IBRA.S.project.tracks.map((t) => t.kind + ':' + t.clips.map((c) => `${c.type[0]}${c.start.toFixed(2)}+${c.dur.toFixed(2)}${c.tr && c.tr !== 'none' ? '[' + c.tr + ']' : ''}`).join(',')).join(' | '));
const add = (name) => page.evaluate((n) => { const m = [...window.IBRA.S.media.values()].find((x) => x.name === n); return window.IBRA.addMediaClip(m).id; }, name);
// 1. pauses
const talk = await add('talk.webm');
console.log('silence:', await run('حذف السكتات')); console.log('  ', await tl());
// 2. scenes (selected clip)
const sc = await add('scenes.webm'); await page.evaluate((id) => window.IBRA.select(id), sc);
console.log('scenes:', await run('تقطيع حسب المشاهد', async () => { await page.click('.lib-body .pills button:nth-child(2)'); })); console.log('  ', await tl());
// 3. enhance
console.log('enhance:', await run('تحسين تلقائي'));
console.log('  ', await page.evaluate(() => window.IBRA.S.project.tracks.flatMap((t) => t.clips).slice(0, 3).map((c) => `br${c.br} ct${c.ct} sat${c.sat}`).join(' ; ')));
// 4. transitions
console.log('transitions:', await run('انتقالات ذكية')); console.log('  ', await tl());
// 5. montage
console.log('montage:', await run('مونتاج تلقائي', async () => { await page.fill('.lib-body input[type=text]', 'تجربة المونتاج'); }));
console.log('  ', await tl());
await page.evaluate(() => window.IBRA.seek(0.4)); await page.waitForTimeout(600);
await page.screenshot({ path: path.join(here, 'out/ai-montage.png') });
// motion title and karaoke render without errors
await page.click('.lib .tab:nth-child(4)'); const mi = await page.$$eval('.lib .subnav > *', (n) => n.findIndex((x) => x.textContent.trim() === 'عناوين متحركة')); await page.click(`.lib .subnav > :nth-child(${mi + 1})`);
for (let i = 1; i <= 10; i++) { await page.click(`.lib .grid .card:nth-child(${i}) .card-th`); await page.evaluate(() => window.IBRA.seek(window.IBRA.S.time + 0.3)); }
await page.waitForTimeout(300); await page.screenshot({ path: path.join(here, 'out/ai-titles.png') });
const r = await page.evaluate(async () => { const x = await window.IBRA.exportVideo({ res: '480p', fps: 30, quality: 0.5 }); const b = new Uint8Array(await x.blob.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return { s: btoa(s), audio: x.audio }; });
writeFileSync(path.join(here, 'out/montage.mp4'), Buffer.from(r.s, 'base64')); console.log('exported montage, audio:', r.audio);
console.log(errors.length ? 'ERRORS\n' + errors.join('\n') : 'no page errors');
await browser.close();

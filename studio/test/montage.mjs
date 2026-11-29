// The montage director on a song with a soft intro, a build, a drop and an outro, and footage with calm, panning and busy shots.
import { createRequire } from 'node:module';
import path from 'node:path'; import { writeFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const here = path.dirname(new URL(import.meta.url).pathname), M = (f) => path.join(here, 'media', f);
const style = process.argv[2] || 'energetic', len = +(process.argv[3] || 0);
const browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 1456, height: 819 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.addInitScript(() => localStorage.setItem('ibra.lang', 'ar'));
await page.goto('file://' + path.join(here, '../dist/index.html')); await page.waitForSelector('.size'); await page.click('.size:nth-child(2)'); await page.waitForSelector('.editor');
await page.setInputFiles('body > input[type=file]', ['clipA.webm', 'clipB.webm', 'pic.png', 'song.ogg'].map(M));
await page.waitForFunction(() => window.IBRA.S.media.size === 4, null, { timeout: 30000 });
await page.click('.lib .tab:nth-child(2)');
await page.evaluate(([style, len]) => { const b = [...document.querySelectorAll('.lib-body .pill')]; b.find((x) => x.textContent === { energetic: 'حماسي', smooth: 'ناعم', cinematic: 'سينمائي', vlog: 'فلوگ' }[style])?.click(); if (len) b.find((x) => x.textContent === len + 's')?.click(); }, [style, len]);
await page.fill('.lib-body input[type=text]', 'رحلة الصحراء');
const t0 = Date.now(); await page.click('#aigo');
await page.waitForFunction(() => document.querySelector('#aigo')?.textContent.trim() !== 'إلغاء', null, { timeout: 180000 });
console.log('status:', await page.$eval('#aistatus', (n) => n.textContent), `(${((Date.now() - t0) / 1000).toFixed(1)}s)`);
console.log(await page.evaluate(() => {
  const S = window.IBRA.S, name = (id) => S.media.get(id)?.name.split('.')[0];
  return S.project.tracks.map((t) => `${t.kind}: ` + t.clips.map((c) => c.type === 'fx' ? `${c.fx}@${c.start.toFixed(1)}` : c.type === 'text' ? `"${c.text}"@${c.start.toFixed(1)}` : c.type === 'audio' ? `${name(c.mid)} from ${c.off.toFixed(1)} len ${c.dur.toFixed(1)}` :
    `\n   ${c.start.toFixed(2)}+${c.dur.toFixed(2)} ${name(c.mid)}@${c.off.toFixed(1)}${c.speed !== 1 ? ' x' + c.speed : ''}${c.tr !== 'none' ? ' [' + c.tr + ']' : ''}${c.bgBlur ? ' blurBG' : ''}${c.kf?.length ? ' kf' + c.kf.length : ''}`).join(' ')).join('\n');
}));
await page.evaluate(() => window.IBRA.seek(3)); await page.waitForTimeout(500); await page.screenshot({ path: path.join(here, `out/montage-${style}.png`) });
const r = await page.evaluate(async () => { const x = await window.IBRA.exportVideo({ res: '480p', fps: 30, quality: 0.5 }); const b = new Uint8Array(await x.blob.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return s; });
writeFileSync(path.join(here, `out/montage-${style}.mp4`), Buffer.from(r, 'latin1'));
console.log(errors.length ? 'ERRORS\n' + errors.join('\n') : 'no page errors');
await browser.close();

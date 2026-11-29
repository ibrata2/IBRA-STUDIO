// Auto captions in the page: the speech library is replaced by a stand-in that answers with fixed words.
import { createRequire } from 'node:module';
import path from 'node:path';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const here = path.dirname(new URL(import.meta.url).pathname);
const browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 1456, height: 819 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.route('https://cdn.jsdelivr.net/**', (r) => r.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: `
  export const env = {};
  export async function pipeline(task, model, o) {
    for (const f of ['encoder_model_quantized.onnx', 'decoder_model_merged_quantized.onnx']) for (let i = 1; i <= 4; i++) o.progress_callback({ status: 'progress', file: f, loaded: i * 25, total: 100 });
    return async (pcm, opts) => { window.__asrCalls = (window.__asrCalls || 0) + 1; window.__asrOpts = opts; window.__asrLen = pcm.length;
      return { text: 'x', chunks: [{ timestamp: [0.2, 2.4], text: ' السلام عليكم ورحمة الله وبركاته اليوم راح نسوي تاتو جديد.' }, { timestamp: [3.0, 3.8], text: ' شوفوا النتيجة' }] }; };
  }` }));
await page.addInitScript(() => localStorage.setItem('ibra.lang', 'ar'));
await page.goto('file://' + path.join(here, '../dist/index.html')); await page.click('.banner'); await page.waitForSelector('.editor');
await page.setInputFiles('body > input[type=file]', [path.join(here, 'media/a.webm')]);
await page.waitForFunction(() => window.IBRA.S.media.size === 1);
await page.evaluate(() => window.IBRA.addMediaClip([...window.IBRA.S.media.values()][0]));
await page.click('.lib .tab:nth-child(8)');          // Captions
await page.click('#capgo');
await page.waitForFunction(() => !document.querySelector('#capgo') || document.querySelector('#capgo').textContent !== 'إلغاء', null, { timeout: 30000 });
await page.waitForTimeout(300);
const r = await page.evaluate(() => ({ calls: window.__asrCalls, opts: window.__asrOpts, len: window.__asrLen, status: document.querySelector('#capstatus')?.textContent,
  caps: window.IBRA.S.project.tracks.flatMap((t) => t.clips).filter((c) => c.auto).map((c) => [+c.start.toFixed(2), +c.dur.toFixed(2), c.text]) }));
console.log(JSON.stringify(r, null, 1));
await page.evaluate(() => window.IBRA.seek(1)); await page.waitForTimeout(300);
await page.screenshot({ path: path.join(here, 'out/captions.png') });
// run again: old auto captions are replaced, not doubled
await page.click('#capgo'); await page.waitForTimeout(1500);
console.log('after second run:', await page.evaluate(() => window.IBRA.S.project.tracks.flatMap((t) => t.clips).filter((c) => c.auto).length));
console.log(errors.length ? 'ERRORS ' + errors.join('\n') : 'no page errors');
await browser.close();

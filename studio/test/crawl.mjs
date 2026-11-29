// Walks every tab, sub-section and inspector page in Arabic and lists words that are still in English. Saves screenshots.
import { createRequire } from 'node:module';
import path from 'node:path'; import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const here = path.dirname(new URL(import.meta.url).pathname), out = path.join(here, 'out'); mkdirSync(out, { recursive: true });
const lang = process.argv[2] || 'ar', theme = process.argv[3] || 'dark';
const browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 1456, height: 819 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.addInitScript(([l, th]) => { localStorage.setItem('ibra.lang', l); localStorage.setItem('ibra.theme', th); }, [lang, theme]);
await page.goto('file://' + path.join(here, '../dist/index.html')); await page.waitForSelector('.banner');
const seen = new Set();
const ALLOW = /^(IBRA|STUDIO|IBMC|IB|RA|H\.264|mp4|fps|TikTok|Reels|YouTube|Instagram|Post|Cinema|Telegram|ibraprogram|netlify|app|English|Aa|TT|tt|Tt|B|I|X|Y|SRT|WAV|MB|x|s|f|px|K|Q|W|Ctrl|Shift|Space|Delete|Del|Original|t\.me|ibraprogram\.netlify\.app)$/;
async function grab(tag) {
  if (lang !== 'ar') return;
  const words = await page.evaluate(() => { const r = []; for (const n of document.querySelectorAll('*')) if (n.childNodes.length === 1 && n.textContent === 'null') r.push('null@' + n.className + '<' + n.parentElement?.className); const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const el = n.parentElement; if (!el || el.closest('canvas,.card-name.media,.clip .cap,textarea,option') || getComputedStyle(el).display === 'none') continue; const s = n.textContent.trim(); if (/[A-Za-z]{2,}/.test(s)) r.push(s); }
    for (const e of document.querySelectorAll('[title],[placeholder],option')) { const s = (e.title || e.placeholder || (e.tagName === 'OPTION' ? e.textContent : '')).trim(); if (/[A-Za-z]{2,}/.test(s)) r.push(s); } return r; });
  for (const s of words) { if (s === 'null') console.log('NULL at', tag); const bad = s.split(/[\s·:/()|,.\-+→›]+/).filter((x) => /[A-Za-z]{2,}/.test(x) && !ALLOW.test(x)); if (bad.length) seen.add(s); }
}
const shot = (n) => page.screenshot({ path: path.join(out, `${lang}-${theme}-${n}.png`) });
await grab('home'); await shot('home');
await page.click('.banner'); await page.waitForSelector('.editor');
await page.setInputFiles('body > input[type=file]', ['a.webm', 'b.webm', 'pic.png', 'music.ogg'].map((f) => path.join(here, 'media', f)));
await page.waitForFunction(() => window.IBRA.S.media.size === 4, null, { timeout: 30000 });
await page.evaluate(() => { const { S, addMediaClip } = window.IBRA, ms = [...S.media.values()], by = (n) => ms.find((m) => m.name === n); addMediaClip(by('a.webm')); addMediaClip(by('b.webm')).tr = 'slideL'; addMediaClip(by('pic.png')); addMediaClip(by('music.ogg'), 0); S.sel = null; window.IBRA.seek(1.2); });
await page.waitForTimeout(500); await grab('editor'); await shot('editor');
const tabs = await page.$$eval('.lib .tab', (n) => n.length);
for (let i = 0; i < tabs; i++) {
  await page.click(`.lib .tab:nth-child(${i + 1})`);
  const subs = await page.$$eval('.lib .sn', (n) => n.map((x, j) => x.tagName === 'BUTTON' ? j : -1).filter((j) => j >= 0));
  for (const j of subs) { await page.click(`.lib .subnav > :nth-child(${j + 1})`); await page.waitForTimeout(60); await grab('lib'); }
  if (i === 3) { await shot('lib-text'); }
}
// each clip type and its inspector pages
for (const type of ['video', 'image', 'audio', 'text', 'sticker', 'fx']) {
  await page.evaluate((type) => { const I = window.IBRA, S = I.S; let c = S.project.tracks.flatMap((t) => t.clips).find((c) => c.type === type);
    if (!c && type === 'text') { document.querySelector('.lib .tab:nth-child(4)').click(); }
    if (c) { I.seek(c.start + 0.3); I.select(c.id); } }, type);
  if (type === 'text') { await page.click('.lib .tab:nth-child(4)'); await page.click('.lib .subnav > :nth-child(3)'); await page.click('.lib .card .card-th'); }
  if (type === 'sticker') { await page.click('.lib .tab:nth-child(5)'); await page.click('.lib .emo'); }
  if (type === 'fx') { await page.click('.lib .tab:nth-child(6)'); await page.click('.lib .card .card-th'); }
  await page.evaluate(() => window.IBRA.S.sel && document.dispatchEvent(new Event('x')));
  await page.waitForTimeout(150);
  const tt = await page.$$eval('.insp .ttab', (n) => n.length);
  for (let i = 0; i < tt; i++) {
    await page.click(`.insp .ttab:nth-child(${i + 1})`);
    const segs = await page.$$eval('.insp .seg button', (n) => n.length);
    for (let s = 0; s < Math.max(1, segs); s++) { if (segs) await page.click(`.insp .seg button:nth-child(${s + 1})`); await page.waitForTimeout(60); await grab('insp'); if (type === 'video' && i === 0 && s === 0) await shot('insp-video'); if (type === 'text' && i === 0 && s === 0) await shot('insp-text'); }
  }
}
await page.evaluate(() => window.IBRA.select(null)); await page.waitForTimeout(100); await grab('details');
await page.click('.menu-btn'); await page.waitForTimeout(100); await grab('menu'); await shot('menu'); await page.keyboard.press('Escape'); await page.mouse.click(700, 300);
await page.click('.chipbtn'); await grab('ratio'); await page.mouse.click(5, 400);
await page.click('.export'); await page.waitForSelector('.modal'); await grab('export'); await shot('export'); await page.click('.modal .ib');
console.log([...seen].join('\n') || '(nothing in English)'); console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no page errors');
await browser.close();

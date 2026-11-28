// IBRA STUDIO — app shell: home, editor layout, player, toolbar, export, shortcuts.
import { S, el, $, t, on, offAll, emit, uid, clamp, fmtTime, commit, undo, redo, canUndo, canRedo, resetHistory, newProject, projectDur, selClip, findClip,
  dbProjects, dbSaveProject, dbDeleteProject, loadProjectMedia, saveNow, importFiles, kindOfFile } from './store.js';
import { attach, render, refresh, seek, toggle, pause, resetEngine, layersAt, propsAt, baseSize } from './engine.js';
import { mountTimeline, zoomBy, zoomFit } from './timeline.js';
import { mountPanels, pickFiles } from './panels.js';
import { splitAt, removeSel, duplicateSel, copySel, paste, trimToPlayhead, freezeFrame, toggleKeyframe, setProp, setAspect, addMediaClip } from './ops.js';
import { exportVideo, exportStill, exportSize, canExport, host, RESOLUTIONS } from './exporter.js';

const VERSION = '1.0.0';
const RATIOS = [['9:16', 1080, 1920, 'Reels · TikTok'], ['16:9', 1920, 1080, 'YouTube'], ['1:1', 1080, 1080, 'Instagram'], ['4:5', 1080, 1350, 'Post'], ['4:3', 1440, 1080, ''], ['21:9', 2520, 1080, 'Cinema']];
const app = $('#app');
let canvas, stage, box, measure = document.createElement('canvas').getContext('2d');

// ---------- small UI helpers ----------
function toast(msg) {
  const n = el('div', { class: 'toast' }, t(msg)); document.body.append(n);
  setTimeout(() => n.classList.add('show'), 10); setTimeout(() => { n.classList.remove('show'); setTimeout(() => n.remove(), 300); }, 2600);
}
on('toast', toast);
function dialog(title, body, buttons = []) {
  const close = () => back.remove();
  const back = el('div', { class: 'modal-back', onpointerdown: (e) => { if (e.target === back && !back.dataset.lock) close(); } },
    el('div', { class: 'modal' }, el('div', { class: 'modal-title' }, t(title), el('button', { class: 'x', onclick: () => { if (!back.dataset.lock) close(); } }, '×')), el('div', { class: 'modal-body' }, body),
      buttons.length ? el('div', { class: 'modal-foot' }, buttons.map(([label, fn, cls]) => el('button', { class: 'btn ' + (cls || ''), onclick: () => fn(close) }, t(label)))) : null));
  document.body.append(back); return { close, node: back };
}
const confirmBox = (title, text, yes, fn) => dialog(title, el('p', {}, t(text)), [['Cancel', (c) => c()], [yes, (c) => { c(); fn(); }, 'danger']]);

const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function applyLook() {
  const dark = S.theme === 'dark' || (S.theme === 'system' && darkQuery.matches);
  document.documentElement.lang = S.lang; document.documentElement.dir = S.lang === 'ar' ? 'rtl' : 'ltr';
  document.documentElement.dataset.theme = dark ? 'glass' : 'light'; document.title = 'IBRA STUDIO';
  for (const b of document.querySelectorAll('.theme-btn')) { b.textContent = THEME_ICON[S.theme]; b.title = t('Theme') + ': ' + t('theme.' + S.theme); }
}
darkQuery.addEventListener?.('change', () => { if (S.theme === 'system') applyLook(); });
function setLang(l) { S.lang = l; try { localStorage.setItem('ibra.lang', l); } catch {} applyLook(); S.project ? openEditor() : home(); }
const THEME_ICON = { system: '◐', light: '☀', dark: '☾' };
function cycleTheme() { S.theme = { system: 'light', light: 'dark', dark: 'system' }[S.theme] || 'system'; try { localStorage.setItem('ibra.theme', S.theme); } catch {} applyLook(); toast(t('Theme') + ': ' + t('theme.' + S.theme)); }

function about() {
  dialog('About', el('div', { class: 'about' },
    el('div', { class: 'logo big' }, el('b', {}, 'IB'), 'RA STUDIO'), el('div', { class: 'meta' }, t('Version') + ' ' + VERSION),
    el('p', {}, t('A free video editor with no watermark, no account and no internet needed. Your files stay on your device.')),
    el('p', { class: 'credit' }, 'برمجة وتطوير ابراهيم الخزرجي'),
    el('a', { class: 'link', href: 'https://ibraprogram.netlify.app/', target: '_blank', rel: 'noopener' }, '🌐 ibraprogram.netlify.app'),
    el('a', { class: 'link', href: 'https://t.me/ibraprogram', target: '_blank', rel: 'noopener' }, '✈ Telegram: t.me/ibraprogram'),
    el('a', { class: 'link', href: 'https://www.tiktok.com/@ibraprogram', target: '_blank', rel: 'noopener' }, '♪ TikTok: ibraprogram')));
}
const topButtons = () => [
  el('button', { class: 'icon', title: t('Language'), onclick: () => setLang(S.lang === 'ar' ? 'en' : 'ar') }, S.lang === 'ar' ? 'EN' : 'ع'),
  el('button', { class: 'icon theme-btn', title: t('Theme') + ': ' + t('theme.' + S.theme), onclick: cycleTheme }, THEME_ICON[S.theme]),
  el('button', { class: 'icon', title: t('About'), onclick: about }, 'ⓘ')];

// ---------- home ----------
async function home() {
  pause(); if (S.project) { await saveNow(); }
  S.project = null; S.sel = null; resetEngine();
  const projects = (await dbProjects()).sort((a, b) => b.modified - a.modified);
  const create = (w, h) => { const p = newProject(`${t('Project')} ${projects.length + 1}`, w, h); dbSaveProject(p); openProject(p); };
  app.replaceChildren(el('div', { class: 'home' },
    el('header', { class: 'top' }, el('div', { class: 'logo' }, el('b', {}, 'IB'), 'RA STUDIO'), el('div', { class: 'grow' }), ...topButtons()),
    el('div', { class: 'home-body' },
      el('section', { class: 'hero' },
        el('div', { class: 'hero-new' }, el('h1', {}, t('New project')), el('p', {}, t('Choose the frame size to start')),
          el('div', { class: 'ratios' }, RATIOS.map(([name, w, h, note]) => el('button', { class: 'ratio', onclick: () => create(w, h) },
            el('i', { style: { aspectRatio: `${w}/${h}` } }), el('b', {}, name), el('span', {}, note))))),
        el('button', { class: 'hero-tools', onclick: () => (host.native ? host.openTools() : toast('The IBMC tools open inside the installed app')) },
          el('div', { class: 'tools-ic' }, 'IBMC'), el('h2', {}, t('IBMC tools')), el('p', {}, t('Convert, compress, speech to text, background removal and every other tool')))),
      el('h3', {}, t('Projects')),
      projects.length ? el('div', { class: 'projects' }, projects.map((p) => el('div', { class: 'proj', onclick: () => openProject(p) },
        el('div', { class: 'proj-thumb', style: p.thumb ? { backgroundImage: `url(${p.thumb})` } : {} }, el('span', {}, `${p.w}×${p.h}`)),
        el('div', { class: 'proj-name' }, p.name), el('div', { class: 'meta' }, new Date(p.modified).toLocaleDateString(S.lang === 'ar' ? 'ar-IQ' : 'en-GB') + ' · ' + fmtTime(projectDur(p)).slice(0, 5)),
        el('div', { class: 'proj-actions', onclick: (e) => e.stopPropagation() },
          el('button', { class: 'icon', title: t('Duplicate'), onclick: async () => { const d = structuredClone(p); d.id = uid(); d.name = p.name + ' 2'; d.modified = Date.now(); await dbSaveProject(d); home(); } }, '⧉'),
          el('button', { class: 'icon', title: t('Delete'), onclick: () => confirmBox('Delete project', 'This project will be deleted for good.', 'Delete', async () => { await dbDeleteProject(p); home(); }) }, '🗑')))))
        : el('div', { class: 'hint center' }, t('Your projects will show here.')))));
}

async function openProject(p) {
  S.project = p; S.sel = null; S.time = 0; S.pps = 80;
  app.replaceChildren(el('div', { class: 'loading' }, t('Opening…')));
  await loadProjectMedia(p); resetHistory(); openEditor();
}

// ---------- editor ----------
function openEditor() {
  const p = S.project; resetEngine();
  canvas = el('canvas', { class: 'screen' }); box = el('div', { class: 'selbox', hidden: true }, el('i', { class: 'rot' }), ...['nw', 'ne', 'sw', 'se'].map((c) => el('i', { class: 'c ' + c })));
  stage = el('div', { class: 'stage' }, el('div', { class: 'frame' }, canvas, box));
  const lib = el('aside', { class: 'lib panel' }), insp = el('aside', { class: 'insp panel' }), tl = el('div', { class: 'tl' });
  const timeLbl = el('span', { class: 'time' }), playBtn = el('button', { class: 'icon play', title: t('Play') + ' (Space)', onclick: toggle }, '▶');
  const undoBtn = el('button', { class: 'icon', title: t('Undo') + ' (Ctrl+Z)', onclick: undo }, '↶'), redoBtn = el('button', { class: 'icon', title: t('Redo') + ' (Ctrl+Y)', onclick: redo }, '↷');
  const saved = el('span', { class: 'saved' }, '✓ ' + t('Saved'));
  const snapBtn = el('button', { class: 'tool' + (S.snap ? ' on' : ''), title: t('Snap'), onclick: () => { S.snap = !S.snap; snapBtn.classList.toggle('on', S.snap); } }, '🧲');
  const tb = (icon, title, fn, key) => el('button', { class: 'tool', title: t(title) + (key ? ` (${key})` : ''), onclick: fn }, icon, el('span', {}, t(title)));
  const sheet = (name) => () => { const cur = root.dataset.sheet; root.dataset.sheet = cur === name ? '' : name; };
  const root = el('div', { class: 'editor', 'data-sheet': '' },
    el('header', { class: 'top' },
      el('button', { class: 'icon', title: t('Home'), onclick: async () => { p.thumb = snapshot(); await saveNow(); home(); } }, '⌂'),
      el('div', { class: 'logo small' }, el('b', {}, 'IB'), 'RA STUDIO'),
      el('input', { class: 'pname', value: p.name, onchange: (e) => { p.name = e.target.value.trim() || p.name; commit(); } }), saved, el('div', { class: 'grow' }),
      undoBtn, redoBtn,
      el('select', { class: 'ratio-sel', title: t('Frame size'), onchange: (e) => { const r = RATIOS[+e.target.value]; setAspect(r[1], r[2]); fitStage(); } },
        RATIOS.map(([n, w, h], i) => el('option', { value: i, selected: p.w === w && p.h === h }, n)), !RATIOS.some(([, w, h]) => p.w === w && p.h === h) && el('option', { selected: true }, `${p.w}×${p.h}`)),
      ...topButtons(),
      el('button', { class: 'btn primary export', onclick: exportDialog }, '⬆ ' + t('Export'))),
    lib,
    el('main', { class: 'player' }, stage,
      el('div', { class: 'pbar' }, timeLbl, el('div', { class: 'grow' }),
        el('button', { class: 'icon', title: t('Back one frame') + ' (←)', onclick: () => seek(S.time - 1 / p.fps) }, '⏮'), playBtn,
        el('button', { class: 'icon', title: t('Forward one frame') + ' (→)', onclick: () => seek(S.time + 1 / p.fps) }, '⏭'), el('div', { class: 'grow' }),
        el('button', { class: 'icon', title: t('Save this frame as a picture'), onclick: async () => host.saveBlob(`${p.name}-${fmtTime(S.time).replace(/:/g, '-')}.png`, await exportStill()) }, '📷'),
        el('button', { class: 'icon', title: t('Full screen'), onclick: () => (document.fullscreenElement ? document.exitFullscreen() : stage.requestFullscreen?.()) }, '⛶'))),
    insp,
    el('div', { class: 'toolbar' },
      tb('✂', 'Split', () => splitAt(), 'S'), tb('⟦', 'Trim start', () => trimToPlayhead('left'), 'Q'), tb('⟧', 'Trim end', () => trimToPlayhead('right'), 'W'),
      tb('🗑', 'Delete', () => removeSel(), 'Del'), tb('⧉', 'Duplicate', duplicateSel, 'Ctrl+D'), tb('❄', 'Freeze', freezeFrame), tb('◆', 'Keyframe', toggleKeyframe, 'K'),
      el('div', { class: 'grow' }), snapBtn,
      el('button', { class: 'tool', title: t('Zoom out'), onclick: () => zoomBy(1 / 1.4) }, '−'), el('button', { class: 'tool', title: t('Fit'), onclick: zoomFit }, '↔'), el('button', { class: 'tool', title: t('Zoom in'), onclick: () => zoomBy(1.4) }, '+')),
    tl,
    el('nav', { class: 'mnav' },
      el('button', { onclick: sheet('lib') }, '▦', el('span', {}, t('Library'))), el('button', { onclick: () => pickFiles() }, '＋', el('span', {}, t('Add'))),
      el('button', { onclick: sheet('insp') }, '⚙', el('span', {}, t('Edit'))), el('button', { onclick: exportDialog }, '⬆', el('span', {}, t('Export')))));
  app.replaceChildren(root);
  listeners.clear(); offAll();
  attach(canvas); mountTimeline(tl); mountPanels(lib, insp);
  const upd = () => { timeLbl.textContent = `${fmtTime(S.time, p.fps)} / ${fmtTime(projectDur(), p.fps)}`; };
  const hist = () => { undoBtn.disabled = !canUndo(); redoBtn.disabled = !canRedo(); };
  bind('time', () => { upd(); placeBox(); }); bind('play', () => { playBtn.textContent = S.playing ? '⏸' : '▶'; });
  bind('change', () => { hist(); upd(); refresh(); placeBox(); saved.classList.remove('on'); });
  bind('saved', () => saved.classList.add('on')); bind('select', placeBox); bind('live', placeBox); bind('dragging', () => { refresh(); });
  new ResizeObserver(fitStage).observe(stage);
  stageInput(); hist(); upd(); fitStage(); emit('change', 'all'); setTimeout(zoomFit, 30);
  // Dropping files anywhere on the editor imports them.
  root.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
  root.addEventListener('drop', async (e) => { const fs = [...(e.dataTransfer?.files || [])].filter(kindOfFile); if (fs.length) { e.preventDefault(); e.stopPropagation(); for (const m of await importFiles(fs)) addMediaClip(m); } });
}

// Events bound per editor instance, so reopening the editor does not stack handlers.
const listeners = new Map();
function bind(evt, fn) { const w = (a) => { if (listeners.get(fn) === w) fn(a); }; listeners.set(fn, w); on(evt, w); }

function snapshot() { try { const c = document.createElement('canvas'), k = 240 / Math.max(canvas.width, canvas.height); c.width = canvas.width * k; c.height = canvas.height * k; c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.6); } catch { return ''; } }

function fitStage() {
  const p = S.project; if (!p || !stage) return;
  const fr = stage.firstChild, aw = stage.clientWidth - 16, ah = stage.clientHeight - 16, k = Math.min(aw / p.w, ah / p.h);
  fr.style.width = Math.max(20, p.w * k) + 'px'; fr.style.height = Math.max(20, p.h * k) + 'px'; render(); placeBox();
}

// ---------- direct manipulation on the preview ----------
function geometry(c) {
  const p = S.project, P = propsAt(c, clamp(S.time - c.start, 0, c.dur)), B = baseSize(c, p.w, p.h, measure);
  return { P, cx: p.w / 2 + P.x * p.w, cy: p.h / 2 + P.y * p.h, w: B.w * P.scale, h: B.h * P.scale, rot: P.rot };
}
function placeBox() {
  if (!box) return; const c = selClip(), p = S.project;
  const on = c && c.type !== 'fx' && c.type !== 'audio' && S.time >= c.start && S.time <= c.start + c.dur && !S.playing;
  box.hidden = !on; if (!on) return;
  const g = geometry(c), k = canvas.clientWidth / p.w;
  Object.assign(box.style, { width: g.w * k + 'px', height: g.h * k + 'px', left: g.cx * k + 'px', top: g.cy * k + 'px', transform: `translate(-50%,-50%) rotate(${g.rot}deg)` });
}
function hit(px, py) {
  const { vis } = layersAt(S.time);
  for (let i = vis.length - 1; i >= 0; i--) {
    const L = vis[i]; if (L.held || L.track.lock) continue;
    const g = geometry(L.clip), a = -g.rot * Math.PI / 180, dx = px - g.cx, dy = py - g.cy;
    const x = dx * Math.cos(a) - dy * Math.sin(a), y = dx * Math.sin(a) + dy * Math.cos(a);
    if (Math.abs(x) <= g.w / 2 && Math.abs(y) <= g.h / 2) return L.clip;
  }
  return null;
}
function stageInput() {
  const fr = stage.firstChild;
  fr.addEventListener('pointerdown', (e) => {
    const p = S.project, r = canvas.getBoundingClientRect(), k = p.w / r.width;
    const pt = (ev) => ({ x: (ev.clientX - r.left) * k, y: (ev.clientY - r.top) * k });
    const cls = e.target.classList; let mode = cls.contains('rot') ? 'rot' : cls.contains('c') ? 'scale' : 'move', c = selClip();
    if (mode === 'move') { const h = hit(pt(e).x, pt(e).y); if (h?.id !== S.sel) { S.sel = h?.id || null; emit('select'); } c = h; }
    if (!c || findClip(c.id).track.lock) return;
    e.preventDefault(); pause();
    const s = pt(e), g0 = geometry(c), P0 = { ...g0.P }, d0 = Math.hypot(s.x - g0.cx, s.y - g0.cy) || 1, a0 = Math.atan2(s.y - g0.cy, s.x - g0.cx);
    let moved = false;
    const move = (ev) => {
      const q = pt(ev); moved = true;
      if (mode === 'move') {
        let nx = P0.x + (q.x - s.x) / p.w, ny = P0.y + (q.y - s.y) / p.h;
        if (Math.abs(nx) < 0.012) nx = 0; if (Math.abs(ny) < 0.012) ny = 0;      // snap to the centre
        setProp(c, 'x', nx); setProp(c, 'y', ny);
      } else if (mode === 'scale') setProp(c, 'scale', clamp(P0.scale * Math.hypot(q.x - g0.cx, q.y - g0.cy) / d0, 0.03, 8));
      else { let r2 = P0.rot + (Math.atan2(q.y - g0.cy, q.x - g0.cx) - a0) * 180 / Math.PI; r2 = ((r2 + 540) % 360) - 180; if (Math.abs(r2 % 90) < 3) r2 = Math.round(r2 / 90) * 90; setProp(c, 'rot', r2); }
      refresh(); placeBox();
    };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); if (moved) commit(); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });
  fr.addEventListener('wheel', (e) => { const c = selClip(); if (!c || c.type === 'fx' || c.type === 'audio') return; e.preventDefault(); setProp(c, 'scale', clamp(propsAt(c, S.time - c.start).scale * (e.deltaY < 0 ? 1.05 : 1 / 1.05), 0.03, 8)); refresh(); placeBox(); clearTimeout(fr._t); fr._t = setTimeout(() => commit(), 300); }, { passive: false });
}

// ---------- export ----------
function exportDialog() {
  const p = S.project; pause();
  if (projectDur() <= 0) return toast('The timeline is empty. Add a clip first.');
  if (!canExport()) return dialog('Export', el('p', {}, t('This device cannot export video here. Update the system web view, or use the Windows app.')));
  const o = { res: Math.min(p.w, p.h) >= 1080 ? '1080p' : '720p', fps: p.fps, quality: 0.6, name: p.name };
  const info = el('div', { class: 'meta' }), bar = el('div', { class: 'bar' }, el('i')), status = el('div', { class: 'meta' });
  const upd = () => { const s = exportSize(p, o.res), mb = s.w * s.h * o.fps * (0.06 + 0.14 * o.quality) * projectDur() / 8e6; info.textContent = `${s.w} × ${s.h} · ${o.fps} fps · ${fmtTime(projectDur()).slice(0, 5)} · ≈ ${mb.toFixed(mb < 10 ? 1 : 0)} MB`; };
  const form = el('div', { class: 'form' },
    el('label', { class: 'f' }, el('span', {}, t('Name')), el('input', { type: 'text', value: o.name, oninput: (e) => { o.name = e.target.value; } })),
    el('label', { class: 'f' }, el('span', {}, t('Resolution')), el('select', { onchange: (e) => { o.res = e.target.value; upd(); } }, Object.keys(RESOLUTIONS).map((r) => el('option', { value: r, selected: r === o.res }, r)))),
    el('label', { class: 'f' }, el('span', {}, t('Frame rate')), el('select', { onchange: (e) => { o.fps = +e.target.value; upd(); } }, [24, 25, 30, 50, 60].map((f) => el('option', { value: f, selected: f === o.fps }, f + ' fps')))),
    el('label', { class: 'f' }, el('span', {}, t('Quality')), el('input', { type: 'range', min: 0, max: 1, step: 0.05, value: o.quality, oninput: (e) => { o.quality = +e.target.value; upd(); } })),
    info, el('div', { class: 'hint' }, t('No watermark. The file is made on your device.')));
  const signal = { cancel: false };
  const d = dialog('Export', el('div', {}, form, bar, status), [['Cancel', (c) => { signal.cancel = true; c(); }], ['Export', async () => {
    d.node.dataset.lock = '1'; form.classList.add('busy'); d.node.querySelector('.btn.primary').disabled = true; bar.classList.add('on');
    const t0 = performance.now();
    try {
      const r = await exportVideo({ ...o, signal, onProgress: (k, stage) => { bar.firstChild.style.width = (k * 100).toFixed(1) + '%'; status.textContent = stage === 'audio' ? t('Preparing sound…') : `${Math.round(k * 100)}%`; } });
      await host.saveBlob((o.name || 'IBRA STUDIO').replace(/[\\/:*?"<>|]/g, '_') + '.mp4', r.blob);
      status.textContent = `${t('Done')} · ${(r.blob.size / 1e6).toFixed(1)} MB · ${((performance.now() - t0) / 1000).toFixed(0)}s` + (r.audio ? '' : ' · ' + t('without sound'));
      window.__lastExport = r; toast('The video is saved');
    } catch (e) { if (e.message !== 'cancelled') { status.textContent = t('Export failed') + ': ' + (e.message || e); console.error(e); } }
    delete d.node.dataset.lock; form.classList.remove('busy'); d.node.querySelector('.btn.primary').disabled = false; refresh();
  }, 'primary']]);
  upd();
}

// ---------- shortcuts ----------
addEventListener('keydown', (e) => {
  if (!S.project || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== 'range') return;
  if (document.querySelector('.modal-back')) return;
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), fps = S.project.fps;
  const run = (fn) => { e.preventDefault(); fn(); };
  if (e.code === 'Space') run(toggle);
  else if (mod && k === 'z') run(e.shiftKey ? redo : undo);
  else if (mod && k === 'y') run(redo);
  else if (mod && k === 'c') run(copySel);
  else if (mod && k === 'v') run(paste);
  else if (mod && k === 'd') run(duplicateSel);
  else if (mod && k === 'b' || (!mod && (k === 's' || k === 'س'))) run(() => splitAt());
  else if (mod && k === 'e') run(exportDialog);
  else if (k === 'delete' || k === 'backspace') run(() => removeSel(e.shiftKey));
  else if (k === 'q') run(() => trimToPlayhead('left'));
  else if (k === 'w') run(() => trimToPlayhead('right'));
  else if (k === 'k') run(toggleKeyframe);
  else if (k === 'arrowleft') run(() => seek(S.time - (e.shiftKey ? 1 : 1 / fps)));
  else if (k === 'arrowright') run(() => seek(S.time + (e.shiftKey ? 1 : 1 / fps)));
  else if (k === 'home') run(() => seek(0));
  else if (k === 'end') run(() => seek(projectDur()));
  else if (k === '=' || k === '+') run(() => zoomBy(1.4));
  else if (k === '-') run(() => zoomBy(1 / 1.4));
  else if (k === 'escape') { S.sel = null; emit('select'); }
});
addEventListener('beforeunload', () => { if (S.project) dbSaveProject(S.project); });

applyLook(); home();
window.IBRA = { S, seek, exportVideo, importFiles, addMediaClip, home };   // handy for testing and for the host apps

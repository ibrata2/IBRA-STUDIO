// IBRA STUDIO — app shell: home, editor layout, player, toolbar, export, menus, shortcuts.
import { S, el, $, t, on, offAll, emit, uid, clamp, fmtTime, commit, undo, redo, canUndo, canRedo, resetHistory, newProject, projectDur, selClip, findClip,
  dbProjects, dbSaveProject, dbDeleteProject, loadProjectMedia, saveNow, importFiles, kindOfFile } from './store.js';
import { attach, render, refresh, seek, toggle, pause, resetEngine, layersAt, propsAt, baseSize } from './engine.js';
import { mountTimeline, zoomBy, zoomFit, zoomTo } from './timeline.js';
import { mountPanels, pickFiles, showTab } from './panels.js';
import { splitAt, removeSel, duplicateSel, copySel, paste, trimToPlayhead, freezeFrame, toggleKeyframe, setProp, setAspect, addMediaClip } from './ops.js';
import { exportVideo, exportStill, exportAudio, exportSize, canExport, host, RESOLUTIONS } from './exporter.js';
import { ic } from './icons.js';
import { LOGO } from './logo.js';

const VERSION = '1.1.0';
const RATIOS = [['16:9', 1920, 1080, 'YouTube'], ['9:16', 1080, 1920, 'TikTok · Reels'], ['1:1', 1080, 1080, 'Instagram'], ['4:3', 1440, 1080, ''], ['3:4', 1080, 1440, ''], ['4:5', 1080, 1350, 'Post'], ['21:9', 2520, 1080, 'Cinema']];
const app = $('#app');
const measure = document.createElement('canvas').getContext('2d');
let canvas, stage, box, root;

// ---------- small UI helpers ----------
function toast(msg) {
  const n = el('div', { class: 'toast' }, t(msg)); document.body.append(n);
  setTimeout(() => n.classList.add('show'), 10); setTimeout(() => { n.classList.remove('show'); setTimeout(() => n.remove(), 300); }, 2400);
}
on('toast', toast);
function dialog(title, body, buttons = [], wide = false) {
  const close = () => back.remove();
  const back = el('div', { class: 'modal-back', onpointerdown: (e) => { if (e.target === back && !back.dataset.lock) close(); } },
    el('div', { class: 'modal' + (wide ? ' wide' : '') }, el('div', { class: 'modal-title' }, el('span', { class: 'u' }, t(title)), el('button', { class: 'ib', onclick: () => { if (!back.dataset.lock) close(); } }, ic('x', 16))),
      el('div', { class: 'modal-body' }, body),
      buttons.length ? el('div', { class: 'modal-foot' }, buttons.map(([label, fn, cls]) => el('button', { class: 'btn ' + (cls || ''), onclick: () => fn(close) }, t(label)))) : null));
  document.body.append(back); return { close, node: back };
}
const confirmBox = (title, text, yes, fn) => dialog(title, el('p', { class: 'u' }, t(text)), [['Cancel', (c) => c()], [yes, (c) => { c(); fn(); }, 'danger']]);

/** A dropdown menu under an element. items: [label, fn, {icon, key, on, disabled}] or 'hr'. */
function menu(anchor, items) {
  document.querySelector('.menu')?.remove();
  const m = el('div', { class: 'menu' }, items.map((it) => {
    if (it === 'hr') return el('hr');
    const [label, fn, o = {}] = it;
    return el('button', { class: 'menu-item' + (o.on ? ' on' : ''), disabled: o.disabled, onclick: () => { m.remove(); fn(); } }, o.icon ? ic(o.icon, 15) : el('span', { style: { width: '15px' } }), el('span', {}, t(label)), o.key ? el('span', { class: 'k' }, o.key) : null);
  }));
  document.body.append(m);
  const r = anchor.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = clamp(r.left, 6, innerWidth - w - 6) + 'px';
  m.style.top = (r.bottom + 4 + h > innerHeight ? Math.max(6, r.top - h - 4) : r.bottom + 4) + 'px';
  setTimeout(() => addEventListener('pointerdown', function off(e) { if (!m.contains(e.target)) { m.remove(); removeEventListener('pointerdown', off, true); } }, true), 0);
}

// ---------- language and theme ----------
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
const THEME_ICON = { system: 'system', light: 'sun', dark: 'moon' };
function applyLook() {
  const dark = S.theme === 'dark' || (S.theme === 'system' && darkQuery.matches);
  document.documentElement.lang = S.lang; document.documentElement.dir = 'ltr';     // the layout never mirrors
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'; document.title = 'IBRA STUDIO';
}
darkQuery.addEventListener?.('change', () => { if (S.theme === 'system') { applyLook(); if (S.project) refreshAll(); } });
function setTheme(th) { S.theme = th; try { localStorage.setItem('ibra.theme', th); } catch {} applyLook(); rerender(); }
function setLang(l) { S.lang = l; try { localStorage.setItem('ibra.lang', l); } catch {} applyLook(); rerender(); }
function rerender() { if (S.project) openEditor(); else home(); }
function refreshAll() { emit('change', 'all'); }
const settingsItems = () => [
  ['العربية', () => setLang('ar'), { icon: 'lang', on: S.lang === 'ar' }], ['English', () => setLang('en'), { icon: 'lang', on: S.lang === 'en' }], 'hr',
  ['theme.system', () => setTheme('system'), { icon: 'system', on: S.theme === 'system' }], ['theme.light', () => setTheme('light'), { icon: 'sun', on: S.theme === 'light' }],
  ['theme.dark', () => setTheme('dark'), { icon: 'moon', on: S.theme === 'dark' }]];

function about() {
  dialog('About', el('div', { class: 'about' },
    el('div', { class: 'brand' }, el('img', { class: 'brand-mark', src: LOGO, alt: '' }), 'IBRA STUDIO'), el('div', { class: 'muted' }, t('Version') + ' ' + VERSION),
    el('p', { class: 'u' }, t('A free video editor with no watermark, no account and no internet needed. Your files stay on your device.')),
    el('p', { class: 'credit' }, 'برمجة وتطوير ابراهيم الخزرجي'),
    el('a', { class: 'link', href: 'https://ibraprogram.netlify.app/', target: '_blank', rel: 'noopener' }, 'ibraprogram.netlify.app'),
    el('a', { class: 'link', href: 'https://t.me/ibraprogram', target: '_blank', rel: 'noopener' }, 'Telegram: t.me/ibraprogram'),
    el('a', { class: 'link', href: 'https://www.tiktok.com/@ibraprogram', target: '_blank', rel: 'noopener' }, 'TikTok: ibraprogram')));
}
function shortcuts() {
  const k = [['Play / pause', 'Space'], ['Split', 'Ctrl+B'], ['Delete', 'Delete'], ['Delete and close the gap', 'Shift+Delete'], ['Undo', 'Ctrl+Z'], ['Redo', 'Ctrl+Shift+Z'],
    ['Copy', 'Ctrl+C'], ['Paste', 'Ctrl+V'], ['Duplicate', 'Ctrl+D'], ['Trim start to the playhead', 'Q'], ['Trim end to the playhead', 'W'], ['Keyframe', 'K'],
    ['One frame back / forward', '← →'], ['One second back / forward', 'Shift+← →'], ['Zoom the timeline', 'Ctrl + wheel'], ['Export', 'Ctrl+E']];
  dialog('Keyboard shortcuts', el('div', { class: 'keys' }, k.flatMap(([a, b]) => [el('span', { class: 'u' }, t(a)), el('kbd', {}, b)])));
}

// ---------- home ----------
const TOOL_CARDS = [['filevideo', 'Convert video', 'Every video and audio format'], ['shrink', 'Compress', 'Smaller files, same look'], ['sub', 'Speech to text', 'Captions from what is said'],
  ['wand', 'Remove background', 'Cut people out of photos'], ['download', 'Download from link', 'Save a video from a page'], ['tools', 'All IBMC tools', 'Images, PDF, audio and more']];
async function home() {
  pause(); if (S.project) await saveNow();
  S.project = null; S.sel = null; resetEngine(); offAll();
  const projects = (await dbProjects()).sort((a, b) => b.modified - a.modified);
  let q = '';
  const create = (w, h) => { const p = newProject(`${new Date().toISOString().slice(5, 10).replace('-', '')}${projects.length ? '-' + (projects.length + 1) : ''}`, w || 1920, h || 1080); if (!w) p.auto = true; dbSaveProject(p); openProject(p); };
  const tools = () => (host.native ? host.openTools() : toast('The IBMC tools open inside the installed app'));
  const grid = el('div', { class: 'projects' });
  const drawGrid = () => {
    const list = projects.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()));
    grid.replaceChildren(...(list.length ? list.map((p) => el('div', { class: 'proj', onclick: () => openProject(p) },
      el('div', { class: 'proj-thumb', style: (p.cover || p.thumb) ? { backgroundImage: `url(${p.cover || p.thumb})` } : {} }, el('span', { class: 'badge' }, fmtTime(projectDur(p)).slice(0, 5)),
        el('button', { class: 'ib proj-more', onclick: (e) => { e.stopPropagation(); menu(e.currentTarget, [
          ['Open', () => openProject(p), { icon: 'open' }],
          ['Duplicate', async () => { const d = structuredClone(p); d.id = uid(); d.name = p.name + ' (2)'; d.modified = Date.now(); await dbSaveProject(d); home(); }, { icon: 'copy' }],
          ['Rename', () => { const i = el('input', { type: 'text', value: p.name }); dialog('Rename', i, [['Cancel', (c) => c()], ['Save', async (c) => { p.name = i.value.trim() || p.name; await dbSaveProject(p); c(); home(); }, 'cyan']]); setTimeout(() => i.select(), 30); }, { icon: 'pencil' }],
          'hr', ['Delete', () => confirmBox('Delete project', 'This project will be deleted for good.', 'Delete', async () => { await dbDeleteProject(p); home(); }), { icon: 'trash' }]]); } }, ic('more', 16))),
      el('div', { class: 'proj-name' }, p.name), el('div', { class: 'proj-meta' }, `${p.w}×${p.h} · ${new Date(p.modified).toLocaleDateString('en-GB')}`)))
      : [el('div', { class: 'empty u', style: { gridColumn: '1 / -1' } }, t(q ? 'No project has that name.' : 'Your projects will show here.'))]));
  };
  drawGrid();
  app.replaceChildren(el('div', { class: 'home' },
    el('aside', { class: 'side' },
      el('div', { class: 'brand' }, el('img', { class: 'brand-mark', src: LOGO, alt: '' }), 'IBRA STUDIO'),
      el('div', { class: 'side-sec' }, t('Video editing')),
      el('button', { class: 'side-btn on' }, ic('home', 18), el('span', {}, t('Home'))),
      el('button', { class: 'side-btn', onclick: () => create() }, ic('plus', 18), el('span', {}, t('New project'))),
      el('hr'), el('div', { class: 'side-sec' }, 'IBMC'),
      el('button', { class: 'side-btn', onclick: tools }, ic('tools', 18), el('span', {}, t('IBMC tools'))),
      el('div', { class: 'grow' }),
      el('button', { class: 'side-btn', onclick: (e) => menu(e.currentTarget, settingsItems()) }, ic('settings', 18), el('span', {}, t('Settings'))),
      el('button', { class: 'side-btn', onclick: shortcuts }, ic('grid', 18), el('span', {}, t('Keyboard shortcuts'))),
      el('button', { class: 'side-btn', onclick: about }, ic('info', 18), el('span', {}, t('About')))),
    el('main', { class: 'home-main' },
      el('div', { class: 'mtop' }, el('div', { class: 'brand', style: { padding: 0 } }, el('img', { class: 'brand-mark', src: LOGO, alt: '' }), 'IBRA STUDIO'), el('span', { class: 'grow' }),
        el('button', { class: 'ib', onclick: (e) => menu(e.currentTarget, settingsItems()) }, ic('settings', 18)), el('button', { class: 'ib', onclick: about }, ic('info', 18))),
      el('button', { class: 'banner', onclick: () => create() }, el('span', { class: 'plus' }, ic('plus', 18, 2.5)), el('span', {}, t('Create project'))),
      el('div', { class: 'quick' }, TOOL_CARDS.map(([icon, name, sub], i) => el('button', { class: 'qcard', onclick: tools }, i === 0 ? el('span', { class: 'tag' }, 'IBMC') : null,
        el('span', { class: 'qi' }, ic(icon, 20)), el('b', { class: 'u' }, t(name)), el('span', { class: 'u' }, t(sub))))),
      el('div', { class: 'h2' }, t('Start with a frame size')),
      el('div', { class: 'sizes' }, RATIOS.map(([name, w, h, note]) => el('button', { class: 'size', onclick: () => create(w, h) }, el('i', { style: { aspectRatio: `${w}/${h}` } }), el('b', {}, name), el('span', {}, note)))),
      el('div', { class: 'h2 proj-bar' }, el('span', { class: 'grow' }, t('Projects')),
        el('div', { class: 'num', style: { width: '200px' } }, el('i', {}, ic('search', 13)), el('input', { type: 'text', placeholder: t('Search'), style: { width: '100%', textAlign: 'left' }, oninput: (e) => { q = e.target.value; drawGrid(); } }))),
      grid)));
}

async function openProject(p) {
  S.project = p; S.sel = null; S.time = 0; S.pps = 80;
  app.replaceChildren(el('div', { class: 'loading' }, t('Opening…')));
  await loadProjectMedia(p); resetHistory(); openEditor();
}

// ---------- editor ----------
function openEditor() {
  const p = S.project; resetEngine(); offAll();
  canvas = el('canvas', { class: 'screen' });
  box = el('div', { class: 'selbox', hidden: true }, el('i', { class: 'x', title: t('Delete') }, ic('x', 11, 2.5)), ...['nw', 'ne', 'sw', 'se'].map((c) => el('i', { class: 'c ' + c })), el('i', { class: 'rot', title: t('Rotate') }, ic('reset', 11, 2.5)));
  stage = el('div', { class: 'stage' }, el('div', { class: 'frame' }, canvas, box));
  const lib = el('section', { class: 'pane lib' }), insp = el('section', { class: 'pane insp' }), tl = el('div', { class: 'tl' });
  const tc = el('span', { class: 'tc' });
  const playBtn = el('button', { class: 'ib playb', title: t('Play') + ' (Space)', onclick: toggle }, ic('play', 20, 1.6));
  const undoBtn = el('button', { class: 'ib', title: t('Undo') + ' (Ctrl+Z)', onclick: undo }, ic('undo', 17));
  const redoBtn = el('button', { class: 'ib', title: t('Redo') + ' (Ctrl+Shift+Z)', onclick: redo }, ic('redo', 17));
  const savedTime = el('span', {}, '');
  const saved = el('span', { class: 'saved' }, el('span', { class: 'dot' }, ic('check', 10, 3)), el('span', {}, t('Auto saved')), savedTime);
  const snapBtn = el('button', { class: 'ib tog' + (S.snap ? ' on' : ''), title: t('Snap'), onclick: () => { S.snap = !S.snap; snapBtn.classList.toggle('on', S.snap); } }, ic('magnet', 17));
  const zoomRange = el('input', { type: 'range', min: 0, max: 100, step: 1, oninput: (e) => zoomTo(4 * Math.pow(150, e.target.value / 100)) });
  const tb = (icon, title, fn, key, cls = '') => el('button', { class: 'ib ' + cls, title: t(title) + (key ? ` (${key})` : ''), onclick: fn }, ic(icon, 17));
  const sheet = (name, tab) => () => { if (tab) showTab(tab); const cur = root.dataset.sheet; root.dataset.sheet = cur === name && !tab ? '' : name; for (const b of root.querySelectorAll('.mnav button')) b.classList.toggle('on', b.dataset.k === (root.dataset.sheet ? (tab || name) : '')); };
  const ratioBtn = el('button', { class: 'chipbtn', onclick: (e) => menu(e.currentTarget, [
    ['Original', () => { const v = S.project.tracks.flatMap((x) => x.clips).find((x) => x.type === 'video' || x.type === 'image'), m = v && S.media.get(v.mid); if (m?.w) { const k = Math.min(1, 3840 / Math.max(m.w, m.h)), ev = (n) => Math.max(2, Math.round(n * k / 2) * 2); setAspect(ev(m.w), ev(m.h)); fitStage(); } else toast('Add a video or photo first'); }, { icon: 'image' }],
    'hr', ...RATIOS.map(([n, w, h, note]) => [`${n}${note ? '  ·  ' + note : ''}`, () => { setAspect(w, h); fitStage(); }, { icon: w > h ? 'monitor' : 'phone', on: p.w * h === p.h * w }])]) }, ic('ratio', 12), t('Ratio'));

  root = el('div', { class: 'editor', 'data-sheet': '' },
    el('header', { class: 'etop' },
      el('div', { class: 'brand' }, el('img', { class: 'brand-mark', src: LOGO, alt: '' }), 'IBRA STUDIO'),
      el('button', { class: 'menu-btn', onclick: (e) => menu(e.currentTarget, [
        ['Home', goHome, { icon: 'home' }], ['New project', () => { goHome().then(() => app.querySelector('.banner')?.click()); }, { icon: 'plus' }], 'hr',
        ['Import media', () => pickFiles(), { icon: 'upload', key: 'Ctrl+I' }], ['Export', exportDialog, { icon: 'download', key: 'Ctrl+E' }], ['Export audio only', exportAudioOnly, { icon: 'music' }],
        ['Save this frame as a picture', saveStill, { icon: 'camera' }], 'hr',
        ['Undo', undo, { icon: 'undo', key: 'Ctrl+Z', disabled: !canUndo() }], ['Redo', redo, { icon: 'redo', key: 'Ctrl+Shift+Z', disabled: !canRedo() }],
        ['Copy', copySel, { icon: 'copy', key: 'Ctrl+C' }], ['Paste', paste, { icon: 'copy', key: 'Ctrl+V' }], 'hr',
        ['IBMC tools', () => (host.native ? host.openTools() : toast('The IBMC tools open inside the installed app')), { icon: 'tools' }],
        ...settingsItems(), 'hr', ['Keyboard shortcuts', shortcuts, { icon: 'grid' }], ['About', about, { icon: 'info' }]]) }, t('Menu'), ic('down', 12)),
      saved,
      el('div', { class: 'ptitle' }, el('input', { value: p.name, onchange: (e) => { p.name = e.target.value.trim() || p.name; commit(); } })),
      el('div', { class: 'grow' }),
      el('button', { class: 'ib', title: t('Home'), onclick: goHome }, ic('home', 17)),
      el('button', { class: 'ib hide-m', title: t('Settings'), onclick: (e) => menu(e.currentTarget, settingsItems()) }, ic(THEME_ICON[S.theme], 17)),
      el('button', { class: 'export', onclick: exportDialog }, ic('upload', 14, 2.2), t('Export'))),
    lib,
    el('section', { class: 'pane player' },
      el('div', { class: 'phead' }, el('b', { class: 'grow u' }, t('Player')), el('button', { class: 'ib', onclick: (e) => menu(e.currentTarget, [['Save this frame as a picture', saveStill, { icon: 'camera' }], ['Set as cover', setCover, { icon: 'image' }]]) }, ic('menu', 16))),
      stage,
      el('div', { class: 'pbar' }, tc,
        el('div', { style: { display: 'flex', alignItems: 'center', gap: '2px' } }, el('button', { class: 'ib', title: t('One frame back') + ' (←)', onclick: () => seek(S.time - 1 / p.fps) }, ic('back', 15)), playBtn, el('button', { class: 'ib', title: t('One frame forward') + ' (→)', onclick: () => seek(S.time + 1 / p.fps) }, ic('fwd', 15))),
        el('div', { class: 'pright' }, ratioBtn,
          el('button', { class: 'ib', title: t('Save this frame as a picture'), onclick: saveStill }, ic('camera', 15)),
          el('button', { class: 'ib', title: t('Full screen'), onclick: () => (document.fullscreenElement ? document.exitFullscreen() : stage.requestFullscreen?.()) }, ic('full', 15))))),
    insp,
    el('section', { class: 'pane tlpane' }, el('div', { class: 'tl-split' }),
      el('div', { class: 'toolbar' },
        tb('upload', 'Import media', () => pickFiles(), 'Ctrl+I', 'hide-m'), el('span', { class: 'sep hide-m' }), undoBtn, redoBtn, el('span', { class: 'sep' }),
        tb('split', 'Split', () => splitAt(), 'Ctrl+B'), tb('trimL', 'Trim start to the playhead', () => trimToPlayhead('left'), 'Q'), tb('trimR', 'Trim end to the playhead', () => trimToPlayhead('right'), 'W'),
        tb('trash', 'Delete', () => removeSel(), 'Del'), el('span', { class: 'sep' }),
        tb('copy', 'Duplicate', duplicateSel, 'Ctrl+D'), tb('freeze', 'Freeze frame', freezeFrame), tb('kf', 'Keyframe', toggleKeyframe, 'K'),
        tb('crop', 'Crop', () => { if (selClip()?.type === 'video' || selClip()?.type === 'image') { emit('inspect', 'video'); } else toast('Select a video clip first'); }, '', 'hide-m'),
        el('span', { class: 'grow' }),
        tb('mic', 'Record voice-over', () => { showTab('audio'); setTimeout(() => app.querySelector('.subnav .sn.child:last-child')?.click(), 0); }, '', 'hide-m'),
        snapBtn, el('span', { class: 'sep' }),
        el('div', { class: 'zoomer' }, tb('zout', 'Zoom out', () => zoomBy(1 / 1.4)), zoomRange, tb('zin', 'Zoom in', () => zoomBy(1.4)), tb('shrink', 'Fit', zoomFit))),
      tl),
    el('nav', { class: 'mnav' }, [['insp', 'pencil', 'Edit'], ['media', 'video', 'Media'], ['audio', 'music', 'Audio'], ['text', 'text', 'Text'], ['stickers', 'sticker', 'Stickers'], ['fx', 'fx', 'Effects'], ['filters', 'filter', 'Filters'], ['tr', 'tr', 'Transitions']]
      .map(([k, icon, name]) => { const b = el('button', { onclick: k === 'insp' ? sheet('insp') : sheet('lib', k) }, ic(icon, 20), el('span', {}, t(name))); b.dataset.k = k; return b; })));
  app.replaceChildren(root);
  attach(canvas); mountTimeline(tl); mountPanels(lib, insp);
  const upd = () => { tc.replaceChildren(el('b', {}, fmtTime(S.time, p.fps).replace(/^/, '00:')), ' / ' + '00:' + fmtTime(projectDur(), p.fps)); };
  const hist = () => { undoBtn.disabled = !canUndo(); redoBtn.disabled = !canRedo(); };
  const zoomUpd = () => { zoomRange.value = Math.log(S.pps / 4) / Math.log(150) * 100; };
  on('time', () => { upd(); placeBox(); }); on('play', () => { playBtn.replaceChildren(ic(S.playing ? 'pause' : 'play', 20, 1.6)); placeBox(); });
  on('change', () => { hist(); upd(); refresh(); placeBox(); }); on('resize', () => setTimeout(fitStage, 0));
  on('saved', () => { savedTime.textContent = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); });
  on('select', placeBox); on('live', placeBox); on('dragging', () => refresh()); on('zoomed', zoomUpd);
  on('cover', setCover); on('modify', modifyDialog); on('zoomfit', () => { zoomFit(); zoomUpd(); });
  new ResizeObserver(fitStage).observe(stage);
  stageInput(); splitter(root.querySelector('.tl-split')); hist(); upd(); fitStage(); emit('change', 'all'); setTimeout(() => { zoomFit(); zoomUpd(); }, 30);
  root.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
  root.addEventListener('drop', async (e) => { const fs = [...(e.dataTransfer?.files || [])].filter(kindOfFile); if (fs.length) { e.preventDefault(); e.stopPropagation(); for (const m of await importFiles(fs)) addMediaClip(m); } });
  root.addEventListener('pointerdown', (e) => { if (root.dataset.sheet && e.target.closest('.stage, .tl')) { root.dataset.sheet = ''; for (const b of root.querySelectorAll('.mnav button')) b.classList.remove('on'); } });
}

async function goHome() { const p = S.project; if (p) { p.thumb = snapshot(); await saveNow(); } return home(); }
function splitter(bar) {
  bar.addEventListener('pointerdown', (e) => {
    e.preventDefault(); const total = root.clientHeight;
    const move = (ev) => { const h = clamp(total - (ev.clientY - root.getBoundingClientRect().top), 150, total - 260); root.style.setProperty('--tl-h', h + 'px'); fitStage(); };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });
}

function snapshot() { try { const c = document.createElement('canvas'), k = 320 / Math.max(canvas.width, canvas.height); c.width = canvas.width * k; c.height = canvas.height * k; c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.7); } catch { return ''; } }
function setCover() { S.project.cover = snapshot(); commit(); toast('The frame at the playhead is now the cover'); }
async function saveStill() { host.saveBlob(`${S.project.name}-${fmtTime(S.time).replace(/:/g, '-')}.png`, await exportStill()); }
async function exportAudioOnly() {
  try { const b = await exportAudio(); await host.saveBlob((S.project.name || 'IBRA STUDIO') + '.wav', b); toast('The sound is saved'); } catch (e) { toast(t(e.message)); }
}

function fitStage() {
  const p = S.project; if (!p || !stage) return;
  const fr = stage.firstChild, aw = stage.clientWidth - 20, ah = stage.clientHeight - 20, k = Math.min(aw / p.w, ah / p.h);
  fr.style.width = Math.max(20, p.w * k) + 'px'; fr.style.height = Math.max(20, p.h * k) + 'px'; render(); placeBox();
}

// ---------- moving things on the preview ----------
function geometry(c) {
  const p = S.project, P = propsAt(c, clamp(S.time - c.start, 0, c.dur)), B = baseSize(c, p.w, p.h, measure);
  return { P, cx: p.w / 2 + P.x * p.w, cy: p.h / 2 + P.y * p.h, w: B.w * P.scale, h: B.h * P.scale, rot: P.rot };
}
function placeBox() {
  if (!box) return; const c = selClip(), p = S.project;
  const show = c && c.type !== 'fx' && c.type !== 'audio' && S.time >= c.start && S.time <= c.start + c.dur && !S.playing;
  box.hidden = !show; if (!show) return;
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
    const target = e.target.closest('i'), cls = target?.classList;
    if (cls?.contains('x')) { removeSel(); return; }
    let mode = cls?.contains('rot') ? 'rot' : cls?.contains('c') ? 'scale' : 'move', c = selClip();
    if (mode === 'move') { const h = hit(pt(e).x, pt(e).y); if (h?.id !== S.sel) { S.sel = h?.id || null; emit('select'); } c = h; }
    if (!c || findClip(c.id).track.lock) return;
    e.preventDefault(); pause();
    const s = pt(e), g0 = geometry(c), P0 = { ...g0.P }, d0 = Math.hypot(s.x - g0.cx, s.y - g0.cy) || 1, a0 = Math.atan2(s.y - g0.cy, s.x - g0.cx);
    let moved = false;
    const move = (ev) => {
      const q = pt(ev); moved = true;
      if (mode === 'move') {
        let nx = P0.x + (q.x - s.x) / p.w, ny = P0.y + (q.y - s.y) / p.h;
        if (Math.abs(nx) < 0.012) nx = 0; if (Math.abs(ny) < 0.012) ny = 0;
        setProp(c, 'x', nx); setProp(c, 'y', ny);
      } else if (mode === 'scale') setProp(c, 'scale', clamp(P0.scale * Math.hypot(q.x - g0.cx, q.y - g0.cy) / d0, 0.03, 8));
      else { let r2 = P0.rot + (Math.atan2(q.y - g0.cy, q.x - g0.cx) - a0) * 180 / Math.PI; r2 = ((r2 + 540) % 360) - 180; if (Math.abs(r2 % 90) < 3) r2 = Math.round(r2 / 90) * 90; setProp(c, 'rot', r2); }
      refresh(); placeBox(); emit('live');
    };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); if (moved) commit(); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  });
  fr.addEventListener('wheel', (e) => { const c = selClip(); if (!c || c.type === 'fx' || c.type === 'audio') return; e.preventDefault(); setProp(c, 'scale', clamp(propsAt(c, S.time - c.start).scale * (e.deltaY < 0 ? 1.05 : 1 / 1.05), 0.03, 8)); refresh(); placeBox(); clearTimeout(fr._t); fr._t = setTimeout(() => commit(), 300); }, { passive: false });
}

// ---------- project settings ----------
function modifyDialog() {
  const p = S.project, o = { w: p.w, h: p.h, fps: p.fps };
  const sel = el('select', { onchange: (e) => { const r = RATIOS[+e.target.value]; if (r) { o.w = r[1]; o.h = r[2]; } } },
    !RATIOS.some(([, w, h]) => w * p.h === h * p.w) && el('option', { value: -1, selected: true }, `${p.w} × ${p.h}`),
    RATIOS.map(([n, w, h, note], i) => el('option', { value: i, selected: w * p.h === h * p.w }, `${n}${note ? ' · ' + note : ''}`)));
  const fps = el('select', { onchange: (e) => { o.fps = +e.target.value; } }, [24, 25, 30, 50, 60].map((f) => el('option', { value: f, selected: f === p.fps }, f + ' fps')));
  dialog('Project settings', el('div', {}, el('div', { class: 'f inline' }, el('span', {}, t('Aspect ratio')), sel), el('div', { class: 'f inline' }, el('span', {}, t('Frame rate')), fps)),
    [['Cancel', (c) => c()], ['Save', (c) => { p.fps = o.fps; p.auto = false; setAspect(o.w, o.h); fitStage(); c(); }, 'cyan']]);
}

// ---------- export ----------
function exportDialog() {
  const p = S.project; pause();
  if (projectDur() <= 0) return dialog('Export', el('p', { class: 'u' }, t("Couldn't export. The timeline is empty. Add some clips and try again.")), [['OK', (c) => c(), 'cyan']]);
  if (!canExport()) return dialog('Export', el('p', { class: 'u' }, t('This device cannot export video here. Update the system web view, or use the Windows app.')));
  const o = { res: Math.min(p.w, p.h) >= 1080 ? '1080p' : (Math.min(p.w, p.h) >= 720 ? '720p' : '480p'), fps: p.fps, quality: 0.6, name: p.name };
  const info = el('div', { class: 'muted u' }), bar = el('div', { class: 'bar' }, el('i')), status = el('div', { class: 'muted u' });
  const upd = () => { const s = exportSize(p, o.res), mb = s.w * s.h * o.fps * (0.06 + 0.14 * o.quality) * projectDur() / 8e6; info.textContent = `${t('Duration')}: ${fmtTime(projectDur()).slice(0, 5)} | ${t('Size')}: ≈ ${mb.toFixed(mb < 10 ? 1 : 0)} MB · ${s.w} × ${s.h}`; };
  const row = (label, control) => el('div', { class: 'f inline' }, el('span', {}, t(label)), control);
  const pick = (opts, val, fn) => el('select', { onchange: (e) => { fn(e.target.value); upd(); } }, opts.map(([v, n]) => el('option', { value: v, selected: String(v) === String(val) }, n)));
  const form = el('div', { class: 'exp form' },
    el('div', {}, el('div', { class: 'exp-cover', style: { backgroundImage: `url(${p.cover || snapshot()})` } }), el('div', { class: 'muted u', style: { marginTop: '8px' } }, t('No watermark. The file is made on your device.'))),
    el('div', {},
      row('Name', el('input', { type: 'text', value: o.name, oninput: (e) => { o.name = e.target.value; } })),
      el('div', { class: 'sec-h', style: { marginTop: '10px' } }, el('span', { class: 'chk' }, ic('check', 11, 3)), el('b', {}, t('Video'))),
      row('Resolution', pick(Object.keys(RESOLUTIONS).map((r) => [r, r]), o.res, (v) => { o.res = v; })),
      row('Bit rate', pick([[0.3, t('Lower')], [0.6, t('Recommended')], [1, t('Higher')]], o.quality, (v) => { o.quality = +v; })),
      row('Codec', pick([['h264', 'H.264']], 'h264', () => {})), row('Format', pick([['mp4', 'mp4']], 'mp4', () => {})),
      row('Frame rate', pick([24, 25, 30, 50, 60].map((f) => [f, f + 'fps']), o.fps, (v) => { o.fps = +v; })),
      el('div', { class: 'sec-h', style: { marginTop: '10px' } }, el('span', { class: 'chk' }, ic('check', 11, 3)), el('b', {}, t('Audio'))),
      el('div', { class: 'muted u' }, t('The sound is mixed into the video. For sound only, use Menu › Export audio only.')))),
    foot = el('div', {}, info, bar, status);
  const signal = { cancel: false };
  const d = dialog(`${t('Export')} · ${p.name}`, el('div', {}, form, foot), [['Cancel', (c) => { signal.cancel = true; c(); }], ['Export', async () => {
    d.node.dataset.lock = '1'; form.classList.add('busy'); const btn = d.node.querySelector('.btn.cyan'); btn.disabled = true; bar.classList.add('on');
    const t0 = performance.now();
    try {
      const r = await exportVideo({ ...o, signal, onProgress: (k, stage) => { bar.firstChild.style.width = (k * 100).toFixed(1) + '%'; status.textContent = stage === 'audio' ? t('Preparing sound…') : `${t('Exporting')} ${Math.round(k * 100)}%`; } });
      await host.saveBlob((o.name || 'IBRA STUDIO').replace(/[\\/:*?"<>|]/g, '_') + '.mp4', r.blob);
      status.textContent = `${t('Done')} · ${(r.blob.size / 1e6).toFixed(1)} MB · ${((performance.now() - t0) / 1000).toFixed(0)}s` + (r.audio ? '' : ' · ' + t('without sound'));
      window.__lastExport = r; toast('The video is saved');
    } catch (e) { if (e.message !== 'cancelled') { status.textContent = t('Export failed') + ': ' + (e.message || e); console.error(e); } }
    delete d.node.dataset.lock; form.classList.remove('busy'); btn.disabled = false; refresh();
  }, 'cyan']], true);
  upd();
}

// ---------- shortcuts ----------
addEventListener('keydown', (e) => {
  if (!S.project || (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== 'range')) return;
  if (document.querySelector('.modal-back')) return;
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), fps = S.project.fps;
  const run = (fn) => { e.preventDefault(); fn(); };
  if (e.code === 'Space') run(toggle);
  else if (mod && e.code === 'KeyZ') run(e.shiftKey ? redo : undo);
  else if (mod && e.code === 'KeyY') run(redo);
  else if (mod && e.code === 'KeyC') run(copySel);
  else if (mod && e.code === 'KeyV') run(paste);
  else if (mod && e.code === 'KeyD') run(duplicateSel);
  else if (mod && e.code === 'KeyB') run(() => splitAt());
  else if (mod && e.code === 'KeyE') run(exportDialog);
  else if (mod && e.code === 'KeyI') run(() => pickFiles());
  else if (!mod && e.code === 'KeyS') run(() => splitAt());
  else if (k === 'delete' || k === 'backspace') run(() => removeSel(e.shiftKey));
  else if (!mod && e.code === 'KeyQ') run(() => trimToPlayhead('left'));
  else if (!mod && e.code === 'KeyW') run(() => trimToPlayhead('right'));
  else if (!mod && e.code === 'KeyK') run(toggleKeyframe);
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
window.IBRA = { S, seek, exportVideo, exportAudio, importFiles, addMediaClip, home: goHome, select: (id) => { S.sel = id; emit('select'); } };

// IBRA STUDIO — the library (left) and the inspector (right).
import { S, el, $, t, on, emit, commit, selClip, findClip, importFiles, removeMedia, clamp, fmtTime, allClips } from './store.js';
import { PRESETS, TRANSITIONS, ANIMS_IN, ANIMS_OUT, FX, KF_PROPS, refresh, seek, propsAt } from './engine.js';
import { addMediaClip, addText, addSticker, addFx, importSrt, setSpeed, setProp, toggleKeyframe } from './ops.js';
import { toSrt, host } from './exporter.js';
import { ic } from './icons.js';
import { autoCaptions, SPOKEN, MODELS, engine } from './captions.js';

// ---------- library ----------
const TABS = [['media', 'video', 'Media'], ['audio', 'music', 'Audio'], ['text', 'text', 'Text'], ['stickers', 'sticker', 'Stickers'], ['fx', 'fx', 'Effects'],
  ['tr', 'tr', 'Transitions'], ['captions', 'captions', 'Captions'], ['filters', 'filter', 'Filters'], ['adjust', 'adjust', 'Adjustment']];
const NAV = {
  media: [['Import', ['local:Media']], ['Library', ['bg:Backgrounds', 'colors:Colors']]],
  audio: [['Import', ['local:Music']], ['Record', ['rec:Voice-over']]],
  text: [['Add text', ['default:Default text']], ['Text template', ['tpl:Templates']], ['Fonts', ['fonts:My fonts']]],
  stickers: [['Stickers', ['faces:Faces', 'hands:Hands', 'hearts:Hearts', 'signs:Symbols', 'arrows:Arrows', 'nature:Nature']]],
  fx: [['Video effects', ['basic:Basic', 'retro:Retro', 'motion:Motion', 'light:Light']]],
  tr: [['Transitions', ['basic:Basic', 'slide:Slide', 'wipe:Wipe', 'camera:Camera', 'shape:Shape']]],
  captions: [['Captions', ['auto:Auto captions', 'import:Import captions', 'add:Add captions']]],
  filters: [['Filters', ['featured:Featured', 'life:Life', 'retro:Retro', 'movies:Movies', 'mono:Mono']]],
  adjust: [['Add adjustment', ['custom:Custom adjustment']]],
};
const FX_GROUPS = { basic: ['vignette', 'blur', 'tint', 'letterbox'], retro: ['old', 'grain', 'rgb', 'glitch'], motion: ['shake', 'zoomPulse'], light: ['flash', 'strobe'] };
const TR_GROUPS = { basic: ['fade', 'flash', 'blur'], slide: ['slideL', 'slideR', 'slideU', 'slideD'], wipe: ['wipeL', 'wipeR', 'wipeU', 'wipeD'], camera: ['zoomIn', 'zoomOut', 'spin'], shape: ['circle'] };
const LOOK_GROUPS = { featured: ['vivid', 'cinema', 'gold', 'teal', 'dream'], life: ['warm', 'cool', 'rose', 'fade'], retro: ['vintage', 'fade', 'warm'], movies: ['cinema', 'drama', 'night', 'teal'], mono: ['mono', 'noir'] };
const STICKERS = {
  faces: '😀 😃 😄 😁 😆 😂 🤣 😊 😍 🥰 😘 😎 🤩 🥳 😏 😮 😱 😭 😡 🤔 🤫 🙄 😴 🤯 🥺 😇 🤗 😬',
  hands: '👍 👎 👏 🙏 💪 ✌️ 🤞 👌 🤙 👉 👈 👆 👇 ✋ 👋 🤝 🫶 ☝️',
  hearts: '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💔 💖 💗 💕 💞 💯 💋',
  signs: '🔥 ⭐ ✨ 💥 💫 ✅ ❌ ⚠️ ❗ ❓ 💬 🔔 📍 📞 💰 🛒 🎁 🏆 👑 💎 🎉 🎬 🎵 📸 ⏰ 🆕 🆓 🔝',
  arrows: '➡️ ⬅️ ⬆️ ⬇️ ↗️ ↘️ ↙️ ↖️ 🔄 🔁 ⤴️ ⤵️ ▶️ ⏩ ⏪',
  nature: '🌹 🌸 🌺 🌻 🦋 🌙 ☀️ ⚡ 🌈 ☁️ ❄️ 🌊 🍀 🌴',
};
const TEXT_STYLES = [
  ['Title', { size: 0.1, bold: true, strokeW: 0, shadow: 0.5 }],
  ['Subtitle', { size: 0.045, y: 0.36, bgOp: 0.55, bold: false, shadow: 0 }],
  ['Outline', { size: 0.08, strokeW: 8, stroke: '#000000', color: '#ffffff', shadow: 0 }],
  ['Neon', { size: 0.08, color: '#39e0ff', glow: 0.5, shadow: 0, strokeW: 0 }],
  ['Gold', { size: 0.085, color: '#d4af37', strokeW: 4, stroke: '#3a2a00', shadow: 0.4 }],
  ['Red tag', { size: 0.055, color: '#ffffff', bg: '#e3192b', bgOp: 1, shadow: 0 }],
  ['Yellow pop', { size: 0.085, color: '#ffe600', strokeW: 9, stroke: '#000000', shadow: 0, anIn: 'pop' }],
  ['Typewriter', { size: 0.05, bold: false, anIn: 'typewriter', anInDur: 1.5, font: 'Courier New' }],
];
const PRESET_STYLES = [  // the "Aa" tiles in the inspector
  { color: '#ffffff', strokeW: 0, bgOp: 0, glow: 0 }, { color: '#ffffff', strokeW: 6, stroke: '#000000', bgOp: 0, glow: 0 }, { color: '#000000', strokeW: 6, stroke: '#ffffff', bgOp: 0, glow: 0 },
  { color: '#ffe600', strokeW: 6, stroke: '#000000', bgOp: 0, glow: 0 }, { color: '#ff3b3b', strokeW: 5, stroke: '#ffffff', bgOp: 0, glow: 0 }, { color: '#ff9f1c', strokeW: 5, stroke: '#3a1c00', bgOp: 0, glow: 0 },
  { color: '#19c3cf', strokeW: 0, glow: 0.55, bgOp: 0 }, { color: '#ffffff', bg: '#000000', bgOp: 0.75, strokeW: 0, glow: 0 }, { color: '#000000', bg: '#ffffff', bgOp: 1, strokeW: 0, glow: 0 },
  { color: '#ffffff', bg: '#e3192b', bgOp: 1, strokeW: 0, glow: 0 }, { color: '#d4af37', strokeW: 4, stroke: '#2a1e00', glow: 0, bgOp: 0 }, { color: '#b388ff', glow: 0.5, strokeW: 0, bgOp: 0 },
];
const BACKGROUNDS = [['#000000', '#000000'], ['#ffffff', '#ffffff'], ['#0f2027', '#2c5364'], ['#e3192b', '#1e7bff'], ['#f7971e', '#ffd200'], ['#8e2de2', '#4a00e0'],
  ['#11998e', '#38ef7d'], ['#fc466b', '#3f5efb'], ['#232526', '#414345'], ['#d4af37', '#1a1300'], ['#ff512f', '#dd2476'], ['#00c6ff', '#0072ff']];
const COLORS = ['#000000', '#ffffff', '#e3192b', '#1e7bff', '#19c3cf', '#ffd200', '#2ecc71', '#9b59b6', '#ff7a00', '#7f8c8d', '#d4af37', '#ff4fa3'];
const FONTS = ['Tahoma', 'Arial', 'Segoe UI', 'Times New Roman', 'Courier New', 'Georgia', 'Impact', 'Verdana', 'Traditional Arabic', 'Simplified Arabic', 'Arabic Typesetting', 'Sakkal Majalla', 'Aldhabi', 'Andalus', 'Geeza Pro', 'Damascus', 'Noto Naskh Arabic', 'Noto Kufi Arabic', 'Noto Sans Arabic', 'Roboto', 'sans-serif', 'serif'];
const customFonts = [];

const libState = { tab: 'media', sub: {} };
let lib, insp, picker, liveEdit = false, sample = '';

export function mountPanels(libNode, inspNode) {
  lib = libNode; insp = inspNode;
  picker ||= document.body.appendChild(el('input', { type: 'file', multiple: true, hidden: true, onchange: async () => {
    const files = [...picker.files]; picker.value = '';
    const n = await importFiles(files); if (!n.length) emit('toast', 'No supported media in what you chose');
    else if (picker._add) for (const m of n) addMediaClip(m);
  } }));
  sample ||= sampleScene();
  on('change', () => { drawLib(); if (!liveEdit) drawInsp(); });
  on('select', () => { insState.key = null; drawInsp(); if (['tr', 'filters'].includes(libState.tab)) drawLib(); });
  on('time', () => { if (selClip()?.kf?.length && !liveEdit) drawInsp(); });
  on('inspect', (tab) => { insState.forceTab = tab; drawInsp(); });
  drawLib(); drawInsp();
}
export const pickFiles = (accept = 'video/*,audio/*,image/*', addToTimeline = false) => { picker.accept = accept; picker._add = addToTimeline; picker.click(); };
export const showTab = (tab) => { libState.tab = tab; drawLib(); };

function sampleScene() {   // a small picture to preview filters on when no clip is picked
  const c = document.createElement('canvas'); c.width = 160; c.height = 125; const g = c.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 0, 125); sky.addColorStop(0, '#3a7bd5'); sky.addColorStop(0.6, '#f6b56b'); sky.addColorStop(1, '#e6735c'); g.fillStyle = sky; g.fillRect(0, 0, 160, 125);
  g.fillStyle = '#ffe9a8'; g.beginPath(); g.arc(112, 58, 15, 0, 7); g.fill();
  g.fillStyle = '#2d4a3e'; g.beginPath(); g.moveTo(0, 95); g.quadraticCurveTo(45, 62, 92, 92); g.quadraticCurveTo(128, 72, 160, 90); g.lineTo(160, 125); g.lineTo(0, 125); g.fill();
  g.fillStyle = '#1b2f27'; g.fillRect(0, 108, 160, 17);
  return c.toDataURL('image/jpeg', 0.8);
}

function needSel(types) {
  const c = selClip();
  if (!c || (types && !types.includes(c.type))) { emit('toast', 'Select a clip on the timeline first'); return null; }
  return c;
}

const card = ({ name, th, cls = '', on: isOn, onclick, add, del, extra }) => el('div', { class: 'card' + (isOn ? ' on' : '') }, el('div', { class: 'card-th ' + cls, style: th ? { backgroundImage: `url(${th})` } : {}, onclick },
  extra, add && el('button', { class: 'add', title: t('Add to timeline'), onclick: (e) => { e.stopPropagation(); add(); } }, ic('plus', 14, 2.5)),
  del && el('button', { class: 'del', title: t('Remove'), onclick: (e) => { e.stopPropagation(); del(); } }, ic('x', 12, 2.2))), el('div', { class: 'card-name' }, name));

function drawLib() {
  if (!lib || !S.project) return;
  const tab = libState.tab, nav = NAV[tab], firstSub = nav[0][1][0].split(':')[0], sub = libState.sub[tab] || firstSub;
  const tabs = el('div', { class: 'tabs' }, el('div', { class: 'tabs-scroll' }, TABS.map(([id, icon, name]) => el('button', { class: 'tab' + (tab === id ? ' on' : ''), onclick: () => { libState.tab = id; drawLib(); } }, ic(icon, 18), el('span', {}, t(name))))));
  const subnav = el('div', { class: 'subnav' }, nav.flatMap(([group, kids]) => {
    const single = kids.length === 1 && group !== 'Import';
    if (single) { const [id] = kids[0].split(':'); return [el('button', { class: 'sn group' + (sub === id ? ' on' : ''), onclick: () => { libState.sub[tab] = id; drawLib(); } }, t(group))]; }
    return [el('div', { class: 'sn group' }, t(group), ic('down', 12)), ...kids.map((k) => { const [id, name] = k.split(':'); return el('button', { class: 'sn child' + (sub === id ? ' on' : ''), onclick: () => { libState.sub[tab] = id; drawLib(); } }, t(name)); })];
  }));
  const body = el('div', { class: 'lib-body' });
  const c = selClip(), used = new Set(allClips().map((x) => x.mid));
  if ((tab === 'media' || tab === 'audio') && sub === 'local') {
    const list = [...S.media.values()].filter((m) => (tab === 'audio' ? m.kind === 'audio' : m.kind !== 'audio'));
    const drop = el('div', { class: 'drop', onclick: () => pickFiles(tab === 'audio' ? 'audio/*' : 'video/*,image/*') },
      el('b', {}, el('span', { class: 'pc' }, ic('plus', 14, 2.5)), t('Import')), el('span', { class: 'u' }, t(tab === 'audio' ? 'Add music or a voice-over from your device' : 'Drag and drop videos, photos, and audio files here')));
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    if (!list.length) body.append(drop);
    else body.append(el('div', { class: 'frow' }, el('button', { class: 'btn grow', onclick: () => pickFiles(tab === 'audio' ? 'audio/*' : 'video/*,image/*') }, ic('plus', 14), t('Import'))),
      el('div', { class: 'grid' }, list.map((m) => {
        const n = card({ name: m.missing ? '⚠ ' + m.name : m.name, th: m.thumb, cls: m.kind === 'audio' ? 'audio' : '', onclick: () => addMediaClip(m), add: () => addMediaClip(m), del: () => { removeMedia(m.id); commit(); },
          extra: [m.kind === 'audio' ? ic('wave', 30, 1.5) : null, m.kind !== 'image' ? el('span', { class: 'dur' }, fmtTime(m.dur).slice(0, 5)) : null, used.has(m.id) ? el('span', { class: 'used' }, t('Added')) : null] });
        n.draggable = true; n.addEventListener('dragstart', (e) => e.dataTransfer.setData('text/ibra-media', m.id));
        if (m.missing) n.classList.add('missing'); return n;
      })));
  } else if (tab === 'media' && sub === 'bg') {
    body.append(el('div', { class: 'lib-title' }, t('Backgrounds')), el('div', { class: 'grid' }, BACKGROUNDS.map(([a, b], i) => card({ name: t('Background') + ' ' + (i + 1), cls: '', onclick: () => addBackground(a, b), add: () => addBackground(a, b),
      extra: el('div', { style: { position: 'absolute', inset: 0, background: `linear-gradient(160deg, ${a}, ${b})` } }) }))));
  } else if (tab === 'media' && sub === 'colors') {
    body.append(el('div', { class: 'lib-title' }, t('Colors')), el('div', { class: 'grid' }, COLORS.map((a) => card({ name: a, onclick: () => addBackground(a, a), add: () => addBackground(a, a),
      extra: el('div', { style: { position: 'absolute', inset: 0, background: a } }) }))));
  } else if (tab === 'audio' && sub === 'rec') {
    body.append(el('div', { class: 'drop', onclick: recordVoice }, el('b', {}, el('span', { class: 'pc', id: 'recdot' }, ic('mic', 13, 2.2)), t(rec ? 'Stop recording' : 'Record voice-over')),
      el('span', { class: 'u' }, t('Records from the microphone and puts the voice on the timeline at the playhead.'))));
  } else if (tab === 'text' && sub === 'default') {
    body.append(el('div', { class: 'grid' }, card({ name: t('Default text'), cls: 'th-text', onclick: () => addText({ text: t('Default text') }), add: () => addText({ text: t('Default text') }), extra: el('span', {}, t('Default text')) })));
  } else if (tab === 'text' && sub === 'tpl') {
    body.append(el('div', { class: 'grid' }, TEXT_STYLES.map(([name, st]) => card({ name: t(name), cls: 'th-text', onclick: () => addText({ ...st, text: t(name) }), add: () => addText({ ...st, text: t(name) }),
      extra: el('span', { style: { color: st.color || '#fff', fontFamily: st.font || 'Tahoma', background: st.bgOp ? st.bg : '', padding: '0 6px', borderRadius: '3px', textShadow: st.glow ? `0 0 10px ${st.color}` : (st.strokeW ? `-1px -1px 0 ${st.stroke},1px 1px 0 ${st.stroke},-1px 1px 0 ${st.stroke},1px -1px 0 ${st.stroke}` : '') } }, t(name)) }))));
  } else if (tab === 'text' && sub === 'fonts') {
    body.append(el('button', { class: 'btn block', onclick: pickFont }, ic('plus', 14), t('Add a font file')),
      el('div', { class: 'hint' }, t('TTF, OTF or WOFF. The font is used in this session; add it again after reopening the app.')),
      ...customFonts.map((f) => el('div', { class: 'pill', style: { fontFamily: f, justifyContent: 'flex-start' } }, f)));
  } else if (tab === 'stickers') {
    body.append(el('div', { class: 'grid emoji' }, STICKERS[sub].split(' ').map((s) => el('button', { class: 'emo', onclick: () => addSticker(s) }, s))));
  } else if (tab === 'fx') {
    body.append(el('div', { class: 'grid' }, FX_GROUPS[sub].map((f) => card({ name: t('fx.' + f), cls: 'th-fx', onclick: () => addFx(f), add: () => addFx(f), extra: ic('fx', 26, 1.5) }))),
      el('div', { class: 'hint' }, t('An effect sits on its own track and covers everything under it.')));
  } else if (tab === 'tr') {
    const apply = (x) => { const k = needSel(['video', 'image']); if (k) { k.tr = x; commit(); seek(k.start); } };
    body.append(el('div', { class: 'grid' }, TR_GROUPS[sub].map((x) => card({ name: t('an.' + x), cls: 'th-tr', on: c?.tr === x, onclick: () => apply(x), add: () => apply(x), extra: ic('tr', 26, 1.5) }))),
      el('div', { class: 'hint' }, t('Pick a clip, then a transition. It plays as the clip comes in.')));
  } else if (tab === 'captions') {
    if (sub === 'auto') body.append(...autoCaptionsView());
    else if (sub === 'import') body.append(el('button', { class: 'btn cyan block', onclick: importSrtFile }, ic('upload', 14), t('Import SRT')),
      el('button', { class: 'btn block', onclick: () => host.saveBlob((S.project.name || 'captions') + '.srt', new Blob([toSrt(S.project)], { type: 'text/plain' })) }, ic('download', 14), t('Export SRT')));
    else body.append(el('button', { class: 'btn cyan block', onclick: () => addText({ text: t('Caption'), size: 0.045, y: 0.36, bgOp: 0.55, shadow: 0, bold: false }) }, ic('plus', 14), t('Add a caption at the playhead')));
  } else if (tab === 'filters') {
    const m = c && S.media.get(c.mid), th = m?.thumb || sample;
    const apply = (x) => { const k = needSel(['video', 'image']); if (k) { k.preset = x; commit(); refresh(); } };
    body.append(el('div', { class: 'grid' }, ['none', ...LOOK_GROUPS[sub]].map((x) => card({ name: t('look.' + x), on: c?.preset === x, onclick: () => apply(x), add: () => apply(x),
      extra: el('div', { style: { position: 'absolute', inset: 0, backgroundImage: `url(${th})`, backgroundSize: 'cover', backgroundPosition: 'center', filter: PRESETS[x] || 'none' } }) }))));
  } else if (tab === 'adjust') {
    body.append(el('div', { class: 'grid' }, card({ name: t('Custom adjustment'), cls: 'th-text', onclick: () => { if (needSel(['video', 'image'])) emit('inspect', 'adjust'); }, extra: ic('adjust', 26, 1.5) })),
      el('div', { class: 'hint' }, t('Pick a clip, then adjust its colours on the right.')));
  }
  lib.replaceChildren(tabs, el('div', { class: 'lib-wrap' }, subnav, body));
}

// ---------- auto captions ----------
const CAPTION_STYLES = [['Box', { bgOp: 0.55, bg: '#000000', color: '#ffffff', strokeW: 0 }], ['Outline', { bgOp: 0, strokeW: 7, stroke: '#000000', color: '#ffffff' }],
  ['Yellow', { bgOp: 0, strokeW: 7, stroke: '#000000', color: '#ffe600' }], ['Plain', { bgOp: 0, strokeW: 0, shadow: 0.6, color: '#ffffff' }]];
const cap = { lang: 'ar', model: '', style: 0, replace: true, busy: null };
function autoCaptionsView() {
  const kind = engine(), models = MODELS[kind];
  if (models.length && !models.some(([v]) => v === cap.model)) cap.model = models[0][0];
  const status = el('div', { class: 'hint u', id: 'capstatus' }, cap.msg || ''), bar = el('div', { class: 'bar on', id: 'capbar', style: { display: cap.busy ? 'block' : 'none' } }, el('i', { style: { width: (cap.k || 0) * 100 + '%' } }));
  const say = (m) => { cap.msg = m; const n = document.getElementById('capstatus'); if (n) n.textContent = m; };
  const bar2 = (k, show = true) => { cap.k = k; const n = document.getElementById('capbar'); if (n) { n.style.display = show ? 'block' : 'none'; n.firstChild.style.width = (k * 100).toFixed(1) + '%'; } };
  const btn = (label) => { const n = document.getElementById('capgo'); if (n) n.textContent = label; };
  const lab = (k, ctl) => el('div', { class: 'f' }, el('span', {}, t(k)), ctl);
  const go = el('button', { class: 'btn cyan block', id: 'capgo' }, t(cap.busy ? 'Cancel' : 'Generate'));
  go.onclick = async () => {
    if (cap.busy) { cap.busy.cancel = true; return; }
    const signal = cap.busy = { cancel: false }; btn(t('Cancel')); bar2(0);
    try {
      const n = await autoCaptions({ lang: cap.lang, model: cap.model, replace: cap.replace, style: CAPTION_STYLES[cap.style][1], signal,
        onStatus: (m) => say(t(m)), onProgress: (k) => bar2(k) });
      say(t('Captions added') + ': ' + n); emit('toast', t('Captions added') + ': ' + n);
    } catch (e) { say(e.message === 'cancelled' ? t('Stopped') : t(e.message)); }
    cap.busy = null; btn(t('Generate')); bar2(0, false);
  };
  return [el('div', { class: 'lib-title' }, t('Auto captions')),
    el('div', { class: 'hint u' }, t(kind === 'whisper-app' ? 'Listens to the sound on the timeline and writes timed captions, on this computer. Arabic comes out in Modern Standard Arabic.'
      : kind === 'apple' ? "Listens to the sound on the timeline with the iPhone's own speech recognition and writes timed captions."
      : 'Listens to the sound on the timeline and writes timed captions on this device. The first time needs the internet to download the speech model.')),
    lab('Spoken language', el('select', { onchange: (e) => { cap.lang = e.target.value; } }, SPOKEN.filter(([v]) => kind !== 'apple' || v !== 'auto').map(([v, n]) => el('option', { value: v, selected: v === cap.lang }, t(n))))),
    models.length ? lab('Speech model', el('select', { onchange: (e) => { cap.model = e.target.value; } }, models.map(([v, n]) => el('option', { value: v, selected: v === cap.model }, t(n))))) : null,
    lab('Style', el('div', { class: 'pills' }, CAPTION_STYLES.map(([n, st], i) => el('button', { class: 'pill' + (cap.style === i ? ' on' : ''), onclick: (e) => { cap.style = i; for (const b of e.currentTarget.parentNode.children) b.classList.toggle('on', b === e.currentTarget); },
      style: { color: st.color, background: st.bgOp ? '#000' : '#3a3a40', textShadow: st.strokeW ? '-1px -1px 0 #000,1px 1px 0 #000,-1px 1px 0 #000,1px -1px 0 #000' : '' } }, t(n))))),
    el('label', { class: 'frow', style: { gap: '8px', cursor: 'pointer' } }, el('input', { type: 'checkbox', checked: cap.replace, onchange: (e) => { cap.replace = e.target.checked; } }), el('span', {}, t('Delete current auto captions'))),
    go, bar, status];
}

function addBackground(a, b) {
  const p = S.project, cv = document.createElement('canvas'); cv.width = p.w; cv.height = p.h;
  const g = cv.getContext('2d'), gr = g.createLinearGradient(0, 0, p.w * 0.4, p.h); gr.addColorStop(0, a); gr.addColorStop(1, b); g.fillStyle = gr; g.fillRect(0, 0, p.w, p.h);
  cv.toBlob(async (blob) => { const [m] = await importFiles([new File([blob], `${t('Background')} ${a}.png`, { type: 'image/png' })]); if (m) addMediaClip(m); }, 'image/png');
}
function importSrtFile() {
  const i = el('input', { type: 'file', accept: '.srt,.vtt,.txt', onchange: async () => { const n = importSrt(await i.files[0].text()); emit('toast', n ? t('Captions added') + ': ' + n : 'No captions found in this file'); } }); i.click();
}
function pickFont() {
  const i = el('input', { type: 'file', accept: '.ttf,.otf,.woff,.woff2', onchange: async () => {
    const f = i.files[0], name = f.name.replace(/\.[^.]+$/, '');
    try { const face = new FontFace(name, await f.arrayBuffer()); await face.load(); document.fonts.add(face); customFonts.push(name); const c = selClip(); if (c?.text != null) { c.font = name; commit(); } emit('toast', t('Font added') + ': ' + name); drawLib(); drawInsp(); refresh(); }
    catch { emit('toast', 'This font file cannot be read'); }
  } }); i.click();
}

let rec = null;
async function recordVoice() {
  if (rec) { rec.stop(); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true }), chunks = [], at = S.time;
    rec = new MediaRecorder(stream); rec.ondataavailable = (e) => chunks.push(e.data);
    rec.onstop = async () => {
      stream.getTracks().forEach((x) => x.stop()); const type = rec.mimeType || 'audio/webm'; rec = null; drawLib();
      const f = new File(chunks, `${t('Voice-over')} ${new Date().toLocaleTimeString('en-GB')}.${type.includes('mp4') ? 'm4a' : 'webm'}`, { type });
      const [m] = await importFiles([f]); if (m) addMediaClip(m, at);
    };
    rec.start(); drawLib(); $('#recdot')?.classList.add('rec-on'); emit('toast', 'Recording… press again to stop');
  } catch { rec = null; emit('toast', 'The microphone is not available'); }
}

// ---------- inspector ----------
const insState = { key: null, tab: null, seg: {}, closed: new Set(), forceTab: null };
const begin = () => { liveEdit = true; };
const end = () => { liveEdit = false; commit(); };
const localT = (c) => clamp(S.time - c.start, 0, c.dur);

function setPct(r) { const k = (r.value - r.min) / (r.max - r.min || 1); r.style.setProperty('--p', (k * 100).toFixed(1) + '%'); }

/** Label, slider, number box with arrows, and (for animatable values) a keyframe diamond. */
function slider(c, label, key, min, max, step, o = {}) {
  const read = () => (o.get ? o.get() : (KF_PROPS.includes(key) ? propsAt(c, localT(c))[key] : c[key])) ?? 0;
  const write = (v) => (o.set ? o.set(v) : (KF_PROPS.includes(key) ? setProp(c, key, v) : (c[key] = v)));
  const mul = o.mul || 1, dp = o.dp ?? 0;
  const r = el('input', { type: 'range', min, max, step, value: read() });
  const box = el('input', { type: 'text', inputmode: 'decimal', value: (+(read() * mul).toFixed(dp)).toString() });
  const sync = (v) => { r.value = v; setPct(r); box.value = (+(v * mul).toFixed(dp)).toString(); };
  r.oninput = () => { begin(); write(+r.value); sync(+r.value); refresh(); emit('live'); };
  r.onchange = end;
  r.ondblclick = () => { if (o.def != null) { write(o.def); sync(o.def); refresh(); end(); } };
  box.onchange = () => { const v = clamp(parseFloat(box.value) / mul, min, max); if (isFinite(v)) { write(v); sync(v); refresh(); } end(); };
  const nudge = (d) => { const v = clamp(+(read() + d * step).toFixed(6), min, max); write(v); sync(v); refresh(); commit(); };
  setPct(r);
  const num = el('span', { class: 'num' }, box, o.unit ? el('em', {}, o.unit) : null,
    el('span', { class: 'spin' }, el('button', { onclick: () => nudge(1), tabindex: -1 }, ic('down', 10, 2.5)), el('button', { onclick: () => nudge(-1), tabindex: -1 }, ic('down', 10, 2.5))));
  num.querySelector('.spin button').firstChild.style.transform = 'rotate(180deg)';
  const diamond = o.kf ? kfDiamond(c) : null;
  return el('div', { class: 'f' }, el('span', {}, t(label)), el('div', { class: 'frow' }, r, num, diamond));
}
function kfDiamond(c) {
  const on = c.kf?.some((k) => Math.abs(k.t - localT(c)) < 0.04);
  return el('button', { class: 'kfd' + (on ? ' on' : ''), title: t(on ? 'Remove keyframe' : 'Add keyframe'), onclick: () => toggleKeyframe() }, ic('kf', 13, 2));
}
function kfNav(c) {
  const ts = (c.kf || []).map((k) => c.start + k.t), now = S.time;
  const prev = ts.filter((x) => x < now - 0.02).pop(), next = ts.find((x) => x > now + 0.02);
  return el('span', { class: 'kfnav' }, el('button', { class: 'ib', disabled: prev == null, onclick: () => seek(prev) }, ic('left', 12, 2)), kfDiamond(c), el('button', { class: 'ib', disabled: next == null, onclick: () => seek(next) }, ic('right', 12, 2)));
}
/** A section with a title, an optional on/off box, a reset arrow and keyframe controls. */
function section(id, title, kids, o = {}) {
  const closed = insState.closed.has(id);
  const h = el('div', { class: 'sec-h' },
    o.check ? el('button', { class: 'chk' + (o.check.get() ? '' : ' off'), onclick: () => { o.check.set(!o.check.get()); commit(); refresh(); } }, o.check.get() ? ic('check', 11, 3) : null) : null,
    el('b', { onclick: () => { closed ? insState.closed.delete(id) : insState.closed.add(id); drawInsp(); } }, t(title), ic('down', 12, 2)),
    el('span', { class: 'tools' }, o.reset ? el('button', { class: 'ib', title: t('Reset'), onclick: () => { o.reset(); commit(); refresh(); } }, ic('reset', 14)) : null, o.kf ? kfNav(o.kf) : null));
  return el('div', { class: 'sec' + (closed ? ' closed' : '') }, h, ...kids.flat().filter(Boolean));
}
const inline = (label, control) => el('div', { class: 'f inline' }, el('span', {}, t(label)), control);
const selectOf = (c, key, opts, after) => el('select', { onchange: (e) => { c[key] = e.target.value; commit(); refresh(); after?.(); } },
  opts.map((x) => { const [v, n] = Array.isArray(x) ? x : [x, x]; return el('option', { value: v, selected: c[key] === v }, n); }));
const colorOf = (c, key) => el('label', { class: 'colorbox' }, el('i', { style: { background: c[key] } }), ic('down', 12),
  el('input', { type: 'color', value: c[key], oninput: (e) => { begin(); c[key] = e.target.value; e.target.previousSibling.previousSibling.style.background = c[key]; refresh(); }, onchange: end }));
const pill = (content, isOn, onclick, title) => el('button', { class: 'pill' + (isOn ? ' on' : ''), title: title ? t(title) : null, onclick }, content);

function choices(list, current, label, apply, thumb) {
  return el('div', { class: 'choices' }, list.map((x) => el('button', { class: 'choice' + (current === x ? ' on' : ''), onclick: () => apply(x) },
    el('div', { class: 'card-th ' + (thumb?.cls || 'th-tr'), style: thumb?.style?.(x) || {} }, x === 'none' ? ic('x', 20, 1.5) : (thumb?.icon ? ic(typeof thumb.icon === 'function' ? thumb.icon(x) : thumb.icon, 20, 1.5) : null)), el('span', { class: 'u' }, t(label + x)))));
}

function tabsFor(c) {
  if (!c) return [];
  if (c.type === 'fx') return [['fx', 'Effect']];
  if (c.type === 'audio') return [['audio', 'Audio'], ['speed', 'Speed']];
  if (c.type === 'text' || c.type === 'sticker') return [['text', c.type === 'text' ? 'Text' : 'Sticker'], ['anim', 'Animation']];
  const out = [['video', c.type === 'image' ? 'Image' : 'Video']];
  if (c.type === 'video' && !c.freeze) out.push(['audio', 'Audio'], ['speed', 'Speed']);
  out.push(['anim', 'Animation'], ['adjust', 'Adjust']);
  return out;
}

function drawInsp() {
  if (!insp || !S.project) return;
  const c = selClip(), p = S.project;
  const scroll = insp.querySelector('.insp-body')?.scrollTop || 0;
  if (!c) { insp.replaceChildren(...detailsView(p)); return; }
  const tabs = tabsFor(c), key = c.type + ':' + c.id;
  if (insState.key !== key) { insState.key = key; if (!tabs.some(([id]) => id === insState.tab)) insState.tab = tabs[0][0]; }
  if (insState.forceTab && tabs.some(([id]) => id === insState.forceTab)) { insState.tab = insState.forceTab; }
  insState.forceTab = null;
  if (!tabs.some(([id]) => id === insState.tab)) insState.tab = tabs[0][0];
  const tab = insState.tab;
  const head = el('div', { class: 'ttabs' }, tabs.map(([id, name]) => el('button', { class: 'ttab' + (tab === id ? ' on' : ''), onclick: () => { insState.tab = id; drawInsp(); } }, t(name))));
  const segs = { video: ['Basic', 'Mask', 'Crop'], text: c.type === 'text' ? ['Basic', 'Effects'] : null, anim: c.type === 'video' || c.type === 'image' ? ['In', 'Out', 'Transition'] : ['In', 'Out'], adjust: ['Basic', 'Filter'] }[tab];
  const seg = segs ? (segs.includes(insState.seg[tab]) ? insState.seg[tab] : segs[0]) : null;
  const segBar = segs ? el('div', { class: 'seg' }, segs.map((s) => el('button', { class: s === seg ? 'on' : '', onclick: () => { insState.seg[tab] = s; drawInsp(); } }, t(s)))) : null;
  const body = el('div', { class: 'insp-body' }, ...panelFor(c, tab, seg));
  insp.replaceChildren(head, segBar || '', body);
  body.scrollTop = scroll;
}

function detailsView(p) {
  const ratio = (() => { const g = (a, b) => (b ? g(b, a % b) : a), d = g(p.w, p.h); return p.auto ? t('Original') : `${p.w / d}:${p.h / d}`; })();
  const row = (k, v) => [el('span', {}, t(k)), el('b', {}, v)];
  return [el('div', { class: 'ttabs' }, el('button', { class: 'ttab on' }, t('Details'))),
    el('div', { class: 'insp-body' }, el('div', { class: 'details' },
      ...row('Name', p.name), ...row('Imported media', t('Stays on this device')), el('hr'),
      ...row('Aspect ratio', ratio), ...row('Resolution', `${p.w} × ${p.h}`), ...row('Frame rate', p.fps.toFixed(2) + 'fps'),
      ...row('Duration', fmtTime(allClips().reduce((m, c) => Math.max(m, c.start + c.dur), 0), p.fps)), ...row('Clips', String(allClips().length)), el('hr'),
      el('span', {}, t('Background')), el('div', {}, colorOf(p, 'bg')))),
    el('div', { class: 'insp-foot' }, el('button', { class: 'btn', onclick: () => emit('modify') }, t('Modify')))];
}

function transformSection(c) {
  return section('transform', 'Transform', [
    slider(c, 'Scale', 'scale', 0.05, 5, 0.01, { kf: true, mul: 100, unit: '%', def: 1 }),
    el('div', { class: 'f' }, el('span', {}, t('Position')), el('div', { class: 'frow' },
      numBox(c, 'x', 'X'), numBox(c, 'y', 'Y'), el('span', { class: 'grow' }), kfDiamond(c))),
    el('div', { class: 'f' }, el('span', {}, t('Rotate')), el('div', { class: 'frow' }, numBox(c, 'rot', '', '°', 1, -360, 360),
      pill(ic('reset', 14), false, () => { setProp(c, 'rot', ((propsAt(c, localT(c)).rot - 90 + 540) % 360) - 180); commit(); refresh(); }, 'Rotate 90°'),
      pill(ic('fliph', 14), c.flipH, () => { c.flipH = !c.flipH; commit(); refresh(); }, 'Flip horizontally'),
      pill(ic('flipv', 14), c.flipV, () => { c.flipV = !c.flipV; commit(); refresh(); }, 'Flip vertically'), el('span', { class: 'grow' }), kfDiamond(c))),
    el('div', { class: 'f' }, el('div', { class: 'pills' },
      pill(t('Center'), false, () => { setProp(c, 'x', 0); setProp(c, 'y', 0); commit(); refresh(); }),
      (c.type === 'video' || c.type === 'image') && pill(t('Fill frame'), false, () => { const m = S.media.get(c.mid), p = S.project; if (m?.w) { setProp(c, 'scale', Math.max(p.w / m.w, p.h / m.h) / Math.min(p.w / m.w, p.h / m.h)); setProp(c, 'x', 0); setProp(c, 'y', 0); commit(); refresh(); } }),
      pill(t('Top'), false, () => { setProp(c, 'y', -0.36); commit(); refresh(); }), pill(t('Bottom'), false, () => { setProp(c, 'y', 0.36); commit(); refresh(); }))),
  ], { reset: () => { c.x = c.y = c.rot = 0; c.scale = 1; c.kf = []; c.flipH = c.flipV = false; }, kf: c });
}
function numBox(c, key, prefix, unit, mulIn = 100, min = -500, max = 500) {
  const mul = key === 'rot' ? 1 : mulIn, read = () => propsAt(c, localT(c))[key];
  const box = el('input', { type: 'text', inputmode: 'decimal', value: Math.round(read() * mul), onchange: (e) => { const v = clamp(parseFloat(e.target.value), min, max) / mul; if (isFinite(v)) { setProp(c, key, v); refresh(); commit(); } } });
  const nudge = (d) => { setProp(c, key, read() + d / mul); refresh(); commit(); };
  const n = el('span', { class: 'num' }, prefix ? el('i', {}, prefix) : null, box, unit ? el('em', {}, unit) : null,
    el('span', { class: 'spin' }, el('button', { tabindex: -1, onclick: () => nudge(1) }, ic('down', 10, 2.5)), el('button', { tabindex: -1, onclick: () => nudge(-1) }, ic('down', 10, 2.5))));
  n.querySelector('.spin button').firstChild.style.transform = 'rotate(180deg)';
  return n;
}

function panelFor(c, tab, seg) {
  const p = S.project;
  if (tab === 'fx') return [section('fx', 'Effect', [
    choices(FX, c.fx, 'fx.', (x) => { c.fx = x; commit(); refresh(); }, { cls: 'th-fx', icon: 'fx' }),
    slider(c, 'Strength', 'amount', 0, 1, 0.01, { mul: 100, unit: '%', def: 0.6 }),
    c.fx === 'tint' && inline('Color', colorOf(c, 'color'))])];
  if (tab === 'audio') return [section('basic', 'Basic', [
    slider(c, 'Volume', 'vol', 0, 2, 0.01, { mul: 100, unit: '%', def: 1 }),
    slider(c, 'Fade in', 'aIn', 0, Math.max(0.1, Math.min(10, c.dur)), 0.1, { dp: 1, unit: 's', def: 0 }),
    slider(c, 'Fade out', 'aOut', 0, Math.max(0.1, Math.min(10, c.dur)), 0.1, { dp: 1, unit: 's', def: 0 }),
    el('div', { class: 'pills' }, pill([ic(c.muted ? 'mute' : 'vol', 14), t(c.muted ? 'Muted' : 'Mute')], c.muted, () => { c.muted = !c.muted; commit(); refresh(); })),
  ], { reset: () => { c.vol = 1; c.aIn = c.aOut = 0; c.muted = false; } })];
  if (tab === 'speed') return [section('speed', 'Standard', [
    slider(c, 'Speed', 'speed', 0.1, 10, 0.05, { dp: 2, unit: 'x', def: 1, set: (v) => setSpeed(c, v) }),
    el('div', { class: 'pills' }, [0.25, 0.5, 1, 1.5, 2, 3, 5].map((v) => pill(v + 'x', c.speed === v, () => { setSpeed(c, v); commit(); refresh(); }))),
    inline('Duration', el('b', {}, `${(c.dur * c.speed).toFixed(1)}s → ${c.dur.toFixed(1)}s`)),
  ], { reset: () => setSpeed(c, 1) })];
  if (tab === 'video' && seg === 'Basic') return [transformSection(c),
    section('blend', 'Blend', [
      inline('Mode', selectOf(c, 'blend', [['source-over', t('Normal')], ['screen', t('Screen')], ['multiply', t('Multiply')], ['overlay', t('Overlay')], ['lighter', t('Add')], ['darken', t('Darken')], ['lighten', t('Lighten')], ['difference', t('Difference')]])),
      slider(c, 'Opacity', 'op', 0, 1, 0.01, { kf: true, mul: 100, unit: '%', def: 1 }),
    ], { check: { get: () => c.blend !== 'source-over' || propsAt(c, localT(c)).op < 1, set: (v) => { if (!v) { c.blend = 'source-over'; setProp(c, 'op', 1); } } }, reset: () => { c.blend = 'source-over'; setProp(c, 'op', 1); } }),
    c.type === 'image' && section('dur', 'Duration', [el('div', { class: 'hint' }, t('Drag the clip edge on the timeline to change how long a photo stays.'))])];
  if (tab === 'video' && seg === 'Mask') return [section('mask', 'Mask', [
    choices(['none', 'circle', 'square', 'heart', 'star'], c.mask, 'mask.', (x) => { c.mask = x; commit(); refresh(); }, { cls: 'th-text', icon: (x) => x }),
    slider(c, 'Round corners', 'radius', 0, 100, 1, { def: 0 })], { reset: () => { c.mask = 'none'; c.radius = 0; } })];
  if (tab === 'video' && seg === 'Crop') return [section('crop', 'Crop', [
    slider(c, 'Left', 'cropL', 0, 0.45, 0.005, { mul: 100, unit: '%', def: 0 }), slider(c, 'Right', 'cropR', 0, 0.45, 0.005, { mul: 100, unit: '%', def: 0 }),
    slider(c, 'Top', 'cropT', 0, 0.45, 0.005, { mul: 100, unit: '%', def: 0 }), slider(c, 'Bottom', 'cropB', 0, 0.45, 0.005, { mul: 100, unit: '%', def: 0 })],
  { reset: () => { c.cropL = c.cropR = c.cropT = c.cropB = 0; } })];
  if (tab === 'adjust' && seg === 'Basic') return [section('color', 'Adjust', [
    slider(c, 'Brightness', 'br', 0, 200, 1, { def: 100 }), slider(c, 'Contrast', 'ct', 0, 200, 1, { def: 100 }), slider(c, 'Saturation', 'sat', 0, 200, 1, { def: 100 }),
    slider(c, 'Hue', 'hue', -180, 180, 1, { unit: '°', def: 0 }), slider(c, 'Sepia', 'sepia', 0, 100, 1, { def: 0 }), slider(c, 'Black and white', 'gray', 0, 100, 1, { def: 0 }),
    slider(c, 'Invert', 'inv', 0, 100, 1, { def: 0 }), slider(c, 'Blur', 'blur', 0, 40, 0.5, { dp: 1, def: 0 }),
  ], { reset: () => Object.assign(c, { br: 100, ct: 100, sat: 100, hue: 0, blur: 0, sepia: 0, gray: 0, inv: 0 }) }),
    el('div', { class: 'frow', style: { padding: '10px 0' } }, el('span', { class: 'grow' }), el('button', { class: 'btn', onclick: () => { const keys = ['br', 'ct', 'sat', 'hue', 'blur', 'sepia', 'gray', 'inv', 'preset']; for (const o of findClip(c.id).track.clips) for (const k of keys) o[k] = c[k]; commit(); refresh(); emit('toast', 'Applied to every clip on this track'); } }, t('Apply to all')))];
  if (tab === 'adjust' && seg === 'Filter') {
    const th = S.media.get(c.mid)?.thumb || sample;
    return [section('filter', 'Filter', [choices(Object.keys(PRESETS), c.preset, 'look.', (x) => { c.preset = x; commit(); refresh(); drawInsp(); },
      { cls: '', style: (x) => ({ backgroundImage: `url(${th})`, filter: PRESETS[x] || 'none' }) })], { reset: () => { c.preset = 'none'; } })];
  }
  if (tab === 'anim') {
    const dMax = Math.max(0.2, Math.min(5, c.dur));
    if (seg === 'Transition') return [section('tr', 'Transition', [
      choices(TRANSITIONS, c.tr, 'an.', (x) => { c.tr = x; commit(); seek(c.start); }, { icon: 'tr' }),
      c.tr !== 'none' && slider(c, 'Duration', 'trDur', 0.1, Math.min(3, dMax), 0.05, { dp: 2, unit: 's', def: 0.5 })], { reset: () => { c.tr = 'none'; } })];
    const inn = seg === 'In', list = inn ? ANIMS_IN.filter((x) => c.type === 'text' || x !== 'typewriter') : ANIMS_OUT, key = inn ? 'anIn' : 'anOut', dk = inn ? 'anInDur' : 'anOutDur';
    return [section('anim', seg === 'In' ? 'In' : 'Out', [
      choices(list, c[key], 'an.', (x) => { c[key] = x; commit(); seek(inn ? c.start : Math.max(c.start, c.start + c.dur - c[dk] - 0.05)); }, { cls: 'th-text', icon: 'fx' }),
      c[key] !== 'none' && slider(c, 'Duration', dk, 0.1, dMax, 0.05, { dp: 2, unit: 's', def: 0.5 })], { reset: () => { c[key] = 'none'; } })];
  }
  if (tab === 'text' && (seg === 'Basic' || c.type === 'sticker')) {
    const fonts = [...new Set([...customFonts, c.font, ...FONTS])];
    const caseOf = (fn) => () => { c.text = fn(c.text); commit(); refresh(); drawInsp(); };
    return [
      el('textarea', { dir: 'auto', rows: 3, value: c.text, style: { marginTop: '12px' }, oninput: (e) => { begin(); c.text = e.target.value; refresh(); emit('live'); }, onchange: end }),
      c.type === 'text' && el('div', { class: 'f inline' }, el('span', {}, t('Font')), el('div', { class: 'frow' }, selectOf(c, 'font', fonts), el('button', { class: 'ib', title: t('Add a font file'), onclick: pickFont }, ic('plus', 15)))),
      slider(c, 'Font size', 'size', 0.01, 0.4, 0.002, { mul: 1000, def: 0.07 }),
      c.type === 'text' && inline('Pattern', el('div', { class: 'pills' },
        pill(el('b', {}, 'B'), c.bold, () => { c.bold = !c.bold; commit(); refresh(); }, 'Bold'),
        pill(el('i', { style: { fontFamily: 'serif' } }, 'I'), c.italic, () => { c.italic = !c.italic; commit(); refresh(); }, 'Italic'))),
      c.type === 'text' && inline('Case', el('div', { class: 'pills' },
        pill('TT', false, caseOf((s) => s.toUpperCase())), pill('tt', false, caseOf((s) => s.toLowerCase())), pill('Tt', false, caseOf((s) => s.replace(/\b\w/g, (m) => m.toUpperCase()))))),
      c.type === 'text' && inline('Color', colorOf(c, 'color')),
      c.type === 'text' && inline('Alignment', el('div', { class: 'pills' }, ['left', 'center', 'right'].map((a) => pill(ic({ left: 'trimL', center: 'menu', right: 'trimR' }[a], 14), c.align === a, () => { c.align = a; commit(); refresh(); })))),
      c.type === 'text' && section('presets', 'Presets', [el('div', { class: 'presets' }, PRESET_STYLES.map((st) => el('button', { class: 'preset', onclick: () => { Object.assign(c, st); commit(); refresh(); drawInsp(); },
        style: { color: st.color, background: st.bgOp ? st.bg : '', textShadow: st.glow ? `0 0 8px ${st.color}` : (st.strokeW ? `-1px -1px 0 ${st.stroke},1px 1px 0 ${st.stroke},-1px 1px 0 ${st.stroke},1px -1px 0 ${st.stroke}` : '') } }, 'Aa')))]),
      transformSection(c)];
  }
  if (tab === 'text' && seg === 'Effects') return [
    section('stroke', 'Stroke', [inline('Color', colorOf(c, 'stroke')), slider(c, 'Width', 'strokeW', 0, 30, 0.5, { dp: 1, def: 0 })], { check: { get: () => c.strokeW > 0, set: (v) => { c.strokeW = v ? 6 : 0; } } }),
    section('bg', 'Background', [inline('Color', colorOf(c, 'bg')), slider(c, 'Opacity', 'bgOp', 0, 1, 0.01, { mul: 100, unit: '%', def: 0 })], { check: { get: () => c.bgOp > 0, set: (v) => { c.bgOp = v ? 0.7 : 0; } } }),
    section('shadow', 'Shadow', [slider(c, 'Opacity', 'shadow', 0, 1, 0.01, { mul: 100, unit: '%', def: 0.35 })], { check: { get: () => c.shadow > 0, set: (v) => { c.shadow = v ? 0.35 : 0; } } }),
    section('glow', 'Glow', [slider(c, 'Strength', 'glow', 0, 1, 0.01, { mul: 100, unit: '%', def: 0 })], { check: { get: () => c.glow > 0, set: (v) => { c.glow = v ? 0.45 : 0; } } }),
    section('spacing', 'Spacing', [slider(c, 'Line spacing', 'lineH', 0.8, 2.5, 0.05, { dp: 2, def: 1.25 })])];
  return [];
}

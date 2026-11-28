// IBRA STUDIO — the library (left) and the inspector (right).
import { S, el, $, t, on, emit, commit, selClip, findClip, importFiles, removeMedia, clamp, fmtTime } from './store.js';
import { PRESETS, TRANSITIONS, ANIMS_IN, ANIMS_OUT, FX, refresh, seek, propsAt } from './engine.js';
import { addMediaClip, addText, addSticker, addFx, importSrt, setSpeed, setProp, toggleKeyframe } from './ops.js';
import { toSrt, host } from './exporter.js';

const TABS = [['media', '▶', 'Media'], ['audio', '♪', 'Audio'], ['text', 'T', 'Text'], ['stickers', '☺', 'Stickers'], ['fx', '✦', 'Effects'], ['tr', '⇄', 'Transitions'], ['filters', '◐', 'Filters']];
let tab = 'media', lib, insp, picker, liveEdit = false;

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
const STICKERS = '😀 😂 😍 😎 🤩 🥳 😱 😭 😡 🤔 👍 👎 👏 🙏 💪 ✌️ 👉 👈 👆 👇 ❤️ 🔥 ⭐ ✨ 💯 ✅ ❌ ⚠️ 🎉 🎁 🎬 🎵 📍 📞 💬 💰 🛒 🏆 ⏰ 🚀 ➡️ ⬅️ ⬆️ ⬇️ ⭕ ❗ ❓ 💎 🌙 ☀️ 🌹 🦋 👑 💉 🖤 🤍'.split(' ');
const FONTS = ['Tahoma', 'Arial', 'Segoe UI', 'Times New Roman', 'Courier New', 'Georgia', 'Impact', 'Verdana', 'Traditional Arabic', 'Simplified Arabic', 'Arabic Typesetting', 'Aldhabi', 'Andalus', 'Sakkal Majalla', 'Geeza Pro', 'Damascus', 'Noto Naskh Arabic', 'Noto Kufi Arabic', 'Noto Sans Arabic', 'Roboto', 'sans-serif', 'serif'];
const customFonts = [];

export function mountPanels(libNode, inspNode) {
  lib = libNode; insp = inspNode;
  picker = el('input', { type: 'file', multiple: true, hidden: true, onchange: async () => { const n = await importFiles([...picker.files]); picker.value = ''; if (!n.length) emit('toast', 'No supported media in what you chose'); } });
  document.body.append(picker);
  on('change', (what) => { drawLib(); if (!liveEdit) drawInsp(); });
  on('select', () => { drawInsp(); if (tab === 'tr' || tab === 'filters') drawLib(); });
  on('time', () => { if (selClip()?.kf?.length && !liveEdit) drawInsp(); });
  drawLib(); drawInsp();
}
export const pickFiles = (accept = 'video/*,audio/*,image/*') => { picker.accept = accept; picker.click(); };

function needSel(types) {
  const c = selClip();
  if (!c || (types && !types.includes(c.type))) { emit('toast', 'Select a clip on the timeline first'); return null; }
  return c;
}

function drawLib() {
  if (!lib || !S.project) return;
  const tabs = el('div', { class: 'tabs' }, TABS.map(([id, ic, name]) => el('button', { class: 'tab' + (tab === id ? ' on' : ''), onclick: () => { tab = id; drawLib(); } }, el('b', {}, ic), el('span', {}, t(name)))));
  const body = el('div', { class: 'lib-body' });
  const c = selClip();
  if (tab === 'media' || tab === 'audio') {
    const list = [...S.media.values()].filter((m) => (tab === 'audio' ? m.kind === 'audio' : m.kind !== 'audio'));
    body.append(el('div', { class: 'row' },
      el('button', { class: 'btn primary grow', onclick: () => pickFiles(tab === 'audio' ? 'audio/*' : 'video/*,image/*') }, '+ ' + t(tab === 'audio' ? 'Import audio' : 'Import media')),
      tab === 'audio' && el('button', { class: 'btn', id: 'recbtn', onclick: recordVoice }, '🎙 ' + t('Record'))));
    if (!list.length) body.append(el('div', { class: 'hint' }, t(tab === 'audio' ? 'Add music or a voice-over from your device.' : 'Add videos and photos from your device. They stay on your device.')));
    body.append(el('div', { class: 'grid' }, list.map((m) => {
      const card = el('div', { class: 'card' + (m.missing ? ' missing' : ''), draggable: true, title: m.name,
        ondragstart: (e) => e.dataTransfer.setData('text/ibra-media', m.id), ondblclick: () => addMediaClip(m) },
        el('div', { class: 'thumb', style: m.thumb ? { backgroundImage: `url(${m.thumb})` } : {} }, m.kind === 'audio' ? '♪' : '', el('span', { class: 'dur' }, m.kind === 'image' ? '' : fmtTime(m.dur).slice(0, 5)),
          el('button', { class: 'add', title: t('Add to timeline'), onclick: () => addMediaClip(m) }, '+'),
          el('button', { class: 'del', title: t('Remove'), onclick: () => { removeMedia(m.id); commit(); } }, '×')),
        el('div', { class: 'name' }, m.missing ? '⚠ ' + m.name : m.name));
      return card;
    })));
  } else if (tab === 'text') {
    body.append(el('button', { class: 'btn primary', onclick: () => addText() }, '+ ' + t('Add text')),
      el('div', { class: 'sub' }, t('Styles')),
      el('div', { class: 'grid two' }, TEXT_STYLES.map(([name, st]) => el('button', { class: 'style', onclick: () => addText({ ...st, text: t(name) }),
        style: { color: st.color || '#fff', fontFamily: st.font || 'Tahoma', background: st.bgOp ? st.bg : '', textShadow: st.glow ? `0 0 12px ${st.color}` : (st.strokeW ? `-1px -1px 0 ${st.stroke},1px 1px 0 ${st.stroke},-1px 1px 0 ${st.stroke},1px -1px 0 ${st.stroke}` : '') } }, t(name)))),
      el('div', { class: 'sub' }, t('Subtitles')),
      el('div', { class: 'row' },
        el('button', { class: 'btn grow', onclick: () => pickText('.srt,.vtt,.txt', (s) => { const n = importSrt(s); emit('toast', n ? t('Subtitles added') + ': ' + n : 'No subtitles found in this file'); }) }, t('Import SRT')),
        el('button', { class: 'btn grow', onclick: () => host.saveBlob((S.project.name || 'subtitles') + '.srt', new Blob([toSrt(S.project)], { type: 'text/plain' })) }, t('Export SRT'))),
      el('div', { class: 'sub' }, t('Fonts')),
      el('button', { class: 'btn', onclick: () => pickFont() }, t('Add a font file')));
  } else if (tab === 'stickers') {
    body.append(el('div', { class: 'grid emoji' }, STICKERS.map((s) => el('button', { class: 'emo', onclick: () => addSticker(s) }, s))));
  } else if (tab === 'fx') {
    body.append(el('div', { class: 'hint' }, t('An effect sits on its own track and covers everything under it.')),
      el('div', { class: 'grid two' }, FX.map((f) => el('button', { class: 'style fxb', onclick: () => addFx(f) }, t('fx.' + f)))));
  } else if (tab === 'tr') {
    body.append(el('div', { class: 'hint' }, t('Pick a clip, then a transition. It plays as the clip comes in.')),
      el('div', { class: 'grid two' }, TRANSITIONS.map((x) => el('button', { class: 'style' + (c?.tr === x ? ' on' : ''), onclick: () => { const k = needSel(['video', 'image']); if (k) { k.tr = x; commit(); seek(k.start); } } }, t('an.' + x)))));
  } else if (tab === 'filters') {
    body.append(el('div', { class: 'hint' }, t('Pick a clip, then a look.')),
      el('div', { class: 'grid two' }, Object.keys(PRESETS).map((x) => el('button', { class: 'style look' + (c?.preset === x ? ' on' : ''), style: { filter: PRESETS[x] || 'none' }, onclick: () => { const k = needSel(['video', 'image']); if (k) { k.preset = x; commit(); refresh(); } } }, t('look.' + x)))));
  }
  lib.replaceChildren(tabs, body);
}

function pickText(accept, cb) { const i = el('input', { type: 'file', accept, onchange: async () => cb(await i.files[0].text()) }); i.click(); }
function pickFont() {
  const i = el('input', { type: 'file', accept: '.ttf,.otf,.woff,.woff2', onchange: async () => {
    const f = i.files[0], name = f.name.replace(/\.[^.]+$/, '');
    try { const face = new FontFace(name, await f.arrayBuffer()); await face.load(); document.fonts.add(face); customFonts.push(name); const c = selClip(); if (c?.text != null) { c.font = name; commit(); } emit('toast', t('Font added') + ': ' + name); drawInsp(); refresh(); }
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
      stream.getTracks().forEach((x) => x.stop()); const type = rec.mimeType || 'audio/webm'; rec = null; $('#recbtn')?.classList.remove('rec');
      const f = new File(chunks, `${t('Voice')} ${new Date().toLocaleTimeString()}.${type.includes('mp4') ? 'm4a' : 'webm'}`, { type });
      const [m] = await importFiles([f]); if (m) addMediaClip(m, at);
    };
    rec.start(); $('#recbtn')?.classList.add('rec'); emit('toast', 'Recording… press Record again to stop');
  } catch { rec = null; emit('toast', 'The microphone is not available'); }
}

// ---------- inspector ----------
function field(label, control, extra) { return el('label', { class: 'f' }, el('span', {}, t(label)), control, extra); }
function begin() { liveEdit = true; }
function end() { liveEdit = false; commit(); }

function range(c, label, key, min, max, step = 1, o = {}) {
  const get = () => (o.get ? o.get() : (o.kf ? propsAt(c, clamp(S.time - c.start, 0, c.dur))[key] : c[key])) ?? 0;
  const k = o.mul || 1, show = (v) => (o.fmt ? o.fmt(v) : String(+(v * k).toFixed(o.dp ?? 0)) + (o.unit || ''));
  const num = el('output', {}, show(get()));
  const inp = el('input', { type: 'range', min, max, step, value: get(),
    oninput: () => { begin(); const v = +inp.value; o.set ? o.set(v) : (o.kf ? setProp(c, key, v) : (c[key] = v)); num.textContent = show(v); refresh(); emit('live'); },
    onchange: () => end(), ondblclick: () => { if (o.def != null) { o.set ? o.set(o.def) : (o.kf ? setProp(c, key, o.def) : (c[key] = o.def)); commit(); refresh(); } } });
  return field(label, inp, num);
}
const select = (c, label, key, opts, o = {}) => field(label, el('select', { onchange: (e) => { o.set ? o.set(e.target.value) : (c[key] = e.target.value); commit(); refresh(); o.after?.(); } },
  opts.map((x) => { const [v, n] = Array.isArray(x) ? x : [x, x]; return el('option', { value: v, selected: (o.get ? o.get() : c[key]) === v }, n); })));
const color = (c, label, key) => field(label, el('input', { type: 'color', value: c[key], oninput: (e) => { begin(); c[key] = e.target.value; refresh(); }, onchange: end }));
const toggle = (c, label, key, o = {}) => el('button', { class: 'chip' + (c[key] ? ' on' : ''), onclick: () => { c[key] = !c[key]; commit(); refresh(); } }, o.icon || t(label));
const group = (title, ...kids) => el('details', { class: 'grp', open: true }, el('summary', {}, t(title)), ...kids.flat().filter(Boolean));

function drawInsp() {
  if (!insp || !S.project) return;
  const c = selClip(), p = S.project;
  if (!c) {
    insp.replaceChildren(el('div', { class: 'insp-title' }, t('Project')),
      group('Details',
        field('Name', el('input', { type: 'text', value: p.name, onchange: (e) => { p.name = e.target.value || p.name; commit(); } })),
        field('Background', el('input', { type: 'color', value: p.bg, oninput: (e) => { p.bg = e.target.value; refresh(); }, onchange: () => commit() })),
        field('Frame rate', el('select', { onchange: (e) => { p.fps = +e.target.value; commit(); } }, [24, 25, 30, 50, 60].map((f) => el('option', { value: f, selected: p.fps === f }, f + ' fps')))),
        el('div', { class: 'meta', dir: 'ltr' }, `${p.w} × ${p.h}`)),
      el('div', { class: 'hint' }, t('Select a clip to edit it.')));
    return;
  }
  const isPic = c.type === 'video' || c.type === 'image', isTxt = c.type === 'text' || c.type === 'sticker', hasSound = c.type === 'video' || c.type === 'audio';
  const kids = [el('div', { class: 'insp-title' }, t('type.' + c.type), el('span', { class: 'meta' }, fmtTime(c.dur, p.fps)))];
  if (c.type === 'fx') {
    kids.push(group('Effect', select(c, 'Effect', 'fx', FX.map((f) => [f, t('fx.' + f)])), range(c, 'Strength', 'amount', 0, 1, 0.01, { mul: 100, unit: '%' }), c.fx === 'tint' && color(c, 'Color', 'color')));
  }
  if (isTxt) {
    const fonts = [...new Set([...customFonts, c.font, ...FONTS])];
    kids.push(group('Text',
      el('textarea', { class: 'txt', dir: 'auto', rows: 3, value: c.text, oninput: (e) => { begin(); c.text = e.target.value; refresh(); emit('live'); }, onchange: end }),
      c.type === 'text' && select(c, 'Font', 'font', fonts),
      range(c, 'Size', 'size', 0.01, 0.4, 0.002, { mul: 1000 }),
      c.type === 'text' && el('div', { class: 'chips' }, toggle(c, 'Bold', 'bold', { icon: 'B' }), toggle(c, 'Italic', 'italic', { icon: 'I' }),
        ...['right', 'center', 'left'].map((a) => el('button', { class: 'chip' + (c.align === a ? ' on' : ''), onclick: () => { c.align = a; commit(); refresh(); } }, { right: '⇥', center: '≡', left: '⇤' }[a]))),
      c.type === 'text' && [color(c, 'Color', 'color'), range(c, 'Line height', 'lineH', 0.8, 2.5, 0.05, { dp: 2 })]));
    if (c.type === 'text') kids.push(group('Style',
      range(c, 'Outline', 'strokeW', 0, 30, 0.5, { dp: 1 }), color(c, 'Outline color', 'stroke'),
      range(c, 'Shadow', 'shadow', 0, 1, 0.01, { mul: 100, unit: '%' }), range(c, 'Glow', 'glow', 0, 1, 0.01, { mul: 100, unit: '%' }),
      range(c, 'Background', 'bgOp', 0, 1, 0.01, { mul: 100, unit: '%' }), color(c, 'Background color', 'bg')));
  }
  if (isPic || isTxt) {
    const hasKf = c.kf?.length > 0, local = clamp(S.time - c.start, 0, c.dur), onKf = c.kf?.some((k) => Math.abs(k.t - local) < 0.04);
    kids.push(group('Position and size',
      el('div', { class: 'chips' }, el('button', { class: 'chip kfb' + (onKf ? ' on' : ''), title: t('Keyframe at the playhead'), onclick: () => toggleKeyframe() }, '◆ ' + t(onKf ? 'Remove keyframe' : 'Add keyframe')),
        hasKf && el('span', { class: 'meta' }, `${c.kf.length} ◆`)),
      range(c, 'Scale', 'scale', 0.05, 5, 0.01, { kf: true, mul: 100, unit: '%', def: 1 }),
      range(c, 'X', 'x', -1.2, 1.2, 0.005, { kf: true, mul: 100, def: 0 }), range(c, 'Y', 'y', -1.2, 1.2, 0.005, { kf: true, mul: 100, def: 0 }),
      range(c, 'Rotate', 'rot', -180, 180, 1, { kf: true, unit: '°', def: 0 }),
      range(c, 'Opacity', 'op', 0, 1, 0.01, { kf: true, mul: 100, unit: '%', def: 1 }),
      el('div', { class: 'chips' }, toggle(c, 'Flip H', 'flipH', { icon: '⇋ ' + t('Flip') }), toggle(c, 'Flip V', 'flipV', { icon: '⇵ ' + t('Flip') }),
        isPic && el('button', { class: 'chip', onclick: () => { const m = S.media.get(c.mid); if (m?.w) { const k = Math.max(p.w / m.w, p.h / m.h) / Math.min(p.w / m.w, p.h / m.h); c.scale = k; c.x = c.y = 0; commit(); refresh(); } } }, t('Fill frame')),
        el('button', { class: 'chip', onclick: () => { c.x = c.y = c.rot = 0; c.scale = 1; c.kf = []; commit(); refresh(); } }, t('Reset'))),
      select(c, 'Blend', 'blend', [['source-over', t('Normal')], ['screen', t('Screen')], ['multiply', t('Multiply')], ['overlay', t('Overlay')], ['lighter', t('Add')], ['darken', t('Darken')], ['lighten', t('Lighten')], ['difference', t('Difference')]])));
  }
  if (isPic) {
    kids.push(group('Speed', c.type === 'video' && !c.freeze && [
      range(c, 'Speed', 'speed', 0.1, 10, 0.05, { dp: 2, unit: 'x', def: 1, set: (v) => setSpeed(c, v) }),
      el('div', { class: 'chips' }, [0.25, 0.5, 1, 1.5, 2, 4].map((v) => el('button', { class: 'chip' + (c.speed === v ? ' on' : ''), onclick: () => { setSpeed(c, v); commit(); refresh(); } }, v + 'x')))],
      c.type === 'image' && el('div', { class: 'hint' }, t('Drag the clip edge on the timeline to change how long a photo stays.')),
      c.freeze && el('div', { class: 'hint' }, t('Frozen frame'))));
    kids.push(group('Color',
      select(c, 'Look', 'preset', Object.keys(PRESETS).map((x) => [x, t('look.' + x)])),
      range(c, 'Brightness', 'br', 0, 200, 1, { def: 100 }), range(c, 'Contrast', 'ct', 0, 200, 1, { def: 100 }), range(c, 'Saturation', 'sat', 0, 200, 1, { def: 100 }),
      range(c, 'Hue', 'hue', -180, 180, 1, { unit: '°', def: 0 }), range(c, 'Blur', 'blur', 0, 40, 0.5, { dp: 1, def: 0 }),
      range(c, 'Sepia', 'sepia', 0, 100, 1, { def: 0 }), range(c, 'Black and white', 'gray', 0, 100, 1, { def: 0 }), range(c, 'Invert', 'inv', 0, 100, 1, { def: 0 }),
      el('div', { class: 'chips' }, el('button', { class: 'chip', onclick: () => { Object.assign(c, { br: 100, ct: 100, sat: 100, hue: 0, blur: 0, sepia: 0, gray: 0, inv: 0, preset: 'none' }); commit(); refresh(); } }, t('Reset')),
        el('button', { class: 'chip', onclick: () => { const keys = ['br', 'ct', 'sat', 'hue', 'blur', 'sepia', 'gray', 'inv', 'preset']; for (const o of findClip(c.id).track.clips) for (const k of keys) o[k] = c[k]; commit(); refresh(); emit('toast', 'Applied to every clip on this track'); } }, t('Apply to all')))));
    kids.push(group('Mask and crop',
      select(c, 'Mask', 'mask', [['none', t('None')], ['circle', t('Circle')], ['square', t('Square')], ['heart', t('Heart')], ['star', t('Star')]]),
      range(c, 'Round corners', 'radius', 0, 100, 1, { def: 0 }),
      range(c, 'Crop left', 'cropL', 0, 0.45, 0.005, { mul: 100, unit: '%', def: 0 }), range(c, 'Crop right', 'cropR', 0, 0.45, 0.005, { mul: 100, unit: '%', def: 0 }),
      range(c, 'Crop top', 'cropT', 0, 0.45, 0.005, { mul: 100, unit: '%', def: 0 }), range(c, 'Crop bottom', 'cropB', 0, 0.45, 0.005, { mul: 100, unit: '%', def: 0 })));
  }
  if (isPic || isTxt) {
    const durMax = Math.max(0.1, c.dur);
    kids.push(group('Animation',
      isPic && select(c, 'Transition in', 'tr', TRANSITIONS.map((x) => [x, t('an.' + x)])),
      isPic && c.tr !== 'none' && range(c, 'Transition length', 'trDur', 0.1, Math.min(3, durMax), 0.05, { dp: 2, unit: 's' }),
      select(c, 'Enter', 'anIn', ANIMS_IN.filter((x) => isTxt || x !== 'typewriter').map((x) => [x, t('an.' + x)]), { after: () => seek(c.start) }),
      c.anIn !== 'none' && range(c, 'Enter length', 'anInDur', 0.1, Math.min(5, durMax), 0.05, { dp: 2, unit: 's' }),
      select(c, 'Exit', 'anOut', ANIMS_OUT.map((x) => [x, t('an.' + x)])),
      c.anOut !== 'none' && range(c, 'Exit length', 'anOutDur', 0.1, Math.min(5, durMax), 0.05, { dp: 2, unit: 's' })));
  }
  if (hasSound && !c.freeze) {
    kids.push(group('Sound',
      range(c, 'Volume', 'vol', 0, 2, 0.01, { mul: 100, unit: '%', def: 1 }),
      range(c, 'Fade in', 'aIn', 0, Math.min(10, c.dur), 0.1, { dp: 1, unit: 's', def: 0 }), range(c, 'Fade out', 'aOut', 0, Math.min(10, c.dur), 0.1, { dp: 1, unit: 's', def: 0 }),
      c.type === 'audio' && range(c, 'Speed', 'speed', 0.25, 4, 0.05, { dp: 2, unit: 'x', def: 1, set: (v) => setSpeed(c, v) }),
      el('div', { class: 'chips' }, toggle(c, 'Mute', 'muted', { icon: '🔇 ' + t('Mute') }))));
  }
  const open = new Set([...insp.querySelectorAll('details:not([open]) > summary')].map((s) => s.textContent));
  const scroll = insp.scrollTop;
  insp.replaceChildren(...kids);
  for (const d of insp.querySelectorAll('details')) if (open.has(d.firstChild.textContent)) d.open = false;
  insp.scrollTop = scroll;
}

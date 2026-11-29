// IBRA STUDIO — editing operations.
import { S, uid, clamp, commit, placeClip, findClip, selClip, projectDur, CLIP_DEFAULTS, TEXT_DEFAULTS, emit, overlaps } from './store.js';
import { seek, KF_PROPS, propsAt } from './engine.js';
import { parseSrt } from './exporter.js';

const MIN = 0.1;
const freeStart = (kind) => {   // where the main track ends, so new clips line up after it
  const main = S.project.tracks.filter((t) => t.kind === 'video').pop();
  return kind === 'video' && main ? main.clips.reduce((m, c) => Math.max(m, c.start + c.dur), 0) : S.time;
};

export function addMediaClip(m, at) {
  const p = S.project, first = !p.tracks.some((t) => t.clips.length);
  // A new project starts at "Original" size: the first picture decides the frame.
  if (p.auto && (m.kind === 'video' || m.kind === 'image') && m.w && m.h) {
    const k = Math.min(1, 3840 / Math.max(m.w, m.h)), even = (n) => Math.max(2, Math.round(n * k / 2) * 2);
    p.w = even(m.w); p.h = even(m.h); p.auto = false; emit('resize');
  }
  const c = { ...structuredClone(CLIP_DEFAULTS), id: uid(), type: m.kind, mid: m.id, name: m.name, start: at ?? (m.kind === 'audio' ? S.time : freeStart('video')), dur: m.kind === 'image' ? 4 : Math.max(MIN, m.dur) };
  placeClip(c); S.sel = c.id; commit(); if (first) seek(0);
  return c;
}
export function addText(over = {}) {
  const c = { ...structuredClone(CLIP_DEFAULTS), ...TEXT_DEFAULTS, id: uid(), type: 'text', start: S.time, dur: 3, ...over };
  placeClip(c); S.sel = c.id; commit(); return c;
}
export const addSticker = (emoji) => addText({ type: 'sticker', text: emoji, size: 0.16, shadow: 0, bold: false, font: 'Segoe UI Emoji' });
export function addFx(fx) {
  const c = { id: uid(), type: 'fx', fx, amount: 0.6, color: '#e3192b', start: S.time, dur: 3 };
  placeClip(c); S.sel = c.id; commit(); return c;
}
export function importSrt(text) {
  const items = parseSrt(text);
  for (const it of items) placeClip({ ...structuredClone(CLIP_DEFAULTS), ...TEXT_DEFAULTS, id: uid(), type: 'text', size: 0.045, y: 0.36, bgOp: 0.55, ...it });
  if (items.length) commit();
  return items.length;
}

export function splitAt(t = S.time) {
  const targets = S.sel ? [findClip(S.sel)].filter(Boolean) : S.project.tracks.filter((tr) => !tr.lock).flatMap((tr) => tr.clips.map((clip) => ({ clip, track: tr })));
  let did = false;
  for (const { clip: c, track } of targets) {
    if (t <= c.start + MIN / 2 || t >= c.start + c.dur - MIN / 2) continue;
    const cut = t - c.start, b = structuredClone(c);
    b.id = uid(); b.start = t; b.dur = c.dur - cut;
    if (c.type === 'video' || c.type === 'audio') b.off = c.off + cut * (c.speed || 1);
    b.tr = 'none'; b.anIn = 'none'; b.aIn = 0;
    b.kf = (c.kf || []).filter((k) => k.t >= cut).map((k) => ({ ...k, t: k.t - cut }));
    c.dur = cut; c.anOut = 'none'; c.aOut = 0; c.kf = (c.kf || []).filter((k) => k.t <= cut);
    track.clips.push(b); track.clips.sort((x, y) => x.start - y.start); did = true;
  }
  if (did) commit(); else emit('toast', 'Move the playhead over a clip to split it');
}

export function removeSel(ripple = false) {
  const f = S.sel && findClip(S.sel); if (!f) return;
  const { clip, track } = f;
  track.clips = track.clips.filter((c) => c !== clip);
  if (ripple) for (const c of track.clips) if (c.start >= clip.start) c.start = Math.max(0, c.start - clip.dur);
  S.sel = null; commit();
}
export function duplicateSel() {
  const c = selClip(); if (!c) return;
  const b = structuredClone(c); b.id = uid(); b.start = c.start + c.dur;
  placeClip(b, findClip(c.id).track); S.sel = b.id; commit();
}
let clipboard = null;
export const copySel = () => { const c = selClip(); if (c) clipboard = structuredClone(c); };
export function paste() {
  if (!clipboard) return;
  const b = structuredClone(clipboard); b.id = uid(); b.start = S.time;
  placeClip(b); S.sel = b.id; commit();
}

export function trimToPlayhead(side) {
  const c = selClip(), t = S.time; if (!c || t <= c.start || t >= c.start + c.dur) return;
  if (side === 'left') { const d = t - c.start; if (c.type === 'video' || c.type === 'audio') c.off += d * (c.speed || 1); c.start = t; c.dur -= d; c.kf = (c.kf || []).map((k) => ({ ...k, t: k.t - d })).filter((k) => k.t >= 0); }
  else c.dur = t - c.start;
  commit();
}

export function setSpeed(c, sp) {
  sp = clamp(sp, 0.1, 10);
  const srcLen = c.dur * (c.speed || 1), tr = findClip(c.id).track;
  const want = srcLen / sp, room = tr.clips.filter((o) => o.start > c.start).reduce((m, o) => Math.min(m, o.start - c.start), Infinity);
  c.speed = sp; c.dur = Math.max(MIN, Math.min(want, room));
}

export function freezeFrame() {
  const f = S.sel && findClip(S.sel); if (!f || f.clip.type !== 'video') return emit('toast', 'Select a video clip first');
  const c = f.clip, t = S.time; if (t <= c.start || t >= c.start + c.dur) return emit('toast', 'Move the playhead over the clip');
  const cut = t - c.start, hold = structuredClone(c), rest = structuredClone(c), D = 2;
  hold.id = uid(); hold.start = t; hold.dur = D; hold.off = c.off + cut * c.speed; hold.speed = 1; hold.freeze = true; hold.muted = true; hold.tr = 'none'; hold.anIn = hold.anOut = 'none'; hold.kf = [];
  rest.id = uid(); rest.freeze = false; rest.start = t + D; rest.dur = c.dur - cut; rest.off = hold.off; rest.tr = 'none'; rest.anIn = 'none'; rest.kf = [];
  c.dur = cut; c.anOut = 'none';
  for (const o of f.track.clips) if (o.start >= t && o !== c) o.start += D;
  f.track.clips.push(hold, rest); f.track.clips.sort((a, b) => a.start - b.start); commit();
}

// ---------- keyframes ----------
export function toggleKeyframe() {
  const c = selClip(); if (!c || c.type === 'fx' || c.type === 'audio') return;
  const local = clamp(S.time - c.start, 0, c.dur); c.kf ||= [];
  const i = c.kf.findIndex((k) => Math.abs(k.t - local) < 0.04);
  if (i >= 0) c.kf.splice(i, 1);
  else { c.kf.push({ t: local, ...propsAt(c, local) }); c.kf.sort((a, b) => a.t - b.t); }
  commit();
}
/** Set a transform property; with keyframes on, it writes into the keyframe under the playhead. */
export function setProp(c, key, val) {
  if (KF_PROPS.includes(key) && c.kf?.length) {
    const local = clamp(S.time - c.start, 0, c.dur);
    let k = c.kf.find((k) => Math.abs(k.t - local) < 0.04);
    if (!k) { k = { t: local, ...propsAt(c, local) }; c.kf.push(k); c.kf.sort((a, b) => a.t - b.t); }
    k[key] = val;
  } else c[key] = val;
}

export function setAspect(w, h) { const p = S.project; p.w = w; p.h = h; commit(); }
export function moveClipTo(clip, fromTrack, toTrack, start) {
  clip.start = Math.max(0, start);
  if (toTrack !== fromTrack || overlaps(toTrack, clip)) {
    fromTrack.clips = fromTrack.clips.filter((c) => c !== clip);
    placeClip(clip, toTrack);
  } else fromTrack.clips.sort((a, b) => a.start - b.start);
}
export const totalDur = () => projectDur();

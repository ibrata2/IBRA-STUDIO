// IBRA STUDIO — state, storage, history, helpers.
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'html') n.innerHTML = v;
    else if (k in n && k !== 'list') n[k] = v;
    else n.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k.nodeType ? k : document.createTextNode(k));
  return n;
}

export function fmtTime(t, fps = 30) {
  t = Math.max(0, t);
  const m = Math.floor(t / 60), s = Math.floor(t % 60), f = Math.floor((t - Math.floor(t)) * fps + 1e-6);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(m)}:${p(s)}:${p(f)}`;
}

// ---------- app state ----------
export const S = {
  project: null,
  media: new Map(),      // id -> {id,name,kind,blob,url,dur,w,h,thumb,peaks}
  sel: null,             // selected clip id
  time: 0,
  playing: false,
  pps: 80,               // timeline pixels per second
  snap: true,
  lang: localStorage.getItem('ibra.lang') || 'ar',
  theme: ['system', 'light', 'dark'].includes(localStorage.getItem('ibra.theme')) ? localStorage.getItem('ibra.theme') : 'system',
};

const listeners = new Map();
export function on(evt, fn) { (listeners.get(evt) || listeners.set(evt, []).get(evt)).push(fn); }
export function offAll(keep = ['toast']) { for (const k of [...listeners.keys()]) if (!keep.includes(k)) listeners.delete(k); }
export function emit(evt, arg) { for (const fn of listeners.get(evt) || []) fn(arg); }

// ---------- project model ----------
export const KIND_ORDER = ['fx', 'text', 'video', 'audio'];
export const trackKindOf = (type) => (type === 'image' || type === 'video') ? 'video' : (type === 'sticker' ? 'text' : type);

export function newProject(name, w = 1080, h = 1920, fps = 30) {
  return {
    id: uid(), name, w, h, fps, bg: '#000000', created: Date.now(), modified: Date.now(), media: [],
    tracks: [{ id: uid(), kind: 'video', clips: [] }],
  };
}

export const CLIP_DEFAULTS = {
  off: 0, speed: 1, vol: 1, aIn: 0, aOut: 0,
  x: 0, y: 0, scale: 1, rot: 0, op: 1, flipH: false, flipV: false, blend: 'source-over',
  br: 100, ct: 100, sat: 100, hue: 0, blur: 0, sepia: 0, gray: 0, inv: 0, preset: 'none',
  mask: 'none', radius: 0, bgBlur: false, cropL: 0, cropT: 0, cropR: 0, cropB: 0,
  tr: 'none', trDur: 0.5, anIn: 'none', anInDur: 0.5, anOut: 'none', anOutDur: 0.5, kf: [],
};
export const TEXT_DEFAULTS = {
  text: 'نص جديد', font: 'Tahoma', size: 0.07, color: '#ffffff', bold: true, italic: false, align: 'center',
  stroke: '#000000', strokeW: 0, shadow: 0.35, bg: '#000000', bgOp: 0, lineH: 1.25, glow: 0, hl: false, hlColor: '#ffe600', hlBox: false,
};

export function allClips(p = S.project) { return p ? p.tracks.flatMap((t) => t.clips) : []; }
export function findClip(id, p = S.project) {
  for (const tr of p?.tracks || []) { const c = tr.clips.find((c) => c.id === id); if (c) return { clip: c, track: tr }; }
  return null;
}
export const selClip = () => (S.sel ? findClip(S.sel)?.clip : null);
export function projectDur(p = S.project) { return allClips(p).reduce((m, c) => Math.max(m, c.start + c.dur), 0); }

export function overlaps(track, clip, start = clip.start, dur = clip.dur) {
  return track.clips.some((c) => c.id !== clip.id && start < c.start + c.dur - 1e-4 && start + dur > c.start + 1e-4);
}

/** Put a clip on a track of its kind where it fits; makes a new track when none does. */
export function placeClip(clip, preferTrack) {
  const p = S.project, kind = trackKindOf(clip.type);
  let tr = preferTrack && preferTrack.kind === kind && !preferTrack.lock && !overlaps(preferTrack, clip) ? preferTrack : null;
  if (!tr) {
    const same = p.tracks.filter((t) => t.kind === kind && !t.lock);
    // video: main track is the last video track; try from the bottom up. Others: any that fits.
    tr = (kind === 'video' ? same.slice().reverse() : same).find((t) => !overlaps(t, clip));
  }
  if (!tr) tr = addTrack(kind);
  tr.clips.push(clip); tr.clips.sort((a, b) => a.start - b.start);
  return tr;
}

export function addTrack(kind) {
  const p = S.project, tr = { id: uid(), kind, clips: [] };
  const rank = KIND_ORDER.indexOf(kind);
  let i = p.tracks.findIndex((t) => KIND_ORDER.indexOf(t.kind) >= rank);   // above the first of its kind
  if (kind === 'audio') i = p.tracks.length;                                 // audio grows downward
  if (i < 0) i = p.tracks.length;
  p.tracks.splice(i, 0, tr);
  return tr;
}

export function pruneTracks() {
  const p = S.project;
  p.tracks = p.tracks.filter((t, i) => t.clips.length || (t.kind === 'video' && !p.tracks.some((o, j) => j > i && o.kind === 'video')));
  if (!p.tracks.some((t) => t.kind === 'video')) addTrack('video');
}

// ---------- history ----------
const hist = { stack: [], idx: -1 };
export function resetHistory() { hist.stack = [JSON.stringify(S.project)]; hist.idx = 0; }
/** Call after every finished edit: records undo state, saves, redraws. */
export function commit(what = 'all') {
  const p = S.project; if (!p) return;
  pruneTracks();
  p.modified = Date.now();
  const snap = JSON.stringify(p);
  if (snap !== hist.stack[hist.idx]) {
    hist.stack.length = hist.idx + 1; hist.stack.push(snap);
    if (hist.stack.length > 120) hist.stack.shift();
    hist.idx = hist.stack.length - 1;
  }
  saveSoon(); emit('change', what);
}
function restore(i) {
  if (i < 0 || i >= hist.stack.length) return;
  hist.idx = i; S.project = JSON.parse(hist.stack[i]);
  if (S.sel && !findClip(S.sel)) S.sel = null;
  saveSoon(); emit('change', 'all');
}
export const undo = () => restore(hist.idx - 1);
export const redo = () => restore(hist.idx + 1);
export const canUndo = () => hist.idx > 0;
export const canRedo = () => hist.idx < hist.stack.length - 1;

// ---------- IndexedDB ----------
let dbp;
function db() {
  return dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('ibra-studio', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('projects', { keyPath: 'id' }); r.result.createObjectStore('blobs'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode), rq = fn(t.objectStore(store));
    t.oncomplete = () => res(rq?.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
  });
}
export const dbProjects = () => tx('projects', 'readonly', (s) => s.getAll()).catch(() => []);
export const dbSaveProject = (p) => tx('projects', 'readwrite', (s) => s.put(p)).catch((e) => console.warn('save failed', e));
export const dbDeleteProject = async (p) => {
  await tx('projects', 'readwrite', (s) => s.delete(p.id));
  for (const m of p.media || []) await tx('blobs', 'readwrite', (s) => s.delete(m.id)).catch(() => {});
};
export const dbPutBlob = (id, blob) => tx('blobs', 'readwrite', (s) => s.put(blob, id)).catch((e) => console.warn('blob save failed', e));
export const dbGetBlob = (id) => tx('blobs', 'readonly', (s) => s.get(id)).catch(() => null);

let saveTimer;
export function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { if (S.project) dbSaveProject(S.project).then(() => emit('saved')); }, 500);
}
export async function saveNow() { clearTimeout(saveTimer); if (S.project) await dbSaveProject(S.project); }

// ---------- media ----------
const VIDEO_EXT = /\.(mp4|mov|m4v|webm|mkv|avi|3gp)$/i, AUDIO_EXT = /\.(mp3|wav|m4a|aac|ogg|opus|flac|wma)$/i, IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i;
export function kindOfFile(f) {
  const t = f.type || '';
  if (t.startsWith('video/') || VIDEO_EXT.test(f.name)) return 'video';
  if (t.startsWith('audio/') || AUDIO_EXT.test(f.name)) return 'audio';
  if (t.startsWith('image/') || IMAGE_EXT.test(f.name)) return 'image';
  return null;
}

function thumbOf(src, w, h) {
  const c = document.createElement('canvas'), k = 160 / Math.max(w, h, 1);
  c.width = Math.max(2, Math.round(w * k)); c.height = Math.max(2, Math.round(h * k));
  try { c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.7); } catch { return ''; }
}

function probe(m) {
  return new Promise((res) => {
    const done = () => res(m);
    if (m.kind === 'image') {
      const i = new Image();
      i.onload = () => { m.w = i.naturalWidth; m.h = i.naturalHeight; m.dur = 5; m.thumb ||= thumbOf(i, m.w, m.h); done(); };
      i.onerror = done; i.src = m.url;
    } else {
      const v = document.createElement(m.kind === 'video' ? 'video' : 'audio');
      v.preload = 'auto'; v.muted = true; v.playsInline = true;
      const timer = setTimeout(done, 8000);
      v.onloadedmetadata = () => {
        m.dur = isFinite(v.duration) ? v.duration : 10;
        if (m.kind === 'video') { m.w = v.videoWidth; m.h = v.videoHeight; v.currentTime = Math.min(0.5, m.dur / 3); }
        else { clearTimeout(timer); done(); }
      };
      v.onseeked = () => { m.thumb ||= thumbOf(v, m.w, m.h); clearTimeout(timer); v.removeAttribute('src'); v.load(); done(); };
      v.onerror = () => { clearTimeout(timer); m.broken = true; done(); };
      v.src = m.url;
    }
  });
}

async function peaksOf(m) {
  if (m.peaks || m.kind === 'image' || !m.blob || m.blob.size > 300e6) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    const ac = peaksOf.ac ||= new AC();
    const buf = await ac.decodeAudioData(await m.blob.arrayBuffer());
    const n = Math.min(4000, Math.max(200, Math.round(buf.duration * 50))), d = buf.getChannelData(0), step = Math.floor(d.length / n) || 1;
    const c = document.createElement('canvas'); c.width = n; c.height = 48;
    const g = c.getContext('2d'); g.fillStyle = 'rgba(255,255,255,.85)';
    for (let i = 0; i < n; i++) {
      let mx = 0; for (let j = i * step, e = Math.min(d.length, j + step); j < e; j += 8) { const a = Math.abs(d[j]); if (a > mx) mx = a; }
      const hh = Math.max(1, mx * 46); g.fillRect(i, 24 - hh / 2, 1, hh);
    }
    m.peaks = c.toDataURL('image/png'); m.hasAudio = true; emit('change', 'timeline');
  } catch { m.hasAudio = m.kind === 'audio'; }
}

/** Import files into the open project. */
export async function importFiles(files) {
  const added = [];
  for (const f of files) {
    const kind = kindOfFile(f); if (!kind) continue;
    const m = { id: uid(), name: f.name, kind, blob: f, url: URL.createObjectURL(f), dur: 5, w: 0, h: 0, thumb: '' };
    await probe(m);
    if (m.broken) { emit('toast', t('This file cannot be opened') + ': ' + f.name); continue; }
    S.media.set(m.id, m);
    S.project.media.push({ id: m.id, name: m.name, kind, dur: m.dur, w: m.w, h: m.h, thumb: m.thumb });
    dbPutBlob(m.id, f); peaksOf(m); added.push(m);
  }
  if (added.length) { saveSoon(); emit('change', 'media'); }
  return added;
}

/** Bring a saved project's media back from storage. */
export async function loadProjectMedia(p) {
  for (const m of S.media.values()) URL.revokeObjectURL(m.url);
  S.media.clear();
  for (const meta of p.media || []) {
    const blob = await dbGetBlob(meta.id);
    const m = { ...meta, blob, url: blob ? URL.createObjectURL(blob) : '', missing: !blob };
    S.media.set(m.id, m); if (blob) peaksOf(m);
  }
}

export function removeMedia(id) {
  const p = S.project;
  p.media = p.media.filter((m) => m.id !== id);
  for (const t of p.tracks) t.clips = t.clips.filter((c) => c.mid !== id);
  const m = S.media.get(id); if (m) URL.revokeObjectURL(m.url);
  S.media.delete(id); tx('blobs', 'readwrite', (s) => s.delete(id)).catch(() => {});
}

// ---------- i18n ----------
import { AR } from './ar.js';
const THEMES_EN = { 'theme.system': 'Match system', 'theme.light': 'Light', 'theme.dark': 'Dark' };
const pretty = (s) => { const k = s.replace(/^(fx|an|look|type|mask)\./, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/ ([LRUD])$/, (m, d) => ' ' + { L: 'left', R: 'right', U: 'up', D: 'down' }[d]); return k[0].toUpperCase() + k.slice(1); };
export const t = (s) => (S.lang === 'ar' ? (AR[s] ?? s) : THEMES_EN[s] ?? (/^(fx|an|look|type|mask)\./.test(s) ? pretty(s) : s));

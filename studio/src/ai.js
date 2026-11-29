// IBRA STUDIO — smart editing on the device: it listens to the sound and looks at the pictures, then cuts and edits.
// Nothing leaves the device and nothing needs the internet.
//   • removeSilences: cuts the pauses out of talking clips (jump cuts)
//   • splitScenes:    splits a clip where the shot changes
//   • autoEnhance:    fixes brightness, contrast and colour
//   • smartTransitions: picks a transition for every cut from the pictures on both sides
//   • autoMontage:    builds a whole edit from your clips and photos, cut on the beat of the music
import { S, uid, commit, CLIP_DEFAULTS, TEXT_DEFAULTS, findClip, clamp, emit, addTrack } from './store.js';

const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
const cache = new Map();
const pause = () => new Promise((r) => setTimeout(r, 0));
const check = (signal) => { if (signal?.cancel) throw new Error('cancelled'); };

// ---------- listening ----------
async function decode(m, rate) {
  const key = m.id + '@' + rate;
  if (!cache.has(key)) cache.set(key, (async () => { if (!m.blob) return null; try { return await new OAC(1, 1, rate).decodeAudioData(await m.blob.arrayBuffer()); } catch { return null; } })());
  return cache.get(key);
}
/** Loudness in dB every 10 ms (mono, 16 kHz). */
export async function loudness(m) {
  const key = m.id + ':env';
  if (cache.has(key)) return cache.get(key);
  const buf = await decode(m, 16000); if (!buf) return null;
  const d = buf.getChannelData(0), hop = 160, n = Math.floor(d.length / hop), db = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = i * hop, e = j + hop; j < e; j++) s += d[j] * d[j]; db[i] = 10 * Math.log10(s / hop + 1e-10); }
  const env = { db, hop: 0.01 }; cache.set(key, env); return env;
}
const pct = (arr, p) => { const a = Array.from(arr).sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.max(0, Math.floor(a.length * p)))]; };

/** Beats of a music file: tempo from the rhythm of the onsets, phase from the strongest hits. */
export async function beats(m) {
  const key = m.id + ':beats';
  if (cache.has(key)) return cache.get(key);
  const buf = await decode(m, 11025); if (!buf) return null;
  // Low band (kick drum) and full band energy, every 10 ms.
  const len = buf.length, ctx = new OAC(1, len, 11025), src = ctx.createBufferSource(), lp = ctx.createBiquadFilter();
  src.buffer = buf; lp.type = 'lowpass'; lp.frequency.value = 180; src.connect(lp).connect(ctx.destination); src.start();
  const low = (await ctx.startRendering()).getChannelData(0), full = buf.getChannelData(0), hop = 110, n = Math.floor(len / hop);
  const on = new Float32Array(n); let pl = 0, pf = 0;
  for (let i = 0; i < n; i++) {
    let a = 0, b = 0; for (let j = i * hop, e = j + hop; j < e; j++) { a += low[j] * low[j]; b += full[j] * full[j]; }
    const el = Math.log(a + 1e-9), ef = Math.log(b + 1e-9);
    on[i] = Math.max(0, el - pl) * 1.5 + Math.max(0, ef - pf); pl = el; pf = ef;
  }
  // Tempo: autocorrelation between 70 and 180 BPM, nudged towards 120.
  let best = 0, period = 50;
  for (let lag = 33; lag <= 86; lag++) {
    let s = 0; for (let i = lag; i < n; i++) s += on[i] * on[i - lag];
    const bpm = 6000 / lag, w = Math.exp(-Math.pow(Math.log2(bpm / 120), 2) * 1.2); s *= w;
    if (s > best) { best = s; period = lag; }
  }
  let phase = 0, bp = -1;
  for (let ph = 0; ph < period; ph++) { let s = 0; for (let i = ph; i < n; i += period) s += on[i]; if (s > bp) { bp = s; phase = ph; } }
  const times = [], strength = [], mx = Math.max(...on) || 1;
  for (let i = phase; i < n; i += period) { let pk = 0; for (let j = Math.max(0, i - 3); j < Math.min(n, i + 4); j++) pk = Math.max(pk, on[j]); times.push(i * 0.01); strength.push(pk / mx); }
  const r = { bpm: Math.round(6000 / period), period: period * 0.01, times, strength, dur: buf.duration };
  cache.set(key, r); return r;
}

// ---------- looking ----------
/** Samples a video every `step` seconds on a tiny canvas: brightness, colour, sharpness, motion and shot changes. */
export async function look(m, step = 0.25, onProgress = () => {}, signal) {
  const key = m.id + ':look';
  if (cache.has(key)) return cache.get(key);
  const W = 64, H = Math.max(16, Math.round(64 * (m.h || 9) / (m.w || 16)));
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d', { willReadFrequently: true });
  const measure = (src) => {
    g.drawImage(src, 0, 0, W, H); const d = g.getImageData(0, 0, W, H).data, gray = new Float32Array(W * H), hist = new Float32Array(48);
    let L = 0, Sat = 0;
    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      const r = d[i] / 255, gg = d[i + 1] / 255, b = d[i + 2] / 255, y = 0.299 * r + 0.587 * gg + 0.114 * b, mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
      gray[p] = y; L += y; Sat += mx ? (mx - mn) / mx : 0;
      hist[Math.min(15, r * 16 | 0)]++; hist[16 + Math.min(15, gg * 16 | 0)]++; hist[32 + Math.min(15, b * 16 | 0)]++;
    }
    let sharp = 0, var2 = 0; L /= W * H;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; sharp += Math.abs(4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - W] - gray[i + W]); }
    for (let i = 0; i < gray.length; i++) var2 += (gray[i] - L) ** 2;
    for (let i = 0; i < 48; i++) hist[i] /= W * H;
    return { luma: L, sat: Sat / (W * H), contrast: Math.sqrt(var2 / gray.length), sharp: sharp / ((W - 2) * (H - 2)), gray, hist };
  };
  let res;
  if (m.kind === 'image') {
    const img = await new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = m.url; });
    const s = img ? measure(img) : { luma: 0.5, sat: 0.3, contrast: 0.2, sharp: 0.05 };
    res = { samples: [{ t: 0, ...s, motion: 0, change: 0 }], cuts: [], step };
  } else {
    const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.playsInline = true; v.src = m.url;
    await new Promise((ok) => { v.onloadeddata = ok; v.onerror = ok; setTimeout(ok, 8000); });
    const dur = isFinite(v.duration) ? v.duration : m.dur, samples = [];
    let prev = null;
    for (let t = 0; t < dur - 0.05; t += step) {
      check(signal);
      await new Promise((ok) => { const done = () => { v.removeEventListener('seeked', done); clearTimeout(tm); ok(); }; const tm = setTimeout(done, 1500); v.addEventListener('seeked', done); v.currentTime = Math.min(t, dur - 0.05); });
      const s = measure(v);
      let motion = 0, change = 0;
      if (prev) { for (let i = 0; i < s.gray.length; i++) motion += Math.abs(s.gray[i] - prev.gray[i]); motion /= s.gray.length; for (let i = 0; i < 48; i++) change += Math.abs(s.hist[i] - prev.hist[i]); change /= 6; }
      samples.push({ t, luma: s.luma, sat: s.sat, contrast: s.contrast, sharp: s.sharp, motion, change }); prev = s;
      if (samples.length % 8 === 0) { onProgress(t / dur); await pause(); }
    }
    v.removeAttribute('src'); v.load();
    // A shot change is a jump in the colours much bigger than the frames around it.
    const cuts = [];
    for (let i = 1; i < samples.length; i++) {
      const near = samples.slice(Math.max(1, i - 6), i + 7).filter((_, j, a) => a[j] !== samples[i]).map((x) => x.change);
      const base = near.length ? near.reduce((a, b) => a + b, 0) / near.length : 0;
      if (samples[i].change > 0.32 && samples[i].change > base * 2.6 && (!cuts.length || samples[i].t - cuts[cuts.length - 1] > 0.8)) cuts.push(samples[i].t - step / 2);
    }
    res = { samples, cuts, step };
  }
  for (const s of res.samples) { delete s.gray; delete s.hist; }
  cache.set(key, res); return res;
}

// ---------- editing helpers ----------
const media = (c) => S.media.get(c.mid);
const mainTrack = () => S.project.tracks.filter((t) => t.kind === 'video').pop();
function clipsToWork(scope, types) {
  const sel = S.sel && findClip(S.sel);
  if (scope === 'selected') { if (!sel || !types.includes(sel.clip.type)) throw new Error('Select a clip on the timeline first'); return [sel]; }
  const tr = mainTrack(); return (tr?.clips || []).filter((c) => types.includes(c.type)).map((clip) => ({ clip, track: tr }));
}
function splitClipAt(track, c, t) {
  if (t <= c.start + 0.1 || t >= c.start + c.dur - 0.1) return null;
  const cut = t - c.start, b = structuredClone(c);
  b.id = uid(); b.start = t; b.dur = c.dur - cut; b.off = c.off + cut * (c.speed || 1); b.tr = 'none'; b.anIn = 'none'; b.aIn = 0;
  b.kf = (c.kf || []).filter((k) => k.t >= cut).map((k) => ({ ...k, t: k.t - cut }));
  c.dur = cut; c.anOut = 'none'; c.aOut = 0; c.kf = (c.kf || []).filter((k) => k.t <= cut);
  track.clips.push(b); track.clips.sort((x, y) => x.start - y.start); return b;
}
const fillScale = (m, p) => (m?.w ? Math.max(p.w / m.w, p.h / m.h) / Math.min(p.w / m.w, p.h / m.h) : 1);

// ---------- 1. remove silences ----------
export async function removeSilences({ scope = 'all', minSilence = 0.45, padding = 0.1, strength = 0.3, onStatus = () => {}, onProgress = () => {}, signal } = {}) {
  const work = clipsToWork(scope, ['video', 'audio']).filter((w) => !w.clip.freeze);
  if (!work.length) throw new Error('There is no talking clip to cut');
  let removed = 0, pieces = 0;
  // From the last clip to the first, so moving the clips after one does not upset the ones still to do.
  work.sort((a, b) => b.clip.start - a.clip.start);
  for (let wi = 0; wi < work.length; wi++) {
    check(signal);
    const { clip: c, track } = work[wi], m = media(c); onStatus('Listening for pauses…'); onProgress(wi / work.length);
    const env = m && await loudness(m); if (!env) continue;
    const sp = c.speed || 1, a = Math.floor(c.off / env.hop), b = Math.min(env.db.length, Math.ceil((c.off + c.dur * sp) / env.hop));
    const part = env.db.subarray(a, b); if (part.length < 20) continue;
    const floor = pct(part, 0.1), peak = pct(part, 0.95);
    if (peak - floor < 9) continue;                         // no clear difference between talking and quiet
    const thr = floor + (peak - floor) * strength, runs = [];
    let st = -1;
    for (let i = 0; i <= part.length; i++) {
      const quiet = i < part.length && part[i] < thr;
      if (quiet && st < 0) st = i;
      if (!quiet && st >= 0) { const s0 = (a + st) * env.hop, s1 = (a + i) * env.hop; if (s1 - s0 >= minSilence) runs.push([s0 + (st === 0 ? 0 : padding), s1 - (i === part.length ? 0 : padding)]); st = -1; }
    }
    if (!runs.length) continue;
    // What to keep, in source time.
    const keep = []; let from = c.off;
    for (const [s0, s1] of runs) { if (s0 - from > 0.12) keep.push([from, s0]); from = Math.max(from, s1); }
    const srcEnd = c.off + c.dur * sp; if (srcEnd - from > 0.12) keep.push([from, srcEnd]);
    if (!keep.length) continue;
    const oldEnd = c.start + c.dur, made = []; let at = c.start;
    for (const [s0, s1] of keep) { const n = structuredClone(c); n.id = uid(); n.off = s0; n.dur = (s1 - s0) / sp; n.start = at; n.tr = made.length ? 'none' : c.tr; n.anIn = made.length ? 'none' : c.anIn; n.anOut = 'none'; n.aIn = n.aOut = 0; n.kf = []; at += n.dur; made.push(n); }
    made[made.length - 1].anOut = c.anOut;
    const cut = oldEnd - at; removed += cut; pieces += made.length;
    track.clips = track.clips.filter((x) => x !== c);
    for (const x of track.clips) if (x.start >= oldEnd - 1e-3) x.start -= cut;
    track.clips.push(...made); track.clips.sort((x, y) => x.start - y.start);
  }
  if (!pieces) throw new Error('No pauses long enough were found');
  if (S.sel && !findClip(S.sel)) S.sel = null;
  commit(); onProgress(1);
  return { removed, pieces };
}

// ---------- 2. split on shot changes ----------
export async function splitScenes({ scope = 'selected', onStatus = () => {}, onProgress = () => {}, signal } = {}) {
  const work = clipsToWork(scope, ['video']).filter((w) => !w.clip.freeze);
  if (!work.length) throw new Error('Select a video clip first');
  let made = 0;
  for (let wi = 0; wi < work.length; wi++) {
    const { clip: c, track } = work[wi], m = media(c); if (!m) continue;
    onStatus('Looking for shot changes…');
    const info = await look(m, Math.max(0.2, m.dur / 600), (k) => onProgress((wi + k) / work.length), signal);
    const sp = c.speed || 1, inside = info.cuts.filter((t) => t > c.off + 0.2 && t < c.off + c.dur * sp - 0.2).map((t) => c.start + (t - c.off) / sp);
    let cur = c;
    for (const t of inside) { const b = splitClipAt(track, cur, t); if (b) { cur = b; made++; } }
  }
  if (!made) throw new Error('No shot changes were found');
  commit(); onProgress(1);
  return made;
}

// ---------- 3. auto enhance ----------
export async function autoEnhance({ scope = 'selected', onStatus = () => {}, onProgress = () => {}, signal } = {}) {
  const work = clipsToWork(scope, ['video', 'image']);
  if (!work.length) throw new Error('Select a video clip first');
  for (let wi = 0; wi < work.length; wi++) {
    const { clip: c } = work[wi], m = media(c); if (!m) continue;
    onStatus('Looking at the colours…');
    const info = await look(m, 0.5, (k) => onProgress((wi + k) / work.length), signal), ss = info.samples;
    const avg = (k) => ss.reduce((a, s) => a + s[k], 0) / ss.length, L = avg('luma'), C = avg('contrast'), Sa = avg('sat');
    c.br = Math.round(clamp(100 * Math.pow(0.5 / Math.max(0.05, L), 0.55), 75, 150));
    c.ct = Math.round(clamp(100 * Math.pow(0.24 / Math.max(0.04, C), 0.45), 85, 140));
    c.sat = Math.round(clamp(100 * Math.pow(0.36 / Math.max(0.05, Sa), 0.5), 85, 150));
  }
  commit(); onProgress(1);
  return work.length;
}

// ---------- 4. smart transitions ----------
const STYLE_TR = {
  energetic: ['whipL', 'zoomBlur', 'glitch', 'whipR', 'flash', 'zoomIn', 'pixelate', 'spin'],
  smooth: ['fade', 'slideL', 'zoomIn', 'blur', 'slideR', 'circle', 'lightLeak', 'wipeL'],
  cinematic: ['dipBlack', 'fade', 'zoomOut', 'blur', 'lightLeak', 'dipBlack'],
  vlog: ['slideL', 'whipR', 'zoomIn', 'wipeU', 'slideR', 'flash', 'zoomBlur'],
};
const STYLE_DUR = { energetic: 0.3, smooth: 0.6, cinematic: 0.9, vlog: 0.45 };
async function edgeLuma(c, atEnd) {
  const m = media(c); if (!m) return 0.5;
  if (m.kind === 'image') return (await look(m)).samples[0].luma;
  const info = cache.get(m.id + ':look'); if (!info) return null;
  const t = atEnd ? c.off + c.dur * (c.speed || 1) : c.off, s = info.samples.reduce((b, x) => (Math.abs(x.t - t) < Math.abs(b.t - t) ? x : b), info.samples[0]);
  return s.luma;
}
export async function smartTransitions({ style = 'auto', onStatus = () => {}, onProgress = () => {}, signal, commitAfter = true } = {}) {
  const tr = mainTrack(), clips = (tr?.clips || []).filter((c) => c.type === 'video' || c.type === 'image').sort((a, b) => a.start - b.start);
  if (clips.length < 2) throw new Error('Put at least two clips on the main track');
  onStatus('Choosing transitions…');
  let n = 0, cycle = 0;
  for (let i = 1; i < clips.length; i++) {
    check(signal); onProgress(i / clips.length);
    const a = clips[i - 1], b = clips[i];
    if (Math.abs(a.start + a.dur - b.start) > 0.06) continue;           // only clips that touch
    const st = style === 'auto' ? (b.dur < 1.3 ? 'energetic' : b.dur > 3.5 ? 'cinematic' : 'smooth') : style;
    const la = await edgeLuma(a, true), lb = await edgeLuma(b, false);
    let pick;
    if (la != null && lb != null && Math.abs(la - lb) > 0.28) pick = st === 'energetic' ? 'flash' : (lb > la ? 'dipWhite' : 'dipBlack');
    else { const list = STYLE_TR[st]; pick = list[cycle++ % list.length]; }
    b.tr = pick; b.trDur = +Math.min(STYLE_DUR[st], b.dur * 0.4, a.dur * 0.6).toFixed(2); n++;
  }
  if (!n) throw new Error('The clips on the main track do not touch each other');
  if (commitAfter) commit();
  onProgress(1); return n;
}

// ---------- 5. auto montage ----------
const STYLE_LOOK = { energetic: 'punch', smooth: 'warm', cinematic: 'cinema', vlog: 'vivid' };
const STYLE_BEATS = { energetic: 1, smooth: 2, cinematic: 4, vlog: 2 };
const STYLE_CUT = { energetic: 0.7, smooth: 2, cinematic: 3.2, vlog: 1.6 };

/** The best stretch of `len` seconds in a video that has not been used yet: sharp, moving, well lit, loud. */
function bestWindow(info, env, dur, len, used) {
  const s = info.samples; if (!s.length || dur <= len + 0.1) return 0;
  const score = s.map((x) => {
    let v = Math.min(1, x.motion * 12) * 0.45 + Math.min(1, x.sharp * 8) * 0.3 + (1 - Math.abs(x.luma - 0.5) * 1.6) * 0.25;
    if (x.change > 0.32) v -= 0.5;              // do not start on a shot change
    if (env) { const i = Math.floor(x.t / env.hop); if (env.db[i] != null) v += clamp((env.db[i] + 50) / 40, 0, 1) * 0.15; }
    return v;
  });
  let best = -1e9, at = 0;
  for (let t = 0; t + len <= dur; t += info.step) {
    if (used.some(([a, b]) => t < b + 0.3 && t + len > a - 0.3)) continue;
    let v = 0, k = 0; for (let i = 0; i < s.length; i++) if (s[i].t >= t && s[i].t < t + len) { v += score[i]; k++; }
    v = k ? v / k : 0; if (v > best) { best = v; at = t; }
  }
  if (best === -1e9) at = Math.max(0, Math.random() * (dur - len));
  return at;
}

export async function autoMontage({ ids, musicId = null, length = 0, style = 'energetic', keepSound = false, title = '', onStatus = () => {}, onProgress = () => {}, signal } = {}) {
  const p = S.project, vis = ids.map((id) => S.media.get(id)).filter((m) => m && (m.kind === 'video' || m.kind === 'image') && !m.missing);
  if (!vis.length) throw new Error('Choose at least one video or photo');
  const music = musicId ? S.media.get(musicId) : null;
  if (p.auto) { const f = vis.find((m) => m.w); if (f) { const k = Math.min(1, 3840 / Math.max(f.w, f.h)), ev = (n) => Math.max(2, Math.round(n * k / 2) * 2); p.w = ev(f.w); p.h = ev(f.h); p.auto = false; emit('resize'); } }
  // 1. Cut points
  onStatus('Listening to the music…'); onProgress(0.02);
  const natural = vis.reduce((a, m) => a + (m.kind === 'image' ? 2.5 : Math.min(m.dur, 8)), 0);
  let total = length || clamp(natural, 8, 60), cuts = [];
  if (music) {
    const bt = await beats(music); check(signal);
    if (bt?.times.length > 4) {
      if (!length) total = Math.min(bt.dur, Math.max(15, Math.min(60, natural * 1.2)));
      total = Math.min(total, bt.dur);
      let every = STYLE_BEATS[style]; if (style === 'energetic' && bt.bpm > 140) every = 2;
      cuts = [0, ...bt.times.filter((_, i) => i % every === every - 1).filter((t) => t > 0.35 && t < total - 0.3)];
    }
  }
  if (!cuts.length) { const step = STYLE_CUT[style]; for (let t = 0; t < total - 0.3; t += step) cuts.push(+t.toFixed(3)); }
  const slots = cuts.map((t, i) => [t, i + 1 < cuts.length ? cuts[i + 1] : total]).filter(([a, b]) => b - a > 0.25);
  // 2. Look at every video once
  const looks = new Map(), envs = new Map(), videos = vis.filter((m) => m.kind === 'video');
  for (let i = 0; i < videos.length; i++) {
    const m = videos[i]; onStatus('Watching the clips…');
    looks.set(m.id, await look(m, Math.max(0.25, m.dur / 240), (k) => onProgress(0.05 + 0.6 * (i + k) / videos.length), signal));
    envs.set(m.id, await loudness(m));
  }
  // 3. Build the new timeline
  onStatus('Editing…'); onProgress(0.7);
  const main = { id: uid(), kind: 'video', clips: [] }, used = new Map();
  slots.forEach(([a, b], i) => {
    const m = vis[i % vis.length], len = b - a, k = fillScale(m, p);
    const c = { ...structuredClone(CLIP_DEFAULTS), id: uid(), type: m.kind, mid: m.id, name: m.name, start: a, dur: len, scale: k, preset: STYLE_LOOK[style] };
    if (m.kind === 'video') {
      const u = used.get(m.id) || []; used.set(m.id, u);
      const room = m.dur, take = Math.min(len, room - 0.05);
      if (take < len) { c.speed = Math.max(0.25, take / len); }
      c.off = bestWindow(looks.get(m.id), envs.get(m.id), room, take, u); u.push([c.off, c.off + take]);
      c.muted = !keepSound; c.vol = keepSound ? (music ? 0.25 : 1) : 1;
      if (style === 'energetic' && len < 1.6) c.kf = [{ t: 0, x: 0, y: 0, scale: k * 1.08, rot: 0, op: 1 }, { t: Math.min(0.35, len), x: 0, y: 0, scale: k, rot: 0, op: 1 }];
    } else {                                   // photos get a slow push-in and drift (Ken Burns)
      const dir = i % 2 ? 1 : -1;
      c.kf = [{ t: 0, x: 0, y: 0, scale: k * 1.02, rot: 0, op: 1 }, { t: len, x: 0.03 * dir, y: -0.015, scale: k * (style === 'energetic' ? 1.2 : 1.12), rot: 0, op: 1 }];
    }
    main.clips.push(c);
  });
  p.tracks = [main];
  if (music) {
    const au = addTrack('audio');
    au.clips.push({ ...structuredClone(CLIP_DEFAULTS), id: uid(), type: 'audio', mid: music.id, name: music.name, start: 0, dur: Math.min(total, music.dur), aIn: 0.2, aOut: Math.min(1.8, total / 6) });
  }
  // 4. Effects that suit the style
  const fxTrack = () => p.tracks.find((t) => t.kind === 'fx') || addTrack('fx');
  const fx = (name, start, dur, amount = 0.6) => fxTrack().clips.push({ id: uid(), type: 'fx', fx: name, amount, color: '#e3192b', start, dur });
  if (style === 'cinematic') { fx('letterbox', 0, total, 0.8); p.tracks.splice(p.tracks.indexOf(fxTrack()), 0, { id: uid(), kind: 'fx', clips: [{ id: uid(), type: 'fx', fx: 'grain', amount: 0.35, start: 0, dur: total }] }); }
  if (style === 'smooth') fx('vignette', 0, total, 0.45);
  if (style === 'energetic' && music) { const bt = await beats(music); const strong = bt.times.map((t, i) => [t, bt.strength[i]]).filter(([t]) => t < total - 0.5).sort((x, y) => y[1] - x[1]).slice(0, 4); for (const [t] of strong.sort((x, y) => x[0] - y[0])) fx('flash', Math.max(0, t - 0.05), 0.3, 0.55); }
  // 5. A title at the start
  if (title.trim()) {
    const tt = p.tracks.find((t) => t.kind === 'text') || addTrack('text');
    tt.clips.push({ ...structuredClone(CLIP_DEFAULTS), ...TEXT_DEFAULTS, id: uid(), type: 'text', text: title.trim(), start: 0.15, dur: Math.min(3, total * 0.4),
      size: 0.09, color: '#ffffff', strokeW: style === 'energetic' ? 7 : 0, stroke: '#000000', shadow: 0.5, anIn: style === 'cinematic' ? 'fade' : 'pop', anInDur: style === 'cinematic' ? 1 : 0.45, anOut: 'zoomBlur', anOutDur: 0.4 });
  }
  // 6. Transitions on every cut
  await smartTransitions({ style, signal, commitAfter: false });
  main.clips[0].tr = 'none';
  S.sel = null; commit(); onProgress(1);
  return { clips: main.clips.length, seconds: total, bpm: music ? (await beats(music))?.bpm : null };
}

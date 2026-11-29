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
  // Loudness on every beat, and which beat of the bar is the "one" (the strongest kick every four beats).
  const energy = times.map((t, i) => { const a = Math.floor(t * 11025), b = Math.min(full.length, Math.floor((times[i + 1] ?? t + period * 0.01) * 11025)); let e = 0; for (let j = a; j < b; j += 4) e += full[j] * full[j]; return Math.sqrt(e / Math.max(1, (b - a) / 4)); });
  const lowAt = times.map((t) => { const a = Math.floor(t * 11025), b = Math.min(low.length, a + 1200); let e = 0; for (let j = a; j < b; j++) e += low[j] * low[j]; return e; });
  let down = 0, dv = -1; for (let q = 0; q < 4; q++) { let v = 0; for (let i = q; i < lowAt.length; i += 4) v += lowAt[i]; if (v > dv) { dv = v; down = q; } }
  const r = { bpm: Math.round(6000 / period), period: period * 0.01, times, strength, energy, down, dur: buf.duration };
  cache.set(key, r); return r;
}

/**
 * The shape of the song: how loud every beat is (0…1), where the sections change, where the drop is,
 * and where the sound really starts.
 */
export async function musicMap(m) {
  const key = m.id + ':map';
  if (cache.has(key)) return cache.get(key);
  const b = await beats(m); if (!b || b.times.length < 8) return null;
  // 0 = the softest part of this song, 1 = its loudest, so the scale fits every song.
  const lo = pct(b.energy, 0.08), top = pct(b.energy, 0.95), span = Math.max(1e-6, top - lo), raw = b.energy.map((e) => clamp((e - lo) / span, 0, 1));
  const e = raw.map((_, i) => { let s = 0, n = 0; for (let j = Math.max(0, i - 1); j <= Math.min(raw.length - 1, i + 1); j++) { s += raw[j]; n++; } return s / n; });
  const isDown = (i) => ((i - b.down) % 4 + 4) % 4 === 0;
  // Bars of four beats; a section changes where two bars are clearly louder or softer than the two before.
  const bars = []; for (let i = 0; i < e.length; i++) if (isDown(i)) bars.push(i);
  const barE = bars.map((bi) => { let s = 0, n = 0; for (let j = bi; j < Math.min(e.length, bi + 4); j++) { s += e[j]; n++; } return n ? s / n : 0; });
  // Every bar gets a "change" score; the biggest changes win, at least four bars apart.
  const cand = [];
  for (let k = 2; k < bars.length - 1; k++) {
    const before = (barE[k - 2] + barE[k - 1]) / 2, after = (barE[k] + (barE[k + 1] ?? barE[k])) / 2, d = after - before;
    if (Math.abs(d) > 0.16) cand.push({ k, beat: bars[k], t: b.times[bars[k]], rise: d });
  }
  const bounds = [];
  for (const c of cand.sort((x, y) => Math.abs(y.rise) - Math.abs(x.rise))) if (bounds.every((x) => Math.abs(x.k - c.k) >= 4)) bounds.push(c);
  bounds.sort((x, y) => x.t - y.t);
  const drop = bounds.filter((x) => x.rise > 0.2).sort((x, y) => y.rise - x.rise)[0] || null;
  const start = b.times[Math.max(0, b.energy.findIndex((x) => x > top * 0.04))] || 0;     // where the sound really starts
  const r = { ...b, e, isDown, bars, bounds, drop, start };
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
    const cols = new Float32Array(W); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) cols[x] += gray[y * W + x] / H;
    return { luma: L, sat: Sat / (W * H), contrast: Math.sqrt(var2 / gray.length), sharp: sharp / ((W - 2) * (H - 2)), gray, hist, cols };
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
      let motion = 0, change = 0, pan = 0;
      if (prev) {
        for (let i = 0; i < s.gray.length; i++) motion += Math.abs(s.gray[i] - prev.gray[i]); motion /= s.gray.length; for (let i = 0; i < 48; i++) change += Math.abs(s.hist[i] - prev.hist[i]); change /= 6;
        // Which way the picture slides: the shift that best lines up this frame's column profile with the last one.
        let bestErr = Infinity; for (let d = -8; d <= 8; d++) { let err = 0, n = 0; for (let x = 8; x < W - 8; x++) { err += Math.abs(s.cols[x] - prev.cols[x - d]); n++; } err /= n; if (err < bestErr - 1e-5) { bestErr = err; pan = d / W; } }
      }
      samples.push({ t, luma: s.luma, sat: s.sat, contrast: s.contrast, sharp: s.sharp, motion, change, pan }); prev = s;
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
  for (const s of res.samples) { delete s.gray; delete s.hist; delete s.cols; }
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


// ---------- 5. auto montage: a director that reads the song and the footage ----------
/*
 * 1. The song: tempo, bars, how loud every beat is, the sections and the drop. If the song is longer than the
 *    edit, it takes the best stretch (the one with the drop, starting on a bar).
 * 2. The footage: every video is split into its shots; each shot gets a quality score (sharp, well lit, not
 *    frozen), how much it moves, which way the camera pans, and its colours.
 * 3. The rhythm follows the song: soft parts hold a shot for a bar or two, loud parts cut on every beat,
 *    every cut lands on a beat, and the sections and the drop always get a cut.
 * 4. Each moment gets the shot that suits it: calm shots for soft parts, moving shots for loud parts, a different
 *    shot (and a different file when there is one) from the one before, moving forward through each file,
 *    never using the same part twice while there is fresh footage.
 * 5. Each shot is treated: slow motion for action in soft parts, faster calm shots in loud parts, a punch-in
 *    on downbeats, a slow push on long shots, pans that follow the camera, and a blurred background when the
 *    footage does not fit the frame.
 * 6. Transitions only where an editor would put them: hard cuts on the beat, a bigger move when the section
 *    changes, a flash and shake on the drop, and a fade out at the end. One look for the whole edit, with each
 *    clip's brightness evened out first.
 */
const STYLE = {
  energetic: { look: 'punch', hi: 1, mid: 2, lo: 4, every: 4, trDur: 0.22, title: 'pop' },
  smooth: { look: 'warm', hi: 2, mid: 4, lo: 8, every: 2, trDur: 0.6, title: 'fade' },
  cinematic: { look: 'cinema', hi: 2, mid: 4, lo: 8, every: 99, trDur: 0.9, title: 'zoomBlur' },
  vlog: { look: 'vivid', hi: 2, mid: 2, lo: 4, every: 3, trDur: 0.35, title: 'bounce' },
};
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

/** Splits one file into shots with their character. Photos are one calm shot. */
function shotsOf(m, info) {
  if (m.kind === 'image') { const s = info.samples[0]; return [{ m, a: 0, b: Infinity, photo: true, motion: 0, quality: 0.6 + Math.min(0.3, s.sharp * 3), luma: s.luma, sat: s.sat, pan: 0 }]; }
  const marks = [0, ...info.cuts, m.dur], out = [];
  for (let i = 0; i < marks.length - 1; i++) {
    const a = marks[i] + 0.2, b = marks[i + 1] - 0.2; if (b - a < 0.6) continue;
    const ss = info.samples.filter((x) => x.t >= a && x.t <= b); if (!ss.length) continue;
    const frozen = ss.filter((x) => x.motion < 0.0025).length / ss.length, dark = mean(ss.map((x) => x.luma)) < 0.12;
    const quality = clamp(Math.min(1, mean(ss.map((x) => x.sharp)) * 7) * 0.45 + (1 - Math.abs(mean(ss.map((x) => x.luma)) - 0.5) * 1.6) * 0.3 + (1 - frozen) * 0.25 - (dark ? 0.4 : 0), 0, 1);
    out.push({ m, a, b, samples: ss, motion: mean(ss.map((x) => x.motion)), quality, luma: mean(ss.map((x) => x.luma)), sat: mean(ss.map((x) => x.sat)), pan: mean(ss.map((x) => x.pan || 0)) });
  }
  if (!out.length) out.push({ m, a: 0.1, b: Math.max(0.6, m.dur - 0.1), samples: info.samples, motion: mean(info.samples.map((x) => x.motion)), quality: 0.4, luma: 0.5, sat: 0.3, pan: 0 });
  return out;
}
/** The liveliest unused stretch of `len` seconds inside a shot. */
function placeIn(shot, len, used) {
  const top = Math.min(shot.b, shot.m.dur - 0.05) - len; if (top < shot.a) return null;
  let best = null, bv = -1e9;
  for (let t = shot.a; t <= top + 1e-6; t += 0.1) {
    const clash = used.some(([x, y]) => t < y && t + len > x); if (clash) continue;
    const ss = shot.samples.filter((x) => x.t >= t && x.t <= t + len), v = ss.length ? mean(ss.map((x) => x.motion * 6 + x.sharp * 3 - (x.change > 0.32 ? 1 : 0))) : 0;
    if (v > bv) { bv = v; best = t; }
  }
  return best;
}
const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export async function autoMontage({ ids, musicId = null, length = 0, style = 'energetic', keepSound = false, title = '', onStatus = () => {}, onProgress = () => {}, signal } = {}) {
  const p = S.project, st = STYLE[style] || STYLE.energetic;
  const vis = ids.map((id) => S.media.get(id)).filter((m) => m && (m.kind === 'video' || m.kind === 'image') && !m.missing);
  if (!vis.length) throw new Error('Choose at least one video or photo');
  const music = musicId ? S.media.get(musicId) : null;
  if (p.auto) { const f = vis.find((m) => m.w); if (f) { const k = Math.min(1, 3840 / Math.max(f.w, f.h)), ev = (n) => Math.max(2, Math.round(n * k / 2) * 2); p.w = ev(f.w); p.h = ev(f.h); p.auto = false; emit('resize'); } }

  // ---- 1. footage ----
  const pool = [];
  for (let i = 0; i < vis.length; i++) {
    check(signal); const m = vis[i]; onStatus('Watching the clips…');
    const info = await look(m, m.kind === 'video' ? Math.max(0.2, m.dur / 300) : 0.25, (k) => onProgress(0.03 + 0.55 * (i + k) / vis.length), signal);
    pool.push(...shotsOf(m, info));
  }
  // Movement ranked across all shots, so "a lot of movement" means a lot for this footage.
  const byMotion = [...pool].sort((a, b) => a.motion - b.motion); byMotion.forEach((s, i) => { s.mv = pool.length > 1 ? i / (pool.length - 1) : 0.5; if (s.photo) s.mv = 0.1; });
  const fresh = pool.reduce((a, s) => a + (s.photo ? 3 : s.b - s.a), 0);

  // ---- 2. the song and the cut points ----
  onStatus('Listening to the music…'); onProgress(0.6);
  const map = music ? await musicMap(music) : null; check(signal);
  let T = length || clamp(fresh * 1.3, 10, 60), from = 0, slots = [];
  if (map) {
    T = Math.min(T, map.dur - map.start);
    // Best stretch of the song: starts on a bar, holds the drop in its first half, loud on average.
    const cands = map.bars.map((bi) => map.times[bi]).filter((t) => t >= map.start - 0.05 && t + T <= map.dur + 0.05);
    let bv = -1e9; from = cands[0] ?? map.start;
    for (const t0 of cands) {
      const inside = map.times.map((t, i) => [t, map.e[i]]).filter(([t]) => t >= t0 && t < t0 + T), avg = mean(inside.map((x) => x[1]));
      const d = map.drop && map.drop.t > t0 + T * 0.2 && map.drop.t < t0 + T * 0.55 ? 0.5 : 0, first = Math.abs(t0 - map.start) < 0.1 ? 0.15 : 0, late = -0.25 * (t0 - map.start) / Math.max(1, map.dur);
      if (avg * 0.6 + d + first + late > bv) { bv = avg * 0.6 + d + first + late; from = t0; }
    }
    const bset = new Set(map.bounds.map((x) => x.beat)), dropBeat = map.drop?.beat;
    let i0 = map.times.findIndex((t) => t >= from - 0.02), last = i0;
    for (let i = i0 + 1; i < map.times.length && map.times[i] < from + T; i++) {
      const e = map.e[last], n = i - last, toDrop = map.drop ? map.drop.t - map.times[last] : 99;
      let step = e > 0.66 ? st.hi : e > 0.36 ? st.mid : st.lo;
      if (toDrop > 0 && toDrop <= map.period * 8.05) step = Math.max(1, Math.floor(step / (toDrop <= map.period * 4.05 ? 4 : 2)));   // the build: cuts speed up into the drop
      const forced = bset.has(i) || i === dropBeat, aligned = step >= 4 ? map.isDown(i) : (step >= 2 ? n % 2 === 0 || map.isDown(i) : true);
      if ((n >= step && aligned) || (forced && n >= 1)) { slots.push({ a: map.times[last] - from, b: map.times[i] - from, e, beat: last, down: map.isDown(last), bound: bset.has(last), drop: last === dropBeat }); last = i; }
    }
    if (from + T > map.times[last]) slots.push({ a: map.times[last] - from, b: T, e: map.e[last], beat: last, down: map.isDown(last), bound: bset.has(last), drop: last === dropBeat });
  } else {
    const step = { energetic: 1.2, smooth: 2.6, cinematic: 3.4, vlog: 1.8 }[style];
    for (let t = 0; t < T - 0.4; t += step) slots.push({ a: t, b: Math.min(T, t + step), e: 0.5, down: true });
  }
  slots = slots.filter((x) => x.b - x.a > 0.3);
  if (!slots.length) throw new Error('The song is too short for an edit');
  T = slots[slots.length - 1].b;

  // ---- 3. choose a shot for every moment ----
  onStatus('Choosing the shots…'); onProgress(0.7);
  const used = new Map(), lastAt = new Map(), picks = [];
  let prev = null, prev2 = null;
  for (const sl of slots) {
    const len = sl.b - sl.a; let best = null, bv = -1e9;
    for (const s of pool) {
      const u = used.get(s) || [], room = s.photo ? Infinity : s.b - s.a, usedLen = u.reduce((x, [a, b]) => x + b - a, 0);
      if (s.photo && u.length >= 2) continue;
      let speed = 1;
      if (!s.photo && sl.e < 0.36 && s.mv > 0.6 && style !== 'energetic' && room >= len * 0.6) speed = 0.6;       // action in a soft part: slow motion
      else if (!s.photo && sl.e > 0.66 && s.mv < 0.3) speed = 1.5;                                               // calm shot in a loud part: faster
      const need = len * speed;
      const fits = s.photo || room - usedLen >= need * 0.9;
      let v = s.quality * 0.9 + (1 - Math.abs(s.mv - sl.e)) * 1.1;
      if (!fits) v -= 1.2;
      // Like an editor: stay with one file for a phrase (jump cuts forward in time), change file on the bar.
      const many = pool.some((x) => x.m !== s.m);
      if (s === prev) v -= (s.photo ? 2 : 0.5);
      if (prev && many) v += sl.down ? (s.m !== prev.m ? 0.4 : -0.25) : (s.m === prev.m ? 0.3 : -0.1);
      if (prev2 && s === prev2) v -= 0.6;
      if (prev && Math.abs(s.luma - prev.luma) < 0.04 && Math.abs(s.sat - prev.sat) < 0.04) v -= 0.15;   // two shots that look alike back to back
      if (!s.photo) v += (s.a >= (lastAt.get(s.m) ?? -1) ? 0.25 : -0.15);                                     // keep the story moving forward
      v -= usedLen / Math.max(1, room) * 1.4;
      if (!s.photo && usedLen >= room * 0.95) v -= 0.8;                                                  // used up
      if (sl.drop) v += s.mv * 0.8;                                                                            // the drop gets the most action
      if (sl === slots[0]) v += (1 - s.mv) * 0.3 + s.quality * 0.3;                                            // open on a clean, steady shot
      if (v > bv) { bv = v; best = { s, speed, need }; }
    }
    const { s, speed, need } = best;
    let off = 0, sp = speed;
    if (!s.photo) {
      const u = used.get(s) || []; used.set(s, u);
      let at = placeIn(s, Math.min(need, s.b - s.a), u);
      if (at == null) {                       // nothing fresh left in this shot: the stretch farthest from what was already used
        const L2 = Math.min(need, s.b - s.a), top = Math.max(s.a, Math.min(s.b, s.m.dur - 0.05) - L2); let far = -1;
        for (let t2 = s.a; t2 <= top + 1e-6; t2 += 0.1) { const d = Math.min(...u.map(([x, y]) => Math.abs(t2 + L2 / 2 - (x + y) / 2))); if (d > far) { far = d; at = t2; } }
        at ??= s.a;
      }
      const take = Math.min(need, s.b - at); sp = take / len; off = at; u.push([at, at + take]); lastAt.set(s.m, at + take);
    } else used.set(s, [...(used.get(s) || []), [0, 1]]);
    picks.push({ sl, s, off, sp }); prev2 = prev; prev = s;
  }

  // ---- 4. build the timeline ----
  onStatus('Editing…'); onProgress(0.8);
  const pa = p.w / p.h, main = { id: uid(), kind: 'video', clips: [] };
  picks.forEach(({ sl, s, off, sp }, i) => {
    const m = s.m, len = sl.b - sl.a, ma = (m.w || 16) / (m.h || 9), mismatch = ma / pa > 1.3 || pa / ma > 1.3, fill = fillScale(m, p);
    const c = { ...structuredClone(CLIP_DEFAULTS), id: uid(), type: m.kind, mid: m.id, name: m.name, start: sl.a, dur: len, off, speed: m.kind === 'video' ? +sp.toFixed(3) : 1, preset: st.look };
    c.br = Math.round(clamp(100 * Math.pow(0.5 / Math.max(0.08, s.luma), 0.45), 85, 135));                    // even out brightness first
    c.sat = Math.round(clamp(100 * Math.pow(0.36 / Math.max(0.06, s.sat), 0.35), 90, 130));
    c.muted = !keepSound; c.vol = keepSound && music ? 0.25 : 1;
    // Framing: calm footage that does not fit the frame sits on a blurred copy of itself; moving footage fills the frame and follows the pan.
    let base = 1, x0 = 0, x1 = 0;
    if (mismatch && (s.mv < 0.5 || s.photo)) { c.bgBlur = true; base = 1; }
    else if (mismatch) { base = fill; const room = (base - 1) / base / 2 * 0.9, dir = Math.sign(s.pan) || (i % 2 ? 1 : -1); x0 = room * dir * 0.6; x1 = -room * dir * 0.6; }
    else base = fill;
    const kf = [];
    if (sl.e > 0.66 && sl.down && len < 2.5) {                                                               // punch-in on a loud downbeat
      kf.push({ t: 0, x: x0, y: 0, scale: base * 1.12, rot: 0, op: 1 }, { t: Math.min(0.28, len * 0.5), x: x0 + (x1 - x0) * 0.1, y: 0, scale: base, rot: 0, op: 1 }, { t: len, x: x1, y: 0, scale: base * 1.02, rot: 0, op: 1 });
    } else if (s.photo || len > 1.8) {                                                                        // slow push on long and still shots
      const zin = i % 3 !== 2, dir = i % 2 ? 1 : -1;
      kf.push({ t: 0, x: x0, y: 0, scale: base * (zin ? 1 : 1.1), rot: 0, op: 1 }, { t: len, x: x1 || 0.02 * dir, y: s.photo ? -0.01 : 0, scale: base * (zin ? 1.1 : 1), rot: 0, op: 1 });
    } else if (x0 || x1) kf.push({ t: 0, x: x0, y: 0, scale: base, rot: 0, op: 1 }, { t: len, x: x1, y: 0, scale: base, rot: 0, op: 1 });
    c.scale = base; c.x = 0; c.kf = kf;
    // Transitions only where an editor would put one.
    const prevPick = picks[i - 1];
    if (i === 0) c.tr = 'none';
    else if (sl.drop) c.tr = 'none';                                                                          // the drop is a hard cut
    else if (sl.bound) {
      const up = sl.e > (prevPick?.sl.e ?? 0), pan = prevPick?.s.pan || 0;
      c.tr = style === 'cinematic' ? 'dipBlack' : style === 'smooth' ? (up ? 'lightLeak' : 'fade') : up ? (Math.abs(pan) > 0.01 ? (pan > 0 ? 'whipR' : 'whipL') : 'zoomBlur') : 'dipBlack';
      c.trDur = +Math.min(st.trDur * 1.4, len * 0.45).toFixed(2);
    } else if (i % st.every === 0) {
      const pan = prevPick?.s.pan || 0;
      const spice = ['zoomBlur', 'flash', 'glitch', 'zoomIn'][Math.floor(i / st.every) % 4];
      c.tr = style === 'smooth' ? 'fade' : style === 'vlog' ? (pan > 0 ? 'slideR' : 'slideL') : (Math.abs(pan) > 0.01 ? (pan > 0 ? 'whipR' : 'whipL') : spice);
      c.trDur = +Math.min(st.trDur, len * 0.4).toFixed(2);
    } else c.tr = 'none';
    if (i === picks.length - 1) { c.anOut = 'fade'; c.anOutDur = Math.min(0.8, len * 0.5); }
    main.clips.push(c);
  });
  p.tracks = [main];
  if (music) {
    const au = addTrack('audio');
    au.clips.push({ ...structuredClone(CLIP_DEFAULTS), id: uid(), type: 'audio', mid: music.id, name: music.name, start: 0, off: from, dur: Math.min(T, music.dur - from), aIn: from > 0.5 ? 0.15 : 0, aOut: Math.min(1.8, T / 6) });
  }
  // ---- 5. effects that follow the song ----
  const fxTrack = () => p.tracks.find((t) => t.kind === 'fx') || addTrack('fx');
  const fx = (name, start, dur, amount = 0.6, track = fxTrack()) => {
    start = Math.max(0, start);
    if (track.clips.some((c) => start < c.start + c.dur && start + dur > c.start)) track = p.tracks.find((t) => t.kind === 'fx' && !t.clips.some((c) => start < c.start + c.dur && start + dur > c.start)) || addTrack('fx');
    track.clips.push({ id: uid(), type: 'fx', fx: name, amount, color: '#e3192b', start, dur });
  };
  const dropSlot = slots.find((x) => x.drop);
  if (dropSlot && style !== 'smooth') { fx('flash', dropSlot.a - 0.02, 0.28, 0.7); fx('shake', dropSlot.a, Math.min(0.6, dropSlot.b - dropSlot.a), 0.5, addTrack('fx')); }
  if (dropSlot && style === 'energetic' && dropSlot.a > 2) { const tr2 = addTrack('fx'); fx('zoomPulse', Math.max(0, dropSlot.a - 1.8), 1.75, 0.35, tr2); }
  if (style === 'cinematic') { fx('letterbox', 0, T, 0.8); fx('grain', 0, T, 0.3, addTrack('fx')); }
  if (style === 'smooth') { fx('vignette', 0, T, 0.4); for (const sl of slots.filter((x) => x.bound)) fx('lightLeak', sl.a - 0.2, 0.9, 0.55, addTrack('fx')); }
  if (style === 'energetic' && map) { const loud = slots.filter((x) => x.e > 0.8 && x.down && !x.drop).slice(0, 3); for (const sl of loud) fx('rgb', sl.a, 0.22, 0.6, p.tracks.find((t) => t.kind === 'fx' && !t.clips.some((c) => c.start < sl.a + 0.3 && c.start + c.dur > sl.a)) || addTrack('fx')); }
  // ---- 6. title on the first downbeat ----
  if (title.trim()) {
    const tt = addTrack('text'), at = slots.find((x) => x.down && x.a >= 0.2)?.a ?? 0.2, dur = Math.min(Math.max(2, (map?.period || 0.5) * 8), T * 0.45);
    const look2 = { pop: { size: 0.1, strokeW: 8, stroke: '#000000', color: '#ffffff', anIn: 'pop', anInDur: 0.45, anOut: 'zoomBlur' }, fade: { size: 0.08, bold: false, shadow: 0.6, anIn: 'wordPop', anInDur: 1.2, anOut: 'fade' },
      zoomBlur: { size: 0.075, color: '#f3e6c8', font: 'Georgia', bold: false, shadow: 0.6, anIn: 'zoomBlur', anInDur: 1.1, anOut: 'fade', anOutDur: 0.8 }, bounce: { size: 0.1, strokeW: 7, stroke: '#e3192b', color: '#ffffff', anIn: 'bounce', anInDur: 0.8, anOut: 'zoomOut' } }[st.title];
    tt.clips.push({ ...structuredClone(CLIP_DEFAULTS), ...TEXT_DEFAULTS, id: uid(), type: 'text', text: title.trim(), start: at, dur, shadow: 0.5, anOutDur: 0.4, ...look2 });
  }
  S.sel = null; commit(); onProgress(1);
  const usedFiles = new Set(picks.map((x) => x.s.m.id)).size, usedShots = new Set(picks.map((x) => x.s)).size;
  return {
    clips: main.clips.length, seconds: T, bpm: map?.bpm || null, shots: usedShots, files: usedFiles, sections: map ? map.bounds.filter((x) => x.t >= from && x.t < from + T).length + 1 : 1,
    drop: dropSlot ? dropSlot.a : null, from, songPart: map ? `${fmt(from)}–${fmt(from + T)}` : null, short: !length ? false : T < length - 0.5,
  };
}

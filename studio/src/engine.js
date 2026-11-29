// IBRA STUDIO — compositing and playback. The same draw code feeds the preview and the export.
import { S, clamp, emit, projectDur } from './store.js';

export const PRESETS = {
  none: '', vivid: 'saturate(1.45) contrast(1.1)', warm: 'sepia(.28) saturate(1.3) hue-rotate(-8deg)',
  cool: 'saturate(1.1) hue-rotate(14deg) brightness(1.03)', mono: 'grayscale(1) contrast(1.15)',
  noir: 'grayscale(1) contrast(1.5) brightness(.92)', vintage: 'sepia(.55) contrast(.92) brightness(1.06) saturate(.85)',
  fade: 'contrast(.82) brightness(1.1) saturate(.8)', drama: 'contrast(1.4) saturate(1.15) brightness(.94)',
  gold: 'sepia(.4) saturate(1.7) contrast(1.06) hue-rotate(-12deg)', night: 'brightness(.8) contrast(1.25) hue-rotate(190deg) saturate(.7)',
  dream: 'brightness(1.1) saturate(1.3) blur(.6px)', teal: 'hue-rotate(-18deg) saturate(1.35) contrast(1.08)',
  rose: 'sepia(.25) hue-rotate(-28deg) saturate(1.5)', cinema: 'contrast(1.22) saturate(.88) brightness(.96) sepia(.12)',
  film: 'contrast(1.12) saturate(.82) sepia(.18) brightness(1.02)', summer: 'saturate(1.35) brightness(1.08) hue-rotate(-6deg) contrast(1.04)',
  moody: 'contrast(1.25) saturate(.7) brightness(.88) hue-rotate(8deg)', pastel: 'contrast(.86) saturate(.75) brightness(1.14)',
  punch: 'contrast(1.35) saturate(1.5)', bwhigh: 'grayscale(1) contrast(1.9) brightness(1.05)',
};
export const TRANSITIONS = ['none', 'fade', 'slideL', 'slideR', 'slideU', 'slideD', 'zoomIn', 'zoomOut', 'wipeL', 'wipeR', 'wipeU', 'wipeD', 'circle', 'spin', 'blur', 'flash',
  'whipL', 'whipR', 'zoomBlur', 'glitch', 'dipBlack', 'dipWhite', 'pixelate', 'rotate', 'lightLeak'];
export const ANIMS_IN = ['none', 'fade', 'slideL', 'slideR', 'slideU', 'slideD', 'zoomIn', 'zoomOut', 'pop', 'bounce', 'spin', 'blur', 'zoomBlur', 'glitch', 'flicker', 'typewriter', 'wordPop'];
export const ANIMS_OUT = ['none', 'fade', 'slideL', 'slideR', 'slideU', 'slideD', 'zoomIn', 'zoomOut', 'spin', 'blur', 'zoomBlur', 'glitch'];
export const FX = ['vignette', 'letterbox', 'flash', 'grain', 'glitch', 'shake', 'zoomPulse', 'blur', 'tint', 'rgb', 'strobe', 'old',
  'lightLeak', 'bokeh', 'snow', 'rain', 'sparkle', 'mirror', 'split4', 'pixelate'];
export const KF_PROPS = ['x', 'y', 'scale', 'rot', 'op'];

const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
const outBack = (k) => 1 + 2.70158 * Math.pow(k - 1, 3) + 1.70158 * Math.pow(k - 1, 2);
const outBounce = (k) => { const n = 7.5625, d = 2.75; if (k < 1 / d) return n * k * k; if (k < 2 / d) return n * (k -= 1.5 / d) * k + 0.75; if (k < 2.5 / d) return n * (k -= 2.25 / d) * k + 0.9375; return n * (k -= 2.625 / d) * k + 0.984375; };
const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
export const canFilter = (() => { try { return 'filter' in document.createElement('canvas').getContext('2d'); } catch { return false; } })();

/** Clip properties at a moment (seconds from the clip's start), with keyframes applied. */
export function propsAt(c, local) {
  const P = { x: c.x, y: c.y, scale: c.scale, rot: c.rot, op: c.op };
  const kf = c.kf;
  if (kf && kf.length) {
    let a = kf[0], b = kf[kf.length - 1];
    if (local <= a.t) Object.assign(P, pick(a));
    else if (local >= b.t) Object.assign(P, pick(b));
    else {
      for (let i = 0; i < kf.length - 1; i++) if (local >= kf[i].t && local <= kf[i + 1].t) { a = kf[i]; b = kf[i + 1]; break; }
      const k = ease((local - a.t) / Math.max(1e-6, b.t - a.t));
      for (const p of KF_PROPS) P[p] = a[p] + (b[p] - a[p]) * k;
    }
  }
  return P;
}
const pick = (k) => ({ x: k.x, y: k.y, scale: k.scale, rot: k.rot, op: k.op });

/** How an in/out animation or a transition changes a layer. k runs 0 → 1 (1 = fully shown). */
function animate(P, type, k, extra) {
  const e = ease(clamp(k, 0, 1)), r = 1 - e;
  switch (type) {
    case 'fade': P.op *= e; break;
    case 'slideL': P.x += r * 1.1; break;
    case 'slideR': P.x -= r * 1.1; break;
    case 'slideU': P.y += r * 1.1; break;
    case 'slideD': P.y -= r * 1.1; break;
    case 'zoomIn': P.scale *= 0.3 + 0.7 * e; P.op *= e; break;
    case 'zoomOut': P.scale *= 1 + r * 1.2; P.op *= e; break;
    case 'pop': P.scale *= Math.max(0.01, outBack(clamp(k, 0, 1))); P.op *= Math.min(1, k * 3); break;
    case 'spin': P.rot += r * 180; P.scale *= 0.2 + 0.8 * e; P.op *= e; break;
    case 'blur': extra.blur = r * 22; P.op *= e; break;
    case 'flash': extra.flash = r; P.op *= Math.min(1, k * 2.5); break;
    case 'wipeL': case 'wipeR': case 'wipeU': case 'wipeD': case 'circle': extra.wipe = type; extra.wipeK = e; break;
    case 'typewriter': extra.type = clamp(k, 0, 1); break;
    case 'wordPop': extra.words = clamp(k, 0, 1); break;
    case 'bounce': P.y -= (1 - outBounce(clamp(k, 0, 1))) * 0.35; P.op *= Math.min(1, k * 4); break;
    case 'flicker': P.op *= k > 0.85 ? 1 : (hash(Math.floor(k * 22)) > 0.45 ? 1 : 0.08); break;
    case 'whipL': P.x += r * 1.1; extra.blur = r * 40; break;
    case 'whipR': P.x -= r * 1.1; extra.blur = r * 40; break;
    case 'zoomBlur': P.scale *= 1 + r * 0.7; extra.blur = r * 30; P.op *= Math.min(1, k * 2.2); break;
    case 'glitch': extra.glitch = r; P.x += (hash(Math.floor(k * 30)) - 0.5) * 0.12 * r; P.op *= Math.min(1, k * 3); break;
    case 'dipBlack': case 'dipWhite': extra.cover = { color: type === 'dipBlack' ? '#000' : '#fff', a: 1 - Math.abs(2 * k - 1) }; if (k < 0.5) P.op = 0; break;
    case 'pixelate': extra.pix = r; P.op *= Math.min(1, k * 3); break;
    case 'rotate': P.rot += r * 90; P.scale *= 0.6 + 0.4 * e; P.op *= e; break;
    case 'lightLeak': extra.leak = Math.sin(clamp(k, 0, 1) * Math.PI); P.op *= Math.min(1, k * 2); break;
  }
}

/** What is on screen at time t: visual layers bottom → top, plus effects and audio. */
export function layersAt(t, p = S.project) {
  const vis = [], fx = [], aud = [];
  for (let i = p.tracks.length - 1; i >= 0; i--) {
    const tr = p.tracks[i];
    for (const c of tr.clips) {
      const end = c.start + c.dur, inside = t >= c.start - 1e-6 && t < end - 1e-6;
      if (tr.kind === 'fx') { if (inside && !tr.hide) fx.push({ clip: c, local: t - c.start }); continue; }
      if (tr.kind === 'audio') { if (inside) aud.push({ clip: c, track: tr, local: t - c.start }); continue; }
      if (tr.hide) { if (inside && c.type === 'video') aud.push({ clip: c, track: tr, local: t - c.start, silentPicture: true }); continue; }
      if (inside) {
        vis.push({ clip: c, track: tr, local: t - c.start, rank: tr.kind === 'text' ? 1 : 0 });
        if (c.type === 'video') aud.push({ clip: c, track: tr, local: t - c.start });
      } else if (c.tr && c.tr !== 'none') { /* handled by the incoming clip below */ }
    }
    // A clip with a transition keeps the previous clip's last frame under it while it comes in.
    if (tr.kind === 'video' && !tr.hide) for (const c of tr.clips) {
      if (!c.tr || c.tr === 'none') continue;
      const d = Math.min(c.trDur, c.dur);
      if (t >= c.start && t < c.start + d) {
        const prev = tr.clips.find((o) => o !== c && Math.abs(o.start + o.dur - c.start) < 0.05);
        if (prev) vis.push({ clip: prev, track: tr, local: prev.dur - 1 / p.fps, held: true, rank: -1, before: c.id });
      }
    }
  }
  // Stable order: within a track the held frame sits under the incoming clip; text above pictures.
  const order = new Map(p.tracks.map((tr, i) => [tr.id, p.tracks.length - i]));
  vis.sort((a, b) => (a.rank > 0) - (b.rank > 0) || order.get(a.track.id) - order.get(b.track.id) || (b.held ? 1 : 0) - (a.held ? 1 : 0));
  return { vis, fx, aud };
}

export const sourceTime = (c, local) => (c.freeze ? c.off : c.off + local * (c.speed || 1));

function filterOf(c, extraBlur = 0) {
  if (!canFilter) return 'none';
  let f = PRESETS[c.preset] || '';
  if (c.br !== 100) f += ` brightness(${c.br / 100})`;
  if (c.ct !== 100) f += ` contrast(${c.ct / 100})`;
  if (c.sat !== 100) f += ` saturate(${c.sat / 100})`;
  if (c.hue) f += ` hue-rotate(${c.hue}deg)`;
  if (c.sepia) f += ` sepia(${c.sepia / 100})`;
  if (c.gray) f += ` grayscale(${c.gray / 100})`;
  if (c.inv) f += ` invert(${c.inv / 100})`;
  const b = (c.blur || 0) + extraBlur;
  if (b > 0.05) f += ` blur(${b}px)`;
  return f.trim() || 'none';
}

const RTL = /[֐-ࣿיִ-ﻼ]/;
function textLines(g, c, W, H) {
  const size = Math.max(4, c.size * H);
  g.font = `${c.italic ? 'italic ' : ''}${c.bold ? '700 ' : '400 '}${size}px "${c.font}", Tahoma, "Segoe UI", Arial, sans-serif`;
  const maxW = W * 0.92, out = [];
  for (const para of String(c.text ?? '').split('\n')) {
    const words = para.split(' '); let line = '';
    for (const w of words) {
      const tryLine = line ? line + ' ' + w : w;
      if (line && g.measureText(tryLine).width > maxW) { out.push(line); line = w; } else line = tryLine;
    }
    out.push(line);
  }
  return { lines: out, size };
}

/** Size of a clip's picture on the canvas before scaling. */
export function baseSize(c, W, H, g) {
  if (c.type === 'text' || c.type === 'sticker') {
    const { lines, size } = textLines(g, c, W, H);
    const w = Math.max(...lines.map((l) => g.measureText(l).width), size * 0.5);
    return { w: w + size * 0.6, h: lines.length * size * c.lineH + size * 0.35, lines, size };
  }
  const m = S.media.get(c.mid), mw = (m?.w || 16) * (1 - c.cropL - c.cropR), mh = (m?.h || 9) * (1 - c.cropT - c.cropB);
  const k = Math.min(W / mw, H / mh);
  return { w: mw * k, h: mh * k };
}

function drawLayer(g, L, W, H, frameOf, t) {
  const c = L.clip, P = propsAt(c, L.local), X = {};
  if (!L.held) {
    if (c.tr && c.tr !== 'none' && L.local < Math.min(c.trDur, c.dur)) animate(P, c.tr, L.local / Math.min(c.trDur, c.dur), X);
    if (c.anIn !== 'none' && L.local < c.anInDur) animate(P, c.anIn, L.local / c.anInDur, X);
    const left = c.dur - L.local;
    if (c.anOut !== 'none' && left < c.anOutDur) animate(P, c.anOut, left / c.anOutDur, X);
  }
  if (P.op <= 0.002) return;
  const B = baseSize(c, W, H, g);
  if (c.bgBlur && (c.type === 'video' || c.type === 'image')) blurredBackground(g, c, frameOf(L), W, H, P.op);
  g.save();
  g.translate(W / 2 + P.x * W, H / 2 + P.y * H);
  if (P.rot) g.rotate(P.rot * Math.PI / 180);
  g.scale(P.scale * (c.flipH ? -1 : 1), P.scale * (c.flipV ? -1 : 1));
  g.globalAlpha = clamp(P.op, 0, 1);
  g.globalCompositeOperation = c.blend || 'source-over';
  if (canFilter) g.filter = filterOf(c, X.blur || 0);
  const w = B.w, h = B.h;
  if (X.wipe) {
    const k = X.wipeK; g.beginPath();
    if (X.wipe === 'wipeL') g.rect(w / 2 - w * k, -h / 2, w * k, h);
    else if (X.wipe === 'wipeR') g.rect(-w / 2, -h / 2, w * k, h);
    else if (X.wipe === 'wipeU') g.rect(-w / 2, h / 2 - h * k, w, h * k);
    else if (X.wipe === 'wipeD') g.rect(-w / 2, -h / 2, w, h * k);
    else g.arc(0, 0, Math.hypot(w, h) / 2 * k, 0, 7);
    g.clip();
  }
  if (c.type === 'text' || c.type === 'sticker') drawText(g, c, B, X, L.local);
  else {
    if (c.mask === 'circle') { g.beginPath(); g.ellipse(0, 0, w / 2, h / 2, 0, 0, 7); g.clip(); }
    else if (c.mask === 'square') { const s = Math.min(w, h); g.beginPath(); g.rect(-s / 2, -s / 2, s, s); g.clip(); }
    else if (c.mask === 'heart') { heart(g, Math.min(w, h)); g.clip(); }
    else if (c.mask === 'star') { star(g, Math.min(w, h) / 2); g.clip(); }
    else if (c.radius > 0) { g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h, Math.min(w, h) * c.radius / 200); g.clip(); }
    const src = frameOf(L);
    if (src) {
      const sw = src.videoWidth || src.naturalWidth || src.width, sh = src.videoHeight || src.naturalHeight || src.height;
      if (sw && sh) {
        const sx = sw * c.cropL, sy = sh * c.cropT, cw = sw * (1 - c.cropL - c.cropR), ch = sh * (1 - c.cropT - c.cropB);
        try {
          if (X.pix > 0.02) {        // pixelate: draw tiny, then blow up without smoothing
            const n = Math.max(4, Math.round(w / (2 + X.pix * 60))), m2 = Math.max(4, Math.round(n * h / w)), tc = tiny(n, m2);
            tc.getContext('2d').drawImage(src, sx, sy, cw, ch, 0, 0, n, m2);
            const sm = g.imageSmoothingEnabled; g.imageSmoothingEnabled = false; g.drawImage(tc, 0, 0, n, m2, -w / 2, -h / 2, w, h); g.imageSmoothingEnabled = sm;
          } else g.drawImage(src, sx, sy, cw, ch, -w / 2, -h / 2, w, h);
          if (X.glitch > 0.05) {     // glitch: coloured ghosts and torn slices
            const a = g.globalAlpha; g.globalCompositeOperation = 'lighter'; g.globalAlpha = a * X.glitch * 0.45;
            g.drawImage(src, sx, sy, cw, ch, -w / 2 + w * 0.03 * X.glitch, -h / 2, w, h); g.drawImage(src, sx, sy, cw, ch, -w / 2 - w * 0.03 * X.glitch, -h / 2, w, h);
            g.globalCompositeOperation = c.blend || 'source-over'; g.globalAlpha = a;
            for (let i = 0; i < 5; i++) { const y = hash(i + Math.floor(X.glitch * 40)) * ch, hh = ch * 0.05, dx = (hash(i * 7 + Math.floor(X.glitch * 40)) - 0.5) * w * 0.25 * X.glitch; g.drawImage(src, sx, sy + y, cw, hh, -w / 2 + dx, -h / 2 + y / ch * h, w, hh / ch * h); }
          }
        } catch { /* frame not ready */ }
      }
    } else { g.fillStyle = '#16181d'; g.fillRect(-w / 2, -h / 2, w, h); }
  }
  if (X.flash) { g.filter = 'none'; g.globalCompositeOperation = 'lighter'; g.globalAlpha = X.flash; g.fillStyle = '#fff'; g.fillRect(-w / 2, -h / 2, w, h); }
  g.restore();
  if (X.cover?.a > 0.01) { g.save(); g.setTransform(1, 0, 0, 1, 0, 0); if (canFilter) g.filter = 'none'; g.globalAlpha = X.cover.a; g.fillStyle = X.cover.color; g.fillRect(0, 0, W, H); g.restore(); }
  if (X.leak > 0.01) { g.save(); g.setTransform(1, 0, 0, 1, 0, 0); if (canFilter) g.filter = 'none'; g.globalCompositeOperation = 'screen'; g.globalAlpha = X.leak; leak(g, W, H, t); g.restore(); }
}

/** The clip itself, blown up to fill the frame, blurred and dimmed, behind the clip (for footage that does not fit). */
let blurCv;
function blurredBackground(g, c, src, W, H, op) {
  if (!src) return;
  const sw = src.videoWidth || src.naturalWidth || src.width, sh = src.videoHeight || src.naturalHeight || src.height; if (!sw || !sh) return;
  const bw = 48, bh = Math.max(8, Math.round(48 * H / W));
  blurCv ||= document.createElement('canvas'); if (blurCv.width !== bw || blurCv.height !== bh) { blurCv.width = bw; blurCv.height = bh; }
  const b = blurCv.getContext('2d'), k = Math.max(bw / sw, bh / sh);
  try { b.drawImage(src, (bw - sw * k) / 2, (bh - sh * k) / 2, sw * k, sh * k); } catch { return; }
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0); if (canFilter) g.filter = `blur(${Math.max(6, W / 60)}px)`;
  g.globalAlpha = clamp(op, 0, 1); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(blurCv, -W * 0.05, -H * 0.05, W * 1.1, H * 1.1);
  if (canFilter) g.filter = 'none'; g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(0, 0, W, H); g.restore();
}

let tinyCv;
function tiny(w, h) { tinyCv ||= document.createElement('canvas'); if (tinyCv.width !== w || tinyCv.height !== h) { tinyCv.width = w; tinyCv.height = h; } return tinyCv; }
/** Warm light leak: two soft orange-red blobs drifting across the frame. */
function leak(g, W, H, t) {
  for (const [ph, col] of [[0, '255,140,40'], [2.1, '255,60,90']]) {
    const x = W * (0.5 + 0.45 * Math.sin(t * 0.7 + ph)), y = H * (0.4 + 0.35 * Math.cos(t * 0.5 + ph)), r = Math.max(W, H) * 0.7;
    const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(${col},.85)`); gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
  }
}

function heart(g, s) {
  const k = s / 2; g.beginPath(); g.moveTo(0, k * 0.85);
  g.bezierCurveTo(-k * 1.4, -k * 0.1, -k * 0.7, -k * 1.05, 0, -k * 0.35);
  g.bezierCurveTo(k * 0.7, -k * 1.05, k * 1.4, -k * 0.1, 0, k * 0.85); g.closePath();
}
function star(g, r) {
  g.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
  g.closePath();
}

/** Where each word of each line sits, and when it is said. */
function wordLayout(g, c, lines, ax, align, rtl) {
  const out = []; let n = 0;
  for (const line of lines) {
    const words = line.split(' '), lw = g.measureText(line).width, x0 = align === 'center' ? ax - lw / 2 : (align === 'left' ? ax : ax - lw);
    let pre = 0;
    out.push(words.map((w, j) => {
      const ww = g.measureText(w).width, space = j ? g.measureText(' ').width : 0; pre += space;
      const x = rtl ? x0 + lw - pre - ww : x0 + pre; pre += ww;
      return { x, w: ww, i: n++ };
    }));
  }
  return { rows: out, count: n };
}
function wordTimes(c, count, span) {
  if (Array.isArray(c.words) && c.words.length === count) return c.words;
  return Array.from({ length: count }, (_, i) => ({ s: span * i / count, e: span * (i + 1) / count }));
}

function drawText(g, c, B, X, local = 0) {
  const { lines, size } = B, lh = size * c.lineH;
  let text = lines;
  if (X.type != null) {       // typewriter: reveal letters over time
    const total = lines.join('').length; let left = Math.ceil(total * X.type);
    text = lines.map((l) => { const s = [...l].slice(0, Math.max(0, left)).join(''); left -= [...l].length; return s; });
  }
  if (c.bgOp > 0) {
    g.save(); g.globalAlpha *= c.bgOp; g.fillStyle = c.bg; g.beginPath();
    g.roundRect(-B.w / 2, -B.h / 2, B.w, B.h, size * 0.22); g.fill(); g.restore();
  }
  g.textBaseline = 'middle';
  const rtl = RTL.test(c.text);
  g.direction = rtl ? 'rtl' : 'ltr';
  g.textAlign = c.align;
  const ax = c.align === 'center' ? 0 : (c.align === 'left' ? -B.w / 2 + size * 0.3 : B.w / 2 - size * 0.3);
  g.lineJoin = 'round';
  const byWord = X.words != null || c.hl;
  const lay = byWord ? wordLayout(g, c, lines, ax, c.align, rtl) : null;
  const times = byWord ? wordTimes(c, lay.count, X.words != null ? c.anInDur : c.dur) : null;
  lines.forEach((_, i) => {
    const y = -((lines.length - 1) * lh) / 2 + i * lh, s = text[i];
    if (!s) return;
    if (X.words != null) {        // word by word: reveal the words already said, keep their places fixed
      const now = X.words * c.anInDur, shown = lay.rows[i].filter((w) => times[w.i].s <= now + 1e-3);
      if (!shown.length) return;
      g.save(); g.beginPath(); for (const w of shown) g.rect(w.x - size * 0.2, y - lh / 2 - size * 0.3, w.w + size * 0.4, lh + size * 0.6); g.clip();
    }
    if (c.glow > 0) { g.save(); g.shadowColor = c.color; g.shadowBlur = size * c.glow; g.fillStyle = c.color; g.fillText(s, ax, y); g.restore(); }
    if (c.shadow > 0) { g.shadowColor = `rgba(0,0,0,${Math.min(1, c.shadow * 1.6)})`; g.shadowBlur = size * 0.16; g.shadowOffsetY = size * 0.05; }
    if (c.strokeW > 0) { g.strokeStyle = c.stroke; g.lineWidth = size * c.strokeW / 50; g.strokeText(s, ax, y); g.shadowColor = 'transparent'; }
    g.fillStyle = c.color; g.fillText(s, ax, y);
    g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetY = 0;
    if (X.words != null) g.restore();
    if (c.hl) {                   // karaoke: the word being said lights up
      const cur = lay.rows[i].find((w) => local >= times[w.i].s && local < times[w.i].e);
      if (cur) {
        g.save(); g.beginPath(); g.rect(cur.x - size * 0.05, y - lh / 2, cur.w + size * 0.1, lh); g.clip();
        if (c.hlBox) { g.fillStyle = c.hlColor || '#ffe600'; g.beginPath(); g.roundRect(cur.x - size * 0.12, y - size * 0.62, cur.w + size * 0.24, size * 1.24, size * 0.18); g.fill(); g.fillStyle = '#000'; }
        else g.fillStyle = c.hlColor || '#ffe600';
        if (c.strokeW > 0 && !c.hlBox) { g.strokeStyle = c.stroke; g.lineWidth = size * c.strokeW / 50; g.strokeText(s, ax, y); }
        g.fillText(s, ax, y); g.restore();
      }
    }
  });
}

let noise, scratch;
function noiseTile() {
  if (noise) return noise;
  noise = document.createElement('canvas'); noise.width = noise.height = 128;
  const g = noise.getContext('2d'), d = g.createImageData(128, 128);
  for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
  g.putImageData(d, 0, 0); return noise;
}
function copyOf(canvas) {
  scratch ||= document.createElement('canvas');
  if (scratch.width !== canvas.width || scratch.height !== canvas.height) { scratch.width = canvas.width; scratch.height = canvas.height; }
  const s = scratch.getContext('2d'); s.clearRect(0, 0, scratch.width, scratch.height); s.drawImage(canvas, 0, 0); return scratch;
}

function postFx(g, fx, W, H, t) {
  for (const { clip: c, local } of fx) {
    const a = clamp(c.amount ?? 0.6, 0, 1), edge = Math.min(1, local / 0.15, (c.dur - local) / 0.15), k = a * clamp(edge, 0, 1);
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); if (canFilter) g.filter = 'none';
    switch (c.fx) {
      case 'vignette': { const r = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.hypot(W, H) / 2); r.addColorStop(0, 'rgba(0,0,0,0)'); r.addColorStop(1, `rgba(0,0,0,${0.95 * k})`); g.fillStyle = r; g.fillRect(0, 0, W, H); break; }
      case 'letterbox': { const b = H * 0.14 * k; g.fillStyle = '#000'; g.fillRect(0, 0, W, b); g.fillRect(0, H - b, W, b); break; }
      case 'flash': { const ph = (local % 0.6) / 0.6; g.globalAlpha = k * Math.max(0, 1 - ph * 2.2); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); break; }
      case 'strobe': { if (Math.floor(local * 12) % 2 === 0) { g.globalAlpha = k * 0.8; g.fillStyle = '#000'; g.fillRect(0, 0, W, H); } break; }
      case 'grain': { g.globalAlpha = 0.28 * k; g.globalCompositeOperation = 'overlay'; const n = noiseTile(), ox = Math.floor(t * 997) % 128, oy = Math.floor(t * 613) % 128; g.fillStyle = g.createPattern(n, 'repeat'); g.translate(-ox, -oy); g.fillRect(0, 0, W + 128, H + 128); break; }
      case 'old': { g.globalAlpha = 0.3 * k; g.globalCompositeOperation = 'overlay'; g.fillStyle = g.createPattern(noiseTile(), 'repeat'); g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'color'; g.globalAlpha = 0.55 * k; g.fillStyle = '#a0763c'; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'source-over'; g.globalAlpha = k; g.fillStyle = 'rgba(0,0,0,.55)'; for (let i = 0; i < 3; i++) { const x = ((Math.sin(t * 13 + i * 7) + 1) / 2) * W; g.fillRect(x, 0, Math.max(1, W / 700), H); } break; }
      case 'tint': { g.globalCompositeOperation = 'color'; g.globalAlpha = k; g.fillStyle = c.color || '#e3192b'; g.fillRect(0, 0, W, H); break; }
      case 'blur': { if (canFilter) { const s = copyOf(g.canvas); g.filter = `blur(${k * W / 45}px)`; g.drawImage(s, 0, 0); } break; }
      case 'glitch': { const s = copyOf(g.canvas), seed = Math.floor(t * 14); for (let i = 0; i < 7; i++) { const r = Math.abs(Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453) % 1, r2 = Math.abs(Math.sin(seed * 4.1 + i * 9.7) * 9631.7) % 1; const y = r * H, hh = H * (0.02 + r2 * 0.08), dx = (r2 - 0.5) * W * 0.16 * k; g.drawImage(s, 0, y, W, hh, dx, y, W, hh); } break; }
      case 'lightLeak': { g.globalCompositeOperation = 'screen'; g.globalAlpha = k; leak(g, W, H, t); break; }
      case 'bokeh': { g.globalCompositeOperation = 'screen'; for (let i = 0; i < 18; i++) { const x = (hash(i) * W + t * 12 * (hash(i + 9) - 0.5) * W / 100 + W) % W, y = (hash(i + 3) * H - t * H * 0.02 * (0.5 + hash(i + 5)) + H * 2) % H, r = Math.min(W, H) * (0.03 + hash(i + 7) * 0.07), gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(255,${180 + Math.round(hash(i + 2) * 70)},150,${0.55 * k})`); gr.addColorStop(1, 'rgba(255,200,150,0)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } break; }
      case 'snow': { g.fillStyle = '#fff'; for (let i = 0; i < 140; i++) { const sp = 0.06 + hash(i + 1) * 0.12, x = (hash(i) * W + Math.sin(t * 1.3 + i) * W * 0.015 + W) % W, y = ((hash(i + 4) + t * sp) % 1) * H, r = Math.max(1, Math.min(W, H) * (0.002 + hash(i + 2) * 0.004)); g.globalAlpha = k * (0.5 + hash(i + 8) * 0.5); g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } break; }
      case 'rain': { g.strokeStyle = 'rgba(200,215,235,.55)'; g.lineWidth = Math.max(1, W / 900); g.globalAlpha = k; g.beginPath(); for (let i = 0; i < 160; i++) { const x = hash(i) * W * 1.2 - W * 0.1, y = ((hash(i + 3) + t * (1.4 + hash(i + 6))) % 1) * H, L2 = H * 0.04; g.moveTo(x, y); g.lineTo(x - L2 * 0.25, y + L2); } g.stroke(); g.globalCompositeOperation = 'multiply'; g.fillStyle = 'rgba(120,140,170,.25)'; g.fillRect(0, 0, W, H); break; }
      case 'sparkle': { g.fillStyle = '#fff'; g.globalCompositeOperation = 'lighter'; for (let i = 0; i < 26; i++) { const x = hash(i) * W, y = hash(i + 11) * H, a = Math.max(0, Math.sin(t * (2 + hash(i + 3) * 3) + i * 1.7)), r = Math.min(W, H) * (0.006 + hash(i + 5) * 0.012) * a; if (r < 0.5) continue; g.globalAlpha = k * a; g.beginPath(); for (let j = 0; j < 8; j++) { const ang = j * Math.PI / 4, rr = j % 2 ? r * 0.25 : r * 2.2; g.lineTo(x + Math.cos(ang) * rr, y + Math.sin(ang) * rr); } g.closePath(); g.fill(); } break; }
      case 'mirror': { const s2 = copyOf(g.canvas); g.globalAlpha = 1; g.translate(W, 0); g.scale(-1, 1); g.drawImage(s2, 0, 0, W / 2, H, 0, 0, W / 2, H); break; }
      case 'split4': { const s2 = copyOf(g.canvas); g.globalAlpha = 1; for (let i = 0; i < 4; i++) g.drawImage(s2, (i % 2) * W / 2, Math.floor(i / 2) * H / 2, W / 2, H / 2); break; }
      case 'pixelate': { const s2 = copyOf(g.canvas), n = Math.max(8, Math.round(W / (4 + k * 40))), m2 = Math.max(8, Math.round(n * H / W)), tc = tiny(n, m2); tc.getContext('2d').drawImage(s2, 0, 0, n, m2); g.imageSmoothingEnabled = false; g.drawImage(tc, 0, 0, n, m2, 0, 0, W, H); g.imageSmoothingEnabled = true; break; }
      case 'rgb': { const s = copyOf(g.canvas), d = W * 0.012 * k * (1 + Math.sin(t * 20) * 0.5); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.45; g.drawImage(s, d, 0); g.drawImage(s, -d, 0); break; }
    }
    g.restore();
  }
}

/** Draw the whole frame at time t. frameOf(layer) returns the picture source for a clip. */
export function drawFrame(g, t, W, H, frameOf, p = S.project) {
  const { vis, fx } = layersAt(t, p);
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
  if (canFilter) g.filter = 'none';
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  g.fillStyle = p.bg || '#000'; g.fillRect(0, 0, W, H);
  // Camera moves from effects apply to every layer.
  for (const { clip: c, local } of fx) {
    const a = clamp(c.amount ?? 0.6, 0, 1);
    if (c.fx === 'shake') { g.translate(Math.sin(local * 47) * W * 0.02 * a, Math.cos(local * 61) * H * 0.02 * a); g.translate(W / 2, H / 2); g.scale(1 + 0.05 * a, 1 + 0.05 * a); g.translate(-W / 2, -H / 2); }
    if (c.fx === 'zoomPulse') { const s = 1 + (Math.sin(local * Math.PI * 4) * 0.5 + 0.5) * 0.14 * a; g.translate(W / 2, H / 2); g.scale(s, s); g.translate(-W / 2, -H / 2); }
  }
  for (const L of vis) drawLayer(g, L, W, H, frameOf, t);
  g.restore();
  postFx(g, fx, W, H, t);
}

// ---------- live playback ----------
const pool = new Map();     // clip id -> media element
const images = new Map();   // media id -> Image
let canvas, g, raf = 0, wall = 0, base = 0;

export function attach(cv) { canvas = cv; g = cv.getContext('2d'); }
export function imageOf(mid) {
  let i = images.get(mid);
  if (!i) { const m = S.media.get(mid); if (!m?.url) return null; i = new Image(); i.onload = () => render(); i.src = m.url; images.set(mid, i); }
  return i.complete && i.naturalWidth ? i : null;
}
export function elementOf(c, make = true) {
  let v = pool.get(c.id);
  const m = S.media.get(c.mid);
  if (v && v._mid !== c.mid) { dropElement(c.id); v = null; }
  if (!v && make && m?.url) {
    v = document.createElement(c.type === 'video' ? 'video' : 'audio');
    v.src = m.url; v.preload = 'auto'; v.playsInline = true; v.crossOrigin = 'anonymous'; v._mid = c.mid;
    v.addEventListener('seeked', () => { if (!S.playing) render(); });
    v.addEventListener('loadeddata', () => { if (!S.playing) render(); });
    pool.set(c.id, v);
  }
  return v;
}
function dropElement(id) { const v = pool.get(id); if (v) { v.pause(); v.removeAttribute('src'); v.load(); pool.delete(id); } }
export function resetEngine() { for (const id of [...pool.keys()]) dropElement(id); images.clear(); }

export const liveFrame = (L) => (L.clip.type === 'image' ? imageOf(L.clip.mid) : (L.clip.type === 'video' ? elementOf(L.clip) : null));

function audioGain(L) {
  const c = L.clip; let v = c.vol ?? 1;
  if (c.aIn > 0) v *= clamp(L.local / c.aIn, 0, 1);
  if (c.aOut > 0) v *= clamp((c.dur - L.local) / c.aOut, 0, 1);
  return L.track.mute || c.muted ? 0 : v;
}

function syncMedia(t, playing) {
  const p = S.project, { vis, aud } = layersAt(t, p), live = new Set();
  for (const L of aud) {
    const c = L.clip, v = elementOf(c); if (!v) continue;
    live.add(c.id);
    const want = sourceTime(c, L.local);
    v.volume = clamp(audioGain(L), 0, 1); v.muted = v.volume === 0;
    const rate = clamp(c.speed || 1, 0.1, 10);
    if (v.playbackRate !== rate) v.playbackRate = rate;
    if (playing && !c.freeze) {
      if (Math.abs(v.currentTime - want) > 0.25) v.currentTime = want;
      if (v.paused) v.play().catch(() => {});
    } else {
      if (!v.paused) v.pause();
      if (Math.abs(v.currentTime - want) > 0.02) v.currentTime = want;
    }
  }
  for (const L of vis) if (L.held && L.clip.type === 'video') {     // frozen last frame under a transition
    const v = elementOf(L.clip); if (!v) continue;
    live.add(L.clip.id); if (!v.paused) v.pause();
    const want = sourceTime(L.clip, L.local); if (Math.abs(v.currentTime - want) > 0.04) v.currentTime = want;
  }
  for (const [id, v] of pool) if (!live.has(id) && !v.paused) v.pause();
  if (playing) for (const c of p.tracks.flatMap((tr) => tr.clips)) {  // warm up what starts within a second
    if ((c.type === 'video' || c.type === 'audio') && c.start > t && c.start - t < 1 && !live.has(c.id)) {
      const v = elementOf(c); if (v && Math.abs(v.currentTime - c.off) > 0.05) v.currentTime = c.off;
    }
  }
}

export function render() {
  const p = S.project; if (!p || !canvas) return;
  if (canvas.width !== p.w || canvas.height !== p.h) { canvas.width = p.w; canvas.height = p.h; }
  drawFrame(g, S.time, p.w, p.h, liveFrame, p);
}

function tick(now) {
  if (!S.playing) return;
  const dur = projectDur();
  S.time = base + (now - wall) / 1000;
  if (S.time >= dur) { S.time = dur; pause(); emit('time'); return; }
  syncMedia(S.time, true); render(); emit('time');
  raf = requestAnimationFrame(tick);
}
export function play() {
  if (S.playing || !S.project) return;
  if (S.time >= projectDur() - 0.02) S.time = 0;
  S.playing = true; base = S.time; wall = performance.now();
  syncMedia(S.time, true); emit('play'); raf = requestAnimationFrame(tick);
}
export function pause() {
  if (!S.playing) return;
  S.playing = false; cancelAnimationFrame(raf); syncMedia(S.time, false); render(); emit('play');
}
export const toggle = () => (S.playing ? pause() : play());
export function seek(t) {
  S.time = clamp(t, 0, Math.max(projectDur(), 0));
  if (S.playing) { base = S.time; wall = performance.now(); }
  syncMedia(S.time, S.playing); render(); emit('time');
}
export function refresh() { if (!S.project) return; syncMedia(S.time, S.playing); render(); }

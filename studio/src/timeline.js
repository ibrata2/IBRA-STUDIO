// IBRA STUDIO — the timeline: tracks, clips, ruler, playhead, dragging and trimming.
import { S, el, clamp, t, on, emit, commit, projectDur, fmtTime, trackKindOf } from './store.js';
import { seek, pause, refresh } from './engine.js';
import { moveClipTo, addMediaClip } from './ops.js';
import { ic } from './icons.js';

const MIN = 0.1;
let HEAD = 118, root, scroller, rows, ruler, head, dragging = false;
const KIND_ICON = { video: 'film', text: 'text', audio: 'music', fx: 'fx' };

export function mountTimeline(node) {
  root = node; root.dir = 'ltr';
  HEAD = matchMedia('(max-width: 860px)').matches ? 64 : 118;
  ruler = el('canvas', { class: 'tl-ruler' });
  rows = el('div', { class: 'tl-rows' });
  head = el('div', { class: 'tl-playhead' }, el('i'));
  const inner = el('div', { class: 'tl-inner' }, ruler, rows, head);
  scroller = el('div', { class: 'tl-scroll' }, inner);
  root.append(scroller);
  ruler.addEventListener('pointerdown', scrub);
  scroller.addEventListener('scroll', () => { if (S.project) drawRuler(parseFloat(rows.style.width) || 0); });
  scroller.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomBy(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX); }
    else if (!e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX) && scroller.scrollHeight <= scroller.clientHeight + 2) { e.preventDefault(); scroller.scrollLeft += e.deltaY; }
  }, { passive: false });
  rows.addEventListener('pointerdown', (e) => { if (e.target === rows || e.target.classList.contains('tl-lane')) { if (S.sel) { S.sel = null; emit('select'); } scrub(e); } });
  scroller.addEventListener('dragover', (e) => { e.preventDefault(); });
  scroller.addEventListener('drop', (e) => {
    e.preventDefault(); const id = e.dataTransfer.getData('text/ibra-media'), m = S.media.get(id);
    if (m) addMediaClip(m, Math.max(0, xToTime(e.clientX)));
  });
  on('change', draw); on('select', markSel); on('time', placeHead); on('zoom', draw);
  new ResizeObserver(() => draw()).observe(root);
}

const xToTime = (clientX) => (clientX - rows.getBoundingClientRect().left - HEAD) / S.pps;

export function zoomBy(k, anchorX) {
  const before = anchorX != null ? xToTime(anchorX) : S.time;
  S.pps = clamp(S.pps * k, 4, 600); draw();
  const ax = anchorX != null ? anchorX - scroller.getBoundingClientRect().left : scroller.clientWidth / 2;
  scroller.scrollLeft = before * S.pps + HEAD - ax; emit('zoomed');
}
export function zoomTo(pps) { S.pps = clamp(pps, 4, 600); draw(); const x = HEAD + S.time * S.pps; scroller.scrollLeft = x - scroller.clientWidth / 2; emit('zoomed'); }
export function zoomFit() {
  const d = Math.max(projectDur(), 5); S.pps = clamp((scroller.clientWidth - HEAD - 40) / d, 4, 600); draw(); scroller.scrollLeft = 0; emit('zoomed');
}

function scrub(e) {
  e.preventDefault(); pause();
  const move = (ev) => seek(Math.max(0, snapTime(xToTime(ev.clientX), null, false)));
  move(e);
  const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
}

function snapPoints(skip) {
  const pts = [0, S.time];
  for (const tr of S.project.tracks) for (const c of tr.clips) if (c !== skip) pts.push(c.start, c.start + c.dur);
  return pts;
}
function snapTime(v, skip, usePlayhead = true) {
  if (!S.snap) return v;
  let best = v, bd = 8 / S.pps;
  for (const p of snapPoints(skip)) { if (!usePlayhead && p === S.time) continue; const d = Math.abs(p - v); if (d < bd) { bd = d; best = p; } }
  return best;
}

function rulerLabel(s, step, fps) {
  const m = Math.floor(s / 60), sec = Math.floor(s % 60), f = Math.round((s % 1) * fps);
  const base = `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  return step < 1 && f ? `${f}f` : base;
}
function drawRuler(width) {
  const dpr = devicePixelRatio || 1, h = 24;
  ruler.width = Math.round(width * dpr); ruler.height = h * dpr; ruler.style.width = width + 'px'; ruler.style.height = h + 'px';
  const g = ruler.getContext('2d'); g.scale(dpr, dpr);
  const css = getComputedStyle(root), muted = css.getPropertyValue('--muted').trim() || '#888', dim = css.getPropertyValue('--dim').trim() || '#666';
  g.font = '10px "Segoe UI", system-ui, sans-serif';
  const fps = S.project.fps, steps = [10 / fps, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600], step = steps.find((s) => s * S.pps >= 96) || 600;
  const x0 = scroller.scrollLeft - HEAD, first = Math.max(0, Math.floor(x0 / S.pps / step) * step), dots = step * S.pps >= 160 ? 10 : 5;
  for (let s = first; s * S.pps < x0 + scroller.clientWidth + 100 && s * S.pps < width; s += step) {
    const x = Math.round(HEAD + s * S.pps) + 0.5;
    g.fillStyle = muted; g.fillRect(x - 0.5, 9, 1, 9);
    g.fillText(rulerLabel(s, step, fps), x + 4, 16);
    g.fillStyle = dim; for (let i = 1; i < dots; i++) g.fillRect(Math.round(x + (step * S.pps * i) / dots), 16, 1, 2);
  }
}

function clipNode(c, tr, isMain) {
  const m = S.media.get(c.mid), kind = c.type;
  const label = kind === 'text' || kind === 'sticker' ? String(c.text).split('\n')[0] : kind === 'fx' ? t('fx.' + c.fx) : (c.name || m?.name || '');
  const n = el('div', { class: `clip k-${kind}${c.id === S.sel ? ' sel' : ''}${m?.missing ? ' missing' : ''}`, style: { left: c.start * S.pps + 'px', width: Math.max(4, c.dur * S.pps) + 'px' } });
  n.dataset.id = c.id;
  const fxOver = c.type !== 'fx' && S.project.tracks.some((tr2) => tr2.kind === 'fx' && tr2.clips.some((f) => f.start < c.start + c.dur - 0.01 && f.start + f.dur > c.start + 0.01));
  const colour = (c.preset && c.preset !== 'none') || ['br', 'ct', 'sat'].some((k) => c[k] != null && c[k] !== 100) || ['hue', 'blur', 'sepia', 'gray', 'inv'].some((k) => c[k]);
  const badges = [c.speed && c.speed !== 1 ? `${+c.speed.toFixed(2)}x` : '', c.freeze ? '❄' : '', c.muted ? '🔇' : '', colour ? '◐' : '', (c.anIn && c.anIn !== 'none') || (c.anOut && c.anOut !== 'none') ? '↯' : '', fxOver ? '✦' : '', c.bgBlur ? '▦' : ''].filter(Boolean);
  const cap = el('div', { class: 'cap' },
    kind === 'text' ? ic('text', 12) : kind === 'sticker' ? ic('sticker', 12) : kind === 'fx' ? ic('fx', 12) : kind === 'audio' ? ic('music', 12) : null,
    el('span', { class: 'u' }, label), (kind === 'video' || kind === 'audio' || kind === 'image') && isMain ? el('span', { class: 'd' }, fmtTime(c.dur, S.project.fps)) : null,
    ...badges.map((b) => el('span', { class: 'badge' }, b)));
  n.append(cap);
  if (kind === 'video' || kind === 'image') {
    const strip = el('div', { class: 'strip' });
    if (m?.thumb) { const hgt = isMain ? 51 : 13; strip.style.backgroundImage = `url(${m.thumb})`; strip.style.backgroundSize = `auto ${hgt}px`; }
    n.append(strip);
  }
  if (m?.peaks && (kind === 'audio' || (kind === 'video' && isMain))) {
    const sp = c.speed || 1, full = (m.dur / sp) * S.pps;
    n.append(el('div', { class: 'wave', style: { backgroundImage: `url(${m.peaks})`, backgroundSize: `${full}px 100%`, backgroundPosition: `${-(c.off / sp) * S.pps}px 0` } }));
  }
  if (c.tr && c.tr !== 'none') n.append(el('span', { class: 'tr-mark', title: t('an.' + c.tr) }, ic('tr', 12, 2)));
  n.append(el('i', { class: 'h hl' }), el('i', { class: 'h hr' }));
  for (const k of c.kf || []) n.append(el('b', { class: 'kf', style: { left: k.t * S.pps + 'px' } }));
  n.addEventListener('pointerdown', (e) => startDrag(e, c, tr, n));
  n.addEventListener('dblclick', () => seek(c.start));
  return n;
}

function draw() {
  const p = S.project; if (!p || !root || dragging) return;
  const width = Math.max(scroller.clientWidth, HEAD + (projectDur() + 30) * S.pps);
  const main = p.tracks.filter((x) => x.kind === 'video').pop();
  rows.style.width = width + 'px';
  rows.replaceChildren(...p.tracks.map((tr) => {
    const isMain = tr === main;
    const tb = (key, on, off, title, keep) => el('button', { class: 'tb' + (tr[key] ? ' on' : '') + (keep ? ' keep' : ''), title: t(title), onclick: (e) => { e.stopPropagation(); tr[key] = !tr[key]; commit(); refresh(); } }, ic(tr[key] ? on : off, 14));
    const headCell = el('div', { class: 'tl-head' }, el('span', { class: 'tk' }, ic(KIND_ICON[tr.kind], 14)),
      tb('lock', 'lock', 'unlock', 'Lock'), tr.kind !== 'audio' ? tb('hide', 'eyeoff', 'eye', 'Hide', true) : null,
      (tr.kind === 'video' || tr.kind === 'audio') ? tb('mute', 'mute', 'vol', 'Mute', tr.kind === 'audio') : null,
      isMain ? el('button', { class: 'cover', title: t('Cover'), style: p.cover ? { backgroundImage: `url(${p.cover})` } : {}, onclick: (e) => { e.stopPropagation(); emit('cover'); } }, ic('pencil', 13), t('Cover')) : null);
    const lane = el('div', { class: 'tl-lane' }, tr.clips.map((c) => clipNode(c, tr, isMain)));
    const row = el('div', { class: `tl-row r-${tr.kind}${isMain ? ' main' : ''}${tr.lock ? ' locked' : ''}${tr.hide ? ' hidden' : ''}` }, headCell, lane);
    row.dataset.id = tr.id; return row;
  }));
  if (!p.tracks.some((tr) => tr.clips.length)) rows.append(el('div', { class: 'tl-empty' }, ic('film', 18), el('span', { class: 'u' }, t('Drag material here and start to create'))));
  drawRuler(width); placeHead();
}

function markSel() { for (const n of rows.querySelectorAll('.clip')) n.classList.toggle('sel', n.dataset.id === S.sel); }

function placeHead() {
  if (!head) return;
  const x = HEAD + S.time * S.pps; head.style.transform = `translateX(${x}px)`;
  if (S.playing) { const v = x - scroller.scrollLeft; if (v > scroller.clientWidth - 60 || v < HEAD) scroller.scrollLeft = x - HEAD - 80; }
}

function startDrag(e, c, tr, node) {
  if (e.button > 0) return;
  e.stopPropagation(); pause();
  if (S.sel !== c.id) { S.sel = c.id; emit('select'); }
  if (tr.lock) return;
  const mode = e.target.classList.contains('hl') ? 'l' : e.target.classList.contains('hr') ? 'r' : 'move';
  const x0 = e.clientX, o = { start: c.start, dur: c.dur, off: c.off || 0 }, m = S.media.get(c.mid), sp = c.speed || 1;
  const timed = (c.type === 'video' || c.type === 'audio') && !c.freeze;
  let moved = false, target = tr;
  node.setPointerCapture?.(e.pointerId);
  const move = (ev) => {
    const d = (ev.clientX - x0) / S.pps;
    if (!moved && Math.abs(ev.clientX - x0) < 3) return;
    moved = true; dragging = true; node.classList.add('drag');
    if (mode === 'move') {
      let s = Math.max(0, o.start + d); const a = snapTime(s, c), b = snapTime(s + c.dur, c);
      s = Math.abs(a - s) <= Math.abs(b - (s + c.dur)) ? a : b - c.dur; c.start = Math.max(0, s);
      const under = document.elementsFromPoint(ev.clientX, ev.clientY).find((n) => n.classList?.contains('tl-row'));
      const cand = under && S.project.tracks.find((x) => x.id === under.dataset.id);
      if (cand && cand.kind === trackKindOf(c.type) && !cand.lock) { target = cand; if (node.parentNode !== under.lastChild) under.lastChild.append(node); }
    } else if (mode === 'l') {
      let s = snapTime(o.start + d, c); const end = o.start + o.dur;
      s = clamp(s, timed ? Math.max(0, o.start - o.off / sp) : 0, end - MIN);
      c.start = s; c.dur = end - s; if (timed) c.off = o.off + (s - o.start) * sp;
    } else {
      const en = snapTime(o.start + o.dur + d, c);
      const max = timed && m ? o.start + (m.dur - o.off) / sp : Infinity;
      c.dur = clamp(en, o.start + MIN, max) - o.start;
    }
    node.style.left = c.start * S.pps + 'px'; node.style.width = Math.max(4, c.dur * S.pps) + 'px';
    emit('dragging', c);
  };
  const up = () => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); dragging = false;
    if (!moved) return;
    if (mode === 'move') moveClipTo(c, tr, target, c.start);
    else {      // trimming must not run over a neighbour
      const others = tr.clips.filter((x) => x !== c);
      if (mode === 'r') { const nx = others.filter((x) => x.start >= o.start + o.dur - 1e-3).reduce((mn, x) => Math.min(mn, x.start), Infinity); c.dur = Math.min(c.dur, nx - c.start); }
      else { const pv = others.filter((x) => x.start + x.dur <= o.start + 1e-3).reduce((mx, x) => Math.max(mx, x.start + x.dur), 0); if (c.start < pv) { const d2 = pv - c.start; c.start = pv; c.dur -= d2; if (timed) c.off += d2 * sp; } }
      if (c.kf?.length && mode === 'l') { const sh = c.start - o.start; c.kf = c.kf.map((k) => ({ ...k, t: k.t - sh })).filter((k) => k.t >= 0); }
    }
    commit(); refresh();
  };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
}

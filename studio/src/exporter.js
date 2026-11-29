// IBRA STUDIO — export to MP4 with WebCodecs, plus the bridge to the host app.
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import { S, clamp, projectDur } from './store.js';
import { drawFrame, layersAt, sourceTime, elementOf, imageOf, pause } from './engine.js';

// ---------- host bridge (Windows WebView2, Android WebView, iPhone WKWebView, or a plain browser) ----------
export const host = {
  kind: window.chrome?.webview ? 'windows' : window.IbraAndroid ? 'android' : window.webkit?.messageHandlers?.ibra ? 'ios' : 'web',
  get native() { return this.kind !== 'web'; },
  send(cmd, data = {}) {
    const msg = { cmd, ...data };
    if (this.kind === 'windows') window.chrome.webview.postMessage(msg);
    else if (this.kind === 'android') window.IbraAndroid.post(JSON.stringify(msg));
    else if (this.kind === 'ios') window.webkit.messageHandlers.ibra.postMessage(msg);
  },
  openTools() { this.send('tools'); },
  /** Hands a file to the app in base64 pieces: <prefix>Begin, <prefix>Chunk, <prefix>End. */
  async sendBlob(prefix, blob, extra = {}) {
    const id = Math.random().toString(36).slice(2), CH = 512 * 1024;
    this.send(prefix + 'Begin', { id, mime: blob.type, size: blob.size, ...extra });
    for (let o = 0; o < blob.size; o += CH) {
      const buf = new Uint8Array(await blob.slice(o, o + CH).arrayBuffer());
      let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      this.send(prefix + 'Chunk', { id, data: btoa(s) });
    }
    this.send(prefix + 'End', { id });
    return id;
  },
  /** Messages from the app: Windows posts them, the phones call window.__ibraHost(json). */
  listen(fn) { (this._ears ||= []).push(fn); return () => { this._ears = this._ears.filter((f) => f !== fn); }; },
  async saveBlob(name, blob) {
    if (this.kind === 'android' || this.kind === 'ios') { await this.sendBlob('save', blob, { name }); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  },
};

const hear = (msg) => { try { if (typeof msg === 'string') msg = JSON.parse(msg); } catch { return; } for (const f of host._ears || []) f(msg); };
window.__ibraHost = hear;
if (host.kind === 'windows') window.chrome.webview.addEventListener('message', (e) => hear(e.data));

export const RESOLUTIONS = { '480p': 480, '720p': 720, '1080p': 1080, '2K': 1440, '4K': 2160 };
const VIDEO_CODECS = [['avc', 'avc1.640034'], ['avc', 'avc1.640028'], ['avc', 'avc1.4d0028'], ['avc', 'avc1.42001f'], ['vp9', 'vp09.00.40.08'], ['av1', 'av01.0.08M.08']];
const AUDIO_CODECS = [['aac', 'mp4a.40.2'], ['opus', 'opus']];

export function exportSize(p, res) {
  const short = RESOLUTIONS[res] || 1080, k = short / Math.min(p.w, p.h);
  const even = (n) => Math.max(2, Math.round(n / 2) * 2);
  return { w: even(p.w * k), h: even(p.h * k) };
}

export const canExport = () => 'VideoEncoder' in window && 'VideoFrame' in window;

async function pickVideo(w, h, fps, bitrate) {
  for (const [name, codec] of VIDEO_CODECS) {
    const cfg = { codec, width: w, height: h, bitrate, framerate: fps, ...(name === 'avc' ? { avc: { format: 'avc' } } : {}) };
    try { if ((await VideoEncoder.isConfigSupported(cfg)).supported) return { name, cfg }; } catch { /* try the next one */ }
  }
  return null;
}
async function pickAudio() {
  if (!('AudioEncoder' in window)) return null;
  for (const [name, codec] of AUDIO_CODECS) {
    const cfg = { codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 };
    try { if ((await AudioEncoder.isConfigSupported(cfg)).supported) return { name, cfg }; } catch { /* next */ }
  }
  return null;
}

/** Mix every sounding clip into one stereo buffer. */
export async function mixAudio(p, dur, rate = 48000, channels = 2) {
  const sounding = p.tracks.filter((t) => !t.mute && t.kind !== 'text' && t.kind !== 'fx')
    .flatMap((t) => t.clips).filter((c) => (c.type === 'video' || c.type === 'audio') && !c.muted && (c.vol ?? 1) > 0);
  if (!sounding.length) return null;
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const ctx = new OAC(channels, Math.max(1, Math.ceil(dur * rate)), rate), cache = new Map();
  let any = false;
  for (const c of sounding) {
    const m = S.media.get(c.mid); if (!m?.blob) continue;
    if (!cache.has(c.mid)) cache.set(c.mid, m.blob.arrayBuffer().then((b) => ctx.decodeAudioData(b)).catch(() => null));
    const buf = await cache.get(c.mid); if (!buf) continue;
    const src = ctx.createBufferSource(), gain = ctx.createGain(), sp = clamp(c.speed || 1, 0.1, 10), v = c.vol ?? 1;
    src.buffer = buf; src.playbackRate.value = sp;
    gain.gain.setValueAtTime(c.aIn > 0 ? 0 : v, c.start);
    if (c.aIn > 0) gain.gain.linearRampToValueAtTime(v, c.start + Math.min(c.aIn, c.dur));
    if (c.aOut > 0) { gain.gain.setValueAtTime(v, Math.max(c.start, c.start + c.dur - c.aOut)); gain.gain.linearRampToValueAtTime(0, c.start + c.dur); }
    src.connect(gain).connect(ctx.destination);
    src.start(c.start, Math.min(c.off, buf.duration), c.dur * sp); any = true;
  }
  return any ? ctx.startRendering() : null;
}

function seekTo(v, want) {
  return new Promise((res) => {
    if (!v) return res();
    want = clamp(want, 0, Math.max(0, (v.duration || want) - 0.001));
    if (Math.abs(v.currentTime - want) < 0.001 && v.readyState >= 2) return res();
    let done = false;
    const fin = () => { if (done) return; done = true; v.removeEventListener('seeked', fin); clearTimeout(tm); res(); };
    const tm = setTimeout(fin, 4000);
    v.addEventListener('seeked', fin); v.currentTime = want;
  });
}
const imageReady = (mid) => new Promise((res) => { let n = 0; const go = () => (imageOf(mid) || n++ > 100 ? res() : setTimeout(go, 30)); go(); });

/**
 * Render the project to an MP4 blob.
 * opts: {res, fps, quality (0..1), onProgress(0..1), signal:{cancel:boolean}}
 */
export async function exportVideo(opts) {
  const p = S.project, dur = projectDur(p);
  if (!canExport()) throw new Error('This device cannot export video here');
  if (dur <= 0) throw new Error('The timeline is empty');
  pause();
  const { w, h } = exportSize(p, opts.res), fps = opts.fps || p.fps;
  const bitrate = Math.round(w * h * fps * (0.06 + 0.14 * clamp(opts.quality ?? 0.6, 0, 1)));
  const vc = await pickVideo(w, h, fps, bitrate);
  if (!vc) throw new Error('No video encoder available for this size');
  opts.onProgress?.(0, 'audio');
  let mixed = null, ac = null;
  try { mixed = await mixAudio(p, dur); if (mixed) ac = await pickAudio(); } catch (e) { console.warn('audio mix failed', e); }

  const muxer = new Muxer({
    target: new ArrayBufferTarget(), fastStart: 'in-memory', firstTimestampBehavior: 'offset',
    video: { codec: vc.name, width: w, height: h, frameRate: fps },
    ...(ac ? { audio: { codec: ac.name, numberOfChannels: 2, sampleRate: 48000 } } : {}),
  });
  let fail = null;
  const venc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { fail = e; } });
  venc.configure(vc.cfg);

  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const g = cv.getContext('2d', { alpha: false });
  const frameOf = (L) => (L.clip.type === 'image' ? imageOf(L.clip.mid) : (L.clip.type === 'video' ? elementOf(L.clip) : null));
  const total = Math.max(1, Math.round(dur * fps));
  for (let i = 0; i < total; i++) {
    if (opts.signal?.cancel) { venc.close(); throw new Error('cancelled'); }
    if (fail) throw fail;
    const t = i / fps, { vis } = layersAt(t, p);
    await Promise.all(vis.map((L) => L.clip.type === 'video' ? seekTo(elementOf(L.clip), sourceTime(L.clip, L.local)) : (L.clip.type === 'image' ? imageReady(L.clip.mid) : null)));
    drawFrame(g, t, w, h, frameOf, p);
    const frame = new VideoFrame(cv, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
    venc.encode(frame, { keyFrame: i % (fps * 2) === 0 }); frame.close();
    while (venc.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 4));
    if (i % 3 === 0) { opts.onProgress?.(i / total * 0.95, 'video'); await new Promise((r) => setTimeout(r, 0)); }
  }
  await venc.flush(); venc.close();

  if (ac && mixed) {
    const aenc = new AudioEncoder({ output: (chunk, meta) => muxer.addAudioChunk(chunk, meta), error: (e) => { fail = e; } });
    aenc.configure(ac.cfg);
    const L = mixed.getChannelData(0), R = mixed.numberOfChannels > 1 ? mixed.getChannelData(1) : L, N = 4800;
    for (let o = 0; o < mixed.length; o += N) {
      const n = Math.min(N, mixed.length - o), data = new Float32Array(n * 2);
      data.set(L.subarray(o, o + n), 0); data.set(R.subarray(o, o + n), n);
      const ad = new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(o / 48000 * 1e6), data });
      aenc.encode(ad); ad.close();
      if (aenc.encodeQueueSize > 20) await new Promise((r) => setTimeout(r, 2));
    }
    await aenc.flush(); aenc.close();
  }
  if (fail) throw fail;
  muxer.finalize(); opts.onProgress?.(1, 'done');
  return { blob: new Blob([muxer.target.buffer], { type: 'video/mp4' }), codec: vc.name, audio: ac?.name || null, w, h };
}

/** The frame under the playhead as a PNG. */
export async function exportStill(res = '1080p') {
  const p = S.project, { w, h } = exportSize(p, res), cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const frameOf = (L) => (L.clip.type === 'image' ? imageOf(L.clip.mid) : (L.clip.type === 'video' ? elementOf(L.clip) : null));
  drawFrame(cv.getContext('2d'), S.time, w, h, frameOf, p);
  return new Promise((r) => cv.toBlob(r, 'image/png'));
}

// ---------- subtitles ----------
const ts = (s) => { const [h, m, r] = s.trim().replace(',', '.').split(':'); return (+h) * 3600 + (+m) * 60 + parseFloat(r); };
export function parseSrt(text) {
  const out = [];
  for (const block of text.replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = block.split('\n').filter((l) => l.trim()), i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const [a, b] = lines[i].split('-->');
    try { const start = ts(a), end = ts(b.trim().split(' ')[0]); if (end > start) out.push({ start, dur: end - start, text: lines.slice(i + 1).join('\n').replace(/<[^>]+>/g, '') }); } catch { /* skip a bad block */ }
  }
  return out;
}
export function toSrt(p) {
  const f = (t) => { const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = Math.floor(t % 60), ms = Math.round((t % 1) * 1000); const z = (n, l = 2) => String(n).padStart(l, '0'); return `${z(h)}:${z(m)}:${z(s)},${z(ms, 3)}`; };
  const clips = p.tracks.filter((t) => t.kind === 'text').flatMap((t) => t.clips).filter((c) => c.type === 'text').sort((a, b) => a.start - b.start);
  return clips.map((c, i) => `${i + 1}\n${f(c.start)} --> ${f(c.start + c.dur)}\n${c.text}\n`).join('\n');
}

/** The whole mix as a WAV file (16-bit stereo, 48 kHz). */
export async function exportAudio() {
  const p = S.project, dur = projectDur(p);
  if (dur <= 0) throw new Error('The timeline is empty');
  const buf = await mixAudio(p, dur);
  if (!buf) throw new Error('There is no sound on the timeline');
  const n = buf.length, ch = 2, L = buf.getChannelData(0), R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
  const out = new DataView(new ArrayBuffer(44 + n * ch * 2)), str = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); out.setUint32(4, 36 + n * ch * 2, true); str(8, 'WAVE'); str(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true);
  out.setUint32(24, 48000, true); out.setUint32(28, 48000 * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true); str(36, 'data'); out.setUint32(40, n * ch * 2, true);
  for (let i = 0, o = 44; i < n; i++, o += 4) { out.setInt16(o, clamp(L[i], -1, 1) * 0x7fff, true); out.setInt16(o + 2, clamp(R[i], -1, 1) * 0x7fff, true); }
  return new Blob([out.buffer], { type: 'audio/wav' });
}

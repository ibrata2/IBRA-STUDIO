// IBRA STUDIO — automatic captions: turns the speech on the timeline into timed caption clips.
// Windows: whisper.cpp inside the app (the same engine as the IBMC "Speech to Text" tool), offline after the model download.
// iPhone: Apple's speech recognizer. Android and browsers: Whisper running inside the page (downloads the model once).
import { S, uid, commit, placeClip, CLIP_DEFAULTS, TEXT_DEFAULTS, projectDur, clamp } from './store.js';
import { mixAudio, host } from './exporter.js';

export const SPOKEN = [['auto', 'Detect automatically'], ['ar', 'Arabic'], ['en', 'English'], ['fr', 'French'], ['de', 'German'], ['es', 'Spanish'], ['tr', 'Turkish'], ['fa', 'Persian'], ['ru', 'Russian'], ['hi', 'Hindi'], ['ur', 'Urdu']];
export const engine = () => (host.kind === 'windows' ? 'whisper-app' : host.kind === 'ios' ? 'apple' : 'whisper-web');
export const MODELS = {
  'whisper-app': [['small', 'Small · 466 MB · faster'], ['medium', 'Medium · 1.5 GB · more accurate']],
  'whisper-web': [['onnx-community/whisper-base', 'Base · about 80 MB · faster'], ['onnx-community/whisper-small', 'Small · about 250 MB · more accurate']],
  apple: [],
};
const WEB_LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.6/dist/transformers.min.js';
const LANG_NAME = { ar: 'arabic', en: 'english', fr: 'french', de: 'german', es: 'spanish', tr: 'turkish', fa: 'persian', ru: 'russian', hi: 'hindi', ur: 'urdu' };
const APPLE_LOCALE = { auto: 'ar-SA', ar: 'ar-SA', en: 'en-US', fr: 'fr-FR', de: 'de-DE', es: 'es-ES', tr: 'tr-TR', fa: 'fa-IR', ru: 'ru-RU', hi: 'hi-IN', ur: 'ur-PK' };

/** The timeline's sound as 16 kHz mono, the way speech engines want it. */
async function speechAudio() {
  const dur = projectDur();
  if (dur <= 0) throw new Error('The timeline is empty');
  const buf = await mixAudio(S.project, dur, 16000, 1);
  if (!buf) throw new Error('There is no sound on the timeline');
  return buf.getChannelData(0);
}
function wavOf(pcm, rate = 16000) {
  const v = new DataView(new ArrayBuffer(44 + pcm.length * 2)), str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, clamp(pcm[i], -1, 1) * 0x7fff, true);
  return new Blob([v.buffer], { type: 'audio/wav' });
}
const srtTime = (s) => { const [h, m, r] = s.trim().replace(',', '.').split(':'); return +h * 3600 + +m * 60 + parseFloat(r); };
function cuesFromSrt(text) {
  const out = [];
  for (const block of String(text).replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = block.split('\n').filter((l) => l.trim()), i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const [a, b] = lines[i].split('-->'), start = srtTime(a), end = srtTime(b.trim().split(' ')[0]), txt = lines.slice(i + 1).join(' ').trim();
    if (end > start && txt) out.push({ start, end, text: txt });
  }
  return out;
}

/** Words (or long pieces) into short caption lines: a new line after a pause, at a sentence end, or when the line is full. */
export function toLines(pieces, maxChars = 38, maxWords = 7) {
  const words = [];
  for (const p of pieces) {      // a piece with many words gets its time spread over the words by length
    const w = String(p.text).trim().split(/\s+/).filter(Boolean); if (!w.length) continue;
    const total = w.reduce((n, x) => n + x.length + 1, 0); let t = p.start;
    for (const x of w) { const d = (p.end - p.start) * (x.length + 1) / total; words.push({ text: x, start: t, end: t + d }); t += d; }
  }
  const lines = []; let cur = null;
  for (const w of words) {
    const gap = cur ? w.start - cur.end : 0, long = cur && (cur.text.length + 1 + w.text.length > maxChars || cur.n >= maxWords);
    if (!cur || gap > 0.7 || long || /[.!?؟。]$/.test(cur.text)) { cur && lines.push(cur); cur = { text: w.text, start: w.start, end: w.end, n: 1, words: [w] }; }
    else { cur.text += ' ' + w.text; cur.end = w.end; cur.n++; cur.words.push(w); }
  }
  cur && lines.push(cur);
  return lines.map((l, i) => ({ words: l.words, start: l.start, end: Math.max(l.end, l.start + 0.4, i + 1 < lines.length ? Math.min(lines[i + 1].start, l.end + 0.3) : l.end), text: l.text }));
}

/** Runs speech to text and puts the captions on a text track. Resolves to the number of captions added. */
export async function autoCaptions({ lang = 'auto', model, replace = true, style = {}, highlight = null, onStatus = () => {}, onProgress = () => {}, signal = {} }) {
  onStatus('Preparing sound…'); onProgress(0.02);
  const pcm = await speechAudio();
  if (signal.cancel) throw new Error('cancelled');
  const kind = engine();
  let cues;
  if (kind === 'whisper-web') cues = await webWhisper(pcm, lang, model || MODELS['whisper-web'][0][0], onStatus, onProgress, signal);
  else cues = await viaHost(kind, pcm, lang, model || MODELS['whisper-app'][0][0], onStatus, onProgress, signal);
  if (signal.cancel) throw new Error('cancelled');
  const lines = toLines(cues);
  if (!lines.length) throw new Error('No speech was found');
  const p = S.project;
  if (replace) for (const tr of p.tracks) tr.clips = tr.clips.filter((c) => !c.auto);
  for (const l of lines) placeClip({ ...structuredClone(CLIP_DEFAULTS), ...TEXT_DEFAULTS, size: 0.045, y: 0.36, bgOp: 0.55, shadow: 0, bold: true, ...style, id: uid(), type: 'text', auto: true, start: l.start, dur: Math.max(0.2, l.end - l.start), text: l.text,
    words: l.words.map((w) => ({ s: Math.max(0, w.start - l.start), e: Math.max(0.05, w.end - l.start) })), ...(highlight ? { hl: true, hlColor: highlight.color, hlBox: !!highlight.box } : {}) });
  commit(); onProgress(1);
  return lines.length;
}

/** Windows and iPhone: the app does the listening. */
async function viaHost(kind, pcm, lang, model, onStatus, onProgress, signal) {
  return new Promise((resolve, reject) => {
    let id = null;
    const stop = host.listen((m) => {
      if (m.cmd !== 'stt' || (id && m.id !== id)) return;
      if (m.type === 'status') onStatus(m.text);
      else if (m.type === 'progress') onProgress(0.1 + 0.88 * clamp(+m.value || 0, 0, 1));
      else if (m.type === 'done') { stop(); clearInterval(watch); resolve(m.words ? m.words.map((w) => ({ start: w.s, end: w.s + w.d, text: w.t })) : cuesFromSrt(m.srt)); }
      else if (m.type === 'error') { stop(); clearInterval(watch); reject(new Error(m.text || 'Speech to text failed')); }
    });
    const watch = setInterval(() => { if (signal.cancel) { host.send('sttCancel', { id }); stop(); clearInterval(watch); reject(new Error('cancelled')); } }, 300);
    onStatus('Sending the sound to the speech engine…');
    host.sendBlob('stt', wavOf(pcm), { lang, model, locale: APPLE_LOCALE[lang] || 'ar-SA', engine: kind }).then((x) => { id = x; }).catch((e) => { stop(); clearInterval(watch); reject(e); });
  });
}

/** Android and browsers: Whisper in the page. The library and the model download once, then stay cached. */
let asr = null, asrModel = '';
async function webWhisper(pcm, lang, model, onStatus, onProgress, signal) {
  onStatus('Loading the speech engine…');
  let lib;
  try { const url = WEB_LIB; lib = await import(url); } catch { throw new Error('Could not load the speech engine. Connect to the internet once and try again.'); }
  if (!asr || asrModel !== model) {
    lib.env.allowLocalModels = false;
    const files = new Map();
    asr = await lib.pipeline('automatic-speech-recognition', model, {
      dtype: 'q8', device: 'wasm',
      progress_callback: (e) => {
        if (e.status === 'progress' && e.total) { files.set(e.file, [e.loaded, e.total]); let a = 0, b = 0; for (const [l, t] of files.values()) { a += l; b += t; } onStatus('Downloading the speech model (one time only)'); onProgress(0.05 + 0.45 * a / b); }
      },
    }).catch((e) => { asr = null; throw new Error('Could not download the speech model. Check the internet and try again. ' + (e?.message || '')); });
    asrModel = model;
  }
  if (signal.cancel) throw new Error('cancelled');
  onStatus('Writing down the speech…'); onProgress(0.55);
  // Long timelines go in 30-second windows so the progress moves and memory stays low.
  const W = 30 * 16000, out = [];
  for (let o = 0; o < pcm.length; o += W) {
    if (signal.cancel) throw new Error('cancelled');
    const part = pcm.subarray(o, Math.min(pcm.length, o + W)), base = o / 16000;
    let peak = 0; for (let i = 0; i < part.length; i += 64) peak = Math.max(peak, Math.abs(part[i]));
    if (peak > 0.01) {
      const r = await asr(part, { task: 'transcribe', return_timestamps: true, chunk_length_s: 30, ...(lang !== 'auto' ? { language: LANG_NAME[lang] || lang } : {}) });
      for (const c of r.chunks || [{ timestamp: [0, part.length / 16000], text: r.text }]) {
        const [a, b] = c.timestamp; if (c.text?.trim()) out.push({ start: base + (a ?? 0), end: base + (b ?? Math.min(30, part.length / 16000)), text: c.text.trim() });
      }
    }
    onProgress(0.55 + 0.43 * Math.min(1, (o + W) / pcm.length));
  }
  return out;
}

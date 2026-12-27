// Transcription queue: decodes audio to 16 kHz mono and sends it to the Whisper worker.
import * as db from './db.js';

let worker = null;
const waiting = new Map();
const listeners = new Set();
export const state = { busy: false, noteId: null, download: null, threads: null, error: null };

export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const emit = () => listeners.forEach(fn => { try { fn(state); } catch {} });

export function settings() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem('rounds.settings') || '{}'); } catch {}
  // The old 'tiny' (Fast) model dropped and invented sentences in testing, so it is no longer offered.
  if (s.model === 'tiny') s.model = 'small';
  return { model: 'small', language: 'auto', task: 'transcribe', myName: '', ...s };
}
export function saveSettings(s) {
  try { localStorage.setItem('rounds.settings', JSON.stringify(s)); } catch {}
}

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./asr-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.type === 'progress') { state.download = { loaded: data.loaded, total: data.total }; emit(); return; }
    if (data.type === 'ready') { state.download = null; state.threads = data.threads; emit(); return; }
    const w = waiting.get(data.id);
    if (!w) return;
    waiting.delete(data.id);
    state.download = null;
    data.type === 'result' ? w.resolve(data.text) : w.reject(new Error(data.message));
  };
  worker.onerror = e => {
    for (const w of waiting.values()) w.reject(new Error(e.message || 'Speech engine failed to start'));
    waiting.clear();
    worker = null;
  };
  return worker;
}

export async function decodeTo16k(blob) {
  const buf = await blob.arrayBuffer();
  const AC = window.AudioContext || window.webkitAudioContext;
  let audio;
  try {
    const ctx = new AC({ sampleRate: 16000 });
    audio = await ctx.decodeAudioData(buf.slice(0));
    ctx.close();
  } catch {
    // Some browsers refuse a 16 kHz context: decode at the native rate, then resample.
    const ctx = new AC();
    const raw = await ctx.decodeAudioData(buf.slice(0));
    ctx.close();
    const off = new OfflineAudioContext(1, Math.ceil(raw.duration * 16000), 16000);
    const src = off.createBufferSource(); src.buffer = raw; src.connect(off.destination); src.start();
    audio = await off.startRendering();
  }
  if (audio.numberOfChannels === 1) return { pcm: audio.getChannelData(0), duration: audio.duration };
  const a = audio.getChannelData(0), b = audio.getChannelData(1), out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = (a[i] + b[i]) / 2;
  return { pcm: out, duration: audio.duration };
}

function transcribe(pcm, s) {
  return new Promise((resolve, reject) => {
    const id = db.uid();
    waiting.set(id, { resolve, reject });
    getWorker().postMessage({ type: 'transcribe', id, audio: pcm, model: s.model, language: s.language, task: s.task }, [pcm.buffer]);
  });
}

// Process every note that still needs a transcript, oldest first.
let pumping = false;
export async function pump() {
  if (pumping) return;
  pumping = true;
  try {
    for (;;) {
      const pending = (await db.byIndex('notes', 'status', 'pending')).sort((a, b) => a.createdAt - b.createdAt);
      if (!pending.length) break;
      const note = pending[0];
      state.busy = true; state.noteId = note.id; state.error = null; emit();
      note.status = 'working'; await db.put('notes', note); emit();
      try {
        const { pcm, duration } = await decodeTo16k(note.audio);
        if (!note.duration) note.duration = duration;
        const s = settings();
        const text = await transcribe(new Float32Array(pcm), { ...s, ...(note.opts || {}) });
        Object.assign(note, { transcript: text || '(no speech detected)', status: 'done', error: null, transcribedAt: Date.now() });
      } catch (e) {
        const offline = /fetch|network|load failed|NetworkError|trying to load file|could not locate file/i.test(e.message);
        const msg = /decod|EncodingError|Unable to decode/i.test(e.message)
          ? 'This audio format could not be read on this phone. Try converting it to MP3 or M4A.'
          : offline ? 'The speech model could not be downloaded yet. Your recording is saved. Keep the app open on Wi-Fi; it will retry automatically.'
          : e.message;
        Object.assign(note, { status: 'error', error: msg, offline, rawError: e.message });
        state.error = msg;
      }
      await db.put('notes', note);
      state.noteId = null; emit();
    }
  } finally {
    pumping = false; state.busy = false; state.noteId = null; emit();
    scheduleRetry();
  }
}

// Notes left "working" when the app closed go back into the queue.
export async function recover() {
  for (const n of await db.byIndex('notes', 'status', 'working')) { n.status = 'pending'; await db.put('notes', n); }
}

export function preload() { getWorker().postMessage({ type: 'load', model: settings().model }); }

// The model download can fail while the phone is online (busy server, weak Wi-Fi):
// try again after 20 s, then wait longer each time, up to 5 minutes.
const needsModel = n => n.status === 'error' && (n.offline || /trying to load file/i.test(n.rawError || ''));
let retryTimer = null, retryWait = 20000;
async function scheduleRetry() {
  const failed = (await db.all('notes')).some(needsModel);
  if (!failed) { retryWait = 20000; return; }
  if (retryTimer) return;
  retryTimer = setTimeout(() => { retryTimer = null; retryOffline(); }, retryWait);
  retryWait = Math.min(retryWait * 2, 300000);
}

// Retry notes that failed only because the model could not be downloaded.
export async function retryOffline() {
  let n = 0;
  for (const note of await db.all('notes')) if (needsModel(note)) { note.status = 'pending'; await db.put('notes', note); n++; }
  if (n) pump();
}

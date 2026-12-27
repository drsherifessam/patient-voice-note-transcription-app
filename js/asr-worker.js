// Runs Whisper speech recognition on the device, in a background thread.
import { pipeline, env, Tensor } from '../vendor/transformers/transformers.min.js';

env.allowLocalModels = false;
env.useBrowserCache = true; // the model is downloaded once, then kept on the device
env.backends.onnx.wasm.wasmPaths = new URL('../vendor/ort/', import.meta.url).href;
// Several threads when the service worker has made the app cross-origin isolated.
env.backends.onnx.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;

let asr = null, loadedKey = null;

function progressReporter() {
  const files = {};
  return p => {
    if (p.status === 'progress' && p.total) {
      files[p.file] = { loaded: p.loaded, total: p.total };
      let loaded = 0, total = 0;
      for (const f of Object.values(files)) { loaded += f.loaded; total += f.total; }
      self.postMessage({ type: 'progress', loaded, total });
    }
  };
}

let loading = null;
function load(model) {
  const run = () => doLoad(model);
  loading = (loading || Promise.resolve()).then(run, run);
  return loading;
}

async function doLoad(model) {
  if (asr && loadedKey === model) return;
  if (asr) { try { await asr.dispose(); } catch {} asr = null; }
  asr = await pipeline('automatic-speech-recognition', `onnx-community/whisper-${model}`, {
    device: 'wasm', dtype: 'q8', progress_callback: progressReporter(),
  });
  loadedKey = model;
  self.postMessage({ type: 'ready', threads: env.backends.onnx.wasm.numThreads });
}

// The library would silently assume English, so detect the language ourselves:
// one decoder step on the first 30 s, comparing the English and Arabic language tokens.
const CANDIDATES = { en: 'english', ar: 'arabic' };
async function detectLanguage(audio) {
  try {
    const { input_features } = await asr.processor(audio.subarray(0, 16000 * 30));
    const gc = asr.model.generation_config;
    const start = new Tensor('int64', BigInt64Array.from([BigInt(gc.decoder_start_token_id)]), [1, 1]);
    const { logits } = await asr.model({ input_features, decoder_input_ids: start });
    const row = logits.data, vocab = logits.dims.at(-1), off = row.length - vocab;
    let best = 'english', bestScore = -Infinity;
    for (const [code, name] of Object.entries(CANDIDATES)) {
      const id = gc.lang_to_id?.[`<|${code}|>`];
      if (id != null && row[off + id] > bestScore) { bestScore = row[off + id]; best = name; }
    }
    return best;
  } catch (e) {
    lastDetectError = e?.message || String(e);
    return 'english';
  }
}
let lastDetectError = null;

// Whisper sometimes gets stuck repeating a phrase on unclear audio: keep one copy.
function collapseLoops(t) {
  let prev;
  do { prev = t; t = t.replace(/(\S.{2,80}?)(?:[\s,.،]+\1){2,}/gu, '$1 […]'); } while (t !== prev);
  return t;
}

self.onmessage = async ({ data }) => {
  const { type, id } = data;
  try {
    if (type === 'load') { await load(data.model); return; }
    if (type === 'transcribe') {
      await load(data.model);
      const opts = { chunk_length_s: 30, stride_length_s: 5, task: data.task || 'transcribe', max_new_tokens: 220 };
      opts.language = data.language && data.language !== 'auto' ? data.language : await detectLanguage(data.audio);
      const out = await asr(data.audio, opts);
      const text = collapseLoops((Array.isArray(out) ? out.map(o => o.text).join(' ') : out.text || '').trim());
      self.postMessage({ type: 'result', id, text, language: opts.language, detectError: lastDetectError });
    }
  } catch (e) {
    self.postMessage({ type: 'error', id, message: e?.message || String(e) });
  }
};

// Reads a patient label photo on the device (Tesseract, English + Arabic)
// and guesses the name, MRN and date of admission. The doctor always confirms.
const base = new URL('../vendor/tesseract/', import.meta.url).href;
let workerP = null;

function loadScript(src) {
  return new Promise((res, rej) => {
    if (window.Tesseract) return res();
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load the label reader'));
    document.head.appendChild(s);
  });
}

async function getWorker(onProgress) {
  if (!workerP) {
    workerP = (async () => {
      await loadScript(base + 'tesseract.min.js');
      return window.Tesseract.createWorker(['eng', 'ara'], 1, {
        workerPath: base + 'worker.min.js',
        corePath: base + 'core',
        langPath: base + 'lang',
        gzip: true,
        logger: m => onProgress?.(m),
      });
    })();
    workerP.catch(() => { workerP = null; });
  }
  return workerP;
}

// Resize big phone photos so OCR stays quick, and keep a compact JPEG for storage.
export async function prepareImage(file, max = 1800) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(file));
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
  return { canvas: c, blob };
}

export async function readLabel(canvas, onProgress) {
  const w = await getWorker(onProgress);
  const { data } = await w.recognize(canvas);
  return { text: data.text || '', fields: parseLabel(data.text || '') };
}

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const normDigits = s => s.replace(/[٠-٩]/g, d => AR_DIGITS.indexOf(d));

function toISO(d, m, y) {
  d = +d; m = +m; y = +y;
  if (y < 100) y += 2000;
  if (m > 12 && d <= 12) [d, m] = [m, d];
  if (!(d >= 1 && d <= 31 && m >= 1 && m <= 12 && y >= 1990 && y <= 2100)) return '';
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

function findDate(s) {
  let m = s.match(/(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/);
  if (m) return toISO(m[3], m[2], m[1]);
  m = s.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
  if (m) return toISO(m[1], m[2], m[3]); // Egyptian labels: day / month / year
  m = s.match(/(\d{1,2})[\s\-]*([A-Za-z]{3})[a-z]*[\s\-,]*(\d{2,4})/);
  if (m && MONTHS[m[2].toLowerCase()]) return toISO(m[1], MONTHS[m[2].toLowerCase()], m[3]);
  return '';
}

export function parseLabel(raw) {
  const text = normDigits(raw);
  const lines = text.split(/\n+/).map(l => l.trim()).filter(Boolean);
  const out = { name: '', mrn: '', admitDate: '' };
  const after = (line, re) => line.replace(re, '').replace(/^[\s:：.\-#]+/, '').trim();

  for (const line of lines) {
    if (!out.name && /(^|\b)(patient\s*)?name\b|الاسم|اسم المريض/i.test(line)) {
      out.name = after(line, /.*?(patient\s*name|name|اسم المريض|الاسم)/i)
        .replace(/\b(MRN|ID|Age|Sex|DOB|Date)\b.*$/i, '').trim();
    }
    if (!out.mrn && /\b(MRN|M\.R\.N|med(ical)?\s*rec(ord)?|file\s*(no|number|#)|hosp(ital)?\s*(no|id)|patient\s*id|reg(istration)?\s*no)\b|رقم الملف|رقم المريض|كود/i.test(line)) {
      const m = after(line, /.*?(MRN|M\.R\.N\.?|med(ical)?\s*rec(ord)?\s*(no|number)?|file\s*(no|number|#)|hosp(ital)?\s*(no|id)|patient\s*id|reg(istration)?\s*no|رقم الملف|رقم المريض|كود)/i)
        .match(/[A-Z]{0,3}[-\s]?\d[\d\-\/]{2,}/i);
      if (m) out.mrn = m[0].replace(/\s/g, '');
    }
    if (!out.admitDate && /\b(adm(ission|itted|\.)?|DOA|date\s*of\s*adm)|تاريخ الدخول|الدخول/i.test(line)) {
      out.admitDate = findDate(line);
    }
  }
  if (!out.mrn) {
    // Fall back to the longest run of 5–12 digits that is not part of a date or phone number.
    const runs = (text.match(/(?<![\d\/\-.])\d{5,12}(?![\d\/\-.])/g) || []).filter(r => !/^01[0125]\d{8}$/.test(r));
    if (runs.length) out.mrn = runs.sort((a, b) => b.length - a.length)[0];
  }
  if (!out.admitDate) out.admitDate = findDate(text);
  if (!out.name) {
    const cand = lines.find(l => /^[A-Za-z\u0600-\u06FF][A-Za-z\u0600-\u06FF .'\-]{5,}$/.test(l) && l.split(/\s+/).length >= 2 && !/hospital|مستشفى|date|ward|dept|unit/i.test(l));
    if (cand) out.name = cand;
  }
  out.name = out.name.replace(/\s{2,}/g, ' ').slice(0, 80);
  return out;
}

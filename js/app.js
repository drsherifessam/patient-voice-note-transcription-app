import * as db from './db.js';
import * as asr from './asr.js';
import * as inbox from './inbox.js';

// ---------- helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const view = $('#view');
let urls = [];
const blobUrl = b => { const u = URL.createObjectURL(b); urls.push(u); return u; };
const freeUrls = () => { urls.forEach(u => URL.revokeObjectURL(u)); urls = []; };

const pad = n => String(n).padStart(2, '0');
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const parseISO = s => { if (!s) return null; const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const fmtDate = s => { const d = parseISO(s); return d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''; };
const fmtTime = t => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const fmtDay = t => {
  const d = new Date(t), now = new Date();
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
};
const fmtDur = s => s ? `${Math.floor(s / 60)}:${pad(Math.round(s % 60))}` : '';
const fmtMB = b => (b / 1048576).toFixed(b > 1e8 ? 0 : 1) + ' MB';
const ago = t => {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'now'; if (m < 60) return m + 'm'; const h = Math.round(m / 60);
  if (h < 24) return h + 'h'; return Math.round(h / 24) + 'd';
};
const admitDay = s => { const d = parseISO(s); if (!d) return ''; const n = Math.floor((new Date().setHours(0, 0, 0, 0) - d) / 864e5) + 1; return n >= 1 ? `Day ${n}` : ''; };
const isArabic = s => /[\u0600-\u06FF]/.test(s || '') && ((s.match(/[\u0600-\u06FF]/g) || []).length > (s.match(/[A-Za-z]/g) || []).length);
const initials = s => (s || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();

function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), ms);
}

const sheetEl = $('#sheet');
function openSheet(html, onClose) {
  sheetEl.innerHTML = `<div class="panel" role="dialog" aria-modal="true">${html}</div>`;
  sheetEl.hidden = false;
  sheetEl.onclick = e => { if (e.target === sheetEl && !sheetEl.dataset.lock) closeSheet(); };
  sheetEl._onClose = onClose;
  setTimeout(() => $('input,textarea,button', sheetEl)?.focus({ preventScroll: true }), 50);
  return $('.panel', sheetEl);
}
function closeSheet() {
  sheetEl.hidden = true; sheetEl.innerHTML = ''; delete sheetEl.dataset.lock;
  const f = sheetEl._onClose; sheetEl._onClose = null; f?.();
}
function ask(title, body, okLabel = 'Delete', danger = true) {
  return new Promise(res => {
    const p = openSheet(`<h2>${esc(title)}</h2><p>${esc(body)}</p>
      <div class="btnrow"><button class="btn" data-a="no">Cancel</button><button class="btn ${danger ? 'rec' : 'primary'}" data-a="yes">${esc(okLabel)}</button></div>`, () => res(false));
    p.addEventListener('click', e => { const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return; sheetEl._onClose = null; closeSheet(); res(a === 'yes'); });
  });
}

async function saveOrShareFile(blob, name, title) {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

const ICON = {
  gear: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  folder: '<svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor"><path d="M3 6.5A2.5 2.5 0 0 1 5.5 4h4l2 2.5h7A2.5 2.5 0 0 1 21 9v8.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/></svg>',
  mic: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/></svg>',
  inbox: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 13l2.5-8h11L20 13v6H4z"/><path d="M4 13h5a3 3 0 0 0 6 0h5"/></svg>',
  edit: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
};

// ---------- where a recording came from ----------
// source: 'me' (dictated here), 'colleague' (a voice note sent to you) or 'call' (a recorded phone call)
const KIND = { colleague: 'colleague', call: 'recorded call' };
const speaker = (n, me) => n.from || (n.source === 'colleague' ? 'Colleague' : n.source === 'call' ? 'Phone call' : me);
const speakerLine = (n, me) => speaker(n, me) + (KIND[n.source] ? ` (${KIND[n.source]})` : '');
const kindPicker = name => `<div class="seg" role="radiogroup" aria-label="Type of recording">
  <label><input type="radio" name="${name}" value="colleague" checked><span>Voice note</span></label>
  <label><input type="radio" name="${name}" value="call"><span>Recorded call</span></label></div>`;
const fromLabel = kind => kind === 'call' ? 'Call with' : 'From (colleague)';

// ---------- routing ----------
const bar = { title: $('#title'), back: $('#back'), right: $('#barRight') };
let current = { name: 'home' };
let backTo = '#home';
const navStack = [];
bar.back.onclick = () => {
  if (navStack.length > 1 && navStack[navStack.length - 2] === backTo) history.back();
  else location.replace(backTo);
};

function setBar(title, back, right = '') {
  bar.title.textContent = title;
  backTo = back || '#home';
  bar.back.hidden = !back;
  bar.right.innerHTML = right;
  document.title = title === 'Rounds' ? 'Rounds' : `${title} · Rounds`;
}

async function route() {
  const h = location.hash.slice(1) || 'home';
  const tag = '#' + h;
  if (navStack[navStack.length - 2] === tag) navStack.pop();
  else if (navStack[navStack.length - 1] !== tag) navStack.push(tag);
  const [name, ...rest] = h.split('-');
  const id = rest.join('-');
  current = { name, id };
  freeUrls();
  $('.dock')?.remove(); $('.fab')?.remove();
  try {
    if (name === 'folder') await renderFolder(id);
    else if (name === 'patient') await renderPatient(id);
    else if (name === 'new') await renderForm(null, id);
    else if (name === 'edit') await renderForm(id);
    else if (name === 'settings') await renderSettings();
    else if (name === 'inbox') await renderInbox();
    else await renderHome();
  } catch (e) {
    console.error(e);
    view.innerHTML = `<p class="empty">Something went wrong: ${esc(e.message)}</p>`;
  }
  view.focus({ preventScroll: true });
}
window.addEventListener('hashchange', () => { window.scrollTo(0, 0); route(); });

// ---------- home ----------
async function renderHome() {
  setBar('Rounds', null, `<button class="icon" id="goSettings" aria-label="Settings">${ICON.gear}</button>`);
  $('#goSettings').onclick = () => location.hash = '#settings';
  const [folders, patients, notes, shared] = await Promise.all([db.folders(), db.all('patients'), db.all('notes'), inbox.list()]);
  const active = patients.filter(p => p.status !== 'discharged');
  const lastNote = {};
  notes.forEach(n => { lastNote[n.patientId] = Math.max(lastNote[n.patientId] || 0, n.createdAt); });
  const fmap = Object.fromEntries(folders.map(f => [f.id, f]));
  const recent = [...active].sort((a, b) => (lastNote[b.id] || b.updatedAt) - (lastNote[a.id] || a.updatedAt)).slice(0, 8);

  view.innerHTML = `
    ${shared.length ? `<a class="banner" href="#inbox">${ICON.inbox}<b>${shared.length} shared recording${shared.length > 1 ? 's' : ''} to file</b><span class="btn primary">File</span></a>` : ''}
    <div class="search"><input type="search" id="q" placeholder="Search patients by name or MRN" aria-label="Search patients" autocomplete="off"></div>
    <div id="results" hidden></div>
    <div id="homeMain">
      <h3>Hospitals</h3>
      <div class="tiles">
        ${folders.map(f => {
          const n = active.filter(p => p.folderId === f.id).length;
          return `<button class="tile" style="--c:${esc(f.color)}" data-f="${esc(f.id)}">${ICON.folder}<b>${esc(f.name)}</b><span>${n} patient${n === 1 ? '' : 's'}</span></button>`;
        }).join('')}
      </div>
      <h3>Recent patients</h3>
      ${recent.length ? `<div class="list">${recent.map(p => patientRow(p, fmap[p.folderId], lastNote[p.id])).join('')}</div>`
        : `<div class="list"><p class="empty">No patients yet. Tap <b>New patient</b> and photograph their label.</p></div>`}
    </div>`;
  $$('.tile[data-f]').forEach(b => b.onclick = () => location.hash = '#folder-' + b.dataset.f);
  const q = $('#q');
  q.oninput = () => {
    const s = q.value.trim().toLowerCase();
    $('#homeMain').hidden = !!s; $('#results').hidden = !s;
    if (!s) return;
    const hits = patients.filter(p => (p.name || '').toLowerCase().includes(s) || (p.mrn || '').toLowerCase().includes(s));
    $('#results').innerHTML = hits.length ? `<div class="list">${hits.map(p => patientRow(p, fmap[p.folderId], lastNote[p.id])).join('')}</div>` : `<p class="empty">No patient matches “${esc(q.value)}”.</p>`;
  };
  addFab('#new');
}

function patientRow(p, f, last) {
  const bits = [p.mrn && `MRN ${p.mrn}`, p.ward, admitDay(p.admitDate)].filter(Boolean).join(' · ');
  return `<a class="row" href="#patient-${esc(p.id)}" style="--c:${esc(f?.color || '#999')}"><span class="dot"></span>
    <span class="main"><b dir="auto">${esc(p.name || 'Unnamed patient')}</b><span>${esc(f?.name || '')}${bits ? ' · ' + esc(bits) : ''}</span></span>
    <span class="side">${p.status === 'discharged' ? 'Discharged' : last ? ago(last) : ''}</span></a>`;
}

function addFab(href) {
  const a = document.createElement('a');
  a.className = 'btn primary fab'; a.href = href; a.textContent = '+ New patient';
  document.body.appendChild(a);
}

// ---------- folder ----------
async function renderFolder(id) {
  const f = await db.get('folders', id);
  if (!f) { location.hash = '#home'; return; }
  setBar(f.name, '#home');
  const [patients, notes] = await Promise.all([db.byIndex('patients', 'folderId', id), db.all('notes')]);
  const lastNote = {};
  notes.forEach(n => { lastNote[n.patientId] = Math.max(lastNote[n.patientId] || 0, n.createdAt); });
  const sortFn = (a, b) => (lastNote[b.id] || b.updatedAt) - (lastNote[a.id] || a.updatedAt);
  const active = patients.filter(p => p.status !== 'discharged').sort(sortFn);
  const gone = patients.filter(p => p.status === 'discharged').sort((a, b) => (b.dischargedAt || 0) - (a.dischargedAt || 0));
  view.innerHTML = `
    <div class="band" style="--c:${esc(f.color)}"><b>${esc(f.name)}</b><span>${active.length} current patient${active.length === 1 ? '' : 's'}</span></div>
    ${active.length ? `<div class="list">${active.map(p => patientRow(p, f, lastNote[p.id])).join('')}</div>`
      : `<div class="list"><p class="empty">No current patients at ${esc(f.name)}.</p></div>`}
    ${gone.length ? `<details><summary><h3 style="display:inline-block">Discharged (${gone.length})</h3></summary><div class="list">${gone.map(p => patientRow(p, f, lastNote[p.id])).join('')}</div></details>` : ''}`;
  addFab('#new-' + id);
}

// ---------- new / edit patient ----------
async function renderForm(editId, folderId) {
  const folders = await db.folders();
  const p = editId ? await db.get('patients', editId) : null;
  if (editId && !p) { location.hash = '#home'; return; }
  const draft = p ? { ...p } : { id: db.uid(), folderId: folderId || folders[0]?.id, name: '', mrn: '', admitDate: todayISO(), ward: '', diagnosis: '', labelPhoto: null, labelText: '' };
  setBar(p ? 'Edit patient' : 'New patient', p ? '#patient-' + p.id : (folderId ? '#folder-' + folderId : '#home'));

  view.innerHTML = `
    <div class="snap ${draft.labelPhoto ? 'has' : ''}" id="snap">
      <div id="snapEmpty" ${draft.labelPhoto ? 'hidden' : ''}>
        <p style="margin:0 0 6px"><b>Photograph the patient label</b><br><span class="small">Name, MRN and admission date are read from it.</span></p>
        <div class="btnrow" style="justify-content:center;margin-top:8px">
          <label class="btn primary">Take photo<input type="file" accept="image/*" capture="environment" id="cam" hidden></label>
          <label class="btn">From gallery<input type="file" accept="image/*" id="gal" hidden></label>
        </div>
      </div>
      <div class="ocr" id="ocrStatus" hidden></div>
    </div>
    <div class="btnrow" id="retakeRow" ${draft.labelPhoto ? '' : 'hidden'} style="margin-top:10px">
      <label class="btn">Retake photo<input type="file" accept="image/*" capture="environment" id="cam2" hidden></label>
      <button class="btn" id="reread" type="button">Read label again</button>
    </div>
    <form id="pform" autocomplete="off">
      <label class="f" for="fName">Patient name</label>
      <input type="text" id="fName" dir="auto" value="${esc(draft.name)}" required>
      <label class="f" for="fMrn">MRN</label>
      <input type="text" id="fMrn" value="${esc(draft.mrn)}" inputmode="text" autocapitalize="characters">
      <label class="f" for="fAdmit">Date of admission</label>
      <input type="date" id="fAdmit" value="${esc(draft.admitDate)}">
      <label class="f" for="fFolder">Hospital</label>
      <select id="fFolder">${folders.map(f => `<option value="${esc(f.id)}" ${f.id === draft.folderId ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select>
      <label class="f" for="fWard">Ward / bed <span class="muted">(optional)</span></label>
      <input type="text" id="fWard" value="${esc(draft.ward)}">
      <label class="f" for="fDx">Diagnosis <span class="muted">(optional)</span></label>
      <input type="text" id="fDx" dir="auto" value="${esc(draft.diagnosis)}">
      <details id="rawBox" ${draft.labelText ? '' : 'hidden'} style="margin-top:14px"><summary class="small muted">Text read from the label</summary><div class="ocrtext" id="rawText" dir="auto">${esc(draft.labelText)}</div></details>
      <div class="btnrow"><button class="btn primary block" type="submit">${p ? 'Save changes' : 'Create patient file'}</button></div>
      ${p ? `<div class="btnrow">
        <button class="btn" type="button" id="discharge">${p.status === 'discharged' ? 'Mark as current patient' : 'Mark as discharged'}</button>
        <button class="btn danger" type="button" id="delP">Delete patient</button></div>` : ''}
    </form>`;

  const snap = $('#snap');
  const showPhoto = blob => {
    snap.style.backgroundImage = `url("${blobUrl(blob)}")`;
    snap.classList.add('has'); $('#snapEmpty').hidden = true; $('#retakeRow').hidden = false;
  };
  if (draft.labelPhoto) showPhoto(draft.labelPhoto);

  let ocrCanvas = null;
  const runOCR = async () => {
    const st = $('#ocrStatus'); st.hidden = false; st.textContent = 'Reading label…';
    try {
      const ocr = await import('./ocr.js');
      if (!ocrCanvas) ocrCanvas = (await ocr.prepareImage(draft.labelPhoto)).canvas;
      const { text, fields } = await ocr.readLabel(ocrCanvas, m => {
        if (m.status === 'recognizing text') st.textContent = `Reading label… ${Math.round(m.progress * 100)}%`;
        else if (/load/i.test(m.status)) st.textContent = 'Preparing label reader…';
      });
      draft.labelText = text.trim();
      $('#rawText').textContent = draft.labelText; $('#rawBox').hidden = !draft.labelText;
      const fill = (el, v) => { if (v) { el.value = v; el.classList.add('found'); } };
      fill($('#fName'), fields.name); fill($('#fMrn'), fields.mrn); fill($('#fAdmit'), fields.admitDate);
      const got = [fields.name && 'name', fields.mrn && 'MRN', fields.admitDate && 'admission date'].filter(Boolean);
      st.textContent = got.length ? `Found ${got.join(', ')}. Check the highlighted fields.` : 'Could not read the label clearly. Please type the details.';
      setTimeout(() => { st.hidden = true; }, 5000);
    } catch (e) {
      st.textContent = 'Label reader failed: ' + e.message;
    }
  };
  const onPhoto = async e => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    const ocr = await import('./ocr.js');
    const { canvas, blob } = await ocr.prepareImage(file);
    ocrCanvas = canvas; draft.labelPhoto = blob;
    showPhoto(blob);
    runOCR();
  };
  ['#cam', '#gal', '#cam2'].forEach(s => $(s).onchange = onPhoto);
  $('#reread').onclick = () => draft.labelPhoto && runOCR();
  $$('#pform input').forEach(i => i.addEventListener('input', () => i.classList.remove('found')));

  $('#pform').onsubmit = async e => {
    e.preventDefault();
    Object.assign(draft, {
      name: $('#fName').value.trim(), mrn: $('#fMrn').value.trim(), admitDate: $('#fAdmit').value,
      folderId: $('#fFolder').value, ward: $('#fWard').value.trim(), diagnosis: $('#fDx').value.trim(),
      updatedAt: Date.now(),
    });
    if (!draft.name) { $('#fName').focus(); toast('Please enter the patient name'); return; }
    if (!p) { draft.createdAt = Date.now(); draft.status = 'active'; }
    await db.put('patients', draft);
    toast(p ? 'Saved' : 'Patient file created');
    location.replace('#patient-' + draft.id);
  };
  if (p) {
    $('#discharge').onclick = async () => {
      p.status = p.status === 'discharged' ? 'active' : 'discharged';
      p.dischargedAt = p.status === 'discharged' ? Date.now() : null;
      p.updatedAt = Date.now();
      await db.put('patients', p);
      toast(p.status === 'discharged' ? 'Marked as discharged' : 'Marked as current');
      location.replace('#patient-' + p.id);
    };
    $('#delP').onclick = async () => {
      if (!await ask('Delete this patient?', `${p.name}'s file, label photo and every voice note will be removed from this phone. This cannot be undone.`)) return;
      await db.deletePatient(p.id);
      toast('Patient deleted');
      location.replace('#folder-' + p.folderId);
    };
  }
}

// ---------- patient file ----------
async function renderPatient(id) {
  const p = await db.get('patients', id);
  if (!p) { location.hash = '#home'; return; }
  const f = await db.get('folders', p.folderId);
  setBar(p.name || 'Patient', '#folder-' + p.folderId, `<button class="icon" id="editP" aria-label="Edit patient">${ICON.edit}</button>`);
  $('#editP').onclick = () => location.hash = '#edit-' + p.id;
  const photo = p.labelPhoto ? blobUrl(p.labelPhoto) : '';
  view.innerHTML = `
    <section class="ph">
      <button class="photo" id="photo" ${photo ? `style="background-image:url('${photo}')" aria-label="View label photo"` : 'aria-label="Add label photo"'}>${photo ? '' : 'No label photo'}</button>
      <div class="who">
        <b dir="auto">${esc(p.name)}</b>
        <span class="chip" style="--c:${esc(f?.color || '#999')}">${esc(f?.name || '')}</span>
        ${p.status === 'discharged' ? '<span class="chip grey">Discharged</span>' : ''}
        <dl>
          ${p.mrn ? `<dt>MRN</dt><dd>${esc(p.mrn)}</dd>` : ''}
          ${p.admitDate ? `<dt>Admitted</dt><dd>${esc(fmtDate(p.admitDate))}${p.status !== 'discharged' && admitDay(p.admitDate) ? ` · ${admitDay(p.admitDate)}` : ''}</dd>` : ''}
          ${p.ward ? `<dt>Ward</dt><dd>${esc(p.ward)}</dd>` : ''}
          ${p.diagnosis ? `<dt>Dx</dt><dd dir="auto">${esc(p.diagnosis)}</dd>` : ''}
        </dl>
      </div>
    </section>
    <div class="tools">
      <button class="btn" id="exportP">Share / export</button>
      <button class="btn" id="printP">Print / PDF</button>
      <button class="btn" id="copyP">Copy all text</button>
    </div>
    <div id="notes"></div>`;
  $('#photo').onclick = () => photo ? showImage(photo) : (location.hash = '#edit-' + p.id);
  $('#exportP').onclick = () => exportPatient(p, f);
  $('#printP').onclick = () => printPatient(p, f);
  $('#copyP').onclick = async () => {
    try { await navigator.clipboard.writeText(await patientText(p, f)); toast('Copied the whole file'); }
    catch { toast('Copy is not allowed here. Use Share instead.'); }
  };

  const dock = document.createElement('div');
  dock.className = 'dock';
  dock.innerHTML = `<button class="btn rec" id="recBtn">${ICON.mic} Record note</button><button class="btn" id="addCol">+ Add recording</button>`;
  document.body.appendChild(dock);
  $('#recBtn').onclick = () => recordNote(p);
  $('#addCol').onclick = () => addColleagueNotes(p);
  await renderNotes(p);
}

const playing = new Map(); // keep audio URLs stable between note refreshes
async function renderNotes(p) {
  const box = $('#notes');
  if (!box) return;
  const notes = (await db.byIndex('notes', 'patientId', p.id)).sort((a, b) => b.recordedAt - a.recordedAt);
  if (!notes.length) {
    box.innerHTML = `<div class="card" style="margin-top:16px"><p class="empty" style="padding:8px">No notes yet.<br>Tap <b>Record note</b> to dictate, or <b>Add recording</b> to import a voice note sent to you (WhatsApp, Telegram, email) or a recorded phone call.</p></div>`;
    return;
  }
  // Leave a note alone while its transcript is being edited.
  const editing = $('.note textarea', box)?.closest('.note')?.dataset.id;
  if (editing) return;
  let day = '', html = '';
  for (const n of notes) {
    const d = fmtDay(n.recordedAt);
    if (d !== day) { html += `<div class="day">${esc(d)}</div>`; day = d; }
    if (!playing.has(n.id)) playing.set(n.id, URL.createObjectURL(n.audio));
    const col = n.source !== 'me';
    const who = speaker(n, 'You');
    const ar = isArabic(n.transcript);
    let body;
    if (n.status === 'done') body = `<p class="tx" dir="${ar ? 'rtl' : 'auto'}">${esc(n.transcript)}</p>`;
    else if (n.status === 'working') body = `<div class="st"><span class="spin"></span>Transcribing…</div>`;
    else if (n.status === 'pending') body = `<div class="st"><span class="spin" style="opacity:.4;animation:none"></span>Waiting to transcribe</div>`;
    else body = `<div class="st err">Could not transcribe: ${esc(n.error || 'unknown error')}</div>`;
    html += `<article class="note" data-id="${esc(n.id)}">
      <header><span class="av ${col ? 'col' : ''}">${esc(initials(who))}</span>
        <span class="meta"><b dir="auto">${esc(who)}${col ? ` <span class="muted" style="font-weight:500">· ${KIND[n.source] || ''}</span>` : ''}</b>
        <span class="muted">${fmtTime(n.recordedAt)}${n.duration ? ' · ' + fmtDur(n.duration) : ''}${n.edited ? ' · edited' : ''}${n.opts?.task === 'translate' ? ' · translated' : ''}</span></span></header>
      <audio controls preload="metadata" src="${playing.get(n.id)}"></audio>
      ${body}
      <div class="acts">
        ${n.status === 'done' ? '<button data-a="edit">Edit text</button>' : ''}
        ${n.status === 'done' || n.status === 'error' ? '<button data-a="redo">Transcribe again</button><button data-a="tr">Translate to English</button>' : ''}
        <button data-a="del">Delete</button>
      </div></article>`;
  }
  box.innerHTML = html;
  box.onclick = async e => {
    const btn = e.target.closest('button[data-a]'); if (!btn) return;
    const card = btn.closest('.note'); const n = await db.get('notes', card.dataset.id); if (!n) return;
    const a = btn.dataset.a;
    if (a === 'del') {
      if (!await ask('Delete this voice note?', 'The recording and its transcript will be removed.')) return;
      await db.del('notes', n.id); toast('Note deleted'); renderNotes(p);
    } else if (a === 'redo' || a === 'tr') {
      n.status = 'pending'; n.opts = a === 'tr' ? { task: 'translate', language: 'auto' } : null; n.edited = false;
      await db.put('notes', n); renderNotes(p); asr.pump();
    } else if (a === 'edit') {
      const tx = $('.tx', card);
      const ta = document.createElement('textarea');
      ta.value = n.transcript; ta.dir = 'auto';
      tx.replaceWith(ta);
      $('.acts', card).innerHTML = '<button data-a="save" style="background:var(--accent);color:#fff;border-color:var(--accent)">Save</button><button data-a="cancel">Cancel</button>';
      ta.focus();
    } else if (a === 'save') {
      n.transcript = $('textarea', card).value.trim(); n.edited = true;
      await db.put('notes', n); $('textarea', card).remove(); toast('Saved'); renderNotes(p);
    } else if (a === 'cancel') {
      $('textarea', card).remove(); renderNotes(p);
    }
  };
}

function showImage(src) {
  const v = document.createElement('div');
  v.className = 'viewer';
  v.innerHTML = `<img src="${src}" alt="Patient label"><button class="icon" aria-label="Close">✕</button>`;
  v.onclick = () => v.remove();
  document.body.appendChild(v);
}

// ---------- recording ----------
async function recordNote(p) {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    toast('This browser cannot record audio. Open Rounds in Chrome or Safari.'); return;
  }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } }); }
  catch (e) { toast(e.name === 'NotAllowedError' ? 'Microphone access was refused. Allow it in your browser settings.' : 'Could not start the microphone.'); return; }
  const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'].find(m => MediaRecorder.isTypeSupported?.(m)) || '';
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks = [];
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  let wake = null;
  try { wake = await navigator.wakeLock?.request('screen'); } catch {}

  const panel = openSheet(`<div class="recview">
      <p class="muted" style="margin:0 0 8px"><span class="recdot"></span>Recording for <b dir="auto">${esc(p.name)}</b></p>
      <div class="clock" id="clock">0:00</div>
      <div class="level" id="level">${'<i></i>'.repeat(24)}</div>
      <div class="btnrow"><button class="btn" id="recCancel">Discard</button><button class="btn rec" id="recStop">Stop &amp; save</button></div>
    </div>`);
  sheetEl.dataset.lock = '1';

  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = new AC();
  const an = ac.createAnalyser(); an.fftSize = 64;
  ac.createMediaStreamSource(stream).connect(an);
  const bars = $$('#level i', panel), data = new Uint8Array(an.frequencyBinCount);
  const t0 = Date.now();
  let raf;
  const tick = () => {
    const s = (Date.now() - t0) / 1000;
    $('#clock', panel).textContent = fmtDur(s) || '0:00';
    an.getByteFrequencyData(data);
    bars.forEach((b, i) => { b.style.height = Math.max(6, (data[i % data.length] / 255) * 64) + 'px'; });
    raf = requestAnimationFrame(tick);
  };
  tick();
  rec.start(1000);

  const finish = save => new Promise(res => {
    cancelAnimationFrame(raf);
    rec.onstop = async () => {
      stream.getTracks().forEach(t => t.stop()); ac.close(); try { wake?.release(); } catch {}
      sheetEl._onClose = null; closeSheet();
      if (save && chunks.length) {
        const blob = new Blob(chunks, { type: rec.mimeType || mime || 'audio/webm' });
        const now = Date.now();
        await db.put('notes', { id: db.uid(), patientId: p.id, audio: blob, mime: blob.type, duration: (now - t0) / 1000,
          source: 'me', from: asr.settings().myName || '', recordedAt: t0, createdAt: now, status: 'pending', transcript: '' });
        p.updatedAt = now; await db.put('patients', p);
        toast('Saved. Transcribing on your phone…');
        await renderNotes(p); asr.pump();
      }
      res();
    };
    rec.stop();
  });
  $('#recStop', panel).onclick = () => finish(true);
  $('#recCancel', panel).onclick = () => finish(false);
}

// ---------- voice notes from colleagues and recorded calls ----------
async function colleagueNames() {
  const names = new Set();
  (await db.all('notes')).forEach(n => n.source !== 'me' && n.from && names.add(n.from));
  return [...names].sort();
}
const AUDIO_ACCEPT = 'audio/*,.opus,.ogg,.oga,.m4a,.mp3,.aac,.wav,.webm,.mp4,.3gp,.amr,.caf';

async function addColleagueNotes(p) {
  const names = await colleagueNames();
  const panel = openSheet(`<h2>Add a recording</h2>
    ${kindPicker('colKind')}
    <p class="small muted" id="colHelp"></p>
    <label class="btn primary block" style="cursor:pointer">Choose audio file(s)<input type="file" id="colFiles" accept="${AUDIO_ACCEPT}" multiple hidden></label>
    <p id="colPicked" class="small muted"></p>
    <label class="f" for="colFrom" id="colFromL"></label>
    <input type="text" id="colFrom" list="colNames" dir="auto" placeholder="e.g. Dr. Ahmed" value="${esc(names[0] || '')}">
    <datalist id="colNames">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
    <div class="btnrow"><button class="btn" id="colCancel">Cancel</button><button class="btn primary" id="colSave" disabled>Add &amp; transcribe</button></div>`);
  let files = [];
  const kind = () => $('[name=colKind]:checked', panel).value;
  const showKind = () => {
    $('#colFromL', panel).textContent = fromLabel(kind());
    $('#colHelp', panel).innerHTML = kind() === 'call'
      ? "Pick the call from your phone's saved call recordings. On Android you can also use <b>Share → Rounds</b> from the app that recorded it."
      : 'Save the voice note from WhatsApp, Telegram or email to your phone, then pick it here. On Android you can also use <b>Share → Rounds</b> straight from WhatsApp.';
  };
  $$('[name=colKind]', panel).forEach(r => r.onchange = showKind);
  showKind();
  $('#colFiles', panel).onchange = e => {
    files = [...e.target.files];
    $('#colPicked', panel).textContent = files.map(f => `${f.name} (${fmtMB(f.size)})`).join(', ');
    $('#colSave', panel).disabled = !files.length;
  };
  $('#colCancel', panel).onclick = closeSheet;
  $('#colSave', panel).onclick = async () => {
    const source = kind();
    const from = $('#colFrom', panel).value.trim() || (source === 'call' ? '' : 'Colleague');
    for (const [i, f] of files.entries()) {
      await db.put('notes', { id: db.uid(), patientId: p.id, audio: f, mime: f.type, duration: 0, source, from,
        fileName: f.name, recordedAt: f.lastModified || Date.now(), createdAt: Date.now() + i, status: 'pending', transcript: '' });
    }
    p.updatedAt = Date.now(); await db.put('patients', p);
    closeSheet(); toast(`${files.length} recording${files.length > 1 ? 's' : ''} added. Transcribing…`);
    await renderNotes(p); asr.pump();
  };
}

// ---------- shared inbox ----------
async function renderInbox() {
  setBar('Shared recordings', '#home');
  const [items, patients, folders, names] = await Promise.all([inbox.list(), db.all('patients'), db.folders(), colleagueNames()]);
  if (!items.length) {
    view.innerHTML = `<p class="empty">Nothing waiting. On Android, share a voice note from WhatsApp, or a recorded call, and choose <b>Rounds</b>; it will appear here for you to file.</p>`;
    return;
  }
  const active = patients.filter(p => p.status !== 'discharged');
  const options = folders.map(f => {
    const ps = active.filter(p => p.folderId === f.id).sort((a, b) => a.name.localeCompare(b.name));
    return ps.length ? `<optgroup label="${esc(f.name)}">${ps.map(p => `<option value="${esc(p.id)}">${esc(p.name)}${p.mrn ? ' · ' + esc(p.mrn) : ''}</option>`).join('')}</optgroup>` : '';
  }).join('');
  view.innerHTML = `<p class="muted">Choose which patient each recording belongs to.</p>
    <datalist id="colNames">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
    ${items.map(it => `<div class="card" data-id="${esc(it.id)}">
      <b dir="auto">${esc(it.name)}</b> <span class="small muted">${fmtMB(it.size)} · received ${fmtTime(it.receivedAt)}</span>
      <audio controls preload="metadata" src="${blobUrl(it.blob)}" style="width:100%;margin-top:8px"></audio>
      <label class="f">Patient</label>
      <select class="ip">${active.length ? '<option value="">Choose a patient…</option>' + options : '<option value="">Create a patient first</option>'}</select>
      <div style="margin-top:12px">${kindPicker('kind-' + esc(it.id))}</div>
      <label class="f il">${fromLabel('colleague')}</label>
      <input type="text" class="if" list="colNames" dir="auto" value="${esc(names[0] || '')}" placeholder="e.g. Dr. Ahmed">
      <div class="btnrow"><button class="btn danger" data-a="drop">Discard</button><button class="btn primary" data-a="file">File &amp; transcribe</button></div>
    </div>`).join('')}`;
  $$('.card[data-id]').forEach(card => $$('.seg input', card).forEach(r => r.onchange = () => { $('.il', card).textContent = fromLabel(r.value); }));
  view.onclick = async e => {
    const b = e.target.closest('button[data-a]'); if (!b) return;
    const card = b.closest('.card'); if (!card?.dataset.id) return;
    const it = items.find(x => x.id === card.dataset.id);
    if (b.dataset.a === 'drop') { await inbox.remove(it.id); toast('Discarded'); return route(); }
    const pid = $('.ip', card).value;
    if (!pid) { toast('Choose a patient first'); return; }
    const source = $('.seg input:checked', card).value;
    await db.put('notes', { id: db.uid(), patientId: pid, audio: it.blob, mime: it.type, duration: 0, source,
      from: $('.if', card).value.trim() || (source === 'call' ? '' : 'Colleague'), fileName: it.name, recordedAt: it.fileDate || it.receivedAt, createdAt: Date.now(), status: 'pending', transcript: '' });
    const p = await db.get('patients', pid); p.updatedAt = Date.now(); await db.put('patients', p);
    await inbox.remove(it.id); toast('Filed. Transcribing…'); asr.pump();
    const left = (await inbox.list()).length;
    location.hash = left ? '#inbox' : '#patient-' + pid;
    if (left) route();
  };
}

// ---------- export ----------
async function patientText(p, f) {
  const notes = (await db.byIndex('notes', 'patientId', p.id)).sort((a, b) => a.recordedAt - b.recordedAt);
  const me = asr.settings().myName || 'Me';
  const L = [`PATIENT FILE — ${p.name}`];
  if (p.mrn) L.push(`MRN: ${p.mrn}`);
  L.push(`Hospital: ${f?.name || ''}`);
  if (p.admitDate) L.push(`Date of admission: ${fmtDate(p.admitDate)}`);
  if (p.ward) L.push(`Ward / bed: ${p.ward}`);
  if (p.diagnosis) L.push(`Diagnosis: ${p.diagnosis}`);
  if (p.status === 'discharged') L.push('Status: discharged');
  L.push('', '— Notes —');
  for (const n of notes) {
    const who = speakerLine(n, me);
    const d = new Date(n.recordedAt);
    L.push('', `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} ${fmtTime(n.recordedAt)} — ${who}`);
    L.push(n.status === 'done' ? n.transcript : '[not transcribed yet]');
  }
  return L.join('\n');
}
const safeName = s => (s || 'patient').replace(/[^\p{L}\p{N} _-]+/gu, '').trim().replace(/\s+/g, '_') || 'patient';

async function exportPatient(p, f) {
  const text = await patientText(p, f);
  const panel = openSheet(`<h2>Share ${esc(p.name)}'s file</h2>
    <p class="small muted" style="margin-top:-4px">Contains patient information. Share only with the care team.</p>
    <div class="btnrow" style="flex-direction:column">
      <button class="btn block" data-a="text">Share as message</button>
      <button class="btn block" data-a="file">Share as text file (.txt)</button>
      <button class="btn block" data-a="print">Print or save as PDF</button>
      <button class="btn block" data-a="close">Close</button>
    </div>`);
  panel.onclick = async e => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    if (a === 'close') return closeSheet();
    if (a === 'print') { closeSheet(); return printPatient(p, f); }
    if (a === 'text') {
      if (navigator.share) { try { await navigator.share({ title: p.name, text }); } catch {} }
      else { try { await navigator.clipboard.writeText(text); toast('Copied — paste it into your message'); } catch { toast('Sharing is not available here'); } }
      return;
    }
    await saveOrShareFile(new Blob([text], { type: 'text/plain' }), `${safeName(p.name)}_${p.mrn || ''}.txt`.replace('_.txt', '.txt'), p.name);
  };
}

async function printPatient(p, f) {
  const notes = (await db.byIndex('notes', 'patientId', p.id)).sort((a, b) => a.recordedAt - b.recordedAt);
  const area = $('#printArea');
  const img = p.labelPhoto ? URL.createObjectURL(p.labelPhoto) : '';
  area.innerHTML = `<h1 style="margin:0">${esc(p.name)}</h1>
    <p>${[p.mrn && 'MRN ' + esc(p.mrn), esc(f?.name || ''), p.admitDate && 'Admitted ' + esc(fmtDate(p.admitDate)), p.ward && esc(p.ward), p.diagnosis && 'Dx: ' + esc(p.diagnosis)].filter(Boolean).join(' · ')}</p>
    ${img ? `<img src="${img}" alt="Label">` : ''}
    ${notes.map(n => `<div class="pn"><b>${new Date(n.recordedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })} — ${esc(speakerLine(n, asr.settings().myName || 'Me'))}</b>
      <div dir="auto" style="white-space:pre-wrap">${esc(n.status === 'done' ? n.transcript : '[not transcribed yet]')}</div></div>`).join('')}
    <p style="color:#777;font-size:9pt;margin-top:20px">Printed ${new Date().toLocaleString('en-GB')} from Rounds</p>`;
  const go = () => { window.print(); setTimeout(() => { if (img) URL.revokeObjectURL(img); }, 2000); };
  const im = $('img', area);
  if (im && !im.complete) { im.onload = go; im.onerror = go; } else go();
}

// ---------- settings ----------
const MODELS = [
  { id: 'small', name: 'Accurate', size: '≈ 250 MB', note: 'Recommended. Best with medical terms, Arabic and noisy wards.' },
  { id: 'base', name: 'Balanced', size: '≈ 80 MB', note: 'Only if Accurate will not run on this phone. Gets words and numbers wrong more often: check every transcript.' },
];
const PALETTE = ['#0a5cff', '#e6261f', '#e09600', '#00a05a', '#5b3fd6', '#0b8ea3', '#d6336c', '#4b5563', '#8a5a00'];

async function renderSettings() {
  setBar('Settings', '#home');
  const s = asr.settings();
  const folders = await db.folders();
  const est = await navigator.storage?.estimate?.().catch(() => null);
  const persisted = await navigator.storage?.persisted?.().catch(() => false);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const radio = (name, val, label, sub) => `<label class="opt"><input type="radio" name="${name}" value="${val}" ${s[name] === val ? 'checked' : ''}><span>${label}${sub ? `<small>${sub}</small>` : ''}</span></label>`;

  view.innerHTML = `
    ${standalone ? '' : `<div class="card"><b>Install Rounds on your phone</b>
      <p class="small" style="margin:6px 0 0"><b>Android (Chrome):</b> menu ⋮ → <i>Install app</i> (or <i>Add to Home screen</i>). Installing also adds Rounds to WhatsApp's Share menu.<br>
      <b>iPhone (Safari):</b> Share button → <i>Add to Home Screen</i>.</p></div>`}
    <h3>You</h3>
    <div class="card"><label class="f" for="myName" style="margin-top:0">Your name on your own notes</label>
      <input type="text" id="myName" dir="auto" placeholder="e.g. Dr. Ahmed" value="${esc(s.myName)}"></div>
    <h3>Transcription</h3>
    <div class="card">
      <b>Speech model</b>
      ${MODELS.map(m => radio('model', m.id, `${m.name} <span class="muted">· ${m.size} one-time download</span>`, m.note)).join('')}
      <button class="btn block" id="dl" style="margin-top:10px">Download the speech model now</button>
      <p class="hint">Downloads once over Wi-Fi, then works offline. Audio never leaves your phone.</p>
    </div>
    <div class="card">
      <b>Spoken language</b>
      ${radio('language', 'auto', 'Detect automatically', 'Chooses English or Arabic for each voice note')}
      ${radio('language', 'english', 'English')}
      ${radio('language', 'arabic', 'Arabic')}
    </div>
    <div class="card">
      <b>Transcript</b>
      ${radio('task', 'transcribe', 'Write what was said, in the language spoken')}
      ${radio('task', 'translate', 'Translate everything into English', 'Arabic voice notes become English text. Less exact than plain transcription.')}
    </div>
    <h3>Hospitals</h3>
    <div class="list" id="folders">${folders.map(f => `<button class="row" data-f="${esc(f.id)}" style="--c:${esc(f.color)}"><span class="dot"></span><span class="main"><b>${esc(f.name)}</b></span><span class="side">Edit</span></button>`).join('')}
      <button class="row" id="addFolder"><span class="main"><b style="color:var(--accent)">+ Add a hospital or clinic</b></span></button></div>
    <h3>Your data</h3>
    <div class="card">
      <p class="small" style="margin-top:0">Patient files live only on this phone${est ? ` (using ${fmtMB(est.usage || 0)})` : ''}. ${persisted ? 'The browser has agreed to keep them.' : ''}
      Back up regularly: if the app is deleted or the phone is lost, unsaved files cannot be recovered.</p>
      <div class="btnrow"><button class="btn" id="backup">Back up all files</button>
      <label class="btn" style="cursor:pointer">Restore a backup<input type="file" id="restore" accept="application/json,.json" hidden></label></div>
    </div>
    <div class="card small muted">
      <b style="color:var(--ink)">Privacy</b><br>
      Rounds has no server and no account. Voice notes, label photos and transcripts are stored and processed on this device only.
      The speech model is fetched once from Hugging Face (huggingface.co); after that, transcription works with no connection.
      Protect this phone with a screen lock, as you would for any device holding patient information.
    </div>`;

  $('#myName').onchange = e => { asr.saveSettings({ ...asr.settings(), myName: e.target.value.trim() }); toast('Saved'); };
  $$('input[type=radio]').forEach(r => r.onchange = () => { asr.saveSettings({ ...asr.settings(), [r.name]: r.value }); toast('Saved'); });
  $('#dl').onclick = () => { asr.preload(); toast('Downloading speech model…'); };
  $('#folders').onclick = e => {
    const r = e.target.closest('[data-f]'); if (r) return editFolder(folders.find(f => f.id === r.dataset.f));
    if (e.target.closest('#addFolder')) editFolder(null, folders.length);
  };
  $('#backup').onclick = async () => {
    toast('Preparing backup…', 6000);
    const blob = await db.exportAll();
    await saveOrShareFile(blob, `rounds-backup-${todayISO()}.json`, 'Rounds backup');
  };
  $('#restore').onchange = async e => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    if (!await ask('Restore this backup?', 'Patients and notes in the backup are added to this phone. Files with the same ID are replaced by the backup copy.', 'Restore', false)) return;
    try { const r = await db.importAll(file); toast(`Restored ${r.patients} patients and ${r.notes} notes`); asr.pump(); route(); }
    catch (err) { toast('Could not restore: ' + err.message, 5000); }
  };
}

async function editFolder(f, count = 0) {
  const isNew = !f;
  f = f || { id: db.uid(), name: '', color: PALETTE[count % PALETTE.length], order: count + 1 };
  const n = isNew ? 0 : (await db.byIndex('patients', 'folderId', f.id)).length;
  const panel = openSheet(`<h2>${isNew ? 'Add a hospital' : 'Edit ' + esc(f.name)}</h2>
    <label class="f" for="fn" style="margin-top:0">Name</label><input type="text" id="fn" value="${esc(f.name)}" dir="auto">
    <label class="f">Colour</label><div class="swatches">${PALETTE.map(c => `<button style="--c:${c}" data-c="${c}" aria-label="Colour ${c}" aria-pressed="${c === f.color}"></button>`).join('')}</div>
    <div class="btnrow">${isNew ? '' : `<button class="btn danger" id="fdel">Delete</button>`}<button class="btn primary" id="fsave">Save</button></div>`);
  let color = f.color;
  $('.swatches', panel).onclick = e => { const b = e.target.closest('[data-c]'); if (!b) return; color = b.dataset.c; $$('.swatches button', panel).forEach(x => x.setAttribute('aria-pressed', x === b)); };
  $('#fsave', panel).onclick = async () => {
    const name = $('#fn', panel).value.trim(); if (!name) { toast('Enter a name'); return; }
    await db.put('folders', { ...f, name, color }); closeSheet(); route();
  };
  $('#fdel', panel) && ($('#fdel', panel).onclick = async () => {
    if (n) { toast(`Move or delete its ${n} patient${n > 1 ? 's' : ''} first`); return; }
    sheetEl._onClose = null; closeSheet();
    if (!await ask(`Delete ${f.name}?`, 'The folder is empty and will be removed.')) return;
    await db.del('folders', f.id); route();
  });
}

// ---------- status strip ----------
const statusEl = $('#status');
async function updateStatus(st) {
  if (st.download && st.download.total) {
    const pct = Math.round(st.download.loaded / st.download.total * 100);
    statusEl.innerHTML = `<span>Downloading speech model (first time only) · ${fmtMB(st.download.loaded)} of ${fmtMB(st.download.total)}</span><span class="meter"><i style="width:${pct}%"></i></span>`;
    statusEl.hidden = false;
  } else if (st.busy) {
    const n = (await db.byIndex('notes', 'status', 'pending')).length + 1;
    statusEl.innerHTML = `<span class="spin"></span><span>Transcribing ${n > 1 ? n + ' voice notes' : 'voice note'} on this phone…</span>`;
    statusEl.hidden = false;
  } else if (st.error) {
    statusEl.hidden = true;
  } else {
    statusEl.hidden = true;
  }
  // Refresh the open patient's notes only when a note changes state, and never mid-playback.
  const sig = `${st.busy}|${st.noteId}|${st.error}`;
  if (current.name === 'patient' && sig !== lastSig) { lastSig = sig; refreshOpenNotes(); }
}
let lastSig = '';
async function refreshOpenNotes() {
  const playingNow = $$('#notes audio').find(a => !a.paused);
  if (playingNow) { playingNow.addEventListener('pause', refreshOpenNotes, { once: true }); return; }
  if (current.name !== 'patient') return;
  const p = await db.get('patients', current.id);
  if (p) renderNotes(p);
}
asr.onChange(updateStatus);

// ---------- start ----------
// Hosting badges (Netlify's free plan adds one bottom-right) must not cover our buttons.
{
  const mark = () => document.body.classList.toggle('nlb', !!document.getElementById('nl-badge-frame'));
  const badgeWatch = new MutationObserver(mark);
  badgeWatch.observe(document.body, { childList: true });
  mark();
}
(async () => {
  if ('serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js');
      // First visit: reload once the worker controls the page, so transcription can use several threads.
      if (!navigator.serviceWorker.controller && !sessionStorage.getItem('rounds.reloaded')) {
        navigator.serviceWorker.addEventListener('controllerchange', () => { sessionStorage.setItem('rounds.reloaded', '1'); location.reload(); }, { once: true });
      }
      reg.update?.();
    } catch (e) { console.warn('Service worker not registered', e); }
  }
  navigator.storage?.persist?.().catch(() => {});
  window.addEventListener('online', () => asr.retryOffline());
  await asr.recover();
  await route();
  await asr.retryOffline();
  asr.pump();
})();

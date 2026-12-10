/* A.S' Terrain : appli de terrain d'A.S' Paysage
   Planning + rappels d'entretien, feuilles de chantier (export vers TEMPS du classeur de pilotage),
   mesure de longueur / surface (GPS en marchant ou sur photo aérienne IGN), photos avant/après par client.
   Toutes les données restent dans le téléphone (IndexedDB). Sauvegarde / partage par fichier. */
'use strict';
{
const APP_VERSION = '1.2.0';
const $ = s => document.querySelector(s);
const main = $('#main');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const pad2 = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
const today = () => ymd(new Date());
const parseD = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseD(s); d.setDate(d.getDate() + n); return ymd(d); };
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const fdate = s => { if (!s) return ''; const d = parseD(s); return JOURS[d.getDay()] + ' ' + d.getDate() + ' ' + MOIS[d.getMonth()]; };
const fshort = s => { if (!s) return ''; const [y, m, d] = s.split('-'); return d + '/' + m + '/' + y; };
const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : 0; };
const fnum = (n, d = 2) => (Math.round(n * 10 ** d) / 10 ** d).toLocaleString('fr-FR', { maximumFractionDigits: d });
const eur = n => n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const daysBetween = (a, b) => Math.round((parseD(b) - parseD(a)) / 864e5);
const nowHM = () => { const d = new Date(); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };
const hm2h = s => { if (!s) return null; const [h, m] = s.split(':').map(Number); return h + m / 60; };

/* ---------------- Données ---------------- */
const STORES = ['clients', 'interventions', 'feuilles', 'mesures', 'photos', 'blobs', 'meta', 'depenses'];
let DB;
function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('asterrain', 2);
    r.onupgradeneeded = () => { for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s, { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
const tx = (store, mode, fn) => new Promise((res, rej) => {
  const t = DB.transaction(store, mode); const st = t.objectStore(store); let out;
  const r = fn(st); if (r) r.onsuccess = () => { out = r.result; };
  t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
});
const dbAll = s => tx(s, 'readonly', st => st.getAll());
const dbGet = (s, id) => tx(s, 'readonly', st => st.get(id));
const dbPut = (s, o) => tx(s, 'readwrite', st => st.put(o));
const dbDel = (s, id) => tx(s, 'readwrite', st => st.delete(id));

const MACHINES_DEFAUT = ['Camion-benne 3,5 t', 'Remorque Sentar', 'Tondeuse autotractée pro', 'Débroussailleuse Stihl FS 70',
  'Taille-haies perche thermique Stihl HL 92', 'Taille-haies perche batterie Stihl HLA 135', 'Taille-haies batterie Stihl HSA 66',
  'Souffleur dorsal Stihl BR 800', 'Tronçonneuse Stihl MS 194 T', 'Escabeau tripode Guillbert', 'Compresseur', '', '', '', ''];
const PRESTAS = ['Tonte', 'Taille de haie', 'Débroussaillage', 'Désherbage', 'Ramassage des feuilles', 'Scarification',
  'Entretien massifs', 'Engazonnement', 'Plantation', 'Visite devis', 'Autre'];
const S = { clients: [], interventions: [], feuilles: [], mesures: [], photos: [], depenses: [], set: null };
const SET_DEFAUT = { id: 'reglages', intervenants: ['Adrien', 'Théo'], moi: 'Adrien', machines: MACHINES_DEFAUT.slice(),
  precisionMax: 15, dernSauvegarde: null, horizonRappels: 14, base: { lat: 48.7233, lng: 4.6181, nom: 'Marolles' },
  societe: { nom: "A.S' Paysage", adresse: '', tel: '', email: '', siret: '' } };

async function load() {
  DB = await openDB();
  for (const s of ['clients', 'interventions', 'feuilles', 'mesures', 'photos', 'depenses']) S[s] = await dbAll(s);
  S.set = Object.assign({}, SET_DEFAUT, (await dbGet('meta', 'reglages')) || {});
  S.set.societe = Object.assign({}, SET_DEFAUT.societe, S.set.societe || {}); S.set.base = Object.assign({}, SET_DEFAUT.base, S.set.base || {});
  if (S.set.machines.length < 15) S.set.machines = S.set.machines.concat(Array(15).fill('')).slice(0, 15);
}
async function save(store, o) {
  o.maj = Date.now();
  await dbPut(store, o);
  const arr = S[store]; const i = arr.findIndex(x => x.id === o.id);
  if (i >= 0) arr[i] = o; else arr.push(o);
  return o;
}
async function remove(store, id) {
  await dbDel(store, id);
  S[store] = S[store].filter(x => x.id !== id);
  // suppressions gardées pour que la fusion avec l'autre téléphone ne les fasse pas revenir
  const m = (await dbGet('meta', 'supprimes')) || { id: 'supprimes', l: [] };
  m.l.push({ s: store, id, t: Date.now() }); await dbPut('meta', m);
}
const saveSet = () => dbPut('meta', S.set);
const client = id => S.clients.find(c => c.id === id);
const cname = id => client(id)?.nom || '(sans client)';

/* ---------------- Interface : utilitaires ---------------- */
let toastT;
function toast(m) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 2600); }
function sheet(html) { $('#sheetIn').innerHTML = html; $('#sheet').hidden = false; $('#sheetIn').scrollTop = 0; return $('#sheetIn'); }
function closeSheet() { $('#sheet').hidden = true; $('#sheetIn').innerHTML = ''; }
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });
function ask(msg, oui = 'Oui', non = 'Annuler', danger = false) {
  return new Promise(res => {
    const el = sheet(`<p style="font-size:17px">${esc(msg)}</p><div class="grid2"><button id="aN">${esc(non)}</button><button id="aO" class="${danger ? 't' : 'p'}">${esc(oui)}</button></div>`);
    el.querySelector('#aO').onclick = () => { closeSheet(); res(true); };
    el.querySelector('#aN').onclick = () => { closeSheet(); res(false); };
  });
}
function pickFile(accept, capture) {
  return new Promise(res => {
    const f = $('#fileIn'); f.value = ''; f.accept = accept || ''; f.multiple = !capture;
    if (capture) f.setAttribute('capture', 'environment'); else f.removeAttribute('capture');
    f.onchange = () => res([...f.files]); f.click();
  });
}
async function shareOrDownload(blob, name, titre) {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: titre || name }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}
const clientOptions = (sel, vide = true) => (vide ? '<option value="">— choisir —</option>' : '') +
  S.clients.slice().sort((a, b) => a.nom.localeCompare(b.nom)).map(c => `<option value="${esc(c.id)}"${c.id === sel ? ' selected' : ''}>${esc(c.nom)}</option>`).join('');
const prestaOptions = sel => PRESTAS.map(p => `<option${p === sel ? ' selected' : ''}>${esc(p)}</option>`).join('');
const mapsLink = c => c.lat ? `https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lng}`
  : c.adresse ? 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(c.adresse) : '';
const telLink = t => 'tel:' + String(t).replace(/[^\d+]/g, '');

/* ---------------- Rappels d'entretien ---------------- */
function inSeason(s, deb, fin) { const m = parseD(s).getMonth() + 1; return deb <= fin ? (m >= deb && m <= fin) : (m >= deb || m <= fin); }
function rappels() {
  const t = today(); const out = [];
  for (const c of S.clients) for (const L of (c.contrat || [])) {
    if (!L.presta || !num(L.tousLes)) continue;
    const its = S.interventions.filter(i => i.clientId === c.id && i.contratId === L.id && i.statut !== 'annule');
    if (its.some(i => i.statut === 'prevu' && i.date >= t)) continue;
    const last = its.map(i => i.date).sort().pop();
    let next = last ? addDays(last, Math.round(num(L.tousLes))) : t;
    const deb = num(L.moisDebut) || 1, fin = num(L.moisFin) || 12;
    let g = 0; while (!inSeason(next, deb, fin) && g++ < 400) next = addDays(next, 1);
    if (daysBetween(t, next) <= S.set.horizonRappels) out.push({ c, L, next, retard: next < t, last });
  }
  return out.sort((a, b) => a.next.localeCompare(b.next));
}

/* ---------------- Routeur ---------------- */
let cleanup = null;
function setTitle(t, back) { $('#ttl').textContent = t; $('#back').hidden = !back; }
$('#back').onclick = () => history.length > 1 ? history.back() : (location.hash = '#jour');
$('#gear').onclick = () => location.hash = '#reglages';
async function route() {
  if (cleanup) { try { cleanup(); } catch (e) {} cleanup = null; }
  closeSheet();
  const h = location.hash.slice(1) || 'jour';
  const [v, id] = h.split(/-(.+)/);
  document.querySelectorAll('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.t === v || ((v === 'feuille' || v === 'depenses') && a.dataset.t === 'feuilles') || (v === 'client' && a.dataset.t === 'clients')));
  window.scrollTo(0, 0);
  const R = { depenses: vDepenses, jour: vJour, planning: vPlanning, feuilles: vFeuilles, feuille: vFeuille, mesure: vMesure, clients: vClients, client: vClient, reglages: vReglages, aide: vAide };
  try { await (R[v] || vJour)(id); } catch (e) { console.error(e); main.innerHTML = `<div class="card warn">Erreur : ${esc(e.message)}</div>`; }
}
window.addEventListener('hashchange', route);

/* ---------------- Aujourd'hui ---------------- */
function itRow(i) {
  const c = client(i.clientId);
  const st = i.statut === 'fait' ? '<span class="tag">fait</span>' : i.statut === 'annule' ? '<span class="tag gr">annulé</span>' : '';
  return `<div class="it" data-int="${esc(i.id)}"><div class="tm">${esc(i.heure || '—')}</div><div class="grow">
    <div class="t">${esc(c ? c.nom : '(client supprimé)')} ${st}</div>
    <div class="s">${esc(i.presta)}${i.dureeH ? ' · ' + fnum(num(i.dureeH), 2) + ' h' : ''}${(i.qui || []).length ? ' · ' + esc(i.qui.join(', ')) : ''}${c && c.adresse ? ' · ' + esc(c.adresse) : ''}</div>
    ${i.note ? `<div class="s">${esc(i.note)}</div>` : ''}</div></div>`;
}
function bindIts(root) { root.querySelectorAll('[data-int]').forEach(el => el.onclick = () => intSheet(S.interventions.find(i => i.id === el.dataset.int))); }
async function vJour() {
  setTitle("A.S' Terrain");
  const t = today();
  const its = S.interventions.filter(i => i.date === t && i.statut !== 'annule').sort((a, b) => (a.heure || '').localeCompare(b.heure || ''));
  const rp = rappels();
  const fs = S.feuilles.filter(f => f.date === t);
  const nonExp = S.feuilles.filter(f => !f.exporte).length;
  const sv = S.set.dernSauvegarde; const ageSv = sv ? daysBetween(sv.slice(0, 10), t) : null;
  main.innerHTML = `
  <h2 style="text-transform:capitalize">${esc(fdate(t))}</h2>
  <div class="grid3" style="margin-bottom:10px">
    <button class="p" id="qF">✎ Feuille</button><button id="qT">🧾 Ticket</button><button id="qP">📷 Photo</button>
  </div>
  <div id="meteoJ"></div>
  ${its.length ? '<button class="w" id="qTour" style="margin-bottom:10px">🚚 Tournée du jour</button>' : ''}
  <h3>Au programme</h3>
  ${its.length ? `<div class="list" id="lj">${its.map(itRow).join('')}</div>` : `<div class="card mute">Rien de prévu aujourd'hui. <a href="#planning">Ouvrir le planning</a></div>`}
  ${rp.length ? `<h3>Entretiens à planifier</h3><div class="list" id="lr">${rp.map((r, k) => `<div class="it" data-r="${k}"><div class="grow">
     <div class="t">${esc(r.c.nom)} · ${esc(r.L.presta)}</div><div class="s">${r.retard ? '<span class="tag red">en retard</span> ' : ''}prévu vers le ${esc(fshort(r.next))}${r.last ? ' · dernier ' + esc(fshort(r.last)) : ''}</div></div><span class="tag">Planifier</span></div>`).join('')}</div>` : ''}
  ${fs.length ? `<h3>Feuilles du jour</h3><div class="list">${fs.map(fRow).join('')}</div>` : ''}
  ${nonExp ? `<div class="card warn">${nonExp} feuille(s) de chantier pas encore envoyée(s) au classeur de pilotage. <a href="#feuilles">Exporter</a></div>` : ''}
  ${ageSv === null || ageSv > 7 ? `<div class="card warn">${ageSv === null ? 'Aucune sauvegarde faite.' : 'Dernière sauvegarde il y a ' + ageSv + ' jours.'} Les données sont seulement dans ce téléphone : <a href="#reglages">sauvegarder</a>.</div>` : ''}`;
  bindIts(main);
  main.querySelectorAll('[data-r]').forEach(el => el.onclick = () => { const r = rp[+el.dataset.r]; intSheet(null, { clientId: r.c.id, presta: r.L.presta, contratId: r.L.id, date: r.next < t ? t : r.next, dureeH: r.L.dureeH }); });
  $('#qF').onclick = () => newFeuille({});
  $('#qT').onclick = () => depenseSheet(null);
  if ($('#qTour')) $('#qTour').onclick = () => tourneeSheet(t);
  meteo().then(m => { const d = m && m[t]; if (d && $('#meteoJ')) $('#meteoJ').innerHTML = `<div class="card small ${d.alerte ? 'warn' : ''}">${meteoTxt(d, true)}</div>`; });
  $('#qP').onclick = () => photoFlow({});
}

/* ---------------- Planning ---------------- */
let weekStart = null;
function monday(s) { const d = parseD(s); const k = (d.getDay() + 6) % 7; d.setDate(d.getDate() - k); return ymd(d); }
async function vPlanning() {
  setTitle('Planning');
  if (!weekStart) weekStart = monday(today());
  const end = addDays(weekStart, 6); const t = today();
  const its = S.interventions.filter(i => i.date >= weekStart && i.date <= end);
  const rp = rappels();
  let days = '';
  for (let k = 0; k < 7; k++) {
    const d = addDays(weekStart, k);
    const l = its.filter(i => i.date === d).sort((a, b) => (a.heure || '').localeCompare(b.heure || ''));
    const tot = l.filter(i => i.statut !== 'annule').reduce((s, i) => s + num(i.dureeH), 0);
    days += `<div class="day${d === t ? ' today' : ''}"><h3 style="text-transform:capitalize">${esc(fdate(d))}${tot ? ' · ' + fnum(tot, 1) + ' h' : ''}</h3>
      <div class="small mute met" data-d="${d}" style="margin:-2px 2px 6px"></div>
      ${l.length ? `<div class="list">${l.map(itRow).join('')}</div>` : ''}
      ${l.filter(i => i.statut === 'prevu').length > 1 ? `<button class="w" data-tour="${d}" style="min-height:40px;margin-bottom:6px">🚚 Tournée du ${esc(fshort(d).slice(0, 5))}</button>` : ''}
      <button class="w" data-add="${d}" style="min-height:40px;color:var(--mute)">+ Ajouter le ${esc(fshort(d).slice(0, 5))}</button></div>`;
  }
  main.innerHTML = `
  <div class="week"><button id="wP" aria-label="Semaine précédente">‹</button><b>Semaine du ${esc(fshort(weekStart).slice(0, 5))} au ${esc(fshort(end))}</b><button id="wN" aria-label="Semaine suivante">›</button></div>
  <div class="grid2"><button id="wT">Cette semaine</button><button id="ics">Envoyer au calendrier</button></div>
  ${rp.length ? `<h3>Entretiens à planifier (${rp.length})</h3><div class="list">${rp.map((r, k) => `<div class="it" data-r="${k}"><div class="grow"><div class="t">${esc(r.c.nom)} · ${esc(r.L.presta)}</div>
    <div class="s">${r.retard ? '<span class="tag red">en retard</span> ' : ''}vers le ${esc(fshort(r.next))}, tous les ${esc(r.L.tousLes)} j</div></div><span class="tag">Planifier</span></div>`).join('')}</div>` : ''}
  ${days}`;
  bindIts(main);
  main.querySelectorAll('[data-r]').forEach(el => el.onclick = () => { const r = rp[+el.dataset.r]; intSheet(null, { clientId: r.c.id, presta: r.L.presta, contratId: r.L.id, date: r.next < t ? t : r.next, dureeH: r.L.dureeH }); });
  main.querySelectorAll('[data-add]').forEach(el => el.onclick = () => intSheet(null, { date: el.dataset.add }));
  main.querySelectorAll('[data-tour]').forEach(el => el.onclick = () => tourneeSheet(el.dataset.tour));
  meteo().then(m => { if (!m) return; main.querySelectorAll('.met').forEach(el => { const x = m[el.dataset.d]; if (x) { el.innerHTML = meteoTxt(x); if (x.alerte) el.style.color = 'var(--or)'; } }); });
  $('#wP').onclick = () => { weekStart = addDays(weekStart, -7); vPlanning(); };
  $('#wN').onclick = () => { weekStart = addDays(weekStart, 7); vPlanning(); };
  $('#wT').onclick = () => { weekStart = monday(today()); vPlanning(); };
  $('#ics').onclick = exportICS;
}
function intSheet(i, pre = {}) {
  const neu = !i;
  i = i || Object.assign({ id: uid(), date: today(), heure: '08:00', dureeH: '', clientId: '', presta: 'Tonte', qui: S.set.intervenants.slice(), statut: 'prevu', note: '' }, pre);
  const el = sheet(`<h2>${neu ? 'Nouvelle intervention' : 'Intervention'}</h2>
    <label>Client</label><select id="iC">${clientOptions(i.clientId)}</select>
    <button id="iNC" style="margin-top:6px;min-height:38px">+ Nouveau client</button>
    <label>Prestation</label><select id="iP">${prestaOptions(i.presta)}</select>
    <div class="grid3"><div><label>Date</label><input type="date" id="iD" value="${esc(i.date)}"></div>
      <div><label>Heure</label><input type="time" id="iH" value="${esc(i.heure)}"></div>
      <div><label>Durée (h)</label><input inputmode="decimal" id="iT" value="${esc(i.dureeH)}"></div></div>
    <label>Qui</label>${S.set.intervenants.map(p => `<label class="chk"><input type="checkbox" class="iQ" value="${esc(p)}"${(i.qui || []).includes(p) ? ' checked' : ''}> ${esc(p)}</label>`).join('')}
    <label>Note</label><textarea id="iN">${esc(i.note)}</textarea>
    ${neu ? '' : `<label>État</label><div class="seg" id="iS">${[['prevu', 'Prévu'], ['fait', 'Fait'], ['annule', 'Annulé']].map(([k, l]) => `<button data-s="${k}" class="${i.statut === k ? 'on' : ''}">${l}</button>`).join('')}</div>`}
    <div class="grid2" style="margin-top:12px"><button id="iX">Fermer</button><button class="p" id="iOK">Enregistrer</button></div>
    ${neu ? '' : `<div class="grid2" style="margin-top:8px"><button id="iF">✎ Feuille de chantier</button><button id="iG">Itinéraire</button></div>
    <button class="w d" id="iDel" style="margin-top:8px">Supprimer</button>`}`);
  let statut = i.statut;
  el.querySelectorAll('#iS button').forEach(b => b.onclick = () => { statut = b.dataset.s; el.querySelectorAll('#iS button').forEach(x => x.classList.toggle('on', x === b)); });
  const collect = () => Object.assign(i, { clientId: el.querySelector('#iC').value, presta: el.querySelector('#iP').value, date: el.querySelector('#iD').value || today(),
    heure: el.querySelector('#iH').value, dureeH: el.querySelector('#iT').value, note: el.querySelector('#iN').value, statut,
    qui: [...el.querySelectorAll('.iQ:checked')].map(x => x.value) });
  el.querySelector('#iX').onclick = closeSheet;
  el.querySelector('#iNC').onclick = async () => { collect(); const c = await clientSheet(null); if (c) { i.clientId = c.id; intSheet(neu ? null : i, neu ? i : {}); } };
  el.querySelector('#iOK').onclick = async () => {
    collect(); if (!i.clientId) return toast('Choisis le client');
    await save('interventions', i); closeSheet(); toast('Intervention enregistrée');
    if (statut === 'fait' && !S.feuilles.some(f => f.interventionId === i.id) && await ask('Faire la feuille de chantier maintenant ?', 'Oui', 'Plus tard')) return newFeuille({ intervention: i });
    route();
  };
  if (!neu) {
    el.querySelector('#iF').onclick = async () => {
      const f = S.feuilles.find(f => f.interventionId === i.id);
      closeSheet(); if (f) location.hash = '#feuille-' + f.id; else newFeuille({ intervention: i });
    };
    el.querySelector('#iG').onclick = () => { const c = client(i.clientId); const u = c && mapsLink(c); if (u) window.open(u, '_blank'); else toast("Pas d'adresse pour ce client"); };
    el.querySelector('#iDel').onclick = async () => { if (await ask('Supprimer cette intervention ?', 'Supprimer', 'Annuler', true)) { await remove('interventions', i.id); route(); } };
  }
}
function exportICS() {
  const t = today();
  const its = S.interventions.filter(i => i.date >= addDays(t, -1) && i.statut === 'prevu');
  if (!its.length) return toast('Aucune intervention à venir');
  const e = s => String(s || '').replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  const dt = (d, h) => d.replace(/-/g, '') + 'T' + (h || '08:00').replace(':', '') + '00';
  const end = i => { const [h, m] = (i.heure || '08:00').split(':').map(Number); const tot = h * 60 + m + Math.round((num(i.dureeH) || 1) * 60); return pad2(Math.floor(tot / 60) % 24) + ':' + pad2(tot % 60); };
  const st = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//AS Paysage//Terrain//FR', 'CALSCALE:GREGORIAN'];
  for (const i of its) {
    const c = client(i.clientId) || {};
    L.push('BEGIN:VEVENT', 'UID:' + i.id + '@as-terrain', 'DTSTAMP:' + st, 'DTSTART:' + dt(i.date, i.heure), 'DTEND:' + dt(i.date, end(i)),
      'SUMMARY:' + e(i.presta + ' · ' + (c.nom || '')), 'LOCATION:' + e(c.adresse || ''),
      'DESCRIPTION:' + e([(i.qui || []).join(', '), c.tel ? 'Tél. ' + c.tel : '', i.note].filter(Boolean).join('\n')), 'END:VEVENT');
  }
  L.push('END:VCALENDAR');
  shareOrDownload(new Blob([L.join('\r\n')], { type: 'text/calendar' }), 'planning-AS-' + t + '.ics', 'Planning A.S\' Paysage');
}

/* ---------------- Feuilles de chantier ---------------- */
function fRow(f) {
  const n = (f.lignes || []).filter(l => l.present).length;
  const h = (f.lignes || []).filter(l => l.present).reduce((s, l) => s + num(l.hChantier), 0);
  return `<a class="it" href="#feuille-${esc(f.id)}"><div class="grow"><div class="t">${esc(cname(f.clientId))} ${f.exporte ? '<span class="tag gr">exportée</span>' : '<span class="tag or">à exporter</span>'}</div>
    <div class="s">${esc(fshort(f.date))} · ${esc(f.ref || 'sans réf.')} · ${n} pers. · ${fnum(h, 2)} h sur chantier</div></div><span class="mute">›</span></a>`;
}
async function vFeuilles() {
  setTitle('Saisies du terrain');
  const l = S.feuilles.slice().sort((a, b) => b.date.localeCompare(a.date) || b.maj - a.maj);
  const ne = l.filter(f => !f.exporte);
  main.innerHTML = `<div class="seg"><button class="on">Feuilles de chantier</button><button onclick="location.hash='#depenses'">Tickets et pleins</button></div>
  <button class="p w" id="nf">+ Nouvelle feuille de chantier</button>
  <div class="card ok" style="margin-top:10px"><b>Vers le classeur de pilotage</b><p class="small mute" style="margin:4px 0 8px">Crée un fichier à ouvrir sur le PC avec le bouton « Importer les feuilles du téléphone » de l'onglet TEMPS. Une ligne par personne, comme la feuille papier.</p>
    <div class="grid2"><button id="ex1" ${ne.length ? '' : 'disabled'}>Exporter les ${ne.length} nouvelles</button><button id="ex2" ${l.length ? '' : 'disabled'}>Tout réexporter</button></div></div>
  ${l.length ? `<div class="list">${l.map(fRow).join('')}</div>` : '<div class="card mute">Aucune feuille pour l\'instant.</div>'}`;
  $('#nf').onclick = () => newFeuille({});
  $('#ex1').onclick = () => exportTemps(ne);
  $('#ex2').onclick = () => exportTemps(l);
}
async function newFeuille({ intervention, clientId }) {
  const i = intervention;
  const c = client(i ? i.clientId : clientId);
  const qui = i && (i.qui || []).length ? i.qui : [S.set.moi];
  const f = { id: uid(), date: i ? i.date : today(), clientId: c ? c.id : '', ref: c ? (c.ref || '') : '', interventionId: i ? i.id : '',
    lignes: S.set.intervenants.map(p => ({ nom: p, present: qui.includes(p), arrivee: '', depart: '', pauseMin: '', hChantier: '', hTrajet: '', km: '', mach: {} })),
    camion: { kmDep: '', kmArr: '', heures: '' }, dechet: '', fournitures: '', achats: '', travaux: i ? i.presta : '', aPrevoir: '', exporte: false };
  await save('feuilles', f);
  location.hash = '#feuille-' + f.id;
}
async function vFeuille(id) {
  const f = S.feuilles.find(x => x.id === id);
  if (!f) { location.hash = '#feuilles'; return; }
  setTitle('Feuille du ' + fshort(f.date).slice(0, 5), true);
  const M = S.set.machines;
  const pres = () => f.lignes.filter(l => l.present);
  const pics = S.photos.filter(p => p.feuilleId === f.id);
  const ligneHTML = (l, k) => `<div class="card" data-l="${k}">
    <label class="chk" style="margin-top:0"><input type="checkbox" class="lP"${l.present ? ' checked' : ''}> <b>${esc(l.nom)}</b></label>
    <div class="lB"${l.present ? '' : ' hidden'}>
      <div class="grid3">
        <div><label>Arrivée</label><div class="inl"><input type="time" class="lA" value="${esc(l.arrivee)}"></div><button class="lAn w" style="min-height:36px;margin-top:4px">maint.</button></div>
        <div><label>Départ</label><div class="inl"><input type="time" class="lD" value="${esc(l.depart)}"></div><button class="lDn w" style="min-height:36px;margin-top:4px">maint.</button></div>
        <div><label>Pause (min)</label><input inputmode="numeric" class="lPa" value="${esc(l.pauseMin)}"></div>
      </div>
      <div class="grid3">
        <div><label>Heures chantier</label><input inputmode="decimal" class="lH" value="${esc(l.hChantier)}"></div>
        <div><label>Heures trajet</label><input inputmode="decimal" class="lT" value="${esc(l.hTrajet)}"></div>
        <div><label>Km véh. perso</label><input inputmode="decimal" class="lK" value="${esc(l.km)}"></div>
      </div>
    </div></div>`;
  const machRows = () => {
    const P = pres();
    return M.map((m, k) => k === 0 || !m ? '' : `<tr><td>${esc(m)}</td>${P.map(l => `<td><input inputmode="decimal" data-m="${k}" data-p="${esc(l.nom)}" value="${esc(l.mach[k] ?? '')}" aria-label="${esc(m)} ${esc(l.nom)}"></td>`).join('')}</tr>`).join('');
  };
  main.innerHTML = `
  <div class="card">
    <div class="grid2"><div><label>Date</label><input type="date" id="fD" value="${esc(f.date)}"></div>
    <div><label>Réf. chantier (devis / contrat)</label><input id="fR" list="fRl" value="${esc(f.ref)}" placeholder="DEV-2027-0001"><datalist id="fRl"></datalist></div></div>
    <label>Client</label><select id="fC">${clientOptions(f.clientId)}</select>
  </div>
  <h3>Main-d'œuvre</h3>
  <div id="lgs">${f.lignes.map(ligneHTML).join('')}</div>
  <h3>Camion</h3>
  <div class="card"><div class="grid3">
    <div><label>Km départ</label><input inputmode="numeric" id="cK1" value="${esc(f.camion.kmDep)}"></div>
    <div><label>Km arrivée</label><input inputmode="numeric" id="cK2" value="${esc(f.camion.kmArr)}"></div>
    <div><label>Heures camion</label><input inputmode="decimal" id="cH" value="${esc(f.camion.heures)}"></div></div>
    <p class="hint" id="cKm"></p>
    <div class="grid2"><div><label>Voyages déchetterie</label><input inputmode="numeric" id="fV" value="${esc(f.dechet)}"></div>
    <div><label>Fournitures du stock (€ HT)</label><input inputmode="decimal" id="fS" value="${esc(f.fournitures)}"></div></div>
  </div>
  <h3>Matériel : heures d'utilisation</h3>
  <div class="card"><table class="mach"><thead><tr><th>Machine</th>${pres().map(l => `<th>${esc(l.nom)}</th>`).join('')}</tr></thead><tbody id="mt">${machRows()}</tbody></table>
  <p class="hint">Chacun note les machines qu'il a tenues (en heures, ex. 1,5).</p></div>
  <h3>Travaux et observations</h3>
  <div class="card">
    <label>Travaux réalisés</label><textarea id="fT">${esc(f.travaux)}</textarea>
    <label>Achats faits pour ce chantier (garder les tickets)</label><input id="fA" value="${esc(f.achats)}">
    <label>À prévoir / observations</label><textarea id="fP">${esc(f.aPrevoir)}</textarea>
  </div>
  <h3>Bon d'intervention</h3>
  <div class="card"><p class="small" style="margin:0 0 8px" id="bonEtat">${f.bon ? 'Signé par ' + esc(f.bon.nom || 'le client') + ' le ' + esc(fshort(f.bon.at.slice(0, 10))) + '.' : 'Le client signe sur l\'écran et reçoit le bon en PDF (sans les heures).'}</p>
    <div class="grid2"><button id="bonS">${f.bon ? 'Signer à nouveau' : '✍ Faire signer'}</button><button id="bonP" ${f.bon ? '' : 'disabled'}>Envoyer le PDF</button></div></div>
  <h3>Photos</h3>
  <div class="card"><div class="grid3" style="margin-bottom:8px"><button data-ph="avant">Avant</button><button data-ph="apres">Après</button><button data-ph="autre">Autre</button></div>
    <div class="photos" id="fPh"></div></div>
  <p class="hint" id="fState"></p>
  <div class="grid2"><button class="d" id="fDel">Supprimer</button><button class="p" id="fOK">Terminé</button></div>`;
  renderThumbs($('#fPh'), pics);
  const refList = () => { const c = client(f.clientId); $('#fRl').innerHTML = ((c && c.dossiers) || []).map(d => `<option value="${esc(d.ref)}">${esc(d.type + ' · ' + (d.objet || '') + ' · ' + d.etat)}</option>`).join(''); };
  refList();
  const kmInfo = () => { const a = num(f.camion.kmDep), b = num(f.camion.kmArr); $('#cKm').textContent = b > a ? 'Km parcourus : ' + fnum(b - a, 0) : ''; };
  kmInfo();
  const state = () => $('#fState').textContent = (f.exporte ? 'Déjà exportée vers le pilotage : une modification la remet « à exporter ». ' : '') + 'Enregistrement automatique.';
  state();
  let tm, dirty = false, gone = false;
  const persist = () => { dirty = true; clearTimeout(tm); tm = setTimeout(async () => { if (gone) return; f.exporte = false; await save('feuilles', f); dirty = false; state(); }, 350); };
  const calcH = (l, card) => {
    const a = hm2h(l.arrivee), d = hm2h(l.depart);
    if (a != null && d != null && d > a) { l.hChantier = String(Math.round((d - a - num(l.pauseMin) / 60) * 100) / 100); card.querySelector('.lH').value = l.hChantier.replace('.', ','); }
  };
  main.querySelectorAll('[data-l]').forEach(card => {
    const l = f.lignes[+card.dataset.l];
    const q = s => card.querySelector(s);
    q('.lP').onchange = () => { l.present = q('.lP').checked; q('.lB').hidden = !l.present; persist(); vFeuilleRefreshMach(); };
    q('.lA').onchange = () => { l.arrivee = q('.lA').value; calcH(l, card); persist(); };
    q('.lD').onchange = () => { l.depart = q('.lD').value; calcH(l, card); persist(); };
    q('.lAn').onclick = () => { l.arrivee = nowHM(); q('.lA').value = l.arrivee; calcH(l, card); persist(); };
    q('.lDn').onclick = () => { l.depart = nowHM(); q('.lD').value = l.depart; calcH(l, card); persist(); };
    q('.lPa').oninput = () => { l.pauseMin = q('.lPa').value; calcH(l, card); persist(); };
    q('.lH').oninput = () => { l.hChantier = q('.lH').value; persist(); };
    q('.lT').oninput = () => { l.hTrajet = q('.lT').value; persist(); };
    q('.lK').oninput = () => { l.km = q('.lK').value; persist(); };
  });
  function vFeuilleRefreshMach() {
    const th = main.querySelector('table.mach thead tr');
    th.innerHTML = '<th>Machine</th>' + pres().map(l => `<th>${esc(l.nom)}</th>`).join('');
    $('#mt').innerHTML = machRows(); bindMach();
  }
  function bindMach() {
    $('#mt').querySelectorAll('input').forEach(inp => inp.oninput = () => {
      const l = f.lignes.find(x => x.nom === inp.dataset.p); if (!l) return;
      if (inp.value === '') delete l.mach[inp.dataset.m]; else l.mach[inp.dataset.m] = inp.value; persist();
    });
  }
  bindMach();
  const bind = (sel, set) => { $(sel).oninput = $(sel).onchange = () => { set($(sel).value); persist(); }; };
  bind('#fD', v => f.date = v || today());
  bind('#fR', v => f.ref = v.trim());
  $('#fC').onchange = () => { f.clientId = $('#fC').value; const c = client(f.clientId); if (c && c.ref && !f.ref) { f.ref = c.ref; $('#fR').value = c.ref; } refList(); persist(); };
  bind('#cK1', v => { f.camion.kmDep = v; kmInfo(); });
  bind('#cK2', v => { f.camion.kmArr = v; kmInfo(); });
  bind('#cH', v => f.camion.heures = v);
  bind('#fV', v => f.dechet = v);
  bind('#fS', v => f.fournitures = v);
  bind('#fT', v => f.travaux = v);
  bind('#fA', v => f.achats = v);
  bind('#fP', v => f.aPrevoir = v);
  main.querySelectorAll('[data-ph]').forEach(b => b.onclick = () => photoFlow({ clientId: f.clientId, feuilleId: f.id, type: b.dataset.ph, after: () => renderThumbs($('#fPh'), S.photos.filter(p => p.feuilleId === f.id)) }));
  $('#bonS').onclick = async () => { clearTimeout(tm); if (dirty) { f.exporte = false; dirty = false; } await save('feuilles', f); bonSheet(f, () => vFeuille(f.id)); };
  $('#bonP').onclick = () => f.bon && bonPDF(f, true);
  $('#fDel').onclick = async () => { if (await ask('Supprimer cette feuille de chantier ?', 'Supprimer', 'Annuler', true)) { gone = true; clearTimeout(tm); await remove('feuilles', f.id); location.hash = '#feuilles'; } };
  $('#fOK').onclick = async () => {
    clearTimeout(tm); if (dirty) { f.exporte = false; dirty = false; } await save('feuilles', f);
    const pb = [];
    if (!f.clientId) pb.push('le client'); if (!f.ref) pb.push('la réf. du chantier');
    if (!pres().some(l => num(l.hChantier) > 0)) pb.push('les heures');
    if (pb.length) toast('Enregistrée. Il manque : ' + pb.join(', ')); else toast('Feuille enregistrée');
    if (f.interventionId) { const it = S.interventions.find(x => x.id === f.interventionId); if (it && it.statut === 'prevu') { it.statut = 'fait'; await save('interventions', it); } }
    history.back();
  };
  cleanup = () => { clearTimeout(tm); if (dirty && !gone) { f.exporte = false; dirty = false; save('feuilles', f); } };
}
/* Fichier d'import pour l'onglet TEMPS : colonnes A à G puis J (camion = machine 1) à X (machines 2 à 15), Y voyages, Z fournitures */
function exportTemps(list) {
  if (!list.length) return;
  const M = S.set.machines;
  const head = ['Date', 'Chantier', 'Intervenant', 'Heures sur chantier', 'Heures de trajet', 'Km parcourus', 'Remarque']
    .concat(M.map((m, k) => 'M' + (k + 1) + ' ' + (m || '(machine ' + (k + 1) + ')'))).concat(['Voyages déchetterie', 'Fournitures prises au stock HT', 'Client (info)', 'Id feuille']);
  const n = v => { const x = num(v); return x ? String(Math.round(x * 100) / 100).replace('.', ',') : ''; };
  const cell = v => { const s = String(v ?? ''); return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const rows = [head];
  let nb = 0;
  for (const f of list.slice().sort((a, b) => a.date.localeCompare(b.date))) {
    const P = f.lignes.filter(l => l.present);
    P.forEach((l, k) => {
      const first = k === 0;
      const kmCam = Math.max(0, num(f.camion.kmArr) - num(f.camion.kmDep));
      const mach = M.map((m, j) => j === 0 ? (first ? n(f.camion.heures) : '') : n(l.mach[j]));
      const rem = first ? [f.travaux, f.achats ? 'Achats : ' + f.achats : ''].filter(Boolean).join(' | ').replace(/\s+/g, ' ').slice(0, 250) : '';
      rows.push([fshort(f.date), f.ref || '', l.nom, n(l.hChantier), n(l.hTrajet), n((first ? kmCam : 0) + num(l.km)), rem]
        .concat(mach).concat([first ? n(f.dechet) : '', first ? n(f.fournitures) : '', cname(f.clientId), f.id]));
      nb++;
    });
  }
  const csv = '﻿' + rows.map(r => r.map(cell).join(';')).join('\r\n');
  const nom = 'TERRAIN_TEMPS_' + today().replace(/-/g, '') + '_' + pad2(new Date().getHours()) + pad2(new Date().getMinutes()) + '.csv';
  shareOrDownload(new Blob([csv], { type: 'text/csv' }), nom, 'Feuilles de chantier').then(async () => {
    for (const f of list) if (!f.exporte) { f.exporte = true; await save('feuilles', f); }
    toast(nb + ' ligne(s) exportée(s)'); if (location.hash === '#feuilles') vFeuilles();
  });
}

/* ---------------- Photos ---------------- */
function compress(file, max, q) {
  return new Promise((res, rej) => {
    const img = new Image(); const u = URL.createObjectURL(file);
    img.onload = () => {
      const r = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
      c.toBlob(b => b ? res(b) : rej(new Error('image')), 'image/jpeg', q);
    };
    img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('Image illisible')); };
    img.src = u;
  });
}
const blobToDataURL = b => new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });
async function photoFlow({ clientId, feuilleId, type, after }) {
  let cid = clientId, ty = type || 'avant';
  const go = async (capture) => {
    const files = await pickFile('image/*', capture); if (!files.length) return;
    toast('Enregistrement…');
    for (const file of files) {
      const big = await compress(file, 1800, 0.82); const th = await compress(file, 300, 0.7);
      const p = { id: uid(), clientId: cid || '', feuilleId: feuilleId || '', type: ty, date: today(), note: '', thumb: await blobToDataURL(th) };
      await dbPut('blobs', { id: p.id, b: big }); await save('photos', p);
    }
    toast(files.length + ' photo(s) enregistrée(s)'); closeSheet(); after ? after() : route();
  };
  if (cid && type) return go(true);
  const el = sheet(`<h2>Photo</h2><label>Client</label><select id="pC">${clientOptions(cid)}</select>
    <label>Type</label><div class="seg" id="pT">${['avant', 'apres', 'autre'].map(k => `<button data-t="${k}" class="${k === ty ? 'on' : ''}">${k === 'apres' ? 'Après' : k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div>
    <div class="grid2"><button class="p" id="pCam">📷 Prendre</button><button id="pGal">Depuis la galerie</button></div>
    <button class="w" style="margin-top:8px" id="pX">Annuler</button>`);
  el.querySelectorAll('#pT button').forEach(b => b.onclick = () => { ty = b.dataset.t; el.querySelectorAll('#pT button').forEach(x => x.classList.toggle('on', x === b)); });
  el.querySelector('#pC').onchange = e => cid = e.target.value;
  el.querySelector('#pCam').onclick = () => go(true);
  el.querySelector('#pGal').onclick = () => go(false);
  el.querySelector('#pX').onclick = closeSheet;
}
function renderThumbs(box, list) {
  const lab = { avant: 'avant', apres: 'après', autre: '' };
  box.innerHTML = list.length ? list.slice().sort((a, b) => b.date.localeCompare(a.date)).map(p => `<figure data-p="${esc(p.id)}"><img src="${esc(p.thumb)}" alt="Photo ${esc(lab[p.type])}">
    <figcaption>${esc(lab[p.type] ? lab[p.type] + ' · ' : '')}${esc(fshort(p.date).slice(0, 5))}</figcaption></figure>`).join('') : '<p class="hint">Aucune photo.</p>';
  box.querySelectorAll('[data-p]').forEach(fg => fg.onclick = () => viewPhoto(S.photos.find(p => p.id === fg.dataset.p), () => renderThumbs(box, list.filter(x => S.photos.includes(x)))));
}
async function viewPhoto(p, after) {
  const rec = await dbGet('blobs', p.id); const url = rec ? URL.createObjectURL(rec.b) : p.thumb;
  const c = client(p.clientId);
  const el = sheet(`<div class="viewer"><img src="${esc(url)}" alt="Photo"></div>
    <p><b>${esc(c ? c.nom : 'Sans client')}</b> · ${esc(fshort(p.date))} · ${p.type === 'apres' ? 'après' : esc(p.type)}</p>
    ${c && !c.autorPhotos ? '<p class="hint">⚠ Pas d\'autorisation photos signée : usage interne seulement (devis, litiges), pas de publication.</p>' : ''}
    <label>Légende</label><input id="vN" value="${esc(p.note)}">
    <div class="grid3" style="margin-top:10px"><button id="vS">Partager</button><button class="d" id="vD">Supprimer</button><button class="p" id="vX">Fermer</button></div>`);
  const done = async () => { if (el.querySelector('#vN').value !== p.note) { p.note = el.querySelector('#vN').value; await save('photos', p); } URL.revokeObjectURL(url); closeSheet(); };
  el.querySelector('#vX').onclick = done;
  el.querySelector('#vS').onclick = () => rec && shareOrDownload(rec.b, 'AS-' + (c ? c.nom.replace(/[^\w-]+/g, '_') : 'photo') + '-' + p.date + '-' + p.type + '.jpg');
  el.querySelector('#vD').onclick = async () => { if (await ask('Supprimer cette photo ?', 'Supprimer', 'Annuler', true)) { await remove('photos', p.id); await dbDel('blobs', p.id); URL.revokeObjectURL(url); after && after(); } };
}
async function compareSheet(cid) {
  const ps = S.photos.filter(p => p.clientId === cid);
  const av = ps.filter(p => p.type === 'avant').sort((a, b) => b.date.localeCompare(a.date))[0];
  const ap = ps.filter(p => p.type === 'apres').sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!av || !ap) return toast('Il faut au moins une photo « avant » et une « après »');
  const [ra, rb] = [await dbGet('blobs', av.id), await dbGet('blobs', ap.id)];
  const ua = URL.createObjectURL(ra.b), ub = URL.createObjectURL(rb.b);
  const el = sheet(`<h2>Avant / après</h2><div class="cmp"><img src="${ua}" alt="Avant"><img class="b" src="${ub}" alt="Après"><div class="bar"></div></div>
    <input type="range" id="cR" min="0" max="100" value="50" aria-label="Glisser pour comparer" style="margin-top:8px">
    <p class="hint">Avant du ${esc(fshort(av.date))} (à gauche) · après du ${esc(fshort(ap.date))} (à droite). Fais glisser.</p>
    <button class="w p" id="cX">Fermer</button>`);
  el.querySelector('#cR').oninput = e => { const v = e.target.value; el.querySelector('.b').style.clipPath = `inset(0 0 0 ${v}%)`; el.querySelector('.bar').style.left = v + '%'; };
  el.querySelector('#cX').onclick = () => { URL.revokeObjectURL(ua); URL.revokeObjectURL(ub); closeSheet(); };
}

/* ---------------- Clients ---------------- */
async function vClients() {
  setTitle('Clients');
  main.innerHTML = `<div class="inl"><input id="q" type="search" placeholder="Rechercher un client, une commune…"><button class="p" id="nc" aria-label="Nouveau client">+</button></div><div id="cl" style="margin-top:10px"></div>`;
  const draw = () => {
    const q = $('#q').value.trim().toLowerCase();
    const l = S.clients.filter(c => !q || (c.nom + ' ' + (c.adresse || '') + ' ' + (c.ref || '')).toLowerCase().includes(q)).sort((a, b) => a.nom.localeCompare(b.nom));
    $('#cl').innerHTML = l.length ? `<div class="list">${l.map(c => `<a class="it" href="#client-${esc(c.id)}"><div class="grow"><div class="t">${esc(c.nom)}</div>
      <div class="s">${esc(c.adresse || 'adresse à compléter')}${(c.contrat || []).length ? ' · contrat d\'entretien' : ''}</div></div><span class="mute">›</span></a>`).join('')}</div>`
      : '<div class="card mute">Aucun client. Ajoute-les ici, ou reçois-les de la gestion : bouton « Envoyer les clients au téléphone » du classeur de pilotage, puis Réglages → « Ouvrir… ».</div>';
  };
  $('#q').oninput = draw; draw();
  $('#nc').onclick = async () => { const c = await clientSheet(null); if (c) location.hash = '#client-' + c.id; };
}
function clientSheet(c) {
  return new Promise(res => {
    const neu = !c;
    c = c || { id: uid(), nom: '', tel: '', adresse: '', ref: '', notes: '', autorPhotos: false, contrat: [] };
    const el = sheet(`<h2>${neu ? 'Nouveau client' : 'Modifier le client'}</h2>
      <label>Nom</label><input id="cN" value="${esc(c.nom)}" autocomplete="off">
      <label>Téléphone</label><input id="cT" type="tel" value="${esc(c.tel)}">
      <label>Adresse</label><input id="cA" value="${esc(c.adresse)}">
      <label>Réf. dossier (devis ou contrat de la gestion)</label><input id="cR" list="cRl" value="${esc(c.ref)}" placeholder="CTR-2027-0001"><datalist id="cRl">${(c.dossiers || []).map(d => `<option value="${esc(d.ref)}">${esc(d.type + ' · ' + (d.objet || ''))}</option>`).join('')}</datalist>
      <label>Notes (portail, chien, accès…)</label><textarea id="cNo">${esc(c.notes)}</textarea>
      <label class="chk"><input type="checkbox" id="cP"${c.autorPhotos ? ' checked' : ''}> Autorisation photos signée</label>
      <div class="grid2" style="margin-top:12px"><button id="cX">Annuler</button><button class="p" id="cOK">Enregistrer</button></div>`);
    el.querySelector('#cX').onclick = () => { closeSheet(); res(null); };
    el.querySelector('#cOK').onclick = async () => {
      const nom = el.querySelector('#cN').value.trim(); if (!nom) return toast('Le nom est obligatoire');
      Object.assign(c, { nom, tel: el.querySelector('#cT').value.trim(), adresse: el.querySelector('#cA').value.trim(), ref: el.querySelector('#cR').value.trim(),
        notes: el.querySelector('#cNo').value, autorPhotos: el.querySelector('#cP').checked });
      await save('clients', c); closeSheet(); res(c);
    };
  });
}
async function vClient(id) {
  const c = client(id); if (!c) { location.hash = '#clients'; return; }
  setTitle(c.nom, true);
  const its = S.interventions.filter(i => i.clientId === id).sort((a, b) => b.date.localeCompare(a.date));
  const fs = S.feuilles.filter(f => f.clientId === id).sort((a, b) => b.date.localeCompare(a.date));
  const ms = S.mesures.filter(m => m.clientId === id).sort((a, b) => b.date.localeCompare(a.date));
  const ps = S.photos.filter(p => p.clientId === id);
  const hTot = fs.reduce((s, f) => s + f.lignes.filter(l => l.present).reduce((a, l) => a + num(l.hChantier), 0), 0);
  const u = mapsLink(c);
  main.innerHTML = `
  <div class="card">
    ${c.adresse ? `<div>${esc(c.adresse)}</div>` : '<div class="mute">Adresse à compléter</div>'}
    ${c.tel ? `<div style="margin-top:4px">Tél. <a href="${esc(telLink(c.tel))}">${esc(c.tel)}</a></div>` : ''}
    ${c.ref ? `<div class="mute small">Réf. ${esc(c.ref)}${c.gestionCode ? ' · ' + esc(c.gestionCode) + ' (gestion)' : ''}</div>` : ''}
    ${(c.dossiers || []).length ? `<div class="small" style="margin-top:6px">${c.dossiers.map(d => `<div><b>${esc(d.ref)}</b> ${esc(d.type)} · ${esc(d.objet || '')} <span class="tag ${d.etat === 'Accepté' ? '' : 'gr'}">${esc(d.etat)}</span></div>`).join('')}</div>` : ''}
    ${c.notes ? `<p class="small" style="white-space:pre-wrap;margin:8px 0 0">${esc(c.notes)}</p>` : ''}
    <p class="small ${c.lat ? 'mute' : ''}" style="margin:8px 0 0">${c.lat ? 'Position GPS enregistrée (±' + esc(Math.round(c.acc || 0)) + ' m)' : 'Pas de position GPS : enregistre-la sur place pour l\'itinéraire et la carte.'}</p>
    <div class="grid2" style="margin-top:10px">${u ? `<a class="btn p" href="${esc(u)}" target="_blank" rel="noopener">Itinéraire</a>` : '<button disabled>Itinéraire</button>'}<button id="cGps">📍 Je suis sur place</button></div>
    <div class="grid2" style="margin-top:8px"><button id="cEd">Modifier</button><button id="cInt">+ Intervention</button></div>
  </div>
  <h3>Contrat d'entretien : rythme des passages</h3>
  <div class="card"><div id="ctr"></div><button class="w" id="cAdd" style="margin-top:8px">+ Ajouter une prestation régulière</button>
  <p class="hint">Exemple : tonte tous les 14 jours d'avril à octobre. Le passage suivant apparaît dans « Entretiens à planifier » 14 jours avant.</p></div>
  <h3>Photos (${ps.length})</h3>
  <div class="card"><div class="grid3" style="margin-bottom:8px"><button id="cPh">📷 Photo</button><button id="cCmp">Avant / après</button><button id="cAll" ${ps.length > 9 ? '' : 'disabled'}>Tout voir</button></div>
  ${c.autorPhotos ? '' : '<p class="hint" style="margin-top:0">Pas d\'autorisation photos : usage interne seulement.</p>'}<div class="photos" id="cPhs"></div></div>
  <h3>Mesures (${ms.length})</h3>
  ${ms.length ? `<div class="list">${ms.map(m => `<div class="it" data-ms="${esc(m.id)}"><div class="grow"><div class="t">${esc(m.libelle || (m.type === 'surface' ? 'Surface' : 'Longueur'))}</div>
    <div class="s">${esc(fshort(m.date))} · ${m.methode === 'carte' ? 'sur photo aérienne' : 'GPS'}</div></div><div class="tm">${m.type === 'surface' ? fnum(m.valeur, 0) + ' m²' : fnum(m.valeur, 1) + ' m'}</div></div>`).join('')}</div>` : ''}
  <button class="w" id="cMes" style="margin-bottom:10px">↔ Mesurer pour ce client</button>
  <h3>Interventions</h3>
  ${its.length ? `<div class="list">${its.slice(0, 12).map(i => itRow(i).replace('<div class="tm">' + esc(i.heure || '—') + '</div>', `<div class="tm" style="font-size:14px">${esc(fshort(i.date).slice(0, 5))}</div>`)).join('')}</div>` : '<p class="hint">Aucune.</p>'}
  <h3>Feuilles de chantier (${fs.length}${hTot ? ' · ' + fnum(hTot, 1) + ' h' : ''})</h3>
  ${fs.length ? `<div class="list">${fs.map(fRow).join('')}</div>` : ''}
  <button class="w" id="cF">✎ Nouvelle feuille pour ce client</button>
  <button class="w d" id="cDel" style="margin-top:18px">Supprimer le client</button>`;
  renderThumbs($('#cPhs'), ps.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 9));
  const drawCtr = () => {
    const L = c.contrat || [];
    $('#ctr').innerHTML = L.length ? L.map((l, k) => `<div class="it" style="padding:8px 0;border-bottom:1px solid var(--line);display:flex;gap:8px;align-items:center" data-k="${k}">
      <div class="grow"><b>${esc(l.presta)}</b> · tous les ${esc(l.tousLes)} j · ${esc(MOIS[(num(l.moisDebut) || 1) - 1])} → ${esc(MOIS[(num(l.moisFin) || 12) - 1])}${l.dureeH ? ' · ' + esc(l.dureeH) + ' h' : ''}</div>
      <button class="ce" style="min-height:38px">Modifier</button></div>`).join('') : '<p class="hint" style="margin:0">Aucune prestation régulière.</p>';
    $('#ctr').querySelectorAll('[data-k]').forEach(r => r.querySelector('.ce').onclick = () => ctrSheet(+r.dataset.k));
  };
  const ctrSheet = k => {
    const l = k == null ? { id: uid(), presta: 'Tonte', tousLes: 14, moisDebut: 4, moisFin: 10, dureeH: '' } : Object.assign({}, c.contrat[k]);
    const mo = v => MOIS.map((m, j) => `<option value="${j + 1}"${j + 1 === num(v) ? ' selected' : ''}>${m}</option>`).join('');
    const el = sheet(`<h2>Prestation régulière</h2><label>Prestation</label><select id="kP">${prestaOptions(l.presta)}</select>
      <div class="grid2"><div><label>Tous les (jours)</label><input inputmode="numeric" id="kT" value="${esc(l.tousLes)}"></div><div><label>Durée (h)</label><input inputmode="decimal" id="kD" value="${esc(l.dureeH)}"></div></div>
      <div class="grid2"><div><label>De</label><select id="kM1">${mo(l.moisDebut)}</select></div><div><label>À</label><select id="kM2">${mo(l.moisFin)}</select></div></div>
      <p class="hint">Repères : tonte 7 à 14 j, taille de haie 180 j (2 par an), ramassage des feuilles 21 j en automne.</p>
      <div class="grid3" style="margin-top:10px">${k == null ? '<span></span>' : '<button class="d" id="kDel">Retirer</button>'}<button id="kX">Annuler</button><button class="p" id="kOK">OK</button></div>`);
    el.querySelector('#kX').onclick = closeSheet;
    el.querySelector('#kOK').onclick = async () => {
      Object.assign(l, { presta: el.querySelector('#kP').value, tousLes: Math.max(1, Math.round(num(el.querySelector('#kT').value))), dureeH: el.querySelector('#kD').value,
        moisDebut: +el.querySelector('#kM1').value, moisFin: +el.querySelector('#kM2').value });
      c.contrat = c.contrat || []; if (k == null) c.contrat.push(l); else c.contrat[k] = l;
      await save('clients', c); closeSheet(); drawCtr();
    };
    if (k != null) el.querySelector('#kDel').onclick = async () => { c.contrat.splice(k, 1); await save('clients', c); closeSheet(); drawCtr(); };
  };
  drawCtr();
  $('#cAdd').onclick = () => ctrSheet(null);
  $('#cEd').onclick = async () => { if (await clientSheet(c)) vClient(id); };
  $('#cInt').onclick = () => intSheet(null, { clientId: id });
  $('#cGps').onclick = async () => {
    toast('Recherche de la position…');
    try { const p = await bestFix(6000); c.lat = p.lat; c.lng = p.lng; c.acc = p.acc; await save('clients', c); toast('Position enregistrée (±' + Math.round(p.acc) + ' m)'); vClient(id); }
    catch (e) { toast(gpsErr(e)); }
  };
  $('#cPh').onclick = () => photoFlow({ clientId: id, after: () => vClient(id) });
  $('#cCmp').onclick = () => compareSheet(id);
  $('#cAll').onclick = () => { if (ps.length > 9) { const el = sheet('<h2>Toutes les photos</h2><div class="photos" id="allP"></div><button class="w p" id="aX" style="margin-top:10px">Fermer</button>'); el.querySelector('#aX').onclick = () => { closeSheet(); vClient(id); }; renderThumbs(el.querySelector('#allP'), ps); } };
  $('#cMes').onclick = () => { mesureClient = id; location.hash = '#mesure'; };
  main.querySelectorAll('[data-ms]').forEach(el => el.onclick = () => mesureSheet(S.mesures.find(m => m.id === el.dataset.ms)));
  bindIts(main);
  $('#cF').onclick = () => newFeuille({ clientId: id });
  $('#cDel').onclick = async () => {
    if (!await ask('Supprimer ' + c.nom + ' ? Ses interventions, feuilles, mesures et photos restent, mais sans client.', 'Supprimer', 'Annuler', true)) return;
    await remove('clients', id); location.hash = '#clients';
  };
}

/* ---------------- GPS et géométrie ---------------- */
const R_T = 6371008.8;
function proj(pts) { // projection locale en mètres autour du premier point
  if (!pts.length) return [];
  const [la0, lo0] = pts[0]; const k = Math.cos(la0 * Math.PI / 180);
  return pts.map(([la, lo]) => [(lo - lo0) * Math.PI / 180 * R_T * k, (la - la0) * Math.PI / 180 * R_T]);
}
function longueur(pts, ferme) {
  const p = proj(pts); let s = 0;
  for (let i = 1; i < p.length; i++) s += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  if (ferme && p.length > 2) s += Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]);
  return s;
}
function aire(pts) {
  const p = proj(pts); let s = 0;
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return Math.abs(s) / 2;
}
function simplifie(pts, tol) { // Douglas-Peucker en mètres
  if (pts.length < 3) return pts.slice();
  const p = proj(pts); const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let md = 0, mi = -1;
    const [x1, y1] = p[a], [x2, y2] = p[b]; const L = Math.hypot(x2 - x1, y2 - y1) || 1e-9;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((x2 - x1) * (y1 - p[i][1]) - (x1 - p[i][0]) * (y2 - y1)) / L; if (d > md) { md = d; mi = i; } }
    if (md > tol && mi > 0) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function gpsErr(e) {
  if (!('geolocation' in navigator)) return 'GPS indisponible sur cet appareil';
  if (e && e.code === 1) return 'Position refusée : autorise la localisation pour l\'appli dans les réglages du téléphone';
  if (e && e.code === 3) return 'Pas de position précise pour l\'instant : mets-toi à découvert et réessaie';
  return 'GPS : ' + (e && e.message || 'erreur');
}
function bestFix(ms) { // meilleure position sur une durée (moyenne pondérée des meilleures)
  return new Promise((res, rej) => {
    if (!navigator.geolocation) return rej({ code: 0 });
    const fx = []; let done = false;
    const w = navigator.geolocation.watchPosition(p => fx.push({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }),
      e => { if (!done) { done = true; navigator.geolocation.clearWatch(w); rej(e); } }, { enableHighAccuracy: true, maximumAge: 0, timeout: ms + 4000 });
    setTimeout(() => { if (done) return; done = true; navigator.geolocation.clearWatch(w); fx.length ? res(moyenne(fx)) : rej({ code: 3 }); }, ms);
  });
}
function moyenne(fx) {
  const best = Math.min(...fx.map(f => f.acc));
  const use = fx.filter(f => f.acc <= Math.max(best * 1.5, best + 2));
  let W = 0, la = 0, lo = 0;
  for (const f of use) { const w = 1 / Math.max(1, f.acc) ** 2; W += w; la += f.lat * w; lo += f.lng * w; }
  return { lat: la / W, lng: lo / W, acc: Math.max(best / Math.sqrt(use.length), best * 0.5), n: use.length };
}

/* ---------------- Mesure ---------------- */
let mesureClient = null;
const CAT = { // grille V2 en vigueur (référence, majoré), € HT
  haie: [['HAI-1', 'Hauteur < 1,5 m', 8, 10], ['HAI-2', '1,5 à 2 m', 12, 14], ['HAI-3', '2 à 3 m', 15, 18], ['HAI-4', '> 3 m (contrôler le temps)', 20, 24],
    ['RAB-1', 'Rabattage < 1 m', 25, 30], ['RAB-2', 'Rabattage > 1 m', 35, 40]],
};
function estimTonte(m2, maj) {
  if (m2 < 250) return { code: 'TON-0', prix: maj ? 80 : 60, det: 'forfait < 250 m²' };
  const T = [[1000, 'TON-1', 0.2, 0.3, 60, 90], [3000, 'TON-2', 0.15, 0.23, 200, 306.67], [Infinity, 'TON-3', 0.1, 0.15, 450, 675]];
  const t = T.find(x => m2 <= x[0]); const pu = maj ? t[3] : t[2]; const mini = maj ? t[5] : t[4];
  return { code: t[1], prix: Math.max(m2 * pu, mini), det: fnum(pu, 2) + ' €/m²' + (m2 * pu < mini ? ', minimum ' + fnum(mini, 2) + ' €' : '') };
}
async function vMesure() {
  setTitle('Mesure');
  let type = 'longueur', methode = 'gps', mode = 'points';
  let pts = [], fixes = [], watch = null, last = null, run = false, map = null, layer = null, me = null, capt = null;
  const cid = mesureClient; mesureClient = null;
  main.innerHTML = `
  <div class="seg" id="sT"><button data-v="longueur" class="on">Longueur (haie)</button><button data-v="surface">Surface (pelouse)</button></div>
  <div class="seg" id="sM"><button data-v="gps" class="on">En marchant (GPS)</button><button data-v="carte">Sur photo aérienne</button></div>
  <div class="card" style="text-align:center"><div class="big" id="val">0<small>m</small></div><div class="hint" id="sub">&nbsp;</div></div>
  <div id="gpsBox">
    <div class="row" style="margin:4px 2px"><span class="acc"><span class="dot" id="dot"></span><span id="accT">GPS arrêté</span></span>
      <span class="grow"></span><div class="seg" id="sP" style="margin:0;min-width:190px"><button data-v="points" class="on">Points</button><button data-v="trace">Trace</button></div></div>
    <p class="hint" id="help"></p>
  </div>
  <div class="map" id="map"></div>
  <div id="acts"></div>
  <div id="est"></div>`;
  map = L.map('map', { zoomControl: true, attributionControl: true }).setView([48.7233, 4.6181], 15);
  L.tileLayer('https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/jpeg',
    { maxNativeZoom: 19, maxZoom: 21, attribution: 'Photo © IGN' }).addTo(map);
  layer = L.layerGroup().addTo(map);
  const c0 = cid && client(cid);
  if (c0 && c0.lat) map.setView([c0.lat, c0.lng], 19);
  const ferme = () => type === 'surface';
  const draw = () => {
    layer.clearLayers();
    const ll = pts.map(p => [p[0], p[1]]);
    if (ll.length > 1) (ferme() && ll.length > 2 ? L.polygon(ll, { color: '#84cc16', weight: 3, fillOpacity: .25 }) : L.polyline(ll, { color: '#84cc16', weight: 4 })).addTo(layer);
    if (methode === 'carte' || mode === 'points') ll.forEach((p, k) => L.circleMarker(p, { radius: 6, color: '#fff', weight: 2, fillColor: '#14532d', fillOpacity: 1 }).bindTooltip(String(k + 1)).addTo(layer));
    const v = valeur();
    $('#val').innerHTML = (type === 'surface' ? fnum(v, 0) + '<small>m²</small>' : fnum(v, 1) + '<small>m</small>');
    const per = type === 'surface' && pts.length > 2 ? 'Périmètre ' + fnum(longueur(pts, true), 1) + ' m · ' : '';
    $('#sub').textContent = pts.length ? per + pts.length + ' point(s)' + (methode === 'gps' ? ' · incertitude ≈ ' + incert() : '') : (methode === 'carte' ? 'Touche la photo pour poser les points' : ' ');
    acts(); estim();
  };
  const valeur = () => type === 'surface' ? (pts.length > 2 ? aire(pts) : 0) : longueur(pts, false);
  const incert = () => { // ordre de grandeur de l'erreur
    const a = pts.map(p => p[2] || 3); if (!a.length) return '';
    const e = Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
    if (type === 'surface') { // erreur d'aire : chaque angle déplacé de ± e fait varier l'aire de e × (distance entre ses deux voisins) / 2
      const P = proj(pts); let q = 0; const n = P.length;
      for (let i = 0; i < n; i++) { const a = P[(i - 1 + n) % n], b = P[(i + 1) % n]; q += (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2; }
      const ea = (mode === 'points' ? e : e * 1.3) * Math.sqrt(q) / 2;
      return '± ' + fnum(Math.min(valeur(), ea), 0) + ' m²' + (ea > valeur() * 0.15 ? ' (petite surface : la photo aérienne sera plus précise)' : '');
    }
    return '± ' + fnum(mode === 'points' ? e * 1.4 : e * 1.4 + longueur(pts) * 0.03, 1) + ' m';
  };
  const qual = acc => acc <= 5 ? 'ok' : acc <= 10 ? 'mid' : 'bad';
  const showAcc = acc => { $('#dot').className = 'dot ' + qual(acc); $('#accT').textContent = 'Précision ± ' + Math.round(acc) + ' m' + (acc > S.set.precisionMax ? ' (attends…)' : ''); };
  const startGPS = () => {
    if (watch != null) return;
    if (!navigator.geolocation) { $('#accT').textContent = 'GPS indisponible'; return; }
    $('#accT').textContent = 'Recherche du GPS…';
    watch = navigator.geolocation.watchPosition(p => {
      const f = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, t: Date.now() };
      showAcc(f.acc); fixes.push(f); if (fixes.length > 30) fixes.shift();
      if (!me) { me = L.circle([f.lat, f.lng], { radius: f.acc, color: '#2f7dff', weight: 1, fillOpacity: .15 }).addTo(map); if (!pts.length && !(c0 && c0.lat)) map.setView([f.lat, f.lng], 19); }
      else me.setLatLng([f.lat, f.lng]).setRadius(f.acc);
      if (capt) capt.push(f);
      if (run && mode === 'trace' && f.acc <= S.set.precisionMax) {
        if (!last || longueur([[last.lat, last.lng], [f.lat, f.lng]]) >= Math.max(2.5, f.acc * 0.6)) { pts.push([f.lat, f.lng, f.acc]); last = f; draw(); }
      }
    }, e => { $('#accT').textContent = gpsErr(e); $('#dot').className = 'dot bad'; }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
  };
  const stopGPS = () => { if (watch != null) navigator.geolocation.clearWatch(watch); watch = null; };
  cleanup = () => { stopGPS(); try { map.remove(); } catch (e) {} };
  const help = () => {
    $('#help').textContent = mode === 'points'
      ? (type === 'surface' ? 'Place-toi à chaque angle de la pelouse et appuie sur « Point ici ». Reste immobile 5 secondes. Le plus précis.'
        : 'Place-toi au début de la haie, appuie sur « Point ici », reste immobile 5 secondes. Fais de même à chaque angle et à la fin. Le plus précis pour une haie droite.')
      : (type === 'surface' ? 'Appuie sur « Démarrer » et fais le tour de la pelouse en marchant au bord, puis « Terminer ».'
        : 'Appuie sur « Démarrer » et marche le long de la haie, puis « Terminer ». Pratique pour une haie courbe.');
  };
  const acts = () => {
    const A = $('#acts'); let h = '';
    if (methode === 'gps' && mode === 'points') h = `<button class="p w" id="aPt" ${capt ? 'disabled' : ''}>${capt ? 'Mesure en cours… ne bouge pas' : '📍 Point ici'}</button>`;
    if (methode === 'gps' && mode === 'trace') h = run ? '<button class="t w" id="aStop">■ Terminer</button>' : `<button class="p w" id="aGo">▶ ${pts.length ? 'Reprendre' : 'Démarrer'}</button>`;
    h += `<div class="grid3" style="margin-top:8px"><button id="aUn" ${pts.length ? '' : 'disabled'}>↶ Annuler</button><button id="aClr" ${pts.length ? '' : 'disabled'}>Effacer</button><button class="p" id="aSv" ${valeur() > 0 && !run ? '' : 'disabled'}>Enregistrer</button></div>`;
    A.innerHTML = h;
    const b = s => A.querySelector(s);
    if (b('#aPt')) b('#aPt').onclick = () => {
      const t0 = Date.now(); capt = fixes.filter(f => t0 - f.t < 1500); acts();
      setTimeout(() => {
        let all = capt; capt = null;
        if (!all.length && fixes.length && Date.now() - fixes[fixes.length - 1].t < 15000) all = [fixes[fixes.length - 1]]; // téléphone immobile : pas de nouvelle position
        const ok = all.filter(f => f.acc <= S.set.precisionMax * 1.5);
        if (!all.length) { toast('Pas de signal GPS'); return acts(); }
        const m = moyenne(ok.length ? ok : all);
        if (m.acc > S.set.precisionMax) toast('Point pris mais précision faible (± ' + Math.round(m.acc) + ' m)');
        pts.push([m.lat, m.lng, m.acc]); map.panTo([m.lat, m.lng]); draw();
        try { navigator.vibrate && navigator.vibrate(80); } catch (e) {}
      }, 5000);
    };
    if (b('#aGo')) b('#aGo').onclick = () => { run = true; last = null; acts(); };
    if (b('#aStop')) b('#aStop').onclick = () => { run = false; const s = simplifie(pts, 1.2); pts = s; draw(); };
    b('#aUn').onclick = () => { pts.pop(); last = null; draw(); };
    b('#aClr').onclick = async () => { if (await ask('Effacer la mesure en cours ?', 'Effacer')) { pts = []; last = null; run = false; draw(); } };
    b('#aSv').onclick = () => mesureSheet(null, { type, methode: methode === 'carte' ? 'carte' : 'gps-' + mode, valeur: valeur(), points: pts.map(p => [+p[0].toFixed(7), +p[1].toFixed(7)]), clientId: cid || '', incert: methode === 'gps' ? incert() : '' });
  };
  const estim = () => {
    const v = valeur(); const E = $('#est'); if (!(v > 0)) { E.innerHTML = ''; return; }
    if (type === 'longueur') {
      E.innerHTML = `<h3>Estimation taille de haie (grille V2, HT)</h3><div class="card">
        <div class="row"><label class="chk"><input type="checkbox" id="f1" checked> Côté 1</label><label class="chk"><input type="checkbox" id="f2" checked> Côté 2</label><label class="chk"><input type="checkbox" id="f3" checked> Dessus</label></div>
        <table class="est" id="et"></table><p class="hint">Coefficients de ta grille : 0,25 par côté, 0,5 pour le dessus. Indicatif : le devis se fait dans la gestion.</p></div>`;
      const up = () => {
        const k = (E.querySelector('#f1').checked ? .25 : 0) + (E.querySelector('#f2').checked ? .25 : 0) + (E.querySelector('#f3').checked ? .5 : 0);
        E.querySelector('#et').innerHTML = '<tr><td class="mute">Code</td><td class="mute">Réf.</td><td class="mute">Majoré</td></tr>' + CAT.haie.map(([c, l, r, m]) => {
          const kk = c.startsWith('RAB') ? 1 : k; return `<tr><td><b>${c}</b> <span class="mute small">${l}</span></td><td style="text-align:right">${eur(v * r * kk)}</td><td>${eur(v * m * kk)}</td></tr>`;
        }).join('');
      };
      E.querySelectorAll('input').forEach(i => i.onchange = up); up();
    } else {
      const t0 = estimTonte(v, false), t1 = estimTonte(v, true);
      const L2 = [['Tonte (' + t0.code + ')', t0.prix, t1.prix, t0.det], ['Scarification', v * .45, v * .54, '0,45 €/m²'], ['Scarification + regarnissage', v * .65, v * .78, '0,65 €/m²'],
        ['Engazonnement', Math.max(v * 3, 350), Math.max(v * 3.6, 420), '3 €/m², mini 350 €'], ['Débroussaillage léger', v * .3, v * .36, '0,30 €/m²']];
      E.innerHTML = `<h3>Estimation (grille V2, HT)</h3><div class="card"><table class="est"><tr><td class="mute">Prestation</td><td class="mute" style="text-align:right">Réf.</td><td class="mute">Majoré</td></tr>
        ${L2.map(([l, a, b, d]) => `<tr><td>${esc(l)} <span class="mute small">${esc(d)}</span></td><td style="text-align:right">${eur(a)}</td><td>${eur(b)}</td></tr>`).join('')}</table>
        <p class="hint">Indicatif : le devis se fait dans la gestion. Surface mesurée au bord extérieur : retire les massifs et la terrasse si besoin.</p></div>`;
    }
  };
  map.on('click', e => { if (methode !== 'carte') return; pts.push([e.latlng.lat, e.latlng.lng]); draw(); });
  const seg = (sel, f) => main.querySelectorAll(sel + ' button').forEach(b => b.onclick = async () => {
    if (pts.length && sel !== '#sT' && !await ask('Changer de méthode efface la mesure en cours. Continuer ?', 'Continuer')) return;
    main.querySelectorAll(sel + ' button').forEach(x => x.classList.toggle('on', x === b)); f(b.dataset.v);
  });
  seg('#sT', v => { type = v; help(); draw(); });
  seg('#sM', v => { methode = v; pts = []; run = false; $('#gpsBox').hidden = v !== 'gps'; if (v === 'gps') startGPS(); else stopGPS(); draw(); });
  seg('#sP', v => { mode = v; pts = []; run = false; help(); draw(); });
  help(); draw(); startGPS();
}
function mesureSheet(m, neu) {
  const isNew = !m;
  m = m || Object.assign({ id: uid(), date: today(), libelle: '' }, neu);
  const el = sheet(`<h2>${isNew ? 'Enregistrer la mesure' : 'Mesure'}</h2>
    <div class="tot">${m.type === 'surface' ? fnum(m.valeur, 0) + ' m²' : fnum(m.valeur, 1) + ' m'}</div>
    <p class="hint">${esc(fshort(m.date))} · ${m.methode === 'carte' ? 'sur photo aérienne' : 'GPS'}${m.incert ? ' · ' + esc(m.incert) : ''}${m.type === 'surface' ? ' · périmètre ' + fnum(longueur(m.points, true), 1) + ' m' : ''}</p>
    <label>Libellé</label><input id="mL" value="${esc(m.libelle)}" placeholder="${m.type === 'surface' ? 'Pelouse arrière' : 'Haie de thuyas côté rue'}">
    <label>Client</label><select id="mC">${clientOptions(m.clientId)}</select>
    <div class="grid${isNew ? '2' : '3'}" style="margin-top:12px">${isNew ? '' : '<button class="d" id="mD">Supprimer</button>'}<button id="mX">${isNew ? 'Annuler' : 'Fermer'}</button><button class="p" id="mOK">Enregistrer</button></div>`);
  el.querySelector('#mX').onclick = closeSheet;
  el.querySelector('#mOK').onclick = async () => { m.libelle = el.querySelector('#mL').value.trim(); m.clientId = el.querySelector('#mC').value; await save('mesures', m); closeSheet(); toast('Mesure enregistrée'); if (!isNew) route(); };
  if (!isNew) el.querySelector('#mD').onclick = async () => { if (await ask('Supprimer cette mesure ?', 'Supprimer', 'Annuler', true)) { await remove('mesures', m.id); route(); } };
}

/* ---------------- Bibliothèques chargées à la demande ---------------- */
const libs = {};
function loadLib(src) {
  return libs[src] || (libs[src] = new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = src; sc.onload = res; sc.onerror = () => { delete libs[src]; rej(new Error('Bibliothèque ' + src + ' indisponible')); }; document.head.appendChild(sc); }));
}

/* ---------------- Tickets, pleins et relevés du camion ---------------- */
const CAT_DEP = ['Carburant véhicules', 'Carburant matériel', 'Fournitures et végétaux chantier', 'Déchetterie et évacuation', 'Location de matériel',
  'Consommables et petit matériel (< 500 € HT)', 'EPI et vêtements de travail', 'Entretien et réparation véhicules', 'Entretien et réparation matériel',
  'Repas et déplacements', 'Fournitures administratives', 'Autres charges'];
const PAYE = ['Compte CIC', 'Adrien (perso)', 'Théo (perso)', 'Espèces'];
const MODES = ['Carte bancaire', 'Espèces', 'Chèque', 'Virement', 'Prélèvement'];
const TAUX = [[0.2, '20 %'], [0.1, '10 %'], [0.055, '5,5 %'], [0, '0 %']];
const ht = d => Math.round(num(d.ttc) / (1 + num(d.taux)) * 100) / 100;
const toutesRefs = () => { const m = new Map(); for (const c of S.clients) { if (c.ref) m.set(c.ref, c.nom); for (const d of (c.dossiers || [])) m.set(d.ref, c.nom + ' · ' + (d.objet || d.type)); } return [...m]; };
function depRow(d) {
  const lib = d.kind === 'releve' ? 'Relevé compteur' : (d.fournisseur || d.categorie);
  const right = d.kind === 'releve' ? fnum(num(d.km), 0) + ' km' : eur(num(d.ttc));
  return `<div class="it" data-dep="${esc(d.id)}">${d.thumb ? `<img src="${esc(d.thumb)}" alt="" style="width:44px;height:44px;object-fit:cover;border-radius:8px">` : '<span style="width:44px;text-align:center;font-size:22px">🧾</span>'}
    <div class="grow"><div class="t">${esc(lib)} ${d.exporte ? '<span class="tag gr">exporté</span>' : '<span class="tag or">à exporter</span>'}</div>
    <div class="s">${esc(fshort(d.date))}${d.kind === 'releve' ? '' : ' · ' + esc(d.categorie)}${d.ref ? ' · ' + esc(d.ref) : ''}${d.km && d.kind !== 'releve' ? ' · ' + fnum(num(d.km), 0) + ' km' : ''}</div></div><div class="tm" style="font-size:16px;text-align:right">${esc(right)}</div></div>`;
}
async function vDepenses() {
  setTitle('Saisies du terrain');
  const l = S.depenses.slice().sort((a, b) => b.date.localeCompare(a.date) || b.maj - a.maj);
  const ne = l.filter(d => !d.exporte);
  const mois = today().slice(0, 7);
  const totM = l.filter(d => d.kind !== 'releve' && d.date.startsWith(mois)).reduce((s, d) => s + num(d.ttc), 0);
  main.innerHTML = `<div class="seg"><button onclick="location.hash='#feuilles'">Feuilles de chantier</button><button class="on">Tickets et pleins</button></div>
  <div class="grid2"><button class="p" id="dN">+ Ticket / facture</button><button id="dK">Relevé compteur</button></div>
  <div class="card ok" style="margin-top:10px"><b>Vers le classeur de pilotage</b><p class="small mute" style="margin:4px 0 8px">Crée un fichier .zip (tickets + photos) à ouvrir sur le PC avec le bouton « Importer les tickets du téléphone » : lignes ACHATS, pleins et relevés dans VÉHICULE, photos rangées dans Pilotage\\Justificatifs.</p>
    <div class="grid2"><button id="dE1" ${ne.length ? '' : 'disabled'}>Exporter les ${ne.length} nouveaux</button><button id="dE2" ${l.length ? '' : 'disabled'}>Tout réexporter</button></div></div>
  <p class="hint">Ce mois-ci : ${eur(totM)} TTC de tickets.</p>
  ${l.length ? `<div class="list">${l.map(depRow).join('')}</div>` : '<div class="card mute">Aucun ticket pour l\'instant. Photographie chaque ticket dès l\'achat : il ne se perdra plus dans le camion.</div>'}`;
  $('#dN').onclick = () => depenseSheet(null);
  $('#dK').onclick = () => depenseSheet(null, { kind: 'releve' });
  $('#dE1').onclick = () => exportDepenses(ne);
  $('#dE2').onclick = () => exportDepenses(l);
  main.querySelectorAll('[data-dep]').forEach(el => el.onclick = () => depenseSheet(S.depenses.find(d => d.id === el.dataset.dep)));
}
function depenseSheet(d, pre = {}) {
  const neu = !d;
  d = d || Object.assign({ id: uid(), kind: 'achat', date: today(), fournisseur: '', libelle: '', categorie: 'Carburant véhicules', ref: '', ttc: '', taux: 0.2,
    payePar: 'Compte CIC', mode: 'Carte bancaire', km: '', litres: '', plein: true, remarque: '', photo: false, thumb: '', exporte: false }, pre);
  let blob = null;
  const rel = d.kind === 'releve';
  const refs = toutesRefs();
  const el = sheet(`<h2>${rel ? 'Relevé du compteur' : neu ? 'Nouveau ticket' : 'Ticket'}</h2>
    ${rel ? '' : `<div class="grid2" style="margin-bottom:6px"><button class="p" id="dPh">📷 ${d.photo ? 'Reprendre la photo' : 'Photo du ticket'}</button><button id="dPg">Depuis la galerie</button></div>
      <div id="dTh">${d.thumb ? `<img src="${esc(d.thumb)}" alt="Ticket" style="max-height:140px;border-radius:10px">` : '<p class="hint">Pas encore de photo : ton comptable en aura besoin.</p>'}</div>`}
    <div class="grid2"><div><label>Date</label><input type="date" id="dD" value="${esc(d.date)}"></div>
      <div><label>Km au compteur</label><input inputmode="numeric" id="dKm" value="${esc(d.km)}"></div></div>
    ${rel ? '<label>Remarque</label><input id="dR" value="' + esc(d.remarque) + '">' : `
    <label>Fournisseur</label><input id="dF" list="dFl" value="${esc(d.fournisseur)}" placeholder="TOTAL, Brico Dépôt…"><datalist id="dFl">${[...new Set(S.depenses.map(x => x.fournisseur).filter(Boolean))].map(f => `<option value="${esc(f)}">`).join('')}</datalist>
    <label>Catégorie</label><select id="dC">${CAT_DEP.map(c => `<option${c === d.categorie ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>
    <div id="dPlein"><label class="chk"><input type="checkbox" id="dPl"${d.plein ? ' checked' : ''}> Plein du camion (va aussi dans VÉHICULE)</label>
      <label>Litres</label><input inputmode="decimal" id="dL" value="${esc(d.litres)}"></div>
    <div class="grid2"><div><label>Montant TTC (€)</label><input inputmode="decimal" id="dM" value="${esc(d.ttc)}"></div>
      <div><label>TVA</label><select id="dT">${TAUX.map(([v, l]) => `<option value="${v}"${num(d.taux) === v ? ' selected' : ''}>${l}</option>`).join('')}</select></div></div>
    <p class="hint" id="dHT"></p>
    <label>Chantier (si l'achat est pour un chantier)</label><input id="dRef" list="dRl" value="${esc(d.ref)}" placeholder="Hors chantier"><datalist id="dRl">${refs.map(([r, n]) => `<option value="${esc(r)}">${esc(n)}</option>`).join('')}</datalist>
    <div class="grid2"><div><label>Payé par</label><select id="dP">${PAYE.map(x => `<option${x === d.payePar ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></div>
      <div><label>Mode</label><select id="dMo">${MODES.map(x => `<option${x === d.mode ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></div></div>
    <label>Libellé / remarque</label><input id="dR" value="${esc(d.libelle)}" placeholder="Gazole, 2 sacs de terreau…">`}
    <div class="grid${neu ? '2' : '3'}" style="margin-top:12px">${neu ? '' : '<button class="d" id="dX2">Supprimer</button>'}<button id="dX">Annuler</button><button class="p" id="dOK">Enregistrer</button></div>`);
  const q = x => el.querySelector(x);
  const upd = () => {
    if (rel) return;
    const carb = q('#dC').value === 'Carburant véhicules';
    q('#dPlein').hidden = !carb;
    const t = num(q('#dM').value), r = num(q('#dT').value);
    q('#dHT').textContent = t ? 'HT ' + eur(Math.round(t / (1 + r) * 100) / 100) + ' · TVA ' + eur(Math.round((t - t / (1 + r)) * 100) / 100) : '';
    q('#dMo').disabled = false;
  };
  if (!rel) {
    ['#dC', '#dM', '#dT'].forEach(x => q(x).addEventListener('input', upd)); q('#dC').addEventListener('change', upd); upd();
    q('#dP').onchange = () => { if (q('#dP').value === 'Espèces') q('#dMo').value = 'Espèces'; };
    const take = async cap => {
      const f = await pickFile('image/*', cap); if (!f.length) return;
      blob = await compress(f[0], 2000, 0.85); const th = await blobToDataURL(await compress(f[0], 300, 0.7));
      d.thumb = th; q('#dTh').innerHTML = `<img src="${esc(th)}" alt="Ticket" style="max-height:140px;border-radius:10px">`;
    };
    q('#dPh').onclick = () => take(true); q('#dPg').onclick = () => take(false);
  }
  q('#dX').onclick = closeSheet;
  if (!neu) q('#dX2').onclick = async () => { if (await ask('Supprimer ce ' + (rel ? 'relevé' : 'ticket') + ' ?', 'Supprimer', 'Annuler', true)) { await remove('depenses', d.id); await dbDel('blobs', 'dep-' + d.id); route(); } };
  q('#dOK').onclick = async () => {
    d.date = q('#dD').value || today(); d.km = q('#dKm').value.trim();
    if (rel) { d.remarque = q('#dR').value.trim(); if (!num(d.km)) return toast('Indique le kilométrage'); }
    else {
      Object.assign(d, { fournisseur: q('#dF').value.trim().toUpperCase(), categorie: q('#dC').value, ttc: q('#dM').value.trim(), taux: num(q('#dT').value),
        ref: q('#dRef').value.trim(), payePar: q('#dP').value, mode: q('#dMo').value, libelle: q('#dR').value.trim(), plein: q('#dPl').checked, litres: q('#dL').value.trim() });
      if (!num(d.ttc)) return toast('Indique le montant TTC');
      if (!d.fournisseur) return toast('Indique le fournisseur');
    }
    if (blob) { await dbPut('blobs', { id: 'dep-' + d.id, b: blob }); d.photo = true; }
    d.exporte = false; await save('depenses', d); closeSheet(); toast(rel ? 'Relevé enregistré' : 'Ticket enregistré' + (d.photo ? '' : ' (sans photo)'));
    if (location.hash === '#depenses' || location.hash === '#jour' || location.hash === '') route();
  };
}
async function exportDepenses(list) {
  if (!list.length) return;
  toast('Préparation du fichier…');
  try { await loadLib('lib/jszip.min.js'); } catch (e) { return toast(e.message); }
  const zip = new window.JSZip();
  const n2 = v => { const x = Math.round(num(v) * 100) / 100; return x ? String(x).replace('.', ',') : ''; };
  const cell = v => { const s = String(v ?? ''); return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const A = [['Id', 'Date', 'Fournisseur', 'Libellé', 'Catégorie', 'Chantier', 'Montant HT', 'Taux TVA', 'TVA', 'TTC', 'Payé par', 'Date de paiement', 'Mode', 'Photo', 'Remarque']];
  const V = [['Id', 'Date', 'Km au compteur', 'Type', 'Litres', 'Montant TTC', 'Remarque']];
  for (const d of list.slice().sort((a, b) => a.date.localeCompare(b.date))) {
    let ph = '';
    if (d.photo) { const r = await dbGet('blobs', 'dep-' + d.id); if (r) { ph = 'photos/' + d.date.replace(/-/g, '') + '_' + (d.fournisseur || 'ticket').replace(/[^\w-]+/g, '_').slice(0, 30) + '_' + n2(d.ttc).replace(',', '-') + '_' + d.id + '.jpg'; zip.file(ph, r.b); } }
    if (d.kind === 'releve') { V.push([d.id, fshort(d.date), n2(d.km), 'Relevé compteur', '', '', d.remarque]); continue; }
    const h = ht(d), t = Math.round(num(d.ttc) * 100) / 100;
    const paye = d.payePar === 'Compte CIC' && d.mode === 'Virement' ? '' : fshort(d.date);
    A.push([d.id, fshort(d.date), d.fournisseur, d.libelle || d.categorie, d.categorie, d.ref || '', n2(h), String(d.taux).replace('.', ','), n2(t - h), n2(t), d.payePar, paye, d.mode, ph ? ph.slice(7) : '', d.km ? 'Km ' + d.km : '']);
    if (d.categorie === 'Carburant véhicules' && d.plein) V.push([d.id, fshort(d.date), n2(d.km), 'Plein', n2(d.litres), n2(t), d.fournisseur]);
    else if (d.categorie === 'Entretien et réparation véhicules') V.push([d.id, fshort(d.date), n2(d.km), 'Entretien', '', n2(t), d.libelle || d.fournisseur]);
    else if (num(d.km)) V.push([d.id + '-km', fshort(d.date), n2(d.km), 'Relevé compteur', '', '', d.fournisseur]);
  }
  const csv = rows => '﻿' + rows.map(r => r.map(cell).join(';')).join('\r\n');
  zip.file('achats.csv', csv(A)); zip.file('vehicule.csv', csv(V));
  const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/zip' });
  const nom = 'TERRAIN_TICKETS_' + today().replace(/-/g, '') + '_' + pad2(new Date().getHours()) + pad2(new Date().getMinutes()) + '.zip';
  await shareOrDownload(blob, nom, 'Tickets A.S\' Paysage');
  for (const d of list) if (!d.exporte) { d.exporte = true; await save('depenses', d); }
  toast((A.length - 1) + ' ticket(s), ' + (V.length - 1) + ' ligne(s) véhicule exportés');
  if (location.hash === '#depenses') vDepenses();
}

/* ---------------- Bon d'intervention signé ---------------- */
function bonSheet(f, after) {
  const c = client(f.clientId);
  if (!c) return toast('Choisis d\'abord le client de la feuille');
  const qui = f.lignes.filter(l => l.present).map(l => l.nom).join(', ');
  const el = sheet(`<h2>Bon d'intervention</h2>
    <div class="card small"><b>${esc(c.nom)}</b><br>${esc(fdate(f.date))}${f.ref ? ' · réf. ' + esc(f.ref) : ''}<br>Intervenants : ${esc(qui || '—')}
      <p style="margin:8px 0 0;white-space:pre-wrap"><b>Travaux réalisés :</b> ${esc(f.travaux || '—')}</p>${f.aPrevoir ? `<p style="margin:6px 0 0;white-space:pre-wrap"><b>Observations :</b> ${esc(f.aPrevoir)}</p>` : ''}</div>
    <label>Nom du signataire</label><input id="bN" value="${esc(f.bon ? f.bon.nom : c.nom)}">
    <label>Signature du client</label>
    <canvas id="bC" style="width:100%;height:190px;background:#fff;border:1px solid var(--line);border-radius:12px;touch-action:none"></canvas>
    <div class="grid3" style="margin-top:10px"><button id="bE">Effacer</button><button id="bX">Annuler</button><button class="p" id="bOK">Valider</button></div>
    <p class="hint">Le bon ne montre ni les heures ni les prix.</p>`);
  const cv = el.querySelector('#bC'); const r = cv.getBoundingClientRect(); const k = window.devicePixelRatio || 1;
  cv.width = r.width * k; cv.height = r.height * k; const g = cv.getContext('2d'); g.scale(k, k);
  g.lineWidth = 2.4; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#10233f';
  let draw = false, vide = true, last = null;
  const pt = e => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  cv.onpointerdown = e => { draw = true; last = pt(e); cv.setPointerCapture(e.pointerId); };
  cv.onpointermove = e => { if (!draw) return; const p = pt(e); g.beginPath(); g.moveTo(...last); g.lineTo(...p); g.stroke(); last = p; vide = false; };
  cv.onpointerup = cv.onpointercancel = () => { draw = false; };
  el.querySelector('#bE').onclick = () => { g.clearRect(0, 0, cv.width, cv.height); vide = true; };
  el.querySelector('#bX').onclick = closeSheet;
  el.querySelector('#bOK').onclick = async () => {
    if (vide) return toast('Il manque la signature');
    f.bon = { nom: el.querySelector('#bN').value.trim(), sig: cv.toDataURL('image/png'), at: new Date().toISOString(), w: r.width, h: r.height };
    await save('feuilles', f); closeSheet(); toast('Bon signé');
    await bonPDF(f, true); after && after();
  };
}
async function bonPDF(f, partager) {
  try { await loadLib('lib/jspdf.umd.min.js'); } catch (e) { return toast(e.message); }
  const { jsPDF } = window.jspdf; const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const c = client(f.clientId) || {}; const so = S.set.societe; const W = 210, M = 18;
  let y = 16;
  try { const lg = await (await fetch('logo.png')).blob(); doc.addImage(await blobToDataURL(lg), 'PNG', M, y - 4, 46, 20); } catch (e) {}
  doc.setFontSize(9); doc.setTextColor(80);
  [so.nom, so.adresse, [so.tel, so.email].filter(Boolean).join(' · '), so.siret ? 'SIRET ' + so.siret : ''].filter(Boolean).forEach((t, i) => doc.text(t, W - M, y + i * 4.5, { align: 'right' }));
  y = 46; doc.setTextColor(20, 83, 45); doc.setFontSize(18); doc.text("Bon d'intervention", M, y);
  doc.setDrawColor(132, 204, 22); doc.setLineWidth(0.8); doc.line(M, y + 3, W - M, y + 3);
  y += 13; doc.setTextColor(30); doc.setFontSize(11);
  const ligne = (lab, val) => { doc.setFont(undefined, 'bold'); doc.text(lab, M, y); doc.setFont(undefined, 'normal'); const t = doc.splitTextToSize(String(val || '—'), W - 2 * M - 42); doc.text(t, M + 42, y); y += Math.max(1, t.length) * 5.4 + 2.5; };
  ligne('Client', c.nom); ligne('Adresse', c.adresse); ligne('Date', fdate(f.date).replace(/^./, x => x.toUpperCase()) + ' ' + f.date.slice(0, 4));
  if (f.ref) ligne('Référence', f.ref);
  ligne('Intervenants', f.lignes.filter(l => l.present).map(l => l.nom).join(', '));
  y += 3; ligne('Travaux réalisés', f.travaux);
  if (f.aPrevoir) ligne('Observations', f.aPrevoir);
  y = Math.max(y + 8, 190);
  doc.setFont(undefined, 'bold'); doc.text('Le client', M, y); doc.setFont(undefined, 'normal');
  doc.setFontSize(9); doc.setTextColor(90);
  doc.text("Je constate le passage de l'entreprise et les travaux décrits ci-dessus.", M, y + 5);
  doc.text((f.bon.nom || '') + ', le ' + fshort(f.bon.at.slice(0, 10)) + ' à ' + f.bon.at.slice(11, 16).replace(':', ' h ') + ' (UTC)', M, y + 10);
  const sw = 80, sh = sw * (f.bon.h / f.bon.w);
  doc.addImage(f.bon.sig, 'PNG', M, y + 13, sw, Math.min(sh, 45));
  doc.setFontSize(8); doc.setTextColor(120);
  doc.text("Ce bon atteste le passage et ne vaut pas facture. Signé sur l'écran du téléphone de l'intervenant.", W / 2, 285, { align: 'center' });
  const blob = doc.output('blob');
  if (partager) await shareOrDownload(blob, 'Bon-intervention-' + (c.nom || 'client').replace(/[^\w-]+/g, '_') + '-' + f.date + '.pdf', "Bon d'intervention");
  return blob;
}

/* ---------------- Météo (Open-Meteo, sans compte) ---------------- */
const WMO = c => c === 0 ? ['☀', 'ensoleillé'] : c <= 2 ? ['⛅', 'éclaircies'] : c === 3 ? ['☁', 'couvert'] : c <= 48 ? ['🌫', 'brouillard'] : c <= 57 ? ['🌦', 'bruine'] :
  c <= 67 ? ['🌧', 'pluie'] : c <= 77 ? ['❄', 'neige'] : c <= 82 ? ['🌧', 'averses'] : c <= 86 ? ['❄', 'averses de neige'] : ['⛈', 'orage'];
async function meteo() {
  const b = S.set.base; let cache = null;
  try { cache = JSON.parse(localStorage.getItem('asMeteo') || 'null'); } catch (e) {}
  if (cache && cache.lat === b.lat && Date.now() - cache.t < 3 * 3600e3) return cache.j;
  if (!navigator.onLine && cache) return cache.j;
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${b.lat.toFixed(4)}&longitude=${b.lng.toFixed(4)}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_gusts_10m_max&timezone=Europe%2FParis&forecast_days=16`;
    const r = await fetch(u); if (!r.ok) throw new Error(r.status);
    const x = (await r.json()).daily; const j = {};
    x.time.forEach((d, i) => {
      const pl = x.precipitation_sum[i] || 0, pr = x.precipitation_probability_max[i] || 0, ra = x.wind_gusts_10m_max[i] || 0;
      const al = []; if (pl >= 4 && pr >= 50) al.push('pluie : tonte déconseillée'); if (ra >= 50) al.push('rafales : pas de taille en hauteur'); if ((x.temperature_2m_min[i] ?? 5) <= -2) al.push('gel');
      j[d] = { c: x.weather_code[i], tx: x.temperature_2m_max[i], tn: x.temperature_2m_min[i], pl, pr, ra, alerte: al.join(', ') };
    });
    try { localStorage.setItem('asMeteo', JSON.stringify({ t: Date.now(), lat: b.lat, j })); } catch (e) {}
    return j;
  } catch (e) { return cache ? cache.j : null; }
}
function meteoTxt(x, long) {
  const [ic, lib] = WMO(x.c);
  return `${ic} ${long ? lib + ' · ' : ''}${Math.round(x.tn)}° / ${Math.round(x.tx)}° · pluie ${fnum(x.pl, 1)} mm (${Math.round(x.pr)} %) · rafales ${Math.round(x.ra)} km/h${x.alerte ? ` · <b>${esc(x.alerte)}</b>` : ''}`;
}

/* ---------------- Tournée du jour ---------------- */
const distKm = (a, b) => longueur([a, b]) / 1000;
function tourneeSheet(jour) {
  const base = [S.set.base.lat, S.set.base.lng];
  const its = S.interventions.filter(i => i.date === jour && i.statut === 'prevu').map(i => ({ i, c: client(i.clientId) })).filter(x => x.c);
  const sansPos = its.filter(x => !x.c.lat && !x.c.adresse);
  let mode = 'court';
  const ordre = () => {
    const pts = its.filter(x => x.c.lat || x.c.adresse);
    if (mode === 'heure') return pts.sort((a, b) => (a.i.heure || '').localeCompare(b.i.heure || ''));
    const gps = pts.filter(x => x.c.lat), autres = pts.filter(x => !x.c.lat);
    const out = []; let cur = base; const rest = gps.slice();
    while (rest.length) { let bi = 0, bd = Infinity; rest.forEach((x, k) => { const d = distKm(cur, [x.c.lat, x.c.lng]); if (d < bd) { bd = d; bi = k; } }); const x = rest.splice(bi, 1)[0]; out.push(x); cur = [x.c.lat, x.c.lng]; }
    return out.concat(autres);
  };
  const loc = c => c.lat ? c.lat.toFixed(6) + ',' + c.lng.toFixed(6) : c.adresse;
  const draw = () => {
    const o = ordre(); let km = 0, cur = base;
    for (const x of o) if (x.c.lat) { km += distKm(cur, [x.c.lat, x.c.lng]); cur = [x.c.lat, x.c.lng]; }
    if (o.length) km += distKm(cur, base);
    const wp = o.slice(0, 9).map(x => loc(x.c));
    const url = 'https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=' + base.join(',') + '&destination=' + base.join(',') + (wp.length ? '&waypoints=' + wp.map(encodeURIComponent).join('%7C') : '');
    const el = sheet(`<h2>Tournée du ${esc(fdate(jour))}</h2>
      <div class="seg" id="tM"><button data-m="court" class="${mode === 'court' ? 'on' : ''}">Le plus court</button><button data-m="heure" class="${mode === 'heure' ? 'on' : ''}">Ordre des heures</button></div>
      <div class="list">${o.map((x, k) => `<div class="it"><div class="tm">${k + 1}</div><div class="grow"><div class="t">${esc(x.c.nom)}</div><div class="s">${esc(x.i.heure || '')} · ${esc(x.i.presta)} · ${esc(x.c.adresse || 'position GPS')}</div></div></div>`).join('')}</div>
      ${km ? `<p class="hint">≈ ${fnum(km * 1.3, 0)} km par la route (estimation), départ et retour au dépôt.</p>` : ''}
      ${sansPos.length ? `<p class="hint">Sans adresse ni position : ${esc(sansPos.map(x => x.c.nom).join(', '))}.</p>` : ''}
      ${o.length > 9 ? '<p class="hint">Google Maps accepte 9 étapes : les suivantes ne sont pas dans le lien.</p>' : ''}
      <div class="grid2" style="margin-top:10px"><button id="tX">Fermer</button>${o.length ? `<a class="btn p" href="${esc(url)}" target="_blank" rel="noopener">Ouvrir dans Maps</a>` : '<button disabled>Ouvrir dans Maps</button>'}</div>`);
    el.querySelectorAll('#tM button').forEach(b => b.onclick = () => { mode = b.dataset.m; draw(); });
    el.querySelector('#tX').onclick = closeSheet;
  };
  if (!its.length) return toast('Aucune intervention prévue ce jour-là');
  draw();
}

/* ---------------- Réglages, sauvegarde, fusion ---------------- */
async function vReglages() {
  setTitle('Réglages', true);
  let est = '';
  try { const e = await navigator.storage.estimate(); est = fnum(e.usage / 1048576, 1) + ' Mo utilisés'; } catch (e) {}
  let persist = false; try { persist = await navigator.storage.persisted(); } catch (e) {}
  const sv = S.set.dernSauvegarde;
  main.innerHTML = `
  <h3>Sauvegarde et partage</h3>
  <div class="card">
    <p class="small" style="margin-top:0">Tout est enregistré dans ce téléphone. Fais une sauvegarde chaque semaine et range-la dans OneDrive (ou envoie-la-toi par mail). ${sv ? 'Dernière : ' + esc(fshort(sv.slice(0, 10))) + '.' : 'Aucune sauvegarde pour l\'instant.'}</p>
    <div class="grid2"><button class="p" id="bk1">Sauvegarde complète</button><button id="bk2">Sans les photos</button></div>
    <button class="w" id="bkTheo" style="margin-top:8px">Envoyer clients + planning à l'autre téléphone</button>
    <button class="w" id="imp" style="margin-top:8px">Ouvrir une sauvegarde / un envoi reçu / les clients de la gestion</button>
    <p class="hint">L'ouverture fusionne : rien n'est effacé, la version la plus récente de chaque fiche est gardée. ${esc(est)}${persist ? ' · stockage protégé' : ''}</p>
  </div>
  <h3>Équipe</h3>
  <div class="card"><label>Intervenants (séparés par des virgules)</label><input id="sI" value="${esc(S.set.intervenants.join(', '))}">
    <label>Ce téléphone est celui de</label><select id="sMoi">${S.set.intervenants.map(p => `<option${p === S.set.moi ? ' selected' : ''}>${esc(p)}</option>`).join('')}</select></div>
  <h3>Machines (même ordre que l'onglet COÛTS HORAIRES)</h3>
  <div class="card">${S.set.machines.map((m, k) => `<label>${k + 1}${k === 0 ? ' · camion (heures notées dans le bloc Camion)' : ''}</label><input class="sMa" data-k="${k}" value="${esc(m)}">`).join('')}
    <p class="hint">Si tu modifies la liste dans le classeur, modifie-la ici aussi : la machine n° 3 de l'appli va dans la colonne de la machine n° 3 de TEMPS.</p></div>
  <h3>Société (en-tête du bon d'intervention)</h3>
  <div class="card"><label>Nom</label><input id="soN" value="${esc(S.set.societe.nom)}"><label>Adresse</label><input id="soA" value="${esc(S.set.societe.adresse)}">
    <div class="grid2"><div><label>Téléphone</label><input id="soT" value="${esc(S.set.societe.tel)}"></div><div><label>E-mail</label><input id="soE" value="${esc(S.set.societe.email)}"></div></div>
    <label>SIRET (après le Kbis)</label><input id="soS" value="${esc(S.set.societe.siret)}"></div>
  <h3>Dépôt (départ des tournées et météo)</h3>
  <div class="card"><p class="small" style="margin:0 0 8px">${esc(S.set.base.nom || '')} (${fnum(S.set.base.lat, 4)}, ${fnum(S.set.base.lng, 4)})</p><button class="w" id="soB">📍 Le dépôt, c'est ici</button></div>
  <h3>Mesure GPS</h3>
  <div class="card"><label>Précision minimale acceptée (m)</label><input id="sPr" inputmode="numeric" value="${esc(S.set.precisionMax)}">
  <label>Afficher les entretiens à planifier (jours avant l'échéance)</label><input id="sHz" inputmode="numeric" value="${esc(S.set.horizonRappels)}"></div>
  <button class="p w" id="sOK">Enregistrer les réglages</button>
  <a class="btn w" href="#aide" style="margin-top:8px">Installer l'appli / mode d'emploi</a>
  <p class="hint" style="text-align:center;margin-top:14px">A.S' Terrain ${APP_VERSION}</p>`;
  $('#sOK').onclick = async () => {
    const it = $('#sI').value.split(',').map(s => s.trim()).filter(Boolean);
    if (!it.length) return toast('Il faut au moins un intervenant');
    S.set.intervenants = it; S.set.moi = it.includes($('#sMoi').value) ? $('#sMoi').value : it[0];
    S.set.machines = [...main.querySelectorAll('.sMa')].map(i => i.value.trim());
    S.set.societe = { nom: $('#soN').value.trim(), adresse: $('#soA').value.trim(), tel: $('#soT').value.trim(), email: $('#soE').value.trim(), siret: $('#soS').value.trim() };
    S.set.precisionMax = Math.max(3, num($('#sPr').value) || 15); S.set.horizonRappels = Math.max(0, Math.round(num($('#sHz').value)));
    await saveSet(); toast('Réglages enregistrés');
  };
  $('#soB').onclick = async () => { toast('Recherche de la position…'); try { const p = await bestFix(6000); S.set.base = { lat: p.lat, lng: p.lng, nom: 'Dépôt' }; await saveSet(); try { localStorage.removeItem('asMeteo'); } catch (e) {} toast('Dépôt enregistré'); vReglages(); } catch (e) { toast(gpsErr(e)); } };
  $('#bk1').onclick = () => backup(true, false);
  $('#bk2').onclick = () => backup(false, false);
  $('#bkTheo').onclick = () => backup(false, true);
  $('#imp').onclick = async () => { const f = await pickFile('.json,application/json'); if (f.length) importBackup(f[0]); };
}
async function backup(photos, partage) {
  toast('Préparation…');
  const sup = (await dbGet('meta', 'supprimes')) || { l: [] };
  const o = { app: 'asterrain', v: 1, date: new Date().toISOString(), de: S.set.moi, partiel: partage, supprimes: sup.l,
    clients: S.clients, interventions: S.interventions };
  if (!partage) {
    Object.assign(o, { feuilles: S.feuilles, mesures: S.mesures, reglages: S.set, photos: S.photos, depenses: S.depenses });
    if (photos) { o.blobs = []; for (const id of S.photos.map(p => p.id).concat(S.depenses.filter(d => d.photo).map(d => 'dep-' + d.id))) { const r = await dbGet('blobs', id); if (r) o.blobs.push({ id, d: await blobToDataURL(r.b) }); } }
  }
  const nom = (partage ? 'AS-TERRAIN-envoi-' : 'AS-TERRAIN-sauvegarde-') + today() + (photos ? '-photos' : '') + '.json';
  await shareOrDownload(new Blob([JSON.stringify(o)], { type: 'application/json' }), nom, partage ? 'Planning A.S\' Paysage' : 'Sauvegarde A.S\' Terrain');
  if (!partage) { S.set.dernSauvegarde = new Date().toISOString(); await saveSet(); }
}
async function importBackup(file) {
  let o; try { o = JSON.parse(await file.text()); } catch (e) { return toast('Fichier illisible'); }
  if (o.app !== 'asterrain') return toast("Ce n'est pas un fichier A.S' Terrain");
  if (o.source === 'gestion') return importGestion(o);
  const sup = (await dbGet('meta', 'supprimes')) || { id: 'supprimes', l: [] };
  const supSet = new Set(sup.l.map(x => x.s + ':' + x.id));
  let n = 0, del = 0;
  for (const x of o.supprimes || []) { // suppressions faites sur l'autre téléphone
    if (S[x.s] && S[x.s].some(y => y.id === x.id && (y.maj || 0) < x.t)) { await dbDel(x.s, x.id); S[x.s] = S[x.s].filter(y => y.id !== x.id); if (x.s === 'photos') await dbDel('blobs', x.id); del++; }
    if (!supSet.has(x.s + ':' + x.id)) { sup.l.push(x); supSet.add(x.s + ':' + x.id); }
  }
  await dbPut('meta', sup);
  for (const s of ['clients', 'interventions', 'feuilles', 'mesures', 'photos', 'depenses']) for (const r of (o[s] || [])) {
    if (supSet.has(s + ':' + r.id)) continue;
    const cur = S[s].find(x => x.id === r.id);
    if (!cur || (r.maj || 0) > (cur.maj || 0)) {
      await dbPut(s, r); const i = S[s].findIndex(x => x.id === r.id); if (i >= 0) S[s][i] = r; else S[s].push(r); n++;
    }
  }
  for (const b of (o.blobs || [])) if (!(await dbGet('blobs', b.id))) { const blob = await (await fetch(b.d)).blob(); await dbPut('blobs', { id: b.id, b: blob }); }
  toast(n + ' fiche(s) ajoutée(s) ou mise(s) à jour' + (del ? ', ' + del + ' supprimée(s)' : ''));
  route();
}

/* Clients envoyés par le classeur de pilotage (lus dans la gestion commerciale) */
const normNom = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
function meilleureRef(dos) {
  const rang = d => (d.type === 'Contrat' && d.etat === 'Accepté' ? 0 : d.etat === 'Accepté' ? 1 : d.etat === 'Terminé' || d.etat === 'Résilié' ? 3 : 2);
  const l = (dos || []).slice().sort((a, b) => rang(a) - rang(b) || String(b.date).localeCompare(String(a.date)));
  return l.length ? l[0].ref : '';
}
async function importGestion(o) {
  let nN = 0, nM = 0;
  for (const g of (o.clientsGestion || [])) {
    if (!g.code || !g.nom) continue;
    let c = S.clients.find(x => x.gestionCode === g.code) || S.clients.find(x => !x.gestionCode && normNom(x.nom) === normNom(g.nom));
    const neu = !c;
    if (neu) c = { id: uid(), nom: '', tel: '', adresse: '', ref: '', notes: '', autorPhotos: false, contrat: [] };
    const dos = (g.dossiers || []).map(d => ({ ref: d.ref, type: d.type, etat: d.etat, objet: d.objet, chantier: d.chantier, date: d.date, debut: d.debut, fin: d.fin }));
    const adr = (g.chantier || '').trim() || (g.adresse || '').trim();
    const avant = JSON.stringify([c.nom, c.tel, c.adresse, c.email, c.ref, c.dossiers, c.gestionCode]);
    c.gestionCode = g.code; c.nom = g.nom; c.typeClient = g.type || '';
    if (g.tel) c.tel = g.tel; if (g.email) c.email = g.email; if (adr) c.adresse = adr;
    c.adresseFact = g.adresse || '';
    c.dossiers = dos;
    if (!c.ref || !dos.some(d => d.ref === c.ref)) c.ref = meilleureRef(dos) || c.ref;
    if (neu) { await save('clients', c); nN++; }
    else if (avant !== JSON.stringify([c.nom, c.tel, c.adresse, c.email, c.ref, c.dossiers, c.gestionCode])) { await save('clients', c); nM++; }
  }
  toast(nN + ' client(s) ajouté(s), ' + nM + ' mis à jour depuis la gestion');
  route();
}

/* ---------------- Aide / installation ---------------- */
async function vAide() {
  setTitle('Mode d\'emploi', true);
  main.innerHTML = `<div class="card"><h2 style="margin-top:0">Installer sur le téléphone</h2>
  <p><b>Android (Chrome)</b> : menu ⋮ → « Ajouter à l'écran d'accueil » → « Installer ».</p>
  <p><b>iPhone (Safari)</b> : bouton Partager → « Sur l'écran d'accueil ».</p>
  <p>Ouvre-la ensuite depuis son icône : elle fonctionne sans réseau. Accepte la localisation quand elle la demande (pour la mesure et la position des clients).</p></div>
  <div class="card"><h2 style="margin-top:0">Au quotidien</h2>
  <p><b>Aujourd'hui</b> : les interventions du jour, les entretiens à planifier et les rappels.</p>
  <p><b>Planning</b> : semaine par semaine. Les contrats d'entretien (fiche client) proposent tout seuls le passage suivant. « Envoyer au calendrier » crée un fichier à ouvrir dans l'agenda du téléphone.</p>
  <p><b>Feuilles</b> : une feuille par chantier et par jour, comme la feuille papier. « maint. » note l'heure d'arrivée ou de départ. Le soir ou en fin de semaine : « Exporter », puis sur le PC, bouton « Importer les feuilles du téléphone » de l'onglet TEMPS.</p>
  <p><b>Mesure</b> : en marchant (mode Points : immobile 5 s à chaque angle, le plus précis ; mode Trace : en marchant le long) ou sur la photo aérienne IGN (il faut du réseau). Précision du GPS : 2 à 5 m par point en terrain dégagé, moins bonne sous les arbres ou près des murs. Vérifie au décamètre les petites longueurs.</p>
  <p><b>Photos</b> : avant / après par client, comparaison par glissement. Sans autorisation photos signée, usage interne seulement.</p>
  <p><b>Clients de la gestion</b> : dans le classeur de pilotage, bouton « Envoyer les clients au téléphone ». Envoie-toi le fichier (mail ou OneDrive), puis Réglages → « Ouvrir… ». Les fiches sont créées ou mises à jour ; position GPS, photos, notes et rythmes d'entretien sont gardés.</p>
  <p><b>Entre deux téléphones</b> : Réglages → « Envoyer clients + planning à l'autre téléphone », puis sur l'autre : « Ouvrir une sauvegarde / un envoi reçu ».</p></div>`;
}

/* ---------------- Démarrage ---------------- */
(async () => {
  try { await load(); } catch (e) { main.innerHTML = `<div class="card warn">Stockage indisponible : ${esc(e.message)}. Ouvre l'appli dans Chrome ou Safari (pas en navigation privée).</div>`; return; }
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  route();
})();
}

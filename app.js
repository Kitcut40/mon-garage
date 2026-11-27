/* Mon Garage — application (écrans, formulaires, sauvegardes, exports) */
(function () {
  'use strict';
  const APP_VERSION = '1.0.0';
  const C = window.GarageCore;

  // =====================================================================
  // Utilitaires
  // =====================================================================
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const today = () => C.todayISO();

  function fmtDate(iso) { if (!iso) return '—'; const [y, m, d] = iso.slice(0, 10).split('-'); return d + '/' + m + '/' + y; }
  function fmtMonthYear(iso) { return C.parseISO(iso).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }); }
  function fmtKm(n) { if (n == null || n === '' || isNaN(n)) return '—'; return Math.round(Number(n)).toLocaleString('fr-FR') + ' km'; }
  function fmtEur(n) { return Number(n || 0).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' }); }
  function toInt(v) { if (v === '' || v == null) return null; const n = parseInt(String(v).replace(/[\s\u202f\u00a0.]/g, ''), 10); return isNaN(n) ? null : n; }
  function toFloat(v) { if (v === '' || v == null) return null; const n = parseFloat(String(v).replace(/[\s\u202f\u00a0]/g, '').replace(',', '.')); return isNaN(n) ? null : n; }
  function plural(n, s, p) { return n + ' ' + (n > 1 ? (p || s + 's') : s); }
  function numVal(n) { return n == null || n === '' ? '' : Number(n).toLocaleString('fr-FR'); }

  function monthsText(m) {
    if (!m) return '';
    if (m === 1) return 'tous les mois';
    if (m === 12) return 'tous les ans';
    if (m % 12 === 0) return 'tous les ' + (m / 12) + ' ans';
    return 'tous les ' + m + ' mois';
  }
  function intervalText(t) {
    const parts = [];
    if (t.intervalKm > 0) parts.push('tous les ' + fmtKm(t.intervalKm));
    if (t.intervalMonths > 0) parts.push(monthsText(t.intervalMonths));
    return parts.length ? parts.join(' ou ') : 'Sans intervalle';
  }
  function intervalShort(t) {
    const parts = [];
    if (t.intervalKm > 0) parts.push(fmtKm(t.intervalKm));
    if (t.intervalMonths > 0) parts.push(t.intervalMonths % 12 === 0 ? (t.intervalMonths / 12) + ' an' + (t.intervalMonths > 12 ? 's' : '') : t.intervalMonths + ' mois');
    return parts.join(' / ') || '—';
  }
  function inDays(d) {
    if (d === 0) return "aujourd'hui";
    if (d === 1) return 'demain';
    if (d === -1) return 'hier';
    const a = Math.abs(d);
    let s;
    if (a < 60) s = plural(a, 'jour');
    else if (a < 730) s = Math.round(a / 30.4) + ' mois';
    else s = Math.round(a / 365) + ' ans';
    return d > 0 ? 'dans ' + s : 'il y a ' + s;
  }
  const LEVEL_LABEL = { late: 'En retard', soon: 'Bientôt', ok: 'À jour', unknown: 'À renseigner' };

  function taskStatusText(st) {
    if (st.level === 'unknown') {
      if (st.reason === 'missingKm') return 'Kilométrage de la dernière fois inconnu';
      if (st.reason === 'missingDate') return 'Date de la dernière fois inconnue';
      return 'Dernière fois inconnue — touchez pour la renseigner';
    }
    if (st.reason === 'noInterval') return st.last && st.last.date ? 'Fait le ' + fmtDate(st.last.date) : 'Fait';
    const parts = [];
    if (st.level === 'late') {
      if (st.kmLeft != null && st.kmLeft <= 0) parts.push('dépassé de ' + fmtKm(-st.kmLeft));
      if (st.daysLeft != null && st.daysLeft < 0) parts.push('prévu le ' + fmtDate(st.nextDate));
      return 'En retard : ' + parts.join(' · ');
    }
    if (st.kmLeft != null) parts.push('dans ' + fmtKm(st.kmLeft) + (st.estDate ? ' (≈ ' + fmtMonthYear(st.estDate) + ')' : ''));
    if (st.daysLeft != null) parts.push('avant le ' + fmtDate(st.nextDate));
    return 'À faire ' + parts.join(' ou ');
  }
  function paperStatusText(p, st) {
    if (!p.dueDate) return 'Date non renseignée — touchez pour la compléter';
    if (st.level === 'late') return 'Échéance dépassée le ' + fmtDate(p.dueDate);
    return 'Échéance le ' + fmtDate(p.dueDate) + ' (' + inDays(st.daysLeft) + ')';
  }

  function toast(msg) {
    $$('.toast').forEach(x => x.remove());
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2800);
  }

  // =====================================================================
  // Stockage (IndexedDB) : données + photos
  // =====================================================================
  const DB = {
    db: null,
    open() {
      return new Promise((resolve, reject) => {
        const r = indexedDB.open('mon-garage', 1);
        r.onupgradeneeded = () => {
          const db = r.result;
          if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
          if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos');
        };
        r.onsuccess = () => { this.db = r.result; resolve(); };
        r.onerror = () => reject(r.error);
      });
    },
    tx(store, mode, fn) {
      return new Promise((resolve, reject) => {
        const t = this.db.transaction(store, mode);
        let out;
        const req = fn(t.objectStore(store));
        if (req) req.onsuccess = () => { out = req.result; };
        t.oncomplete = () => resolve(out);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error || new Error('Stockage plein ?'));
      });
    },
    get(store, key) { return this.tx(store, 'readonly', s => s.get(key)); },
    put(store, key, val) { return this.tx(store, 'readwrite', s => s.put(val, key)); },
    del(store, key) { return this.tx(store, 'readwrite', s => s.delete(key)); },
    clear(store) { return this.tx(store, 'readwrite', s => s.clear()); },
    keys(store) { return this.tx(store, 'readonly', s => s.getAllKeys()); }
  };

  const EMPTY = () => ({
    format: 1, vehicles: [], tasks: [], records: [], papers: [],
    settings: { lastBackup: null, notifications: false, persistAsked: false, backupReminder: true }
  });
  let S = EMPTY();

  function migrate(st) {
    const e = EMPTY();
    const out = Object.assign(e, st || {});
    out.settings = Object.assign(EMPTY().settings, (st && st.settings) || {});
    ['vehicles', 'tasks', 'records', 'papers'].forEach(k => { if (!Array.isArray(out[k])) out[k] = []; });
    out.records.forEach(r => { if (!Array.isArray(r.taskIds)) r.taskIds = []; if (!Array.isArray(r.photoIds)) r.photoIds = []; });
    return out;
  }
  async function load() { const st = await DB.get('kv', 'state'); if (st) S = migrate(st); }
  async function save() {
    await DB.put('kv', 'state', S);
    updateBadge();
    if (!S.settings.persistAsked && S.vehicles.length && navigator.storage && navigator.storage.persist) {
      S.settings.persistAsked = true;
      try { await navigator.storage.persist(); } catch (e) { /* rien */ }
      await DB.put('kv', 'state', S);
    }
  }

  const getVehicle = id => S.vehicles.find(v => v.id === id);
  const getTask = id => S.tasks.find(t => t.id === id);
  const getPaper = id => S.papers.find(p => p.id === id);
  const getRecord = id => S.records.find(r => r.id === id);
  const vTasks = vid => S.tasks.filter(t => t.vehicleId === vid);
  const vPapers = vid => S.papers.filter(p => p.vehicleId === vid);
  const vRecords = vid => S.records.filter(r => r.vehicleId === vid).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (Number(b.km || 0) - Number(a.km || 0)));

  function recordTitle(r) {
    const names = (r.taskIds || []).map((id, i) => { const t = getTask(id); return t ? t.name : (r.taskNames && r.taskNames[i]); }).filter(Boolean);
    if (r.title) names.push(r.title);
    return names.join(', ') || 'Intervention';
  }

  // ---------- Photos ----------
  const photoCache = new Map();
  async function getPhoto(id) {
    if (photoCache.has(id)) return photoCache.get(id);
    const d = await DB.get('photos', id);
    if (d) photoCache.set(id, d);
    return d;
  }
  async function putPhoto(data) { const id = 'p_' + uid(); await DB.put('photos', id, data); photoCache.set(id, data); return id; }
  async function delPhoto(id) { photoCache.delete(id); try { await DB.del('photos', id); } catch (e) { /* rien */ } }
  function hydratePhotos(root) {
    $$('img[data-photo]', root).forEach(async img => { const d = await getPhoto(img.dataset.photo); if (d) img.src = d; });
  }
  function compressImage(file, max, quality) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        let w = img.naturalWidth, h = img.naturalHeight;
        const r = Math.min(1, max / Math.max(w, h));
        w = Math.round(w * r); h = Math.round(h * r);
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Image illisible')); };
      img.src = url;
    });
  }
  function pickFile(accept, multiple) {
    return new Promise(resolve => {
      const inp = $('#filePicker');
      inp.value = '';
      inp.accept = accept;
      inp.multiple = !!multiple;
      inp.onchange = () => resolve(Array.from(inp.files || []));
      inp.click();
    });
  }
  function downloadBlob(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }

  // =====================================================================
  // Fenêtres (feuilles du bas) et confirmations
  // =====================================================================
  let sheetOpen = false, pendingClose = null, FORM = null;

  function openSheet({ title, body, foot = '', full = false }) {
    const root = $('#sheetRoot');
    const prevScroll = sheetOpen && $('.sheet', root) ? $('.sheet', root).scrollTop : 0;
    const keepScroll = sheetOpen && openSheet._lastTitle === title;
    root.innerHTML =
      '<div class="overlay" data-overlay>' +
      '<div class="sheet ' + (full ? 'full' : '') + '" role="dialog" aria-modal="true">' +
      (full ? '' : '<div class="sheet-grip"></div>') +
      '<div class="sheet-head"><h2>' + esc(title) + '</h2><button class="icon-btn" data-act="close-sheet" aria-label="Fermer">✕</button></div>' +
      '<div class="sheet-body">' + body + '</div>' +
      (foot ? '<div class="sheet-foot">' + foot + '</div>' : '') +
      '</div></div>';
    openSheet._lastTitle = title;
    if (!sheetOpen) {
      sheetOpen = true;
      history.pushState({ sheet: true }, '');
      document.body.style.overflow = 'hidden';
    }
    const sheet = $('.sheet', root);
    sheet.scrollTop = keepScroll ? prevScroll : 0;
    hydratePhotos(root);
  }
  function hideSheet() {
    $('#sheetRoot').innerHTML = '';
    sheetOpen = false;
    openSheet._lastTitle = null;
    FORM = null;
    document.body.style.overflow = '';
  }
  function closeSheet() {
    return new Promise(resolve => {
      if (!sheetOpen) return resolve();
      pendingClose = resolve;
      history.back();
    });
  }
  window.addEventListener('popstate', () => {
    if (sheetOpen) {
      hideSheet();
      if (pendingClose) { const r = pendingClose; pendingClose = null; r(); }
    }
  });

  function confirmBox(messageHtml, opts) {
    const o = Object.assign({ ok: 'Confirmer', cancel: 'Annuler', danger: false, title: 'Confirmer' }, opts || {});
    return new Promise(resolve => {
      const d = document.createElement('div');
      d.className = 'overlay';
      d.style.zIndex = 70;
      d.style.alignItems = 'center';
      d.innerHTML =
        '<div class="card" style="max-width:440px;width:calc(100% - 32px);margin:0">' +
        '<h2 style="margin:0 0 8px;font-size:20px">' + esc(o.title) + '</h2>' +
        '<p style="margin:0 0 16px">' + messageHtml + '</p>' +
        '<div class="btn-row"><button class="btn ghost" data-r="0">' + esc(o.cancel) + '</button>' +
        '<button class="btn ' + (o.danger ? 'danger' : '') + '" data-r="1">' + esc(o.ok) + '</button></div></div>';
      d.addEventListener('click', e => {
        const b = e.target.closest('[data-r]');
        if (b || e.target === d) { d.remove(); resolve(b ? b.dataset.r === '1' : false); }
      });
      document.body.appendChild(d);
    });
  }

  function viewPhoto(src) {
    const d = document.createElement('div');
    d.className = 'viewer';
    d.innerHTML = '<img alt=""><button class="icon-btn" aria-label="Fermer">✕</button>';
    $('img', d).src = src;
    d.addEventListener('click', () => d.remove());
    document.body.appendChild(d);
  }

  // =====================================================================
  // Petits morceaux d'interface réutilisables
  // =====================================================================
  const typeEmoji = v => v.type === 'moto' ? '🏍️' : '🚗';
  function thumb(v) {
    return '<div class="vehicle-thumb">' + (v.photoId ? '<img data-photo="' + esc(v.photoId) + '" alt="">' : typeEmoji(v)) + '</div>';
  }
  function chip(level, text) { return '<span class="chip ' + level + '">' + esc(text || LEVEL_LABEL[level]) + '</span>'; }
  function vehicleChip(vs) {
    if (vs.level === 'late') return chip('late', '⚠ ' + vs.late + ' en retard');
    if (vs.level === 'soon') return chip('soon', vs.soon + ' bientôt');
    if (vs.level === 'unknown') return chip('unknown', 'À compléter');
    return chip('ok', '✓ À jour');
  }
  function vehicleSubtitle(v) { return [v.brand, v.model, v.year].filter(Boolean).map(esc).join(' · '); }
  function field(label, inner, hint) {
    return '<label class="field"><span>' + label + '</span>' + inner + (hint ? '<small>' + hint + '</small>' : '') + '</label>';
  }
  function textInput(bind, value, attrs) {
    return '<input class="input" data-bind="' + bind + '" value="' + esc(value == null ? '' : value) + '" ' + (attrs || '') + '>';
  }
  function kmInput(bind, value, attrs) {
    return '<div class="input-suffix"><input class="input" inputmode="numeric" autocomplete="off" data-type="int" data-bind="' + bind + '" value="' + esc(numVal(value)) + '" ' + (attrs || '') + '><em>km</em></div>';
  }
  function dateInput(bind, value, attrs) {
    return '<input class="input" type="date" data-bind="' + bind + '" value="' + esc(value || '') + '" ' + (attrs || '') + '>';
  }
  function photosBlock(photos, addAct, rmAct, label) {
    let h = '<div class="photos">';
    photos.forEach((p, i) => {
      h += '<div class="photo">' + (p.data ? '<img src="' + p.data + '" data-act="view-photo" alt="">' : '<img data-photo="' + esc(p.id) + '" data-act="view-photo" alt="">') +
        '<button class="rm" data-act="' + rmAct + '" data-i="' + i + '" aria-label="Retirer">✕</button></div>';
    });
    h += '<button class="photo-add" data-act="' + addAct + '"><b>📷</b>' + (label || 'Ajouter') + '</button></div>';
    return h;
  }

  // =====================================================================
  // Navigation
  // =====================================================================
  function route() {
    const p = location.hash.replace(/^#\/?/, '').split('/');
    return { name: p[0] || 'home', id: p[1], tab: p[2] };
  }
  let lastRouteKey = '';
  window.addEventListener('hashchange', () => { if (sheetOpen) hideSheet(); render(); });

  function setChrome({ title, back, nav, fab }) {
    $('#title').textContent = title;
    $('#backBtn').hidden = !back;
    $('#backBtn').dataset.href = back || '';
    $$('#bottomnav a').forEach(a => a.classList.toggle('active', a.dataset.nav === nav));
    const f = $('#fab');
    if (fab) { f.hidden = false; f.innerHTML = fab.html; f.dataset.act = fab.act; Object.keys(fab.data || {}).forEach(k => { f.dataset[k] = fab.data[k]; }); }
    else { f.hidden = true; f.removeAttribute('data-act'); }
  }

  function updateBadge() {
    const n = C.attentionItems(S).filter(i => i.st.level === 'late' || i.st.level === 'soon').length;
    const b = $('#todoBadge');
    if (b) { b.hidden = !n; b.textContent = n; }
  }

  function render() {
    const r = route();
    const view = $('#view');
    document.body.classList.toggle('printing', r.name === 'print');
    let html = '';
    if (r.name === 'v') {
      const v = getVehicle(r.id);
      if (!v) { location.replace('#/'); return; }
      html = renderVehicle(v, r.tab || 'entretien');
    } else if (r.name === 'print') {
      const v = getVehicle(r.id);
      if (!v) { location.replace('#/'); return; }
      html = renderPrint(v);
    } else if (r.name === 'todo') html = renderTodo();
    else if (r.name === 'stats') html = renderStats();
    else if (r.name === 'settings') html = renderSettings();
    else html = renderHome();
    view.innerHTML = html;
    hydratePhotos(view);
    const key = r.name + '/' + (r.id || '');
    if (key !== lastRouteKey) { window.scrollTo(0, 0); lastRouteKey = key; }
    updateBadge();
    if (r.name === 'settings') fillStorageInfo();
  }

  // =====================================================================
  // Écran : accueil
  // =====================================================================
  let deferredInstall = null, waitingWorker = null;

  function banners() {
    let h = '';
    if (waitingWorker) {
      h += '<div class="banner info"><span style="font-size:26px">✨</span><div class="grow"><b>Nouvelle version disponible</b>Touchez « Mettre à jour » pour l\'installer.</div><button class="btn small" data-act="apply-update">Mettre à jour</button></div>';
    }
    if (deferredInstall) {
      h += '<div class="banner info"><span style="font-size:26px">📲</span><div class="grow"><b>Installer l\'appli</b>Ajoutez Mon Garage à l\'écran d\'accueil.</div><button class="btn small" data-act="install">Installer</button></div>';
    }
    if (S.vehicles.length && S.settings.backupReminder) {
      const lb = S.settings.lastBackup;
      const age = lb ? C.daysBetween(lb, today()) : null;
      if (!lb || age > 30) {
        h += '<div class="banner warn"><span style="font-size:26px">💾</span><div class="grow"><b>Pensez à sauvegarder</b>' +
          (lb ? 'Dernière sauvegarde ' + inDays(-age) + '.' : 'Aucune sauvegarde pour l\'instant.') +
          '</div><button class="btn small" data-act="go" data-href="#/settings">Sauvegarder</button></div>';
      }
    }
    return h;
  }

  function renderHome() {
    setChrome({ title: 'Mon Garage', nav: 'home', fab: S.vehicles.length ? { html: '➕ Véhicule', act: 'add-vehicle' } : null });
    if (!S.vehicles.length) {
      return banners() +
        '<div class="empty"><div class="e">🚗🏍️</div><h2>Bienvenue dans Mon Garage</h2>' +
        '<p class="muted">Ajoutez les voitures et les motos de la famille. L\'appli vous dira quand faire la vidange, la distribution, le contrôle technique…</p></div>' +
        '<div class="stack"><button class="btn" data-act="add-vehicle">➕ Ajouter mon premier véhicule</button>' +
        '<button class="btn ghost" data-act="restore">📂 Restaurer une sauvegarde</button></div>';
    }
    const items = C.attentionItems(S);
    const late = items.filter(i => i.st.level === 'late').length;
    const soon = items.filter(i => i.st.level === 'soon').length;
    let h = banners();
    h += '<div class="summary">' +
      '<a class="card late" href="#/todo"><div class="n">' + late + '</div><div class="small muted">En retard</div></a>' +
      '<a class="card soon" href="#/todo"><div class="n">' + soon + '</div><div class="small muted">Bientôt</div></a>' +
      '<a class="card ok" href="#/todo"><div class="n">' + S.vehicles.length + '</div><div class="small muted">' + (S.vehicles.length > 1 ? 'Véhicules' : 'Véhicule') + '</div></a>' +
      '</div>';
    h += '<div class="section-title">Mes véhicules</div>';
    S.vehicles.forEach(v => {
      const vs = C.vehicleStatus(v, S);
      h += '<div class="card vehicle-card" data-act="go" data-href="#/v/' + v.id + '">' + thumb(v) +
        '<div class="grow"><h3 class="ellipsis">' + esc(v.name) + '</h3>' +
        '<div class="muted small ellipsis">' + (vehicleSubtitle(v) || (v.type === 'moto' ? 'Moto' : 'Voiture')) + '</div>' +
        '<div class="row" style="gap:8px;margin-top:6px;flex-wrap:wrap">' + (v.plate ? '<span class="plate">' + esc(v.plate) + '</span>' : '') +
        '<span class="small muted">' + fmtKm(v.km) + '</span></div>' +
        '<div style="margin-top:8px">' + vehicleChip(vs) + '</div></div>' +
        '<span class="chev muted" style="font-size:24px">›</span></div>';
    });
    return h;
  }

  // =====================================================================
  // Écran : véhicule
  // =====================================================================
  function sortedTasks(v) {
    return vTasks(v.id).map(t => ({ t, st: C.taskStatus(t, v, S.records) })).sort((a, b) => {
      const r = C.LEVEL_RANK[a.st.level] - C.LEVEL_RANK[b.st.level];
      if (r) return r;
      const ka = a.st.daysLeft != null ? a.st.daysLeft : (a.st.kmLeft != null ? a.st.kmLeft / 30 : 99999);
      const kb = b.st.daysLeft != null ? b.st.daysLeft : (b.st.kmLeft != null ? b.st.kmLeft / 30 : 99999);
      return ka - kb;
    });
  }

  function renderVehicle(v, tab) {
    setChrome({ title: v.name, back: '#/', nav: 'home', fab: { html: '✅ J\'ai fait un entretien', act: 'add-record', data: { vid: v.id } } });
    const lastKmDate = (v.kmLog && v.kmLog.length) ? v.kmLog[v.kmLog.length - 1].date : null;
    let h = '<div class="vhead">' + thumb(v) + '<h2>' + esc(v.name) + '</h2>' +
      '<div class="muted">' + (vehicleSubtitle(v) || (v.type === 'moto' ? 'Moto' : 'Voiture')) + '</div>' +
      (v.plate ? '<div style="margin-top:6px"><span class="plate">' + esc(v.plate) + '</span></div>' : '') + '</div>';
    h += '<div class="card km-box" style="margin-top:14px"><div><div class="muted small">Kilométrage</div><div class="big-number">' + fmtKm(v.km) + '</div>' +
      (lastKmDate ? '<div class="muted small">relevé le ' + fmtDate(lastKmDate) + '</div>' : '') + '</div>' +
      '<button class="btn small secondary" data-act="update-km" data-id="' + v.id + '">📏 Mettre à jour</button></div>';

    const tabs = [['entretien', '🔧', 'Entretien'], ['historique', '📖', 'Historique'], ['papiers', '📋', 'Papiers'], ['infos', 'ℹ️', 'Infos']];
    h += '<div class="tabs vtabs">' + tabs.map(([k, e, l]) => '<button class="tab ' + (tab === k ? 'active' : '') + '" data-act="tab" data-id="' + v.id + '" data-tab="' + k + '"><span class="te">' + e + '</span>' + l + '</button>').join('') + '</div>';

    if (tab === 'historique') h += tabHistory(v);
    else if (tab === 'papiers') h += tabPapers(v);
    else if (tab === 'infos') h += tabInfos(v);
    else h += tabMaintenance(v);
    return h;
  }

  function tabMaintenance(v) {
    const list = sortedTasks(v);
    let h = '';
    if (!list.length) {
      h += '<div class="card center muted">Aucun entretien suivi pour ce véhicule.</div>';
    } else {
      h += '<div class="list">';
      list.forEach(({ t, st }) => {
        h += '<div class="list-item" data-act="open-task" data-id="' + t.id + '"><span class="emoji">' + esc(t.icon || '🔧') + '</span>' +
          '<div class="grow"><div class="title">' + esc(t.name) + '</div><div class="sub ' + st.level + '">' + esc(taskStatusText(st)) + '</div></div>' +
          '<span class="dot ' + st.level + '"></span></div>';
      });
      h += '</div>';
    }
    h += '<button class="btn ghost" data-act="add-task" data-vid="' + v.id + '">➕ Suivre un autre entretien</button>';
    h += '<p class="small muted center" style="margin-top:14px">Les intervalles proposés sont indicatifs : vérifiez le carnet du constructeur et ajustez-les (touchez un entretien → Modifier).</p>';
    return h;
  }

  function tabHistory(v) {
    const recs = vRecords(v.id);
    const total = recs.reduce((s, r) => s + Number(r.cost || 0), 0);
    let h = '<div class="card row"><div class="grow"><div class="muted small">Total dépensé</div><div class="big-number">' + fmtEur(total) + '</div></div>' +
      '<div class="muted small" style="text-align:right">' + plural(recs.length, 'intervention') + '</div></div>';
    if (!recs.length) {
      h += '<div class="empty"><div class="e">📖</div><p class="muted">Aucune intervention enregistrée.<br>Touchez « J\'ai fait un entretien » après chaque passage au garage ou bricolage.</p></div>';
    } else {
      h += '<div class="list">';
      recs.forEach(r => {
        h += '<div class="list-item" data-act="open-record" data-id="' + r.id + '"><span class="emoji">' + (r.by === 'garage' ? '🏪' : '🧰') + '</span>' +
          '<div class="grow"><div class="title">' + esc(recordTitle(r)) + '</div><div class="sub">' + fmtDate(r.date) + (r.km != null && r.km !== '' ? ' · ' + fmtKm(r.km) : '') +
          (r.by === 'garage' && r.garage ? ' · ' + esc(r.garage) : '') + ((r.photoIds || []).length ? ' · 📷' : '') + '</div></div>' +
          (r.cost ? '<span class="amount">' + fmtEur(r.cost) + '</span>' : '') + '</div>';
      });
      h += '</div>';
    }
    h += '<button class="btn ghost" data-act="add-record" data-vid="' + v.id + '">➕ Ajouter une intervention</button>';
    return h;
  }

  function tabPapers(v) {
    const papers = vPapers(v.id).map(p => ({ p, st: C.paperStatus(p) })).sort((a, b) => (a.p.dueDate || '9999').localeCompare(b.p.dueDate || '9999'));
    let h = '';
    if (!papers.length) h += '<div class="card center muted">Aucune échéance suivie.</div>';
    else {
      h += '<div class="list">';
      papers.forEach(({ p, st }) => {
        h += '<div class="list-item" data-act="open-paper" data-id="' + p.id + '"><span class="emoji">' + esc(p.icon || '📋') + '</span>' +
          '<div class="grow"><div class="title">' + esc(p.name) + '</div><div class="sub ' + st.level + '">' + esc(paperStatusText(p, st)) + '</div></div>' +
          '<span class="dot ' + st.level + '"></span></div>';
      });
      h += '</div>';
    }
    h += '<button class="btn ghost" data-act="paper-add" data-vid="' + v.id + '">➕ Ajouter une échéance</button>';
    return h;
  }

  function tabInfos(v) {
    const rate = C.kmPerDay(v, S.records);
    const total = vRecords(v.id).reduce((s, r) => s + Number(r.cost || 0), 0);
    const fuelTxt = v.fuel || '';
    const rows = [
      ['Type', v.type === 'moto' ? 'Moto' : 'Voiture'],
      ['Marque', v.brand], ['Modèle', v.model], ['Année', v.year],
      ['Plaque', v.plate], ['Carburant', fuelTxt], ['N° de série (VIN)', v.vin],
      ['Kilométrage', fmtKm(v.km)],
      ['Roule environ', rate > 0 ? fmtKm(rate * 365) + ' / an' : ''],
      ['Total dépensé', fmtEur(total)]
    ].filter(r => r[1] != null && r[1] !== '');
    let h = '<div class="card">' + rows.map(r => '<div class="kv"><span>' + esc(r[0]) + '</span><span>' + esc(r[1]) + '</span></div>').join('') + '</div>';
    if (v.notes) h += '<div class="section-title">Notes</div><div class="card" style="white-space:pre-wrap">' + esc(v.notes) + '</div>';
    if (v.kmLog && v.kmLog.length > 1) {
      h += '<div class="section-title">Relevés de kilométrage</div><div class="list">';
      v.kmLog.slice(-8).reverse().forEach(p => { h += '<div class="list-item" style="min-height:48px;cursor:default"><div class="grow">' + fmtDate(p.date) + '</div><b>' + fmtKm(p.km) + '</b></div>'; });
      h += '</div>';
    }
    h += '<div class="stack" style="margin-top:14px">' +
      '<button class="btn secondary" data-act="vehicle-edit" data-id="' + v.id + '">✏️ Modifier les informations</button>' +
      '<button class="btn secondary" data-act="go" data-href="#/print/' + v.id + '">📄 Carnet d\'entretien (PDF / impression)</button>' +
      '<button class="btn danger" data-act="vehicle-delete" data-id="' + v.id + '">🗑️ Supprimer ce véhicule</button></div>';
    return h;
  }

  // =====================================================================
  // Écran : à faire
  // =====================================================================
  function renderTodo() {
    setChrome({ title: 'À faire', nav: 'todo' });
    if (!S.vehicles.length) return '<div class="empty"><div class="e">🔔</div><p class="muted">Ajoutez d\'abord un véhicule.</p><button class="btn" data-act="add-vehicle">➕ Ajouter un véhicule</button></div>';
    const items = C.attentionItems(S);
    if (!items.length) return '<div class="empty"><div class="e">👍</div><h2>Tout est à jour</h2><p class="muted">Rien à prévoir dans les 30 prochains jours.</p></div>';
    const groups = [['late', '⚠️ En retard'], ['soon', '⏳ Bientôt'], ['unknown', '❔ À renseigner']];
    let h = '';
    groups.forEach(([lvl, label]) => {
      const g = items.filter(i => i.st.level === lvl);
      if (!g.length) return;
      h += '<div class="section-title">' + label + ' (' + g.length + ')</div><div class="list">';
      g.forEach(i => {
        const text = i.kind === 'task' ? taskStatusText(i.st) : paperStatusText(i.item, i.st);
        h += '<div class="list-item" data-act="' + (i.kind === 'task' ? 'open-task' : 'open-paper') + '" data-id="' + i.item.id + '">' +
          '<span class="emoji">' + esc(i.item.icon || '🔧') + '</span><div class="grow"><div class="title">' + esc(i.item.name) + '</div>' +
          '<div class="sub">' + typeEmoji(i.vehicle) + ' ' + esc(i.vehicle.name) + '</div><div class="sub ' + lvl + '">' + esc(text) + '</div></div>' +
          '<span class="dot ' + lvl + '"></span></div>';
      });
      h += '</div>';
    });
    if (items.some(i => i.st.level === 'unknown')) {
      h += '<p class="small muted center">« À renseigner » : l\'appli ne sait pas quand ça a été fait la dernière fois. Touchez la ligne puis « Modifier » pour l\'indiquer, ou « Marquer comme fait » si vous venez de le faire.</p>';
    }
    return h;
  }

  // =====================================================================
  // Écran : dépenses
  // =====================================================================
  let statsYear = null;
  function renderStats() {
    setChrome({ title: 'Dépenses', nav: 'stats' });
    const thisYear = today().slice(0, 4);
    const years = Array.from(new Set(S.records.map(r => (r.date || '').slice(0, 4)).filter(Boolean).concat([thisYear]))).sort().reverse();
    if (!statsYear || years.indexOf(statsYear) === -1) statsYear = thisYear;
    const inYear = S.records.filter(r => (r.date || '').startsWith(statsYear));
    const total = inYear.reduce((s, r) => s + Number(r.cost || 0), 0);
    let h = '<div class="tabs">' + years.map(y => '<button class="tab ' + (y === statsYear ? 'active' : '') + '" data-act="stats-year" data-y="' + y + '">' + y + '</button>').join('') + '</div>';
    h += '<div class="card"><div class="muted small">Total ' + statsYear + '</div><div class="big-number">' + fmtEur(total) + '</div><div class="muted small">' + plural(inYear.length, 'intervention') + '</div></div>';

    const perV = S.vehicles.map(v => ({ v, sum: inYear.filter(r => r.vehicleId === v.id).reduce((s, r) => s + Number(r.cost || 0), 0) }));
    const max = Math.max(1, ...perV.map(x => x.sum));
    h += '<div class="section-title">Par véhicule</div><div class="card">';
    if (!S.vehicles.length) h += '<div class="muted">Aucun véhicule.</div>';
    perV.forEach(x => {
      h += '<div class="bar-row"><div class="row"><span>' + typeEmoji(x.v) + ' ' + esc(x.v.name) + '</span><b>' + fmtEur(x.sum) + '</b></div><div class="bar"><i style="width:' + Math.round(x.sum / max * 100) + '%"></i></div></div>';
    });
    h += '</div>';

    const me = inYear.filter(r => r.by !== 'garage').reduce((s, r) => s + Number(r.cost || 0), 0);
    const gar = total - me;
    h += '<div class="section-title">Qui a fait le travail</div><div class="card">' +
      '<div class="kv"><span>🧰 Fait soi-même</span><span>' + fmtEur(me) + '</span></div>' +
      '<div class="kv"><span>🏪 Garage</span><span>' + fmtEur(gar) + '</span></div></div>';

    const recent = inYear.filter(r => r.cost).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10);
    if (recent.length) {
      h += '<div class="section-title">Dernières dépenses</div><div class="list">';
      recent.forEach(r => {
        const v = getVehicle(r.vehicleId);
        h += '<div class="list-item" data-act="open-record" data-id="' + r.id + '"><span class="emoji">' + (v ? typeEmoji(v) : '🔧') + '</span><div class="grow"><div class="title">' + esc(recordTitle(r)) + '</div><div class="sub">' + (v ? esc(v.name) + ' · ' : '') + fmtDate(r.date) + '</div></div><span class="amount">' + fmtEur(r.cost) + '</span></div>';
      });
      h += '</div>';
    }
    const allTotal = S.records.reduce((s, r) => s + Number(r.cost || 0), 0);
    h += '<p class="small muted center">Depuis le début : ' + fmtEur(allTotal) + '</p>';
    return h;
  }

  // =====================================================================
  // Écran : sauvegarde et réglages
  // =====================================================================
  function canShareFiles() {
    try { return !!(navigator.canShare && navigator.canShare({ files: [new File(['x'], 'test.txt', { type: 'text/plain' })] })); } catch (e) { return false; }
  }
  function renderSettings() {
    setChrome({ title: 'Sauvegarde & réglages', nav: 'settings' });
    const lb = S.settings.lastBackup;
    let h = '<div class="section-title">Sauvegarde</div><div class="card">' +
      '<p style="margin-top:0">Dernière sauvegarde : <b>' + (lb ? fmtDate(lb) : 'jamais') + '</b></p>' +
      '<div class="stack">' +
      '<button class="btn" data-act="backup">💾 Télécharger une sauvegarde</button>' +
      (canShareFiles() ? '<button class="btn secondary" data-act="share-backup">📤 Envoyer la sauvegarde (Drive, mail…)</button>' : '') +
      '<button class="btn ghost" data-act="restore">📂 Restaurer une sauvegarde</button></div>' +
      '<div class="hint">La sauvegarde contient tout : véhicules, historique, photos de factures. Mettez-la sur Google Drive ou envoyez-la par mail. Elle sert aussi à tout récupérer sur un nouveau téléphone.</div>' +
      '<label class="check-item ' + (S.settings.backupReminder ? 'on' : '') + '" data-act="toggle-backup-reminder"><span class="box">' + (S.settings.backupReminder ? '✓' : '') + '</span><span class="grow">Me rappeler de sauvegarder chaque mois</span></label>' +
      '</div>';

    h += '<div class="section-title">Exporter</div><div class="card stack">' +
      '<button class="btn secondary" data-act="export-csv">📊 Historique pour Excel (CSV)</button>' +
      '<button class="btn secondary" data-act="export-ics">📅 Toutes les échéances vers l\'agenda (.ics)</button>';
    S.vehicles.forEach(v => { h += '<button class="btn ghost" data-act="go" data-href="#/print/' + v.id + '">📄 Carnet PDF — ' + esc(v.name) + '</button>'; });
    h += '</div>';

    const perm = ('Notification' in window) ? Notification.permission : 'unsupported';
    const on = S.settings.notifications && perm === 'granted';
    h += '<div class="section-title">Rappels</div><div class="card">' +
      '<p style="margin-top:0">Notifications : <b>' + (on ? 'activées ✅' : perm === 'denied' ? 'bloquées dans Android' : perm === 'unsupported' ? 'non disponibles' : 'désactivées') + '</b></p>' +
      (perm === 'unsupported' ? '' : on ? '<button class="btn ghost" data-act="notif-disable">Désactiver les notifications</button>' : '<button class="btn secondary" data-act="notif-enable">🔔 Activer les notifications</button>') +
      '<div class="hint">L\'appli vérifie les échéances une fois par jour quand Android le permet (appli installée sur l\'écran d\'accueil). Android peut retarder ces rappels : pour un rappel garanti, ouvrez un entretien ou un papier et touchez « Ajouter à mon agenda ».</div></div>';

    h += '<div class="section-title">Stockage</div><div class="card" id="storageInfo"><span class="muted">Calcul…</span></div>';

    h += '<div class="section-title">Aide</div><div class="card">' +
      helpItem('📲 Installer sur l\'écran d\'accueil', 'Dans Chrome, touchez ⋮ en haut à droite puis « Ajouter à l\'écran d\'accueil » ou « Installer l\'application ». L\'appli fonctionne ensuite sans internet.') +
      helpItem('✅ Après un entretien', 'Ouvrez le véhicule, touchez le bouton jaune « J\'ai fait un entretien », cochez ce qui a été fait, indiquez le kilométrage et le prix. Vous pouvez photographier la facture.') +
      helpItem('🎨 Les couleurs', '<b style="color:var(--ok)">Vert</b> : à jour. <b style="color:var(--soon)">Orange</b> : à faire dans les 30 jours ou les prochains kilomètres. <b style="color:var(--late)">Rouge</b> : en retard. <b>Gris</b> : l\'appli ne sait pas quand ça a été fait la dernière fois.') +
      helpItem('📏 Le kilométrage', 'Mettez-le à jour de temps en temps (bouton « Mettre à jour » sur le véhicule). Avec plusieurs relevés, l\'appli estime la date de la prochaine vidange.') +
      helpItem('📱 Changer de téléphone', 'Faites une sauvegarde, envoyez-la sur le nouveau téléphone, ouvrez l\'appli et touchez « Restaurer une sauvegarde ».') +
      '</div>';

    h += '<div class="section-title">Zone dangereuse</div><button class="btn danger" data-act="wipe">🗑️ Effacer toutes les données</button>';
    h += '<p class="small muted center" style="margin-top:20px">Mon Garage — version ' + APP_VERSION + '<br>Vos données restent sur ce téléphone.</p>';
    return h;
  }
  function helpItem(q, a) {
    return '<details style="padding:10px 0;border-bottom:1px solid var(--line)"><summary style="font-weight:700;cursor:pointer">' + q + '</summary><p style="margin:8px 0 0">' + a + '</p></details>';
  }
  async function fillStorageInfo() {
    const el = $('#storageInfo');
    if (!el) return;
    let persisted = null, usage = null;
    try { if (navigator.storage && navigator.storage.persisted) persisted = await navigator.storage.persisted(); } catch (e) { /* rien */ }
    try { if (navigator.storage && navigator.storage.estimate) usage = (await navigator.storage.estimate()).usage; } catch (e) { /* rien */ }
    const nPhotos = (await DB.keys('photos')).length;
    if (!$('#storageInfo')) return;
    el.innerHTML =
      '<div class="kv"><span>Protégé contre l\'effacement auto</span><span>' + (persisted === true ? 'Oui ✅' : persisted === false ? 'Non' : '—') + '</span></div>' +
      '<div class="kv"><span>Photos enregistrées</span><span>' + nPhotos + '</span></div>' +
      '<div class="kv"><span>Espace utilisé</span><span>' + (usage != null ? (usage / 1048576).toFixed(1).replace('.', ',') + ' Mo' : '—') + '</span></div>' +
      (persisted === false ? '<div class="hint">Installez l\'appli sur l\'écran d\'accueil pour que Android protège mieux les données, et faites des sauvegardes régulières.</div>' : '');
  }

  // =====================================================================
  // Carnet d'entretien imprimable (PDF)
  // =====================================================================
  function renderPrint(v) {
    setChrome({ title: 'Carnet d\'entretien', back: '#/v/' + v.id + '/infos', nav: '' });
    const recs = vRecords(v.id);
    const total = recs.reduce((s, r) => s + Number(r.cost || 0), 0);
    let h = '<div class="print-bar noprint"><button class="btn" data-act="do-print">🖨️ Imprimer / Enregistrer en PDF</button></div>' +
      '<p class="small muted noprint center">Pour un PDF, choisissez « Enregistrer au format PDF » comme imprimante.</p>';
    h += '<div class="print-page"><h1>Carnet d\'entretien — ' + esc(v.name) + '</h1>' +
      '<div class="meta">' + [v.brand, v.model, v.year, v.plate, v.fuel].filter(Boolean).map(esc).join(' · ') +
      (v.vin ? '<br>VIN : ' + esc(v.vin) : '') + '<br>Kilométrage actuel : <b>' + fmtKm(v.km) + '</b> · Édité le ' + fmtDate(today()) + '</div>';

    h += '<h2>Plan d\'entretien</h2><table><thead><tr><th>Entretien</th><th>Intervalle</th><th>Dernière fois</th><th>Prochaine échéance</th><th>État</th></tr></thead><tbody>';
    sortedTasks(v).forEach(({ t, st }) => {
      const last = st.last ? [st.last.date ? fmtDate(st.last.date) : '', st.last.km != null ? fmtKm(st.last.km) : ''].filter(Boolean).join(' — ') : '—';
      const next = [st.nextKm != null ? fmtKm(st.nextKm) : '', st.nextDate ? fmtDate(st.nextDate) : ''].filter(Boolean).join(' ou ') || '—';
      h += '<tr><td>' + esc(t.name) + '</td><td>' + esc(intervalShort(t)) + '</td><td>' + last + '</td><td>' + next + '</td><td>' + LEVEL_LABEL[st.level] + '</td></tr>';
    });
    h += '</tbody></table>';

    const papers = vPapers(v.id);
    if (papers.length) {
      h += '<h2>Papiers et échéances</h2><table><thead><tr><th>Échéance</th><th>Date</th></tr></thead><tbody>';
      papers.forEach(p => { h += '<tr><td>' + esc(p.name) + '</td><td>' + fmtDate(p.dueDate) + '</td></tr>'; });
      h += '</tbody></table>';
    }

    h += '<h2>Historique des interventions</h2>';
    if (!recs.length) h += '<p>Aucune intervention enregistrée.</p>';
    else {
      h += '<table><thead><tr><th>Date</th><th class="r">Km</th><th>Opérations</th><th>Par</th><th class="r">Coût</th></tr></thead><tbody>';
      recs.forEach(r => {
        h += '<tr><td>' + fmtDate(r.date) + '</td><td class="r">' + (r.km != null && r.km !== '' ? fmtKm(r.km) : '') + '</td><td>' + esc(recordTitle(r)) +
          (r.notes ? '<br><span class="meta">' + esc(r.notes) + '</span>' : '') + '</td><td>' + (r.by === 'garage' ? esc(r.garage || 'Garage') : 'Propriétaire') + '</td><td class="r">' + (r.cost ? fmtEur(r.cost) : '') + '</td></tr>';
      });
      h += '<tr><th colspan="4">Total</th><th class="r">' + fmtEur(total) + '</th></tr></tbody></table>';
    }
    if (v.notes) h += '<h2>Notes</h2><p style="white-space:pre-wrap">' + esc(v.notes) + '</p>';
    h += '</div>';
    return h;
  }

  // =====================================================================
  // Assistant d'ajout de véhicule
  // =====================================================================
  const FUELS = ['Essence', 'Diesel', 'Hybride', 'Électrique', 'GPL'];

  function startWizard() {
    FORM = { _kind: 'wizard', step: 1, type: null, name: '', brand: '', model: '', year: null, plate: '', fuel: '', km: null, photo: null, tasks: [], papers: [], fuelApplied: null };
    renderWizard();
  }
  function renderWizard() {
    const W = FORM, total = 5;
    let body = '<div class="steps">' + Array.from({ length: total }, (_, i) => '<i class="' + (i < W.step ? 'on' : '') + '"></i>').join('') + '</div>';
    let foot = '';
    const nav = (nextLabel) => '<div class="btn-row">' + (W.step > 1 ? '<button class="btn ghost" data-act="wiz-prev">← Retour</button>' : '') +
      '<button class="btn" data-act="wiz-next">' + (nextLabel || 'Suivant →') + '</button></div>';

    if (W.step === 1) {
      body += '<div class="wizard-q">Quel type de véhicule ?</div><p class="muted">On vous guide en 5 petites étapes.</p>' +
        '<div class="type-choice"><button data-act="wiz-type" data-type="voiture" class="' + (W.type === 'voiture' ? 'on' : '') + '"><span class="e">🚗</span>Voiture</button>' +
        '<button data-act="wiz-type" data-type="moto" class="' + (W.type === 'moto' ? 'on' : '') + '"><span class="e">🏍️</span>Moto / scooter</button></div>';
    } else if (W.step === 2) {
      body += '<div class="wizard-q">Présentez-nous ' + (W.type === 'moto' ? 'la moto' : 'la voiture') + '</div>' +
        field('Nom affiché *', textInput('name', W.name, 'placeholder="' + (W.type === 'moto' ? 'ex : Moto de Maman' : 'ex : Clio de Papa') + '" maxlength="40"'), 'Comme vous l\'appelez à la maison.') +
        '<div class="field-row">' + field('Marque', textInput('brand', W.brand, 'placeholder="ex : Renault" autocapitalize="words"')) + field('Modèle', textInput('model', W.model, 'placeholder="ex : Clio 4"')) + '</div>' +
        '<div class="field-row">' + field('Année', '<input class="input" inputmode="numeric" data-type="int" data-bind="year" value="' + esc(W.year || '') + '" placeholder="ex : 2015" maxlength="4">') +
        field('Plaque', textInput('plate', W.plate, 'placeholder="AB-123-CD" autocapitalize="characters"')) + '</div>' +
        field('Kilométrage actuel *', kmInput('km', W.km, 'placeholder="Regardez le compteur"')) +
        field('Carburant', '<select class="input" data-bind="fuel"><option value="">—</option>' + FUELS.map(f => '<option ' + (W.fuel === f ? 'selected' : '') + '>' + f + '</option>').join('') + '</select>') +
        '<div class="field"><span style="font-weight:700">Photo (facultatif)</span>' +
        photosBlock(W.photo ? [W.photo] : [], 'wiz-photo', 'wiz-rm-photo', 'Photo') + '</div>';
      foot = nav();
    } else if (W.step === 3) {
      body += '<div class="wizard-q">Que voulez-vous suivre ?</div><p class="muted">Cochez les entretiens à surveiller. Les intervalles sont des valeurs courantes : vous pourrez les ajuster selon le carnet constructeur.</p>';
      W.tasks.forEach((t, i) => {
        body += '<div class="check-item ' + (t.on ? 'on' : '') + '" data-act="wiz-toggle-task" data-i="' + i + '"><span class="box">' + (t.on ? '✓' : '') + '</span><span class="emoji">' + t.icon + '</span>' +
          '<span class="grow"><b>' + esc(t.name) + '</b><br><span class="small muted">' + esc(intervalText({ intervalKm: t.km, intervalMonths: t.months })) + '</span></span></div>';
      });
      foot = nav();
    } else if (W.step === 4) {
      const on = W.tasks.map((t, i) => ({ t, i })).filter(x => x.t.on);
      body += '<div class="wizard-q">C\'était quand, la dernière fois ?</div>' +
        '<div class="hint">Pas grave si vous ne savez pas : laissez vide. L\'appli l\'indiquera en gris « À renseigner » et vous pourrez compléter plus tard. Une facture ou le carnet d\'entretien peuvent aider.</div>';
      on.forEach(({ t, i }) => {
        body += '<div class="card"><div class="row"><span style="font-size:24px">' + t.icon + '</span><b class="grow">' + esc(t.name) + '</b></div>' +
          '<div class="field-row" style="margin-top:10px">' +
          (t.months > 0 || !t.km ? field('Date', dateInput('tasks.' + i + '.baseDate', t.baseDate, 'max="' + today() + '"')) : '') +
          (t.km > 0 ? field('Au compteur', kmInput('tasks.' + i + '.baseKm', t.baseKm, 'placeholder="km"')) : '') +
          '</div></div>';
      });
      if (!on.length) body += '<div class="card muted">Aucun entretien coché.</div>';
      foot = nav();
    } else if (W.step === 5) {
      body += '<div class="wizard-q">Papiers et échéances</div><p class="muted">Indiquez la date de la prochaine échéance si vous la connaissez.</p>';
      W.papers.forEach((p, i) => {
        body += '<div class="card"><div class="check-item ' + (p.on ? 'on' : '') + '" data-act="wiz-toggle-paper" data-i="' + i + '" style="margin:0 0 10px"><span class="box">' + (p.on ? '✓' : '') + '</span><span class="emoji">' + p.icon + '</span><b class="grow">' + esc(p.name) + '</b></div>' +
          (p.on ? field('Prochaine échéance', dateInput('papers.' + i + '.dueDate', p.dueDate), p.key === 'ct' ? 'Date limite indiquée sur la carte grise ou le dernier PV.' : 'Date de fin de contrat ou d\'échéance.') : '') + '</div>';
      });
      body += '<p class="small muted">Vous pourrez ajouter d\'autres échéances plus tard (vignette Crit\'Air, carte grise…).</p>';
      foot = nav('✅ Terminer');
    }
    if (W.step === 1) foot = '';
    openSheet({ title: 'Nouveau véhicule', body, foot, full: true });
  }

  async function wizardNext() {
    const W = FORM;
    if (W.step === 2) {
      if (W.km == null) { $('[data-bind="km"]').classList.add('invalid'); toast('Indiquez le kilométrage actuel'); return; }
      if (!W.name.trim()) W.name = [W.brand, W.model].filter(Boolean).join(' ') || (W.type === 'moto' ? 'Ma moto' : 'Ma voiture');
      if (W.fuelApplied !== W.fuel) {
        W.fuelApplied = W.fuel;
        const set = (key, val) => { const t = W.tasks.find(x => x.key === key); if (t) t.on = val; };
        if (W.type === 'voiture') {
          if (W.fuel === 'Essence' || W.fuel === 'GPL') { set('bougies', true); set('filtre_carbu', false); }
          if (W.fuel === 'Diesel') { set('bougies', false); set('filtre_carbu', true); }
          if (W.fuel === 'Électrique') { ['vidange', 'filtre_air', 'distribution', 'bougies', 'filtre_carbu', 'accessoires'].forEach(k => set(k, false)); }
        }
      }
    }
    if (W.step === 5) { await wizardFinish(); return; }
    W.step++;
    renderWizard();
  }

  async function wizardFinish() {
    const W = FORM;
    const v = {
      id: 'v_' + uid(), type: W.type, name: W.name.trim(), brand: W.brand.trim(), model: W.model.trim(), year: W.year || null,
      plate: W.plate.trim().toUpperCase(), fuel: W.fuel, vin: '', km: W.km, kmLog: [{ date: today(), km: W.km }], notes: '',
      photoId: null, createdAt: new Date().toISOString()
    };
    if (W.photo && W.photo.data) v.photoId = await putPhoto(W.photo.data);
    S.vehicles.push(v);
    W.tasks.filter(t => t.on).forEach((t, i) => {
      S.tasks.push({ id: 't_' + uid(), vehicleId: v.id, key: t.key, name: t.name, icon: t.icon, intervalKm: t.km || 0, intervalMonths: t.months || 0, baseDate: t.baseDate || '', baseKm: t.baseKm, notes: '', order: i });
    });
    W.papers.filter(p => p.on).forEach(p => {
      S.papers.push({ id: 'd_' + uid(), vehicleId: v.id, key: p.key, name: p.name, icon: p.icon, dueDate: p.dueDate || '', renewMonths: p.renewMonths, notes: '' });
    });
    await save();
    await closeSheet();
    location.hash = '#/v/' + v.id;
    toast('Véhicule ajouté ✅');
  }

  // =====================================================================
  // Kilométrage
  // =====================================================================
  function kmSheet(vid) {
    const v = getVehicle(vid);
    FORM = { _kind: 'km', vehicleId: vid, km: null, date: today() };
    openSheet({
      title: 'Kilométrage — ' + v.name,
      body: '<p class="muted" style="margin-top:0">Actuellement : <b>' + fmtKm(v.km) + '</b></p>' +
        field('Nouveau kilométrage', kmInput('km', null, 'placeholder="Lisez le compteur" autofocus')) +
        field('Date du relevé', dateInput('date', FORM.date, 'max="' + today() + '"')),
      foot: '<button class="btn" data-act="km-save">Enregistrer</button>'
    });
    setTimeout(() => { const i = $('[data-bind="km"]'); if (i) i.focus(); }, 250);
  }
  async function kmSave() {
    const F = FORM, v = getVehicle(F.vehicleId);
    if (F.km == null) { toast('Indiquez le kilométrage'); return; }
    if (F.km < (v.km || 0)) {
      const ok = await confirmBox('Le nouveau kilométrage (' + fmtKm(F.km) + ') est <b>inférieur</b> à l\'ancien (' + fmtKm(v.km) + '). Corriger quand même ?', { ok: 'Corriger', title: 'Vérification' });
      if (!ok) return;
      v.kmLog = (v.kmLog || []).filter(p => p.km <= F.km);
    }
    v.km = F.km;
    v.kmLog = (v.kmLog || []).concat([{ date: F.date || today(), km: F.km }]).slice(-300);
    await save();
    await closeSheet();
    render();
    toast('Kilométrage mis à jour');
  }

  // =====================================================================
  // Intervention (ce qui a été fait)
  // =====================================================================
  function recordForm({ vehicleId, taskId, recordId }) {
    if (recordId) {
      const r = getRecord(recordId);
      const oldNames = {};
      (r.taskIds || []).forEach((tid, i) => { oldNames[tid] = (r.taskNames && r.taskNames[i]) || ''; });
      FORM = Object.assign({ _kind: 'record' }, JSON.parse(JSON.stringify(r)), { photos: (r.photoIds || []).map(id => ({ id })), removed: [], oldNames });
    } else {
      const v = getVehicle(vehicleId);
      FORM = { _kind: 'record', id: null, vehicleId, date: today(), km: v.km, taskIds: taskId ? [taskId] : [], title: '', cost: null, by: 'moi', garage: '', notes: '', photos: [], removed: [] };
    }
    renderRecordForm();
  }
  function renderRecordForm() {
    const F = FORM, v = getVehicle(F.vehicleId);
    const garages = Array.from(new Set(S.records.map(r => r.garage).filter(Boolean)));
    let body = '<div class="field-row">' + field('Date', dateInput('date', F.date, 'max="' + today() + '"')) + field('Compteur', kmInput('km', F.km)) + '</div>';
    body += '<div class="field"><span style="font-weight:700;display:block;margin-bottom:8px">Qu\'avez-vous fait ?</span>';
    sortedTasks(v).forEach(({ t }) => {
      const on = F.taskIds.indexOf(t.id) !== -1;
      body += '<div class="check-item ' + (on ? 'on' : '') + '" data-act="rf-toggle" data-id="' + t.id + '"><span class="box">' + (on ? '✓' : '') + '</span><span class="emoji">' + esc(t.icon || '🔧') + '</span><span class="grow">' + esc(t.name) + '</span></div>';
    });
    body += '</div>';
    body += field('Autre chose (réparation, pièce…)', textInput('title', F.title, 'placeholder="ex : remplacement ampoule de phare"'));
    body += '<div class="field"><span style="font-weight:700;display:block;margin-bottom:8px">Fait par</span><div class="segmented">' +
      '<button data-act="rf-by" data-by="moi" class="' + (F.by !== 'garage' ? 'on' : '') + '">🧰 Moi</button>' +
      '<button data-act="rf-by" data-by="garage" class="' + (F.by === 'garage' ? 'on' : '') + '">🏪 Un garage</button></div></div>';
    if (F.by === 'garage') {
      body += field('Nom du garage', textInput('garage', F.garage, 'list="garageList" placeholder="ex : Garage Dupont"') +
        '<datalist id="garageList">' + garages.map(g => '<option value="' + esc(g) + '">').join('') + '</datalist>');
    }
    body += field('Coût total', '<div class="input-suffix"><input class="input" inputmode="decimal" data-type="float" data-bind="cost" value="' + esc(F.cost == null ? '' : String(F.cost).replace('.', ',')) + '" placeholder="0"><em>€</em></div>', 'Pièces + main d\'œuvre. Laissez vide si gratuit.');
    body += field('Notes', '<textarea class="input" data-bind="notes" placeholder="ex : huile 5W30, 4,5 L, filtre Purflux LS…">' + esc(F.notes) + '</textarea>');
    body += '<div class="field"><span style="font-weight:700">Photos (facture, pièces…)</span>' + photosBlock(F.photos, 'rf-add-photo', 'rf-rm-photo', 'Ajouter') + '</div>';
    openSheet({ title: F.id ? 'Modifier l\'intervention' : 'J\'ai fait un entretien', body, foot: '<button class="btn success" data-act="rf-save">✅ Enregistrer</button>', full: true });
  }
  async function recordSave() {
    const F = FORM, v = getVehicle(F.vehicleId);
    if (!F.taskIds.length && !String(F.title || '').trim()) { toast('Cochez un entretien ou décrivez l\'intervention'); return; }
    if (!F.date) { toast('Indiquez la date'); return; }
    const photoIds = [];
    for (const p of F.photos) photoIds.push(p.data ? await putPhoto(p.data) : p.id);
    for (const id of F.removed) await delPhoto(id);
    const rec = {
      id: F.id || 'r_' + uid(), vehicleId: F.vehicleId, date: F.date, km: F.km, taskIds: F.taskIds.slice(),
      taskNames: F.taskIds.map(id => (getTask(id) || {}).name || (F.oldNames && F.oldNames[id]) || ''), title: String(F.title || '').trim(),
      cost: F.cost, by: F.by, garage: F.by === 'garage' ? String(F.garage || '').trim() : '', notes: F.notes || '', photoIds
    };
    const idx = S.records.findIndex(r => r.id === rec.id);
    if (idx >= 0) S.records[idx] = rec; else S.records.push(rec);
    if (rec.km != null && rec.km > (v.km || 0)) {
      v.km = rec.km;
      v.kmLog = (v.kmLog || []).concat([{ date: rec.date, km: rec.km }]).slice(-300);
    }
    await save();
    await closeSheet();
    render();
    toast('Enregistré ✅');
  }
  function recordSheet(id) {
    const r = getRecord(id);
    if (!r) return;
    const v = getVehicle(r.vehicleId);
    let body = '<div class="card">' +
      '<div class="kv"><span>Véhicule</span><span>' + esc(v ? v.name : '—') + '</span></div>' +
      '<div class="kv"><span>Date</span><span>' + fmtDate(r.date) + '</span></div>' +
      '<div class="kv"><span>Compteur</span><span>' + fmtKm(r.km) + '</span></div>' +
      '<div class="kv"><span>Fait par</span><span>' + (r.by === 'garage' ? '🏪 ' + esc(r.garage || 'Garage') : '🧰 Moi') + '</span></div>' +
      '<div class="kv"><span>Coût</span><span>' + (r.cost ? fmtEur(r.cost) : '—') + '</span></div></div>';
    body += '<div class="section-title">Travaux</div><div class="card">' + esc(recordTitle(r)) + '</div>';
    if (r.notes) body += '<div class="section-title">Notes</div><div class="card" style="white-space:pre-wrap">' + esc(r.notes) + '</div>';
    if ((r.photoIds || []).length) {
      body += '<div class="section-title">Photos</div><div class="photos">' + r.photoIds.map(pid => '<div class="photo"><img data-photo="' + esc(pid) + '" data-act="view-photo" alt=""></div>').join('') + '</div>';
    }
    openSheet({
      title: recordTitle(r).length > 30 ? 'Intervention' : recordTitle(r), body,
      foot: '<div class="btn-row"><button class="btn danger" data-act="record-delete" data-id="' + r.id + '">🗑️ Supprimer</button><button class="btn" data-act="record-edit" data-id="' + r.id + '">✏️ Modifier</button></div>'
    });
  }

  // =====================================================================
  // Entretiens suivis
  // =====================================================================
  function taskSheet(id) {
    const t = getTask(id);
    if (!t) return;
    const v = getVehicle(t.vehicleId);
    const st = C.taskStatus(t, v, S.records);
    const last = st.last;
    const recs = vRecords(v.id).filter(r => r.taskIds.indexOf(t.id) !== -1).slice(0, 5);
    const calDate = st.level === 'late' ? today() : [st.nextDate, st.estDate].filter(Boolean).sort()[0];
    let body = '<p style="margin:0 0 12px">' + typeEmoji(v) + ' ' + esc(v.name) + '</p>' +
      '<div class="card" style="text-align:center">' + chip(st.level) + '<p style="margin:10px 0 0;font-weight:600">' + esc(taskStatusText(st)) + '</p></div>' +
      '<div class="card">' +
      '<div class="kv"><span>Intervalle</span><span>' + esc(intervalText(t)) + '</span></div>' +
      '<div class="kv"><span>Dernière fois</span><span>' + (last ? [last.date ? fmtDate(last.date) : '', last.km != null ? fmtKm(last.km) : ''].filter(Boolean).join(' · ') || '—' : 'Inconnue') + '</span></div>' +
      (st.nextKm != null ? '<div class="kv"><span>Prochaine à</span><span>' + fmtKm(st.nextKm) + '</span></div>' : '') +
      (st.nextDate ? '<div class="kv"><span>Prochaine avant le</span><span>' + fmtDate(st.nextDate) + '</span></div>' : '') +
      (st.estDate ? '<div class="kv"><span>Estimation</span><span>≈ ' + fmtMonthYear(st.estDate) + '</span></div>' : '') +
      '</div>';
    if (t.notes) body += '<div class="card" style="white-space:pre-wrap">' + esc(t.notes) + '</div>';
    if (recs.length) {
      body += '<div class="section-title">Historique</div><div class="list">' + recs.map(r =>
        '<div class="list-item" data-act="open-record" data-id="' + r.id + '"><div class="grow"><div class="title">' + fmtDate(r.date) + '</div><div class="sub">' + fmtKm(r.km) + (r.by === 'garage' && r.garage ? ' · ' + esc(r.garage) : '') + '</div></div>' + (r.cost ? '<span class="amount">' + fmtEur(r.cost) + '</span>' : '') + '</div>').join('') + '</div>';
    }
    body += '<div class="stack" style="margin-top:12px">' +
      (st.level === 'unknown' ? '<button class="btn" data-act="task-edit" data-id="' + t.id + '">📝 Indiquer la dernière fois</button>' : '') +
      (calDate ? '<button class="btn secondary" data-act="calendar" data-title="' + esc(t.name + ' — ' + v.name) + '" data-date="' + calDate + '" data-details="' + esc(taskStatusText(st)) + '">📅 Ajouter à mon agenda</button>' : '') +
      '<div class="btn-row" style="margin:0"><button class="btn ghost" data-act="task-edit" data-id="' + t.id + '">✏️ Modifier</button><button class="btn danger" data-act="task-delete" data-id="' + t.id + '">🗑️ Retirer</button></div></div>';
    openSheet({ title: (t.icon || '🔧') + ' ' + t.name, body, foot: '<button class="btn success" data-act="task-done" data-id="' + t.id + '">✅ Marquer comme fait</button>' });
  }

  const TASK_ICONS = ['🔧', '🛢️', '⚙️', '💧', '🛞', '🛑', '🔋', '⚡', '🌬️', '❄️', '🔗', '🧽', '🌡️', '⛽', '🪛', '💡'];
  function taskForm(opts) {
    if (opts.id) FORM = Object.assign({ _kind: 'task' }, JSON.parse(JSON.stringify(getTask(opts.id))));
    else FORM = Object.assign({ _kind: 'task', id: null, vehicleId: opts.vehicleId, key: '', name: '', icon: '🔧', intervalKm: null, intervalMonths: null, baseDate: '', baseKm: null, notes: '' }, opts.preset || {});
    renderTaskForm();
  }
  function renderTaskForm() {
    const F = FORM;
    let body = field('Nom de l\'entretien *', textInput('name', F.name, 'placeholder="ex : Vidange boîte de vitesses"')) +
      '<div class="field"><span style="font-weight:700;display:block;margin-bottom:8px">Icône</span><div class="photos">' +
      TASK_ICONS.map(i => '<button class="tab ' + (F.icon === i ? 'active' : '') + '" style="flex:0 0 auto;font-size:22px;padding:8px 10px" data-act="tf-icon" data-icon="' + i + '">' + i + '</button>').join('') + '</div></div>' +
      '<div class="field-row">' + field('Tous les… (km)', kmInput('intervalKm', F.intervalKm || null, 'placeholder="ex : 15 000"')) +
      field('ou tous les… (mois)', '<input class="input" inputmode="numeric" data-type="int" data-bind="intervalMonths" value="' + esc(F.intervalMonths || '') + '" placeholder="ex : 12">') + '</div>' +
      '<p class="small muted" style="margin-top:-6px">Le premier des deux atteint déclenche le rappel. Laissez vide ce qui ne s\'applique pas.</p>' +
      '<div class="section-title">Dernière fois connue</div>' +
      '<p class="small muted" style="margin-top:-4px">Utilisé tant qu\'aucune intervention n\'est enregistrée dans l\'historique pour cet entretien.</p>' +
      '<div class="field-row">' + field('Date', dateInput('baseDate', F.baseDate, 'max="' + today() + '"')) + field('Compteur', kmInput('baseKm', F.baseKm)) + '</div>' +
      field('Notes', '<textarea class="input" data-bind="notes" placeholder="ex : huile 5W40, 4 L, filtre réf. …">' + esc(F.notes || '') + '</textarea>');
    openSheet({ title: F.id ? 'Modifier l\'entretien' : 'Nouvel entretien suivi', body, foot: '<button class="btn" data-act="task-save">Enregistrer</button>', full: true });
  }
  async function taskSave() {
    const F = FORM;
    if (!String(F.name || '').trim()) { toast('Donnez un nom à l\'entretien'); return; }
    if (!F.intervalKm && !F.intervalMonths) { toast('Indiquez un intervalle en km ou en mois'); return; }
    const t = {
      id: F.id || 't_' + uid(), vehicleId: F.vehicleId, key: F.key || '', name: F.name.trim(), icon: F.icon || '🔧',
      intervalKm: F.intervalKm || 0, intervalMonths: F.intervalMonths || 0, baseDate: F.baseDate || '', baseKm: F.baseKm, notes: F.notes || '',
      order: F.order != null ? F.order : vTasks(F.vehicleId).length
    };
    const idx = S.tasks.findIndex(x => x.id === t.id);
    if (idx >= 0) S.tasks[idx] = t; else S.tasks.push(t);
    await save();
    await closeSheet();
    render();
    toast('Entretien enregistré');
  }
  function addTaskChooser(vid) {
    const v = getVehicle(vid);
    const have = new Set(vTasks(vid).map(t => t.key).filter(Boolean));
    const presets = C.PRESETS[v.type].filter(p => !have.has(p.key));
    let body = '<div class="list">';
    presets.forEach(p => {
      body += '<div class="list-item" data-act="add-task-preset" data-vid="' + vid + '" data-key="' + p.key + '"><span class="emoji">' + p.icon + '</span><div class="grow"><div class="title">' + esc(p.name) + '</div><div class="sub">' + esc(intervalText({ intervalKm: p.km, intervalMonths: p.months })) + '</div></div><span class="chev">›</span></div>';
    });
    body += '<div class="list-item" data-act="add-task-custom" data-vid="' + vid + '"><span class="emoji">✏️</span><div class="grow"><div class="title">Entretien personnalisé</div><div class="sub">Créer votre propre rappel</div></div><span class="chev">›</span></div></div>';
    openSheet({ title: 'Suivre un entretien', body });
  }

  // =====================================================================
  // Papiers / échéances
  // =====================================================================
  function paperSheet(id) {
    const p = getPaper(id);
    if (!p) return;
    const v = getVehicle(p.vehicleId);
    const st = C.paperStatus(p);
    let body = '<p style="margin:0 0 12px">' + typeEmoji(v) + ' ' + esc(v.name) + '</p>' +
      '<div class="card" style="text-align:center">' + chip(st.level) + '<p style="margin:10px 0 0;font-weight:600">' + esc(paperStatusText(p, st)) + '</p></div>' +
      '<div class="card"><div class="kv"><span>Échéance</span><span>' + fmtDate(p.dueDate) + '</span></div>' +
      (p.renewMonths ? '<div class="kv"><span>Renouvellement</span><span>' + esc(monthsText(p.renewMonths)) + '</span></div>' : '') + '</div>' +
      (p.notes ? '<div class="card" style="white-space:pre-wrap">' + esc(p.notes) + '</div>' : '') +
      '<div class="stack">' +
      (p.dueDate ? '<button class="btn secondary" data-act="calendar" data-title="' + esc(p.name + ' — ' + v.name) + '" data-date="' + p.dueDate + '" data-details="Échéance ' + esc(p.name) + '">📅 Ajouter à mon agenda</button>' : '') +
      '<div class="btn-row" style="margin:0"><button class="btn ghost" data-act="paper-edit" data-id="' + p.id + '">✏️ Modifier</button><button class="btn danger" data-act="paper-delete" data-id="' + p.id + '">🗑️ Retirer</button></div></div>';
    openSheet({ title: (p.icon || '📋') + ' ' + p.name, body, foot: p.dueDate ? '<button class="btn success" data-act="paper-renew" data-id="' + p.id + '">✅ C\'est fait / renouvelé</button>' : '' });
  }
  const PAPER_SUGGEST = [['Contrôle technique', '📋', 24], ['Assurance', '🛡️', 12], ['Vignette Crit\'Air', '🏷️', 0], ['Contre-visite', '🔁', 0], ['Carte grise', '🪪', 0]];
  function paperForm(opts) {
    if (opts.id) FORM = Object.assign({ _kind: 'paper' }, JSON.parse(JSON.stringify(getPaper(opts.id))));
    else {
      const v = getVehicle(opts.vehicleId);
      FORM = { _kind: 'paper', id: null, vehicleId: opts.vehicleId, key: '', name: '', icon: '📋', dueDate: '', renewMonths: null, notes: '', _type: v.type };
    }
    renderPaperForm();
  }
  function renderPaperForm() {
    const F = FORM;
    let body = '';
    if (!F.id) {
      body += '<div class="photos" style="margin-bottom:14px">' + PAPER_SUGGEST.map((s, i) => '<button class="tab ' + (F.name === s[0] ? 'active' : '') + '" style="flex:0 0 auto" data-act="pf-suggest" data-i="' + i + '">' + s[1] + ' ' + esc(s[0]) + '</button>').join('') + '</div>';
    }
    body += field('Nom *', textInput('name', F.name, 'placeholder="ex : Contrôle technique"')) +
      field('Date d\'échéance', dateInput('dueDate', F.dueDate)) +
      field('Se renouvelle tous les… (mois)', '<input class="input" inputmode="numeric" data-type="int" data-bind="renewMonths" value="' + esc(F.renewMonths || '') + '" placeholder="ex : 24">', 'Sert à proposer la prochaine date quand c\'est renouvelé.') +
      field('Notes', '<textarea class="input" data-bind="notes" placeholder="ex : n° de contrat, assureur…">' + esc(F.notes || '') + '</textarea>');
    openSheet({ title: F.id ? 'Modifier l\'échéance' : 'Nouvelle échéance', body, foot: '<button class="btn" data-act="paper-save">Enregistrer</button>' });
  }
  async function paperSave() {
    const F = FORM;
    if (!String(F.name || '').trim()) { toast('Donnez un nom'); return; }
    const p = { id: F.id || 'd_' + uid(), vehicleId: F.vehicleId, key: F.key || '', name: F.name.trim(), icon: F.icon || '📋', dueDate: F.dueDate || '', renewMonths: F.renewMonths || 0, notes: F.notes || '' };
    const idx = S.papers.findIndex(x => x.id === p.id);
    if (idx >= 0) S.papers[idx] = p; else S.papers.push(p);
    await save();
    await closeSheet();
    render();
    toast('Échéance enregistrée');
  }
  function paperRenewForm(id) {
    const p = getPaper(id);
    const base = p.dueDate && p.dueDate > today() ? p.dueDate : today();
    FORM = { _kind: 'renew', paperId: id, newDate: p.renewMonths ? C.addMonths(p.key === 'ct' ? today() : base, p.renewMonths) : '', cost: null, addHistory: true, by: 'garage', garage: '' };
    renderRenewForm();
  }
  function renderRenewForm() {
    const F = FORM, p = getPaper(F.paperId);
    let body = field('Prochaine échéance', dateInput('newDate', F.newDate), p.key === 'ct' ? 'Vérifiez la date limite inscrite sur le nouveau procès-verbal.' : '') +
      '<label class="check-item ' + (F.addHistory ? 'on' : '') + '" data-act="renew-hist"><span class="box">' + (F.addHistory ? '✓' : '') + '</span><span class="grow">Ajouter à l\'historique du véhicule</span></label>';
    if (F.addHistory) {
      body += field('Coût', '<div class="input-suffix"><input class="input" inputmode="decimal" data-type="float" data-bind="cost" value="' + esc(F.cost == null ? '' : String(F.cost).replace('.', ',')) + '" placeholder="0"><em>€</em></div>') +
        field('Où ?', textInput('garage', F.garage, 'placeholder="ex : Centre de contrôle Autosur"'));
    }
    openSheet({ title: 'Renouveler : ' + p.name, body, foot: '<button class="btn success" data-act="renew-save">✅ Enregistrer</button>' });
  }
  async function renewSave() {
    const F = FORM, p = getPaper(F.paperId), v = getVehicle(p.vehicleId);
    if (!F.newDate) { toast('Indiquez la prochaine échéance'); return; }
    p.dueDate = F.newDate;
    if (F.addHistory) {
      S.records.push({ id: 'r_' + uid(), vehicleId: v.id, date: today(), km: v.km, taskIds: [], taskNames: [], title: p.name, cost: F.cost, by: 'garage', garage: String(F.garage || '').trim(), notes: '', photoIds: [] });
    }
    await save();
    await closeSheet();
    render();
    toast('C\'est noté ✅');
  }

  // =====================================================================
  // Véhicule : modifier / supprimer
  // =====================================================================
  function vehicleForm(id) {
    const v = getVehicle(id);
    FORM = Object.assign({ _kind: 'vehicle' }, JSON.parse(JSON.stringify(v)), { photo: v.photoId ? { id: v.photoId } : null, removedPhoto: null });
    renderVehicleForm();
  }
  function renderVehicleForm() {
    const F = FORM;
    const body = field('Nom affiché *', textInput('name', F.name, 'maxlength="40"')) +
      '<div class="field"><span style="font-weight:700;display:block;margin-bottom:8px">Type</span><div class="segmented">' +
      '<button data-act="vf-type" data-type="voiture" class="' + (F.type === 'voiture' ? 'on' : '') + '">🚗 Voiture</button>' +
      '<button data-act="vf-type" data-type="moto" class="' + (F.type === 'moto' ? 'on' : '') + '">🏍️ Moto</button></div></div>' +
      '<div class="field-row">' + field('Marque', textInput('brand', F.brand)) + field('Modèle', textInput('model', F.model)) + '</div>' +
      '<div class="field-row">' + field('Année', '<input class="input" inputmode="numeric" data-type="int" data-bind="year" value="' + esc(F.year || '') + '" maxlength="4">') + field('Plaque', textInput('plate', F.plate, 'autocapitalize="characters"')) + '</div>' +
      field('Carburant', '<select class="input" data-bind="fuel"><option value="">—</option>' + FUELS.map(f => '<option ' + (F.fuel === f ? 'selected' : '') + '>' + f + '</option>').join('') + '</select>') +
      field('N° de série (VIN)', textInput('vin', F.vin, 'autocapitalize="characters" placeholder="Case E de la carte grise"')) +
      field('Notes', '<textarea class="input" data-bind="notes" placeholder="Type d\'huile, pression des pneus, références de pièces, taille des pneus…">' + esc(F.notes || '') + '</textarea>') +
      '<div class="field"><span style="font-weight:700">Photo</span>' + photosBlock(F.photo ? [F.photo] : [], 'vf-photo', 'vf-rm-photo', 'Photo') + '</div>';
    openSheet({ title: 'Modifier le véhicule', body, foot: '<button class="btn" data-act="vehicle-save">Enregistrer</button>', full: true });
  }
  async function vehicleSave() {
    const F = FORM, v = getVehicle(F.id);
    if (!String(F.name || '').trim()) { toast('Donnez un nom au véhicule'); return; }
    ['name', 'brand', 'model', 'plate', 'vin'].forEach(k => { v[k] = String(F[k] || '').trim(); });
    v.plate = v.plate.toUpperCase();
    v.vin = v.vin.toUpperCase();
    v.type = F.type; v.year = F.year || null; v.fuel = F.fuel || ''; v.notes = F.notes || '';
    if (F.removedPhoto) await delPhoto(F.removedPhoto);
    if (F.photo && F.photo.data) v.photoId = await putPhoto(F.photo.data);
    else if (!F.photo) v.photoId = null;
    await save();
    await closeSheet();
    render();
    toast('Véhicule mis à jour');
  }
  async function vehicleDelete(id) {
    const v = getVehicle(id);
    const n = vRecords(id).length;
    const ok = await confirmBox('Supprimer <b>' + esc(v.name) + '</b> et tout son historique (' + plural(n, 'intervention') + ') ? Cette action est définitive.<br><br>Astuce : faites une sauvegarde avant.', { ok: 'Supprimer', danger: true, title: 'Supprimer le véhicule' });
    if (!ok) return;
    const photoIds = [v.photoId].concat(...vRecords(id).map(r => r.photoIds || [])).filter(Boolean);
    for (const pid of photoIds) await delPhoto(pid);
    S.vehicles = S.vehicles.filter(x => x.id !== id);
    S.tasks = S.tasks.filter(x => x.vehicleId !== id);
    S.papers = S.papers.filter(x => x.vehicleId !== id);
    S.records = S.records.filter(x => x.vehicleId !== id);
    await save();
    location.hash = '#/';
    toast('Véhicule supprimé');
  }

  // =====================================================================
  // Sauvegarde, restauration, exports
  // =====================================================================
  async function buildBackup() {
    const photos = {};
    const keys = await DB.keys('photos');
    for (const k of keys) photos[k] = await DB.get('photos', k);
    return { app: 'mon-garage', format: 1, version: APP_VERSION, exportedAt: new Date().toISOString(), state: S, photos };
  }
  async function doBackup(share) {
    const data = await buildBackup();
    const json = JSON.stringify(data);
    const name = 'mon-garage-sauvegarde-' + today();
    if (share) {
      let file = new File([json], name + '.json', { type: 'application/json' });
      if (!(navigator.canShare && navigator.canShare({ files: [file] }))) file = new File([json], name + '.txt', { type: 'text/plain' });
      try {
        await navigator.share({ files: [file], title: 'Sauvegarde Mon Garage', text: 'Sauvegarde Mon Garage du ' + fmtDate(today()) });
      } catch (e) {
        if (e && e.name === 'AbortError') return;
        downloadBlob(new Blob([json], { type: 'application/json' }), name + '.json');
      }
    } else {
      downloadBlob(new Blob([json], { type: 'application/json' }), name + '.json');
    }
    S.settings.lastBackup = today();
    await save();
    render();
    toast(share ? 'Sauvegarde envoyée ✅' : 'Sauvegarde téléchargée ✅ (dossier Téléchargements)');
  }
  async function doRestore() {
    const files = await pickFile('.json,.txt,application/json,text/plain');
    const f = files[0];
    if (!f) return;
    let data;
    try { data = JSON.parse(await f.text()); } catch (e) { toast('Fichier illisible'); return; }
    if (!data || data.app !== 'mon-garage' || !data.state) { toast('Ce fichier n\'est pas une sauvegarde Mon Garage'); return; }
    const n = (data.state.vehicles || []).length;
    const msg = 'Remplacer toutes les données actuelles par la sauvegarde du <b>' + fmtDate((data.exportedAt || '').slice(0, 10)) + '</b> (' + plural(n, 'véhicule') + ') ?' +
      (S.vehicles.length ? '<br><br>Les ' + plural(S.vehicles.length, 'véhicule') + ' actuellement dans l\'appli seront remplacés.' : '');
    const ok = await confirmBox(msg, { ok: 'Restaurer', danger: S.vehicles.length > 0, title: 'Restaurer une sauvegarde' });
    if (!ok) return;
    await DB.clear('photos');
    photoCache.clear();
    for (const k of Object.keys(data.photos || {})) await DB.put('photos', k, data.photos[k]);
    S = migrate(data.state);
    await save();
    if (location.hash !== '#/' && location.hash !== '') location.hash = '#/'; else render();
    toast('Sauvegarde restaurée ✅');
  }
  function exportCSV() {
    if (!S.records.length) { toast('Aucune intervention à exporter'); return; }
    const rows = [['Date', 'Véhicule', 'Plaque', 'Kilométrage', 'Opérations', 'Fait par', 'Garage', 'Coût (€)', 'Notes']];
    S.records.slice().sort((a, b) => (a.date || '').localeCompare(b.date || '')).forEach(r => {
      const v = getVehicle(r.vehicleId) || {};
      rows.push([fmtDate(r.date), v.name, v.plate, r.km == null ? '' : r.km, recordTitle(r), r.by === 'garage' ? 'Garage' : 'Moi', r.garage, r.cost == null ? '' : String(r.cost).replace('.', ','), r.notes]);
    });
    const csv = '\ufeff' + rows.map(row => row.map(c => {
      const s = String(c == null ? '' : c);
      return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }).join(';')).join('\r\n');
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'mon-garage-historique-' + today() + '.csv');
    toast('Fichier Excel (CSV) téléchargé');
  }
  function icsEsc(s) { return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n'); }
  function exportICS() {
    const ev = [];
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    S.vehicles.forEach(v => {
      vTasks(v.id).forEach(t => {
        const st = C.taskStatus(t, v, S.records);
        if (st.level === 'unknown') return;
        const d = st.level === 'late' ? today() : [st.nextDate, st.estDate].filter(Boolean).sort()[0];
        if (d) ev.push({ uid: t.id, date: d, title: t.name + ' — ' + v.name, desc: taskStatusText(st) });
      });
      vPapers(v.id).forEach(p => { if (p.dueDate) ev.push({ uid: p.id, date: p.dueDate, title: p.name + ' — ' + v.name, desc: 'Échéance ' + p.name }); });
    });
    if (!ev.length) { toast('Aucune échéance datée à exporter'); return; }
    let ics = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Mon Garage//FR\r\nCALSCALE:GREGORIAN\r\n';
    ev.forEach(e => {
      const d = e.date.replace(/-/g, ''), d2 = C.addDays(e.date, 1).replace(/-/g, '');
      ics += 'BEGIN:VEVENT\r\nUID:' + e.uid + '-' + d + '@mon-garage\r\nDTSTAMP:' + stamp + '\r\nDTSTART;VALUE=DATE:' + d + '\r\nDTEND;VALUE=DATE:' + d2 +
        '\r\nSUMMARY:' + icsEsc('🚗 ' + e.title) + '\r\nDESCRIPTION:' + icsEsc(e.desc) +
        '\r\nBEGIN:VALARM\r\nTRIGGER:-P7D\r\nACTION:DISPLAY\r\nDESCRIPTION:' + icsEsc(e.title) + '\r\nEND:VALARM\r\nEND:VEVENT\r\n';
    });
    ics += 'END:VCALENDAR\r\n';
    downloadBlob(new Blob([ics], { type: 'text/calendar' }), 'mon-garage-echeances-' + today() + '.ics');
    toast(ev.length + ' échéances exportées');
  }
  function openCalendar(title, iso, details) {
    const d = iso.replace(/-/g, ''), e = C.addDays(iso, 1).replace(/-/g, '');
    const url = 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent('🚗 ' + title) + '&dates=' + d + '/' + e + '&details=' + encodeURIComponent((details || '') + '\n\n(Mon Garage)');
    window.open(url, '_blank');
  }

  // =====================================================================
  // Notifications, installation, mises à jour
  // =====================================================================
  function swReady() {
    if (!('serviceWorker' in navigator)) return Promise.resolve(null);
    return Promise.race([navigator.serviceWorker.ready, new Promise(r => setTimeout(() => r(null), 3000))]);
  }
  async function registerPeriodic() {
    try {
      const reg = await swReady();
      if (reg && 'periodicSync' in reg) {
        const st = await navigator.permissions.query({ name: 'periodic-background-sync' });
        if (st.state === 'granted') { await reg.periodicSync.register('garage-check', { minInterval: 12 * 3600 * 1000 }); return true; }
      }
    } catch (e) { /* non disponible */ }
    return false;
  }
  async function enableNotif() {
    if (!('Notification' in window)) { toast('Notifications non disponibles ici'); return; }
    const p = await Notification.requestPermission();
    if (p !== 'granted') { toast('Notifications refusées — à autoriser dans les réglages Android'); render(); return; }
    S.settings.notifications = true;
    await save();
    await registerPeriodic();
    const reg = await swReady();
    try { if (reg) reg.showNotification('Mon Garage', { body: 'Les rappels sont activés ✅', icon: 'icons/icon-192.png' }); } catch (e) { /* rien */ }
    render();
  }
  async function disableNotif() {
    S.settings.notifications = false;
    await save();
    try { const reg = await swReady(); if (reg && reg.periodicSync) await reg.periodicSync.unregister('garage-check'); } catch (e) { /* rien */ }
    render();
  }

  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; if (route().name === 'home') render(); });
  window.addEventListener('appinstalled', () => { deferredInstall = null; render(); });

  function registerSW() {
    if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
    navigator.serviceWorker.register('sw.js').then(reg => {
      if (reg.waiting && navigator.serviceWorker.controller) { waitingWorker = reg.waiting; render(); }
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) { waitingWorker = nw; if (route().name === 'home') render(); }
        });
      });
      setInterval(() => reg.update().catch(() => {}), 3600 * 1000);
      if (S.settings.notifications) registerPeriodic();
    }).catch(() => { /* hors ligne non disponible */ });
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloaded) return; reloaded = true; location.reload(); });
  }

  // =====================================================================
  // Actions (boutons)
  // =====================================================================
  async function addPhotosTo(list, max, single) {
    const files = await pickFile('image/*', !single);
    for (const f of files) {
      try {
        const data = await compressImage(f, max, 0.72);
        if (single) list.length = 0;
        list.push({ data });
      } catch (e) { toast('Impossible de lire cette image'); }
    }
  }

  const ACT = {
    'go': d => { location.hash = d.href; },
    'add-vehicle': () => startWizard(),
    'tab': d => { history.replaceState(history.state, '', '#/v/' + d.id + '/' + d.tab); render(); },
    'close-sheet': () => closeSheet(),
    'view-photo': (d, el) => { if (el.src) viewPhoto(el.src); },

    // Assistant
    'wiz-type': d => {
      if (FORM.type !== d.type) {
        FORM.type = d.type;
        FORM.tasks = C.PRESETS[d.type].map(p => Object.assign({}, p, { baseDate: '', baseKm: null }));
        FORM.papers = C.PAPER_PRESETS[d.type].map(p => Object.assign({}, p, { on: true, dueDate: '' }));
        FORM.fuelApplied = null;
      }
      FORM.step = 2;
      renderWizard();
    },
    'wiz-next': () => wizardNext(),
    'wiz-prev': () => { FORM.step = Math.max(1, FORM.step - 1); renderWizard(); },
    'wiz-toggle-task': d => { const t = FORM.tasks[d.i]; t.on = !t.on; renderWizard(); },
    'wiz-toggle-paper': d => { const p = FORM.papers[d.i]; p.on = !p.on; renderWizard(); },
    'wiz-photo': async () => { const l = []; await addPhotosTo(l, 900, true); if (l.length) { FORM.photo = l[0]; renderWizard(); } },
    'wiz-rm-photo': () => { FORM.photo = null; renderWizard(); },

    // Kilométrage
    'update-km': d => kmSheet(d.id),
    'km-save': () => kmSave(),

    // Interventions
    'add-record': d => recordForm({ vehicleId: d.vid }),
    'open-record': async d => { if (sheetOpen) { openSheet._lastTitle = null; } recordSheet(d.id); },
    'rf-toggle': d => { const a = FORM.taskIds, i = a.indexOf(d.id); if (i >= 0) a.splice(i, 1); else a.push(d.id); renderRecordForm(); },
    'rf-by': d => { FORM.by = d.by; renderRecordForm(); },
    'rf-add-photo': async () => { await addPhotosTo(FORM.photos, 1600, false); renderRecordForm(); },
    'rf-rm-photo': d => { const p = FORM.photos.splice(Number(d.i), 1)[0]; if (p && p.id) FORM.removed.push(p.id); renderRecordForm(); },
    'rf-save': () => recordSave(),
    'record-edit': d => recordForm({ recordId: d.id }),
    'record-delete': async d => {
      if (!await confirmBox('Supprimer cette intervention de l\'historique ?', { ok: 'Supprimer', danger: true, title: 'Supprimer' })) return;
      const r = getRecord(d.id);
      for (const pid of (r.photoIds || [])) await delPhoto(pid);
      S.records = S.records.filter(x => x.id !== d.id);
      await save();
      await closeSheet();
      render();
      toast('Intervention supprimée');
    },

    // Entretiens
    'open-task': d => taskSheet(d.id),
    'task-done': d => { const t = getTask(d.id); recordForm({ vehicleId: t.vehicleId, taskId: t.id }); },
    'task-edit': d => taskForm({ id: d.id }),
    'tf-icon': d => { FORM.icon = d.icon; renderTaskForm(); },
    'task-save': () => taskSave(),
    'task-delete': async d => {
      const t = getTask(d.id);
      if (!await confirmBox('Ne plus suivre <b>' + esc(t.name) + '</b> ? L\'historique déjà enregistré est conservé.', { ok: 'Retirer', danger: true, title: 'Retirer l\'entretien' })) return;
      S.tasks = S.tasks.filter(x => x.id !== d.id);
      await save();
      await closeSheet();
      render();
    },
    'add-task': d => addTaskChooser(d.vid),
    'add-task-preset': d => {
      const v = getVehicle(d.vid);
      const p = C.PRESETS[v.type].find(x => x.key === d.key);
      taskForm({ vehicleId: d.vid, preset: { key: p.key, name: p.name, icon: p.icon, intervalKm: p.km || null, intervalMonths: p.months || null } });
    },
    'add-task-custom': d => taskForm({ vehicleId: d.vid }),

    // Papiers
    'open-paper': d => paperSheet(d.id),
    'paper-add': d => paperForm({ vehicleId: d.vid }),
    'pf-suggest': d => {
      const s = PAPER_SUGGEST[d.i];
      FORM.name = s[0]; FORM.icon = s[1];
      FORM.key = s[0] === 'Contrôle technique' ? 'ct' : s[0] === 'Assurance' ? 'assurance' : '';
      FORM.renewMonths = s[0] === 'Contrôle technique' ? (FORM._type === 'moto' ? 36 : 24) : (s[2] || null);
      renderPaperForm();
    },
    'paper-edit': d => paperForm({ id: d.id }),
    'paper-save': () => paperSave(),
    'paper-delete': async d => {
      const p = getPaper(d.id);
      if (!await confirmBox('Ne plus suivre <b>' + esc(p.name) + '</b> ?', { ok: 'Retirer', danger: true, title: 'Retirer l\'échéance' })) return;
      S.papers = S.papers.filter(x => x.id !== d.id);
      await save();
      await closeSheet();
      render();
    },
    'paper-renew': d => paperRenewForm(d.id),
    'renew-hist': () => { FORM.addHistory = !FORM.addHistory; renderRenewForm(); },
    'renew-save': () => renewSave(),
    'calendar': d => openCalendar(d.title, d.date, d.details),

    // Véhicule
    'vehicle-edit': d => vehicleForm(d.id),
    'vf-type': d => { FORM.type = d.type; renderVehicleForm(); },
    'vf-photo': async () => { const l = []; await addPhotosTo(l, 900, true); if (l.length) { if (FORM.photo && FORM.photo.id) FORM.removedPhoto = FORM.photo.id; FORM.photo = l[0]; renderVehicleForm(); } },
    'vf-rm-photo': () => { if (FORM.photo && FORM.photo.id) FORM.removedPhoto = FORM.photo.id; FORM.photo = null; renderVehicleForm(); },
    'vehicle-save': () => vehicleSave(),
    'vehicle-delete': d => vehicleDelete(d.id),
    'do-print': () => window.print(),

    // Dépenses
    'stats-year': d => { statsYear = d.y; render(); },

    // Sauvegarde
    'backup': () => doBackup(false),
    'share-backup': () => doBackup(true),
    'restore': () => doRestore(),
    'export-csv': () => exportCSV(),
    'export-ics': () => exportICS(),
    'toggle-backup-reminder': async () => { S.settings.backupReminder = !S.settings.backupReminder; await save(); render(); },
    'notif-enable': () => enableNotif(),
    'notif-disable': () => disableNotif(),
    'install': async () => { if (!deferredInstall) return; deferredInstall.prompt(); try { await deferredInstall.userChoice; } catch (e) { /* rien */ } deferredInstall = null; render(); },
    'apply-update': () => { if (waitingWorker) waitingWorker.postMessage('SKIP_WAITING'); },
    'wipe': async () => {
      if (!await confirmBox('Effacer <b>toutes</b> les données (véhicules, historique, photos) de ce téléphone ?', { ok: 'Continuer', danger: true, title: 'Tout effacer' })) return;
      if (!await confirmBox('Dernière confirmation : sans sauvegarde, rien ne pourra être récupéré.', { ok: 'Tout effacer', danger: true, title: 'Vraiment ?' })) return;
      await DB.clear('photos');
      photoCache.clear();
      S = EMPTY();
      await save();
      location.hash = '#/';
      render();
      toast('Toutes les données ont été effacées');
    }
  };

  document.addEventListener('click', async e => {
    const ov = e.target.closest('[data-overlay]');
    if (ov && e.target === ov) { closeSheet(); return; }
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const fn = ACT[el.dataset.act];
    if (!fn) return;
    e.preventDefault();
    try { await fn(el.dataset, el, e); } catch (err) { console.error(err); toast('Erreur : ' + (err && err.message ? err.message : err)); }
  });

  function onBind(e) {
    const el = e.target;
    if (!el || !el.dataset || !el.dataset.bind || !FORM) return;
    let v = el.value;
    if (el.dataset.type === 'int') v = toInt(v);
    else if (el.dataset.type === 'float') v = toFloat(v);
    const ks = el.dataset.bind.split('.');
    let o = FORM;
    for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]];
    o[ks[ks.length - 1]] = v;
    el.classList.remove('invalid');
  }
  document.addEventListener('input', onBind);
  document.addEventListener('change', onBind);
  // Affiche les milliers joliment quand on quitte un champ km
  document.addEventListener('focusout', e => {
    const el = e.target;
    if (el && el.dataset && el.dataset.type === 'int' && el.dataset.bind && el.dataset.bind !== 'year' && !/intervalMonths|renewMonths/.test(el.dataset.bind)) {
      const n = toInt(el.value);
      if (n != null) el.value = numVal(n);
    }
  });

  $('#backBtn').addEventListener('click', () => { location.hash = $('#backBtn').dataset.href || '#/'; });

  // =====================================================================
  // Démarrage
  // =====================================================================
  async function init() {
    try {
      await DB.open();
      await load();
    } catch (e) {
      $('#view').innerHTML = '<div class="card"><b>Impossible d\'ouvrir le stockage.</b><p class="muted">Vérifiez que vous n\'êtes pas en navigation privée, puis rouvrez l\'appli.</p></div>';
      return;
    }
    render();
    registerSW();
  }
  init();
})();

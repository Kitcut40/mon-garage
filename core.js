/* Mon Garage — logique commune (appli + service worker)
   Calculs d'échéances, préréglages d'entretien, utilitaires de dates. */
(function (root) {
  'use strict';

  // ---------- Préréglages d'entretien (valeurs indicatives, modifiables) ----------
  // km = intervalle en kilomètres (0 = pas de limite km)
  // months = intervalle en mois (0 = pas de limite de temps)
  const PRESETS = {
    voiture: [
      { key: 'vidange', name: 'Vidange + filtre à huile', icon: '🛢️', km: 15000, months: 12, on: true },
      { key: 'filtre_air', name: 'Filtre à air', icon: '🌬️', km: 30000, months: 24, on: true },
      { key: 'filtre_habitacle', name: "Filtre d'habitacle (pollen)", icon: '🍃', km: 15000, months: 12, on: true },
      { key: 'filtre_carbu', name: 'Filtre à carburant / gasoil', icon: '⛽', km: 60000, months: 48, on: false },
      { key: 'distribution', name: 'Courroie de distribution + pompe à eau', icon: '⚙️', km: 120000, months: 72, on: true },
      { key: 'accessoires', name: "Courroie d'accessoires", icon: '🔗', km: 120000, months: 72, on: false },
      { key: 'bougies', name: 'Bougies (moteur essence)', icon: '⚡', km: 60000, months: 48, on: false },
      { key: 'liquide_frein', name: 'Liquide de frein', icon: '💧', km: 0, months: 24, on: true },
      { key: 'refroidissement', name: 'Liquide de refroidissement', icon: '🌡️', km: 0, months: 48, on: true },
      { key: 'freins', name: 'Freins (plaquettes / disques) – contrôle', icon: '🛑', km: 20000, months: 12, on: true },
      { key: 'pneus', name: 'Pneus – pression et usure', icon: '🛞', km: 0, months: 3, on: true },
      { key: 'geometrie', name: 'Parallélisme / géométrie', icon: '📐', km: 30000, months: 24, on: false },
      { key: 'clim', name: 'Climatisation – entretien', icon: '❄️', km: 0, months: 24, on: false },
      { key: 'batterie', name: 'Batterie – contrôle', icon: '🔋', km: 0, months: 24, on: false },
      { key: 'essuie', name: 'Essuie-glaces', icon: '🧽', km: 0, months: 12, on: false }
    ],
    moto: [
      { key: 'vidange', name: 'Vidange + filtre à huile', icon: '🛢️', km: 6000, months: 12, on: true },
      { key: 'chaine_graissage', name: 'Chaîne – graissage', icon: '🔗', km: 600, months: 0, on: true },
      { key: 'chaine_tension', name: 'Chaîne – tension', icon: '🔧', km: 1000, months: 0, on: true },
      { key: 'kit_chaine', name: 'Kit chaîne – contrôle usure', icon: '⛓️', km: 10000, months: 12, on: true },
      { key: 'filtre_air', name: 'Filtre à air', icon: '🌬️', km: 12000, months: 24, on: true },
      { key: 'bougies', name: 'Bougie(s)', icon: '⚡', km: 12000, months: 24, on: true },
      { key: 'soupapes', name: 'Jeu aux soupapes', icon: '⚙️', km: 12000, months: 24, on: false },
      { key: 'liquide_frein', name: 'Liquide de frein', icon: '💧', km: 0, months: 24, on: true },
      { key: 'refroidissement', name: 'Liquide de refroidissement', icon: '🌡️', km: 0, months: 24, on: false },
      { key: 'freins', name: 'Freins (plaquettes) – contrôle', icon: '🛑', km: 6000, months: 12, on: true },
      { key: 'pneus', name: 'Pneus – pression et usure', icon: '🛞', km: 0, months: 1, on: true },
      { key: 'cables', name: 'Câbles et commandes – graissage', icon: '🪛', km: 6000, months: 12, on: false },
      { key: 'fourche', name: 'Huile de fourche', icon: '🏍️', km: 20000, months: 24, on: false },
      { key: 'batterie', name: 'Batterie – contrôle / charge', icon: '🔋', km: 0, months: 12, on: true }
    ]
  };

  // Papiers et échéances à date fixe
  const PAPER_PRESETS = {
    voiture: [
      { key: 'ct', name: 'Contrôle technique', icon: '📋', renewMonths: 24 },
      { key: 'assurance', name: 'Assurance', icon: '🛡️', renewMonths: 12 }
    ],
    moto: [
      { key: 'ct', name: 'Contrôle technique', icon: '📋', renewMonths: 36 },
      { key: 'assurance', name: 'Assurance', icon: '🛡️', renewMonths: 12 }
    ]
  };

  // ---------- Dates ----------
  function pad(n) { return String(n).padStart(2, '0'); }
  function todayISO() {
    const d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function parseISO(iso) {
    if (!iso) return null;
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d, 12, 0, 0);
  }
  function toISO(date) {
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }
  function addMonths(iso, n) {
    const d = parseISO(iso);
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + n);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, last));
    return toISO(d);
  }
  function addDays(iso, n) {
    const d = parseISO(iso);
    d.setDate(d.getDate() + Math.round(n));
    return toISO(d);
  }
  function daysBetween(fromISO, toISO_) {
    return Math.round((parseISO(toISO_) - parseISO(fromISO)) / 86400000);
  }

  // ---------- Kilométrage ----------
  // Moyenne de km par jour, estimée à partir de l'historique des relevés
  function kmPerDay(vehicle, records) {
    const pts = [];
    (vehicle.kmLog || []).forEach(p => { if (p.date && p.km != null) pts.push(p); });
    (records || []).forEach(r => {
      if (r.vehicleId === vehicle.id && r.date && r.km != null && r.km !== '') pts.push({ date: r.date, km: Number(r.km) });
    });
    if (pts.length < 2) return 0;
    pts.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.km - b.km);
    const first = pts[0], last = pts[pts.length - 1];
    const days = daysBetween(first.date, last.date);
    if (days < 30) return 0;
    const rate = (last.km - first.km) / days;
    return rate > 0 ? rate : 0;
  }

  // ---------- Statuts ----------
  const LEVEL_RANK = { late: 0, soon: 1, unknown: 2, ok: 3 };

  // Dernière fois qu'un entretien a été fait (historique, sinon valeur de départ)
  function lastDone(task, records) {
    let best = null;
    (records || []).forEach(r => {
      if (!r.taskIds || r.taskIds.indexOf(task.id) === -1) return;
      if (!best || r.date > best.date || (r.date === best.date && Number(r.km || 0) > Number(best.km || 0))) best = r;
    });
    if (best) {
      return { date: best.date || null, km: (best.km === '' || best.km == null) ? null : Number(best.km), recordId: best.id };
    }
    const hasKm = task.baseKm !== '' && task.baseKm != null;
    if (task.baseDate || hasKm) return { date: task.baseDate || null, km: hasKm ? Number(task.baseKm) : null, recordId: null };
    return null;
  }

  function taskStatus(task, vehicle, records, today) {
    today = today || todayISO();
    const recs = (records || []).filter(r => r.vehicleId === vehicle.id);
    const last = lastDone(task, recs);
    const km = Number(vehicle.km || 0);
    const res = { level: 'unknown', last, kmLeft: null, daysLeft: null, nextKm: null, nextDate: null, estDate: null };
    if (!last) { res.reason = 'never'; return res; }

    const iKm = Number(task.intervalKm || 0), iM = Number(task.intervalMonths || 0);
    if (iKm > 0 && last.km != null) { res.nextKm = last.km + iKm; res.kmLeft = res.nextKm - km; }
    if (iM > 0 && last.date) { res.nextDate = addMonths(last.date, iM); res.daysLeft = daysBetween(today, res.nextDate); }

    if (res.kmLeft == null && res.daysLeft == null) {
      res.reason = (iKm > 0 && last.km == null) ? 'missingKm' : (iM > 0 && !last.date) ? 'missingDate' : 'noInterval';
      res.level = res.reason === 'noInterval' ? 'ok' : 'unknown';
      return res;
    }

    // Estimation de la date pour les échéances en km
    if (res.kmLeft != null && res.kmLeft > 0) {
      const rate = kmPerDay(vehicle, recs);
      if (rate > 0) res.estDate = addDays(today, res.kmLeft / rate);
    }

    const soonKm = Math.max(vehicle.type === 'moto' ? 300 : 1000, iKm * 0.1);
    const late = (res.kmLeft != null && res.kmLeft <= 0) || (res.daysLeft != null && res.daysLeft < 0);
    const soon = (res.kmLeft != null && res.kmLeft <= soonKm) || (res.daysLeft != null && res.daysLeft <= 30);
    res.level = late ? 'late' : soon ? 'soon' : 'ok';
    return res;
  }

  function paperStatus(paper, today) {
    today = today || todayISO();
    if (!paper.dueDate) return { level: 'unknown', daysLeft: null };
    const daysLeft = daysBetween(today, paper.dueDate);
    return { level: daysLeft < 0 ? 'late' : daysLeft <= 30 ? 'soon' : 'ok', daysLeft };
  }

  function vehicleStatus(vehicle, state, today) {
    let worst = 'ok', late = 0, soon = 0, unknown = 0;
    const consider = lvl => {
      if (lvl === 'late') late++; else if (lvl === 'soon') soon++; else if (lvl === 'unknown') unknown++;
      if (LEVEL_RANK[lvl] < LEVEL_RANK[worst]) worst = lvl;
    };
    state.tasks.filter(t => t.vehicleId === vehicle.id).forEach(t => consider(taskStatus(t, vehicle, state.records, today).level));
    state.papers.filter(p => p.vehicleId === vehicle.id).forEach(p => consider(paperStatus(p, today).level));
    return { level: worst, late, soon, unknown };
  }

  // Tout ce qui demande de l'attention, sur tous les véhicules
  function attentionItems(state, today) {
    const items = [];
    state.vehicles.forEach(v => {
      state.tasks.filter(t => t.vehicleId === v.id).forEach(t => {
        const st = taskStatus(t, v, state.records, today);
        if (st.level !== 'ok') items.push({ kind: 'task', vehicle: v, item: t, st });
      });
      state.papers.filter(p => p.vehicleId === v.id).forEach(p => {
        const st = paperStatus(p, today);
        if (st.level !== 'ok') items.push({ kind: 'paper', vehicle: v, item: p, st });
      });
    });
    items.sort((a, b) => {
      const r = LEVEL_RANK[a.st.level] - LEVEL_RANK[b.st.level];
      if (r) return r;
      const da = a.st.daysLeft != null ? a.st.daysLeft : 99999, db = b.st.daysLeft != null ? b.st.daysLeft : 99999;
      return da - db;
    });
    return items;
  }

  root.GarageCore = {
    PRESETS, PAPER_PRESETS, LEVEL_RANK,
    todayISO, parseISO, toISO, addMonths, addDays, daysBetween,
    kmPerDay, lastDone, taskStatus, paperStatus, vehicleStatus, attentionItems
  };
})(typeof self !== 'undefined' ? self : this);

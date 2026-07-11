
const state = {
  cases: [],
  dbEntries: [],
  currentCaseId: null,
  currentCase: null,
  currentView: 'dashboard',

  // Board state
  currentTool: 'select',
  zoom: 1,
  panX: 0,
  panY: 0,

  // Interaction state
  drawing: null,
  dragging: null,
  resizing: null,
  rotating: null,

  // Sélection unifiée : {kind:'element'|'drawing', id} ou null
  selected: null,
  ctxTargetId: null,
  ctxTargetKind: null,

  // Undo/Redo
  undoStack: [],
  redoStack: [],

  // Post-it colors
  postitColorIndex: 0,
  postitColors: ['yellow','pink','blue','green','orange','purple'],

  // Image d'une fiche (suspect/témoin/indice) en attente
  pendingImageTarget: null,

  saveTimer: null,
  lastSaveTime: null,
};

const TEXT_COLORS = ['#f7e896','#ffffff','#cc2a2a','#4aba6a','#6a9ad4','#f39c12','#d4b4e8','#1a1a2e'];

// ===== INIT =====
document.addEventListener('DOMContentLoaded', () => {
  loadFromStorage();
  migrateData();
  updateDashboardStats();
  updateGangFilter();
  renderCasesList();
  renderDatabase();
  document.addEventListener('keydown', handleKeyDown);
  initBoard();
  initFormatBar();

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.context-menu')) hideContextMenu();
    if (!e.target.closest('.help-panel') && !e.target.closest('.help-bubble')) {
      document.getElementById('helpPanel')?.classList.remove('active');
    }
  });

  // Coller une image (Ctrl+V) directement sur le tableau
  document.addEventListener('paste', (e) => {
    if (state.currentView !== 'detail' || !state.currentCase) return;
    if (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT' || e.target.isContentEditable) return;
    const items = e.clipboardData?.items || [];
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) importImageFileToBoard(file);
        e.preventDefault();
        return;
      }
    }
  });

  console.log('[LSPD-CID] Application initialisée.');
});

/* ===================================================================
   MODIFICATIONS POUR SAUVEGARDE FIREBASE (TEMPS RÉEL)
=================================================================== */

// ===== STORAGE =====
// ===== STORAGE (Version avec logs de débogage) =====
function loadFromStorage() {
  console.log("Tentative de connexion à Firebase...");
  setTimeout(() => {
    if (!window.firebaseDb) {
      console.error("Erreur : Firebase n'est pas chargé. Vérifie ton index.html !");
      return;
    }

    const dbRef = window.firebaseRef(window.firebaseDb, 'lspd_system');
    console.log("Écoute de la base de données activée.");
    
    window.firebaseOnValue(dbRef, (snapshot) => {
      const data = snapshot.val();
      console.log("Données reçues de Firebase :", data);
      
      if (data) {
        state.cases = data.cases || [];
        state.dbEntries = data.dbEntries || [];
        
        migrateData();
        
        updateDashboardStats();
        updateGangFilter();
        if (state.currentView === 'cases') renderCasesList();
        if (state.currentView === 'database') renderDatabase();
        
        if (state.currentView === 'detail' && state.currentCaseId) {
          const updatedCase = state.cases.find(c => c.id === state.currentCaseId);
          if (updatedCase) {
            state.currentCase = updatedCase;
            renderBoard();
            renderSuspects();
            renderWitnesses();
            renderProofs();
            renderTimeline();
          }
        }
      }
    });
  }, 1000); // J'ai augmenté un peu le délai à 1 seconde pour être sûr que Firebase a le temps de se lancer
}

// ===== STORAGE (Version unique et finale pour Firebase) =====
function saveToStorage() {
  if (!window.firebaseDb) {
    console.error("Sauvegarde impossible : Firebase n'est pas connecté.");
    return;
  }
  
  try {
    console.log("Envoi des données vers Firebase...");
    window.firebaseSet(window.firebaseRef(window.firebaseDb, 'lspd_system'), {
      cases: state.cases || [],
      dbEntries: state.dbEntries || []
    })
    .then(() => {
      console.log("SUCCÈS : Données sauvegardées sur Firebase !");
      showSaveIndicator(); // Met à jour le petit texte "Sauvegardé" en haut à droite
    })
    .catch((error) => {
      console.error("ERREUR lors de la sauvegarde Firebase :", error);
      alert('Erreur de sauvegarde Firebase. Trop d\'images stockées ou problème de permission ?');
    });
  } catch(e) {
    console.error('[LSPD-CID] Erreur critique écriture Firebase:', e);
  }
}

// Migration des anciennes données vers le nouveau format
function migrateData() {
  state.cases.forEach(c => {
    // Ancien statut "Ouvert" -> "En cours"
    if (c.status === 'Ouvert' || !c.status) c.status = 'En cours';
    if (!c.elements) c.elements = [];
    if (!c.drawings) c.drawings = [];
    if (!c.suspects) c.suspects = [];
    if (!c.proofs) c.proofs = [];
    if (!c.timeline) c.timeline = [];
    if (!c.witnesses) c.witnesses = [];
    // Suspects : name -> lastName, uid
    c.suspects.forEach(s => {
      if (!s.uid) s.uid = genUid('sus');
      if (s.firstName === undefined) s.firstName = '';
      if (s.lastName === undefined) { s.lastName = s.name || ''; delete s.name; }
      if (s.alias === undefined) s.alias = '';
      if (s.description === undefined) s.description = '';
      if (s.danger === undefined) s.danger = 0; // 0 = inconnue
      if (s.photo === undefined) s.photo = '';
    });
    // Témoignages : name -> lastName, deposition -> testimony, contact -> role
    c.witnesses.forEach(w => {
      if (!w.uid) w.uid = genUid('wit');
      if (w.firstName === undefined) w.firstName = '';
      if (w.lastName === undefined) { w.lastName = w.name || ''; delete w.name; }
      if (w.role === undefined) { w.role = w.contact || ''; delete w.contact; }
      if (w.testimony === undefined) { w.testimony = w.deposition || ''; delete w.deposition; }
      if (w.fontSize === undefined) w.fontSize = 11;
      if (w.color === undefined) w.color = '#e8e6d9';
      if (w.photo === undefined) w.photo = '';
    });
    // Indices : image
    c.proofs.forEach(p => {
      if (!p.uid) p.uid = genUid('prf');
      if (p.photo === undefined) p.photo = '';
    });
  });
}

function genUid(prefix) {
  return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).substr(2, 6);
}

function scheduleSave() {
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(() => saveToStorage(), 600);
}

function showSaveIndicator() {
  const el = document.getElementById('saveIndicator');
  const txt = document.getElementById('saveText');
  if (!el || !txt) return;
  el.classList.remove('saved');
  el.classList.add('saving');
  txt.textContent = 'Sauvegarde...';
  setTimeout(() => {
    el.classList.remove('saving');
    el.classList.add('saved');
    state.lastSaveTime = new Date();
    txt.textContent = 'Sauvegardé ' + formatTime(state.lastSaveTime);
  }, 400);
}

function formatTime(d) {
  if (!d) return '';
  return d.getHours().toString().padStart(2,'0') + ':' +
         d.getMinutes().toString().padStart(2,'0');
}

// ===== NAVIGATION =====
function showView(view) {
  state.currentView = view;
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById('view-' + view)?.classList.add('active');
  document.querySelectorAll('.nav-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.view === view);
  });
  if (view === 'cases') renderCasesList();
  if (view === 'dashboard') updateDashboardStats();
  if (view === 'database') renderDatabase();
  if (view !== 'detail') hideFormatBar();
}

// ===== DASHBOARD =====
function updateDashboardStats() {
  const counts = { 'En cours': 0, 'Classé': 0, 'Cold case': 0 };
  const gangs = new Set();
  state.cases.forEach(c => {
    if (counts[c.status] !== undefined) counts[c.status]++;
    if (c.gang) gangs.add(c.gang);
  });
  const el = id => document.getElementById(id);
  if (el('stat-en-cours')) el('stat-en-cours').textContent = counts['En cours'];
  if (el('stat-classe')) el('stat-classe').textContent = counts['Classé'];
  if (el('stat-cold')) el('stat-cold').textContent = counts['Cold case'];
  if (el('stat-total')) el('stat-total').textContent = state.cases.length;
  if (el('stat-gangs')) el('stat-gangs').textContent = gangs.size;
}

function updateGangFilter() {
  const gangs = new Set();
  state.cases.forEach(c => { if (c.gang) gangs.add(c.gang); });
  state.dbEntries.forEach(d => { if (d.org) gangs.add(d.org); });
  const select = document.getElementById('filterGang');
  if (!select) return;
  const currentVal = select.value;
  select.innerHTML = '<option value="">Tous</option>';
  Array.from(gangs).sort().forEach(g => {
    select.innerHTML += `<option value="${escHtml(g)}">${escHtml(g)}</option>`;
  });
  select.value = currentVal;
}

// ===== CASES LIST =====
function displayCaseType(c) {
  if (c.type === 'Autre' && c.typeOther) return c.typeOther;
  return c.type || '';
}

function renderCasesList() {
  const container = document.getElementById('casesList');
  if (!container) return;

  const search = document.getElementById('searchInput')?.value?.toLowerCase() || '';
  const statusF = document.getElementById('filterStatus')?.value || '';
  const typeF = document.getElementById('filterType')?.value || '';
  const gangF = document.getElementById('filterGang')?.value || '';

  let filtered = state.cases.filter(c => {
    if (search && !c.name.toLowerCase().includes(search) && !c.number.toLowerCase().includes(search)) return false;
    if (statusF && c.status !== statusF) return false;
    if (typeF && c.type !== typeF) return false;
    if (gangF && c.gang !== gangF) return false;
    return true;
  }).sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
        <p>Aucun dossier trouvé</p>
        <p class="empty-sub">Créez une nouvelle enquête pour commencer</p>
        <button class="btn btn-primary" onclick="createNewCase()">Nouvelle enquête</button>
      </div>`;
    return;
  }

  container.innerHTML = filtered.map(c => {
    const statusKey = statusClass(c.status);
    const created = new Date(c.createdAt).toLocaleDateString('fr-FR', {day:'2-digit',month:'short',year:'numeric'});
    const updated = new Date(c.updatedAt).toLocaleDateString('fr-FR', {day:'2-digit',month:'short',year:'numeric'});
    return `
      <div class="case-card ${statusKey}" data-id="${c.id}" onclick="openCase('${c.id}')">
        <div class="case-number">${escHtml(c.number)}</div>
        <div class="case-info">
          <div class="case-name">${escHtml(c.name)}</div>
          <div class="case-meta">
            <span><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg> ${created}</span>
            <span>Modifié: ${updated}</span>
          </div>
          <div class="case-meta" style="margin-top:3px">
            ${displayCaseType(c) ? `<span class="case-type-badge">${escHtml(displayCaseType(c))}</span>` : ''}
            ${c.gang ? `<span class="case-gang-badge">${escHtml(c.gang)}</span>` : ''}
          </div>
        </div>
        <span class="case-status-badge ${statusKey}">${escHtml(c.status || 'En cours')}</span>
        <div class="case-actions" onclick="event.stopPropagation()">
          <button class="icon-btn" onclick="duplicateCase('${c.id}')" title="Dupliquer">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
          </button>
          <button class="icon-btn danger" onclick="deleteCase('${c.id}')" title="Supprimer">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
          </button>
        </div>
      </div>`;
  }).join('');
}

function statusClass(status) {
  return (status || 'En cours').toLowerCase().replace(' ', '-').replace('é','e');
}

function filterCases() { renderCasesList(); }

// ===== CASE CRUD =====
function generateCaseNumber() {
  const year = new Date().getFullYear();
  const count = state.cases.filter(c => c.number.includes(year.toString())).length + 1;
  return `LSPD-CID-${year}-${count.toString().padStart(4, '0')}`;
}

function createNewCase() {
  document.getElementById('modalCreateCase').classList.add('active');
  document.getElementById('newCaseName').value = '';
  document.getElementById('newCaseType').value = 'Trafic de drogue';
  document.getElementById('newCaseTypeOther').value = '';
  document.getElementById('newCaseTypeOther').style.display = 'none';
  document.getElementById('newCaseGang').value = '';
  setTimeout(() => document.getElementById('newCaseName')?.focus(), 100);
}

function confirmCreateCase() {
  const name = document.getElementById('newCaseName').value.trim() || 'Nouvelle enquête';
  const type = document.getElementById('newCaseType').value;
  const typeOther = document.getElementById('newCaseTypeOther').value.trim();
  const gang = document.getElementById('newCaseGang').value.trim();

  const newCase = {
    id: 'case_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
    number: generateCaseNumber(),
    name,
    type,
    typeOther: type === 'Autre' ? typeOther : '',
    gang,
    status: 'En cours',
    notes: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    elements: [],
    drawings: [],
    suspects: [],
    proofs: [],
    timeline: [],
    witnesses: [],
  };

  state.cases.unshift(newCase);
  saveToStorage();
  closeModal('modalCreateCase');
  updateDashboardStats();
  updateGangFilter();
  renderCasesList();
  openCase(newCase.id);
}

function openCase(id) {
  const c = state.cases.find(x => x.id === id);
  if (!c) return;
  state.currentCaseId = id;
  state.currentCase = c;
  state.zoom = 1;
  state.panX = 0;
  state.panY = 0;
  state.undoStack = [];
  state.redoStack = [];
  state.selected = null;

  showView('detail');

  document.getElementById('breadcrumbName').textContent = c.number + ' — ' + c.name;
  document.getElementById('caseName').value = c.name || '';
  document.getElementById('caseType').value = c.type || 'Trafic de drogue';
  const otherInput = document.getElementById('caseTypeOther');
  otherInput.value = c.typeOther || '';
  otherInput.style.display = (c.type === 'Autre') ? 'block' : 'none';
  document.getElementById('caseGang').value = c.gang || '';
  document.getElementById('caseNotes').value = c.notes || '';

  document.querySelectorAll('.status-option').forEach(btn => {
    btn.classList.toggle('active', btn.textContent.trim() === (c.status || 'En cours'));
  });

  renderBoard();
  renderSuspects();
  renderProofs();
  renderTimeline();
  renderWitnesses();
  updateZoomDisplay();
  hideFormatBar();
}

function onCaseTypeChange() {
  const sel = document.getElementById('caseType');
  const other = document.getElementById('caseTypeOther');
  other.style.display = sel.value === 'Autre' ? 'block' : 'none';
  saveCurrentCase();
}

function saveCurrentCase() {
  if (!state.currentCase) return;
  const c = state.currentCase;
  c.name = document.getElementById('caseName').value;
  c.type = document.getElementById('caseType').value;
  c.typeOther = c.type === 'Autre' ? document.getElementById('caseTypeOther').value : '';
  c.gang = document.getElementById('caseGang').value;
  c.notes = document.getElementById('caseNotes').value;
  c.updatedAt = new Date().toISOString();
  document.getElementById('breadcrumbName').textContent = c.number + ' — ' + c.name;
  scheduleSave();
}

function setCaseStatus(status) {
  if (!state.currentCase) return;
  state.currentCase.status = status;
  document.querySelectorAll('.status-option').forEach(btn => {
    btn.classList.toggle('active', btn.textContent.trim() === status);
  });
  scheduleSave();
}

function duplicateCase(id) {
  const src = state.cases.find(c => c.id === id);
  if (!src) return;
  const copy = JSON.parse(JSON.stringify(src));
  copy.id = 'case_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
  copy.number = generateCaseNumber();
  copy.name = copy.name + ' (copie)';
  copy.status = 'En cours';
  copy.createdAt = new Date().toISOString();
  copy.updatedAt = new Date().toISOString();
  copy.elements.forEach(e => e.id = e.id + '_copy');
  copy.drawings.forEach(d => d.id = d.id + '_copy');
  state.cases.unshift(copy);
  saveToStorage();
  updateDashboardStats();
  updateGangFilter();
  renderCasesList();
}

function deleteCase(id) {
  const c = state.cases.find(x => x.id === id);
  if (!c) return;
  showConfirm(`Supprimer le dossier <strong>${escHtml(c.number)}</strong> ?<br><br>Cette action est irréversible.`, () => {
    state.cases = state.cases.filter(x => x.id !== id);
    if (state.currentCaseId === id) {
      state.currentCaseId = null;
      state.currentCase = null;
      showView('cases');
    }
    saveToStorage();
    updateDashboardStats();
    updateGangFilter();
    renderCasesList();
  });
}

// ===================================================================
// SUSPECTS — Prénom, Nom, Alias, Description, Dangerosité (+ Inconnue),
//            Carte d'identité (image), Fiche -> tableau, Voir le profil
// ===================================================================
function renderSuspects() {
  const container = document.getElementById('suspectsList');
  if (!container || !state.currentCase) return;
  const suspects = state.currentCase.suspects || [];
  if (suspects.length === 0) {
    container.innerHTML = '<div class="list-empty">Aucun suspect enregistré</div>';
    return;
  }
  container.innerHTML = suspects.map((s, i) => `
    <div class="list-item">
      <div class="list-item-num">${i + 1}</div>
      <div class="list-item-body">
        <div class="list-item-fields">
          <input class="list-item-field" value="${escHtml(s.firstName)}" placeholder="Prénom..."
            onchange="updateSuspect(${i},'firstName',this.value)">
          <input class="list-item-field" value="${escHtml(s.lastName)}" placeholder="Nom..."
            onchange="updateSuspect(${i},'lastName',this.value)">
        </div>
        <input class="list-item-field" value="${escHtml(s.alias)}" placeholder="Alias / Surnom..."
          onchange="updateSuspect(${i},'alias',this.value)">
        <textarea class="list-item-field" rows="2" placeholder="Description..."
          onchange="updateSuspect(${i},'description',this.value)">${escHtml(s.description)}</textarea>
        <div class="dangerosity-bar">
          <span style="font-size:9px;color:var(--text-muted);min-width:70px">Dangerosité</span>
          <select class="list-item-field" style="flex:1" onchange="updateSuspect(${i},'danger',parseInt(this.value))">
            <option value="0" ${!s.danger ? 'selected':''}>Inconnue</option>
            <option value="1" ${s.danger===1?'selected':''}>1 — Faible</option>
            <option value="2" ${s.danger===2?'selected':''}>2 — Modérée</option>
            <option value="3" ${s.danger===3?'selected':''}>3 — Élevée</option>
            <option value="4" ${s.danger===4?'selected':''}>4 — Forte</option>
            <option value="5" ${s.danger===5?'selected':''}>5 — Extrême</option>
          </select>
        </div>
        <div class="card-photo-row">
          ${s.photo
            ? `<img class="card-photo-thumb" src="${s.photo}" alt="Carte d'identité" onclick="openProfile('suspect','${s.uid}')">`
            : `<div class="card-photo-placeholder">Pas de carte d'identité</div>`}
          <div class="card-photo-actions">
            <button class="btn btn-sm btn-ghost" onclick="importListImage('suspects',${i})">
              ${s.photo ? 'Changer la carte' : 'Importer carte d\'identité'}
            </button>
            ${s.photo ? `<button class="btn btn-sm btn-ghost" style="color:var(--danger)" onclick="removeListImage('suspects',${i})">Retirer</button>` : ''}
          </div>
        </div>
        <div class="list-item-actions">
          <button class="btn btn-sm" onclick="addCardToBoard('suspect','${s.uid}')" title="Ajouter une fiche résumée sur le tableau d'enquêteur (carte d'identité requise)">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:11px;height:11px"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>
            Fiche → tableau
          </button>
          <button class="btn btn-sm btn-ghost" onclick="openProfile('suspect','${s.uid}')">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:11px;height:11px"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
            Voir le profil
          </button>
        </div>
      </div>
      <button class="list-item-delete" onclick="removeSuspect(${i})">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>`).join('');
}

function addSuspect() {
  if (!state.currentCase) return;
  if (!state.currentCase.suspects) state.currentCase.suspects = [];
  state.currentCase.suspects.push({ uid: genUid('sus'), firstName: '', lastName: '', alias: '', description: '', danger: 0, photo: '' });
  renderSuspects();
  scheduleSave();
}

function updateSuspect(i, field, value) {
  if (state.currentCase?.suspects?.[i]) {
    state.currentCase.suspects[i][field] = value;
    refreshBoardCards();
    scheduleSave();
  }
}

function getDangerLabel(v) { return ['Inconnue','Faible','Modérée','Élevée','Forte','Extrême'][v] || 'Inconnue'; }
function getDangerColor(v) { return ['#5a5848','#2a8a4a','#c8a84b','#b86b28','#cc442a','#cc2a2a'][v] || '#5a5848'; }

function removeSuspect(i) {
  if (!state.currentCase?.suspects) return;
  const s = state.currentCase.suspects[i];
  state.currentCase.suspects.splice(i, 1);
  // Retirer les fiches liées sur le tableau
  if (s?.uid) {
    state.currentCase.elements = state.currentCase.elements.filter(e => !(e.type === 'card' && e.refId === s.uid));
    renderBoard();
  }
  renderSuspects();
  scheduleSave();
}

// ===================================================================
// TÉMOIGNAGES — Prénom, Nom, Rôle, Témoignage (taille/couleur), Image,
//               Fiche -> tableau, Ouvrir le témoignage
// ===================================================================
function renderWitnesses() {
  const container = document.getElementById('witnessesList');
  if (!container || !state.currentCase) return;
  const wits = state.currentCase.witnesses || [];
  if (wits.length === 0) {
    container.innerHTML = '<div class="list-empty">Aucun témoignage enregistré</div>';
    return;
  }
  container.innerHTML = wits.map((w, i) => `
    <div class="list-item witness-item">
      <div class="list-item-num">${i + 1}</div>
      <div class="list-item-body">
        <div class="list-item-fields">
          <input class="list-item-field" value="${escHtml(w.firstName)}" placeholder="Prénom du témoin..."
            onchange="updateWitness(${i},'firstName',this.value)">
          <input class="list-item-field" value="${escHtml(w.lastName)}" placeholder="Nom du témoin..."
            onchange="updateWitness(${i},'lastName',this.value)">
        </div>
        <input class="list-item-field" value="${escHtml(w.role)}" placeholder="Rôle dans l'enquête..."
          onchange="updateWitness(${i},'role',this.value)">
        <div class="testimony-toolbar">
          <span style="font-size:9px;color:var(--text-muted)">Témoignage</span>
          <select class="list-item-field" style="width:64px" onchange="updateWitness(${i},'fontSize',parseInt(this.value))" title="Taille du texte">
            ${[9,10,11,12,13,14,16,18,20,24].map(sz => `<option value="${sz}" ${w.fontSize===sz?'selected':''}>${sz}px</option>`).join('')}
          </select>
          <div class="mini-colors">
            ${['#e8e6d9','#f7e896','#cc2a2a','#4aba6a','#6a9ad4','#f39c12'].map(col =>
              `<button class="mini-color ${w.color===col?'active':''}" style="background:${col}" onclick="updateWitness(${i},'color','${col}')" title="Couleur du texte"></button>`).join('')}
          </div>
        </div>
        <textarea class="list-item-field testimony-text" rows="4" placeholder="Témoignage de la personne..."
          style="font-size:${w.fontSize||11}px;color:${w.color||'#e8e6d9'}"
          onchange="updateWitness(${i},'testimony',this.value)">${escHtml(w.testimony)}</textarea>
        <div class="card-photo-row">
          ${w.photo
            ? `<img class="card-photo-thumb" src="${w.photo}" alt="Photo témoin" onclick="openProfile('witness','${w.uid}')">`
            : `<div class="card-photo-placeholder">Pas d'image</div>`}
          <div class="card-photo-actions">
            <button class="btn btn-sm btn-ghost" onclick="importListImage('witnesses',${i})">
              ${w.photo ? 'Changer l\'image' : 'Importer une image'}
            </button>
            ${w.photo ? `<button class="btn btn-sm btn-ghost" style="color:var(--danger)" onclick="removeListImage('witnesses',${i})">Retirer</button>` : ''}
          </div>
        </div>
        <div class="list-item-actions">
          <button class="btn btn-sm" onclick="addCardToBoard('witness','${w.uid}')" title="Ajouter une fiche résumée du témoignage sur le tableau">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:11px;height:11px"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>
            Fiche → tableau
          </button>
          <button class="btn btn-sm btn-ghost" onclick="openProfile('witness','${w.uid}')">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:11px;height:11px"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
            Ouvrir le témoignage
          </button>
        </div>
      </div>
      <button class="list-item-delete" onclick="removeWitness(${i})">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>`).join('');
}

function addWitness() {
  if (!state.currentCase) return;
  if (!state.currentCase.witnesses) state.currentCase.witnesses = [];
  state.currentCase.witnesses.push({ uid: genUid('wit'), firstName: '', lastName: '', role: '', testimony: '', fontSize: 11, color: '#e8e6d9', photo: '' });
  renderWitnesses();
  scheduleSave();
}

function updateWitness(i, field, value) {
  if (state.currentCase?.witnesses?.[i]) {
    state.currentCase.witnesses[i][field] = value;
    if (field === 'fontSize' || field === 'color') renderWitnesses();
    refreshBoardCards();
    scheduleSave();
  }
}

function removeWitness(i) {
  if (!state.currentCase?.witnesses) return;
  const w = state.currentCase.witnesses[i];
  state.currentCase.witnesses.splice(i, 1);
  if (w?.uid) {
    state.currentCase.elements = state.currentCase.elements.filter(e => !(e.type === 'card' && e.refId === w.uid));
    renderBoard();
  }
  renderWitnesses();
  scheduleSave();
}

// ===================================================================
// INDICES — Description, Lieu, Date, Image, Fiche -> tableau
// ===================================================================
function renderProofs() {
  const container = document.getElementById('proofsList');
  if (!container || !state.currentCase) return;
  const proofs = state.currentCase.proofs || [];
  if (proofs.length === 0) {
    container.innerHTML = '<div class="list-empty">Aucun indice enregistré</div>';
    return;
  }
  container.innerHTML = proofs.map((p, i) => `
    <div class="list-item">
      <div class="list-item-num">${i + 1}</div>
      <div class="list-item-body">
        <input class="list-item-field" value="${escHtml(p.description)}" placeholder="Description de l'indice..."
          onchange="updateProof(${i},'description',this.value)">
        <div class="list-item-fields">
          <input class="list-item-field" value="${escHtml(p.location)}" placeholder="Lieu de découverte..."
            onchange="updateProof(${i},'location',this.value)">
          <input class="list-item-field" value="${escHtml(p.date)}" placeholder="Date..."
            onchange="updateProof(${i},'date',this.value)">
        </div>
        <div class="card-photo-row">
          ${p.photo
            ? `<img class="card-photo-thumb" src="${p.photo}" alt="Photo indice" onclick="openProfile('proof','${p.uid}')">`
            : `<div class="card-photo-placeholder">Pas d'image</div>`}
          <div class="card-photo-actions">
            <button class="btn btn-sm btn-ghost" onclick="importListImage('proofs',${i})">
              ${p.photo ? 'Changer l\'image' : 'Importer une image'}
            </button>
            ${p.photo ? `<button class="btn btn-sm btn-ghost" style="color:var(--danger)" onclick="removeListImage('proofs',${i})">Retirer</button>` : ''}
          </div>
        </div>
        <div class="list-item-actions">
          <button class="btn btn-sm" onclick="addCardToBoard('proof','${p.uid}')" title="Ajouter une fiche de l'indice sur le tableau">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:11px;height:11px"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>
            Fiche → tableau
          </button>
          <button class="btn btn-sm btn-ghost" onclick="openProfile('proof','${p.uid}')">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:11px;height:11px"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
            Voir le détail
          </button>
        </div>
      </div>
      <button class="list-item-delete" onclick="removeProof(${i})">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>`).join('');
}

function addProof() {
  if (!state.currentCase) return;
  if (!state.currentCase.proofs) state.currentCase.proofs = [];
  state.currentCase.proofs.push({ uid: genUid('prf'), description: '', location: '', date: '', photo: '' });
  renderProofs();
  scheduleSave();
}

function updateProof(i, field, value) {
  if (state.currentCase?.proofs?.[i]) {
    state.currentCase.proofs[i][field] = value;
    refreshBoardCards();
    scheduleSave();
  }
}

function removeProof(i) {
  if (!state.currentCase?.proofs) return;
  const p = state.currentCase.proofs[i];
  state.currentCase.proofs.splice(i, 1);
  if (p?.uid) {
    state.currentCase.elements = state.currentCase.elements.filter(e => !(e.type === 'card' && e.refId === p.uid));
    renderBoard();
  }
  renderProofs();
  scheduleSave();
}

// ===== IMAGES DES FICHES (suspects / témoignages / indices) =====
function importListImage(list, index) {
  state.pendingImageTarget = { list, index };
  document.getElementById('hiddenCardImageInput').click();
}

function handleCardImageUpload(event) {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file || !state.pendingImageTarget || !state.currentCase) return;
  const target = state.pendingImageTarget;
  state.pendingImageTarget = null;
  downscaleImageFile(file, 700, (dataUrl) => {
    const arr = state.currentCase[target.list];
    if (arr && arr[target.index]) {
      arr[target.index].photo = dataUrl;
      if (target.list === 'suspects') renderSuspects();
      if (target.list === 'witnesses') renderWitnesses();
      if (target.list === 'proofs') renderProofs();
      refreshBoardCards();
      scheduleSave();
    }
  });
}

function removeListImage(list, index) {
  if (!state.currentCase?.[list]?.[index]) return;
  state.currentCase[list][index].photo = '';
  if (list === 'suspects') renderSuspects();
  if (list === 'witnesses') renderWitnesses();
  if (list === 'proofs') renderProofs();
  refreshBoardCards();
  scheduleSave();
}

// Réduit une image pour ne pas saturer le localStorage
function downscaleImageFile(file, maxDim, cb) {
  const reader = new FileReader();
  reader.onload = (e) => {
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const ratio = Math.min(maxDim / width, maxDim / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').drawImage(img, 0, 0, width, height);
      cb(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => cb(e.target.result);
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

// ===== PROFIL (modal) =====
function findByUid(uid) {
  if (!state.currentCase) return null;
  return state.currentCase.suspects.find(s => s.uid === uid)
      || state.currentCase.witnesses.find(w => w.uid === uid)
      || state.currentCase.proofs.find(p => p.uid === uid)
      || null;
}

function openProfile(kind, uid) {
  const c = state.currentCase;
  if (!c) return;
  const title = document.getElementById('profileTitle');
  const body = document.getElementById('profileBody');

  if (kind === 'suspect') {
    const s = c.suspects.find(x => x.uid === uid);
    if (!s) return;
    title.textContent = 'Profil suspect';
    body.innerHTML = `
      <div class="profile-view">
        ${s.photo ? `<img class="profile-photo" src="${s.photo}" alt="Carte d'identité">` : '<div class="profile-photo-empty">Pas de carte d\'identité</div>'}
        <div class="profile-name">${escHtml((s.firstName + ' ' + s.lastName).trim() || 'Suspect inconnu')}</div>
        ${s.alias ? `<div class="profile-alias">"${escHtml(s.alias)}"</div>` : ''}
        <div class="profile-row"><span>Dangerosité</span><strong style="color:${getDangerColor(s.danger||0)}">${getDangerLabel(s.danger||0)}${s.danger ? ' (' + s.danger + '/5)' : ''}</strong></div>
        ${s.description ? `<div class="profile-desc">${escHtml(s.description)}</div>` : '<div class="profile-desc" style="color:var(--text-muted)">Aucune description</div>'}
      </div>`;
  } else if (kind === 'witness') {
    const w = c.witnesses.find(x => x.uid === uid);
    if (!w) return;
    title.textContent = 'Témoignage';
    body.innerHTML = `
      <div class="profile-view">
        ${w.photo ? `<img class="profile-photo" src="${w.photo}" alt="Photo témoin">` : ''}
        <div class="profile-name">${escHtml((w.firstName + ' ' + w.lastName).trim() || 'Témoin inconnu')}</div>
        ${w.role ? `<div class="profile-alias">Rôle : ${escHtml(w.role)}</div>` : ''}
        <div class="profile-testimony" style="font-size:${w.fontSize||11}px;color:${w.color||'#e8e6d9'}">${escHtml(w.testimony) || '<span style="color:var(--text-muted)">Aucun témoignage saisi</span>'}</div>
      </div>`;
  } else if (kind === 'proof') {
    const p = c.proofs.find(x => x.uid === uid);
    if (!p) return;
    title.textContent = 'Indice';
    body.innerHTML = `
      <div class="profile-view">
        ${p.photo ? `<img class="profile-photo" src="${p.photo}" alt="Photo indice">` : ''}
        <div class="profile-name">${escHtml(p.description || 'Indice')}</div>
        ${p.location ? `<div class="profile-row"><span>Lieu</span><strong>${escHtml(p.location)}</strong></div>` : ''}
        ${p.date ? `<div class="profile-row"><span>Date</span><strong>${escHtml(p.date)}</strong></div>` : ''}
      </div>`;
  }
  openModal('modalProfile');
}

// ===== TIMELINE =====
function renderTimeline() {
  const container = document.getElementById('timelineList');
  if (!container || !state.currentCase) return;
  const events = state.currentCase.timeline || [];
  if (events.length === 0) {
    container.innerHTML = '<div style="text-align:center;color:var(--text-muted);padding:20px;font-size:11px;letter-spacing:1px">Aucun événement enregistré</div>';
    return;
  }
  container.innerHTML = events.map((ev, i) => `
    <div class="timeline-item ${i === events.length - 1 ? 'active' : ''}">
      <div class="timeline-dot"></div>
      <div class="timeline-body">
        <div class="timeline-date">${escHtml(ev.date)}</div>
        <textarea class="timeline-event" rows="2"
          onchange="updateTimeline(${i},'event',this.value)">${escHtml(ev.event)}</textarea>
        <button class="btn btn-sm btn-ghost" style="margin-top:3px;font-size:9px;color:var(--danger)" onclick="removeTimeline(${i})">
          Supprimer
        </button>
      </div>
    </div>`).join('');
}

function addTimelineEvent() {
  if (!state.currentCase) return;
  if (!state.currentCase.timeline) state.currentCase.timeline = [];
  const today = new Date().toLocaleDateString('fr-FR', {day:'2-digit',month:'short',year:'numeric'});
  state.currentCase.timeline.push({ date: today, event: '' });
  renderTimeline();
  scheduleSave();
}

function updateTimeline(i, field, value) {
  if (state.currentCase?.timeline?.[i]) {
    state.currentCase.timeline[i][field] = value;
    scheduleSave();
  }
}

function removeTimeline(i) {
  if (!state.currentCase?.timeline) return;
  state.currentCase.timeline.splice(i, 1);
  renderTimeline();
  scheduleSave();
}

// ===== NOTES TABS =====
function switchTab(tab) {
  document.querySelectorAll('.notes-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tab));
  document.querySelectorAll('.notes-section').forEach(s => s.classList.toggle('active', s.id === 'tab-' + tab));
}

// ===================================================================
// TABLEAU D'ENQUÊTEUR (BOARD)
// ===================================================================
function initBoard() {
  const wrapper = document.getElementById('boardWrapper');
  if (!wrapper) return;

  wrapper.addEventListener('mousedown', boardMouseDown);
  wrapper.addEventListener('mousemove', boardMouseMove);
  wrapper.addEventListener('mouseup', boardMouseUp);
  wrapper.addEventListener('mouseleave', boardMouseUp);

  // MOLETTE = ZOOM / DÉZOOM (centré sur le curseur)
  wrapper.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = wrapper.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY > 0 ? 0.9 : 1.1;
    const newZoom = Math.max(0.2, Math.min(3, state.zoom * factor));
    if (newZoom === state.zoom) return;
    // Zoom vers le curseur
    state.panX = mx - (mx - state.panX) * (newZoom / state.zoom);
    state.panY = my - (my - state.panY) * (newZoom / state.zoom);
    state.zoom = newZoom;
    applyBoardTransform();
    updateZoomDisplay();
    positionFormatBar();
  }, { passive: false });

  // Empêche l'autoscroll du clic molette
  wrapper.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); });

  // Suppr / Retour arrière / Échap
  document.addEventListener('keydown', (e) => {
    if (state.currentView !== 'detail') return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      const a = document.activeElement;
      if (a && (a.tagName === 'TEXTAREA' || a.tagName === 'INPUT' || a.tagName === 'SELECT' || a.isContentEditable)) return;
      e.preventDefault();
      deleteSelected();
    }
    if (e.key === 'Escape') {
      deselectAll();
      document.getElementById('helpPanel')?.classList.remove('active');
    }
  });

  // Menu contextuel (clic droit)
  wrapper.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const el = e.target.closest('.board-element');
    const svgShape = e.target.closest('#svgLayer [data-id]');
    if (el && el.dataset.id) {
      state.ctxTargetId = el.dataset.id;
      state.ctxTargetKind = 'element';
      selectElement(el.dataset.id);
      showContextMenu(e.clientX, e.clientY);
    } else if (svgShape && svgShape.dataset.id) {
      state.ctxTargetId = svgShape.dataset.id;
      state.ctxTargetKind = 'drawing';
      selectDrawing(svgShape.dataset.id);
      showContextMenu(e.clientX, e.clientY);
    }
  });

  // Glisser-déposer une image sur le tableau
  wrapper.addEventListener('dragover', (e) => { e.preventDefault(); });
  wrapper.addEventListener('drop', (e) => {
    e.preventDefault();
    if (!state.currentCase) return;
    const file = e.dataTransfer?.files?.[0];
    if (file && file.type.startsWith('image/')) {
      const rect = wrapper.getBoundingClientRect();
      const bx = (e.clientX - rect.left - state.panX) / state.zoom;
      const by = (e.clientY - rect.top - state.panY) / state.zoom;
      importImageFileToBoard(file, bx, by);
    }
  });
}

function toBoardCoords(e, rect) {
  return {
    x: (e.clientX - rect.left - state.panX) / state.zoom,
    y: (e.clientY - rect.top - state.panY) / state.zoom,
  };
}

function boardMouseDown(e) {
  const wrapper = document.getElementById('boardWrapper');
  const transform = document.getElementById('boardTransform');
  if (!wrapper || !transform) return;

  // SHIFT + CLIC GAUCHE ou CLIC MOLETTE = déplacer la vue (pan)
  if ((e.button === 0 && e.shiftKey) || e.button === 1) {
    e.preventDefault();
    state.dragging = { type: 'pan', startX: e.clientX, startY: e.clientY, origX: state.panX, origY: state.panY };
    wrapper.style.cursor = 'grabbing';
    return;
  }

  if (e.button !== 0) return;
  const rect = wrapper.getBoundingClientRect();
  const tool = state.currentTool;

  if (tool === 'pan') {
    state.dragging = { type: 'pan', startX: e.clientX, startY: e.clientY, origX: state.panX, origY: state.panY };
    wrapper.style.cursor = 'grabbing';
    return;
  }

  if (tool === 'select') {
    const clickedEl = e.target.closest('.board-element');
    const svgShape = e.target.closest('#svgLayer [data-id]');
    if (clickedEl && (e.target.closest('.resize-handle') || e.target.closest('.rotate-handle'))) {
      // Géré par les poignées
    } else if (clickedEl && clickedEl.dataset.id) {
      // Géré par setupElementDrag (stopPropagation), fallback :
      selectElement(clickedEl.dataset.id);
    } else if (svgShape && svgShape.dataset.id) {
      // Sélection d'un trait / flèche / cercle
      selectDrawing(svgShape.dataset.id);
    } else {
      deselectAll();
    }
    return;
  }

  if (tool === 'postit') {
    const p = toBoardCoords(e, rect);
    addPostit(p.x, p.y);
    setTool('select');
    return;
  }

  if (tool === 'text') {
    const p = toBoardCoords(e, rect);
    addTextBox(p.x, p.y);
    setTool('select');
    return;
  }

  if (['arrow', 'line', 'circle'].includes(tool)) {
    const p = toBoardCoords(e, rect);
    state.drawing = { type: tool, startX: p.x, startY: p.y };
    document.getElementById('svgLayer').classList.add('drawing-active');
    return;
  }
}

function boardMouseMove(e) {
  if (!state.dragging && !state.drawing && !state.resizing && !state.rotating) return;
  const wrapper = document.getElementById('boardWrapper');
  if (!wrapper) return;
  const rect = wrapper.getBoundingClientRect();

  if (state.dragging?.type === 'pan') {
    state.panX = state.dragging.origX + (e.clientX - state.dragging.startX);
    state.panY = state.dragging.origY + (e.clientY - state.dragging.startY);
    applyBoardTransform();
    positionFormatBar();
  } else if (state.dragging?.type === 'move') {
    const dx = (e.clientX - state.dragging.startX) / state.zoom;
    const dy = (e.clientY - state.dragging.startY) / state.zoom;
    const el = document.querySelector(`.board-element[data-id="${state.dragging.id}"]`);
    if (el) {
      el.style.left = (state.dragging.origX + dx) + 'px';
      el.style.top = (state.dragging.origY + dy) + 'px';
    }
    positionFormatBar();
  } else if (state.resizing) {
    handleResizeMove(e);
  } else if (state.rotating) {
    handleRotateMove(e);
  } else if (state.drawing) {
    const p = toBoardCoords(e, rect);
    updateDrawingPreview(p.x, p.y);
  }
}

function boardMouseUp(e) {
  const wrapper = document.getElementById('boardWrapper');
  if (wrapper) wrapper.style.cursor = (state.currentTool === 'pan') ? 'grab' : '';

  if (state.dragging?.type === 'move' && state.currentCase) {
    const el = document.querySelector(`.board-element[data-id="${state.dragging.id}"]`);
    if (el) {
      const elem = state.currentCase.elements.find(x => x.id === state.dragging.id);
      if (elem) {
        elem.x = parseFloat(el.style.left);
        elem.y = parseFloat(el.style.top);
        scheduleSave();
      }
    }
  }

  if (state.resizing || state.rotating) scheduleSave();

  if (state.drawing) {
    const rect = wrapper?.getBoundingClientRect();
    if (rect) {
      const p = toBoardCoords(e, rect);
      finishDrawing(p.x, p.y);
    }
    document.getElementById('svgLayer')?.classList.remove('drawing-active');
  }

  state.dragging = null;
  state.resizing = null;
  state.rotating = null;
  state.drawing = null;
}

// ===== POIGNÉES DE REDIMENSIONNEMENT / ROTATION =====
function initResizeHandles(wrapper, withRotate = true) {
  const handles = ['nw','n','ne','e','se','s','sw','w'];
  handles.forEach(h => {
    const handle = document.createElement('div');
    handle.className = `resize-handle ${h}`;
    handle.dataset.handle = h;
    handle.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      const el = handle.closest('.board-element');
      if (!el) return;
      const id = el.dataset.id;
      const elem = state.currentCase?.elements?.find(x => x.id === id);
      if (!elem) return;
      saveUndoState();
      state.resizing = {
        id, handle: h,
        startX: e.clientX, startY: e.clientY,
        origW: elem.width, origH: elem.height,
        origX: elem.x, origY: elem.y,
      };
    });
    wrapper.appendChild(handle);
  });

  if (withRotate) {
    const rotateHandle = document.createElement('div');
    rotateHandle.className = 'rotate-handle';
    rotateHandle.innerHTML = '&#8635;';
    rotateHandle.title = 'Rotation';
    rotateHandle.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      const el = rotateHandle.closest('.board-element');
      if (!el) return;
      const id = el.dataset.id;
      const elem = state.currentCase?.elements?.find(x => x.id === id);
      if (!elem) return;
      saveUndoState();
      const cx = elem.x + elem.width / 2;
      const cy = elem.y + elem.height / 2;
      const rect = document.getElementById('boardWrapper').getBoundingClientRect();
      const boardCx = rect.left + cx * state.zoom + state.panX;
      const boardCy = rect.top + cy * state.zoom + state.panY;
      const startAngle = Math.atan2(e.clientY - boardCy, e.clientX - boardCx);
      state.rotating = { id, startAngle, origRotation: elem.rotation || 0, cx, cy };
    });
    wrapper.appendChild(rotateHandle);
  }
}

function handleResizeMove(e) {
  const elem = state.currentCase?.elements?.find(x => x.id === state.resizing.id);
  const el = document.querySelector(`.board-element[data-id="${state.resizing.id}"]`);
  if (!elem || !el) return;

  const dx = (e.clientX - state.resizing.startX) / state.zoom;
  const dy = (e.clientY - state.resizing.startY) / state.zoom;
  const h = state.resizing.handle;

  let newW = state.resizing.origW;
  let newH = state.resizing.origH;
  let newX = state.resizing.origX;
  let newY = state.resizing.origY;

  if (h.includes('e')) newW = Math.max(40, state.resizing.origW + dx);
  if (h.includes('w')) { newW = Math.max(40, state.resizing.origW - dx); newX = state.resizing.origX + (state.resizing.origW - newW); }
  if (h.includes('s')) newH = Math.max(30, state.resizing.origH + dy);
  if (h.includes('n')) { newH = Math.max(30, state.resizing.origH - dy); newY = state.resizing.origY + (state.resizing.origH - newH); }

  elem.width = newW; elem.height = newH; elem.x = newX; elem.y = newY;
  el.style.left = newX + 'px';
  el.style.top = newY + 'px';
  el.style.width = newW + 'px';
  el.style.height = newH + 'px';
}

function handleRotateMove(e) {
  const elem = state.currentCase?.elements?.find(x => x.id === state.rotating.id);
  const el = document.querySelector(`.board-element[data-id="${state.rotating.id}"]`);
  if (!elem || !el) return;
  const rect = document.getElementById('boardWrapper').getBoundingClientRect();
  const angle = Math.atan2(
    e.clientY - (rect.top + state.rotating.cy * state.zoom + state.panY),
    e.clientX - (rect.left + state.rotating.cx * state.zoom + state.panX)
  );
  const newRot = state.rotating.origRotation + (angle - state.rotating.startAngle) * (180 / Math.PI);
  elem.rotation = newRot;
  el.style.transform = `rotate(${newRot}deg)`;
}

// ===== RENDU DU BOARD =====
function renderBoard() {
  const elementsLayer = document.getElementById('elementsLayer');
  const svgLayer = document.getElementById('svgLayer');
  if (!elementsLayer || !svgLayer || !state.currentCase) return;

  elementsLayer.innerHTML = '';
  const defs = svgLayer.querySelector('defs');
  svgLayer.innerHTML = '';
  if (defs) svgLayer.appendChild(defs);

  (state.currentCase.elements || []).forEach(elem => {
    if (elem.type === 'image') renderBoardImage(elem);
    else if (elem.type === 'postit') renderBoardPostit(elem);
    else if (elem.type === 'text') renderBoardText(elem);
    else if (elem.type === 'video') renderBoardVideo(elem);
    else if (elem.type === 'card') renderBoardCard(elem);
  });

  (state.currentCase.drawings || []).forEach(d => renderBoardDrawing(d));

  applyBoardTransform();

  // Restaurer la sélection visuelle
  if (state.selected?.kind === 'element') {
    document.querySelector(`.board-element[data-id="${state.selected.id}"]`)?.classList.add('selected');
  } else if (state.selected?.kind === 'drawing') {
    highlightDrawing(state.selected.id, true);
  }
}

// Rafraîchit uniquement les fiches (après édition d'un suspect/témoin/indice)
function refreshBoardCards() {
  if (!state.currentCase) return;
  if (state.currentCase.elements.some(e => e.type === 'card')) renderBoard();
}

function renderBoardImage(elem) {
  const layer = document.getElementById('elementsLayer');
  const wrapper = document.createElement('div');
  wrapper.className = 'board-element board-img-wrapper';
  wrapper.dataset.id = elem.id;
  wrapper.style.cssText = `left:${elem.x}px;top:${elem.y}px;width:${elem.width}px;height:${elem.height}px;transform:rotate(${elem.rotation||0}deg)`;

  const img = document.createElement('img');
  img.src = elem.data;
  img.style.cssText = 'width:100%;height:100%;object-fit:contain;display:block;pointer-events:none';
  img.draggable = false;

  wrapper.appendChild(img);
  initResizeHandles(wrapper, true);
  setupElementDrag(wrapper);
  layer.appendChild(wrapper);
}

function renderBoardPostit(elem) {
  const layer = document.getElementById('elementsLayer');
  const postit = document.createElement('div');
  postit.className = `board-element postit-element postit-${elem.color || 'yellow'}`;
  postit.dataset.id = elem.id;
  postit.style.cssText = `left:${elem.x}px;top:${elem.y}px;width:${elem.width || 160}px`;

  const handle = document.createElement('div');
  handle.className = 'postit-handle';
  postit.appendChild(handle);

  const content = document.createElement('div');
  content.contentEditable = true;
  content.className = 'postit-content';
  content.textContent = elem.text || '';
  content.style.cssText = `outline:none;min-height:40px;word-break:break-word;cursor:text;font-size:${elem.fontSize||13}px;color:${elem.textColor||'#1a1a2e'}`;
  content.addEventListener('blur', () => {
    const el = state.currentCase?.elements?.find(x => x.id === elem.id);
    if (el) { el.text = content.textContent; scheduleSave(); }
  });
  content.addEventListener('mousedown', (e) => { if (state.currentTool === 'select') e.stopPropagation(); selectElement(elem.id, false); });
  postit.appendChild(content);

  setupElementDrag(postit);
  layer.appendChild(postit);
}

function renderBoardText(elem) {
  const layer = document.getElementById('elementsLayer');
  const box = document.createElement('div');
  box.className = 'board-element board-text-element';
  box.dataset.id = elem.id;
  box.style.cssText = `left:${elem.x}px;top:${elem.y}px`;

  const content = document.createElement('div');
  content.contentEditable = true;
  content.className = 'board-text-content';
  content.textContent = elem.text || '';
  content.style.cssText = `outline:none;cursor:text;font-size:${elem.fontSize||14}px;color:${elem.color||'#f7e896'}`;
  content.addEventListener('blur', () => {
    const el = state.currentCase?.elements?.find(x => x.id === elem.id);
    if (el) { el.text = content.textContent; scheduleSave(); }
  });
  content.addEventListener('mousedown', (e) => { if (state.currentTool === 'select') e.stopPropagation(); selectElement(elem.id, false); });
  box.appendChild(content);

  setupElementDrag(box);
  layer.appendChild(box);
}

// ===== VIDÉO YOUTUBE SUR LE TABLEAU =====
function renderBoardVideo(elem) {
  const layer = document.getElementById('elementsLayer');
  const wrapper = document.createElement('div');
  wrapper.className = 'board-element board-video-wrapper';
  wrapper.dataset.id = elem.id;
  wrapper.style.cssText = `left:${elem.x}px;top:${elem.y}px;width:${elem.width}px;height:${elem.height}px`;

  const bar = document.createElement('div');
  bar.className = 'video-drag-bar';
  bar.innerHTML = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="12" height="12"><rect x="2" y="5" width="20" height="14" rx="3"/><polygon points="10 9 15 12 10 15" fill="currentColor" stroke="none"/></svg>
    <span>VIDÉO YOUTUBE — glisser ici pour déplacer</span>`;
  wrapper.appendChild(bar);

  const iframe = document.createElement('iframe');
  iframe.className = 'video-iframe';
  iframe.src = `https://www.youtube-nocookie.com/embed/${elem.videoId}`;
  iframe.setAttribute('frameborder', '0');
  iframe.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture');
  iframe.setAttribute('allowfullscreen', '');
  wrapper.appendChild(iframe);

  initResizeHandles(wrapper, false);
  setupElementDrag(wrapper, bar); // drag uniquement via la barre du haut
  layer.appendChild(wrapper);
}

function openVideoModal() {
  if (!state.currentCase) return;
  document.getElementById('videoUrlInput').value = '';
  openModal('modalVideo');
  setTimeout(() => document.getElementById('videoUrlInput')?.focus(), 100);
}

function parseYouTubeId(url) {
  if (!url) return null;
  const m = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,15})/);
  return m ? m[1] : null;
}

function confirmAddVideo() {
  const url = document.getElementById('videoUrlInput').value.trim();
  const videoId = parseYouTubeId(url);
  if (!videoId) {
    alert('Lien YouTube invalide. Exemples valides :\nhttps://www.youtube.com/watch?v=XXXX\nhttps://youtu.be/XXXX');
    return;
  }
  if (!state.currentCase) return;
  saveUndoState();
  const center = getBoardCenter();
  const elem = {
    id: 'el_' + Date.now(),
    type: 'video',
    videoId,
    x: center.x - 180,
    y: center.y - 120,
    width: 360,
    height: 240,
  };
  state.currentCase.elements.push(elem);
  renderBoardVideo(elem);
  selectElement(elem.id);
  closeModal('modalVideo');
  scheduleSave();
}

// ===== FICHES (suspect / témoignage / indice) SUR LE TABLEAU =====
function addCardToBoard(cardKind, refId) {
  if (!state.currentCase) return;
  const entry = findByUid(refId);
  if (!entry) return;

  // La fiche suspect nécessite la carte d'identité
  if (cardKind === 'suspect' && !entry.photo) {
    showConfirm('Impossible d\'ajouter la fiche : la <strong>carte d\'identité</strong> du suspect est requise.<br><br>Importez d\'abord une image de carte d\'identité pour ce suspect.');
    return;
  }

  // Éviter les doublons
  if (state.currentCase.elements.some(e => e.type === 'card' && e.refId === refId)) {
    showConfirm('Cette fiche est déjà présente sur le tableau d\'enquêteur.');
    return;
  }

  saveUndoState();
  const center = getBoardCenter();
  const elem = {
    id: 'el_' + Date.now(),
    type: 'card',
    cardKind,
    refId,
    x: center.x - 95,
    y: center.y - 110,
    width: 190,
    height: 220,
  };
  state.currentCase.elements.push(elem);
  renderBoardCard(elem);
  selectElement(elem.id);
  scheduleSave();
}

function renderBoardCard(elem) {
  const layer = document.getElementById('elementsLayer');
  const c = state.currentCase;
  if (!c) return;

  let entry, headLabel, headClass, title, lines = [], photo = '', btnLabel = 'VOIR';
  if (elem.cardKind === 'suspect') {
    entry = c.suspects.find(s => s.uid === elem.refId);
    headLabel = 'SUSPECT'; headClass = 'card-suspect';
    if (entry) {
      title = (entry.firstName + ' ' + entry.lastName).trim() || 'Suspect inconnu';
      if (entry.alias) lines.push('"' + entry.alias + '"');
      lines.push('Dangerosité : ' + getDangerLabel(entry.danger || 0));
      photo = entry.photo;
      btnLabel = 'VOIR LE PROFIL';
    }
  } else if (elem.cardKind === 'witness') {
    entry = c.witnesses.find(w => w.uid === elem.refId);
    headLabel = 'TÉMOIN'; headClass = 'card-witness';
    if (entry) {
      title = (entry.firstName + ' ' + entry.lastName).trim() || 'Témoin inconnu';
      if (entry.role) lines.push(entry.role);
      const t = (entry.testimony || '').trim();
      if (t) lines.push(t.length > 60 ? t.slice(0, 60) + '…' : t);
      photo = entry.photo;
      btnLabel = 'OUVRIR LE TÉMOIGNAGE';
    }
  } else if (elem.cardKind === 'proof') {
    entry = c.proofs.find(p => p.uid === elem.refId);
    headLabel = 'INDICE'; headClass = 'card-proof';
    if (entry) {
      title = entry.description || 'Indice';
      if (entry.location) lines.push('Lieu : ' + entry.location);
      if (entry.date) lines.push('Date : ' + entry.date);
      photo = entry.photo;
      btnLabel = 'VOIR LE DÉTAIL';
    }
  }

  const wrapper = document.createElement('div');
  wrapper.className = `board-element board-card ${headClass}`;
  wrapper.dataset.id = elem.id;
  wrapper.style.cssText = `left:${elem.x}px;top:${elem.y}px;width:${elem.width}px;min-height:${elem.height}px`;

  if (!entry) {
    wrapper.innerHTML = `<div class="board-card-head">${headLabel}</div><div class="board-card-body" style="color:var(--text-muted)">Fiche supprimée</div>`;
  } else {
    const kindForProfile = elem.cardKind;
    wrapper.innerHTML = `
      <div class="board-card-pin"></div>
      <div class="board-card-head">${headLabel}</div>
      ${photo ? `<img class="board-card-photo" src="${photo}" draggable="false" alt="">` : ''}
      <div class="board-card-body">
        <div class="board-card-title">${escHtml(title)}</div>
        ${lines.map(l => `<div class="board-card-line">${escHtml(l)}</div>`).join('')}
      </div>
      <button class="board-card-btn">${btnLabel}</button>`;
    const btn = wrapper.querySelector('.board-card-btn');
    btn.addEventListener('mousedown', (e) => e.stopPropagation());
    btn.addEventListener('click', (e) => { e.stopPropagation(); openProfile(kindForProfile, elem.refId); });
  }

  initResizeHandles(wrapper, false);
  setupElementDrag(wrapper);
  layer.appendChild(wrapper);
}

// ===== DESSINS (traits / flèches / cercles) — AU PREMIER PLAN =====
function renderBoardDrawing(d) {
  const svgLayer = document.getElementById('svgLayer');
  if (!svgLayer) return;

  let shape;
  if (d.type === 'arrow' || d.type === 'line') {
    shape = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    shape.setAttribute('x1', d.x1);
    shape.setAttribute('y1', d.y1);
    shape.setAttribute('x2', d.x2);
    shape.setAttribute('y2', d.y2);
    shape.setAttribute('stroke-width', d.type === 'arrow' ? '2.5' : '2');
    if (d.type === 'arrow') shape.setAttribute('marker-end', 'url(#arrowhead)');
  } else if (d.type === 'circle') {
    shape = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse');
    shape.setAttribute('cx', (d.x1 + d.x2) / 2);
    shape.setAttribute('cy', (d.y1 + d.y2) / 2);
    shape.setAttribute('rx', Math.abs(d.x2 - d.x1) / 2);
    shape.setAttribute('ry', Math.abs(d.y2 - d.y1) / 2);
    shape.setAttribute('stroke-width', '2.5');
  }
  if (!shape) return;
  shape.dataset.id = d.id;
  shape.classList.add('board-drawing');
  shape.setAttribute('stroke', '#cc2a2a');
  shape.setAttribute('fill', d.type === 'circle' ? 'rgba(204,42,42,0.12)' : 'none');
  svgLayer.appendChild(shape);
}

function highlightDrawing(id, on) {
  const shape = document.getElementById('svgLayer')?.querySelector(`[data-id="${id}"]`);
  if (!shape) return;
  if (on) {
    shape.setAttribute('stroke', '#e8c840');
    if (shape.getAttribute('marker-end')) shape.setAttribute('marker-end', 'url(#arrowhead-select)');
    shape.classList.add('drawing-selected');
  } else {
    shape.setAttribute('stroke', '#cc2a2a');
    if (shape.getAttribute('marker-end')) shape.setAttribute('marker-end', 'url(#arrowhead)');
    shape.classList.remove('drawing-selected');
  }
}

function selectDrawing(id) {
  deselectAll();
  state.selected = { kind: 'drawing', id };
  highlightDrawing(id, true);
}

// dragHandle facultatif : si fourni, seul cet élément permet le déplacement (ex : barre vidéo)
function setupElementDrag(wrapper, dragHandle) {
  const target = dragHandle || wrapper;
  target.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    if (e.shiftKey) return; // Shift+clic = pan, géré par boardMouseDown
    if (e.target.closest('.resize-handle') || e.target.closest('.rotate-handle')) return;
    if (e.target.isContentEditable) return;
    if (state.currentTool !== 'select') return;

    const id = wrapper.dataset.id;
    selectElement(id);

    state.dragging = {
      type: 'move',
      id,
      startX: e.clientX,
      startY: e.clientY,
      origX: wrapper.offsetLeft,
      origY: wrapper.offsetTop,
    };
    e.stopPropagation();
    e.preventDefault();
  });
}

function selectElement(id, showFmt = true) {
  deselectAll();
  state.selected = { kind: 'element', id };
  const el = document.querySelector(`.board-element[data-id="${id}"]`);
  if (el) el.classList.add('selected');
  const elem = state.currentCase?.elements?.find(x => x.id === id);
  if (elem && (elem.type === 'text' || elem.type === 'postit')) {
    showFormatBar(elem);
  } else {
    hideFormatBar();
  }
}

function deselectAll() {
  if (state.selected?.kind === 'drawing') highlightDrawing(state.selected.id, false);
  state.selected = null;
  document.querySelectorAll('.board-element.selected').forEach(e => e.classList.remove('selected'));
  document.querySelectorAll('#svgLayer .drawing-selected').forEach(s => {
    s.setAttribute('stroke', '#cc2a2a');
    if (s.getAttribute('marker-end')) s.setAttribute('marker-end', 'url(#arrowhead)');
    s.classList.remove('drawing-selected');
  });
  hideFormatBar();
}

// ===== SUPPRESSION (touche Suppr) — éléments ET dessins =====
function deleteSelected() {
  if (!state.currentCase || !state.selected) return;
  saveUndoState();
  if (state.selected.kind === 'element') {
    state.currentCase.elements = state.currentCase.elements.filter(x => x.id !== state.selected.id);
  } else if (state.selected.kind === 'drawing') {
    state.currentCase.drawings = state.currentCase.drawings.filter(d => d.id !== state.selected.id);
  }
  state.selected = null;
  renderBoard();
  hideFormatBar();
  scheduleSave();
}

function clearBoard() {
  if (!state.currentCase) return;
  showConfirm('Effacer tous les éléments du tableau d\'enquête ?', () => {
    saveUndoState();
    state.currentCase.elements = [];
    state.currentCase.drawings = [];
    state.selected = null;
    renderBoard();
    hideFormatBar();
    scheduleSave();
  });
}

// ===== AJOUT D'ÉLÉMENTS =====
function getBoardCenter() {
  const wrapper = document.getElementById('boardWrapper');
  const rect = wrapper?.getBoundingClientRect();
  return {
    x: rect ? (rect.width / 2 - state.panX) / state.zoom : 400,
    y: rect ? (rect.height / 2 - state.panY) / state.zoom : 300,
  };
}

function addPhoto(dataUrl, x, y, w, h) {
  if (!state.currentCase) return;
  saveUndoState();
  const id = 'el_' + Date.now();
  const elem = {
    id, type: 'image', data: dataUrl,
    x: x - w / 2, y: y - h / 2,
    width: w, height: h, rotation: 0,
  };
  state.currentCase.elements.push(elem);
  renderBoardImage(elem);
  selectElement(id);
  scheduleSave();
}

function addPostit(x, y) {
  if (!state.currentCase) return;
  saveUndoState();
  const color = state.postitColors[state.postitColorIndex];
  const id = 'el_' + Date.now();
  const elem = { id, type: 'postit', text: '', color, x: x - 80, y: y - 40, width: 160, fontSize: 13, textColor: '#1a1a2e' };
  state.currentCase.elements.push(elem);
  renderBoardPostit(elem);
  selectElement(id);
  // Focus direct pour écrire
  setTimeout(() => document.querySelector(`.board-element[data-id="${id}"] .postit-content`)?.focus(), 50);
  scheduleSave();
}

function addTextBox(x, y) {
  if (!state.currentCase) return;
  saveUndoState();
  const id = 'el_' + Date.now();
  const elem = { id, type: 'text', text: '', x: x - 50, y: y - 12, fontSize: 14, color: '#f7e896' };
  state.currentCase.elements.push(elem);
  renderBoardText(elem);
  selectElement(id);
  setTimeout(() => document.querySelector(`.board-element[data-id="${id}"] .board-text-content`)?.focus(), 50);
  scheduleSave();
}

// ===== IMPORT D'IMAGE (bouton, I, glisser-déposer, Ctrl+V) =====
function openPhotoPicker() {
  if (!state.currentCase) return;
  document.getElementById('hiddenPhotoInput').click();
}

function handlePhotoUpload(event) {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  importImageFileToBoard(file);
}

function importImageFileToBoard(file, bx, by) {
  if (!state.currentCase) return;
  downscaleImageFile(file, 1000, (dataUrl) => {
    const img = new Image();
    img.onload = () => {
      // Taille d'affichage proportionnelle
      const maxDisp = 300;
      let w = img.width, h = img.height;
      if (w > maxDisp || h > maxDisp) {
        const r = Math.min(maxDisp / w, maxDisp / h);
        w = Math.round(w * r); h = Math.round(h * r);
      }
      const center = getBoardCenter();
      addPhoto(dataUrl, bx !== undefined ? bx : center.x, by !== undefined ? by : center.y, w, h);
    };
    img.onerror = () => {
      const center = getBoardCenter();
      addPhoto(dataUrl, bx !== undefined ? bx : center.x, by !== undefined ? by : center.y, 200, 150);
    };
    img.src = dataUrl;
  });
}

// ===== DESSIN (aperçu + finalisation) =====
function updateDrawingPreview(endX, endY) {
  const svgLayer = document.getElementById('svgLayer');
  if (!svgLayer) return;
  svgLayer.querySelector('.preview-el')?.remove();

  const preview = document.createElementNS('http://www.w3.org/2000/svg',
    state.drawing.type === 'circle' ? 'ellipse' : 'line');
  preview.classList.add('preview-el');

  if (state.drawing.type === 'circle') {
    preview.setAttribute('cx', (state.drawing.startX + endX) / 2);
    preview.setAttribute('cy', (state.drawing.startY + endY) / 2);
    preview.setAttribute('rx', Math.abs(endX - state.drawing.startX) / 2);
    preview.setAttribute('ry', Math.abs(endY - state.drawing.startY) / 2);
    preview.setAttribute('fill', 'rgba(204,42,42,0.12)');
  } else {
    preview.setAttribute('x1', state.drawing.startX);
    preview.setAttribute('y1', state.drawing.startY);
    preview.setAttribute('x2', endX);
    preview.setAttribute('y2', endY);
    preview.setAttribute('fill', 'none');
    if (state.drawing.type === 'arrow') preview.setAttribute('marker-end', 'url(#arrowhead)');
  }
  preview.setAttribute('stroke', '#cc2a2a');
  preview.setAttribute('stroke-width', state.drawing.type === 'arrow' ? '2.5' : '2');
  preview.setAttribute('stroke-dasharray', '5,3');
  preview.style.pointerEvents = 'none';
  svgLayer.appendChild(preview);
}

function finishDrawing(endX, endY) {
  const svgLayer = document.getElementById('svgLayer');
  svgLayer?.querySelector('.preview-el')?.remove();

  if (!state.currentCase) return;
  const dx = Math.abs(endX - state.drawing.startX);
  const dy = Math.abs(endY - state.drawing.startY);
  if (dx < 5 && dy < 5) return;

  saveUndoState();
  const id = 'dr_' + Date.now();
  const drawing = {
    id, type: state.drawing.type,
    x1: state.drawing.startX, y1: state.drawing.startY,
    x2: endX, y2: endY,
  };
  state.currentCase.drawings.push(drawing);
  renderBoardDrawing(drawing);
  scheduleSave();
}

// ===== ZOOM / PAN =====
function setZoom(z, cx, cy) {
  const wrapper = document.getElementById('boardWrapper');
  const rect = wrapper?.getBoundingClientRect();
  const newZoom = Math.max(0.2, Math.min(3, z));
  if (rect) {
    const mx = cx !== undefined ? cx : rect.width / 2;
    const my = cy !== undefined ? cy : rect.height / 2;
    state.panX = mx - (mx - state.panX) * (newZoom / state.zoom);
    state.panY = my - (my - state.panY) * (newZoom / state.zoom);
  }
  state.zoom = newZoom;
  applyBoardTransform();
  updateZoomDisplay();
  positionFormatBar();
}

function zoomIn() { setZoom(state.zoom * 1.15); }
function zoomOut() { setZoom(state.zoom / 1.15); }
function resetZoom() { state.zoom = 1; state.panX = 0; state.panY = 0; applyBoardTransform(); updateZoomDisplay(); positionFormatBar(); }

function updateZoomDisplay() {
  const el = document.getElementById('zoomDisplay');
  if (el) el.textContent = Math.round(state.zoom * 100) + '%';
}

function applyBoardTransform() {
  const transform = document.getElementById('boardTransform');
  if (transform) {
    transform.style.transform = `translate(${state.panX}px, ${state.panY}px) scale(${state.zoom})`;
    transform.style.transformOrigin = '0 0';
  }
}

// ===== OUTILS =====
function setTool(tool) {
  state.currentTool = tool;
  document.querySelectorAll('.tool-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.tool === tool);
  });
  const wrapper = document.getElementById('boardWrapper');
  if (!wrapper) return;
  if (tool === 'pan') wrapper.style.cursor = 'grab';
  else if (tool === 'select') wrapper.style.cursor = 'default';
  else wrapper.style.cursor = 'crosshair';
}

function cyclePostitColor() {
  state.postitColorIndex = (state.postitColorIndex + 1) % state.postitColors.length;
  const colorMap = {
    yellow: '#f7e896', pink: '#f4a7b9', blue: '#a7c7e7',
    green: '#b4d7a4', orange: '#f5c07a', purple: '#d4b4e8'
  };
  const btn = document.getElementById('postitColorBtn');
  if (btn) btn.querySelector('div').style.background = colorMap[state.postitColors[state.postitColorIndex]];
}

// ===== BARRE DE FORMAT (taille + couleur du texte) =====
function initFormatBar() {
  const colorsDiv = document.getElementById('fmtColors');
  if (!colorsDiv) return;
  colorsDiv.innerHTML = TEXT_COLORS.map(c =>
    `<button class="fmt-color" data-color="${c}" style="background:${c}" title="Couleur du texte"></button>`).join('');
  colorsDiv.querySelectorAll('.fmt-color').forEach(btn => {
    btn.addEventListener('mousedown', (e) => e.preventDefault()); // garde le focus texte
    btn.addEventListener('click', () => fmtColor(btn.dataset.color));
  });
  // Empêche la barre de désélectionner l'élément
  document.getElementById('formatBar')?.addEventListener('mousedown', (e) => e.stopPropagation());
}

function getSelectedTextElem() {
  if (state.selected?.kind !== 'element' || !state.currentCase) return null;
  const elem = state.currentCase.elements.find(x => x.id === state.selected.id);
  if (elem && (elem.type === 'text' || elem.type === 'postit')) return elem;
  return null;
}

function showFormatBar(elem) {
  const bar = document.getElementById('formatBar');
  if (!bar) return;
  bar.classList.add('active');
  document.getElementById('fmtSizeVal').textContent = elem.fontSize || (elem.type === 'postit' ? 13 : 14);
  const current = elem.type === 'postit' ? (elem.textColor || '#1a1a2e') : (elem.color || '#f7e896');
  document.querySelectorAll('.fmt-color').forEach(b => b.classList.toggle('active', b.dataset.color === current));
  positionFormatBar();
}

function positionFormatBar() {
  const bar = document.getElementById('formatBar');
  const elem = getSelectedTextElem();
  if (!bar || !bar.classList.contains('active')) return;
  if (!elem) { hideFormatBar(); return; }
  const el = document.querySelector(`.board-element[data-id="${elem.id}"]`);
  const wrapper = document.getElementById('boardWrapper');
  if (!el || !wrapper) return;
  const wRect = wrapper.getBoundingClientRect();
  const eRect = el.getBoundingClientRect();
  let left = eRect.left - wRect.left + eRect.width / 2 - bar.offsetWidth / 2;
  let top = eRect.top - wRect.top - bar.offsetHeight - 10;
  left = Math.max(6, Math.min(left, wRect.width - bar.offsetWidth - 6));
  if (top < 6) top = eRect.bottom - wRect.top + 10;
  bar.style.left = left + 'px';
  bar.style.top = top + 'px';
}

function hideFormatBar() {
  document.getElementById('formatBar')?.classList.remove('active');
}

function fmtSize(delta) {
  const elem = getSelectedTextElem();
  if (!elem) return;
  const cur = elem.fontSize || (elem.type === 'postit' ? 13 : 14);
  elem.fontSize = Math.max(8, Math.min(64, cur + delta));
  applyTextStyle(elem);
  document.getElementById('fmtSizeVal').textContent = elem.fontSize;
  scheduleSave();
}

function fmtColor(color) {
  const elem = getSelectedTextElem();
  if (!elem) return;
  if (elem.type === 'postit') elem.textColor = color;
  else elem.color = color;
  applyTextStyle(elem);
  document.querySelectorAll('.fmt-color').forEach(b => b.classList.toggle('active', b.dataset.color === color));
  scheduleSave();
}

function applyTextStyle(elem) {
  const el = document.querySelector(`.board-element[data-id="${elem.id}"]`);
  if (!el) return;
  const content = el.querySelector('.postit-content, .board-text-content');
  if (!content) return;
  content.style.fontSize = (elem.fontSize || 14) + 'px';
  content.style.color = elem.type === 'postit' ? (elem.textColor || '#1a1a2e') : (elem.color || '#f7e896');
  positionFormatBar();
}

// ===== AIDE / RACCOURCIS =====
function toggleHelpPanel() {
  document.getElementById('helpPanel')?.classList.toggle('active');
}

// ===== UNDO / REDO =====
function saveUndoState() {
  if (!state.currentCase) return;
  state.undoStack.push({
    elements: JSON.parse(JSON.stringify(state.currentCase.elements)),
    drawings: JSON.parse(JSON.stringify(state.currentCase.drawings)),
  });
  if (state.undoStack.length > 50) state.undoStack.shift();
  state.redoStack = [];
}

function undoAction() {
  if (!state.currentCase || state.undoStack.length === 0) return;
  state.redoStack.push({
    elements: JSON.parse(JSON.stringify(state.currentCase.elements)),
    drawings: JSON.parse(JSON.stringify(state.currentCase.drawings)),
  });
  const prev = state.undoStack.pop();
  state.currentCase.elements = prev.elements;
  state.currentCase.drawings = prev.drawings;
  state.selected = null;
  renderBoard();
  hideFormatBar();
  scheduleSave();
}

function redoAction() {
  if (!state.currentCase || state.redoStack.length === 0) return;
  state.undoStack.push({
    elements: JSON.parse(JSON.stringify(state.currentCase.elements)),
    drawings: JSON.parse(JSON.stringify(state.currentCase.drawings)),
  });
  const next = state.redoStack.pop();
  state.currentCase.elements = next.elements;
  state.currentCase.drawings = next.drawings;
  state.selected = null;
  renderBoard();
  hideFormatBar();
  scheduleSave();
}

// ===== MENU CONTEXTUEL =====
function showContextMenu(x, y) {
  const menu = document.getElementById('contextMenu');
  if (!menu) return;
  menu.style.left = Math.min(x, window.innerWidth - 180) + 'px';
  menu.style.top = Math.min(y, window.innerHeight - 160) + 'px';
  menu.classList.add('active');
}

function hideContextMenu() {
  document.getElementById('contextMenu')?.classList.remove('active');
}

function ctxDeleteSelected() {
  if (state.ctxTargetId && state.currentCase) {
    saveUndoState();
    if (state.ctxTargetKind === 'drawing') {
      state.currentCase.drawings = state.currentCase.drawings.filter(d => d.id !== state.ctxTargetId);
    } else {
      state.currentCase.elements = state.currentCase.elements.filter(x => x.id !== state.ctxTargetId);
    }
    state.selected = null;
    renderBoard();
    hideFormatBar();
    scheduleSave();
  }
  hideContextMenu();
}

function ctxDuplicate() {
  if (!state.currentCase || !state.ctxTargetId) { hideContextMenu(); return; }
  if (state.ctxTargetKind === 'drawing') {
    const d = state.currentCase.drawings.find(x => x.id === state.ctxTargetId);
    if (d) {
      saveUndoState();
      const copy = JSON.parse(JSON.stringify(d));
      copy.id = 'dr_' + Date.now();
      copy.x1 += 30; copy.y1 += 30; copy.x2 += 30; copy.y2 += 30;
      state.currentCase.drawings.push(copy);
      renderBoardDrawing(copy);
      scheduleSave();
    }
  } else {
    const elem = state.currentCase.elements.find(x => x.id === state.ctxTargetId);
    if (elem) {
      saveUndoState();
      const copy = JSON.parse(JSON.stringify(elem));
      copy.id = 'el_' + Date.now();
      copy.x += 30; copy.y += 30;
      state.currentCase.elements.push(copy);
      renderBoard();
      selectElement(copy.id);
      scheduleSave();
    }
  }
  hideContextMenu();
}

function ctxBringToFront() {
  if (!state.currentCase || !state.ctxTargetId) { hideContextMenu(); return; }
  const arr = state.currentCase.elements;
  const idx = arr.findIndex(x => x.id === state.ctxTargetId);
  if (idx >= 0) {
    const [elem] = arr.splice(idx, 1);
    arr.push(elem);
    renderBoard();
    selectElement(elem.id);
    scheduleSave();
  }
  hideContextMenu();
}

function ctxSendToBack() {
  if (!state.currentCase || !state.ctxTargetId) { hideContextMenu(); return; }
  const arr = state.currentCase.elements;
  const idx = arr.findIndex(x => x.id === state.ctxTargetId);
  if (idx >= 0) {
    const [elem] = arr.splice(idx, 1);
    arr.unshift(elem);
    renderBoard();
    selectElement(elem.id);
    scheduleSave();
  }
  hideContextMenu();
}

// ===== RACCOURCIS CLAVIER =====
function handleKeyDown(e) {
  const a = e.target;
  if (a.tagName === 'TEXTAREA' || a.tagName === 'INPUT' || a.tagName === 'SELECT' || a.isContentEditable) return;

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undoAction(); return; }
  if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) { e.preventDefault(); redoAction(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveToStorage(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
    e.preventDefault();
    if (state.currentView === 'detail' && state.selected) {
      state.ctxTargetId = state.selected.id;
      state.ctxTargetKind = state.selected.kind;
      ctxDuplicate();
    }
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;

  if (state.currentView !== 'detail') return;
  const k = e.key.toLowerCase();
  if (k === 'v' || k === 's') setTool('select');
  if (k === 'p' || k === 'h') setTool('pan');
  if (k === 'i') openPhotoPicker();
  if (k === 'y') openVideoModal();
  if (k === 'n') setTool('postit');
  if (k === 'a') setTool('arrow');
  if (k === 'l') setTool('line');
  if (k === 'c') setTool('circle');
  if (k === 't') setTool('text');
  if (e.key === '+' || e.key === '=') zoomIn();
  if (e.key === '-') zoomOut();
  if (e.key === '0') resetZoom();
}

// ===== MODALS =====
function openModal(id) { document.getElementById(id)?.classList.add('active'); }
function closeModal(id) { document.getElementById(id)?.classList.remove('active'); }

let confirmCallback = null;
function showConfirm(message, callback) {
  document.getElementById('confirmMessage').innerHTML = message;
  confirmCallback = callback || null;
  openModal('modalConfirm');
}

function confirmAction() {
  closeModal('modalConfirm');
  if (confirmCallback) { confirmCallback(); confirmCallback = null; }
}

// ===== BASE SUSPECTS (DATABASE) =====
function renderDatabase() {
  const container = document.getElementById('dbList');
  if (!container) return;

  const search = document.getElementById('dbSearchInput')?.value?.toLowerCase() || '';
  const typeF = document.getElementById('dbFilterType')?.value || '';

  let filtered = state.dbEntries.filter(d => {
    if (typeF && d.entryType !== typeF) return false;
    if (search) {
      const s = search.toLowerCase();
      if (!(d.name||'').toLowerCase().includes(s) && !(d.alias||'').toLowerCase().includes(s) && !(d.org||'').toLowerCase().includes(s)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>
        <p>Aucune fiche dans la base</p>
        <p class="empty-sub">Ajoutez des suspects ou organisations</p>
      </div>`;
    return;
  }

  container.innerHTML = filtered.map(d => `
    <div class="db-card">
      <div class="db-card-header">
        <div>
          <div class="db-card-name">${escHtml(d.name)}</div>
          ${d.alias ? `<div class="db-card-alias">"${escHtml(d.alias)}"</div>` : ''}
        </div>
        <span class="db-card-type">${escHtml(d.entryType)}</span>
      </div>
      ${d.description ? `<div class="db-card-desc">${escHtml(d.description)}</div>` : ''}
      <div class="db-card-stats">
        <div class="db-stat">
          <div class="db-stat-val" style="color:${getDangerColor(d.danger||3)}">${d.danger || 3}</div>
          <div class="db-stat-lbl">Dangerosité</div>
        </div>
        ${d.org ? `<div class="db-stat"><div class="db-stat-val" style="font-size:12px;color:var(--accent-red)">${escHtml(d.org)}</div><div class="db-stat-lbl">Organisation</div></div>` : ''}
      </div>
      <div style="display:flex;gap:6px;margin-top:8px">
        <button class="btn btn-sm btn-ghost" onclick="linkDbEntryToCase('${d.id}')">Lier au dossier</button>
        <button class="btn btn-sm btn-ghost" style="color:var(--danger)" onclick="deleteDbEntry('${d.id}')">Supprimer</button>
      </div>
    </div>`).join('');
}

function filterDatabase() { renderDatabase(); }

function openDbModal() {
  openModal('modalDbEntry');
  document.getElementById('dbEntryName').value = '';
  document.getElementById('dbEntryAlias').value = '';
  document.getElementById('dbEntryDesc').value = '';
  document.getElementById('dbEntryOrg').value = '';
  document.getElementById('dbEntryType').value = 'Suspect';
  document.getElementById('dbEntryDanger').value = '3';
  setTimeout(() => document.getElementById('dbEntryName')?.focus(), 100);
}

function confirmDbEntry() {
  const name = document.getElementById('dbEntryName').value.trim();
  if (!name) { alert('Veuillez saisir un nom.'); return; }
  state.dbEntries.push({
    id: 'db_' + Date.now(),
    entryType: document.getElementById('dbEntryType').value,
    name,
    alias: document.getElementById('dbEntryAlias').value.trim(),
    description: document.getElementById('dbEntryDesc').value.trim(),
    org: document.getElementById('dbEntryOrg').value.trim(),
    danger: parseInt(document.getElementById('dbEntryDanger').value) || 3,
    createdAt: new Date().toISOString(),
  });
  saveToStorage();
  updateGangFilter();
  closeModal('modalDbEntry');
  renderDatabase();
}

function deleteDbEntry(id) {
  showConfirm('Supprimer cette fiche de la base ?', () => {
    state.dbEntries = state.dbEntries.filter(x => x.id !== id);
    saveToStorage();
    updateGangFilter();
    renderDatabase();
  });
}

function linkDbEntryToCase(id) {
  if (!state.currentCase) {
    showConfirm('Aucun dossier ouvert. Ouvrez d\'abord un dossier avant de lier un suspect.');
    return;
  }
  const entry = state.dbEntries.find(x => x.id === id);
  if (!entry) return;
  if (!state.currentCase.suspects) state.currentCase.suspects = [];
  state.currentCase.suspects.push({
    uid: genUid('sus'),
    firstName: '',
    lastName: entry.name,
    alias: entry.alias || '',
    description: (entry.description || '') + (entry.org ? ' [Org: ' + entry.org + ']' : ''),
    danger: entry.danger || 0,
    photo: '',
    _dbId: entry.id,
  });
  saveToStorage();
  renderSuspects();
  showConfirm(`<strong>${escHtml(entry.name)}</strong> ajouté aux suspects de l'enquête active.`);
  switchTab('suspects');
}

function linkSuspect() {
  if (state.dbEntries.length === 0) {
    showConfirm('La base suspects est vide. Créer un nouveau dossier dans la base suspects ?', () => { openDbModal(); });
    return;
  }
  const list = state.dbEntries.map(d =>
    `<button class="btn btn-sm" style="justify-content:flex-start;width:100%;border:1px solid var(--border-subtle);background:var(--bg-primary)" onclick="linkDbEntryToCase('${d.id}');closeModal('modalConfirm')">
      <span style="color:var(--accent-red);font-size:9px;margin-right:6px">${escHtml(d.entryType)}</span>
      ${escHtml(d.name)} ${d.alias ? `(${escHtml(d.alias)})` : ''}
    </button>`
  ).join('<div style="height:4px"></div>');
  showConfirm(`Sélectionnez un suspect dans la base :<div style="display:flex;flex-direction:column;gap:4px;max-height:300px;overflow-y:auto;margin-top:10px">${list}</div>`);
}

// ===== EXPORT / IMPORT JSON =====
function exportCaseJSON() {
  if (!state.currentCase) return;
  const data = JSON.stringify(state.currentCase, null, 2);
  downloadFile(data, `LSPD-CID_${state.currentCase.number.replace(/[^A-Z0-9]/g,'_')}.json`, 'application/json');
}

function exportAllJSON() {
  const data = JSON.stringify({ cases: state.cases, dbEntries: state.dbEntries }, null, 2);
  downloadFile(data, `LSPD-CID_backup_${new Date().toISOString().slice(0,10)}.json`, 'application/json');
}

function importJSONFile(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const data = JSON.parse(e.target.result);
      if (data.cases && data.dbEntries) {
        if (data.cases.length > state.cases.length) {
          state.cases = data.cases;
          state.dbEntries = data.dbEntries;
        }
      } else if (data.id && data.number) {
        const exists = state.cases.find(c => c.id === data.id);
        if (!exists) {
          state.cases.unshift(data);
        } else {
          showConfirm(`Le dossier ${escHtml(data.number)} existe déjà. Le remplacer ?`, () => {
            state.cases = state.cases.filter(c => c.id !== data.id);
            state.cases.unshift(data);
            migrateData();
            saveToStorage();
            updateDashboardStats();
            updateGangFilter();
            renderCasesList();
          });
          return;
        }
      }
      migrateData();
      saveToStorage();
      updateDashboardStats();
      updateGangFilter();
      renderCasesList();
      renderDatabase();
    } catch(err) {
      alert('Erreur lors de l\'importation du fichier JSON.');
    }
  };
  reader.readAsText(file);
  event.target.value = '';
}

function downloadFile(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// ===== RAPPORT =====
function generateReport() {
  if (!state.currentCase) return;
  window.print();
}

// ===== NOTES HORODATÉES =====
function addTimestampedNote() {
  const ta = document.getElementById('caseNotes');
  if (!ta) return;
  const now = new Date().toLocaleDateString('fr-FR', {day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
  const prefix = ta.value ? '\n\n' : '';
  ta.value += prefix + `[${now}] `;
  ta.scrollTop = ta.scrollHeight;
  ta.focus();
  saveCurrentCase();
}

// ===== UTILITAIRES =====
function escHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

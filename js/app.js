/* ===================================================================
   LSPD CRIME INVESTIGATION DIVISION — MAIN APPLICATION (REALTIME v2)
=================================================================== */

// ==========================================
// 1. INITIALISATION DE GUN DB (Temps Réel P2P)
// ==========================================
const gun = Gun([
  'https://gun-manhattan.herokuapp.com/gun',
  'https://peer.wall.org/gun'
]);

// Point d'ancrage unique pour la base de données partagée de l'application
const lspdDB = gun.get('lspd_cid_master_shared_db');

// ==========================================
// 2. ÉTAT GLOBAL DE L'APPLICATION (STATE)
// ==========================================
const state = {
  cases: [],
  dbEntries: [],
  currentCaseId: null,
  currentCase: null,
  currentView: 'dashboard',

  // Paramètres de l'espace de travail (Board)
  currentTool: 'select',
  zoom: 1,
  panX: 0,
  panY: 0,

  // États d'interactions
  drawing: null,
  dragging: null,
  resizing: null,
  rotating: null,

  // Sélections & Menus contextuels
  selected: null,
  ctxTargetId: null,
  ctxTargetKind: null,

  // Historique (Local)
  undoStack: [],
  redoStack: [],

  // Configuration visuelle
  postitColorIndex: 0,
  postitColors: ['yellow', 'pink', 'blue', 'green', 'orange', 'purple'],
  pendingImageTarget: null,
  saveTimer: null,
  lastSaveTime: null,
};

const TEXT_COLORS = ['#f7e896', '#ffffff', '#cc2a2a', '#4aba6a', '#6a9ad4', '#f39c12', '#d4b4e8', '#1a1a2e'];

// ==========================================
// 3. INITIALISATION AU CHARGEMENT (DOM)
// ==========================================
document.addEventListener('DOMContentLoaded', () => {
  // Lancement de l'écoute réseau temps réel
  initRealtimeSync();

  // Initialisations de l'interface graphique
  updateDashboardStats();
  updateGangFilter();
  renderCasesList();
  renderDatabase();
  initBoard();
  initFormatBar();

  // Événements globaux clavier et clics
  document.addEventListener('keydown', handleKeyDown);
  
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.context-menu')) hideContextMenu();
    if (!e.target.closest('.help-panel') && !e.target.closest('.help-bubble')) {
      document.getElementById('helpPanel')?.classList.remove('active');
    }
  });

  // Gestion du copier-coller d'images directement sur le board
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

  console.log('[LSPD-CID] Système initialisé et connecté au maillage P2P.');
});

// ==========================================
// 4. MOTEUR DE SYNCHRONISATION EN TEMPS RÉEL
// ==========================================
function initRealtimeSync() {
  // --- ÉCOUTE DES DOSSIERS CRIMINELS ---
  lspdDB.get('cases').on((data) => {
    if (!data) return;
    
    const casesArray = [];
    Object.keys(data).forEach(key => {
      if (key !== '_' && data[key]) {
        try { casesArray.push(JSON.parse(data[key])); } catch(e) {}
      }
    });

    state.cases = casesArray;
    
    // Rafraîchissement des vues globales en arrière-plan
    updateDashboardStats();
    updateGangFilter();
    if (state.currentView === 'cases') renderCasesList();
    
    // Si l'utilisateur est actif sur un dossier en cours de modification distante
    if (state.currentCaseId) {
      const updatedCase = state.cases.find(c => c.id === state.currentCaseId);
      if (updatedCase) {
        state.currentCase = updatedCase;
        
        // Anti-perte de focus : Évite de redessiner si l'utilisateur est en train d'écrire
        const activeEl = document.activeElement;
        const isEditing = activeEl && (activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'INPUT' || activeEl.hasAttribute('contenteditable'));
        
        renderBoard(); // Redessine le tableau (les éléments visuels se synchronisent)
        if (!isEditing) {
          renderSuspects();
          renderProofs();
          renderTimeline();
          renderWitnesses();
        }
      }
    }
    showSaveIndicator();
  });

  // --- ÉCOUTE DE LA BASE DE DONNÉES GLOBALE (SUSPECTS) ---
  lspdDB.get('dbEntries').on((data) => {
    if (!data) return;
    const dbArray = [];
    Object.keys(data).forEach(key => {
      if (key !== '_' && data[key]) {
        try { dbArray.push(JSON.parse(data[key])); } catch(e) {}
      }
    });
    state.dbEntries = dbArray;
    if (state.currentView === 'database') renderDatabase();
  });
}

// Planificateur de sauvegarde (Debounce) pour éviter de saturer le réseau à chaque pixel bougé
function scheduleSave() {
  clearTimeout(state.saveTimer);
  
  const el = document.getElementById('saveIndicator');
  const txt = document.getElementById('saveText');
  if (el && txt) {
    el.classList.remove('saved');
    el.classList.add('saving');
    txt.textContent = 'Synchronisation...';
  }
  
  state.saveTimer = setTimeout(() => saveToStorage(), 400);
}

// Envoi des mutations locales vers le réseau GunDB + sauvegarde locale de secours
function saveToStorage() {
  try {
    localStorage.setItem('lspd_cases', JSON.stringify(state.cases));
    localStorage.setItem('lspd_db', JSON.stringify(state.dbEntries));

    // Envoi sélectif des entités modifiées vers la DB décentralisée
    state.cases.forEach(c => {
      if (c && c.id) lspdDB.get('cases').get(c.id).put(JSON.stringify(c));
    });

    state.dbEntries.forEach(d => {
      if (d && d.id) lspdDB.get('dbEntries').get(d.id).put(JSON.stringify(d));
    });

    showSaveIndicator();
  } catch(e) {
    console.error('[LSPD-CID] Échec de synchronisation réseau :', e);
  }
}

function showSaveIndicator() {
  const el = document.getElementById('saveIndicator');
  const txt = document.getElementById('saveText');
  if (!el || !txt) return;
  el.classList.remove('saving');
  el.classList.add('saved');
  state.lastSaveTime = new Date();
  txt.textContent = 'À jour (Réseau) ' + formatTime(state.lastSaveTime);
}

// ==========================================
// 5. GESTION DES DOSSIERS (CASES)
// ==========================================
function createNewCase() {
  const number = 'CASE-' + Math.floor(1000 + Math.random() * 9000);
  const newCase = {
    id: 'case_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
    number: number,
    title: 'Nouvelle Enquête',
    description: 'Description de l\'affaire...',
    status: 'En cours',
    gang: 'Aucun',
    createdAt: new Date().toISOString(),
    suspects: [],
    proofs: [],
    witnesses: [],
    timeline: [],
    board: {
      items: [],
      links: []
    }
  };

  state.cases.push(newCase);
  saveToStorage();
  openCase(newCase.id);
}

function openCase(id) {
  state.currentCaseId = id;
  state.currentCase = state.cases.find(c => c.id === id);
  if (!state.currentCase) return;

  // Réinitialisation de la caméra du tableau d'enquête
  state.zoom = 1;
  state.panX = 0;
  state.panY = 0;
  state.selected = null;
  state.undoStack = [];
  state.redoStack = [];

  // Mise à jour de l'UI de l'affaire
  document.getElementById('caseTitleDisplay').textContent = state.currentCase.title;
  document.getElementById('caseNumberDisplay').textContent = state.currentCase.number;
  
  // Remplissage des champs d'édition d'en-tête
  document.getElementById('editCaseTitle').value = state.currentCase.title;
  document.getElementById('editCaseStatus').value = state.currentCase.status;
  document.getElementById('editCaseGang').value = state.currentCase.gang;
  document.getElementById('editCaseDesc').value = state.currentCase.description;

  renderBoard();
  renderSuspects();
  renderProofs();
  renderTimeline();
  renderWitnesses();

  showView('detail');
}

function saveCaseDetails() {
  if (!state.currentCase) return;
  state.currentCase.title = document.getElementById('editCaseTitle').value;
  state.currentCase.status = document.getElementById('editCaseStatus').value;
  state.currentCase.gang = document.getElementById('editCaseGang').value;
  state.currentCase.description = document.getElementById('editCaseDesc').value;

  document.getElementById('caseTitleDisplay').textContent = state.currentCase.title;
  
  pushUndo();
  scheduleSave();
}

function deleteCase(id) {
  const c = state.cases.find(x => x.id === id);
  if (!c) return;
  
  showConfirm(`Supprimer définitivement l'affaire <strong>${escHtml(c.number)}</strong> ?<br><br><span style="color:var(--accent-red)">Attention : Cette action effacera le dossier instantanément pour TOUS les agents connectés.</span>`, () => {
    state.cases = state.cases.filter(x => x.id !== id);
    
    // Purge de la référence sur le réseau GunDB
    lspdDB.get('cases').get(id).put(null);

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

// ==========================================
// 6. MODULE DU TABLEAU D'ENQUÊTE (BOARD)
// ==========================================
function initBoard() {
  const wrapper = document.getElementById('boardWrapper');
  const content = document.getElementById('boardContent');
  if (!wrapper || !content) return;

  // Intercepter la molette pour gérer le zoom progressif centrable
  wrapper.addEventListener('wheel', (e) => {
    e.preventDefault();
    const zoomFactor = 1.1;
    const oldZoom = state.zoom;
    
    if (e.deltaY < 0) state.zoom = Math.min(state.zoom * zoomFactor, 3);
    else state.zoom = Math.max(state.zoom / zoomFactor, 0.2);

    // Ajustement du panoramique pour zoomer précisément sur le pointeur de la souris
    const rect = wrapper.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    state.panX = mouseX - (mouseX - state.panX) * (state.zoom / oldZoom);
    state.panY = mouseY - (mouseY - state.panY) * (state.zoom / oldZoom);

    applyBoardTransform();
  }, { passive: false });

  // Événements pointeurs de manipulation de l'espace (Souris & Trackpad)
  wrapper.addEventListener('mousedown', (e) => {
    if (e.button === 1 || state.currentTool === 'pan' || e.target === wrapper || e.target === content || e.target.classList.contains('links-svg')) {
      state.drawing = { type: 'pan', startX: e.clientX, startY: e.clientY, initX: state.panX, initY: state.panY };
      wrapper.style.cursor = 'grabbing';
      return;
    }
  });

  document.addEventListener('mousemove', (e) => {
    if (state.drawing && state.drawing.type === 'pan') {
      const dx = e.clientX - state.drawing.startX;
      const dy = e.clientY - state.drawing.startY;
      state.panX = state.drawing.initX + dx;
      state.panY = state.drawing.initY + dy;
      applyBoardTransform();
      return;
    }
    handleItemDragAndResize(e);
  });

  document.addEventListener('mouseup', () => {
    if (state.drawing && state.drawing.type === 'pan') {
      wrapper.style.cursor = state.currentTool === 'pan' ? 'grab' : 'default';
    }
    state.drawing = null;
    if (state.dragging || state.resizing || state.rotating) {
      state.dragging = null;
      state.resizing = null;
      state.rotating = null;
      scheduleSave();
    }
  });
}

function applyBoardTransform() {
  const content = document.getElementById('boardContent');
  if (content) {
    content.style.transform = `translate(${state.panX}px, ${state.panY}px) scale(${state.zoom})`;
  }
}

// --- Rendu complet des Items & Fils de connexion ---
function renderBoard() {
  if (state.currentView !== 'detail' || !state.currentCase) return;
  const content = document.getElementById('boardContent');
  if (!content) return;

  // Préservation ou création des calques de fond (SVG pour les liens)
  let svg = content.querySelector('.links-svg');
  if (!svg) {
    svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'links-svg');
    content.appendChild(svg);
  }
  svg.innerHTML = ''; // Clear des lignes existantes

  // Suppression propre des items orphelins du DOM pour éviter la duplication
  const currentItemIds = (state.currentCase.board.items || []).map(i => i.id);
  content.querySelectorAll('.board-item').forEach(el => {
    if (!currentItemIds.includes(el.dataset.id)) el.remove();
  });

  const items = state.currentCase.board.items || [];
  const links = state.currentCase.board.links || [];

  // Rendu de chaque composant du tableau
  items.forEach(item => {
    let el = content.querySelector(`.board-item[data-id="${item.id}"]`);
    if (!el) {
      el = document.createElement('div');
      el.className = `board-item ${item.type}-item`;
      el.dataset.id = item.id;
      setupItemInteractionEvents(el, item);
      content.appendChild(el);
    }

    // Mise à jour structurelle et positionnelle
    el.style.left = `${item.x}px`;
    el.style.top = `${item.y}px`;
    el.style.width = item.w ? `${item.w}px` : '';
    el.style.height = item.h ? `${item.h}px` : '';
    el.style.transform = `rotate(${item.rotation || 0}deg)`;
    el.style.zIndex = item.zIndex || 10;

    if (state.selected && state.selected.id === item.id) el.classList.add('selected');
    else el.classList.remove('selected');

    // Injection de gabarits HTML selon la nature de la carte d'enquête
    injectItemTemplate(el, item);
  });

  // Rendu géométrique des liaisons filaires (Lignes Rouges de l'enquête)
  links.forEach(link => {
    const fromItem = items.find(i => i.id === link.from);
    const toItem = items.find(i => i.id === link.to);
    if (!fromItem || !toItem) return;

    // Calcul géométrique du centre des boites d'éléments pour ancrer les lignes
    const fW = fromItem.w || 200, fH = fromItem.h || 150;
    const tW = toItem.w || 200, tH = toItem.h || 150;
    const x1 = fromItem.x + fW / 2;
    const y1 = fromItem.y + fH / 2;
    const x2 = toItem.x + tW / 2;
    const y2 = toItem.y + tH / 2;

    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('class', 'board-link-group');
    g.dataset.from = link.from;
    g.dataset.to = link.to;

    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', x1);
    line.setAttribute('y1', y1);
    line.setAttribute('x2', x2);
    line.setAttribute('y2', y2);
    line.setAttribute('stroke', link.color || '#cc2a2a');
    line.setAttribute('stroke-width', (link.thickness || 3) * (state.selected === link ? 1.5 : 1));
    if (link.style === 'dashed') line.setAttribute('stroke-dasharray', '8,5');

    // Détecteur de clic étendu sur le fil pour faciliter sa sélection
    const hitline = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    hitline.setAttribute('x1', x1); hitline.setAttribute('y1', y1);
    hitline.setAttribute('x2', x2); hitline.setAttribute('y2', y2);
    hitline.setAttribute('stroke', 'transparent');
    hitline.setAttribute('stroke-width', 15);
    hitline.style.cursor = 'pointer';

    hitline.addEventListener('click', (e) => {
      e.stopPropagation();
      state.selected = link;
      renderBoard();
      openFormatBar('link', link);
    });

    hitline.addEventListener('contextmenu', (e) => {
      e.preventDefault(); e.stopPropagation();
      state.ctxTargetId = `${link.from}___${link.to}`;
      state.ctxTargetKind = 'link';
      showContextMenu(e.clientX, e.clientY);
    });

    g.appendChild(line);
    g.appendChild(hitline);
    svg.appendChild(g);
  });
}

// Injecteur de gabarits internes
function injectItemTemplate(el, item) {
  if (item.type === 'postit') {
    el.className = `board-item postit-item color-${item.color || 'yellow'}`;
    el.innerHTML = `<textarea placeholder="Écrire une note...">${escHtml(item.content || '')}</textarea>`;
    const tx = el.querySelector('textarea');
    tx.style.color = item.textColor || '';
    tx.style.fontSize = item.fontSize ? `${item.fontSize}px` : '';
    tx.oninput = (e) => { item.content = e.target.value; scheduleSave(); };
  } 
  else if (item.type === 'photo') {
    el.innerHTML = `
      <div class="photo-frame">
        <img src="${item.src || 'assets/placeholder-suspect.jpg'}" draggable="false">
        <div class="photo-caption" contenteditable="true" placeholder="Légende...">${escHtml(item.caption || '')}</div>
      </div>
      <div class="resize-handle"></div><div class="rotate-handle"></div>`;
    el.querySelector('.photo-caption').oninput = (e) => { item.caption = e.target.innerText; scheduleSave(); };
  }
  else if (item.type === 'text') {
    el.innerHTML = `<div class="text-block-inner" contenteditable="true" placeholder="Texte libre...">${item.content || ''}</div>`;
    const inner = el.querySelector('.text-block-inner');
    inner.style.color = item.textColor || '#ffffff';
    inner.style.fontSize = item.fontSize ? `${item.fontSize}px` : '20px';
    inner.style.fontWeight = item.fontWeight || 'normal';
    inner.oninput = (e) => { item.content = e.target.innerHTML; scheduleSave(); };
  }
}

// --- Système d'interactions physiques de la souris sur les cartes ---
function setupItemInteractionEvents(el, item) {
  el.addEventListener('mousedown', (e) => {
    if (state.currentTool === 'pan' || e.button === 1) return;
    
    // Détection d'ancrage de lien
    if (state.currentTool === 'link') {
      e.stopPropagation();
      if (!state.drawing) {
        state.drawing = { type: 'link-connect', fromId: item.id };
        el.classList.add('link-source');
      } else if (state.drawing.type === 'link-connect' && state.drawing.fromId !== item.id) {
        createNewLinkBetweenItems(state.drawing.fromId, item.id);
        document.querySelector('.link-source')?.classList.remove('link-source');
        state.drawing = null;
      }
      return;
    }

    e.stopPropagation();
    state.selected = item;
    openFormatBar(item.type, item);
    renderBoard();

    // Tri de la profondeur visuelle (Mise au premier plan de l'élément cliqué)
    const items = state.currentCase.board.items || [];
    const maxZ = items.reduce((max, i) => Math.max(max, i.zIndex || 10), 10);
    item.zIndex = maxZ + 1;
    el.style.zIndex = item.zIndex;

    // Détection poignée de redimensionnement
    if (e.target.classList.contains('resize-handle')) {
      state.resizing = { item, startX: e.clientX, startY: e.clientY, startW: item.w || 200, startH: item.h || 150 };
      return;
    }
    // Détection poignée de rotation
    if (e.target.classList.contains('rotate-handle')) {
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      state.rotating = { item, cx, cy, startAngle: item.rotation || 0, startMouseAngle: Math.atan2(e.clientY - cy, e.clientX - cx) };
      return;
    }

    // Comportement par défaut : Drag & Drop de l'élément entier
    if (e.target.tagName !== 'TEXTAREA' && !e.target.hasAttribute('contenteditable')) {
      state.dragging = { item, startX: e.clientX, startY: e.clientY, initX: item.x, initY: item.y };
    }
  });

  el.addEventListener('contextmenu', (e) => {
    e.preventDefault(); e.stopPropagation();
    state.ctxTargetId = item.id;
    state.ctxTargetKind = 'item';
    showContextMenu(e.clientX, e.clientY);
  });
}

function handleItemDragAndResize(e) {
  if (state.dragging) {
    const dx = (e.clientX - state.dragging.startX) / state.zoom;
    const dy = (e.clientY - state.dragging.startY) / state.zoom;
    state.dragging.item.x = state.dragging.initX + dx;
    state.dragging.item.y = state.dragging.initY + dy;
    
    const el = document.querySelector(`.board-item[data-id="${state.dragging.item.id}"]`);
    if (el) {
      el.style.left = `${state.dragging.item.x}px`;
      el.style.top = `${state.dragging.item.y}px`;
    }
    // Rafraîchir les lignes pendant le déplacement de la boite
    renderBoard();
  }
  else if (state.resizing) {
    const dx = (e.clientX - state.resizing.startX) / state.zoom;
    const dy = (e.clientY - state.resizing.startY) / state.zoom;
    state.resizing.item.w = Math.max(state.resizing.startW + dx, 80);
    state.resizing.item.h = Math.max(state.resizing.startH + dy, 60);
    renderBoard();
  }
  else if (state.rotating) {
    const angle = Math.atan2(e.clientY - state.rotating.cy, e.clientX - state.rotating.cx);
    const diff = angle - state.rotating.startMouseAngle;
    state.rotating.item.rotation = state.rotating.startAngle + diff * (180 / Math.PI);
    renderBoard();
  }
}

// Ajout d'objets sur l'espace de travail
function addBoardItem(type) {
  if (!state.currentCase) return;
  pushUndo();

  // Positionnement au centre relatif de la vue caméra actuelle
  const wrapper = document.getElementById('boardWrapper');
  const cx = (wrapper.clientWidth / 2 - state.panX) / state.zoom - 100;
  const cy = (wrapper.clientHeight / 2 - state.panY) / state.zoom - 75;

  const newItem = {
    id: 'item_' + Date.now() + '_' + Math.random().toString(36).substr(2,4),
    type: type,
    x: cx,
    y: cy,
    zIndex: 10,
    rotation: 0
  };

  if (type === 'postit') {
    newItem.w = 180; newItem.h = 180;
    newItem.color = state.postitColors[state.postitColorIndex % state.postitColors.length];
    state.postitColorIndex++;
    newItem.content = '';
  } else if (type === 'photo') {
    newItem.w = 220; newItem.h = 240;
    newItem.src = ''; newItem.caption = '';
    // Déclencheur immédiat du sélecteur de fichier d'image pour confort d'utilisation
    state.pendingImageTarget = newItem.id;
    setTimeout(() => document.getElementById('boardImageFileInput')?.click(), 50);
  } else if (type === 'text') {
    newItem.w = 250; newItem.h = 60;
    newItem.content = 'Nouveau texte';
    newItem.fontSize = 24;
    newItem.textColor = '#ffffff';
  }

  if (!state.currentCase.board.items) state.currentCase.board.items = [];
  state.currentCase.board.items.push(newItem);
  
  renderBoard();
  scheduleSave();
}

function createNewLinkBetweenItems(fromId, toId) {
  if (!state.currentCase) return;
  if (!state.currentCase.board.links) state.currentCase.board.links = [];
  
  // Anti-duplication des liens existants
  const linkExists = state.currentCase.board.links.some(l => (l.from === fromId && l.to === toId) || (l.from === toId && l.to === fromId));
  if (linkExists) return;

  const newLink = { from: fromId, to: toId, color: '#cc2a2a', style: 'solid', thickness: 3 };
  state.currentCase.board.links.push(newLink);
  pushUndo();
  renderBoard();
  scheduleSave();
}

function triggerBoardImageUpload(e) {
  const file = e.target.files?.[0];
  if (file) importImageFileToBoard(file);
  e.target.value = '';
}

function importImageFileToBoard(file) {
  const reader = new FileReader();
  reader.onload = (event) => {
    const base64 = event.target.result;
    if (state.pendingImageTarget) {
      // Assignation sur une boite photo déjà créée à la volée
      const item = state.currentCase.board.items.find(i => i.id === state.pendingImageTarget);
      if (item) item.src = base64;
      state.pendingImageTarget = null;
    } else {
      // Création spontanée par copier-coller ou glisser-déposer de fichier
      pushUndo();
      const wrapper = document.getElementById('boardWrapper');
      const cx = (wrapper.clientWidth / 2 - state.panX) / state.zoom - 110;
      const cy = (wrapper.clientHeight / 2 - state.panY) / state.zoom - 120;
      state.currentCase.board.items.push({
        id: 'item_' + Date.now(),
        type: 'photo',
        x: cx, y: cy, w: 220, h: 240, rotation: 0, zIndex: 12,
        src: base64, caption: file.name || ''
      });
    }
    renderBoard();
    scheduleSave();
  };
  reader.readAsDataURL(file);
}

// ==========================================
// 7. BARRE FORMATIQUE DYNAMIQUE (CONTEXTUELLE)
// ==========================================
function initFormatBar() {
  const bar = document.getElementById('formatBar');
  if (!bar) return;

  bar.querySelector('.fb-btn-bold')?.addEventListener('click', () => {
    if (!state.selected || state.selected.type !== 'text') return;
    state.selected.fontWeight = state.selected.fontWeight === 'bold' ? 'normal' : 'bold';
    renderBoard(); scheduleSave();
  });

  bar.querySelector('.fb-btn-font-plus')?.addEventListener('click', () => {
    if (!state.selected) return;
    state.selected.fontSize = (state.selected.fontSize || (state.selected.type==='text'?24:16)) + 2;
    renderBoard(); scheduleSave();
  });

  bar.querySelector('.fb-btn-font-minus')?.addEventListener('click', () => {
    if (!state.selected) return;
    state.selected.fontSize = Math.max((state.selected.fontSize || (state.selected.type==='text'?24:16)) - 2, 10);
    renderBoard(); scheduleSave();
  });

  // Génération des cercles de palettes colorimétriques de l'inspecteur
  const pText = bar.querySelector('.fb-palette-text');
  if (pText) {
    pText.innerHTML = TEXT_COLORS.map(c => `<div class="fb-color-dot" style="background:${c}" data-color="${c}"></div>`).join('');
    pText.addEventListener('click', (e) => {
      const dot = e.target.closest('.fb-color-dot');
      if (!dot || !state.selected) return;
      state.selected.textColor = dot.dataset.color;
      renderBoard(); scheduleSave();
    });
  }

  const pPostit = bar.querySelector('.fb-palette-postit');
  if (pPostit) {
    pPostit.addEventListener('click', (e) => {
      const dot = e.target.closest('.fb-postit-dot');
      if (!dot || !state.selected) return;
      state.selected.color = dot.dataset.color;
      renderBoard(); scheduleSave();
    });
  }

  const pLink = bar.querySelector('.fb-palette-link');
  if (pLink) {
    pLink.addEventListener('click', (e) => {
      const dot = e.target.closest('.fb-link-dot');
      if (!dot || !state.selected) return;
      state.selected.color = dot.dataset.color;
      renderBoard(); scheduleSave();
    });
  }

  bar.querySelector('.fb-btn-style-solid')?.addEventListener('click', () => {
    if (state.selected && state.selected.from) { state.selected.style = 'solid'; renderBoard(); scheduleSave(); }
  });
  bar.querySelector('.fb-btn-style-dashed')?.addEventListener('click', () => {
    if (state.selected && state.selected.from) { state.selected.style = 'dashed'; renderBoard(); scheduleSave(); }
  });
  bar.querySelector('.fb-btn-thick-plus')?.addEventListener('click', () => {
    if (state.selected && state.selected.from) { state.selected.thickness = Math.min((state.selected.thickness||3)+1, 10); renderBoard(); scheduleSave(); }
  });
  bar.querySelector('.fb-btn-thick-minus')?.addEventListener('click', () => {
    if (state.selected && state.selected.from) { state.selected.thickness = Math.max((state.selected.thickness||3)-1, 1); renderBoard(); scheduleSave(); }
  });
}

function openFormatBar(kind, object) {
  const bar = document.getElementById('formatBar');
  if (!bar) return;
  bar.classList.add('active');
  bar.dataset.mode = kind;
}

function closeFormatBar() {
  document.getElementById('formatBar')?.classList.remove('active');
}

// ==========================================
// 8. CRÉATION DES MENUS CONTEXTUELS SOURIS
// ==========================================
function showContextMenu(x, y) {
  const menu = document.getElementById('contextMenu');
  if (!menu) return;
  menu.style.left = `${x}px`;
  menu.style.top = `${y}px`;
  menu.classList.add('active');
}

function hideContextMenu() {
  document.getElementById('contextMenu')?.classList.remove('active');
}

function executeContextDelete() {
  hideContextMenu();
  if (!state.currentCase || !state.ctxTargetId) return;

  pushUndo();
  if (state.ctxTargetKind === 'item') {
    state.currentCase.board.items = (state.currentCase.board.items || []).filter(i => i.id !== state.ctxTargetId);
    // Nettoyer en cascade les fils liés à cet objet supprimé
    state.currentCase.board.links = (state.currentCase.board.links || []).filter(l => l.from !== state.ctxTargetId && l.to !== state.ctxTargetId);
    if (state.selected && state.selected.id === state.ctxTargetId) { state.selected = null; closeFormatBar(); }
  } 
  else if (state.ctxTargetKind === 'link') {
    const [from, to] = state.ctxTargetId.split('___');
    state.currentCase.board.links = (state.currentCase.board.links || []).filter(l => !(l.from === from && l.to === to));
    if (state.selected && state.selected.from === from && state.selected.to === to) { state.selected = null; closeFormatBar(); }
  }

  state.ctxTargetId = null; state.ctxTargetKind = null;
  renderBoard();
  scheduleSave();
}

// ==========================================
// 9. MODULES ANNEXES (SUSPECTS, PREUVES, TIMELINE)
// ==========================================
function renderSuspects() {
  const container = document.getElementById('suspectsContainer');
  if (!container || !state.currentCase) return;
  container.innerHTML = (state.currentCase.suspects || []).map((s, idx) => `
    <div class="card card-suspect unique-card-suspect">
      <div class="card-delete-btn" onclick="deleteSuspect(${idx})">×</div>
      <img src="${s.photo || 'assets/placeholder-suspect.jpg'}" class="suspect-avatar" onclick="triggerSuspectPhotoUpload(${idx})">
      <input type="text" class="card-inline-input name-input" value="${escHtml(s.name)}" placeholder="Nom du suspect" oninput="updateSuspectField(${idx}, 'name', this.value)">
      <div class="suspect-meta-row">
        <strong>Statut :</strong>
        <select class="card-inline-select" onchange="updateSuspectField(${idx}, 'status', this.value)">
          <option value="En fuite" ${s.status==='En fuite'?'selected':''}>En fuite</option>
          <option value="Détention" ${s.status==='Détention'?'selected':''}>Détention</option>
          <option value="Inconnu" ${s.status==='Inconnu'?'selected':''}>Inconnu</option>
          <option value="Abattu" ${s.status==='Abattu'?'selected':''}>Abattu</option>
        </select>
      </div>
      <div class="suspect-meta-row">
        <strong>Téléphone :</strong>
        <input type="text" class="card-inline-input" value="${escHtml(s.phone || '')}" placeholder="N°" oninput="updateSuspectField(${idx}, 'phone', this.value)">
      </div>
      <textarea class="card-inline-textarea" placeholder="Notes, affiliations, véhicules..." oninput="updateSuspectField(${idx}, 'notes', this.value)">${escHtml(s.notes || '')}</textarea>
    </div>
  `).join('');
}

function addSuspect() {
  if (!state.currentCase) return;
  if (!state.currentCase.suspects) state.currentCase.suspects = [];
  state.currentCase.suspects.push({ name: 'Nouveau Suspect', status: 'Inconnu', phone: '', notes: '', photo: '' });
  renderSuspects(); scheduleSave();
}

function updateSuspectField(idx, field, val) {
  if (state.currentCase?.suspects?.[idx]) {
    state.currentCase.suspects[idx][field] = val;
    scheduleSave();
  }
}

function deleteSuspect(idx) {
  if (state.currentCase?.suspects) {
    state.currentCase.suspects.splice(idx, 1);
    renderSuspects(); scheduleSave();
  }
}

function triggerSuspectPhotoUpload(idx) {
  const input = document.getElementById('suspectImageFileInput');
  if (!input) return;
  input.onchange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (ev) => {
        updateSuspectField(idx, 'photo', ev.target.result);
        renderSuspects();
      };
      reader.readAsDataURL(file);
    }
  };
  input.click();
}

// --- MODULES PREUVES (PROOFS) ---
function renderProofs() {
  const container = document.getElementById('proofsContainer');
  if (!container || !state.currentCase) return;
  container.innerHTML = (state.currentCase.proofs || []).map((p, idx) => `
    <div class="card proof-card unique-proof-card">
      <div class="card-delete-btn" onclick="deleteProof(${idx})">×</div>
      <input type="text" class="card-inline-input proof-title-input" value="${escHtml(p.title)}" placeholder="Réf Preuve" oninput="updateProofField(${idx}, 'title', this.value)">
      <div class="suspect-meta-row">
        <strong>Type :</strong>
        <input type="text" class="card-inline-input" value="${escHtml(p.type || '')}" placeholder="ex: Arme, Empreinte" oninput="updateProofField(${idx}, 'type', this.value)">
      </div>
      <div class="suspect-meta-row">
        <strong>Saisie par :</strong>
        <input type="text" class="card-inline-input" value="${escHtml(p.agent || '')}" placeholder="Matricule" oninput="updateProofField(${idx}, 'agent', this.value)">
      </div>
      <textarea class="card-inline-textarea" placeholder="Description de l'indice et scellé..." oninput="updateProofField(${idx}, 'notes', this.value)">${escHtml(p.notes || '')}</textarea>
    </div>
  `).join('');
}

function addProof() {
  if (!state.currentCase) return;
  if (!state.currentCase.proofs) state.currentCase.proofs = [];
  state.currentCase.proofs.push({ title: 'SCELLÉ N°', type: '', agent: '', notes: '' });
  renderProofs(); scheduleSave();
}

function updateProofField(idx, field, val) {
  if (state.currentCase?.proofs?.[idx]) {
    state.currentCase.proofs[idx][field] = val;
    scheduleSave();
  }
}

function deleteProof(idx) {
  if (state.currentCase?.proofs) {
    state.currentCase.proofs.splice(idx, 1);
    renderProofs(); scheduleSave();
  }
}

// --- MODULE TIMELINE (FIL DES ÉVÉNEMENTS) ---
function renderTimeline() {
  const container = document.getElementById('timelineContainer');
  if (!container || !state.currentCase) return;
  container.innerHTML = (state.currentCase.timeline || []).map((t, idx) => `
    <div class="timeline-item unique-timeline-item">
      <div class="card-delete-btn" onclick="deleteTimelineItem(${idx})">×</div>
      <input type="text" class="timeline-date-input" value="${escHtml(t.date)}" placeholder="JJ/MM/AAAA HH:MM" oninput="updateTimelineField(${idx}, 'date', this.value)">
      <div class="timeline-content-box">
        <input type="text" class="timeline-title-input" value="${escHtml(t.title)}" placeholder="Événement marquante" oninput="updateTimelineField(${idx}, 'title', this.value)">
        <textarea placeholder="Détails du fait..." oninput="updateTimelineField(${idx}, 'desc', this.value)">${escHtml(t.desc || '')}</textarea>
      </div>
    </div>
  `).join('');
}

function addTimelineItem() {
  if (!state.currentCase) return;
  if (!state.currentCase.timeline) state.currentCase.timeline = [];
  state.currentCase.timeline.push({ date: '10/07/2026 22:00', title: 'Fait constaté', desc: '' });
  renderTimeline(); scheduleSave();
}

function updateTimelineField(idx, field, val) {
  if (state.currentCase?.timeline?.[idx]) {
    state.currentCase.timeline[idx][field] = val;
    scheduleSave();
  }
}

// --- MODULE TÉMOINS (WITNESSES) ---
function renderWitnesses() {
  const container = document.getElementById('witnessesContainer');
  if (!container || !state.currentCase) return;
  container.innerHTML = (state.currentCase.witnesses || []).map((w, idx) => `
    <div class="card unique-witness-card">
      <div class="card-delete-btn" onclick="deleteWitness(${idx})">×</div>
      <input type="text" class="card-inline-input name-input" value="${escHtml(w.name)}" placeholder="Identité" oninput="updateWitnessField(${idx}, 'name', this.value)">
      <div class="suspect-meta-row">
        <strong>Contact :</strong>
        <input type="text" class="card-inline-input" value="${escHtml(w.contact || '')}" placeholder="Téléphone / Adresse" oninput="updateWitnessField(${idx}, 'contact', this.value)">
      </div>
      <textarea class="card-inline-textarea" placeholder="Dépositions clés..." oninput="updateWitnessField(${idx}, 'statement', this.value)">${escHtml(w.statement || '')}</textarea>
    </div>
  `).join('');
}

function addWitness() {
  if (!state.currentCase) return;
  if (!state.currentCase.witnesses) state.currentCase.witnesses = [];
  state.currentCase.witnesses.push({ name: 'Nouveau Témoin', contact: '', statement: '' });
  renderWitnesses(); scheduleSave();
}

function updateWitnessField(idx, field, val) {
  if (state.currentCase?.witnesses?.[idx]) {
    state.currentCase.witnesses[idx][field] = val;
    scheduleSave();
  }
}

function deleteWitness(idx) {
  if (state.currentCase?.witnesses) {
    state.currentCase.witnesses.splice(idx, 1);
    renderWitnesses(); scheduleSave();
  }
}

function deleteTimelineItem(idx) {
  if (state.currentCase?.timeline) {
    state.currentCase.timeline.splice(idx, 1);
    renderTimeline(); scheduleSave();
  }
}

// ==========================================
// 10. BASE DE DONNÉES SYNCHRONISÉE (DATABASE)
// ==========================================
function renderDatabase() {
  const grid = document.getElementById('dbGrid');
  if (!grid) return;
  
  const search = document.getElementById('dbSearchInput')?.value.toLowerCase() || '';

  const filtered = state.dbEntries.filter(e => {
    return (e.name || '').toLowerCase().includes(search) || 
           (e.gang || '').toLowerCase().includes(search) || 
           (e.danger || '').toLowerCase().includes(search);
  });

  grid.innerHTML = filtered.map(e => `
    <div class="db-row">
      <div><strong>${escHtml(e.name)}</strong></div>
      <div><span class="badge badge-gang">${escHtml(e.gang || 'Indépendant')}</span></div>
      <div><span class="badge danger-${(e.danger || 'low').toLowerCase()}">${escHtml(e.danger || 'Faible')}</span></div>
      <div style="font-size: 0.85rem; color: #a2a2ba;">${escHtml(e.records || 'Casier vierge')}</div>
      <div style="text-align:right;">
        <button class="btn btn-secondary btn-sm" style="padding:4px 8px;" onclick="deleteDbEntry('${e.id}')">Purger</button>
      </div>
    </div>
  `).join('');
}

function openAddDbModal() {
  document.getElementById('dbModal')?.classList.add('active');
}

function closeDbModal() {
  document.getElementById('dbModal')?.classList.remove('active');
}

function saveNewDbEntry() {
  const name = document.getElementById('dbInputName').value.trim();
  if (!name) return;

  const entry = {
    id: 'db_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
    name: name,
    gang: document.getElementById('dbInputGang').value,
    danger: document.getElementById('dbInputDanger').value,
    records: document.getElementById('dbInputRecords').value.trim()
  };

  state.dbEntries.push(entry);
  saveToStorage();
  closeDbModal();
  renderDatabase();

  // Reset des inputs de la modale
  document.getElementById('dbInputName').value = '';
  document.getElementById('dbInputRecords').value = '';
}

function deleteDbEntry(id) {
  showConfirm("Retirer ce citoyen de la base de données criminelle ?", () => {
    state.dbEntries = state.dbEntries.filter(x => x.id !== id);
    lspdDB.get('dbEntries').get(id).put(null); // Purge réseau Gun
    saveToStorage();
    renderDatabase();
  });
}

// ==========================================
// 11. TABLEAUX DE BORD & LISTES
// ==========================================
function renderCasesList() {
  const grid = document.getElementById('casesGrid');
  if (!grid) return;

  const filterGang = document.getElementById('filterGangSelect')?.value || 'ALL';
  const filterStatus = document.getElementById('filterStatusSelect')?.value || 'ALL';

  const filtered = state.cases.filter(c => {
    if (filterGang !== 'ALL' && c.gang !== filterGang) return false;
    if (filterStatus !== 'ALL' && c.status !== filterStatus) return false;
    return true;
  });

  if (filtered.length === 0) {
    grid.innerHTML = `<div style="grid-column:1/-1; text-align:center; padding:40px; color:#a2a2ba; font-style:italic;">Aucune affaire ne correspond aux critères.</div>`;
    return;
  }

  grid.innerHTML = filtered.map(c => `
    <div class="case-card unique-case-card">
      <div class="case-card-header">
        <span class="case-number">${escHtml(c.number)}</span>
        <span class="status-tag status-${encodeURIComponent(c.status).toLowerCase()}">${escHtml(c.status)}</span>
      </div>
      <h3 class="case-card-title">${escHtml(c.title)}</h3>
      <p class="case-card-desc">${escHtml(c.description || 'Pas de description...')}</p>
      <div class="case-card-meta">
        <span>Faction : <strong>${escHtml(c.gang || 'Aucun')}</strong></span>
        <span>Suspects : <strong>${c.suspects?.length || 0}</strong></span>
      </div>
      <div class="case-card-actions">
        <button class="btn btn-primary btn-sm" onclick="openCase('${c.id}')">Ouvrir le dossier</button>
        <button class="btn btn-secondary btn-sm" style="border-color:rgba(204,42,42,0.4); color:#ff6b6b;" onclick="deleteCase('${c.id}')">Classer / Supprimer</button>
      </div>
    </div>
  `).join('');
}

function updateDashboardStats() {
  document.getElementById('statTotalCases').textContent = state.cases.length;
  document.getElementById('statActiveCases').textContent = state.cases.filter(c => c.status === 'En cours').length;
  document.getElementById('statSuspects').textContent = state.dbEntries.length;
}

function updateGangFilter() {
  const selects = ['filterGangSelect', 'editCaseGang', 'dbInputGang'];
  const currentGangs = new Set(['Mara Salvatrucha', 'Ballas', 'Families', 'Vagos', 'Cartel', 'Mafia Italienne', 'Bikers']);
  
  state.cases.forEach(c => { if(c.gang) currentGangs.add(c.gang); });
  state.dbEntries.forEach(d => { if(d.gang) currentGangs.add(d.gang); });

  selects.forEach(selId => {
    const el = document.getElementById(selId);
    if (!el) return;
    const oldVal = el.value;

    if (selId === 'filterGangSelect') {
      el.innerHTML = '<option value="ALL">Toutes les factions</option><option value="Aucun">Sans affiliation</option>';
    } else if (selId === 'editCaseGang') {
      el.innerHTML = '<option value="Aucun">Aucun</option>';
    } else {
      el.innerHTML = '<option value="Indépendant">Indépendant</option>';
    }

    Array.from(currentGangs).sort().forEach(g => {
      if(g !== 'Aucun' && g !== 'Indépendant') {
        el.innerHTML += `<option value="${escHtml(g)}">${escHtml(g)}</option>`;
      }
    });
    el.value = oldVal || el.options[0].value;
  });
}

// ==========================================
// 12. ROUTAGE DE L'INTERFACE (VIEWS)
// ==========================================
function showView(viewName) {
  state.currentView = viewName;
  document.querySelectorAll('.view-section').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('.nav-link').forEach(l => l.classList.remove('active'));

  const activeSection = document.getElementById(`${viewName}View`);
  if (activeSection) activeSection.classList.add('active');

  const activeLink = document.querySelector(`.nav-link[onclick="showView('${viewName}')"]`);
  if (activeLink) activeLink.classList.add('active');

  if (viewName === 'cases') {
    renderCasesList();
  } else if (viewName === 'database') {
    renderDatabase();
  } else if (viewName === 'dashboard') {
    updateDashboardStats();
  }

  if (viewName !== 'detail') {
    state.currentCaseId = null;
    state.currentCase = null;
    closeFormatBar();
  }
}

function selectTool(tool) {
  state.currentTool = tool;
  document.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'));
  
  const activeBtn = document.querySelector(`.tool-btn[onclick="selectTool('${tool}')"]`);
  if (activeBtn) activeBtn.classList.add('active');

  const wrapper = document.getElementById('boardWrapper');
  if (!wrapper) return;

  if (tool === 'pan') wrapper.style.cursor = 'grab';
  else if (tool === 'link') wrapper.style.cursor = 'cell';
  else wrapper.style.cursor = 'default';

  // Nettoyage d'une éventuelle source de lien pendante
  if (tool !== 'link') {
    document.querySelector('.link-source')?.classList.remove('link-source');
    state.drawing = null;
  }
}

// ==========================================
// 13. SYSTÈME UNDO / REDO (HISTORIQUE LOCAL)
// ==========================================
function pushUndo() {
  if (!state.currentCase) return;
  // Deep copy de l'état du tableau
  const boardSnapshot = JSON.stringify(state.currentCase.board);
  state.undoStack.push(boardSnapshot);
  state.redoStack = []; // Clean de l'arbre de Redo à chaque nouvelle action
  if (state.undoStack.length > 25) state.undoStack.shift();
}

function executeUndo() {
  if (state.undoStack.length === 0 || !state.currentCase) return;
  const currentSnapshot = JSON.stringify(state.currentCase.board);
  state.redoStack.push(currentSnapshot);

  const previous = state.undoStack.pop();
  state.currentCase.board = JSON.parse(previous);
  renderBoard();
  scheduleSave();
}

function executeRedo() {
  if (state.redoStack.length === 0 || !state.currentCase) return;
  const next = state.redoStack.pop();
  state.undoStack.push(JSON.stringify(state.currentCase.board));
  
  state.currentCase.board = JSON.parse(next);
  renderBoard();
  scheduleSave();
}

function handleKeyDown(e) {
  // Raccourcis claviers système (Undo/Redo via Ctrl+Z / Ctrl+Y)
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    if (document.activeElement.tagName === 'TEXTAREA' || document.activeElement.tagName === 'INPUT') return;
    e.preventDefault(); executeUndo();
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
    if (document.activeElement.tagName === 'TEXTAREA' || document.activeElement.tagName === 'INPUT') return;
    e.preventDefault(); executeRedo();
  }
  // Touche Suppr / Backspace pour effacer l'élément du tableau sélectionné
  if ((e.key === 'Delete' || e.key === 'Backspace') && state.selected && state.currentView === 'detail') {
    const el = document.activeElement;
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' || el.hasAttribute('contenteditable')) return;
    
    pushUndo();
    if (state.selected.from && state.selected.to) {
      // C'est un lien
      state.currentCase.board.links = state.currentCase.board.links.filter(l => l !== state.selected);
    } else {
      // C'est un composant
      state.currentCase.board.items = state.currentCase.board.items.filter(i => i.id !== state.selected.id);
      state.currentCase.board.links = state.currentCase.board.links.filter(l => l.from !== state.selected.id && l.to !== state.selected.id);
    }
    state.selected = null;
    closeFormatBar();
    renderBoard();
    scheduleSave();
  }
}

// ==========================================
// 14. COMPOSANTS D'INTERFACE UTILES (HELPERS)
// ==========================================
function toggleHelpPanel() {
  document.getElementById('helpPanel')?.classList.toggle('active');
}

function showConfirm(htmlMessage, onConfirm) {
  const modal = document.getElementById('confirmModal');
  const body = document.getElementById('confirmModalBody');
  const btn = document.getElementById('confirmModalBtn');
  if (!modal || !body || !btn) return;

  body.innerHTML = htmlMessage;
  modal.classList.add('active');

  btn.onclick = () => {
    onConfirm();
    modal.classList.remove('active');
  };
}

function closeConfirmModal() {
  document.getElementById('confirmModal')?.classList.remove('active');
}

function escHtml(str) {
  if (!str) return '';
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

function formatTime(d) {
  if (!d) return '';
  const pad = (n) => n.toString().padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// Couche de migration logicielle ascendante au cas où
function migrateData() {
  state.cases.forEach(c => {
    if (!c.board) c.board = { items: [], links: [] };
    if (!c.board.items) c.board.items = [];
    if (!c.board.links) c.board.links = [];
    if (!c.suspects) c.suspects = [];
    if (!c.proofs) c.proofs = [];
    if (!c.timeline) c.timeline = [];
    if (!c.witnesses) c.witnesses = [];
  });
}

// ==========================================
// 15. COMPLÉMENTS DE NAVIGATION INTERFACE
// ==========================================
function closeCaseDetail() {
  showView('cases');
}

function handleSearchDb() {
  renderDatabase();
}

function handleSearchCases() {
  renderCasesList();
}

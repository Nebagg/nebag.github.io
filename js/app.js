/* ===================================================================
   LSPD CRIME INVESTIGATION DIVISION — MAIN APPLICATION AMÉLIORÉ
   Pure vanilla JS, localStorage persistence, no dependencies
   Version améliorée avec :
   - Formes liées aux images
   - Post-it avec texte amélioré
   - Texte avec taille et gras
   - Blocs d'indices drag-drop (image, témoignage, interrogatoire, etc.)
=================================================================== */

// ===== APP STATE =====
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
  
  // Drawing state
  drawing: null,
  dragging: null,
  resizing: null,
  rotating: null,
  
  // Undo/Redo stacks
  undoStack: [],
  redoStack: [],
  
  // Post-it color cycling
  postitColorIndex: 0,
  postitColors: ['yellow','pink','blue','green','orange','purple'],
  
  // Text formatting
  currentFontSize: 14,
  currentFontBold: false,
  
  // Save debounce
  saveTimer: null,
  lastSaveTime: null,
};

// ===== INIT =====
document.addEventListener('DOMContentLoaded', () => {
  loadFromStorage();
  updateDashboardStats();
  updateGangFilter();
  renderCasesList();
  renderDatabase();
  
  document.addEventListener('keydown', handleKeyDown);
  initBoard();
  
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.context-menu')) hideContextMenu();
  });
  
  console.log('[LSPD-CID] Application initialisée - Version Améliorée');
});

// ===== STORAGE =====
function loadFromStorage() {
  try {
    const savedCases = localStorage.getItem('lspd_cases');
    const savedDb = localStorage.getItem('lspd_db');
    if (savedCases) state.cases = JSON.parse(savedCases);
    if (savedDb) state.dbEntries = JSON.parse(savedDb);
  } catch(e) {
    console.warn('[LSPD-CID] Erreur chargement storage:', e);
  }
}

function saveToStorage() {
  try {
    localStorage.setItem('lspd_cases', JSON.stringify(state.cases));
    localStorage.setItem('lspd_db', JSON.stringify(state.dbEntries));
    state.lastSaveTime = new Date();
    const indicator = document.getElementById('saveIndicator');
    if (indicator) {
      indicator.classList.add('saved');
      setTimeout(() => indicator.classList.remove('saved'), 1500);
    }
  } catch(e) {
    console.warn('[LSPD-CID] Erreur sauvegarde:', e);
  }
}

function scheduleSave() {
  if (state.saveTimer) clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(saveToStorage, 1000);
}

// ===== VIEW MANAGEMENT =====
function showView(view) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById('view-' + view)?.classList.add('active');
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  document.querySelector(`.nav-btn[data-view="${view}"]`)?.classList.add('active');
  state.currentView = view;
  if (view === 'dashboard') updateDashboardStats();
}

// ===== DASHBOARD =====
function updateDashboardStats() {
  const stats = {
    ouvert: state.cases.filter(c => c.status === 'Ouvert').length,
    enCours: state.cases.filter(c => c.status === 'En cours').length,
    classe: state.cases.filter(c => c.status === 'Classé').length,
    cold: state.cases.filter(c => c.status === 'Cold case').length,
    total: state.cases.length,
    gangs: new Set(state.cases.filter(c => c.gang).map(c => c.gang)).size,
  };
  document.getElementById('stat-ouvert').textContent = stats.ouvert;
  document.getElementById('stat-enCours').textContent = stats.enCours;
  document.getElementById('stat-classe').textContent = stats.classe;
  document.getElementById('stat-cold').textContent = stats.cold;
  document.getElementById('stat-total').textContent = stats.total;
  document.getElementById('stat-gangs').textContent = stats.gangs;
}

// ===== CASES MANAGEMENT =====
function createCase(data) {
  const id = 'case_' + Date.now();
  const now = new Date().toISOString();
  const newCase = {
    id, ...data, id,
    createdAt: now,
    updatedAt: now,
    status: 'Ouvert',
    notes: [],
    suspects: [],
    proofs: [],
    timeline: [],
    witnesses: [],
    elements: [],
    drawings: [],
  };
  state.cases.unshift(newCase);
  state.currentCase = newCase;
  state.currentCaseId = id;
  saveToStorage();
  return newCase;
}

function getCase(id) {
  return state.cases.find(c => c.id === id);
}

function updateCase(id, data) {
  const c = getCase(id);
  if (c) { Object.assign(c, data, { updatedAt: new Date().toISOString() }); scheduleSave(); }
}

function deleteCase(id) {
  state.cases = state.cases.filter(c => c.id !== id);
  if (state.currentCaseId === id) {
    state.currentCaseId = null;
    state.currentCase = null;
  }
  saveToStorage();
}

// ===== DATABASE MANAGEMENT =====
function getDbEntry(id) {
  return state.dbEntries.find(e => e.id === id);
}

function createDbEntry(data) {
  const id = 'db_' + Date.now();
  const entry = { id, ...data, id, createdAt: new Date().toISOString() };
  state.dbEntries.unshift(entry);
  saveToStorage();
  return entry;
}

// ===== MODALS =====
function showModal(id) {
  document.getElementById('modal' + id)?.classList.add('active');
}

function hideModal(id) {
  document.getElementById('modal' + id)?.classList.remove('active');
}

function showConfirm(message, onConfirm) {
  const modal = document.getElementById('modalConfirm');
  modal.querySelector('.modal-body').innerHTML = `<p>${message}</p>`;
  modal.querySelector('.btn-confirm').onclick = () => { hideModal('Confirm'); onConfirm(); };
  showModal('Confirm');
}

// ===== BOARD INTERACTIONS =====
function initBoard() {
  const wrapper = document.getElementById('boardWrapper');
  if (!wrapper) return;
  
  wrapper.addEventListener('mousedown', boardMouseDown);
  wrapper.addEventListener('mousemove', boardMouseMove);
  wrapper.addEventListener('mouseup', boardMouseUp);
  wrapper.addEventListener('mouseleave', boardMouseUp);
}

function getBoardCoords(e) {
  const wrapper = document.getElementById('boardWrapper');
  const rect = wrapper.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left - state.panX) / state.zoom,
    y: (e.clientY - rect.top - state.panY) / state.zoom
  };
}

function boardMouseDown(e) {
  const wrapper = document.getElementById('boardWrapper');
  const transform = document.getElementById('boardTransform');
  
  const clickedEl = e.target.closest('.board-element');
  if (clickedEl) {
    const id = clickedEl.dataset.id;
    if (state.currentTool === 'select') {
      selectElement(id);
      const elem = state.currentCase?.elements?.find(x => x.id === id);
      if (elem) {
        state.dragging = {
          type: 'move',
          id,
          startX: e.clientX,
          startY: e.clientY,
          origX: clickedEl.offsetLeft,
          origY: clickedEl.offsetTop,
        };
      }
    }
    e.stopPropagation();
    return;
  }
  
  deselectAll();
  
  const tool = state.currentTool;
  const { x: boardX, y: boardY } = getBoardCoords(e);
  
  if (tool === 'select') {
    state.dragging = { type: 'pan', startX: e.clientX, startY: e.clientY, origPanX: state.panX, origPanY: state.panY };
  } else if (tool === 'photo') {
    handlePhotoUpload({ target: { files: [null] } });
  } else if (tool === 'postit') {
    addPostit(boardX, boardY);
  } else if (tool === 'text') {
    addTextBox(boardX, boardY);
  } else if (tool === 'indice') {
    showIndiceModal(boardX, boardY);
  } else if (tool === 'arrow' || tool === 'line' || tool === 'circle') {
    state.drawing = { type: tool, startX: boardX, startY: boardY };
    document.getElementById('svgLayer')?.classList.add('drawing-active');
  }
}

function boardMouseMove(e) {
  if (!state.dragging && !state.drawing) return;
  
  const wrapper = document.getElementById('boardWrapper');
  
  if (state.dragging?.type === 'pan') {
    state.panX = state.dragging.origPanX + (e.clientX - state.dragging.startX);
    state.panY = state.dragging.origPanY + (e.clientY - state.dragging.startY);
    applyBoardTransform();
  } else if (state.dragging?.type === 'move') {
    const el = document.querySelector(`.board-element[data-id="${state.dragging.id}"]`);
    if (el) {
      const dx = (e.clientX - state.dragging.startX) / state.zoom;
      const dy = (e.clientY - state.dragging.startY) / state.zoom;
      el.style.left = (state.dragging.origX + dx) + 'px';
      el.style.top = (state.dragging.origY + dy) + 'px';
      
      // Also move attached drawings
      moveAttachedDrawings(state.dragging.id, dx, dy);
    }
  } else if (state.drawing) {
    const { x: boardX, y: boardY } = getBoardCoords(e);
    updateDrawingPreview(boardX, boardY);
  }
}

function boardMouseUp(e) {
  if (state.dragging?.type === 'move') {
    const el = document.querySelector(`.board-element[data-id="${state.dragging.id}"]`);
    if (el) {
      const elem = state.currentCase?.elements?.find(x => x.id === state.dragging.id);
      if (elem) {
        elem.x = el.offsetLeft;
        elem.y = el.offsetTop;
        
        // Update attached drawings positions
        updateAttachedDrawingsPos(state.dragging.id);
        scheduleSave();
      }
    }
  }
  
  if (state.drawing) {
    const { x: boardX, y: boardY } = getBoardCoords(e);
    finishDrawing(boardX, boardY);
    document.getElementById('svgLayer')?.classList.remove('drawing-active');
  }
  
  state.dragging = null;
  state.drawing = null;
}

function moveAttachedDrawings(parentId, dx, dy) {
  (state.currentCase.drawings || []).forEach(d => {
    if (d.attachedTo === parentId) {
      d.x1 += dx;
      d.y1 += dy;
      d.x2 += dx;
      d.y2 += dy;
    }
  });
}

function updateAttachedDrawingsPos(parentId) {
  const parent = state.currentCase?.elements?.find(x => x.id === parentId);
  if (!parent) return;
  
  (state.currentCase.drawings || []).forEach(d => {
    if (d.attachedTo === parentId) {
      d.x1 = parent.x + d.relX1;
      d.y1 = parent.y + d.relY1;
      d.x2 = parent.x + d.relX2;
      d.y2 = parent.y + d.relY2;
    }
  });
}

function applyBoardTransform() {
  const transform = document.getElementById('boardTransform');
  if (transform) {
    transform.style.transform = `scale(${state.zoom}) translate(${state.panX / state.zoom}px, ${state.panY / state.zoom}px)`;
  }
}

function updateDrawingPreview(endX, endY) {
  const svgLayer = document.getElementById('svgLayer');
  let preview = document.getElementById('drawingPreview');
  
  if (!preview) {
    preview = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    preview.id = 'drawingPreview';
    svgLayer.appendChild(preview);
  }
  preview.innerHTML = '';
  
  const startX = state.drawing.startX;
  const startY = state.drawing.startY;
  
  if (state.drawing.type === 'circle') {
    const cx = (startX + endX) / 2;
    const cy = (startY + endY) / 2;
    const rx = Math.abs(endX - startX) / 2;
    const ry = Math.abs(endY - startY) / 2;
    const ell = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse');
    ell.setAttribute('cx', cx);
    ell.setAttribute('cy', cy);
    ell.setAttribute('rx', rx);
    ell.setAttribute('ry', ry);
    ell.setAttribute('stroke', '#cc2a2a');
    ell.setAttribute('stroke-width', '2');
    ell.setAttribute('stroke-dasharray', '5,3');
    ell.setAttribute('fill', 'rgba(204,42,42,0.12)');
    preview.appendChild(ell);
  } else {
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', startX);
    line.setAttribute('y1', startY);
    line.setAttribute('x2', endX);
    line.setAttribute('y2', endY);
    line.setAttribute('stroke', '#cc2a2a');
    line.setAttribute('stroke-width', '2');
    line.setAttribute('stroke-dasharray', '5,3');
    if (state.drawing.type === 'arrow') line.setAttribute('marker-end', 'url(#arrowhead)');
    preview.appendChild(line);
  }
}

function finishDrawing(endX, endY) {
  const preview = document.getElementById('drawingPreview');
  if (preview) preview.remove();
  
  const startX = state.drawing.startX;
  const startY = state.drawing.startY;
  
  if (Math.abs(endX - startX) < 5 && Math.abs(endY - startY) < 5) return;
  
  const id = 'draw_' + Date.now();
  const drawing = {
    id,
    type: state.drawing.type,
    x1: startX,
    y1: startY,
    x2: endX,
    y2: endY,
    attachedTo: null,
  };
  
  // Check if we're drawing on an image
  const { x: midX, y: midY } = { x: (startX + endX) / 2, y: (startY + endY) / 2 };
  const targetImage = findImageAtPoint(midX, midY);
  if (targetImage) {
    drawing.attachedTo = targetImage.id;
    const parent = targetImage;
    drawing.relX1 = startX - parent.x;
    drawing.relY1 = startY - parent.y;
    drawing.relX2 = endX - parent.x;
    drawing.relY2 = endY - parent.y;
  }
  
  state.currentCase.drawings.push(drawing);
  saveUndoState();
  renderBoardDrawing(drawing);
  scheduleSave();
}

function findImageAtPoint(x, y) {
  const images = (state.currentCase.elements || []).filter(e => e.type === 'image');
  for (const img of images) {
    if (x >= img.x && x <= img.x + img.width && y >= img.y && y <= img.y + img.height) {
      return img;
    }
  }
  return null;
}

// ===== TOOL MANAGEMENT =====
function setTool(tool) {
  state.currentTool = tool;
  document.querySelectorAll('.tool-btn[data-tool]').forEach(b => {
    b.classList.toggle('active', b.dataset.tool === tool);
  });
  
  const wrapper = document.getElementById('boardWrapper');
  wrapper?.classList.remove('tool-select', 'tool-pan', 'tool-photo', 'tool-postit', 'tool-text', 'tool-arrow', 'tool-line', 'tool-circle', 'tool-indice');
  wrapper?.classList.add('tool-' + tool);
}

// ===== TEXT FORMATTING =====
function setFontSize(size) {
  state.currentFontSize = size;
  const selected = document.querySelector('.board-element.selected');
  if (selected && selected.contentEditable) {
    selected.style.fontSize = size + 'px';
    const elem = state.currentCase?.elements?.find(x => x.id === selected.dataset.id);
    if (elem) {
      elem.fontSize = size;
      scheduleSave();
    }
  }
}

function toggleBold() {
  state.currentFontBold = !state.currentFontBold;
  const selected = document.querySelector('.board-element.selected');
  if (selected && selected.contentEditable) {
    selected.style.fontWeight = state.currentFontBold ? 'bold' : 'normal';
    const elem = state.currentCase?.elements?.find(x => x.id === selected.dataset.id);
    if (elem) {
      elem.fontBold = state.currentFontBold;
      scheduleSave();
    }
  }
}

// ===== BOARD RENDERING =====
function renderBoard() {
  const layer = document.getElementById('elementsLayer');
  const svgLayer = document.getElementById('svgLayer');
  if (!layer || !svgLayer) return;
  
  layer.innerHTML = '';
  const defs = svgLayer.querySelector('defs');
  svgLayer.innerHTML = '';
  if (defs) svgLayer.appendChild(defs);
  
  (state.currentCase?.elements || []).forEach(elem => {
    if (elem.type === 'image') renderBoardImage(elem);
  });
  
  // Render attached drawings after images
  (state.currentCase?.elements || []).forEach(elem => {
    if (elem.type === 'postit') renderBoardPostit(elem);
    if (elem.type === 'text') renderBoardText(elem);
    if (elem.type === 'indice') renderBoardIndice(elem);
  });
  
  // Render free drawings (not attached)
  (state.currentCase?.drawings || []).forEach(d => {
    if (!d.attachedTo) renderBoardDrawing(d);
  });
  
  // Render attached drawings
  (state.currentCase?.drawings || []).forEach(d => {
    if (d.attachedTo) renderBoardDrawing(d);
  });
  
  applyBoardTransform();
}

// ===== IMAGE RENDERING =====
function renderBoardImage(elem) {
  const layer = document.getElementById('elementsLayer');
  const wrapper = document.createElement('div');
  wrapper.className = 'board-element board-img-wrapper';
  wrapper.dataset.id = elem.id;
  wrapper.style.cssText = `left:${elem.x}px;top:${elem.y}px;width:${elem.width || 200}px`;
  
  const img = document.createElement('img');
  img.src = elem.data;
  img.draggable = false;
  wrapper.appendChild(img);
  
  // Resize handles
  const handles = document.createElement('div');
  handles.className = 'resize-handles';
  handles.innerHTML = '<div class="resize-handle" data-dir="se"></div>';
  wrapper.appendChild(handles);
  
  // Rotate handle
  const rotateHandle = document.createElement('div');
  rotateHandle.className = 'rotate-handle';
  rotateHandle.innerHTML = '↻';
  wrapper.appendChild(rotateHandle);
  
  setupImageInteractions(wrapper, elem);
  layer.appendChild(wrapper);
}

function setupImageInteractions(wrapper, elem) {
  wrapper.addEventListener('mousedown', (e) => {
    if (e.target.closest('.resize-handle') || e.target.closest('.rotate-handle')) return;
    if (state.currentTool === 'select') {
      selectElement(elem.id);
      state.dragging = {
        type: 'move',
        id: elem.id,
        startX: e.clientX,
        startY: e.clientY,
        origX: wrapper.offsetLeft,
        origY: wrapper.offsetTop,
      };
      e.stopPropagation();
    }
  });
  
  const seHandle = wrapper.querySelector('.resize-handle[data-dir="se"]');
  seHandle?.addEventListener('mousedown', (e) => {
    e.stopPropagation();
    state.resizing = {
      id: elem.id,
      startX: e.clientX,
      startY: e.clientY,
      origW: wrapper.offsetWidth,
      origH: wrapper.offsetHeight,
    };
  });
  
  const rotateEl = wrapper.querySelector('.rotate-handle');
  rotateEl?.addEventListener('mousedown', (e) => {
    e.stopPropagation();
    const rect = wrapper.getBoundingClientRect();
    const wrapperRect = document.getElementById('boardWrapper').getBoundingClientRect();
    const cx = rect.left + rect.width / 2 - wrapperRect.left;
    const cy = rect.top + rect.height / 2 - wrapperRect.top;
    const startAngle = Math.atan2(e.clientY - wrapperRect.top - cy, e.clientX - wrapperRect.left - cx);
    state.rotating = {
      id: elem.id,
      startAngle,
      origRotation: elem.rotation || 0,
    };
  });
}

// ===== POST-IT RENDERING (AMÉLIORÉ) =====
function renderBoardPostit(elem) {
  const layer = document.getElementById('elementsLayer');
  const postit = document.createElement('div');
  postit.className = `board-element postit-element postit-${elem.color || 'yellow'}`;
  postit.dataset.id = elem.id;
  postit.style.cssText = `left:${elem.x}px;top:${elem.y}px;width:${elem.width || 180}px`;
  
  const handle = document.createElement('div');
  handle.className = 'postit-handle';
  postit.appendChild(handle);
  
  // Editable content area with more space
  const content = document.createElement('div');
  content.contentEditable = true;
  content.className = 'postit-content';
  content.textContent = elem.text || '';
  content.style.cssText = `
    outline: none;
    min-height: 80px;
    max-height: 300px;
    overflow-y: auto;
    word-break: break-word;
    cursor: text;
    padding: 8px;
    line-height: 1.4;
  `;
  content.addEventListener('blur', () => {
    const el = state.currentCase?.elements?.find(x => x.id === elem.id);
    if (el) { el.text = content.textContent; scheduleSave(); }
  });
  content.addEventListener('mousedown', (e) => { if (state.currentTool === 'select') e.stopPropagation(); });
  postit.appendChild(content);
  
  setupElementDrag(postit);
  layer.appendChild(postit);
}

// ===== TEXT BOX RENDERING (AMÉLIORÉ) =====
function renderBoardText(elem) {
  const layer = document.getElementById('elementsLayer');
  const box = document.createElement('div');
  box.className = 'board-element text-element';
  box.dataset.id = elem.id;
  box.style.cssText = `
    left: ${elem.x}px;
    top: ${elem.y}px;
    min-width: 120px;
    min-height: 30px;
    border: 2px solid rgba(204,42,42,0.6);
    border-radius: 4px;
    background: rgba(20,20,34,0.95);
    padding: 8px 12px;
    font-family: var(--font-mono);
    color: #f7e896;
    cursor: move;
    outline: none;
    white-space: pre-wrap;
    word-break: break-word;
  `;
  box.style.fontSize = (elem.fontSize || 14) + 'px';
  box.style.fontWeight = elem.fontBold ? 'bold' : 'normal';
  
  const content = document.createElement('div');
  content.contentEditable = true;
  content.textContent = elem.text || '';
  content.style.cssText = 'outline: none; cursor: text; color: #f7e896; min-height: 24px;';
  content.addEventListener('blur', () => {
    const el = state.currentCase?.elements?.find(x => x.id === elem.id);
    if (el) { 
      el.text = content.textContent;
      el.fontSize = parseInt(box.style.fontSize);
      el.fontBold = box.style.fontWeight === 'bold';
      scheduleSave();
    }
  });
  content.addEventListener('mousedown', (e) => { if (state.currentTool === 'select') e.stopPropagation(); });
  content.addEventListener('input', () => {
    box.style.minWidth = Math.max(120, content.scrollWidth + 24) + 'px';
  });
  box.appendChild(content);
  
  setupElementDrag(box);
  layer.appendChild(box);
}

// ===== INDICE RENDERING (NOUVEAU!) =====
const indiceColors = {
  image: { bg: 'rgba(90, 120, 200, 0.3)', border: '#4a78c8', icon: '📷' },
  temoignage: { bg: 'rgba(80, 160, 80, 0.3)', border: '#3aa03a', icon: '💬' },
  interrogatoire: { bg: 'rgba(200, 100, 60, 0.3)', border: '#c8643c', icon: '❓' },
  preuve: { bg: 'rgba(180, 80, 180, 0.3)', border: '#b450b4', icon: '🔍' },
  analyse: { bg: 'rgba(80, 160, 160, 0.3)', border: '#50a0a0', icon: '🔬' },
  rapport: { bg: 'rgba(200, 160, 60, 0.3)', border: '#c8a43c', icon: '📄' },
  audio: { bg: 'rgba(160, 80, 160, 0.3)', border: '#a050a0', icon: '🎧' },
  video: { bg: 'rgba(200, 60, 60, 0.3)', border: '#c83c3c', icon: '🎥' },
  document: { bg: 'rgba(160, 140, 100, 0.3)', border: '#a08c64', icon: '📋' },
  autre: { bg: 'rgba(120, 120, 120, 0.3)', border: '#787878', icon: '📌' },
};

function renderBoardIndice(elem) {
  const layer = document.getElementById('elementsLayer');
  const wrapper = document.createElement('div');
  wrapper.className = 'board-element indice-element';
  wrapper.dataset.id = elem.id;
  
  const colors = indiceColors[elem.indiceType] || indiceColors.autre;
  wrapper.style.cssText = `
    left: ${elem.x}px;
    top: ${elem.y}px;
    width: ${elem.width || 240}px;
    min-height: 60px;
    background: ${colors.bg};
    border: 2px solid ${colors.border};
    border-radius: 6px;
    cursor: move;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  `;
  
  // Header with icon and type
  const header = document.createElement('div');
  header.className = 'indice-header';
  header.style.cssText = `
    background: ${colors.border};
    color: #fff;
    padding: 4px 8px;
    font-size: 11px;
    font-weight: bold;
    display: flex;
    align-items: center;
    gap: 6px;
    text-transform: uppercase;
  `;
  header.innerHTML = `<span>${colors.icon}</span><span>${elem.indiceType || 'Indice'}</span>`;
  wrapper.appendChild(header);
  
  // Title
  const title = document.createElement('div');
  title.className = 'indice-title';
  title.contentEditable = true;
  title.textContent = elem.title || '';
  title.style.cssText = `
    padding: 6px 8px;
    font-weight: bold;
    color: #e8e6d9;
    outline: none;
    border-bottom: 1px solid rgba(255,255,255,0.1);
  `;
  title.addEventListener('blur', () => {
    const el = state.currentCase?.elements?.find(x => x.id === elem.id);
    if (el) { el.title = title.textContent; scheduleSave(); }
  });
  wrapper.appendChild(title);
  
  // Content area
  const content = document.createElement('div');
  content.className = 'indice-content';
  content.contentEditable = true;
  content.textContent = elem.content || '';
  content.style.cssText = `
    flex: 1;
    padding: 8px;
    color: #c8c8b8;
    font-size: 12px;
    line-height: 1.5;
    outline: none;
    min-height: 40px;
    max-height: 400px;
    overflow-y: auto;
    word-break: break-word;
  `;
  content.addEventListener('blur', () => {
    const el = state.currentCase?.elements?.find(x => x.id === elem.id);
    if (el) { el.content = content.textContent; scheduleSave(); }
  });
  content.addEventListener('mousedown', (e) => { if (state.currentTool === 'select') e.stopPropagation(); });
  wrapper.appendChild(content);
  
  // Image for image type
  if (elem.indiceType === 'image' && elem.imageData) {
    const imgContainer = document.createElement('div');
    imgContainer.style.cssText = 'padding: 8px; background: rgba(0,0,0,0.3);';
    const img = document.createElement('img');
    img.src = elem.imageData;
    img.style.cssText = 'max-width: 100%; max-height: 200px; display: block;';
    imgContainer.appendChild(img);
    wrapper.insertBefore(imgContainer, content);
  }
  
  setupElementDrag(wrapper);
  layer.appendChild(wrapper);
}

// ===== INDICE MODAL =====
function showIndiceModal(x, y) {
  const modal = document.getElementById('modalIndice') || createIndiceModal();
  modal.classList.add('active');
  modal.dataset.placeX = x;
  modal.dataset.placeY = y;
}

function createIndiceModal() {
  const modal = document.createElement('div');
  modal.className = 'modal-overlay';
  modal.id = 'modalIndice';
  modal.innerHTML = `
    <div class="modal" style="width: 400px;">
      <div class="modal-header">
        <div class="modal-title">Nouvel Indice</div>
        <button class="btn-close" onclick="hideModal('Indice')">✕</button>
      </div>
      <div class="modal-body">
        <div class="field-group">
          <label class="field-label">Type d'indice</label>
          <select class="field-select" id="indiceType">
            <option value="image">📷 Image</option>
            <option value="temoignage">💬 Témoignage</option>
            <option value="interrogatoire">❓ Interrogatoire</option>
            <option value="preuve">🔍 Preuve</option>
            <option value="analyse">🔬 Analyse</option>
            <option value="rapport">📄 Rapport</option>
            <option value="audio">🎧 Audio</option>
            <option value="video">🎥 Vidéo</option>
            <option value="document">📋 Document</option>
            <option value="autre">📌 Autre</option>
          </select>
        </div>
        <div class="field-group">
          <label class="field-label">Titre</label>
          <input type="text" class="field-input" id="indiceTitle" placeholder="Titre de l'indice...">
        </div>
        <div class="field-group">
          <label class="field-label">Contenu / Description</label>
          <textarea class="field-textarea" id="indiceContent" rows="6" placeholder="Description détaillée..."></textarea>
        </div>
        <div class="field-group" id="indiceImageGroup" style="display: none;">
          <label class="field-label">Image</label>
          <input type="file" class="field-input" id="indiceImage" accept="image/*">
          <div id="indiceImagePreview" style="margin-top: 8px;"></div>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary" onclick="hideModal('Indice')">Annuler</button>
        <button class="btn btn-primary" onclick="confirmAddIndice()">Ajouter</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  
  // Image preview on type change
  document.getElementById('indiceType')?.addEventListener('change', (e) => {
    const imageGroup = document.getElementById('indiceImageGroup');
    imageGroup.style.display = e.target.value === 'image' ? 'block' : 'none';
  });
  
  // Image preview
  document.getElementById('indiceImage')?.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (ev) => {
        document.getElementById('indiceImagePreview').innerHTML = 
          `<img src="${ev.target.result}" style="max-width: 100%; max-height: 120px; border-radius: 4px;">`;
      };
      reader.readAsDataURL(file);
    }
  });
  
  return modal;
}

let pendingIndiceImage = null;

function confirmAddIndice() {
  const modal = document.getElementById('modalIndice');
  const x = parseFloat(modal.dataset.placeX);
  const y = parseFloat(modal.dataset.placeY);
  
  const type = document.getElementById('indiceType').value;
  const title = document.getElementById('indiceTitle').value;
  const content = document.getElementById('indiceContent').value;
  
  const fileInput = document.getElementById('indiceImage');
  if (type === 'image' && fileInput.files[0]) {
    const reader = new FileReader();
    reader.onload = (ev) => {
      addIndice(x, y, type, title, content, ev.target.result);
    };
    reader.readAsDataURL(fileInput.files[0]);
  } else {
    addIndice(x, y, type, title, content, null);
  }
  
  hideModal('Indice');
}

function addIndice(x, y, type, title, content, imageData) {
  if (!state.currentCase) return;
  
  const id = 'el_' + Date.now();
  const elem = {
    id,
    type: 'indice',
    indiceType: type,
    title: title,
    content: content,
    imageData: imageData,
    x: x - 120,
    y: y - 50,
    width: 240,
  };
  
  state.currentCase.elements.push(elem);
  saveUndoState();
  renderBoardIndice(elem);
  selectElement(id);
  scheduleSave();
}

// ===== DRAWING RENDERING =====
function renderBoardDrawing(d) {
  const svgLayer = document.getElementById('svgLayer');
  if (!svgLayer) return;
  
  if (d.type === 'arrow' || d.type === 'line') {
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.dataset.id = d.id;
    line.setAttribute('x1', d.x1);
    line.setAttribute('y1', d.y1);
    line.setAttribute('x2', d.x2);
    line.setAttribute('y2', d.y2);
    line.setAttribute('stroke', d.attachedTo ? '#ffcc00' : '#cc2a2a');
    line.setAttribute('stroke-width', d.type === 'arrow' ? '3' : '2');
    line.setAttribute('fill', 'none');
    if (d.type === 'arrow') line.setAttribute('marker-end', 'url(#arrowhead)');
    line.style.pointerEvents = 'stroke';
    line.style.cursor = 'pointer';
    line.addEventListener('click', () => selectElement(d.id));
    svgLayer.appendChild(line);
  } else if (d.type === 'circle') {
    const ell = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse');
    ell.dataset.id = d.id;
    const cx = (d.x1 + d.x2) / 2;
    const cy = (d.y1 + d.y2) / 2;
    const rx = Math.abs(d.x2 - d.x1) / 2;
    const ry = Math.abs(d.y2 - d.y1) / 2;
    ell.setAttribute('cx', cx);
    ell.setAttribute('cy', cy);
    ell.setAttribute('rx', rx);
    ell.setAttribute('ry', ry);
    ell.setAttribute('stroke', d.attachedTo ? '#ffcc00' : '#cc2a2a');
    ell.setAttribute('stroke-width', '3');
    ell.setAttribute('fill', d.attachedTo ? 'rgba(255,204,0,0.15)' : 'rgba(204,42,42,0.12)');
    ell.style.pointerEvents = 'fill';
    ell.style.cursor = 'pointer';
    ell.addEventListener('click', () => selectElement(d.id));
    svgLayer.appendChild(ell);
  }
}

// ===== ELEMENT INTERACTIONS =====
function setupElementDrag(wrapper) {
  wrapper.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('.resize-handle') || e.target.closest('.rotate-handle')) return;
    if (e.target.contentEditable === 'true') return;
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
  });
}

function selectElement(id) {
  deselectAll();
  const el = document.querySelector(`.board-element[data-id="${id}"]`);
  if (el) el.classList.add('selected');
  
  const svgEl = document.getElementById('svgLayer').querySelector(`[data-id="${id}"]`);
  if (svgEl) svgEl.setAttribute('stroke-width', parseFloat(svgEl.getAttribute('stroke-width') || '2') + 1);
}

function deselectAll() {
  document.querySelectorAll('.board-element.selected').forEach(e => e.classList.remove('selected'));
  document.querySelectorAll('#svgLayer [data-id]').forEach(e => {
    if (e.tagName === 'line' || e.tagName === 'ellipse') {
      const orig = e.dataset.origStroke;
      e.setAttribute('stroke-width', orig || (e.tagName === 'ellipse' ? '3' : '2'));
    }
  });
}

function deleteSelected() {
  if (!state.currentCase) return;
  
  const selected = document.querySelector('.board-element.selected');
  if (selected) {
    const id = selected.dataset.id;
    state.currentCase.elements = state.currentCase.elements.filter(x => x.id !== id);
    state.currentCase.drawings = state.currentCase.drawings.filter(d => d.id !== id && d.attachedTo !== id);
    selected.remove();
    scheduleSave();
  }
  
  const svgSelected = document.querySelector('#svgLayer [data-id]');
  if (svgSelected) {
    const id = svgSelected.dataset.id;
    state.currentCase.drawings = state.currentCase.drawings.filter(d => d.id !== id);
    svgSelected.remove();
    scheduleSave();
  }
}

function clearBoard() {
  if (!state.currentCase) return;
  showConfirm('Effacer tous les éléments du tableau d\'enquête ?', () => {
    state.currentCase.elements = [];
    state.currentCase.drawings = [];
    renderBoard();
    scheduleSave();
  });
}

// ===== ADD BOARD ELEMENTS =====
function addPhoto(dataUrl, x, y) {
  if (!state.currentCase) return;
  const id = 'el_' + Date.now();
  const elem = {
    id,
    type: 'image',
    data: dataUrl,
    x: x - 100,
    y: y - 75,
    width: 200,
    height: 150,
    rotation: 0,
  };
  state.currentCase.elements.push(elem);
  saveUndoState();
  renderBoardImage(elem);
  selectElement(id);
  scheduleSave();
}

function addPostit(x, y) {
  if (!state.currentCase) return;
  const color = state.postitColors[state.postitColorIndex];
  const id = 'el_' + Date.now();
  const elem = {
    id,
    type: 'postit',
    text: '',
    color,
    x: x - 90,
    y: y - 50,
    width: 180,
  };
  state.currentCase.elements.push(elem);
  saveUndoState();
  renderBoardPostit(elem);
  selectElement(id);
  scheduleSave();
}

function addTextBox(x, y) {
  if (!state.currentCase) return;
  const id = 'el_' + Date.now();
  const elem = {
    id,
    type: 'text',
    text: '',
    x: x - 60,
    y: y - 20,
    fontSize: state.currentFontSize,
    fontBold: state.currentFontBold,
  };
  state.currentCase.elements.push(elem);
  saveUndoState();
  renderBoardText(elem);
  selectElement(id);
  scheduleSave();
}

function cyclePostitColor() {
  state.postitColorIndex = (state.postitColorIndex + 1) % state.postitColors.length;
}

// ===== PHOTO UPLOAD =====
function handlePhotoUpload(event) {
  const file = event.target.files[0];
  if (!file) return;
  
  const reader = new FileReader();
  reader.onload = (e) => {
    const wrapper = document.getElementById('boardWrapper');
    const rect = wrapper.getBoundingClientRect();
    const x = (rect.width / 2 - state.panX) / state.zoom;
    const y = (rect.height / 2 - state.panY) / state.zoom;
    addPhoto(e.target.result, x, y);
  };
  reader.readAsDataURL(file);
  event.target.value = '';
}

// ===== ZOOM =====
function zoomIn() {
  state.zoom = Math.min(state.zoom * 1.2, 3);
  applyBoardTransform();
}

function zoomOut() {
  state.zoom = Math.max(state.zoom / 1.2, 0.3);
  applyBoardTransform();
}

function resetZoom() {
  state.zoom = 1;
  state.panX = 0;
  state.panY = 0;
  applyBoardTransform();
}

// ===== UNDO/REDO =====
function saveUndoState() {
  if (!state.currentCase) return;
  const snapshot = JSON.stringify({
    elements: state.currentCase.elements,
    drawings: state.currentCase.drawings,
  });
  state.undoStack.push(snapshot);
  if (state.undoStack.length > 50) state.undoStack.shift();
  state.redoStack = [];
}

function undoAction() {
  if (!state.currentCase || state.undoStack.length === 0) return;
  const current = JSON.stringify({
    elements: state.currentCase.elements,
    drawings: state.currentCase.drawings,
  });
  state.redoStack.push(current);
  const prev = JSON.parse(state.undoStack.pop());
  state.currentCase.elements = prev.elements;
  state.currentCase.drawings = prev.drawings;
  renderBoard();
  scheduleSave();
}

function redoAction() {
  if (!state.currentCase || state.redoStack.length === 0) return;
  const current = JSON.stringify({
    elements: state.currentCase.elements,
    drawings: state.currentCase.drawings,
  });
  state.undoStack.push(current);
  const next = JSON.parse(state.redoStack.pop());
  state.currentCase.elements = next.elements;
  state.currentCase.drawings = next.drawings;
  renderBoard();
  scheduleSave();
}

// ===== KEYBOARD SHORTCUTS =====
function handleKeyDown(e) {
  if (e.target.contentEditable === 'true' || e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  
  if (e.key === 'Escape') {
    deselectAll();
    hideContextMenu();
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    if (state.currentView === 'detail') deleteSelected();
  } else if (e.ctrlKey && e.key === 'z') {
    e.preventDefault();
    undoAction();
  } else if (e.ctrlKey && e.key === 'y') {
    e.preventDefault();
    redoAction();
  } else if (e.key === 's' || e.key === 'S') {
    e.preventDefault();
    setTool('select');
  } else if (e.key === 'p' || e.key === 'P') {
    e.preventDefault();
    setTool('pan');
  } else if (e.key === 'n' || e.key === 'N') {
    e.preventDefault();
    setTool('postit');
  } else if (e.key === 't' || e.key === 'T') {
    e.preventDefault();
    setTool('text');
  } else if (e.key === 'i' || e.key === 'I') {
    e.preventDefault();
    setTool('photo');
  } else if (e.key === 'a' || e.key === 'A') {
    e.preventDefault();
    setTool('arrow');
  } else if (e.key === 'c' || e.key === 'C') {
    e.preventDefault();
    setTool('circle');
  } else if (e.key === 'd' || e.key === 'D') {
    e.preventDefault();
    setTool('indice');
  }
}

// ===== CONTEXT MENU =====
function showContextMenu(x, y) {
  const menu = document.getElementById('contextMenu');
  menu.style.left = x + 'px';
  menu.style.top = y + 'px';
  menu.classList.add('active');
}

function hideContextMenu() {
  document.getElementById('contextMenu')?.classList.remove('active');
}

// ===== EXPORT/IMPORT =====
function exportData() {
  const data = {
    cases: state.cases,
    dbEntries: state.dbEntries,
    exportedAt: new Date().toISOString(),
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'lspd-cid-export.json';
  a.click();
  URL.revokeObjectURL(url);
}

function importData(event) {
  const file = event.target.files[0];
  if (!file) return;
  
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const data = JSON.parse(e.target.result);
      if (data.cases) state.cases = data.cases;
      if (data.dbEntries) state.dbEntries = data.dbEntries;
      saveToStorage();
      updateDashboardStats();
      renderCasesList();
      renderDatabase();
      alert('Données importées avec succès!');
    } catch(err) {
      alert('Erreur lors de l\'importation: ' + err.message);
    }
  };
  reader.readAsText(file);
  event.target.value = '';
}

// ===== CASE DETAIL =====
function openCase(id) {
  const c = getCase(id);
  if (!c) return;
  state.currentCase = c;
  state.currentCaseId = id;
  showView('detail');
  renderCaseDetail();
  renderBoard();
  renderCaseNotes();
  renderSuspects();
  renderProofs();
  renderTimeline();
  renderWitnesses();
}

function renderCaseDetail() {
  if (!state.currentCase) return;
  const c = state.currentCase;
  document.getElementById('detailTitle').textContent = c.title || 'Sans titre';
  document.getElementById('detailStatus').textContent = c.status || 'Ouvert';
  document.getElementById('detailType').textContent = c.type || 'Autre';
  document.getElementById('detailGang').value = c.gang || '';
  document.getElementById('detailDescription').value = c.description || '';
}

function renderCaseNotes() {
  const notes = state.currentCase?.notes || [];
  const container = document.getElementById('notesList');
  if (!container) return;
  container.innerHTML = notes.map(n => `
    <div class="note-item">
      <span class="note-date">${new Date(n.date).toLocaleString('fr-FR')}</span>
      <p class="note-text">${n.text}</p>
    </div>
  `).join('');
}

function renderSuspects() {
  const suspects = state.currentCase?.suspects || [];
  const container = document.getElementById('suspectsList');
  if (!container) return;
  container.innerHTML = suspects.map(s => `
    <div class="suspect-item">
      <div class="suspect-name">${s.name}</div>
      <div class="suspect-role">${s.role || 'Suspect'}</div>
    </div>
  `).join('');
}

function renderProofs() {
  const proofs = state.currentCase?.proofs || [];
  const container = document.getElementById('proofsList');
  if (!container) return;
  container.innerHTML = proofs.map(p => `
    <div class="proof-item">
      <div class="proof-type">${p.type || 'Preuve'}</div>
      <p class="proof-desc">${p.description || ''}</p>
    </div>
  `).join('');
}

function renderTimeline() {
  const events = state.currentCase?.timeline || [];
  const container = document.getElementById('timelineList');
  if (!container) return;
  container.innerHTML = events.map(e => `
    <div class="timeline-item">
      <div class="timeline-date">${new Date(e.date).toLocaleString('fr-FR')}</div>
      <p class="timeline-text">${e.text}</p>
    </div>
  `).join('');
}

function renderWitnesses() {
  const witnesses = state.currentCase?.witnesses || [];
  const container = document.getElementById('witnessesList');
  if (!container) return;
  container.innerHTML = witnesses.map(w => `
    <div class="witness-item">
      <div class="witness-name">${w.name}</div>
      <p class="witness-contact">${w.contact || ''}</p>
    </div>
  `).join('');
}

// ===== ADD NOTE =====
function addNote() {
  const text = document.getElementById('noteInput')?.value;
  if (!text) return;
  state.currentCase.notes.push({ text, date: new Date().toISOString() });
  renderCaseNotes();
  scheduleSave();
  if (document.getElementById('noteInput')) document.getElementById('noteInput').value = '';
}

// ===== ADD SUSPECT =====
function addSuspectToCase() {
  const name = prompt('Nom du suspect:');
  if (!name) return;
  state.currentCase.suspects.push({ name, role: 'Suspect' });
  renderSuspects();
  scheduleSave();
}

// ===== ADD PROOF =====
function addProof() {
  const desc = prompt('Description de la preuve:');
  if (!desc) return;
  state.currentCase.proofs.push({ type: 'Preuve', description: desc });
  renderProofs();
  scheduleSave();
}

// ===== ADD TIMELINE EVENT =====
function addTimelineEvent() {
  const text = prompt('Description de l\'événement:');
  if (!text) return;
  state.currentCase.timeline.push({ text, date: new Date().toISOString() });
  renderTimeline();
  scheduleSave();
}

// ===== ADD WITNESS =====
function addWitnessToCase() {
  const name = prompt('Nom du témoin:');
  if (!name) return;
  state.currentCase.witnesses.push({ name, contact: '' });
  renderWitnesses();
  scheduleSave();
}

// ===== CASES LIST =====
function renderCasesList() {
  const container = document.getElementById('casesList');
  if (!container) return;
  
  const filtered = state.cases.filter(c => {
    const search = document.getElementById('searchCases')?.value?.toLowerCase() || '';
    const status = document.getElementById('filterStatus')?.value || '';
    const type = document.getElementById('filterType')?.value || '';
    const gang = document.getElementById('filterGang')?.value || '';
    
    if (search && !c.title?.toLowerCase().includes(search)) return false;
    if (status && c.status !== status) return false;
    if (type && c.type !== type) return false;
    if (gang && c.gang !== gang) return false;
    return true;
  });
  
  container.innerHTML = filtered.map(c => `
    <div class="case-card" onclick="openCase('${c.id}')">
      <div class="case-header">
        <span class="case-id">#${c.id.split('_')[1]}</span>
        <span class="case-status status-${c.status?.replace(' ', '-').toLowerCase()}">${c.status}</span>
      </div>
      <h3 class="case-title">${c.title || 'Sans titre'}</h3>
      <div class="case-meta">
        <span class="case-type">${c.type || 'Autre'}</span>
        ${c.gang ? `<span class="case-gang">${c.gang}</span>` : ''}
      </div>
      <div class="case-date">Créé: ${new Date(c.createdAt).toLocaleDateString('fr-FR')}</div>
    </div>
  `).join('');
}

function filterCases() {
  renderCasesList();
}

function updateGangFilter() {
  const gangs = [...new Set(state.cases.filter(c => c.gang).map(c => c.gang))];
  const options = gangs.map(g => `<option value="${g}">${g}</option>`).join('');
  ['filterGang', 'detailGang'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = '<option value="">Tous</option>' + options;
  });
}

// ===== DATABASE LIST =====
function renderDatabase() {
  const container = document.getElementById('dbList');
  if (!container) return;
  
  const search = document.getElementById('searchDb')?.value?.toLowerCase() || '';
  const type = document.getElementById('filterDbType')?.value || '';
  
  const filtered = state.dbEntries.filter(e => {
    if (search && !e.name?.toLowerCase().includes(search) && !e.description?.toLowerCase().includes(search)) return false;
    if (type && e.type !== type) return false;
    return true;
  });
  
  container.innerHTML = filtered.map(e => `
    <div class="db-entry">
      <div class="db-entry-header">
        <span class="db-entry-type">${e.type}</span>
        <span class="db-entry-name">${e.name}</span>
      </div>
      <p class="db-entry-desc">${e.description || ''}</p>
      ${e.notes ? `<p class="db-entry-notes">${e.notes}</p>` : ''}
    </div>
  `).join('');
}

// ===== MODAL HANDLERS =====
function handleCreateCase() {
  const title = document.getElementById('newCaseTitle')?.value;
  const type = document.getElementById('newCaseType')?.value;
  const gang = document.getElementById('newCaseGang')?.value;
  
  if (!title) {
    alert('Veuillez entrer un titre');
    return;
  }
  
  createCase({ title, type: type || 'Autre', gang });
  hideModal('CreateCase');
  renderCasesList();
  updateDashboardStats();
  openCase(state.currentCaseId);
  
  if (document.getElementById('newCaseTitle')) document.getElementById('newCaseTitle').value = '';
}

function handleCreateDbEntry() {
  const type = document.getElementById('dbEntryType')?.value;
  const name = document.getElementById('dbEntryName')?.value;
  const description = document.getElementById('dbEntryDesc')?.value;
  const notes = document.getElementById('dbEntryNotes')?.value;
  
  if (!name) {
    alert('Veuillez entrer un nom');
    return;
  }
  
  createDbEntry({ type: type || 'Suspect', name, description, notes });
  hideModal('DbEntry');
  renderDatabase();
  
  ['dbEntryName', 'dbEntryDesc', 'dbEntryNotes'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
}

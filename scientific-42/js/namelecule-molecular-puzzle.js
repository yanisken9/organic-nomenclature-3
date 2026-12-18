/* Name -> atom-group graph; standalone or controlled by a verified lesson parent. */
(function () {
  'use strict';
  const E = window.NameleculeMolecularPuzzleEngine;
  const Levels = window.NameleculeGameLevels;
  const Profiles = window.NameleculeGameProfiles;
  const $ = id => document.getElementById(id);
  const skipLink = $('puzzle-skip-link');
  const assemblySkip = { href: skipLink.hash, label: skipLink.textContent };
  const board = $('assembly-board'), nodesLayer = $('board-nodes'), svg = $('board-svg');
  const W = 720, H = 360, SVG_NS = 'http://www.w3.org/2000/svg';
  const handleLayer = document.createElementNS(SVG_NS, 'svg');
  handleLayer.setAttribute('class', 'puzzle-bonds');
  handleLayer.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  handleLayer.setAttribute('preserveAspectRatio', 'none');
  handleLayer.style.pointerEvents = 'none';
  nodesLayer.after(handleLayer);
  const embedded = new URL(location.href).searchParams.get('embedded') === '1';
  const lessonSession = new URL(location.href).searchParams.get('lessonSession');
  const CHANNEL = 'namelecule-puzzle-lesson-v1';
  const lesson = parent !== window && /^[A-Za-z0-9_-]{16,128}$/.test(lessonSession || '')
    ? { current: null, lastRequest: 0, lastSnapshot: null, lastHeight: null, sizeFrame: null } : null;
  const standalone = !embedded && !lesson;
  const targetName = $('target-name'), gameStatus = $('game-status');
  const preparingTarget = 'Ετοιμάζουμε τα ονόματα και τα κομμάτια του παζλ.';
  if (standalone) targetName.tabIndex = gameStatus.tabIndex = -1;
  const Viewport = window.NameleculeGameViewport;
  const viewportEnabled = !!Viewport && (!lesson || new URL(location.href).searchParams.get('viewport') === '1');
  const inlineResults = !!lesson && viewportEnabled;
  let viewportUI = null;
  const LEGACY_IDS = Object.freeze(['methane', 'ethane', 'propane', 'butane', 'pentane',
    'methyl_2_pentane', 'dimethyl_2_3_butane', 'ethyl_3_dimethyl_2_5_hexane']);
  const ENGINE_SHA = '3f9382b45535ab101546fc70fe6c7264efcfe5ff4b6ea15deb9c4e80a38a5306';
  const LEGACY_CATALOG = Object.freeze({ version: 1, file: 'data/alkane-structures.json',
    sha256: '9778e30ea33f2f7cd4c8a472e46e90539856b861a54035a1d514c3246cccf724',
    revision: '275d537b19f3ef0791c97d8d78c127f541a0579038ef1e8d65dadde611845690', ids: LEGACY_IDS });
  const CURRENT_CATALOG = Object.freeze({ version: 2, file: 'data/alkane-structures-v2.json',
    sha256: '2c4d9a95a77291f13c4a422644aefdae7f23448c2eed7b9d2ef4913da6de92b2',
    revision: 'bb48fe6cbb689c2bad82cc15d47f53e49f4f021894183c6b228f97bf6902292f',
    ids: Object.freeze([...LEGACY_IDS, 'methyl_2_butane', 'methyl_3_pentane', 'ethyl_3_pentane',
      'dimethyl_2_2_propane', 'dimethyl_2_2_butane', 'ethyl_3_methyl_2_pentane']) });
  // Η αυτόνομη εξάσκηση έχει χωριστή αποθήκευση από τον γονέα του μαθήματος.
  // Οι ιστορικές απόπειρες μαθήματος διατηρούν την αρχική επαληθευμένη πηγή.
  let catalogDescriptor = lesson ? LEGACY_CATALOG : CURRENT_CATALOG;
  const isMonoalcohol = () => catalogDescriptor.source === 'monoalcohols';
  const isOtherAlcohol = () => catalogDescriptor.source === 'other-alcohols';
  const hasBankOxygen = () => catalogDescriptor.bank?.puzzle?.elementProfile === "acyclic-oxygen";
  const hasHydroxylPieces = () => isMonoalcohol() || isOtherAlcohol() || hasBankOxygen();
  function sourceLevels(context) { return Levels?.forSource ? Levels.forSource(context.source) : Levels; }
  function descriptorFor(context) {
    const bank = window.NameleculeCheckpointBanks?.get(context?.catalogRevision);
    if (bank?.puzzle) return { ...bank.catalog, bank, source:bank.catalog.revision };
    if (context?.source === 'monoalcohols' || context?.source === 'other-alcohols') {
      const profile = Profiles?.get(context);
      if (!profile?.catalog) throw new Error(context.source === 'other-alcohols' ? 'Δεν φορτώθηκε ο κατάλογος των άλλων αλκοολών.' : 'Δεν φορτώθηκε ο κατάλογος των μονοσθενών αλκοολών.');
      return { ...profile.catalog, file: profile.catalog.gameFile || profile.catalog.file, source: context.source };
    }
    return context?.source === 'enriched' ? CURRENT_CATALOG : LEGACY_CATALOG;
  }
  const verifiedCatalogs = new Map();
  const practice = { group: null, extraAlkanes: [], level: null, key: null, slots: new Map() };
  document.body.classList.toggle('puzzle-embedded', embedded);
  document.body.classList.toggle('puzzle-controlled', !!lesson);
  $('game-levels').hidden = !!lesson;
  function presentationType() {
    let width = innerWidth;
    // Existing lesson game headings live in the parent page. Preserve their
    // viewport-based size when this prototype's heading lives inside its frame.
    if (embedded && parent !== window) { try { width = parent.innerWidth; } catch (_) { /* Standalone size for cross-origin hosts. */ } }
    document.body.style.setProperty('--puzzle-title-size', (width <= 760 ? 28 : Math.min(40, Math.max(28.8, width * .03))) + 'px');
  }
  presentationType();
  addEventListener('resize', presentationType);
  let catalog = [], current = null, graph = { nodes: [], bonds: [] }, undo = [];
  let selected = null, solved = false, busy = true;
  let serial = 0, drag = null, ignoreClickUntil = 0, loadController = null;
  let revealTimer = 0, loadingSerial = 0;
  let attempts = 0, submitted = false, stopped = false;
  let pieces = [], bondSerial = 0, panning = false, restoredDraftSubmitted = false;
  const clone = value => JSON.parse(JSON.stringify(value));
  const label = (n, element = 'C') => element === 'O' ? (n ? 'OH' : 'O') : n === 0 ? 'C' : 'CH' + (n === 1 ? '' : ['₀', '₁', '₂', '₃', '₄'][n]);
  const orderName = order => ['Απλός', 'Διπλός', 'Τριπλός'][order - 1];
  function updateConstructionInstructions() {
    $('piece-oh').hidden = !hasHydroxylPieces();
    $('piece-o').hidden = !hasBankOxygen();
    $('piece-bank').classList.toggle('has-oh', hasHydroxylPieces());
    $('construction-intro').textContent = 'Από το όνομα στη δομή, με ομάδες ατόμων και δεσμούς.';
  }
  updateConstructionInstructions();
  function syncGraph() {
    graph.bonds = pieces.filter(piece => piece.ends.every(end => end.node))
      .map(({ ends: [a, b], order }) => ({ a: a.node, b: b.node, order }));
  }
  function evaluateConstruction() {
    syncGraph();
    if (pieces.some(piece => piece.ends.some(end => !end.node))) {
      const freeEnds = 'Υπάρχουν δεσμοί με ελεύθερα άκρα.';
      if (!hasHydroxylPieces()) {
        // Ask the evaluator about each actual completed multiple bond, so
        // another error elsewhere cannot hide this local diagnosis.
        let orderHint;
        for (const bond of graph.bonds) {
          if (bond.order === 1) continue;
          const nodes = graph.nodes.filter(node => node.id === bond.a || node.id === bond.b);
          const diagnosis = E.validate({ nodes, bonds: [bond] }, catalogDescriptor.source);
          if (diagnosis.code !== 'bond-order') continue;
          orderHint ||= diagnosis.message;
          if (bond.order === 3 && nodes.some(node => node.hydrogens === 2)) {
            orderHint = 'Έλεγξε και τον τριπλό δεσμό δίπλα στην ομάδα CH₂. Στα αλκάνια οι δεσμοί μεταξύ ατόμων C είναι απλοί.';
            break;
          }
        }
        if (orderHint) return { correct: false, message: freeEnds + ' ' + orderHint };
      }
      return { correct: false, message: freeEnds + ' Σύνδεσε ή αφαίρεσε αυτούς τους δεσμούς και δοκίμασε ξανά.' };
    }
    return E.grade(graph, current.target, catalogDescriptor.source);
  }
  function snapshot() {
    // The lesson's existing wire format accepts simple graphs. Keep incomplete
    // or non-simple bonds in the preview draft, and never submit their projection.
    const seen = new Set(), bonds = [];
    for (const edge of graph.bonds) {
      const key = JSON.stringify([edge.a, edge.b].sort());
      if (edge.a === edge.b || seen.has(key) || bonds.length >= E.MAX_NODES * 2) continue;
      seen.add(key);
      bonds.push(edge);
    }
    return { graph: clone({ nodes: graph.nodes, bonds }), attempts,
      submitted: submitted && bonds.length === pieces.length };
  }
  function constructionState() { return { nodes: clone(graph.nodes), pieces: clone(pieces) }; }
  function restoreConstruction(state) { graph.nodes = clone(state.nodes); pieces = clone(state.pieces); syncGraph(); }
  function draftKey() {
    const currentLesson = lesson?.current;
    return currentLesson && 'namelecule:puzzle:free-bonds-preview-v4:' + JSON.stringify([currentLesson.attemptId, currentLesson.moleculeId]);
  }
  function saveDraft(value) {
    try {
      sessionStorage.setItem(draftKey(), JSON.stringify({ wire: JSON.stringify(value), pieces, submitted }));
    } catch (_) { /* In-memory editing still works when storage is unavailable. */ }
  }
  function restoreDraft(raw, practiceDraft) {
    restoredDraftSubmitted = false;
    pieces = graph.bonds.map(({ a, b, order }) => ({
      id: ++bondSerial, order, ends: [{ node: a }, { node: b }],
    }));
    const old = raw.construction?.pendingBond, owner = old && graph.nodes.find(node => node.id === old.owner);
    if (owner && [1, 2, 3].includes(old.order) && Number.isFinite(old.dx) && Number.isFinite(old.dy)) {
      pieces.push({ id: ++bondSerial, order: old.order, ends: [{ node: owner.id },
        fitEnd({ x: owner.x + 100 * old.dx, y: owner.y + 100 * old.dy })] });
    }
    try {
      // Η ίδια επαλήθευση σύρματος ισχύει και για την αυτόνομη αποθήκευση.
      let draft = practiceDraft;
      if (lesson) {
        const key = draftKey();
        const saved = sessionStorage.getItem(key);
        const legacy = key.replace('free-bonds-preview-v4:', 'free-bonds-preview:');
        draft = JSON.parse(saved ?? sessionStorage.getItem(legacy));
      }
      const ids = new Set(graph.nodes.map(node => node.id));
      const bondIds = new Set(draft?.pieces?.map(piece => piece.id));
      if (draft?.wire === JSON.stringify({ graph, attempts: raw.attempts, submitted: raw.submitted }) &&
          bondIds.size === draft.pieces.length && (lesson || draft.pieces.length <= 128) && draft.pieces.every(piece =>
            Number.isSafeInteger(piece.id) && piece.id > 0 && [1, 2, 3].includes(piece.order) &&
            (piece.axis === undefined || piece.axis === 'x' || piece.axis === 'y') &&
            piece.ends.length === 2 && piece.ends.every(end => end.node ?
              ids.has(end.node) && (end.side === undefined || Object.hasOwn(dockSides, end.side)) :
              validBoardPoint(end) && (end.aim === undefined || validBoardPoint(end.aim))))) {
        pieces = draft.pieces;
        bondSerial = pieces.reduce((last, piece) => Math.max(last, piece.id), bondSerial);
        restoredDraftSubmitted = draft.submitted === true;
      }
    } catch (_) { /* A missing or stale draft leaves the parent construction intact. */ }
    const outline = groupOutline();
    for (const piece of pieces) {
      const positions = piece.ends.map(endPosition);
      piece.ends = piece.ends.map((end, i) => end.node && !end.side ? {
        ...end, side: dockSide(positions[1 - i], positions[i], outline),
      } : end);
    }
    syncGraph();
  }
  function postLesson(type, data) {
    if (!lesson || stopped || (type !== 'ready' && !lesson.current)) return;
    const c = type === 'ready' ? null : lesson.current;
    parent.postMessage({ channel: CHANNEL, session: lessonSession, type,
      ...(c ? { requestId: c.requestId, attemptId: c.attemptId, moleculeId: c.moleculeId,
        ...(c.context ? { context: c.context } : {}) } : {}), ...data }, location.origin);
  }
  function publish() {
    if (busy || stopped || drag) return;
    if (!lesson) { savePractice(); return; }
    if (!lesson.current || !lesson.current.loaded) return;
    const value = snapshot(), signature = JSON.stringify(value);
    saveDraft(value);
    if (signature !== lesson.lastSnapshot) { lesson.lastSnapshot = signature; postLesson('state', { state: value }); }
  }

  function validViewportMessage(data) {
    const controlled = lesson?.current;
    if (!controlled || data.channel !== CHANNEL || data.session !== lessonSession ||
        data.requestId !== controlled.requestId || data.attemptId !== controlled.attemptId || data.moleculeId !== controlled.moleculeId ||
        !Number.isFinite(data.height) || data.height <= 0 || !Number.isFinite(data.width) || data.width <= 0) return false;
    try {
      const context = validateLessonContext(data);
      return controlled.context ? !!context && sourceLevels(context).contextKey(context) === sourceLevels(controlled.context).contextKey(controlled.context) : context === null;
    } catch (_) { return false; }
  }
  function puzzleRegionEnvelope(target, width, metrics) {
    // The verified target determines construction room. Candidate coordinates,
    // selections, loose bonds and Undo never participate in popup sizing.
    const branchRows = Math.min(2, target.nodes.reduce((total, node) => total + (node.element === 'O' ? 0 : Math.max(0, 2 - node.hydrogens)), 0));
    const construction = 260 + branchRows * 30;
    const toolbar = metrics.tool + 11, bankRows = hasHydroxylPieces() && width < 900 ? 2 : 1;
    const bank = metrics.piece * bankRows + 44 + 12 + (bankRows - 1) * 5;
    const result = 118; // readable feedback window and its existing local pager
    const drawing = construction + toolbar + 4;
    const controls = bank + metrics.check + result + 16;
    // Wide views put construction and feedback beside each other. Narrow
    // views reserve both the initial stacked controls and inline-result view.
    const initial = width >= 900 ? Math.max(drawing, controls) : bank + drawing + 34 + metrics.check + 20;
    const feedback = width >= 900 ? Math.max(drawing, controls) : bank + construction + result + 12;
    return Math.ceil(52 + 16 + Math.max(initial, feedback, 220) + 2);
  }
  function createViewportUI() {
    const root = $('game'), panel = root.querySelector('.puzzle-assembly-panel');
    root.classList.toggle('nl-inline-results', inlineResults);
    const content = panel.querySelector('.puzzle-assembly-content');
    const toggle = $('help-toggle'), pagers = [];
    let mounted = null, view = 'editing', returnView = 'editing', lastFocus = board;
    const port = document.createElement('div'); port.className = 'puzzle-board-port'; board.before(port); port.append(board);
    const help = document.createElement('section'); help.id = 'puzzle-help-stage'; help.className = 'puzzle-help-stage';
    help.setAttribute('aria-label', 'Οδηγίες χειρισμού'); help.append($('instructions')); panel.append(help);
    const feedback = document.createElement('section'); feedback.className = 'puzzle-feedback-stage';
    feedback.setAttribute('aria-label', 'Ανατροφοδότηση'); feedback.append($('feedback')); panel.append(feedback);
    const actions = document.createElement('div'); actions.className = 'puzzle-feedback-actions'; feedback.append(actions);
    const back = document.createElement('button'); back.className = 'secondary'; back.type = 'button'; back.id = 'return-to-puzzle';
    back.textContent = 'Επιστροφή στο παζλ'; back.addEventListener('click', () => stage('editing', true)); actions.append(back);
    const nextHome = $('next-molecule').parentNode;
    if (viewportEnabled) {
      pagers.push(Viewport.pager(port, { axis: 'y', overlap: 64, label: 'Πλαίσιο σύνθεσης — όλα τα κομμάτια' }));
      pagers.push(Viewport.pager(targetName, { axis: 'x', label: 'Πλήρες όνομα', keepControlFocus: standalone }));
      pagers.push(Viewport.pager($('instructions').querySelector('.helper-methods'), { axis: 'y', label: 'Οδηγίες' }));
      pagers.push(Viewport.pager($('feedback'), { axis: 'y', label: 'Ανατροφοδότηση' }));
    }
    function refresh() { pagers.forEach(pager => pager.refresh()); mounted?.refresh(); }
    function preferred() {
      const controlled = lesson?.current;
      if (!inlineResults || !controlled?.loaded || !current || busy || stopped) return null;
      const natural = (element, floor) => {
        const style = getComputedStyle(element), px = value => parseFloat(value) || 0;
        const line = px(style.lineHeight) || px(style.fontSize) * 1.25;
        return Math.max(floor, px(style.minHeight), line + px(style.paddingTop) + px(style.paddingBottom) + px(style.borderTopWidth) + px(style.borderBottomWidth));
      };
      const metrics = { tool: natural($('undo-action'), 44), piece: natural($('piece-bank').querySelector('.puzzle-piece'), 44),
        check: natural($('check-answer'), 44) };
      const height = puzzleRegionEnvelope(current.target, root.clientWidth, metrics);
      const key = ['puzzle', controlled.requestId, controlled.attemptId, controlled.moleculeId].join(':');
      return Viewport.preferred(root, panel, height, key);
    }
    function restoreFocus() {
      const focus = lastFocus?.isConnected && !lastFocus.disabled && lastFocus.getClientRects().length ? lastFocus : board;
      focus.focus({ preventScroll: true });
    }
    function stage(key, focus = false) {
      if (!['editing', 'help', 'feedback'].includes(key)) key = 'editing';
      if (key === 'feedback' && $('feedback').hidden) key = 'editing';
      const success = solved && !$('feedback').hidden && $('feedback').classList.contains('success');
      const inline = !$('feedback').hidden && (inlineResults || success);
      if (inline && key === 'feedback') key = 'editing';
      if (success && root.classList.contains('puzzle-compact')) moveTargetFocus(gameStatus, targetName);
      root.classList.toggle('puzzle-solved', success);
      root.classList.toggle('nl-has-inline-result', inlineResults && inline);
      feedback.classList.toggle('puzzle-inline-success', success);
      feedback.classList.toggle('nl-inline-result', inlineResults && inline);
      if (inline) content.append(feedback); else panel.append(feedback);
      back.hidden = inline;
      view = key; root.dataset.puzzleView = key;
      toggle.setAttribute('aria-expanded', String(key === 'help'));
      if (inline || key === 'feedback') actions.append($('next-molecule')); else nextHome.append($('next-molecule'));
      refresh();
      if (focus) {
        if (key === 'feedback') {
          const target = feedback.contains(lastFocus) && lastFocus.isConnected && !lastFocus.disabled ? lastFocus : back;
          target.focus({ preventScroll: true });
        } else restoreFocus();
      }
    }
    function closeHelp() {
      if (view !== 'help') return false;
      stage(returnView, true); return true;
    }
    panel.addEventListener('focusin', event => {
      if (view !== 'help' && event.target !== toggle) lastFocus = event.target;
    });
    toggle.addEventListener('click', () => {
      if (closeHelp()) return;
      if (drag) finishDrag(null, true);
      returnView = view; stage('help');
    });
      if (viewportEnabled) mounted = Viewport.mount(root, { kind: 'puzzle', preferred, onDemand(detail) { postLesson('layout-demand', detail); }, onResize({ width, height, availableHeight }) {
      const compact = width < 900 || (inlineResults ? availableHeight : height) < 570;
      if (compact && root.classList.contains('puzzle-solved')) moveTargetFocus(gameStatus, targetName);
      root.classList.toggle('puzzle-compact', compact);
      pagers.forEach(pager => pager.refresh());
    } });
    stage('editing');
    return { refresh, stage, closeHelp, resetName() { $('target-name').scrollLeft = 0; refresh(); },
      feedback(correct, focus = false) {
        if (inlineResults) $('feedback').scrollTop = 0;
        stage(correct ? 'editing' : 'feedback', !correct && focus);
        if (correct && focus) {
          // Check is disabled and hidden after success. Keep keyboard focus in
          // the visible workspace; a restored lesson never steals parent focus.
          const next = $('next-molecule');
          (next.getClientRects().length && !next.disabled ? next : $('assembly-title')).focus({ preventScroll: true });
        }
      },
      destroy() { pagers.forEach(pager => pager.destroy()); mounted?.destroy(); } };
  }
  function announce(text) { $('interaction-status').textContent = text; }
  function clearFeedback() {
    $('feedback').hidden = true;
    $('feedback').textContent = '';
    $('feedback').classList.remove('success');
    if (inlineResults) viewportUI?.stage('editing');
  }
  function saveChange(before) {
    undo.push(before || constructionState());
    if (undo.length > 50) undo.shift();
    submitted = false;
    clearFeedback();
  }
  function bounds() {
    const r = board.getBoundingClientRect();
    const halfWidth = (matchMedia('(max-width:650px)').matches ? 26 : 34) * W / Math.max(1, r.width);
    const halfHeight = 25 * H / Math.max(1, r.height);
    // Κρυφό ή προσωρινά συμπτυγμένο πλαίσιο δεν πρέπει να παράγει θέσεις εκτός γράφου.
    return { r, halfWidth, halfHeight, x: Math.min(W / 2, halfWidth + 8), y: Math.min(H / 2, halfHeight + 8) };
  }
  function fitPoint(point) {
    const b = bounds();
    return { x: Math.max(b.x, Math.min(W - b.x, point.x)), y: Math.max(b.y, Math.min(H - b.y, point.y)) };
  }
  function localPoint(x, y) {
    const r = board.getBoundingClientRect();
    return { x: (x - r.left) * W / r.width, y: (y - r.top) * H / r.height };
  }
  function insideBoard(x, y) {
    const r = board.getBoundingClientRect();
    const hit = document.elementFromPoint(x, y);
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom &&
      x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight && !!hit && board.contains(hit);
  }
  function emptyBoardSpace(target) {
    return target && board.contains(target) && !target.closest('[data-node-id], [data-free-bond]');
  }
  function freePoint(wanted, except, candidateGraph = graph) {
    const b = bounds(), stepX = b.halfWidth * 2 + 18, stepY = b.halfHeight * 2 + 24;
    const free = point => !candidateGraph.nodes.some(n => n.id !== except &&
      Math.abs(n.x - point.x) < stepX && Math.abs(n.y - point.y) < stepY);
    const first = fitPoint(wanted);
    if (free(first)) return first;
    let best = null, distance = Infinity;
    for (let y = b.y; y <= H - b.y; y += stepY) {
      for (let x = b.x; x <= W - b.x; x += stepX) {
        const p = { x, y }, d = Math.hypot(x - first.x, y - first.y);
        if (free(p) && d < distance) { best = p; distance = d; }
      }
    }
    return best;
  }
  function setFocus(nodeId) {
    const el = [...nodesLayer.children].find(n => n.dataset.nodeId === nodeId);
    if (el) el.focus({ preventScroll: true });
  }
  function frameNodes() {

    let r = board.getBoundingClientRect();
    if (r.width <= 24 || r.height <= 24) return;
    const width = matchMedia('(max-width:650px)').matches ? 50 : 64;
    const columns = Math.max(1, Math.floor((r.width - 24 + 16) / (width + 16)));
    const rows = Math.ceil(graph.nodes.length / columns);
    // Grow the construction surface for unusually many learner-added pieces;
    // never discard a piece or shrink a chemical label to fit a smaller screen.
    const minimum = Math.max(240, rows * 70 + 24);
    if (board.style.minHeight !== minimum + 'px') board.style.minHeight = minimum + 'px';
    r = board.getBoundingClientRect();
    const fitted = graph.nodes.map(n => ({ ...n, ...fitPoint(n) }));
    const separated = fitted.every((n, i) => Number.isFinite(n.x) && Number.isFinite(n.y) &&
      // A shared translation can introduce subpixel roundoff in a subtraction;
      // it must not trigger a new packing of an already separated construction.
      fitted.every((other, j) => i === j || Math.abs(n.x - other.x) * r.width / W + 1e-6 >= width + 8 ||
        Math.abs(n.y - other.y) * r.height / H + 1e-6 >= 52));
    if (separated) {
      fitted.forEach((n, i) => { graph.nodes[i].x = n.x; graph.nodes[i].y = n.y; });
      return;
    }
    // Sequential nearest-free placement can strand the last piece. Pack the
    // complete candidate in one bounded pass instead; IDs, groups and bonds stay
    // identical. The packing uses only the learner's graph, never the target.
    const ordered = graph.nodes.slice().sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id));
    ordered.forEach((n, i) => {
      const row = Math.floor(i / columns), count = Math.min(columns, graph.nodes.length - row * columns);
      const cell = (r.width - 24) / columns, start = (r.width - cell * count) / 2;
      n.x = (start + cell * (i % columns + .5)) * W / r.width;
      n.y = (12 + (r.height - 24) / rows * (row + .5)) * H / r.height;
    });
  }
  function groupOutline() {
    const rect = board.getBoundingClientRect(), style = getComputedStyle(board);
    return {
      sx: Math.max(1, rect.width) / W, sy: Math.max(1, rect.height) / H,
      halfWidth: parseFloat(style.getPropertyValue('--puzzle-group-width')) / 2,
      halfHeight: parseFloat(style.getPropertyValue('--puzzle-group-height')) / 2,
      radius: parseFloat(style.getPropertyValue('--puzzle-group-radius')),
    };
  }
  function outlineDistance(point, center, outline) {
    const { sx, sy, halfWidth, halfHeight, radius } = outline;
    const x = Math.abs(point.x - center.x) * sx - halfWidth + radius;
    const y = Math.abs(point.y - center.y) * sy - halfHeight + radius;
    return Math.hypot(Math.max(0, x), Math.max(0, y)) + Math.min(0, Math.max(x, y)) - radius;
  }
  function between(start, end, t) {
    return { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t };
  }
  function firstContact(start, end, center, outline) {
    const padding = 3;
    const x = (outline.halfWidth + padding) / outline.sx, y = (outline.halfHeight + padding) / outline.sy;
    if (Math.min(start.x, end.x) > center.x + x || Math.max(start.x, end.x) < center.x - x ||
        Math.min(start.y, end.y) > center.y + y || Math.max(start.y, end.y) < center.y - y) return null;
    const distanceAt = t => outlineDistance(between(start, end, t), center, outline);
    if (distanceAt(0) <= padding) return 0;
    // The rounded outline is convex. Locate the intersection even if both sampled
    // positions are outside it, then find the first point on the approach.
    let left = 0, right = 1;
    if (distanceAt(1) > padding) {
      for (let i = 0; i < 22; i++) {
        const a = (left * 2 + right) / 3, b = (left + right * 2) / 3;
        if (distanceAt(a) <= distanceAt(b)) right = b;
        else left = a;
      }
      right = (left + right) / 2;
      if (distanceAt(right) > padding) return null;
    }
    left = 0;
    for (let i = 0; i < 18; i++) {
      const middle = (left + right) / 2;
      if (distanceAt(middle) <= padding) right = middle;
      else left = middle;
    }
    return right;
  }
  const dockSides = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };
  function dockSide(point, center, { sx, sy, halfWidth, halfHeight }) {
    const x = (point.x - center.x) * sx, y = (point.y - center.y) * sy;
    return Math.abs(x) - halfWidth >= Math.abs(y) - halfHeight ?
      (x < 0 ? 'left' : 'right') : (y < 0 ? 'top' : 'bottom');
  }
  function faceOtherEnd(end, center, other, outline) {
    if (outlineDistance(other, center, outline) <= .5) return;
    const { sx, sy, halfWidth, halfHeight } = outline;
    const dx = (other.x - center.x) * sx, dy = (other.y - center.y) * sy;
    const beyondX = Math.abs(dx) - halfWidth, beyondY = Math.abs(dy) - halfHeight;
    const horizontal = beyondX >= 0 && beyondY >= 0 ? Math.abs(dx) >= Math.abs(dy) : beyondX >= beyondY;
    const distance = horizontal ? Math.abs(dx) : Math.abs(dy);
    const [x, y] = dockSides[end.side];
    const current = x * dx + y * dy;
    // Keep the contact side near the group and in a small band between sides.
    // Once the other end clearly changes direction, keep the bond in the gap
    // between its ends instead of routing it around its own group.
    if (current >= (x ? halfWidth : halfHeight) && distance <= current + 8) return;
    end.side = horizontal ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'top' : 'bottom');
  }
  function dockGeometry(end, center, other, outline) {
    if (!end.node) return { point: center, x: 0, y: 0 };
    const side = end.side || dockSide(other, center, outline);
    const [x, y] = dockSides[side];
    const point = { x: center.x + x * outline.halfWidth / outline.sx,
      y: center.y + y * outline.halfHeight / outline.sy };
    return { point, x, y, side };
  }
  function axialTilePosition(node, point, outline) {
    if (!node) return point;
    let position = point;
    for (const piece of pieces) {
      const { axis } = piece;
      if (!axis || !piece.ends.every(end => end.node)) continue;
      const index = piece.ends.findIndex(end => end.node === node.id);
      if (index < 0 || piece.ends[1 - index].node === node.id) continue;
      const other = endPosition(piece.ends[1 - index]);
      const cross = axis === 'x' ? 'y' : 'x';
      const separation = axis === 'x' ? (2 * outline.halfWidth + 8) / outline.sx :
        (2 * outline.halfHeight + 8) / outline.sy;
      if (position === point) position = { ...point };
      position[cross] = node[cross];
      position[axis] = node[axis] < other[axis] ? Math.min(position[axis], other[axis] - separation) :
        Math.max(position[axis], other[axis] + separation);
    }
    return position;
  }
  function tilePositionAvailable(point, node, outline) {
    const fitted = fitPoint(point);
    return Math.abs(fitted.x - point.x) + Math.abs(fitted.y - point.y) < 1e-6 &&
      !graph.nodes.some(group => group !== node &&
        Math.abs(point.x - group.x) * outline.sx + 1e-6 < 2 * outline.halfWidth + 8 &&
        Math.abs(point.y - group.y) * outline.sy + 1e-6 < 2 * outline.halfHeight + 8);
  }
  function validBoardPoint(point) {
    return point && Number.isFinite(point.x) && Number.isFinite(point.y) &&
      point.x >= 0 && point.x <= W && point.y >= 0 && point.y <= H;
  }
  function alignFreeEnd(anchor, center, free, outline) {
    // Keep the aim separate so moving the group reprojects from the same point
    // regardless of how many pointer events the browser delivers.
    const aim = free.aim || { x: free.x, y: free.y };
    if (anchor.side) faceOtherEnd(anchor, center, aim, outline);
    const { point, x, y } = dockGeometry(anchor, center, aim, outline);
    const { sx, sy } = outline;
    const length = Math.max(1, x * (aim.x - point.x) * sx + y * (aim.y - point.y) * sy);
    const edge = x ? (x < 0 ? point.x : W - point.x) * sx : (y < 0 ? point.y : H - point.y) * sy;
    const step = Math.min(length, Math.max(0, edge - 2));
    return { x: point.x + x * step / sx, y: point.y + y * step / sy, aim };
  }
  function fitEnd(point) {
    const r = board.getBoundingClientRect();
    const x = 8 * W / Math.max(16, r.width), y = 8 * H / Math.max(16, r.height);
    return { x: Math.max(x, Math.min(W - x, point.x)), y: Math.max(y, Math.min(H - y, point.y)) };
  }
  function endPosition(end) {
    return graph.nodes.find(node => node.id === end.node) || end;
  }
  function snapEnd(point) {
    const outline = groupOutline();
    let winner, distance = Infinity;
    for (const node of graph.nodes) {
      if (outlineDistance(point, node, outline) > 3) continue;
      const next = Math.hypot((point.x - node.x) * outline.sx, (point.y - node.y) * outline.sy);
      if (next < distance) { winner = node; distance = next; }
    }
    return winner ? { node: winner.id, side: dockSide(point, winner, outline) } : fitEnd(point);
  }
  function boardDelta(x, y) {
    const r = board.getBoundingClientRect();
    return { x: x * W / Math.max(1, r.width), y: y * H / Math.max(1, r.height) };
  }
  function translateConstruction(before, dx, dy) {
    const state = clone(before), b = bounds();
    const free = state.pieces.flatMap(piece => piece.ends.filter(end => !end.node));
    const points = [...state.nodes, ...free];
    if (!points.length) return state;
    const lowX = Math.max(-Math.min(...points.map(n => n.x)), ...state.nodes.map(n => b.x - n.x));
    const lowY = Math.max(-Math.min(...points.map(n => n.y)), ...state.nodes.map(n => b.y - n.y));
    const highX = Math.min(W - Math.max(...points.map(n => n.x)), ...state.nodes.map(n => W - b.x - n.x));
    const highY = Math.min(H - Math.max(...points.map(n => n.y)), ...state.nodes.map(n => H - b.y - n.y));
    dx = lowX <= highX ? Math.max(lowX, Math.min(highX, dx)) : 0;
    dy = lowY <= highY ? Math.max(lowY, Math.min(highY, dy)) : 0;
    for (const p of points) {
      p.x += dx; p.y += dy;
      if (p.aim) {
        p.aim.x = Math.max(0, Math.min(W, p.aim.x + dx));
        p.aim.y = Math.max(0, Math.min(H, p.aim.y + dy));
      }
    }
    return state;
  }
  function setPanMode(value) {
    if (value && (busy || solved || (!graph.nodes.length && !pieces.length))) return;
    if (drag) finishDrag(null, true);
    panning = value;
    selected = null;
    render();
    announce(panning ? 'Σύρε όλη την κατασκευή ή χρησιμοποίησε τα βέλη στο σχέδιο.' : 'Επέστρεψες στη μετακίνηση κομματιών.');
  }
  function cancelLocalInteraction() {
    if (viewportUI?.closeHelp()) return true;
    if (drag) { finishDrag(null, true); return true; }
    if (panning) { setPanMode(false); return true; }
    if (selected) { selected = null; render(); return true; }
    return false;
  }
  function routeBond(start, end, omitted, order) {
    const scale = boardDelta(1, 1), box = bounds();
    const dx = (end.x - start.x) / scale.x, dy = (end.y - start.y) / scale.y;
    const length = Math.hypot(dx, dy);
    if (!length) return [start, end];
    const ux = dx / length, uy = dy / length;
    // Keep the visible outside stroke clear. bounds() already includes
    // two pixels beyond the rendered group horizontally (three vertically).
    const outsideStroke = order === 3 ? 6 : order === 2 ? 3 : 0;
    const halfWidth = box.halfWidth / scale.x + outsideStroke;
    const halfHeight = box.halfHeight / scale.y + outsideStroke;
    const obstacles = graph.nodes.filter(node => !omitted.includes(node.id))
      .map(node => ({ x: (node.x - start.x) / scale.x, y: (node.y - start.y) / scale.y }));
    const hits = (a, b, o) => {
      let enter = 0, leave = 1;
      for (const [axis, half] of [['x', halfWidth], ['y', halfHeight]]) {
        const speed = b[axis] - a[axis], distance = o[axis] - a[axis];
        if (Math.abs(speed) < 1e-7) {
          if (Math.abs(distance) > half) return false;
          continue;
        }
        const [first, last] = [(distance - half) / speed, (distance + half) / speed].sort((x, y) => x - y);
        enter = Math.max(enter, first);
        leave = Math.min(leave, last);
        if (enter > leave) return false;
      }
      return true;
    };
    const a = { x: 0, y: 0 }, b = { x: dx, y: dy };
    const blocked = obstacles.filter(o => hits(a, b, o));
    if (!blocked.length) return [start, end];
    const along = blocked.map(o => o.x * ux + o.y * uy);
    const across = blocked.map(o => -o.x * uy + o.y * ux);
    const apron = Math.abs(ux) * halfWidth + Math.abs(uy) * halfHeight + 8;
    const offset = Math.abs(uy) * halfWidth + Math.abs(ux) * halfHeight + 8;
    const left = Math.max(0, Math.min(...along) - apron);
    const right = Math.min(length, Math.max(...along) + apron);
    for (const over of [Math.min(...across) - offset, Math.max(...across) + offset].sort((x, y) => Math.abs(x) - Math.abs(y))) {
      const at = (s, t) => ({ x: s * ux - t * uy, y: s * uy + t * ux });
      const route = [a, at(left, 0), at(left, over), at(right, over), at(right, 0), b];
      const points = route.map(p => ({ x: start.x + p.x * scale.x, y: start.y + p.y * scale.y }));
      if (points.some(p => p.x < 4 * scale.x || p.x > W - 4 * scale.x || p.y < 4 * scale.y || p.y > H - 4 * scale.y) ||
          obstacles.some(o => route.slice(1).some((p, i) => hits(route[i], p, o)))) continue;
      return points.filter((p, i) => !i || p.x !== points[i - 1].x || p.y !== points[i - 1].y);
    }
    return [start, end];
  }
  function strokeShape(points) {
    const [a, b] = points;
    return points.length === 2 ? ['line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y }] :
      ['polyline', { points: points.map(p => p.x + ',' + p.y).join(' ') }];
  }
  function dockRoute(a, b, omitted, order, { sx, sy }) {
    const dx = (b.point.x - a.point.x) * sx, dy = (b.point.y - a.point.y) * sy;
    const outwardA = a.x * dx + a.y * dy, outwardB = -b.x * dx - b.y * dy;
    const extend = (end, length) => {
      const space = end.x ? (end.x < 0 ? end.point.x : W - end.point.x) * sx :
        (end.y < 0 ? end.point.y : H - end.point.y) * sy;
      const step = Math.max(0, Math.min(length, space - 2));
      return { x: end.point.x + end.x * step / sx, y: end.point.y + end.y * step / sy };
    };
    // A compact perpendicular segment at each connected end. Shorten the
    // segments when the two visible ends face one another in a narrow gap.
    const aLead = extend(a, outwardA > 0 ? Math.min(14, outwardA / 3) : 14);
    const bLead = extend(b, outwardB > 0 ? Math.min(14, outwardB / 3) : 14);
    const route = routeBond(aLead, bLead, omitted, order);
    const points = [a.point, ...route, b.point].filter((p, i, points) =>
      !i || Math.abs(p.x - points[i - 1].x) + Math.abs(p.y - points[i - 1].y) > 1e-7);
    return points.filter((p, i) => {
      if (i === 0 || i === points.length - 1) return true;
      const ax = p.x - points[i - 1].x, ay = p.y - points[i - 1].y;
      const bx = points[i + 1].x - p.x, by = points[i + 1].y - p.y;
      return Math.abs(ax * by - ay * bx) > 1e-7 || ax * bx + ay * by < 0;
    });
  }
  function bondStrokes(points, order, chosen, bondId, obscured, mask) {
    const scale = boardDelta(1, 1);
    const offsets = order === 3 ? [-6, 0, 6] : order === 2 ? [-3, 3] : [0];
    const normal = (a, b) => {
      const x = (b.x - a.x) / scale.x, y = (b.y - a.y) / scale.y;
      const length = Math.hypot(x, y) || 1;
      return { x: -y / length, y: x / length };
    };
    const distance = (a, b) => Math.hypot((b.x - a.x) / scale.x, (b.y - a.y) / scale.y);
    for (const offset of offsets) {
      const shifted = points.flatMap((p, i) => {
        const a = i > 0 ? normal(points[i - 1], p) : { x: 0, y: 0 };
        const b = i < points.length - 1 ? normal(p, points[i + 1]) : { x: 0, y: 0 };
        const join = 1 + a.x * b.x + a.y * b.y;
        const shift = (x, y) => ({ x: p.x + x * offset * scale.x, y: p.y + y * offset * scale.y });
        if (!offset) return [p];
        if (join <= .12) return [shift(a.x, a.y), shift(b.x, b.y)];
        const movement = Math.hypot(a.x + b.x, a.y + b.y) * Math.abs(offset) / join;
        // Bevel a tight join rather than let an offset stroke shorten or
        // reverse a nearby perpendicular docking segment.
        if (i === 1 && movement > distance(points[0], p) / 2 ||
            i === points.length - 2 && movement > distance(p, points[i + 1]) / 2)
          return [shift(a.x, a.y), shift(b.x, b.y)];
        return [shift((a.x + b.x) / join, (a.y + b.y) / join)];
      });
      const [tag, shape] = strokeShape(shifted);
      drawSegment(tag, { ...shape, class: 'puzzle-bond-visible' + (chosen ? ' is-selected' : '') + (obscured ? ' is-obscured-free' : ''),
        'data-order': order, 'data-free-bond': bondId, 'aria-hidden': 'true',
        ...(mask ? { mask } : {}) });
    }
  }
  function drawSegment(tag, attributes, parentElement = svg) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    parentElement.append(node);
    return node;
  }
  function straightBondMask(id, order, start, end, owners, outline) {
    // Keep the axis straight, but leave a visible space around any other tile
    // that happens to lie between the connected group and the free endpoint.
    const x = (outline.halfWidth + 5) / outline.sx, y = (outline.halfHeight + 5) / outline.sy;
    const strokeExtent = (order - 1) * 3 + 2;
    const searchX = x + strokeExtent / outline.sx, searchY = y + strokeExtent / outline.sy;
    const blocked = graph.nodes.filter(node => !owners.includes(node.id) &&
      Math.min(start.x, end.x) <= node.x + searchX && Math.max(start.x, end.x) >= node.x - searchX &&
      Math.min(start.y, end.y) <= node.y + searchY && Math.max(start.y, end.y) >= node.y - searchY);
    if (!blocked.length) return null;
    const maskId = 'puzzle-free-bond-mask-' + id;
    const mask = drawSegment('mask', { id: maskId, maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: W, height: H });
    drawSegment('rect', { x: 0, y: 0, width: W, height: H, fill: '#fff' }, mask);
    for (const node of blocked)
      drawSegment('rect', { x: node.x - x, y: node.y - y, width: 2 * x, height: 2 * y, fill: '#000' }, mask);
    return 'url(#' + maskId + ')';
  }
  function focusBond(id, endpoint) {
    const bond = '[data-free-bond="' + id + '"]';
    const handle = endpoint === undefined ? null : handleLayer.querySelector('.preview-bond-end[data-end="' + endpoint + '"]' + bond);
    (handle || svg.querySelector('.preview-bond-hit[tabindex]' + bond))?.focus({ preventScroll: true });
  }
  function renderBonds() {
    svg.replaceChildren();
    handleLayer.replaceChildren();
    const outline = groupOutline();
    for (const [index, piece] of pieces.entries()) {
      const chosen = selected?.kind === 'bond' && selected.id === piece.id;
      const [aEnd, bEnd] = piece.ends;
      const selfLink = aEnd.node && aEnd.node === bEnd.node;
      const oneConnected = Boolean(aEnd.node) !== Boolean(bEnd.node);
      if (selfLink || !aEnd.node || !bEnd.node) delete piece.axis;
      if (oneConnected) {
        const connected = aEnd.node ? 0 : 1;
        const anchor = piece.ends[connected];
        piece.ends[1 - connected] = alignFreeEnd(anchor, endPosition(anchor), piece.ends[1 - connected], outline);
      }
      const [a, b] = piece.ends.map(endPosition);
      if (!selfLink && !oneConnected) {
        if (aEnd.node && bEnd.node && a.y === b.y && a.x !== b.x) {
          piece.axis = 'x';
          aEnd.side = a.x < b.x ? 'right' : 'left';
          bEnd.side = a.x < b.x ? 'left' : 'right';
        } else if (aEnd.node && bEnd.node && a.x === b.x && a.y !== b.y) {
          piece.axis = 'y';
          aEnd.side = a.y < b.y ? 'bottom' : 'top';
          bEnd.side = a.y < b.y ? 'top' : 'bottom';
        } else {
          delete piece.axis;
          if (aEnd.side) faceOtherEnd(aEnd, a, b, outline);
          if (bEnd.side) faceOtherEnd(bEnd, b, a, outline);
        }
      }
      const first = dockGeometry(piece.ends[0], a, b, outline), last = dockGeometry(piece.ends[1], b, a, outline);
      const start = first.point, end = last.point;
      let route;
      if (start.x === end.x && start.y === end.y) {
        // Keep coincident ends selectable, including a self-link before Check.
        const radius = boardDelta(12, 0).x;
        const y = boardDelta(0, 12).y;
        const { x: xDir, y: yDir } = first.side ? first : last.side ? last : { x: 0, y: -1 };
        const outside = { x: start.x + xDir * radius, y: start.y + yDir * y };
        route = [start, outside, { x: outside.x - yDir * radius, y: outside.y + xDir * y },
          { x: outside.x + (xDir - yDir) * radius, y: outside.y + (yDir + xDir) * y },
          { x: outside.x + xDir * radius, y: outside.y + yDir * y }, start];
      } else if (oneConnected || piece.axis) {
        route = [start, end];
      } else {
        const omitted = selfLink ? [] : [aEnd.node, bEnd.node];
        route = dockRoute(first, last, omitted, piece.order, outline);
      }
      const [tag, shape] = strokeShape(route);
      const mask = oneConnected || piece.axis ?
        straightBondMask(piece.id, piece.order, start, end, [aEnd.node, bEnd.node], outline) : null;
      drawSegment(tag, { ...shape,
        class: 'preview-bond-hit', 'data-free-bond': piece.id, tabindex: solved ? '-1' : '0',
        'data-node-a': piece.ends[0].node || '', 'data-node-b': piece.ends[1].node || '',
        'data-side-a': first.side || '', 'data-side-b': last.side || '',
        ...(mask ? { mask } : {}),
        role: 'button', 'aria-pressed': chosen, 'aria-label': orderName(piece.order) + ' δεσμός ' + (index + 1) });
      const obscured = piece.ends.some(point => !point.node &&
        graph.nodes.some(node => outlineDistance(point, node, outline) <= 0));
      bondStrokes(route, piece.order, chosen, piece.id, obscured, mask);
      if (chosen && !solved && !panning) {
        const radius = boardDelta(7, 7);
        const endShape = 'scaleY(' + radius.y / radius.x + ')';
        const endDistance = Math.hypot((end.x - start.x) * outline.sx, (end.y - start.y) * outline.sy);
        // Leave the middle half available for moving a short bond.
        const hitRadius = Math.min(11, endDistance / 4);
        [start, end].forEach((p, i) => {
          if (piece.ends[i].node && (!selected.revealAttached || drag?.active)) return;
          const endpoint = { cx: p.x, cy: p.y, 'data-free-bond': piece.id, 'data-end': i };
          if (hitRadius > 8) {
            const hit = drawSegment('circle', { ...endpoint, r: hitRadius / outline.sx,
              class: 'preview-bond-end-hit', 'aria-hidden': 'true' }, handleLayer);
            hit.style.setProperty('--preview-end-shape', endShape);
          }
          const handle = drawSegment('circle', { ...endpoint, r: radius.x, class: 'preview-bond-end',
            tabindex: 0, role: 'button',
            'aria-label': (piece.ends[i].node ? 'Συνδεδεμένο άκρο ' : 'Ελεύθερο άκρο ') + (i + 1) }, handleLayer);
          handle.style.pointerEvents = 'all';
          handle.style.setProperty('--preview-end-shape', endShape);
        });
      }
    }
  }
  function controls() {
    $('check-answer').disabled = busy || !current || solved || (!graph.nodes.length && !pieces.length);
    const slot = practice.slots.get(practice.key);
    $('next-molecule').disabled = busy || (lesson ? !current : !(slot?.nextPool ?? slot?.pool)?.length);
    $('undo-action').disabled = busy || solved || !undo.length;
    $('pan-tool').disabled = busy || solved || (!graph.nodes.length && !pieces.length);
    $('pan-tool').setAttribute('aria-pressed', String(panning));
    $('remove-selection').disabled = busy || solved || !selected;
    const node = selected && selected.kind === 'node' && graph.nodes.find(n => n.id === selected.id);
    $('selection-label').textContent = node ? label(node.hydrogens, node.element) :
      selected ? 'δεσμός' : 'κανένα';
    document.querySelectorAll('[data-hydrogens]').forEach(b => { b.disabled = busy || !current || solved || graph.nodes.length >= E.MAX_NODES || b.dataset.element === 'O' && !(b.dataset.hydrogens === '0' ? hasBankOxygen() : hasHydroxylPieces()); });
    board.classList.toggle('is-panning', panning);
    board.classList.toggle('is-pan-dragging', !!drag?.whole && drag.active);
    board.setAttribute('aria-busy', String(busy));
    $('rotate-bond').disabled = busy || solved || selected?.kind !== 'bond';
    $('free-bond-bank').querySelectorAll('button').forEach(button => { button.disabled = busy || !current || solved; });
  }
  function render(focusId) {
    if (!drag) frameNodes();
    const active = document.activeElement?.dataset;
    nodesLayer.replaceChildren();
    graph.nodes.forEach((node, i) => {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'puzzle-node';
      button.dataset.nodeId = node.id;
      if (node.element === 'O') button.dataset.element = 'O';
      button.textContent = label(node.hydrogens, node.element);
      button.style.left = (node.x / W * 100) + '%'; button.style.top = (node.y / H * 100) + '%';
      button.setAttribute('aria-label', 'Ομάδα ' + (i + 1) + ': ' + label(node.hydrogens, node.element));
      const isSelected = selected && selected.kind === 'node' && selected.id === node.id;
      button.setAttribute('aria-pressed', String(!!isSelected));
      button.classList.toggle('is-selected', !!isSelected);
      button.classList.toggle('is-magnetized', Boolean(drag?.overBoard && drag.magnets.some(anchor => anchor.node === node.id)));
      button.disabled = solved;
      nodesLayer.append(button);
    });
    syncGraph(); renderBonds(); controls();
    $('empty-board').hidden = !!(graph.nodes.length || pieces.length);
    if (focusId || active?.nodeId) setFocus(focusId || active.nodeId);
    else if (active?.freeBond && !solved) focusBond(active.freeBond, active.end);
    postSize();
    publish();
  }
  function postSize() {
    if (viewportEnabled) { viewportUI?.refresh(); return; }
    if (lesson) {
      if (lesson.sizeFrame !== null || stopped) return;
      lesson.sizeFrame = requestAnimationFrame(() => {
        lesson.sizeFrame = null;
        if (!lesson.current || !lesson.current.loaded || stopped) return;
        const height = Math.ceil(document.body.getBoundingClientRect().height);
        if (Number.isFinite(height) && height !== lesson.lastHeight) { lesson.lastHeight = height; postLesson('resize', { height }); }
      });
    } else if (embedded && parent !== window) parent.postMessage({ type: 'namelecule-puzzle-size', height: document.documentElement.scrollHeight }, location.origin);
  }
  function cancelReveal() { clearTimeout(revealTimer); }
  function reveal(el) {
    if (viewportEnabled) { viewportUI?.refresh(); return; }
    cancelReveal();
    revealTimer = setTimeout(() => {
      const r = el.getBoundingClientRect();
      if (lesson) {
        if (lesson.current && lesson.current.loaded) postLesson('reveal', { startY: r.top + scrollY,
          endY: r.bottom + scrollY, purpose: el === $('feedback') ? 'feedback' : el === $('piece-bank') ? 'entry' : 'construction' });
        return;
      }
      if (r.bottom > innerHeight - 14 || r.top < 10) {
        el.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'instant' : 'smooth' });
      }
    }, 180);
  }
  ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach(type => addEventListener(type, () => {
    if (viewportEnabled) return;
    cancelReveal(); if (lesson && lesson.current && lesson.current.loaded) postLesson('scroll-interrupt', {});
  }, { passive: true }));

  function canAddGroup(hydrogens, element) {
    return !busy && !solved && graph.nodes.length < E.MAX_NODES &&
      (element === 'C' || element === 'O' && (hydrogens === 1 && hasHydroxylPieces() || hydrogens === 0 && hasBankOxygen()));
  }
  function createGroup(hydrogens, element, point) {
    let id; do { id = 'piece-' + (++serial); } while (graph.nodes.some(n => n.id === id));
    const node = { id, hydrogens, ...(element === 'O' ? { element } : {}), ...point };
    graph.nodes.push(node);
    return node;
  }
  function addGroup(hydrogens, point, element = 'C') {
    if (!canAddGroup(hydrogens, element)) return;
    const p = freePoint(point || { x: W / 2, y: H / 2 });
    if (!p) { announce('Δεν υπάρχει ελεύθερη θέση για νέο κομμάτι. Μετακίνησε μια ομάδα και δοκίμασε ξανά.'); return; }
    saveChange();
    const { id } = createGroup(hydrogens, element, p);
    selected = { kind: 'node', id };
    announce('Προστέθηκε ' + label(hydrogens, element) + '.');
    render(id);
    reveal($('check-answer'));
  }
  function chooseNode(id) {
    if (busy || solved || panning || !graph.nodes.some(node => node.id === id)) return;
    selected = { kind: 'node', id };
    render(id);
  }
  function spareBondPosition(offset) {
    const step = boardDelta(0, 22).y;
    const segments = pieces.map(piece => piece.ends.map(endPosition));
    for (const x of [.5, .23, .77].map(fraction => W * fraction)) {
      for (let y = step; y <= H - step; y += step) {
        if (snapEnd({ x: x - offset, y }).node || snapEnd({ x: x + offset, y }).node) continue;
        if (segments.some(([a, b]) => x + offset > Math.min(a.x, b.x) &&
            x - offset < Math.max(a.x, b.x) && y + step > Math.min(a.y, b.y) &&
            y - step < Math.max(a.y, b.y))) continue;
        return { x, y };
      }
    }
    return { x: W / 2, y: H * (.1 + .8 * (pieces.length * .61803398875 % 1)) };
  }
  function addBond(order, point) {
    if (busy || solved) return;
    const offset = boardDelta(46, 0).x;
    const center = point || spareBondPosition(offset);
    const attach = point ? snapEnd : fitEnd;
    saveChange();
    const piece = { id: ++bondSerial, order, ends: [
      attach({ x: center.x - offset, y: center.y }), attach({ x: center.x + offset, y: center.y }),
    ] };
    pieces.push(piece);
    chooseBond(piece.id);
  }
  function chooseBond(id, endpoint, revealAttached = false) {
    if (busy || solved || panning) return;
    selected = { kind: 'bond', id, revealAttached };
    render();
    focusBond(id, endpoint);
  }
  function rotateBond() {
    const piece = selected?.kind === 'bond' && pieces.find(bond => bond.id === selected.id);
    if (!piece || busy || solved) return;
    const [a, b] = piece.ends.map(endPosition);
    const r = board.getBoundingClientRect(), sy = r.height / H, sx = r.width / W;
    if (!sx || !sy) return;
    const fixed = piece.ends.filter(end => end.node).length === 1 ? piece.ends.findIndex(end => end.node) : -1;
    const center = fixed < 0 ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : [a, b][fixed];
    saveChange();
    piece.ends = [a, b].map((point, i) => i === fixed ? piece.ends[i] :
      snapEnd({ x: center.x - (point.y - center.y) * sy / sx, y: center.y + (point.x - center.x) * sx / sy }));
    chooseBond(piece.id);
  }
  function removeSelected() {
    if (!selected || solved || busy) return;
    if (drag) finishDrag(null, true);
    saveChange();
    if (selected.kind === 'node') {
      const id = selected.id;
      const node = graph.nodes.find(n => n.id === id);
      const outline = groupOutline();
      for (const piece of pieces) {
        const positions = piece.ends.map(endPosition);
        piece.ends = piece.ends.map((end, i) =>
          end.node === id ? dockGeometry(end, node, positions[1 - i], outline).point : end);
      }
      graph.nodes = graph.nodes.filter(n => n.id !== id);
      announce('Η ομάδα αφαιρέθηκε. Είναι ξανά διαθέσιμη στα κομμάτια.');
    } else { pieces = pieces.filter(piece => piece.id !== selected.id); announce('Ο δεσμός αφαιρέθηκε.'); }
    selected = null; render();
  }
  function moveNode(id, point) {
    const node = graph.nodes.find(group => group.id === id);
    if (!node) return;
    const outline = groupOutline();
    const wanted = fitPoint(point);
    const constrained = axialTilePosition(node, wanted, outline);
    const next = constrained === wanted ? freePoint(wanted, id) : constrained;
    if (next && tilePositionAvailable(next, node, outline)) Object.assign(node, next);
  }
  $('piece-bank').addEventListener('click', event => {
    if (performance.now() < ignoreClickUntil) return;
    const b = event.target.closest('[data-hydrogens]');
    if (b && !b.hidden && !b.disabled) addGroup(Number(b.dataset.hydrogens), undefined, b.dataset.element || 'C');
  });
  $('free-bond-bank').addEventListener('click', event => {
    if (performance.now() < ignoreClickUntil) return;
    const b = event.target.closest('[data-free-tool]');
    if (b && !b.disabled) addBond(Number(b.dataset.freeTool));
  });
  nodesLayer.addEventListener('click', event => {
    if (performance.now() < ignoreClickUntil) return;
    const b = event.target.closest('[data-node-id]');
    if (b) chooseNode(b.dataset.nodeId);
  });
  function bondPointerTarget(event) {
    if (event.pointerType !== 'touch' || !event.target.matches('.preview-bond-end-hit')) return event.target;
    // On a device with both touch and hover, keep the original touch target.
    return document.elementsFromPoint(event.clientX, event.clientY)
      .find(node => !node.matches('.preview-bond-end-hit')) || board;
  }
  board.addEventListener('click', event => {
    if (performance.now() < ignoreClickUntil) return;
    const target = bondPointerTarget(event).closest('[data-free-bond]');
    if (target) chooseBond(Number(target.dataset.freeBond), target.dataset.end, true);
  });
  $('rotate-bond').addEventListener('click', rotateBond);
  board.addEventListener('keydown', event => {
    if (busy || solved || drag) return;
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const delta = arrows[event.key], { nodeId, freeBond, end } = event.target.dataset;
    const bond = freeBond && pieces.find(piece => piece.id === Number(freeBond));
    const node = nodeId && graph.nodes.find(group => group.id === nodeId);
    const revealAttached = selected?.kind === 'bond' && selected.id === bond?.id && selected.revealAttached;
    if (panning && delta) {
      const shift = boardDelta(delta[0] * 18, delta[1] * 18);
      const before = constructionState(), after = translateConstruction(before, shift.x, shift.y);
      if (JSON.stringify(before) !== JSON.stringify(after)) { saveChange(before); restoreConstruction(after); render(); }
      board.focus({ preventScroll: true });
    } else if (!panning && delta && (bond || node)) {
      saveChange();
      const step = bond?.ends.some((point, i) => point.node && (end === undefined || Number(end) === i)) ? 52 : 18;
      const shift = boardDelta(delta[0] * step, delta[1] * step);
      if (bond) {
        bond.ends = bond.ends.map((point, i) => {
          if (end !== undefined && Number(end) !== i) return point;
          const a = point.aim || endPosition(point);
          return snapEnd({ x: a.x + shift.x, y: a.y + shift.y });
        });
        chooseBond(bond.id, end, revealAttached);
      } else {
        moveNode(node.id, { x: node.x + shift.x, y: node.y + shift.y });
        chooseNode(node.id);
      }
    } else if (!panning && bond && event.key.toLowerCase() === 'r') {
      selected = { kind: 'bond', id: bond.id };
      rotateBond();
    } else if (!panning && bond && /^[123]$/.test(event.key)) {
      if (bond.order !== Number(event.key)) { saveChange(); bond.order = Number(event.key); }
      chooseBond(bond.id, end, revealAttached);
    } else if (!panning && bond && (event.key === 'Enter' || event.key === ' ')) {
      const free = bond.ends.findIndex(point => !point.node);
      chooseBond(bond.id, end ?? Math.max(0, free), true);
    } else if (!panning && (event.key === 'Delete' || event.key === 'Backspace')) {
      if (bond) selected = { kind: 'bond', id: bond.id };
      else if (node) selected = { kind: 'node', id: node.id };
      removeSelected();
      board.focus({ preventScroll: true });
    } else if (event.key !== 'Escape' || !cancelLocalInteraction()) return;
    event.preventDefault();
    event.stopPropagation();
  });
  $('pan-tool').addEventListener('click', () => setPanMode(!panning));
  $('remove-selection').addEventListener('click', event => {
    const previous = document.activeElement;
    removeSelected();
    if (standalone && previous === event.currentTarget) restorePickerFocus(previous, board);
  });
  $('undo-action').addEventListener('click', event => {
    if (busy || solved || !undo.length) return;
    const previous = document.activeElement;
    if (drag) finishDrag(null, true);
    restoreConstruction(undo.pop()); submitted = false; selected = null; clearFeedback(); render(); announce('Η τελευταία αλλαγή αναιρέθηκε.');
    if (standalone && previous === event.currentTarget) restorePickerFocus(previous, board);
  });
  $('check-answer').addEventListener('click', () => {
    if (busy || solved || drag || !current || (!graph.nodes.length && !pieces.length)) return;
    const result = evaluateConstruction();
    attempts++; submitted = true;
    $('feedback').hidden = false; $('feedback').textContent = result.message;
    $('feedback').classList.toggle('success', result.correct);
    if (result.correct && lesson && lesson.current.explanation) {
      const explanation = document.createElement('p'); explanation.textContent = lesson.current.explanation; $('feedback').append(explanation);
    }
    if (result.correct) {
      solved = true; panning = false;
      $('game-status').textContent = 'Σωστά! Η δομή σου αντιστοιχεί στο όνομα ' + current.name + '.';
    }
    render(); viewportUI?.feedback(result.correct, true); reveal($('feedback'));
  });

  document.addEventListener('pointerdown', event => {
    if (busy || solved || event.button !== 0 || drag) return;
    const whole = panning && board.contains(event.target);
    const item = whole ? board : bondPointerTarget(event).closest('[data-node-id], [data-hydrogens], [data-free-tool], [data-free-bond]');
    if (!item || item.disabled) return;
    cancelReveal();
    const { nodeId, hydrogens, element, freeTool, freeBond, end } = item.dataset;
    const capture = whole || nodeId || freeBond ? board : freeTool ? $('free-bond-bank') : $('piece-bank');
    const bond = freeBond && pieces.find(b => b.id === Number(freeBond));
    const point = localPoint(event.clientX, event.clientY);
    const node = graph.nodes.find(group => group.id === nodeId);
    drag = { pointerId: event.pointerId, item, capture, whole,
      emptyPanPress: whole && emptyBoardSpace(event.target), nodeId, hydrogens: Number(hydrogens),
      element: element || 'C', order: Number(freeTool), bondId: bond?.id, end, x: event.clientX, y: event.clientY,
      before: constructionState(), previousSelection: selected, originalNodeId: nodeId, start: bond?.ends.map(endpoint => ({ ...endPosition(endpoint) })),
      grab: node ? { x: node.x - point.x, y: node.y - point.y } : { x: 0, y: 0 },
      locks: [], magnets: [], overBoard: board.contains(item), active: false };
    if (bond) drag.previousEnds = end === undefined ? drag.start : drag.start.map((start, i) => Number(end) === i ? point : start);
    if (bond && end !== undefined && bond.ends[Number(end)].node) drag.locks[Number(end)] = bond.ends[Number(end)];
    capture.setPointerCapture(event.pointerId);
    if (whole) event.preventDefault();
  });
  const detachDistance = 14;
  function moveBondDrag(d, point, shift, outline) {
    const offset = 46 / outline.sx;
    if (d.order && !d.bondId) {
      d.bondId = ++bondSerial;
      pieces.push({ id: d.bondId, order: d.order, ends: [point, point] });
      selected = { kind: 'bond', id: d.bondId };
    }
    const bond = pieces.find(piece => piece.id === d.bondId);
    if (!bond) return;
    const fixedEnds = d.start && d.before.pieces.find(piece => piece.id === d.bondId).ends;
    const positions = d.start ? d.start.map(start => ({ x: start.x + shift.x, y: start.y + shift.y })) :
      [{ x: point.x - offset, y: point.y }, { x: point.x + offset, y: point.y }];
    if (d.end !== undefined) positions[Number(d.end)] = point;
    const raw = positions.map(fitEnd);
    for (const [index, aim] of raw.entries()) {
      if (d.end !== undefined ? index !== Number(d.end) : fixedEnds?.[index]?.node) continue;
      const old = d.locks[index];
      const locked = old && graph.nodes.find(node => node.id === old.node);
      const other = bond.ends[1 - index];
      const side = other.side;
      const projected = !locked && other.node;
      const next = projected ? alignFreeEnd(other, endPosition(other), aim, outline) : aim;
      raw[index] = next;
      if (!locked || outlineDistance(aim, locked, outline) > detachDistance) {
        let first = Infinity, target;
        const previous = d.resumed || side !== other.side ? next : d.previousEnds?.[index] || next;
        for (const node of graph.nodes) {
          if (node.id === old?.node || projected && node.id === other.node) continue;
          // A handle already covering another tile can be pulled clear of it.
          // Only an approach to the tile counts as a new contact.
          if (outlineDistance(previous, node, outline) <= 3 && outlineDistance(next, node, outline) > 3) continue;
          const contact = firstContact(previous, next, node, outline);
          if (contact !== null && contact < first) {
            first = contact;
            target = { node: node.id, side: dockSide(between(previous, next, contact), node, outline) };
          }
        }
        // An explicit handle drag can still select a second group off the
        // current axis when the pointer itself reaches that group's outline.
        if (!target && d.end !== undefined && other.node) {
          const aimed = snapEnd(aim);
          if (aimed.node && aimed.node !== old?.node &&
              (aimed.node !== other.node || outlineDistance(aim, endPosition(other), outline) < -8)) target = aimed;
        }
        d.locks[index] = target;
      }
      const anchor = d.locks[index];
      bond.ends[index] = anchor || next;
      if (anchor) d.magnets.push(anchor);
    }
    d.previousEnds = raw;
  }
  function alignedGroupContact(anchor, endpoint, outline) {
    const origin = endPosition(anchor);
    const { x, y } = dockGeometry(anchor, origin, endpoint, outline);
    const axis = x ? 'x' : 'y', cross = x ? 'y' : 'x';
    const extension = x ? x * outline.halfWidth / outline.sx : y * outline.halfHeight / outline.sy;
    return { axis, cross, aligned: { [axis]: endpoint[axis] + extension, [cross]: origin[cross] },
      side: x ? (x > 0 ? 'left' : 'right') : (y > 0 ? 'top' : 'bottom') };
  }
  function attachGroupContact(node, contact) {
    const { bond, index, side, axis } = contact;
    bond.ends[index] = { node: node.id, side };
    if (axis) bond.axis = axis;
  }
  function attachCompanionEnds(d, node, outline) {
    for (const bond of pieces) {
      for (const [index, endpoint] of bond.ends.entries()) {
        const anchor = bond.ends[1 - index];
        if (endpoint.node || anchor.node === node.id || outlineDistance(endpoint, node, outline) > 3) continue;
        const contact = { bond, index, point: endpoint, side: dockSide(endpoint, node, outline) };
        if (anchor.node) {
          const { aligned, axis, cross, side } = alignedGroupContact(anchor, endpoint, outline);
          if (Math.abs(aligned[cross] - node[cross]) > 1e-6 ||
              Math.abs(aligned[axis] - node[axis]) * (axis === 'x' ? outline.sx : outline.sy) > 3) continue;
          Object.assign(contact, { axis, side });
        }
        attachGroupContact(node, contact);
        (d.companions ||= []).push(contact);
      }
    }
  }
  function releaseGroupContacts(d) {
    for (const { bond, index, point } of [d.reverse, ...(d.companions || [])]) {
      bond.ends[index] = point;
      delete bond.axis;
    }
    d.reverse = undefined;
    d.companions = undefined;
  }
  function moveGroupDrag(d, point, outline) {
    let node = graph.nodes.find(group => group.id === d.nodeId);
    const wanted = fitPoint({ x: point.x + d.grab.x, y: point.y + d.grab.y });
    const previousSnap = d.reverse;
    const previousCompanions = d.companions;
    if (previousSnap?.axis) {
      const { axis, cross, aligned, alongOffset } = previousSnap;
      const crossDistance = Math.abs(wanted[cross] - aligned[cross]) * (cross === 'x' ? outline.sx : outline.sy);
      const lockedInBothDirections = d.companions?.some(contact => contact.axis && contact.axis !== axis);
      const alongDistance = Math.min(Math.abs(wanted[axis] - aligned[axis]), Math.abs(alongOffset +
        wanted[axis] - aligned[axis])) * (axis === 'x' ? outline.sx : outline.sy);
      if (crossDistance <= (cross === 'x' ? outline.halfWidth : outline.halfHeight) + detachDistance &&
          (!lockedInBothDirections || alongDistance <= (axis === 'x' ? outline.halfWidth : outline.halfHeight) + detachDistance)) {
        d.groupPosition = wanted;
        const next = axialTilePosition(node, fitPoint({ ...aligned, [axis]: wanted[axis] + alongOffset }), outline);
        if (tilePositionAvailable(next, node, outline)) Object.assign(node, next);
        attachCompanionEnds(d, node, outline);
        d.magnets.push({ node: node.id });
        return;
      }
      releaseGroupContacts(d);
    }
    // A temporary non-axial snap can acquire perpendicular companion bonds.
    // Use the pointer's intended position to let the learner pull away even
    // when the previewed tile has become constrained on both axes.
    if (d.reverse && outlineDistance(d.reverse.point, wanted, outline) > detachDistance) releaseGroupContacts(d);
    const next = axialTilePosition(node, wanted, outline);
    const available = tilePositionAvailable(next, node, outline);
    const previous = d.resumed ? next : d.groupPosition || node || next;
    d.groupPosition = next;
    if (!node && !canAddGroup(d.hydrogens, d.element)) return;
    if (!d.reverse) {
      let first = Infinity;
      for (const bond of pieces) {
        for (const [index, endpoint] of bond.ends.entries()) {
          if (endpoint.node || node && bond.ends[1 - index].node === node.id ||
              previousSnap?.bond === bond && previousSnap.index === index ||
              previousCompanions?.some(contact => contact.bond === bond && contact.index === index)) continue;
          // Invert the group's motion so the same contour test applies to its
          // stationary target. The endpoint crosses a group held at 'next'.
          const approach = { x: endpoint.x + next.x - previous.x, y: endpoint.y + next.y - previous.y };
          const contact = firstContact(approach, endpoint, next, outline);
          if (contact === null || contact >= first) continue;
          const anchor = bond.ends[1 - index];
          if (!anchor.node && !available) continue;
          let candidate = { bond, index, point: endpoint, side: dockSide(between(approach, endpoint, contact), next, outline) };
          if (anchor.node) {
            const alignment = alignedGroupContact(anchor, endpoint, outline);
            const { aligned, axis, cross } = alignment;
            const allowed = axialTilePosition(node, aligned, outline);
            if (!tilePositionAvailable(aligned, node, outline) || allowed[cross] !== aligned[cross] ||
                allowed[axis] !== aligned[axis]) continue;
            candidate = { ...candidate, ...alignment, alongOffset: aligned[axis] - wanted[axis] };
          }
          first = contact;
          d.reverse = candidate;
        }
      }
    }
    const finalPosition = d.reverse?.aligned || (available ? next : null);
    if (!finalPosition) return;
    if (node) Object.assign(node, finalPosition);
    else {
      node = createGroup(d.hydrogens, d.element, finalPosition);
      d.nodeId = node.id;
      selected = { kind: 'node', id: node.id };
    }
    if (d.reverse) {
      attachGroupContact(node, d.reverse);
      attachCompanionEnds(d, node, outline);
    }
    if (d.reverse) d.magnets.push({ node: node.id });
  }
  function moveDrag(d, event) {
    const point = localPoint(event.clientX, event.clientY);
    const shift = boardDelta(event.clientX - d.x, event.clientY - d.y);
    d.magnets = [];
    if (d.whole) restoreConstruction(translateConstruction(d.before, shift.x, shift.y));
    else if (d.bondId || d.order) moveBondDrag(d, point, shift, groupOutline());
    else moveGroupDrag(d, point, groupOutline());
  }
  document.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (!drag.active && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 7) return;
    if (!drag.active) {
      drag.active = true;
      if (!drag.whole && !drag.bondId && !drag.nodeId) {
        drag.ghost = drag.item.cloneNode(true);
        drag.ghost.removeAttribute('id');
        drag.ghost.className = 'puzzle-drag-ghost' + (drag.order ? ' preview-bond-ghost' : '');
        drag.ghost.setAttribute('aria-hidden', 'true');
        drag.ghost.setAttribute('tabindex', '-1');
        document.body.append(drag.ghost);
      }
    }
    event.preventDefault();
    const wasOverBoard = drag.overBoard;
    drag.overBoard = drag.whole || insideBoard(event.clientX, event.clientY);
    drag.resumed = !wasOverBoard && drag.overBoard;
    if (drag.ghost) {
      drag.ghost.style.left = event.clientX + 'px';
      drag.ghost.style.top = event.clientY + 'px';
      drag.ghost.hidden = drag.overBoard;
    }
    if (drag.overBoard) { moveDrag(drag, event); render(); }
    else if (wasOverBoard) render();
  }, { passive: false });
  function finishDrag(event, cancel) {
    if (!drag || event && event.pointerId !== drag.pointerId) return;
    const d = drag; drag = null;
    d.ghost?.remove();
    if (d.capture.hasPointerCapture(d.pointerId)) d.capture.releasePointerCapture(d.pointerId);
    if (cancel) {
      if (d.active) { restoreConstruction(d.before); selected = d.previousSelection; render(); }
      return;
    }
    ignoreClickUntil = performance.now() + 350;
    if (!d.active) {
      if (d.whole) {
        if (d.emptyPanPress && emptyBoardSpace(document.elementFromPoint(event.clientX, event.clientY))) setPanMode(false);
        return;
      }
      if (d.bondId) chooseBond(d.bondId, d.end, true);
      else if (d.nodeId) chooseNode(d.nodeId);
      else if (d.order) addBond(d.order);
      else addGroup(d.hydrogens, undefined, d.element);
      return;
    }
    if (!d.overBoard) {
      restoreConstruction(d.before);
      selected = d.previousSelection;
      if (d.start || d.originalNodeId) {
        selected = d.start ? { kind: 'bond', id: d.bondId } : { kind: 'node', id: d.originalNodeId };
        removeSelected();
      } else render();
      return;
    }
    // Commit the displayed construction. Only pointermove resolves a contact.
    if (JSON.stringify(constructionState()) !== JSON.stringify(d.before)) saveChange(d.before);
    if (d.bondId) {
      const bond = pieces.find(piece => piece.id === d.bondId);
      if (bond?.ends.every(end => end.node)) selected = null;
      else if (bond) { chooseBond(bond.id, d.end); return; }
    }
    if (d.nodeId) { chooseNode(d.nodeId); return; }
    render();
  }
  document.addEventListener('pointerup', event => finishDrag(event, false));
  document.addEventListener('pointercancel', event => finishDrag(event, true));
  document.addEventListener('lostpointercapture', event => { if (drag && event.pointerId === drag.pointerId) finishDrag(event, true); });
  addEventListener('blur', () => finishDrag(null, true));
  document.addEventListener('dragstart', event => {
    if (event.target.closest('[data-node-id], [data-hydrogens], [data-free-tool], [data-free-bond]')) event.preventDefault();
  });

  function startRound(index, target = catalog[index]) {
    finishDrag(null, true); cancelReveal();
    current = target; if (!current) return;
    graph = { nodes: [], bonds: [] }; undo = []; selected = null; solved = false;
    pieces = []; panning = false;
    attempts = 0; submitted = false;
    $('target-name').textContent = current.name;
    viewportUI?.resetName();

    $('game-status').textContent = 'Διάβασε το όνομα και φτιάξε τον συνεπτυγμένο τύπο του μορίου.';
    clearFeedback(); viewportUI?.stage('editing');
    if (!restoringPractice) announce('Νέο μόριο. Το πλαίσιο είναι κενό.');
    render();
    reveal($('piece-bank'));
  }
  function freshSeed() { return Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join(''); }
  const PRACTICE_PREFIX = 'namelecule-unified-puzzle-v1:';
  const PRACTICE_EVALUATOR = Array.from(atob($('puzzle-evaluator').integrity.slice('sha256-'.length)),
    byte => byte.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  // Αλλάζει όταν τροποποιείται η πολιτική ελέγχου της κατασκευής από τον ελεγκτή.
  const CONTROLLER_GRADING_VERSION = 1;
  const slotBase = () => (practice.group?.source || 'fallback') + ':' + practice.level;
  const slotKey = () => slotBase() + ":" + catalogDescriptor.revision;
  let restoringPractice = false;
  function readPractice(key) {
    try { return JSON.parse(sessionStorage.getItem(PRACTICE_PREFIX + key)); }
    catch (_) { return null; }
  }
  function attemptNumber(baseKey) {
    const value = readPractice(baseKey + ':συνέχεια');
    return Number.isSafeInteger(value) && value > 0 ? value : 0;
  }
  const attemptKey = (baseKey, number) => number ? baseKey + ':νέα-προσπάθεια:' + number : baseKey;
  const reducedKey = (baseKey, pool) => baseKey + ':reduced:' + [...pool].sort().join(',');
  function savedAttempt(baseKey, legacyKey) {
    const number = attemptNumber(baseKey);
    return readPractice(attemptKey(baseKey, number)) || (!number && legacyKey ? readPractice(legacyKey) : null);
  }
  function evaluationProfile(descriptor) {
    const bank = window.NameleculeCheckpointBanks?.get(descriptor.source)?.puzzle;
    return [descriptor.source || '', bank?.elementProfile ?? null, bank?.maxBondOrder ?? null];
  }
  async function sealTarget(molecule, descriptor) {
    const data = {version: 1, evaluator: PRACTICE_EVALUATOR, gradingPolicy: CONTROLLER_GRADING_VERSION, profile: evaluationProfile(descriptor),
      revision: descriptor.revision, id: molecule.id, name: molecule.name, graph: molecule.target};
    return {data, sha256: await digest(JSON.stringify(data))};
  }
  async function recoverTarget(saved, descriptor) {
    if (!Object.hasOwn(saved, 'targetVersion')) {
      // Μόνο το αρχείο που έχει ήδη περάσει τον έλεγχο της ακριβούς έκδοσης.
      const original = verifiedCatalogs.get(descriptor.sha256)?.find(molecule => molecule.id === saved.moleculeId);
      return original ? sealTarget(original, descriptor) : null;
    }
    const {data, sha256} = saved.targetVersion || {};
    if (data?.version !== 1 || data.evaluator !== PRACTICE_EVALUATOR || data.gradingPolicy !== CONTROLLER_GRADING_VERSION || data.id !== saved.moleculeId ||
        data.revision !== descriptor.revision || JSON.stringify(data.profile) !== JSON.stringify(evaluationProfile(descriptor)) ||
        typeof data.name !== 'string' || !data.name.trim() || data.name.length > 512 ||
        !/^[a-f0-9]{64}$/.test(sha256 || '') || !E.validate(data.graph, descriptor.source).valid ||
        await digest(JSON.stringify(data)) !== sha256) return null;
    return saved.targetVersion;
  }
  function savePractice() {
    const key = practice.key;
    const slot = practice.slots.get(key);
    if (!slot?.targetVersion || !current || restoringPractice || lesson || drag) return;
    slot.saved = { moleculeId: current.id, targetVersion: slot.targetVersion, state: { ...constructionState(), attempts, submitted },
      undo: clone(undo), selected: clone(selected), serial };
    const state = snapshot();
    if (pieces.length > 128) return;
    const record = { revision: slot.revision, seed: slot.seed, pool: slot.pool, draws: slot.draws,
      moleculeId: current.id, targetVersion: slot.targetVersion, avoid: slot.avoid || null, state,
      draft: { wire: JSON.stringify(state), pieces, submitted } };
    try {
      sessionStorage.setItem(PRACTICE_PREFIX + key, JSON.stringify(record));
      if (slot.number) sessionStorage.setItem(PRACTICE_PREFIX + slot.storageBase + ':συνέχεια', String(slot.number));
      const source = practice.group?.source || 'fallback';
      sessionStorage.setItem(PRACTICE_PREFIX + (source !== 'fallback' ? 'active' : 'fallback-active'), JSON.stringify({
        source, level: practice.level, revision: slot.revision, storageBase: slot.storageBase
      }));
    } catch (_) { /* Η τρέχουσα προσπάθεια διατηρείται στη μνήμη. */ }
  }
  function drawnMolecule(pool, seed, avoid, draws) {
    const deck = Levels.createDeck(pool, {seed, avoid});
    let id;
    for (let draw = 0; draw < draws; draw++) id = deck.next();
    return id;
  }
  async function currentSlot(pool, descriptor, saved) {
    const {revision} = descriptor;
    const compatible = saved?.revision === revision && /^[a-f0-9]{32}$/.test(saved.seed || '') &&
      Array.isArray(saved.pool) && saved.pool.length > 0 && saved.pool.length <= 10000 &&
      new Set(saved.pool).size === saved.pool.length && saved.pool.every(id => typeof id === 'string' && /^[\w-]{1,128}$/.test(id)) &&
      Number.isSafeInteger(saved.draws) && saved.draws > 0 && saved.draws <= 10000;
    if (compatible) {
      const avoid = saved.avoid && saved.pool.includes(saved.avoid) ? saved.avoid : null;
      const id = drawnMolecule(saved.pool, saved.seed, avoid, saved.draws);
      if (id === saved.moleculeId) {
        const targetVersion = await recoverTarget(saved, descriptor);
        if (targetVersion) return {
          revision, seed: saved.seed, pool: saved.pool, draws: saved.draws, recovered: saved, avoid, targetVersion
        };
      }
    }
    const seed = freshSeed();
    return {revision, seed, pool, draws: 0, blocked: !!saved};
  }
  async function nextPractice() {
    const previousKey = practice.key;
    const slot = practice.slots.get(previousKey);
    const pool = slot?.nextPool ?? slot?.pool;
    if (!pool?.length) return;
    let {storageBase, number} = slot;
    if (slot.nextPool && slot.pool.some(id => !slot.nextPool.includes(id))) {
      storageBase = reducedKey(slotKey(), pool);
      number = attemptNumber(storageBase) + (savedAttempt(storageBase) ? 1 : 0);
    }
    const newCycle = !!slot.nextPool || slot.draws >= 10000;
    const seed = newCycle ? freshSeed() : slot.seed;
    const draws = newCycle ? 1 : slot.draws + 1;
    const avoid = (newCycle ? current?.id : slot.avoid) || null;
    const id = drawnMolecule(pool, seed, avoid, draws);
    const molecule = catalog.find(candidate => candidate.id === id);
    if (!molecule) return;
    const request = loadingSerial;
    const descriptor = catalogDescriptor;
    busy = true; controls();
    let targetVersion;
    try { targetVersion = await sealTarget(molecule, descriptor); }
    catch (_) {
      if (request === loadingSerial && !stopped) {
        busy = false; controls();
        $('game-status').textContent = 'Ο νέος στόχος δεν επαληθεύτηκε. Η προηγούμενη προσπάθεια διατηρήθηκε.';
      }
      return;
    }
    if (request !== loadingSerial || previousKey !== practice.key || stopped) return;
    practice.key = attemptKey(storageBase, number);
    practice.slots.set(practice.key, {revision: slot.revision, storageBase, number, seed, pool, draws, avoid, targetVersion});
    busy = false; startRound(-1, molecule);
    if (standalone) $('puzzle-target-announcement').textContent = 'Νέο μόριο. ' + molecule.name + '.';
    return true;
  }
  let pendingPractice;
  function isActivePractice(group, level) {
    return Boolean(current && group === practice.group && level === practice.level);
  }
  async function choosePracticeLevel(group, level) {
    if (lesson || stopped || isActivePractice(group, level)) return;
    finishDrag(null, true); cancelReveal(); savePractice();
    pendingPractice = {group, level};
    const descriptor = group && group.source !== 'fallback' ? descriptorFor({
      source: group.source, catalogRevision: group.levels.get(level).recipe.catalogRevision
    }) : CURRENT_CATALOG;
    // Το παλιό σχέδιο δεν πρέπει να αξιολογείται όσο αλλάζει η πηγή.
    busy = true; current = null; render();
    let archiveOnly = !!group?.archiveOnly;
    if (!archiveOnly) {
      const request = loadingSerial + 1;
      if (!await load(descriptor, false, false)) {
        if (request !== loadingSerial || stopped) return;
        const legacyKey = (group?.source || 'fallback') + ':' + level;
        if (!savedAttempt(legacyKey + ':' + descriptor.revision, legacyKey)) return;
        archiveOnly = true;
      }
    }
    if (archiveOnly) {
      ++loadingSerial;
      catalogDescriptor = descriptor;
      catalog = [];
      group = {...group, source: group?.source || 'fallback', archiveOnly: true};
    }
    const request = loadingSerial;
    pendingPractice = null;
    practice.group = group;
    practice.level = level;
    updateConstructionInstructions();
    if (group?.source === "enriched" && !group.archiveOnly) catalog = catalog.concat(practice.extraAlkanes);
    const pool = archiveOnly ? [] : group ? group.levels.get(level).ids : Levels.poolFor(level, catalog.map(m => m.id));
    const baseKey = slotKey();
    const primary = savedAttempt(baseKey, slotBase());
    const variant = pool.length && Array.isArray(primary?.pool) && primary.pool.some(id => !pool.includes(id))
      ? reducedKey(baseKey, pool) : null;
    const storageBase = group?.storageBase || (variant && savedAttempt(variant) ? variant : baseKey);
    let number = attemptNumber(storageBase);
    let key = attemptKey(storageBase, number);
    practice.key = key;
    if (!practice.slots.has(key)) {
      if (!pool.every(id => catalog.some(molecule => molecule.id === id))) {
        $('game-status').textContent = 'Η εγκεκριμένη δεξαμενή δεν συμφωνεί με τον αναλυτή.';
        return;
      }
      const savedRecord = storageBase === baseKey ? primary : savedAttempt(storageBase);
      const loaded = await currentSlot(pool, descriptor, savedRecord);
      if (request !== loadingSerial || stopped) return;
      if (loaded.blocked) {
        // Κρατάμε την ιστορική εγγραφή στην αρχική θέση, ακόμη και μετά από νέα ανάθεση.
        number++;
        key = attemptKey(storageBase, number);
        practice.key = key;
      }
      loaded.number = number;
      loaded.storageBase = storageBase;
      practice.slots.set(key, loaded);
    }
    const slot = practice.slots.get(key);
    // Η ίδια αποθηκευμένη προσπάθεια μπορεί να ανοίξει πρώτα χωρίς ζωντανή πηγή.
    if (slot.pool.length !== pool.length || slot.pool.some((id, index) => id !== pool[index])) slot.nextPool = pool;
    else slot.nextPool = null;
    const saved = slot.saved || slot.recovered;
    if (!saved) {
      if (!slot.blocked && pool.length) {
        if (!await nextPractice() && request === loadingSerial && !stopped) {
          pendingPractice = {group, level};
          $('retry-load').hidden = false;
        }
        return;
      }
      busy = false;
      graph = {nodes: [], bonds: []}; pieces = []; undo = []; selected = null; solved = false;
      $('target-name').textContent = 'Αποθηκευμένη προσπάθεια';
      $('game-status').textContent = 'Η προσπάθειά σου διατηρήθηκε. Ο αρχικός μοριακός στόχος δεν μπορεί να επαληθευτεί και η βαθμολόγηση έχει ανασταλεί. Μπορείς να επιλέξεις νέο μόριο όταν είναι διαθέσιμο.';
      clearFeedback(); render();
      return;
    }
    restoringPractice = true;
    try {
      const target = slot.targetVersion.data;
      busy = false; startRound(-1, {id: target.id, name: target.name, target: target.graph});
      if (slot.saved) {
        restoreConstruction(saved.state); attempts = saved.state.attempts; submitted = saved.state.submitted;
        undo = clone(saved.undo); selected = clone(saved.selected); serial = saved.serial;
      } else {
        const state = saved.state || {};
        graph = restoreGraph(state.graph);
        restoreDraft(state, saved.draft);
        serial = graph.nodes.reduce((max, node) =>
          Math.max(max, /^piece-\d{1,9}$/.test(node.id) ? Number(node.id.slice(6)) : 0), 0);
        attempts = Number.isSafeInteger(state.attempts) && state.attempts >= 0 ? state.attempts : 0;
        submitted = attempts > 0 && (state.submitted === true || restoredDraftSubmitted) && !!(graph.nodes.length || pieces.length);
        slot.recovered = null;
      }
    } finally { restoringPractice = false; }
    if (submitted) {
      const result = evaluateConstruction(); solved = result.correct;
      $('feedback').hidden = false; $('feedback').textContent = result.message; $('feedback').classList.toggle('success', solved);
    }
    if (archiveOnly) updateArchivedPracticeStatus();
    render(); if (submitted) viewportUI?.feedback(solved); announce('Η προηγούμενη προσπάθειά σου σε αυτό το επίπεδο διατηρήθηκε.');
  }
  function canBuild(graph, source) {
    const tools = [...$('piece-bank').querySelectorAll('[data-hydrogens]')];
    const hydroxyl = ['monoalcohols', 'other-alcohols'].includes(source);
    const oxygen = window.NameleculeCheckpointBanks.get(source)?.puzzle?.elementProfile === "acyclic-oxygen";
    const bonds = [...$('free-bond-bank').querySelectorAll('[data-free-tool]')];
    return graph.nodes.every(node => tools.some(tool => Number(tool.dataset.hydrogens) === node.hydrogens &&
      (tool.dataset.element || 'C') === (node.element || 'C') &&
      (node.element !== 'O' || oxygen || (hydroxyl && node.hydrogens === 1)))) &&
      graph.bonds.every(bond => bonds.some(tool => Number(tool.dataset.freeTool) === bond.order)) &&
      E.grade(graph, graph, source).correct;
  }
  let practicePicker, fallbackPicker, practiceLibraryRequest;
  const levelDisplay = ['Βασικό', 'Ενδιάμεσο', 'Προχωρημένο'];
  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  }
  function button(className, text, action) {
    const node = element('button', className, text);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  }
  function setSkipDestination(href, label) {
    skipLink.setAttribute('href', href);
    skipLink.textContent = label;
  }
  function focusAvailable(node) {
    return node?.isConnected && !node.disabled && node.getClientRects().length &&
      getComputedStyle(node).visibility === 'visible';
  }
  function restorePickerFocus(previous, successor) {
    if (!previous || previous === document.body || previous === document.documentElement) return;
    const active = document.activeElement;
    if (active && active !== previous && active !== document.body && active !== document.documentElement) return;
    const destination = focusAvailable(previous) ? previous : successor;
    if (destination !== active && focusAvailable(destination)) {
      destination.focus();
      if (document.activeElement === destination) return destination;
    }
  }
  let targetTransition;
  function beginTargetTransition(lockSummary = false) {
    endTargetTransition(targetTransition);
    targetTransition = {lockSummary, anchor: null, summary: null, lifetime: new AbortController()};
    if (lockSummary) {
      targetTransition.summary = $('unified-puzzle-families').querySelector('.puzzle-picker-summary button');
      if (targetTransition.summary) targetTransition.summary.disabled = true;
    }
    return targetTransition;
  }
  function endTargetTransition(transition) {
    if (!transition || transition !== targetTransition) return;
    transition.lifetime.abort();
    if (transition.summary) transition.summary.disabled = false;
    targetTransition = null;
  }
  function trackTargetFocus(transition, anchor) {
    if (!standalone || !anchor || transition !== targetTransition) return;
    transition.anchor = anchor;
    anchor.addEventListener('blur', () => {
      if (transition.anchor === anchor) transition.anchor = null;
    }, {once: true, signal: transition.lifetime.signal});
  }
  function targetFocusOwner(node) {
    return targetTransition?.anchor === node && document.activeElement === node ? targetTransition : null;
  }
  function waitingTargetAnchor() {
    return focusAvailable(gameStatus) ? gameStatus : targetName;
  }
  function moveTargetFocus(origin, destination) {
    const owner = targetFocusOwner(origin);
    if (owner && focusAvailable(destination) && destination !== origin) {
      destination.focus();
      if (document.activeElement === destination) trackTargetFocus(owner, destination);
    }
  }
  function holdTargetFocus(transition, origin) {
    if (!standalone || document.activeElement !== origin) return;
    gameStatus.textContent = preparingTarget;
    const anchor = waitingTargetAnchor();
    if (!focusAvailable(anchor)) return;
    anchor.focus();
    if (document.activeElement === anchor) trackTargetFocus(transition, anchor);
  }
  function finishTargetFocus(transition, destination) {
    if (targetTransition !== transition) return;
    const anchor = transition.anchor;
    endTargetTransition(transition);
    if (!stopped && anchor && document.activeElement === anchor && destination !== anchor &&
        focusAvailable(destination)) destination.focus();
  }
  function pickerFrame(host, {title, skipLabel}, context, back, {
    previous = document.activeElement, notice = null
  } = {}) {
    const owner = targetFocusOwner(previous);
    if (owner && previous === targetName && focusAvailable(gameStatus)) moveTargetFocus(previous, gameStatus);
    const focused = document.activeElement;
    host.dataset.pickerOpen = '';
    const header = element('div', 'puzzle-picker-head');
    const heading = element('h2', 'puzzle-picker-title', title);
    heading.id = 'puzzle-picker-title';
    heading.tabIndex = -1;
    const path = element('div', 'puzzle-picker-path');
    path.append(element('p', 'puzzle-picker-context', context));
    if (back) path.append(button('puzzle-picker-back', back.label, back.action));
    header.append(heading, path);
    const grid = element('div', 'puzzle-picker-grid');
    host.replaceChildren(header, grid, ...(notice ? [notice] : []));
    setSkipDestination('#' + heading.id, skipLabel);
    host.parentElement.scrollTop = 0;
    const successor = restorePickerFocus(owner ? focused : previous, heading);
    if (owner) trackTargetFocus(owner, successor);
    return grid;
  }

  function levelCard(source, level, ids, label, selected, action) {
    const tile = button('puzzle-picker-option', '', action);
    tile.dataset.source = source;
    tile.dataset.level = String(level);
    tile.dataset.ids = JSON.stringify(ids);
    tile.setAttribute('aria-pressed', String(selected));
    const number = element('span', 'puzzle-picker-number', String(level));
    number.setAttribute('aria-hidden', 'true');
    const bars = element('span', 'puzzle-picker-bars');
    bars.setAttribute('aria-hidden', 'true');
    for (let step = 1; step <= levelDisplay.length; step++) {
      bars.append(element('span', step <= level ? 'is-active' : ''));
    }
    const count = ids.length + ' διαθέσιμα μόρια';
    tile.setAttribute('aria-label', label + ', ' + count);
    tile.append(number, element('span', 'puzzle-picker-label', levelDisplay[level - 1] || label),
      bars, element('span', 'puzzle-picker-count', count));
    return tile;
  }

  function pickerSummary(host, label, change, {
    previous = document.activeElement, transition = null, returnToName = false, notice = null
  } = {}) {
    const owner = targetFocusOwner(previous);
    delete host.dataset.pickerOpen;
    const summary = element('div', 'puzzle-picker-summary');
    const action = button('puzzle-picker-back', 'Άλλαξε επιλογή', change);
    const pending = targetTransition?.lockSummary ? targetTransition : null;
    action.disabled = Boolean(pending);
    if (pending) pending.summary = action;
    summary.append(element('p', 'puzzle-picker-context', label), action);
    host.replaceChildren(summary, ...(notice ? [notice] : []));
    setSkipDestination(assemblySkip.href, assemblySkip.label);
    const destination = pending ? (standalone ? waitingTargetAnchor() : $('assembly-title'))
      : returnToName && standalone ? targetName : action;
    const successor = restorePickerFocus(previous, destination);
    if (owner || transition) trackTargetFocus(owner || transition, successor);
    return action;
  }

  async function selectPickerLevel(showRound, group, level) {
    if (stopped || targetTransition?.lockSummary) return;
    if (isActivePractice(group, level)) {
      showRound(group, level, {returnToName: true});
      return;
    }
    const transition = beginTargetTransition(true);
    try {
      gameStatus.textContent = preparingTarget;
      showRound(group, level, {transition});
      await choosePracticeLevel(group, level);
    } finally {
      const retry = $('retry-load');
      const destination = current ? targetName : focusAvailable(retry) ? retry : transition.summary || gameStatus;
      finishTargetFocus(transition, destination);
    }
  }

  function buildFallbackPicker(host, pools, notice) {
    const path = 'Υδρογονάνθρακες / Αλκάνια';

    function showRound(group, level, options) {
      const label = !group || group.source === 'fallback' || group.source === 'enriched'
        ? path + ' / ' + Levels.label(level) : 'Αποθηκευμένη προσπάθεια';
      return pickerSummary(host, label, () => showLevels(), {...options, notice});
    }

    function showLevels() {
      const back = current ? {label: 'Επιστροφή στην άσκηση',
        action: () => showRound(practice.group, practice.level)} : null;
      const grid = pickerFrame(host, {
        title: 'Επίλεξε επίπεδο δυσκολίας', skipLabel: 'Πήγαινε στην εφεδρική επιλογή επιπέδου'
      }, path, back, {notice});
      grid.classList.add('puzzle-picker-level-grid');
      for (const [level, ids] of pools) {
        grid.append(levelCard('fallback', level, ids, Levels.label(level),
          Boolean(current && !practice.group && practice.level === level),
          () => selectPickerLevel(showRound, null, level)));
      }
    }
    return {showLevels, showRound};
  }

  function buildPracticePicker(host, choices) {
    const families = new Map([
      ['hydrocarbon', ['Υδρογονάνθρακες', null]],
      ['alcohol', ['Αλκοόλες', '–OH']],
      ['ether', ['Αιθέρες', '–O–']],
      ['aldehyde', ['Αλδεΰδες', '–CHO']],
      ['ketone', ['Κετόνες', null]],
      ['carboxylicAcid', ['Καρβοξυλικά οξέα', '–COOH']],
      ['ester', ['Εστέρες', '–C(=O)–O–']]
    ]);
    // Ετικέτες και σύμβολα μόνο για την εμφάνιση του αυτόνομου επιλογέα.
    const sectionDisplay = new Map([
      ['enriched', ['Αλκάνια', 'C–C']],
      ['alkenes-pilot-v1', ['Αλκένια', 'C=C']],
      ['alkynes-completion-v1', ['Αλκίνια', 'C≡C']],
      ['alkadienes-completion-v1', ['Αλκαδιένια', 'C=C · C=C']],
      ['enynes-completion-v1', ['Αλκενίνια', 'C=C · C≡C']],
      ['monoalcohols', ['Κορεσμένες μονοσθενείς']],
      ['monoether-completion-v1', ['Κορεσμένοι μονοαιθέρες']],
      ['saturated-monoaldehyde-completion-v1', ['Κορεσμένες μονοσθενείς']],
      ['saturated-monoketone-completion-v1', ['Κορεσμένες μονοσθενείς']],
      ['saturated-monocarboxylic-acid-completion-v1', ['Κορεσμένα μονοκαρβοξυλικά']]
    ]);

    function describeSection(card, choice) {
      const [label, symbol = card.formula] = sectionDisplay.get(choice.group.source) || [choice.group.label];
      return {label, symbol};
    }

    const available = new Map();
    const bySource = new Map();
    for (const choice of choices) {
      const family = choice.family;
      const [name, formula] = families.get(family) || [choice.group.label, ''];
      if (!available.has(family)) available.set(family, {key: family, name, formula, choices: []});
      const card = available.get(family);
      card.choices.push(choice);
      bySource.set(choice.group.source, {card, choice});
    }
    const ordered = [...families.keys()].filter(key => available.has(key));
    ordered.push(...[...available.keys()].filter(key => !families.has(key)));
    let selectedFamily, selectedChoice, selectedLevel;

    function formula(card, symbol) {
      const sign = element('span', 'puzzle-picker-formula', symbol);
      sign.setAttribute('aria-hidden', 'true');
      if (card.key !== 'ketone') return sign;

      const ns = 'http://www.w3.org/2000/svg';
      function vector(tag, attributes, text) {
        const node = document.createElementNS(ns, tag);
        for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
        if (text) node.textContent = text;
        return node;
      }
      const svg = vector('svg', {class: 'puzzle-picker-ketone', focusable: 'false'});
      for (const [x1, y1, x2, y2] of [
        [.91, .57, 1.16, .79], [.91, 1.28, 1.16, 1.06],
        [2.10, .86, 2.92, .86], [2.10, .99, 2.92, .99]
      ]) {
        svg.append(vector('line', {
          x1: x1 + 'em', y1: y1 + 'em', x2: x2 + 'em', y2: y2 + 'em'
        }));
      }
      for (const [x, y, label] of [[.43,.46,'C'], [.43,1.39,'C'], [1.63,.925,'C'], [3.4,.925,'O']]) {
        svg.append(vector('text', {x: x + 'em', y: y + 'em'}, label));
      }
      sign.append(svg);
      return sign;
    }
    function showFamilies(options) {
      const back = current ? {label: 'Επιστροφή στην άσκηση', action: () => showRound(practice.group, practice.level)} : null;
      const grid = pickerFrame(host, {
        title: 'Επίλεξε χημική οικογένεια', skipLabel: 'Πήγαινε στην επιλογή χημικής οικογένειας'
      }, '', back, options);
      grid.classList.add('puzzle-picker-family-grid');
      for (const key of ordered) {
        const card = available.get(key);
        const tile = button('puzzle-picker-card', '', () => showSeries(card));
        tile.dataset.family = key;
        tile.setAttribute('aria-pressed', String(selectedFamily === card));
        const sign = formula(card, card.formula);
        if (key === 'hydrocarbon') {
          sign.append('C', element('sub', '', 'x'), 'H', element('sub', '', 'y'));
        }
        tile.append(sign, element('span', 'puzzle-picker-label', card.name));
        grid.append(tile);
      }
    }
    function showSeries(card) {
      selectedFamily = card;
      const grid = pickerFrame(host, {
        title: 'Επίλεξε ενότητα', skipLabel: 'Πήγαινε στην επιλογή ενότητας'
      }, card.name, {label: 'Οικογένειες', action: () => showFamilies()});
      for (const choice of card.choices) {
        const {label, symbol} = describeSection(card, choice);
        const tile = button('puzzle-picker-option', '', () => showLevels(card, choice));
        const sign = formula(card, symbol);
        tile.append(sign, element('span', 'puzzle-picker-label', label));
        tile.dataset.source = choice.group.source;
        tile.setAttribute('aria-pressed', String(selectedChoice === choice));
        grid.append(tile);
      }
      const note = card.key === 'hydrocarbon'
        ? 'Σχηματικοί δεσμοί. Η τελεία διαχωρίζει τα σύμβολα.'
        : 'Το σύμβολο δείχνει μόνο το είδος της χαρακτηριστικής ομάδας.';
      if (grid.querySelector('.puzzle-picker-formula:not(:empty)')) {
        host.append(element('p', 'puzzle-picker-note', note));
      }
    }
    function showLevels(card, choice) {
      selectedChoice = choice;
      const grid = pickerFrame(host, {
        title: 'Επίλεξε επίπεδο δυσκολίας', skipLabel: 'Πήγαινε στην επιλογή επιπέδου'
      }, card.name + ' / ' + describeSection(card, choice).label,
        {label: 'Ενότητες', action: () => showSeries(card)});
      grid.classList.add('puzzle-picker-level-grid');
      for (const [level, data] of choice.levels) {
        grid.append(levelCard(choice.group.source, level, data.ids, choice.group.policy.label(level),
          practice.group === choice.group && selectedLevel === level,
          () => selectPickerLevel(showRound, choice.group, level)));
      }
    }
    function showRound(group, level, options) {
      const selection = bySource.get(group?.source);
      selectedFamily = selection?.card;
      selectedChoice = selection?.choice;
      selectedLevel = level;
      const label = selection ? selection.card.name + ' / ' + selection.choice.group.label + ' / ' +
        selection.choice.group.policy.label(level) : !group || group.source === 'fallback'
          ? 'Αλκάνια / ' + Levels.label(level) : 'Αποθηκευμένη προσπάθεια';
      return pickerSummary(host, label, () => showFamilies(), options);
    }
    return {bySource, showFamilies, showRound};
  }
  async function preparePracticeLibrary(signal, requireComplete) {
    const [groups, active] = await Promise.all([
      window.NameleculeUnifiedNativeSources.groupsFor('puzzle', {signal, requireComplete}), window.NameleculeUnifiedLibrary.ready()
    ]);
    signal.throwIfAborted();
    if (requireComplete && active.some(row => row.status || !row.classification)) {
      throw new Error('Η μοριακή απογραφή περιέχει ανεπαλήθευτες εγγραφές.');
    }
    let extraAlkanes = [];
    const byId = new Map(active.map(molecule => [molecule.id, molecule]));
    const choices = [];
    for (const group of groups) {
      if (group.source === 'enriched') {
        const legacy = new Set([...group.levels.values()].flatMap(level => level.ids));
        const options = await Promise.allSettled(active.filter(row => row.classification?.seriesKey === 'alkanes' &&
          row.alkaneLevel && !legacy.has(row.id)).map(async row => {
          const target = E.parseMol(row.mol);
          if (!canBuild(target)) return null;
          const analysis = await window.NameleculeChemistryClient.analyze({id: row.id, mol: row.mol}, {engineSHA256: ENGINE_SHA, signal});
          if (analysis.name.normalize('NFC') !== row.name.normalize('NFC'))
            throw new Error("Η εγγενής ανάλυση και το κοινό όνομα διαφέρουν.");
          return { id: row.id, name: row.name, target, level: row.alkaneLevel };
        }));
        signal.throwIfAborted();
        if (requireComplete && options.some(entry => entry.status === 'rejected')) {
          throw new Error('Δεν επαληθεύτηκαν όλα τα πρόσθετα αλκάνια.');
        }
        extraAlkanes = options.flatMap(entry => entry.status === 'fulfilled' && entry.value ? [entry.value] : []);
        for (const entry of extraAlkanes) group.levels.get(entry.level).ids = group.levels.get(entry.level).ids.concat(entry.id);
      }
      const levels = new Map();
      for (const [level, data] of group.levels) {
        if (!data.ids.every(id => {
          try { return canBuild(E.parseMol(byId.get(id).mol, group.source), group.source); }
          catch (_) { return false; }
        })) {
          if (requireComplete) throw new Error('Δεν επαληθεύτηκαν όλα τα μόρια του επιπέδου.');
          continue;
        }
        levels.set(level, data);
      }
      if (levels.size) {
        const family = new Set([...levels.values()].flatMap(data => data.ids)
          .map(id => byId.get(id).classification?.principalFunctionalGroup).filter(Boolean));
        choices.push({group, levels, family: family.size === 1 ? [...family][0] : group.source});
      }
    }
    if (!choices.length) throw new Error('Δεν υπάρχουν διαθέσιμες ενότητες.');
    return {choices, extraAlkanes};
  }

  function announcePracticeLibrary(message) {
    $('puzzle-library-announcement').textContent = message;
  }

  function updateArchivedPracticeStatus() {
    $('retry-load').hidden = Boolean(practicePicker) || !$('puzzle-library-notice').hidden;
    $('game-status').textContent = practicePicker
      ? 'Η αποθηκευμένη προσπάθεια διατηρήθηκε. Για νέο μόριο χρησιμοποίησε το «Άλλαξε επιλογή».'
      : 'Η αποθηκευμένη προσπάθεια επανήλθε. Χρειάζεται να φορτωθεί η βιβλιοθήκη για να διαλέξεις νέο μόριο.';
  }

  function hideDuplicateLibraryFailure() {
    // Ο κοινός loader προσθέτει ξεχωριστή ειδοποίηση μόνο για ολική αστοχία.
    // Ο χειρισμός του Παζλ την αντικαθιστά, διατηρώντας την προειδοποίηση SDF.
    for (const status of document.body.querySelectorAll(':scope > p[role="status"]')) {
      if (status.firstChild?.textContent.trim() === 'Η κοινή βιβλιοθήκη δεν φορτώθηκε.' &&
          status.querySelector('a[target="_blank"][href]')?.href === location.href) {
        status.hidden = true;
      }
    }
  }

  async function refreshPracticeLibrary(retrying = false) {
    if (stopped || practiceLibraryRequest) return;
    const controller = new AbortController();
    practiceLibraryRequest = controller;
    const {signal} = controller;
    const deadline = setTimeout(() => controller.abort(), 45000);
    const notice = $('puzzle-library-notice');
    const button = $('retry-library');
    if (retrying) {
      button.setAttribute('aria-disabled', 'true');
      button.textContent = 'Φόρτωση…';
      announcePracticeLibrary('Γίνεται επανάληψη φόρτωσης της βιβλιοθήκης.');
    }
    try {
      const cancelled = new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), {once: true});
      });
      const {choices, extraAlkanes} = await Promise.race([preparePracticeLibrary(signal, retrying), cancelled]);
      if (stopped) return;
      signal.throwIfAborted();
      const previous = document.activeElement;
      const hasPractice = current || pendingPractice || practice.level !== null;
      const host = $('unified-puzzle-families');
      practicePicker = buildPracticePicker(host, choices);
      practice.extraAlkanes = extraAlkanes;
      host.hidden = false;
      $('game-levels').hidden = true;
      if (fallbackPicker) {
        $('game-levels').before(notice);
        fallbackPicker = null;
      }
      notice.hidden = true;
      if (retrying && current && practice.group?.archiveOnly) updateArchivedPracticeStatus();

      if (hasPractice) {
        practicePicker.showRound(pendingPractice ? pendingPractice.group : practice.group,
          pendingPractice?.level ?? practice.level, {previous});
      } else {
        practicePicker.showFamilies({previous});
      }
      if (retrying) {
        if (!hasPractice) {
          moveTargetFocus(gameStatus, $('puzzle-picker-title'));
          gameStatus.textContent = '';
        }
        announcePracticeLibrary('Η κοινή βιβλιοθήκη είναι ξανά διαθέσιμη.');
      }
    } catch (_) {
      if (stopped) return;
      hideDuplicateLibraryFailure();
      notice.hidden = false;
      announcePracticeLibrary(retrying
        ? 'Η επανάληψη φόρτωσης δεν ολοκληρώθηκε. Παραμένει διαθέσιμη η εφεδρική βιβλιοθήκη.'
        : $('puzzle-library-title').textContent + '. ' + $('puzzle-library-message').textContent);
    } finally {
      clearTimeout(deadline);
      controller.abort();
      practiceLibraryRequest = null;
      if (retrying) {
        button.removeAttribute('aria-disabled');
        button.textContent = 'Δοκίμασε ξανά';
      }
    }
  }

  $('retry-library').addEventListener('click', () => {
    if (!lesson && !$('puzzle-library-notice').hidden) refreshPracticeLibrary(true);
  });

  function preparePractice() {
    if (!Levels) throw new Error('Δεν φορτώθηκαν τα επίπεδα του παιχνιδιού. Ανανέωσε τη σελίδα.');
    const ids = catalog.map(m => m.id);
    const pools = new Map([1, 2, 3].map(level => [level, Levels.poolFor(level, ids)]));
    if ([...pools.values()].some((pool, index) => pool.length !== [5, 4, 5][index])) throw new Error('Η βιβλιοθήκη των 14 αλκανίων δεν είναι πλήρης.');
    if (!practicePicker) {
      const host = $('unified-puzzle-families');
      fallbackPicker = buildFallbackPicker(host, pools, $('puzzle-library-notice'));
      host.hidden = false;
      $('game-levels').hidden = true;
      fallbackPicker.showLevels();
    }
    busy = true; current = null;
    $('target-name').textContent = 'Διάλεξε επίπεδο για να εμφανιστεί το όνομα.';
    moveTargetFocus(gameStatus, $('puzzle-picker-title'));
    gameStatus.textContent = '';
  }
  async function restoreActiveArchive(prior) {
    if (!prior || ![1, 2, 3].includes(prior.level)) return false;
    const source = prior.source;
    const bank = window.NameleculeCheckpointBanks?.get(prior.revision);
    if (!['fallback', 'enriched', 'monoalcohols', 'other-alcohols'].includes(source) && bank?.id !== source) return false;
    const descriptor = source === 'fallback' ? CURRENT_CATALOG : descriptorFor({source, catalogRevision: prior.revision});
    if (prior.revision && descriptor.revision !== prior.revision) return false;
    const legacy = source + ':' + prior.level;
    const key = legacy + ':' + descriptor.revision;
    const storageBase = typeof prior.storageBase === 'string' && prior.storageBase.startsWith(key + ':reduced:') &&
      savedAttempt(prior.storageBase) ? prior.storageBase : key;
    if (!savedAttempt(storageBase, storageBase === key ? legacy : null)) return false;
    const levels = new Map([[prior.level, {recipe: {catalogRevision: descriptor.revision}, ids: []}]]);
    await choosePracticeLevel({source, levels, storageBase, archiveOnly: true}, prior.level);
    return true;
  }
  async function prepareStandalonePractice() {
    if (!await load(CURRENT_CATALOG, true, false)) {
      if (!stopped && !await restoreActiveArchive(readPractice('active'))) await restoreActiveArchive(readPractice('fallback-active'));
      return;
    }
    if (stopped) return;
    await refreshPracticeLibrary();
    if (stopped) return;
    const prior = readPractice('active');
    const choice = practicePicker?.bySource.get(prior?.source)?.choice;
    const group = choice?.group;
    const recipe = choice?.levels.get(prior?.level)?.recipe;
    const revision = group?.source === 'enriched' ? CURRENT_CATALOG.revision : recipe?.catalogRevision;
    if (recipe && (!prior.revision || prior.revision === revision) && !current && !pendingPractice) {
      practicePicker.showRound(group, prior.level);
      await choosePracticeLevel(group, prior.level);
    }
    if (current || pendingPractice || stopped || practice.slots.get(practice.key)?.blocked) return;
    preparePractice();
    if (await restoreActiveArchive(readPractice('active'))) {
      (practicePicker || fallbackPicker)?.showRound(practice.group, practice.level);
      return;
    }
    if (fallbackPicker && !practicePicker) {
      const fallback = readPractice('fallback-active');
      if (fallback?.revision === CURRENT_CATALOG.revision && [1, 2, 3].includes(fallback.level)) {
        fallbackPicker.showRound(null, fallback.level);
        await choosePracticeLevel(null, fallback.level);
      }
    }
  }
  $('next-molecule').addEventListener('click', async event => {
    if (lesson || busy || practice.level === null) return;
    const next = event.currentTarget;
    const transition = beginTargetTransition();
    holdTargetFocus(transition, next);
    let loaded;
    try {
      loaded = await nextPractice();
    } finally {
      finishTargetFocus(transition, loaded ? targetName : next);
      reveal(targetName);
    }
  });
  function restoreGraph(raw) {
    const blank = { nodes: [], bonds: [] };
    if (!raw || !Array.isArray(raw.nodes) || !Array.isArray(raw.bonds) || raw.nodes.length > 32 || raw.bonds.length > 64) return blank;
    const ids = new Set();
    for (const n of raw.nodes) {
      if (!n || typeof n.id !== 'string' || !n.id || n.id.length > 128 || ids.has(n.id) ||
          !Number.isInteger(n.hydrogens) || n.hydrogens < 0 || n.hydrogens > 4 ||
          n.element !== undefined && n.element !== 'C' && !(n.element === 'O' && (n.hydrogens === 1 && hasHydroxylPieces() || n.hydrogens === 0 && hasBankOxygen())) ||
          !Number.isFinite(n.x) || n.x < 0 || n.x > W || !Number.isFinite(n.y) || n.y < 0 || n.y > H) return blank;
      ids.add(n.id);
    }
    if (raw.bonds.some(b => !b || !ids.has(b.a) || !ids.has(b.b) || !Number.isInteger(b.order) || b.order < 1 || b.order > 3)) return blank;
    return { nodes: raw.nodes.map(n => ({ id: n.id, hydrogens: n.hydrogens, ...(n.element === 'O' ? { element: 'O' } : {}), x: n.x, y: n.y })),
      bonds: raw.bonds.map(b => ({ a: b.a, b: b.b, order: b.order })) };
  }
  function validateLessonContext(data) {
    if (!Object.prototype.hasOwnProperty.call(data, 'context')) return null;
    if (!Levels) throw new Error('Δεν φορτώθηκε η πολιτική των επιπέδων.');
    const policy = sourceLevels(data.context);
    const context = policy.validateContext(data.context);
    if (context.seed === null || !policy.contextIds(context).includes(data.moleculeId)) throw new Error('Το μόριο δεν ανήκει στην προσπάθεια αυτού του επιπέδου.');
    return context;
  }
  addEventListener('message', async event => {
    if (!lesson || stopped || event.origin !== location.origin || event.source !== parent) return;
    const d = event.data;
    if (d?.command === 'viewport') {
      if (viewportEnabled && validViewportMessage(d)) {
        Viewport.acceptViewport($('game'), d); viewportUI?.refresh();
      }
      return;
    }
    if (!d || d.channel !== CHANNEL || d.session !== lessonSession || d.command !== 'load' ||
        !Number.isSafeInteger(d.requestId) || d.requestId <= lesson.lastRequest ||
        typeof d.attemptId !== 'string' || !d.attemptId || d.attemptId.length > 160) return;
    lesson.lastRequest = d.requestId;
    let context, descriptor;
    try {
      context = validateLessonContext(d);
      descriptor = descriptorFor(context);
      if (!(context ? sourceLevels(context).contextIds(context) : LEGACY_IDS).includes(d.moleculeId)) throw new Error('Το μόριο δεν ανήκει σε αυτή την άσκηση.');
    } catch (error) {
      parent.postMessage({ channel: CHANNEL, session: lessonSession, type: 'error', requestId: d.requestId,
        attemptId: d.attemptId, moleculeId: d.moleculeId, message: error.message }, location.origin); return;
    }
    const controlled = { requestId: d.requestId, attemptId: d.attemptId, moleculeId: d.moleculeId,
      ...(context ? { context } : {}), explanation: typeof d.explanation === 'string' ? d.explanation.slice(0, 4000) : '', loaded: false };
    // load() increments the source request serial and aborts old analysis before
    // clearing; switching contexts never lets a late catalog/round replace it.
    lesson.current = controlled; finishDrag(null, true); cancelReveal();
    catalogDescriptor = descriptor; updateConstructionInstructions();
    const loading = load(descriptor, false);
    current = null; graph = { nodes: [], bonds: [] }; undo = []; selected = null; panning = false;
    $('target-name').textContent = 'Περιμένουμε το μόριο του μαθήματος…'; clearFeedback(); render();
    if (!await loading || stopped || controlled !== lesson.current) return;
    const index = catalog.findIndex(m => m.id === d.moleculeId);
    if (index < 0 || d.correctName !== catalog[index].name) { postLesson('error', {}); return; }
    busy = false; startRound(index);
    const raw = d.initialState || {};
    graph = restoreGraph(raw.graph);
    restoreDraft(raw);
    serial = graph.nodes.reduce((value, n) => Math.max(value, /^piece-\d{1,9}$/.test(n.id) ? Number(n.id.slice(6)) : 0), 0);
    attempts = Number.isSafeInteger(raw.attempts) && raw.attempts >= 0 ? raw.attempts : 0;
    submitted = attempts > 0 && (raw.submitted === true || restoredDraftSubmitted) && (graph.nodes.length > 0 || pieces.length > 0);
    const result = submitted ? evaluateConstruction() : null;
    solved = !!(result && result.correct);
    if (result) {
      $('feedback').hidden = false; $('feedback').textContent = result.message; $('feedback').classList.toggle('success', solved);
      if (solved && controlled.explanation) { const p = document.createElement('p'); p.textContent = controlled.explanation; $('feedback').append(p); }
    }
    render(); if (submitted) viewportUI?.feedback(solved);
    const state = snapshot();
    lesson.lastSnapshot = JSON.stringify(state); controlled.loaded = true; lesson.lastHeight = null;
    saveDraft(state);
    postLesson('loaded', { state }); postSize(); reveal($('piece-bank'));
  });
  addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (cancelLocalInteraction()) event.preventDefault();
    else if (lesson) { event.preventDefault(); postLesson('exit', {}); }
  });
  $('retry-load').addEventListener('click', async event => {
    if (lesson) {
      load(descriptorFor(lesson.current?.context));
      return;
    }
    const retry = event.currentTarget;
    const transition = beginTargetTransition(Boolean(pendingPractice));
    holdTargetFocus(transition, retry);
    try {
      if (pendingPractice) await choosePracticeLevel(pendingPractice.group, pendingPractice.level);
      else {
        savePractice(); current = null;
        await prepareStandalonePractice();
      }
    } finally {
      finishTargetFocus(transition, focusAvailable(retry) ? retry : current ? targetName : $('puzzle-picker-title'));
    }
  });
  const media = matchMedia('(max-width:600px)');
  function instructionsMode() { $('instructions').open = true; }
  media.addEventListener('change', instructionsMode); instructionsMode();
  async function digest(value) {
    const bytes = await crypto.subtle.digest('SHA-256', typeof value === 'string' ? new TextEncoder().encode(value) : value);
    return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
  }
  async function load(descriptor = catalogDescriptor, announceReady = true, chooseLevel = true) {
    const request = ++loadingSerial;
    if (loadController) loadController.abort();
    const controller = new AbortController();
    loadController = controller;
    const signal = controller.signal, timer = setTimeout(() => controller.abort(), 45000);
    busy = true; controls(); $('retry-load').hidden = true; $('game-status').classList.remove('error');
    $('game-status').textContent = preparingTarget;
    try {
      let ready = verifiedCatalogs.get(descriptor.sha256);
      if (!ready && descriptor.bank) {
        const verified = await window.NameleculeCheckpointBanks.load(descriptor.bank, signal);
        ready = verified.catalog.molecules.map((m,i)=>({ id:m.id, name:verified.analyses[i].name,
          target:E.parseMol(m.mol, descriptor.source) }));
        if (signal.aborted || request !== loadingSerial) return false;
        verifiedCatalogs.set(descriptor.sha256, ready);
      }
      if (!ready) {
        const response = await fetch(new URL(descriptor.file, location.href), { cache: 'no-cache', signal });
        if (!response.ok) throw new Error('Δεν φορτώθηκαν τα δεδομένα των μορίων.');
        const bytes = await response.arrayBuffer();
        if (await digest(bytes) !== descriptor.sha256) throw new Error('Ο έλεγχος της έκδοσης των μορίων απέτυχε.');
        const data = JSON.parse(new TextDecoder().decode(bytes));
        if (data.schemaVersion !== 1 || (data.catalogVersion || 1) !== descriptor.version ||
            data.revision !== descriptor.revision || data.engineSHA256 !== ENGINE_SHA ||
            !Array.isArray(data.molecules) || data.molecules.length !== descriptor.ids.length ||
            data.molecules.some((m, index) => !m || m.id !== descriptor.ids[index])) {
          throw new Error('Τα δεδομένα του παιχνιδιού δεν είναι συμβατά.');
        }
        ready = [];
        for (const m of data.molecules) {
          if (signal.aborted) throw new Error('Η φόρτωση ακυρώθηκε.');
          if (typeof m.mol !== 'string' || await digest(m.mol) !== m.sourceSHA256) throw new Error('Ο έλεγχος της πηγής ενός μορίου απέτυχε.');
          const target = E.parseMol(m.mol, descriptor.source);
          const analysis = await window.NameleculeChemistryClient.analyze({ id: m.id, mol: m.mol }, { engineSHA256: data.engineSHA256, ...(descriptor.source ? { source: descriptor.source } : {}), signal });
          if ((descriptor.source === 'monoalcohols' || descriptor.source === 'other-alcohols') &&
              (analysis.classification?.seriesKey !== 'alcohol' || analysis.classification?.chemicalClass !== 'alcohols')) {
            throw new Error(descriptor.source === 'other-alcohols' ? 'Η πηγή δεν είναι αλκοόλη ανοικτής αλυσίδας.' : 'Η πηγή δεν είναι κορεσμένη μονοσθενής αλκοόλη.');
          }
          if (typeof analysis.name !== 'string' || !analysis.name.trim()) throw new Error('Δεν προσδιορίστηκε το όνομα ενός μορίου.');
          ready.push({ id: m.id, name: analysis.name, target });
      }
      if (signal.aborted || request !== loadingSerial) return false;
      verifiedCatalogs.set(descriptor.sha256, ready);
      }
      if (signal.aborted || request !== loadingSerial) return false;
      catalogDescriptor = descriptor; catalog = ready;

      if (lesson) {
        busy = true; $('target-name').textContent = 'Περιμένουμε το μόριο του μαθήματος…'; if (announceReady) postLesson('ready', {});
      } else if (chooseLevel) preparePractice();
      return true;
    } catch (error) {
      if (request !== loadingSerial) return false;
      $('game-status').classList.add('error');
      $('game-status').textContent = 'Το παιχνίδι δεν ετοιμάστηκε. ' + (error.name === 'AbortError' ? 'Η φόρτωση άργησε ή ακυρώθηκε.' : error.message);
      $('retry-load').hidden = false;
      postLesson('error', {}); return false;
    } finally { clearTimeout(timer); if (request === loadingSerial) { controls(); postSize(); } }
  }
  let resizePending = 0;
  const boardObserver = new ResizeObserver(() => {
    cancelAnimationFrame(resizePending);
    resizePending = requestAnimationFrame(() => {
      if (drag) finishDrag(null, true);
      // render() frames the entire candidate, including solved/undo states.
      render();
    });
  });
  boardObserver.observe(board);
  const bodyObserver = viewportEnabled ? null : new ResizeObserver(postSize);
  bodyObserver?.observe(document.body);
  addEventListener('pagehide', () => { if (loadController) loadController.abort(); practiceLibraryRequest?.abort(); finishDrag(null, true); cancelReveal(); stopped = true; viewportUI?.destroy(); boardObserver.disconnect(); bodyObserver?.disconnect(); media.removeEventListener('change', instructionsMode); cancelAnimationFrame(resizePending); if (lesson && lesson.sizeFrame !== null) cancelAnimationFrame(lesson.sizeFrame); });
  viewportUI = createViewportUI();
  if (lesson) load();
  else prepareStandalonePractice();
}());

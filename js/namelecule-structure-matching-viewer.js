/* A display-only bridge backed by the native molecule viewer. */
(() => {
  'use strict';
  if (parent === window) return;

  const channel = 'namelecule-structure-matching';
  const root = document.documentElement;
  const modes = new Map([
    ['condensed', '_2D_Condensed'], ['expanded', '_2D_Expanded'],
    ['skeletal', '_2D_Skeletal'], ['condensedZigZag', '_2D_Skeletal'],
    ['3d', '_2D_Condensed']
  ]);
  let lastTicket = 0;
  let currentId = null;
  let timer;
  let resizeFrame;
  const send = (type, data = {}) => parent.postMessage({channel, type, ...data}, location.origin);

  function loaded3D(entry) {
    if (!fJSmolLive() || !entry.file3D) return false;
    const models = Jmol.getPropertyAsArray(jmolAppletNomeclature, 'modelInfo')?.models || [];
    if (models.length !== 1 || models[0].file !== new URL(entry.file3D, document.baseURI).href) return false;
    const atoms = Jmol.getPropertyAsArray(jmolAppletNomeclature, 'atomInfo', 'all') || [];
    const bonds = Jmol.getPropertyAsArray(jmolAppletNomeclature, 'bondInfo', 'all') || [];
    if (!atoms.length || atoms.length !== allAtomsTypeList3D.length || bonds.length !== bondList3D.length ||
        atoms.some((atom, index) => atom.atomno !== index + 1 || atom.sym !== allAtomsTypeList3D[index])) return false;
    const edge = (a, b, order) => [Math.min(a, b), Math.max(a, b), order].join(':');
    const expected = new Set(bondList3D.map(bond => edge(...bond)));
    return bonds.every(bond => expected.has(edge(bond.atom1.atomno, bond.atom2.atomno, bond.order)));
  }

  function footprint2D() {
    const svg = document.querySelector('#jsmeNomeclatureSVG svg');
    const inverse = svg.getCTM().inverse();
    const bounds = [];
    const fonts = [];
    const bondLengths = [];
    for (const node of svg.querySelectorAll('line, text, path')) {
      if (node.closest('defs') || node.id.startsWith('number') ||
          node.matches('[data-hidden-carbon-h],[data-muler-hidden],[data-muler-sel],[data-muler-compact-sel]')) continue;
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
      const matrix = node.getCTM();
      if (!matrix) continue;
      const local = inverse.multiply(matrix);
      const box = node.getBBox();
      const stroke = style.stroke === 'none' ? 0 : (parseFloat(style.strokeWidth) || 0) / 2;
      for (const x of [box.x - stroke, box.x + box.width + stroke]) {
        for (const y of [box.y - stroke, box.y + box.height + stroke]) {
          bounds.push(new DOMPoint(x, y).matrixTransform(local));
        }
      }
      if (node.localName === 'text') {
        const size = parseFloat(style.fontSize) * Math.hypot(local.a, local.b);
        if (size > 0) fonts.push(size);
      }
      if (node.localName === 'line') {
        const dx = node.x2.baseVal.value - node.x1.baseVal.value;
        const dy = node.y2.baseVal.value - node.y1.baseVal.value;
        const length = Math.hypot(local.a * dx + local.c * dy, local.b * dx + local.d * dy);
        if (length > 0) bondLengths.push(length);
      }
    }
    if (!bounds.length) return null;
    // Readability is measured in CSS pixels per label em, or per visible bond
    // in an unlabelled skeletal drawing, independently of the current viewBox.
    bondLengths.sort((a, b) => a - b);
    const unit = fonts.length ? Math.max(...fonts) : bondLengths[Math.floor(bondLengths.length / 2)];
    if (!unit) return null;
    const scale = (fonts.length ? Number(root.dataset.namelecule2dFontSize) : 42) / unit;
    const span = axis => {
      const values = bounds.map(point => point[axis]);
      return (Math.max(...values) - Math.min(...values)) * scale;
    };
    return {width: span('x'), height: span('y')};
  }

  function footprint3D() {
    const atoms = Jmol.getPropertyAsArray(jmolAppletNomeclature, 'atomInfo', 'all') || [];
    if (!atoms.length || !atoms.every(atom => [atom.x, atom.y, atom.z].every(Number.isFinite))) return null;
    let diameter = 0;
    for (const [index, a] of atoms.entries()) {
      for (let j = 0; j < index; j++) {
        const b = atoms[j];
        diameter = Math.max(diameter, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
      }
    }
    // A rotation-independent diameter, with room for the displayed end atoms.
    const extent = (diameter + 2) * 23;
    return {width: extent, height: extent};
  }

  function footprint(mode) {
    try { return mode === '3d' ? footprint3D() : footprint2D(); }
    catch { return null; }
  }

  function show({ticket, id, mode}) {
    if (!Number.isSafeInteger(ticket) || ticket <= lastTicket) return;
    lastTicket = ticket;
    clearTimeout(timer);
    delete root.dataset.matchingReady;
    const payload = {ticket, id, mode};
    const entry = Object.hasOwn(nameExamples, id) && nameExamples[id];
    if (!entry || !modes.has(mode)) {
      send('error', payload);
      return;
    }
    root.dataset.matchingMode = mode;
    try {
      if (currentId !== id || selectedMol !== id) {
        mode2D = mode === '3d' ? 'condensed' : mode;
        modeSuffix = modes.get(mode);
        selectedMol = id;
        fSelectMol();
        currentId = id;
      } else if (mode !== '3d') {
        mode2D = mode;
        modeSuffix = modes.get(mode);
        fLoadMol2D();
        fShowNameAnalysis();
      } else if (!loaded3D(entry)) {
        fLoadMol3D();
        fFetchAndParse3D();
      }
      numberingFlag = false;
      fClearHighlights();
      fResizeViewers();
      const deadline = Date.now() + 18000;
      const verify = () => {
        if (ticket !== lastTicket) return;
        try {
          const correctSource = selectedMol === id && currentMolName &&
            (mode === '3d' ? loaded3D(entry) : mode2D === mode && !!document.querySelector('#jsmeNomeclatureSVG svg'));
          if (correctSource) {
            if (mode === '3d') {
              fJSmolScript(jmolAppletNomeclature,
                'select all;label off;selectionHalos off;spin off;set zoomLarge false;zoom 105;');
              fResizeViewers();
            }
            root.dataset.matchingReady = '';
            send('shown', {...payload, name: currentMolName, footprint: footprint(mode)});
          } else if (Date.now() < deadline) timer = setTimeout(verify, 70);
          else send('error', payload);
        } catch (error) {
          send('error', payload);
        }
      };
      timer = setTimeout(verify, 60);
    } catch (error) {
      send('error', payload);
    }
  }

  function initialize() {
    if (typeof jsmeNomeclatureApplet === 'undefined' || !jsmeNomeclatureApplet ||
        typeof nameExamples === 'undefined' || !nameExamples.methane?.classification) {
      timer = setTimeout(initialize, 60);
      return;
    }
    fViewerHeights2D3D = () => {
      const height = Math.max(1, Math.floor(root.clientHeight || window.innerHeight));
      return root.dataset.matchingMode === '3d'
        ? {h2: 0, h3: height, full: height} : {h2: height, h3: 0, full: height};
    };
    root.dataset.namelecule2dFontSize = '20';
    window.addEventListener('message', event => {
      if (event.source === parent && event.origin === location.origin &&
          event.data?.channel === channel && event.data.type === 'show') show(event.data);
    });
    window.addEventListener('resize', () => {
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => fResizeViewers());
    });
    document.addEventListener('contextmenu', event => {
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
    send('ready');
  }

  initialize();
})();

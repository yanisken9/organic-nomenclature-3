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
  let wasHistorical = false;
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

  const parameters = new URLSearchParams(location.search);
  const isCard = parameters.get('card') === '1';
  const isReview = parameters.get('review') === '1';
  let reviewGeometryKey = '';
  const cardFrame = isCard ? window.frameElement : null;
  const nativeBondToFont = 2.6175; // Native 2D reference ratio for calibrated drawings.
  const readableSize = {condensed: 14, expanded: 12, skeletal: 42, condensedZigZag: 14};
  const compactExpandedGlyph = 11.5; // Apparent glyph height in CSS pixels.
  const compactDrawingHeight = 128;
  const roomyExpandedGlyph = 16;
  let fitFrame;

  function median(values) {
    values.sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)] || 0;
  }

  function bondReference(svg, toSvg) {
    const groups = fMulerSelectLineGroups();
    const matrix = svg.querySelector('g')?.getScreenCTM();
    if (!groups || !matrix) return 0;
    const transform = toSvg.multiply(matrix);
    const carbonBonds = [], heavyBonds = [];
    for (const {bond, lines} of groups) {
      const [a, b] = bondList[bond];
      const first = allAtomsTypeList[a - 1], second = allAtomsTypeList[b - 1];
      if (first === 'H' || second === 'H') continue;
      const length = Math.max(...lines.map(({x1, x2, y1, y2}) => {
        const x = x2 - x1, y = y2 - y1;
        return Math.hypot(transform.a * x + transform.c * y, transform.b * x + transform.d * y);
      }));
      if (!(length > 0)) continue;
      heavyBonds.push(length);
      if (first === 'C' && second === 'C') carbonBonds.push(length);
    }
    return median(carbonBonds.length ? carbonBonds : heavyBonds);
  }

  function visibleDrawing(svg, toSvg) {
    // JSME starts the drawing with an unowned white canvas rectangle.
    // Keep the label backplates and visible annotations in the measured bounds.
    const backdrop = svg.querySelector('g > rect:first-child[x="0"][y="0"][fill="white"][stroke="none"]');
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    const fonts = [];
    let smallestLabel = Infinity;
    for (const element of svg.querySelectorAll('line, path, text, rect, circle, ellipse, polygon, polyline')) {
      if (element === backdrop || element.closest('defs, [data-hidden-carbon-h], [data-muler-hidden], [opacity="0"]') ||
          !element.getClientRects().length) continue;
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility !== 'visible' || Number(style.opacity) === 0) continue;
      const elementMatrix = element.getScreenCTM();
      if (!elementMatrix) continue;
      const transform = toSvg.multiply(elementMatrix);
      const box = element.getBBox(); // The text box includes its subscript tspans.
      const stroke = style.stroke === 'none' ? 0 : (parseFloat(style.strokeWidth) || 0) / 2;
      if (!(box.width || box.height || stroke)) continue;
      const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
      const x = transform.a * cx + transform.c * cy + transform.e;
      const y = transform.b * cx + transform.d * cy + transform.f;
      const halfWidth = box.width / 2 + stroke, halfHeight = box.height / 2 + stroke;
      const extentX = Math.abs(transform.a) * halfWidth + Math.abs(transform.c) * halfHeight;
      const extentY = Math.abs(transform.b) * halfWidth + Math.abs(transform.d) * halfHeight;
      left = Math.min(left, x - extentX);
      right = Math.max(right, x + extentX);
      top = Math.min(top, y - extentY);
      bottom = Math.max(bottom, y + extentY);
      if (element.matches('text[data-namelecule-role="label"]')) {
        const font = parseFloat(style.fontSize) * Math.hypot(transform.a, transform.b);
        if (font > 0) fonts.push(font);
        const glyphHeight = element.getBoundingClientRect().height * Math.hypot(toSvg.a, toSvg.b);
        if (glyphHeight > 0) smallestLabel = Math.min(smallestLabel, glyphHeight);
      }
    }
    if (![left, top, right, bottom].every(Number.isFinite)) return;
    return {left, top, right, bottom, font: median(fonts), smallestLabel};
  }

  function measureCard2D() {
    const mode = root.dataset.matchingMode;
    if (!root.hasAttribute('data-matching-ready') || mode === '3d') return;
    const svg = document.querySelector('#jsmeNomeclatureSVG svg');
    if (!svg) return;
    const {width, height} = svg.getBoundingClientRect();
    const matrix = svg.getScreenCTM();
    if (!(width > 0 && height > 0) || !matrix) return;
    const toSvg = matrix.inverse();
    const drawing = visibleDrawing(svg, toSvg);
    if (!drawing) return;

    // Condensed forms compare the base atom font and expanded forms compare
    // the smallest visible atom symbol. Skeletal forms compare the median
    // C–C length, with a fallback to other heavy bonds or the font unit.
    const skeletal = mode === 'skeletal';
    const expanded = mode === 'expanded' && drawing.font > 0 && Number.isFinite(drawing.smallestLabel);
    const reference = skeletal ? bondReference(svg, toSvg) || drawing.font * nativeBondToFont
      : expanded ? drawing.smallestLabel : drawing.font || bondReference(svg, toSvg) / nativeBondToFont;
    const preferredFont = Number(root.getAttribute('data-namelecule-2d-font-size'));
    const preferred = preferredFont * (skeletal ? nativeBondToFont : expanded ? reference / drawing.font : 1);
    const {left, top, right, bottom} = drawing;
    const expandedWithExtraSpace = expanded && cardFrame?.closest('.matching-shallow-practice');
    const margin = Math.min(expandedWithExtraSpace ? 3 : 4, width * .05, height * .05);
    const fitScale = Math.min((width - 2 * margin) / (right - left), (height - 2 * margin) / (bottom - top));
    if (!(Number.isFinite(fitScale) && fitScale > 0 && reference > 0 && preferred > 0)) return;
    const zoom = molZoom2D / MOL_ZOOM_DEFAULT;
    // Let roomier cards retain larger symbols when a peer is size-limited.
    const readable = expanded ? Math.min(roomyExpandedGlyph,
      compactExpandedGlyph + Math.max(0, height - compactDrawingHeight) / 4) : readableSize[mode];
    return {mode, ticket: lastTicket, preferred, capacity: fitScale * reference, readable, svg,
      aspect: (bottom - top) / (right - left),
      apply(size) {
        const scale = Math.min(fitScale, size * zoom / reference);
        const viewWidth = width / scale, viewHeight = height / scale;
        svg.setAttribute('viewBox', [(left + right - viewWidth) / 2, (top + bottom - viewHeight) / 2,
          viewWidth, viewHeight].join(' '));
      }};
  }

  function fitCard2D() {
    if (!isCard && !isReview) return;
    const measurement = measureCard2D();
    if (cardFrame) cardFrame.matching2DMeasurement = measurement;
    if (!measurement) return;
    if (isReview) {
      const width = Math.floor(root.clientWidth);
      const key = `${lastTicket}:${width}`;
      if (key !== reviewGeometryKey && Number.isFinite(measurement.aspect)) {
        reviewGeometryKey = key;
        // Fit the unscaled drawing as a whole, leaving room below it for the caption.
        const height = Math.round(Math.max(90, Math.min(290, measurement.aspect * (width - 16) + 10)));
        send('review-height', {ticket: lastTicket, height});
      }
      measurement.apply(measurement.capacity);
      return;
    }

    if (measurement.mode === 'expanded') {
      // The card has a separate strip for A/B/Γ and zoom. Measure only its
      // drawing area and apply one uniform scale to the whole molecule.
      measurement.apply(Math.min(24, measurement.capacity));
      return;
    }
    // Share only live measurements from this same-origin board. Each iframe
    // still owns its depiction, and a pending show invalidates its old ticket.
    const board = cardFrame?.closest('.matching-board');
    const measurements = board ? Array.from(board.querySelectorAll('iframe'), frame => {
      const peer = frame.matching2DMeasurement;
      if (peer?.mode === measurement.mode && peer.svg.isConnected &&
          (!frame.dataset.matchingTicket || frame.dataset.matchingTicket === String(peer.ticket))) return peer;
    }).filter(Boolean) : [measurement];
    if (!measurements.length) return;
    const preferred = Math.min(...measurements.map(peer => peer.preferred));
    const sharedCapacity = Math.min(...measurements.map(peer => peer.capacity));
    // Use the largest common size up to the native preferred size. When one
    // drawing cannot reach the readable size, keep it at its available size
    // and let the other drawings reach that readable size.
    const readabilityFloor = Math.max(...measurements.map(peer => peer.readable));
    const size = Math.min(preferred, Math.max(sharedCapacity, readabilityFloor));
    for (const peer of measurements) peer.apply(size);
  }

  function scheduleCardFit() {
    if (fitFrame !== undefined) return;
    fitFrame = requestAnimationFrame(() => {
      fitFrame = undefined;
      fitCard2D();
    });
  }

  function resizeView() {
    if ((isCard || isReview) && root.dataset.matchingMode !== '3d') {
      // The shared renderer supplies the preferred atom-label scale.
      const fontSize = Math.round(Math.min(50,
        Math.max(24, Math.min(root.clientWidth * .105, root.clientHeight * .35))));
      root.setAttribute('data-namelecule-2d-font-size', fontSize);
    }
    fResizeViewers();
  }

  function show({ticket, id, mode, historical, exactReplay}) {
    if (!Number.isSafeInteger(ticket) || ticket <= lastTicket) return;
    lastTicket = ticket;
    clearTimeout(timer);
    delete root.dataset.matchingReady;
    if (cardFrame) delete cardFrame.matching2DMeasurement;
    const payload = {ticket, id, mode};
    const historicalView = window.NameleculeHistoricalMoleculeView;
    historical = historicalView ? historical : null;
    if (!historical && wasHistorical) {
      historicalView.clear();
      currentId = null;
    }
    wasHistorical = !!historical;
    const entry = historical || (Object.hasOwn(nameExamples, id) && nameExamples[id]);
    if (!entry || !modes.has(mode)) {
      send('error', payload);
      return;
    }
    root.dataset.matchingMode = mode;
    try {
      if (historical) {
        if (historical.id !== id) throw new Error('Ασυμφωνία ιστορικής δομής.');
        historicalView.show(historical, mode, exactReplay);
      } else if (currentId !== id || selectedMol !== id) {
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
      resizeView();
      const deadline = Date.now() + 18000;
      const verify = () => {
        if (ticket !== lastTicket) return;
        try {
          const correctSource = selectedMol === id && (historical?.name || currentMolName) &&
            (mode === '3d' ? (historical ? historicalView.ready3D() : loaded3D(entry)) :
              mode2D === mode && !!document.querySelector('#jsmeNomeclatureSVG svg'));
          if (correctSource) {
            if (mode === '3d') {
              fJSmolScript(jmolAppletNomeclature,
                'select all;label off;selectionHalos off;spin off;set zoomLarge false;zoom 105;');
              resizeView();
            }
            root.dataset.matchingReady = '';
            fitCard2D();
            send('shown', {...payload, name: historical?.name || currentMolName});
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
        typeof nameExamples === 'undefined' || (!window.NameleculeHistoricalMoleculeView && !nameExamples.methane?.classification)) {
      timer = setTimeout(initialize, 60);
      return;
    }
    fViewerHeights2D3D = () => {
      const height = Math.max(1, Math.floor(root.clientHeight || window.innerHeight));
      return root.dataset.matchingMode === '3d'
        ? {h2: 0, h3: height, full: height} : {h2: height, h3: 0, full: height};
    };
    if (isCard || isReview) {
      // The native renderer can replace the SVG on resize, font load or
      // highlight changes. Measure the final render, including its overlays.
      new MutationObserver(scheduleCardFit).observe(document.getElementById('jsmeNomeclatureSVG'), {
        childList: true, subtree: true, characterData: true, attributes: true,
        attributeFilter: ['class', 'style', 'visibility', 'display', 'opacity', 'fill', 'stroke',
          'stroke-width', 'transform', 'x', 'y', 'width', 'height', 'data-hidden-carbon-h', 'data-muler-hidden']
      });
      document.fonts.addEventListener('loadingdone', scheduleCardFit);
      window.addEventListener('pagehide', () => {
        if (cardFrame) delete cardFrame.matching2DMeasurement;
      });
    }
    window.addEventListener('message', event => {
      if (event.source === parent && event.origin === location.origin &&
          event.data?.channel === channel && event.data.type === 'show') show(event.data);
    });
    window.addEventListener('resize', () => {
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(resizeView);
    });
    document.addEventListener('contextmenu', event => {
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
    send('ready');
  }

  initialize();
})();

(() => {
  'use strict';

  const channel = 'namelecule-structure-matching';
  const lessonChannel = 'namelecule-matching-lesson-v1';
  const lessonSession = window.parent !== window && new URLSearchParams(location.search).get('lessonSession');
  const size = 3;
  const letters = ['Α', 'Β', 'Γ'];
  const pairColors = ['blue', 'purple', 'ochre'];
  const get = id => document.getElementById('matching-' + id);
  const mode = get('mode');
  const board = get('board');
  const svgNS = 'http://www.w3.org/2000/svg';
  const connectors = document.createElementNS(svgNS, 'svg');
  connectors.classList.add('matching-connectors');
  connectors.setAttribute('aria-hidden', 'true');
  connectors.setAttribute('focusable', 'false');
  board.append(connectors);
  const cards = [];
  const pairs = new Map();
  const catalog = new Map();
  const explanations = new Map();
  let round = 0;
  let selected = null;
  let checked = false;
  let complete = false;
  let preview = null;

  function sendLesson(type, data = {}) {
    if (lessonSession) window.parent.postMessage({channel: lessonChannel, session: lessonSession, type, ...data}, location.origin);
  }

  function lessonState() {
    return {
      pairs: cards.filter(card => pairs.has(card)).map(card => [card.id, pairs.get(card).nameId]),
      checked, mode: mode.value
    };
  }

  function showLessonFeedback() {
    if (!lessonSession) return;
    const feedback = get('feedback');
    feedback.hidden = !checked;
    feedback.replaceChildren(...(checked ? cards.map(card => {
      const pair = pairs.get(card);
      const right = pair.nameId === card.id;
      const entry = explanations.get(card.id);
      const item = element('li', '');
      item.append(element('strong', '', catalog.get(pair.nameId) + '.'),
        document.createTextNode(` ${right ? entry.reason : entry.hint}`));
      markPairColor(item, pair.color);
      return item;
    }) : []));
  }

  function element(tag, className, text = '') {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  }

  function shuffle(items) {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function markPairColor(node, color) {
    if (color) node.dataset.pairColor = color;
    else delete node.dataset.pairColor;
  }

  function findPairedCard(nameId) {
    return cards.find(card => pairs.get(card)?.nameId === nameId);
  }

  function drawConnectors() {
    const origin = connectors.getBoundingClientRect();
    const lines = [];
    if (origin.width && origin.height) {
      const names = new Map([...get('names').children].map(button => [button.dataset.id, button]));
      for (const [card, pair] of pairs) {
        const name = names.get(pair.nameId);
        if (!name) continue;
        const left = card.root.getBoundingClientRect();
        const right = name.getBoundingClientRect();
        const line = document.createElementNS(svgNS, 'line');
        line.dataset.pairColor = pair.color;
        line.setAttribute('x1', left.right - origin.left);
        line.setAttribute('y1', left.top + left.height / 2 - origin.top);
        line.setAttribute('x2', right.left - origin.left);
        line.setAttribute('y2', right.top + right.height / 2 - origin.top);
        lines.push(line);
      }
    }
    connectors.replaceChildren(...lines);
  }

  const nameColumn = get('names');
  const nameMeasure = element('span', 'matching-name matching-name-measure');
  nameMeasure.setAttribute('aria-hidden', 'true');
  board.after(nameMeasure);
  let boardFrame;

  function updateBoardSize() {
    const names = [...nameColumn.children];
    if (!names.length || board.hidden) return;

    const longest = Math.max(...names.map(button => {
      nameMeasure.textContent = button.textContent;
      return nameMeasure.getBoundingClientRect().width;
    }));
    nameMeasure.textContent = '';
    board.style.setProperty('--name-width', Math.ceil(longest) + 'px');

    if (cards.length === size && cards.every(card => card.state !== 'loading')) {
      const footprints = cards.map(card => card.footprint).filter(Boolean);
      if (footprints.length) {
        const largestWidth = Math.max(...footprints.map(extent => extent.width));
        board.style.setProperty('--structure-width', Math.ceil(largestWidth) + 'px');
        const gutter = 1.5 * parseFloat(getComputedStyle(document.documentElement).fontSize);
        const available = Math.max(1, cards[0].root.getBoundingClientRect().width - gutter);
        const largestHeight = Math.max(...footprints.map(extent =>
          extent.height * (extent.width > available ? available / extent.width : 1)));
        board.style.setProperty('--structure-height', Math.ceil(largestHeight) + 'px');
      } else {
        board.style.removeProperty('--structure-width');
        board.style.removeProperty('--structure-height');
      }
    }

    const nameHeight = Math.max(...names.map(button => {
      const text = button.firstElementChild;
      const style = getComputedStyle(button);
      return text.getBoundingClientRect().height + button.offsetHeight - button.clientHeight +
        parseFloat(style.paddingBlockStart) + parseFloat(style.paddingBlockEnd);
    }));
    board.style.setProperty('--name-height', Math.ceil(nameHeight) + 'px');
    drawConnectors();
  }

  function scheduleBoardSize() {
    cancelAnimationFrame(boardFrame);
    boardFrame = requestAnimationFrame(updateBoardSize);
  }

  const boardResize = new ResizeObserver(scheduleBoardSize);
  for (const region of [board, get('structures'), nameColumn]) boardResize.observe(region);
  document.fonts.ready.then(scheduleBoardSize);

  function display() {
    const allReady = cards.length === size && cards.every(card => card.state === 'ready');
    const hasError = cards.some(card => card.state === 'error');
    const pairItems = [];
    for (const card of cards) {
      const active = selected?.card === card;
      card.root.toggleAttribute('data-active', active);
      card.pick.setAttribute('aria-pressed', String(active));
      card.pick.disabled = complete || card.state !== 'ready';
      card.enlarge.disabled = card.state !== 'ready';
      const pair = pairs.get(card);
      markPairColor(card.root, active ? selected.color : pair?.color);
      if (pair) {
        const item = element('li', '', `Δομή ${card.letter} ↔ ${catalog.get(pair.nameId)}`);
        markPairColor(item, pair.color);
        pairItems.push(item);
      }
      const right = pair?.nameId === card.id;
      card.label.textContent = checked && pair ? (right ? 'Σωστό' : 'Ξαναδοκίμασε') : '';
      if (checked && pair) card.root.dataset.result = right ? 'right' : 'wrong';
      else delete card.root.dataset.result;
    }
    get('names').querySelectorAll('button').forEach(button => {
      const active = selected?.nameId === button.dataset.id;
      const card = findPairedCard(button.dataset.id);
      markPairColor(button, active ? selected.color : pairs.get(card)?.color);
      button.setAttribute('aria-label', catalog.get(button.dataset.id) + (card ? ', ζευγάρι με τη δομή ' + card.letter : ''));
      button.disabled = complete;
      button.setAttribute('aria-pressed', String(active));
    });
    const pairList = get('pairs');
    pairList.replaceChildren(...pairItems);
    pairList.hidden = pairItems.length === 0 || (!!lessonSession && checked);
    get('check').disabled = complete || !allReady || pairs.size !== size;
    get('reset').disabled = complete || (!selected && !pairs.size);
    get('reset').hidden = !!lessonSession && complete;
    get('next').hidden = !complete || !!lessonSession;
    get('check').hidden = complete;
    get('retry').hidden = !hasError;
    const correct = cards.filter(card => pairs.get(card)?.nameId === card.id).length;
    if (hasError) get('status').textContent = 'Μια δομή δεν φορτώθηκε. Δοκίμασε ξανά ή άλλαξε προβολή.';
    else if (!allReady) get('status').textContent = 'Φορτώνονται οι δομές.';
    else if (complete) get('status').textContent = 'Σωστά και τα τρία ζευγάρια!';
    else if (selected?.card) get('status').textContent = 'Επίλεξε το όνομα για τη δομή που διάλεξες.';
    else if (selected?.nameId) get('status').textContent = `Επίλεξε τη δομή που αντιστοιχεί στο «${catalog.get(selected.nameId)}».`;
    else if (checked) get('status').textContent = `Βρήκες ${correct} από τα ${size} ζευγάρια. Διόρθωσε όσα χρειάζονται.`;
    else get('status').textContent = pairs.size === size ? 'Πάτησε «Έλεγχος».' : `Ζευγάρια ${pairs.size}/${size}. Επίλεξε μια δομή ή ένα όνομα.`;
    drawConnectors();
  }

  function choose(card, nameId = null) {
    if (complete || (card && card.state !== 'ready')) return;
    const targetCard = card || selected?.card;
    const targetName = nameId || selected?.nameId;
    if (targetCard && targetName) {
      const previousPair = pairs.get(targetCard);
      const pairedCard = findPairedCard(targetName);
      if (pairedCard) pairs.delete(pairedCard);
      if (previousPair?.nameId !== targetName) {
        pairs.set(targetCard, {nameId: targetName, color: selected.color});
      }
      selected = null;
      checked = false;
      showLessonFeedback();
      sendLesson('state', {state: lessonState()});
    } else if (selected?.card === card && selected?.nameId === nameId) {
      selected = null;
    } else {
      const existingPair = pairs.get(card || findPairedCard(nameId));
      const usedColors = Array.from(pairs.values(), pair => pair.color);
      const color = existingPair?.color || pairColors.find(candidate => !usedColors.includes(candidate));
      selected = {card, nameId, color};
    }
    display();
  }

  function createCard(letter) {
    const root = element('div', 'matching-structure');
    const pick = element('button', 'matching-pick', '○');
    const enlarge = element('button', 'matching-enlarge', '⊕');
    const label = element('span', 'matching-result');
    pick.type = 'button';
    enlarge.type = 'button';
    enlarge.title = 'Μεγέθυνση δομής';
    enlarge.setAttribute('aria-label', enlarge.title + ' ' + letter);
    pick.title = 'Επιλογή δομής';
    pick.setAttribute('aria-label', pick.title + ' ' + letter);
    const viewport = element('div', 'matching-viewport');
    const message = element('p', '');
    const card = {letter, root, pick, enlarge, label, viewport, message, request: 0};
    pick.addEventListener('click', () => choose(card));
    enlarge.addEventListener('click', () => openPreview(card));
    viewport.append(message);
    root.append(viewport, pick, enlarge, label);
    return card;
  }

  function setStage(card, state) {
    card.state = state;
    card.message.hidden = state === 'ready';
    card.message.textContent = state === 'error' ? 'Η προβολή δεν φορτώθηκε.' : 'Φόρτωση…';
    card.frame.style.visibility = state === 'ready' ? 'visible' : 'hidden';
    card.frame.tabIndex = -1;
    clearTimeout(card.timer);
    card.timedOut = false;
    if (state !== 'loading' && card !== preview) scheduleBoardSize();
    if (state === 'loading') {
      card.timer = setTimeout(() => {
        setStage(card, 'error');
        card.timedOut = true;
        if (card !== preview) display();
      }, 35000);
    }
  }

  function requestView(card) {
    ++card.request;
    card.footprint = null;
    setStage(card, 'loading');
    card.frame.toggleAttribute('data-passive', mode.value !== '3d');
    if (!card.booted) return;
    card.frame.contentWindow.postMessage({
      channel, type: 'show', ticket: card.request, id: card.id, mode: mode.value
    }, location.origin);
  }

  function mountFrame(card, retryingBoot = false) {
    const frame = document.createElement('iframe');
    card.booted = false;
    card.retriedBoot = retryingBoot;
    frame.title = 'Προβολή δομής ' + card.letter;
    frame.referrerPolicy = 'same-origin';
    card.frame?.remove();
    card.frame = frame;
    requestView(card);
    frame.src = 'structure-matching-viewer.html?v=06b07dacc3ef4b7a774ecef7f482db6df81a8c4906911c70ed7c7dc9ba05eb47';
    card.viewport.prepend(frame);
  }

  function openPreview(card) {
    const viewport = get('preview-view');
    const dialog = get('preview');
    get('preview-title').textContent = 'Μεγέθυνση δομής';
    preview = {id: card.id, letter: card.letter, viewport, message: viewport.querySelector('p'), request: 0};
    dialog.showModal();
    mountFrame(preview);
  }

  get('preview').addEventListener('close', () => {
    clearTimeout(preview?.timer);
    preview?.frame.remove();
    preview = null;
  });

  function makeName(id) {
    const button = element('button', 'matching-name');
    button.type = 'button';
    button.dataset.id = id;
    button.append(element('span', 'matching-name-text', catalog.get(id)));
    button.addEventListener('click', () => choose(null, id));
    return button;
  }

  function showBoard(targets, names, initial) {
    pairs.clear();
    selected = null;
    checked = initial?.checked === true;
    complete = initial?.solved === true;
    get('round').textContent = lessonSession ? '3 ζευγάρια' : 'Γύρος ' + ++round;
    get('names').replaceChildren(...names.map(makeName));
    cards.forEach((card, index) => {
      card.id = targets[index];
      if (card.frame && card.state !== 'error') requestView(card);
      else mountFrame(card);
    });
    initial?.pairs.forEach(([id, nameId], index) => {
      pairs.set(cards.find(card => card.id === id), {nameId, color: pairColors[index]});
    });
    board.hidden = false;
    scheduleBoardSize();
    showLessonFeedback();
    display();
  }

  function newRound() {
    const previous = new Set(cards.map(card => card.id));
    let targets;
    do {
      targets = shuffle(catalog.keys()).slice(0, size);
    } while (targets.every(id => previous.has(id)));
    let names;
    do {
      names = shuffle(targets);
    } while (names.every((id, index) => id === targets[index]));
    showBoard(targets, names);
  }

  window.addEventListener('message', event => {
    if (event.origin !== location.origin || event.data?.channel !== channel) return;
    const card = preview?.frame?.contentWindow === event.source
      ? preview : cards.find(candidate => candidate.frame?.contentWindow === event.source);
    if (!card) return;
    const message = event.data;
    if (message.type === 'jsme-load-error') {
      if (card.state !== 'loading' || card.booted) return;
      if (card.retriedBoot) setStage(card, 'error');
      else mountFrame(card, true);
      if (card !== preview) display();
      return;
    }
    if (message.type === 'ready') {
      if (card.booted) return;
      card.booted = true;
      if (card.state === 'loading' || card.timedOut) {
        requestView(card);
        if (card !== preview) display();
      }
      return;
    }
    const recovering = card.timedOut && message.type === 'shown';
    if (message.ticket !== card.request || (card.state !== 'loading' && !recovering)) return;
    if (message.type === 'shown' && message.id === card.id && message.mode === mode.value &&
        message.name?.normalize('NFC') === catalog.get(card.id)) {
      const extent = message.footprint;
      if ([extent?.width, extent?.height].every(value => Number.isFinite(value) && value >= 0 && value <= 4096)) {
        card.footprint = extent;
      }
      setStage(card, 'ready');
    } else {
      setStage(card, 'error');
    }
    if (card !== preview) display();
  });

  function describeMode() {
    get('board').dataset.mode = mode.value;
    get('instruction').textContent = mode.value === '3d'
      ? 'Σύρε τα μοντέλα για περιστροφή. Ξεκίνα από τη δομή ή το όνομα.'
      : 'Αντιστοίχισε κάθε δομή στο όνομά της. Ξεκίνα από όποια στήλη θέλεις.';
  }
  mode.addEventListener('change', () => {
    describeMode();
    for (const card of cards) requestView(card);
    if (cards.length) display();
    sendLesson('state', {state: lessonState()});
  });
  get('reset').addEventListener('click', () => {
    pairs.clear();
    checked = false;
    selected = null;
    display();
    showLessonFeedback();
    sendLesson('state', {state: lessonState()});
  });
  get('check').addEventListener('click', () => {
    if (get('check').disabled) return;
    checked = true;
    selected = null;
    complete = cards.every(card => pairs.get(card)?.nameId === card.id);
    display();
    if (lessonSession) {
      showLessonFeedback();
      sendLesson('state', {state: lessonState()});
      get('feedback').focus();
      requestAnimationFrame(() => get('feedback').scrollIntoView({block: 'nearest'}));
    } else if (complete) get('next').focus();
  });
  get('next').addEventListener('click', () => {
    newRound();
    mode.focus();
  });
  get('retry').addEventListener('click', () => {
    if (!cards.length) {
      start();
      return;
    }
    for (const card of cards) if (card.state === 'error') mountFrame(card);
    display();
  });

  async function start() {
    get('retry').hidden = true;
    try {
      const response = await fetch('../data/namelecule-alkanes-v1/manifest.json');
      if (!response.ok) throw new Error('Molecule pack unavailable');
      const pack = await response.json();
      const entries = pack.molecules.filter(entry => entry.nameGR &&
        ['condensed', 'expanded', 'skeletal', 'sdf'].every(key => entry.files?.[key]));
      const names = entries.map(entry => entry.nameGR.normalize('NFC'));
      if (entries.length <= size || new Set(names).size !== entries.length ||
          new Set(entries.map(entry => entry.id)).size !== entries.length) throw new Error('Invalid molecule pack');
      entries.forEach((entry, index) => catalog.set(entry.id, names[index]));
      cards.push(...letters.map(createCard));
      get('structures').append(...cards.map(card => card.root));
      describeMode();
      newRound();
    } catch (error) {
      get('status').textContent = 'Δεν φορτώθηκαν τα δεδομένα του παιχνιδιού.';
      get('retry').hidden = false;
    }
  }

  if (lessonSession) {
    document.body.classList.add('matching-lesson');
    window.addEventListener('message', event => {
      if (event.source !== window.parent || event.origin !== location.origin || cards.length) return;
      const data = event.data;
      if (data?.channel !== lessonChannel || data.session !== lessonSession || data.type !== 'load') return;
      const {board, initial} = data;
      board.entries.forEach(entry => {
        catalog.set(entry.id, entry.name);
        explanations.set(entry.id, entry);
      });
      mode.value = initial.mode;
      cards.push(...letters.map(createCard));
      get('structures').append(...cards.map(card => card.root));
      describeMode();
      showBoard(board.entries.map(entry => entry.id), board.names, initial);
      sendLesson('loaded');
    });
    const reportHeight = () => sendLesson('resize', {height: document.querySelector('main').getBoundingClientRect().height});
    new ResizeObserver(reportHeight).observe(document.querySelector('main'));
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !get('preview').open) sendLesson('exit');
    });
    sendLesson('ready');
  } else start();
})();

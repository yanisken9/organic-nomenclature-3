(() => {
  'use strict';

  const channel = 'namelecule-structure-matching';
  const lessonChannel = 'namelecule-matching-lesson-v1';
  const lessonSession = window.parent !== window && new URLSearchParams(location.search).get('lessonSession');
  const parameters = new URLSearchParams(location.search);
  const requestedLevel = Number(parameters.get('level'));
  const practiceType = parameters.get('practice');
  const practiceLevel = practiceType === 'alkanes' && [1, 2, 3].includes(requestedLevel)
    ? requestedLevel : null;
  const lessonPractice = !lessonSession && window.NameleculeMatchingPractice?.forStop(practiceType)
    .find(entry => entry.level === requestedLevel);
  const fixedPractice = Boolean(lessonPractice || practiceLevel);
  const familyQuery = parameters.get('families');
  const requestedAttempt = parameters.get('attempt');
  const levelQuery = [1, 2, 3].includes(requestedLevel) ? requestedLevel : null;
  const familyKeys = familyQuery && familyQuery !== 'all' ? Array.from(new Set(familyQuery.split(','))).sort() : [];
  const initialNameMode = !lessonSession && !fixedPractice && parameters.get('naming') === 'common' ? 'common' : 'iupac';
  const selectionKey = familyQuery === 'all' && !levelQuery ? 'all' : familyQuery
    ? 'families:' + (familyQuery === 'all' ? 'all' : familyKeys.join(',')) + ':' + (levelQuery ?? 'all') : 'all';
  const size = 3;
  const letters = ['Α', 'Β', 'Γ'];
  const pairColors = ['blue', 'purple', 'ochre'];
  const get = id => document.getElementById('matching-' + id);
  const mode = get('mode');
  const nomenclature = get('name-mode');
  const namesByMode = window.NameleculeMatchingSelection;
  const noCommon = 'Η κοινή ονομασία δεν είναι διαθέσιμη για αυτή την τριάδα.';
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
  let exercise = {start: 1, limit: 1};
  let practiceDeck;
  let source;
  let seed;
  let practiceShuffle;
  const remembered = !lessonSession && !familyQuery && !fixedPractice && !parameters.has('setup') ? lastPractice() : null;
  const archiveScope = remembered?.scope || 'matching:' + (lessonPractice ? practiceType + ':' + requestedLevel : practiceLevel || selectionKey + (initialNameMode === 'common' ? ':common' : ''));
  const practiceStore = lessonSession ? null : window.NameleculeViewGamesProgress.forGame(archiveScope);
  const archive = !lessonSession && window.NameleculeGameResourceArchive;
  const evaluator = 'matching-id-equality-1';
  let archiveRecord;
  let historical;
  let liveEntries;
  let libraryEntries = [];
  let liveSource;
  let pendingCapture;
  let captureRunning = false;
  let writeRunning = false;
  let roundId;
  let savedAt = 0;
  let archiveBlocked = false;
  let archiveViewing = false;
  let evidenceReady = true;
  let selected = null;
  let checked = false;
  let complete = false;
  let preview = null;
  let explainedCard = null;
  let reviewViewer = null;
  let reviewScroll = null;
  const explanationPanel = get('explanation');
  const explanationSlot = get('explanation-slot');
  const reviewDialog = get('review');
  const resultsHeading = get('results');
  const feedbackRail = get('feedback-rail');
  const resultsSummary = get('results-summary');
  const resultsPrompt = resultsSummary.textContent;
  const analysisTopics = Object.freeze({
    carbon: 'Πλήθος ατόμων C', parent: 'Κύρια ανθρακική αλυσίδα', branches: 'Διακλαδώσεις',
    'pieces:ether': 'Σκέλη του αιθέρα', 'pieces:ester': 'Σκέλη του εστέρα',
    'ether-attachment': 'Σύνδεση των ομάδων με το O', 'ether-alkyne': 'Χαρακτηριστική ομάδα και πολλαπλοί δεσμοί',
    family: 'Οικογένεια ενώσεων', neighbors: 'Γειτονικά άτομα και δεσμοί', hint: 'Υπόδειξη'
  });

  function analysisTopic(key) {
    if (key.startsWith('group:')) return 'Χαρακτηριστική ομάδα';
    if (key.startsWith('locant:')) return 'Θέση χαρακτηριστικής ομάδας';
    if (key.startsWith('bond-locant:')) return 'Αρίθμηση πολλαπλών δεσμών';
    if (key.startsWith('bond:')) return 'Πολλαπλοί δεσμοί';
    return analysisTopics[key];
  }

  let commonIds = new Set();
  let pendingDeal = null;
  let etherNamingLesson = false;

  function commonAvailable(ids) {
    if (ids.length !== size) return false;
    const verified = lessonSession || historical
      ? namesByMode.distinctCommonNames(ids.map(id => ({id, name:catalog.get(id)})))
      : commonIds;
    return ids.every(id => verified.has(id));
  }

  function nameLabel(id, nameMode = nomenclature.value) {
    return nameMode === 'common' ? namesByMode.commonName(id, catalog.get(id)) : catalog.get(id);
  }

  function setNameMode(value, ids) {
    nomenclature.value = value === 'common' && commonAvailable(ids) ? 'common' : 'iupac';
  }

  function describeNaming() {
    const canUseCommon = commonAvailable(cards.map(card => card.id));
    nomenclature.querySelector('[value="common"]').disabled = !canUseCommon;
    nomenclature.disabled = !canUseCommon;
    const explanation = get('name-note');
    const note = pendingDeal && nomenclature.value === 'common'
      ? 'Η επόμενη τριάδα είναι διαθέσιμη κατά IUPAC. Συνέχισε ή άλλαξε ρυθμίσεις.'
      : !canUseCommon ? noCommon : etherNamingLesson
        ? 'Στην Αντιστοίχιση μπορείς να επιλέγεις ελεύθερα μεταξύ της ονομασίας κατά IUPAC και της κοινής ονομασίας των ίδιων αιθέρων.'
        : '';
    if (explanation.textContent !== note) explanation.textContent = note;
  }

  function sendLesson(type, data = {}) {
    if (lessonSession) window.parent.postMessage({channel: lessonChannel, session: lessonSession, type, ...data}, location.origin);
  }

  function lessonState() {
    return {
      pairs: cards.filter(card => pairs.has(card)).map(card => [card.id, pairs.get(card).nameId]),
      checked, mode: mode.value, nameMode: nomenclature.value
    };
  }

  function feedbackList(chosenNames, nameMode, ready, interactive = false) {
    const diagnostics = window.NameleculeGameDiagnostics;
    const criteria = cards.map((card, index) => {
      const chosen = chosenNames[index];
      const state = !ready || !chosen ? 'neutral' : card.id === chosen ? 'correct' : 'incorrect';
      const difference = state === 'incorrect' ? explain(card.id, chosen, nameMode) : null;
      const label = 'Δομή ' + card.letter + (chosen ? ' — ' + nameLabel(chosen, nameMode) : '');
      return diagnostics.check(card.letter, state, difference?.key || 'pair',
        {label, text:difference?.text || '', detail:difference?.detail || ''});
    });
    const list = window.NameleculeGameFeedback.render(document, diagnostics.result(criteria));
    criteria.forEach(({id, status}, index) => {
      const chosen = chosenNames[index];
      if (chosen) {
        const heading = list.children[index].querySelector('strong');
        heading.textContent = 'Δομή ' + id;
        heading.append(element('span', 'matching-basic-name', ' — ' + nameLabel(chosen, nameMode)));
      }
      if (status !== 'incorrect') return;
      const button = element('button', 'matching-explanation-trigger', 'Αναλυτική εξήγηση');
      button.type = 'button';
      button.dataset.letter = id;
      button.setAttribute('aria-label', `Αναλυτική εξήγηση για τη δομή ${id}`);
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-controls', explanationPanel.id + ' ' + reviewDialog.id);
      if (interactive) button.addEventListener('click', () => openExplanation(cards[index]));
      list.children[index].append(button);
    });
    return list;
  }

  function showRoundFeedback(correct) {
    const feedback = get('feedback');
    const visible = checked && !archiveBlocked && evidenceReady && cards.length === size;
    feedback.hidden = board.hidden;
    resultsHeading.hidden = board.hidden;
    const summary = visible ? checkedSummary(complete, correct) : resultsPrompt;
    if (resultsSummary.textContent !== summary) resultsSummary.textContent = summary;
    resultsHeading.classList.toggle('matching-results-checked', visible);
    if (!visible) {
      feedback.replaceChildren();
      closeExplanation(false);
      return;
    }
    const names = cards.map(card => pairs.get(card)?.nameId);
    feedback.replaceChildren(feedbackList(names, nomenclature.value, cards.every(card => card.state === 'ready'), true));
    if (explainedCard && updateExplanation()) arrangeExplanation();
  }

  function checkedSummary(solved, correct) {
    return solved ? 'Σωστά και τα τρία ζευγάρια!' : `Βρήκες ${correct} από τα ${size} ζευγάρια.`;
  }

  function explain(target, chosen, nameMode = nomenclature.value) {
    return window.NameleculeMatchingChemistry.compare(explanations.get(target)?.facts, explanations.get(chosen)?.facts, nameMode);
  }

  function evidenceComplete(ids) {
    return ids.every(target => ids.every(chosen => chosen === target || explain(target, chosen, 'iupac')));
  }

  function element(tag, className, text = '') {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  }

  function shuffle(items, random) {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function makeDeck() {
    let value = seed;
    const random = () => {
      value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
      return value / 2 ** 32;
    };
    practiceShuffle = items => shuffle(items, random);
    practiceDeck = window.NameleculeMatchingTrios.deck([...catalog.keys()], practiceShuffle, random, lessonPractice?.added);
  }

  function exerciseFor(saved, position) {
    return Number.isSafeInteger(saved?.start) && saved.start >= 1 &&
      Number.isInteger(saved.limit) && saved.limit >= 1 && saved.limit <= 3 &&
      position >= saved.start && position < saved.start + saved.limit ? saved : {start:position,limit:1};
  }

  function finishedExercise() {
    return round >= exercise.start + exercise.limit - 1 || (historical && source !== liveSource);
  }

  function setNavigationBusy(busy) {
    const disabled = busy || !liveEntries;
    get('next').disabled = disabled;
    get('new').disabled = disabled;
  }

  function savePractice() {
    if (lessonSession || archiveViewing || archiveBlocked || !round) return;
    const current = {seed, round, targets: cards.map(card => card.id),
      names: Array.from(get('names').querySelectorAll('button'), button => button.dataset.id),
      ...lessonState()};
    if (!historical || historical.data.exercise) current.exercise = exercise;
    savedAt = Math.max(Date.now(), savedAt + 1);
    if (source && source === liveSource) practiceStore.write(source, {...current, attemptId:roundId, savedAt});
    if (!archive || archiveBlocked) return;
    if (!archiveRecord) {
      if (pendingCapture || !cards.every(card => card.state === 'ready')) return;
      const id = roundId;
      pendingCapture = id;
      captureRunning = true;
      setNavigationBusy(true);
      const captures = cards.map(card => card.frame.contentWindow.NameleculeHistoricalMoleculeView?.capture(card.id, catalog.get(card.id)));
      Promise.all(captures).then(async snapshots => ({snapshots, ...(await archive.prepare(snapshots))})).then(prepared => {
        if (id !== roundId) return;
        captureRunning = false;
        archiveRecord = prepared;
        savePractice();
      }).catch(() => {
        if (id !== roundId) return;
        captureRunning = false;
        setNavigationBusy(false);
        archiveNotice('Οι αρχικοί πόροι αυτού του γύρου δεν μπόρεσαν να αρχειοθετηθούν.');
      });
      return;
    }
    const record = archiveRecord;
    const data = {...current, kind: 'matching', evaluator, source, molecules: record.molecules,
      outcome: checked ? complete ? 'correct' : 'wrong' : 'draft'};
    const signature = JSON.stringify(data);
    if (record.signature === signature) return;
    record.signature = signature;
    writeRunning = true;
    setNavigationBusy(true);
    archive.save(archiveScope, roundId, data, record.resources, record, savedAt).then(() => {
      record.resources = undefined;
      if (archiveRecord === record && record.failed) archiveNotice('Ο γύρος αποθηκεύτηκε στο ιστορικό.');
      record.failed = false;
    }, error => {
      if (record.signature === signature) record.signature = null;
      record.failed = true;
      if (archiveRecord === record) archiveNotice('Δεν αποθηκεύτηκε η αλλαγή στο ιστορικό. ' + (error.conflict ?
        'Υπάρχει νεότερη εγγραφή από άλλη καρτέλα.' : error.temporary ? 'Η νεότερη κατάσταση διατηρείται προσωρινά στην ίδια καρτέλα.' :
          'Οι προηγούμενες εγγραφές διατηρήθηκαν.'));
    }).finally(() => {
      if (archiveRecord === record && (record.signature === signature || record.signature === null)) {
        writeRunning = false;
        setNavigationBusy(false);
      }
    });
  }

  function archiveNotice(text) {
    const status = get('historical-status');
    if (!status) return;
    status.hidden = !text;
    status.textContent = text;
  }
  function archiveOutcome(data) {
    return data.outcome === 'correct' ? 'Καταγεγραμμένο αποτέλεσμα: σωστά και τα τρία ζευγάρια.' :
      data.outcome === 'wrong' ? 'Καταγεγραμμένο αποτέλεσμα: η τελευταία υποβολή είχε λάθη.' : 'Καταγεγραμμένη ημιτελής προσπάθεια.';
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

  let lessonHeight = 0;
  let reportLessonHeight;
  let boardFrame;

  let layoutKey;
  const namePermutations = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];

  function measurementProbe(main, tag, className) {
    const probe = element(tag, className);
    probe.setAttribute('aria-hidden', 'true');
    probe.inert = true;
    main.append(probe);
    return probe;
  }

  function nameWidth(main, ids, modes) {
    const probe = measurementProbe(main, 'button', 'matching-name matching-name-probe');
    for (const nameMode of modes) {
      for (const id of ids) probe.append(element('span', 'matching-name-text', nameLabel(id, nameMode)));
    }
    const width = Math.ceil(probe.getBoundingClientRect().width);
    probe.remove();
    return width;
  }

  function feedbackMeasurement(main, ids, modes) {
    // Measure under the same styles as the visible explanations, including the rail's one-column grid.
    const region = feedbackRail.hidden ? main : feedbackRail;
    const probe = measurementProbe(region, 'div', 'matching-feedback matching-feedback-probe');
    for (const nameMode of modes) {
      for (const order of namePermutations) {
        probe.append(feedbackList(order.map(index => ids[index]), nameMode, true));
      }
    }
    return probe;
  }

  function measuredHeight(probe, width) {
    probe.style.inlineSize = width + 'px';
    return Math.ceil(Math.max(0, ...Array.from(probe.children, node => node.getBoundingClientRect().height)));
  }

  function availableHeight() {
    const ownHeight = Math.min(window.innerHeight, window.visualViewport?.height || window.innerHeight);
    return lessonSession && lessonHeight > 0 ? lessonHeight : ownHeight;
  }

  function distributeNameWidth(main, ids, modes) {
    const boardWidth = board.getBoundingClientRect().width;
    const structureWidth = get('structures').getBoundingClientRect().width;
    const currentNames = get('names').getBoundingClientRect().width;
    const currentGap = parseFloat(getComputedStyle(board).columnGap);
    const desired = nameWidth(main, ids, modes);
    const gap = desired > currentNames ? Math.min(currentGap, 20) : currentGap;
    const baseline = Math.min(boardWidth * .56, structureWidth);
    const capacity = Math.floor(boardWidth - baseline - gap);
    const width = Math.min(capacity, Math.max(Math.min(currentNames, 128), desired));
    if (width > 0) {
      board.style.setProperty('--matching-name-width', width + 'px');
      board.style.setProperty('--matching-measured-gap', gap + 'px');
      board.classList.add('matching-content-width');
    }
  }

  function updateBoardSize() {
    if (board.hidden) return;
    const available = availableHeight();
    const main = board.closest('main');
    const key = [main.clientWidth, window.innerWidth, Math.floor(available),
      document.fonts.status, ...cards.map(card => card.id)].join(':');
    if (layoutKey === key) {
      if (explainedCard && !reviewDialog.open) arrangeExplanation();
      drawConnectors();
      return;
    }
    layoutKey = key;
    const docked = main.clientWidth >= 868;
    const shallowPractice = docked && !lessonSession && window.innerWidth >= 1040 && available <= 705;
    const shallowLesson = docked && lessonSession && available <= 590;
    const compactBoard = shallowLesson || shallowPractice;
    const workbench = board.parentElement;
    const identity = document.querySelector('.matching-identity');
    const nameNote = get('name-note');
    const feedback = get('feedback');
    const actions = get('check').closest('.matching-actions');
    const focused = document.activeElement;
    main.classList.toggle('matching-analysis-docked', docked);
    main.classList.toggle('matching-shallow-practice', shallowPractice);
    main.classList.toggle('matching-shallow-lesson', shallowLesson);
    document.body.classList.toggle('matching-practice-heading', shallowPractice);
    if (shallowPractice && identity.parentElement === workbench) get('scope').before(identity);
    if (!shallowPractice && identity.parentElement !== workbench) get('instruction').before(identity);
    feedbackRail.hidden = !docked;
    if (docked && resultsHeading.parentElement !== feedbackRail) {
      feedbackRail.append(resultsHeading, feedback, explanationSlot);
    } else if (!docked && resultsHeading.parentElement === feedbackRail) {
      get('historical-status').before(resultsHeading, feedback, explanationSlot);
    }
    if (compactBoard && actions.parentElement !== feedbackRail) feedbackRail.prepend(actions);
    if (!compactBoard && actions.parentElement !== workbench) workbench.append(actions);
    if ((shallowPractice || shallowLesson) && nameNote.parentElement !== feedbackRail) explanationSlot.before(nameNote);
    if (!shallowPractice && !shallowLesson && nameNote.parentElement !== workbench) board.before(nameNote);
    if (focused && focused !== document.activeElement && (feedback.contains(focused) || actions.contains(focused)))
      focused.focus({preventScroll: true});
    main.style.setProperty('--matching-available-height', available + 'px');
    board.classList.remove('matching-content-width');
    describeMode();
    describeNaming();
    const ids = cards.map(card => card.id);
    const modes = commonAvailable(ids) ? ['iupac', 'common'] : ['iupac'];
    distributeNameWidth(main, ids, modes);

    if (docked) {
      if (compactBoard) feedback.style.minBlockSize = '';
      else {
        const probe = feedbackMeasurement(main, ids, modes);
        feedback.style.minBlockSize = measuredHeight(probe, feedbackRail.clientWidth) + 'px';
        probe.remove();
      }
      const rect = board.getBoundingClientRect();
      const heading = board.querySelector('h2').getBoundingClientRect().height;
      const gaps = parseFloat(getComputedStyle(board).rowGap) +
        2 * parseFloat(getComputedStyle(get('structures')).rowGap);
      const controls = actions.getBoundingClientRect().height;
      let trailingSpace = compactBoard ? 11 : controls + 22;
      if (shallowPractice) {
        const secondary = get('settings-secondary').getBoundingClientRect().height;
        const historical = get('historical-status').getBoundingClientRect().height;
        const padding = parseFloat(getComputedStyle(main).paddingBlockEnd) || 0;
        const boardMargin = parseFloat(getComputedStyle(board).marginBlockEnd) || 0;
        trailingSpace = Math.ceil(secondary + historical + padding + boardMargin) + 2;
      }
      const fixed = rect.top + window.scrollY + heading + gaps + trailingSpace;
      const minimum = shallowLesson ? 70 : lessonSession ? 98 : 112;
      const maximum = lessonSession ? 144 : 172;
      const rowHeight = Math.max(minimum, Math.min(maximum, Math.floor((available - fixed) / size)));
      board.style.setProperty('--matching-row-height', rowHeight + 'px');
    } else {
      board.style.removeProperty('--matching-row-height');
      feedback.style.minBlockSize = '';
    }

    if (explainedCard && !reviewDialog.open) arrangeExplanation();
    drawConnectors();
  }

  function scheduleBoardSize() {
    cancelAnimationFrame(boardFrame);
    boardFrame = requestAnimationFrame(updateBoardSize);
  }

  const boardResize = new ResizeObserver(scheduleBoardSize);
  boardResize.observe(board);
  boardResize.observe(document.querySelector('.matching-game'));
  window.addEventListener('resize', scheduleBoardSize);
  window.visualViewport?.addEventListener('resize', scheduleBoardSize);
  document.fonts.ready.then(scheduleBoardSize);

  function display() {
    const allReady = cards.length === size && cards.every(card => card.state === 'ready');
    const hasError = cards.some(card => card.state === 'error');
    const pairItems = [];
    for (const card of cards) {
      const active = selected?.card === card;
      card.root.toggleAttribute('data-active', active);
      card.pick.setAttribute('aria-pressed', String(active));
      card.pick.disabled = archiveBlocked || archiveViewing || complete || card.state !== 'ready';
      card.enlarge.disabled = card.state !== 'ready';
      const pair = pairs.get(card);
      markPairColor(card.root, active ? selected.color : pair?.color);
      if (pair) {
        const item = element('li', '', `Δομή ${card.letter} ↔ ${nameLabel(pair.nameId)}`);
        markPairColor(item, pair.color);
        pairItems.push(item);
      }
      const right = pair?.nameId === card.id;
      card.label.hidden = true;
      if (allReady && checked && pair) card.root.dataset.result = right ? 'right' : 'wrong';
      else delete card.root.dataset.result;
    }
    get('names').querySelectorAll('button').forEach(button => {
      const active = selected?.nameId === button.dataset.id;
      const card = findPairedCard(button.dataset.id);
      markPairColor(button, active ? selected.color : pairs.get(card)?.color);
      const label = nameLabel(button.dataset.id);
      button.firstElementChild.textContent = label;
      button.setAttribute('aria-label', label + (card ? ', ζευγάρι με τη δομή ' + card.letter : ''));
      button.disabled = archiveBlocked || archiveViewing || complete;
      button.setAttribute('aria-pressed', String(active));
    });
    const pairList = get('pairs');
    pairList.replaceChildren(...pairItems);
    pairList.hidden = pairItems.length === 0 || checked;
    get('check').disabled = archiveBlocked || archiveViewing || !evidenceReady || complete || !allReady || pairs.size !== size;
    get('reset').disabled = archiveBlocked || archiveViewing || complete || (!selected && !pairs.size);
    get('reset').hidden = !!lessonSession && complete;
    const recovery = archiveBlocked || archiveViewing || (historical && hasError) || !evidenceReady;
    get('next').hidden = !!lessonSession || !complete || recovery || finishedExercise();
    get('next').textContent = pendingDeal && nomenclature.value === 'common' ? 'Συνέχισε κατά IUPAC' : 'Επόμενος γύρος';
    get('new').hidden = !!lessonSession || (!recovery && (!complete || !finishedExercise()));
    get('change').hidden = !!lessonSession || (!recovery && !complete);
    get('return').hidden = !!lessonSession || !archiveViewing;
    setNavigationBusy(captureRunning || writeRunning);
    get('check').hidden = complete;
    board.closest('main').classList.add('matching-active');
    get('retry').hidden = !hasError;
    const correct = cards.filter(card => pairs.get(card)?.nameId === card.id).length;
    if (hasError) get('status').textContent = historical ? 'Μια αρχική απεικόνιση δεν ανακτήθηκε. Δοκίμασε άλλη αρχειοθετημένη προβολή.' :
      'Μια δομή δεν φορτώθηκε. Δοκίμασε ξανά ή άλλαξε προβολή.';
    else if (!allReady) get('status').textContent = 'Φορτώνονται οι δομές.';
    else if (!evidenceReady) get('status').textContent = 'Δεν επαληθεύτηκαν τα δεδομένα αυτής της τριάδας.';
    else if (archiveViewing) get('status').textContent = 'Προβολή παλιού γύρου.';
    else if (complete) get('status').textContent = lessonPractice?.feedback && hasPracticeExamples() ? lessonPractice.feedback : '';
    else if (selected?.card) get('status').textContent = 'Επίλεξε το όνομα για τη δομή που διάλεξες.';
    else if (selected?.nameId) get('status').textContent = `Επίλεξε τη δομή που αντιστοιχεί στο «${nameLabel(selected.nameId)}».`;
    else if (checked) get('status').textContent = 'Διόρθωσε όσα χρειάζονται.';
    else get('status').textContent = pairs.size === size ? 'Πάτησε «Έλεγχος».' : `Ζευγάρια ${pairs.size}/${size}. Επίλεξε μια δομή ή ένα όνομα.`;
    describeNaming();
    showRoundFeedback(correct);
    drawConnectors();
    savePractice();
  }

  function choose(card, nameId = null) {
    if (archiveBlocked || archiveViewing || complete || (card && card.state !== 'ready')) return;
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
    const pick = element('button', 'matching-pick', letter);
    const enlarge = element('button', 'matching-enlarge', '⊕');
    const label = element('span', 'matching-result');
    const badge = element('span', 'matching-card-letter', letter);
    badge.setAttribute('aria-hidden', 'true');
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
    root.append(viewport, pick, enlarge, label, badge);
    return card;
  }

  function setStage(card, state) {
    card.state = state;
    card.message.hidden = state === 'ready';
    card.message.textContent = state === 'error' ? 'Η προβολή δεν φορτώθηκε.' : 'Φόρτωση…';
    card.frame.style.visibility = state === 'ready' ? 'visible' : 'hidden';
    card.frame.tabIndex = card === reviewViewer && state === 'ready' ? 0 : -1;
    clearTimeout(card.timer);
    card.timedOut = false;
    if (state === 'loading') {
      card.timer = setTimeout(() => {
        setStage(card, 'error');
        card.timedOut = true;
        if (cards.includes(card)) display();
      }, 35000);
    }
  }

  function requestView(card) {
    if (!card.frame) return;
    ++card.request;
    if (card.frame) card.frame.dataset.matchingTicket = String(card.request);
    setStage(card, 'loading');
    card.frame.toggleAttribute('data-passive', mode.value !== '3d');
    if (!card.booted) return;
    const pinned = historical?.snapshots || archiveRecord?.snapshots;
    const original = pinned?.find(molecule => molecule.id === card.id);
    if (pinned && !original?.forms[mode.value === 'condensedZigZag' ? 'skeletal' : mode.value]) {
      setStage(card, 'error');
      return;
    }
    card.frame.contentWindow.postMessage({
      channel, type: 'show', ticket: card.request, id: card.id, mode: mode.value, historical: original, exactReplay: archiveViewing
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
    const viewer = lessonSession ? 'structure-matching-viewer.html?v=dfade447a6719c615b94bd28827192625caad218a5a9ea1e34ebfe78fa5f1ffb'
      : 'structure-matching-unified-viewer.html?v=1b691c6ed447748d570eebd0232c7a01f1dad3b9abb72db9af8edb0dfd1fa8a0';
    const url = new URL(viewer, document.baseURI);
    const boardViewer = cards.includes(card);
    if (boardViewer) url.searchParams.set('card', '1');
    if (card === reviewViewer) url.searchParams.set('review', '1');
    if (boardViewer || card === reviewViewer) {
      frame.addEventListener('load', () => frame.contentDocument?.addEventListener('keydown', dismissExplanation, true));
    }
    frame.src = url.href;
    card.viewport.prepend(frame);
  }

  function openPreview(card) {
    closeExplanation(false);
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

  function positionExplanation() {
    if (!explanationPanel.matches(':popover-open')) return;
    const rect = explanationSlot.getBoundingClientRect();
    explanationPanel.style.setProperty('--matching-explanation-left', rect.left + window.scrollX + 'px');
    explanationPanel.style.setProperty('--matching-explanation-top', rect.top + window.scrollY + 'px');
    explanationPanel.style.setProperty('--matching-explanation-width', rect.width + 'px');
  }

  function inlineExplanationFits() {
    if (feedbackRail.hidden) return false;
    const slot = explanationSlot.getBoundingClientRect();
    const visual = window.visualViewport;
    const height = Math.min(availableHeight(), window.innerHeight, visual?.height ?? Infinity);
    const width = Math.min(window.innerWidth, visual?.width ?? Infinity);
    const fullyVisible = node => {
      const rect = node.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && rect.left >= 0 && rect.right <= width &&
        rect.top >= 0 && rect.bottom <= height;
    };
    if (!fullyVisible(board) || !fullyVisible(get('feedback')) ||
        !fullyVisible(get('check').closest('.matching-actions')) ||
        !(slot.width > 0 && slot.left >= 0 && slot.right <= width && slot.top >= 0 && slot.top < height)) return false;
    const probe = measurementProbe(feedbackRail, 'div', 'matching-analysis-probe');
    const panel = explanationPanel.cloneNode(true);
    panel.removeAttribute('popover');
    panel.removeAttribute('id');
    panel.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
    probe.append(panel);
    const measured = measuredHeight(probe, slot.width);
    probe.remove();
    return measured > 0 && slot.top + measured + 4 <= height;
  }

  function openReview() {
    if (reviewDialog.open) return;
    if (explanationPanel.matches(':popover-open')) explanationPanel.hidePopover();
    const hostFrame = window.frameElement;
    const parentDialog = hostFrame?.closest('.nl-vp-dialog');
    const hostWindow = hostFrame?.ownerDocument.defaultView;
    reviewScroll = {x:window.scrollX, y:window.scrollY, width:window.innerWidth, height:availableHeight(),
      parentDialog, parentTop:parentDialog?.scrollTop, hostWindow, hostX:hostWindow?.scrollX, hostY:hostWindow?.scrollY};
    const viewport = get('review-view');
    reviewViewer = {id:explainedCard.id, letter:explainedCard.letter, viewport, message:viewport.querySelector('p'), request:0};
    viewport.style.removeProperty('--matching-review-height');
    reviewDialog.showModal();
    get('review-close').focus({preventScroll: true});
    mountFrame(reviewViewer);
  }

  function arrangeExplanation() {
    if (reviewDialog.open) return;
    if (!inlineExplanationFits()) {
      openReview();
      return;
    }
    if (!explanationPanel.matches(':popover-open')) explanationPanel.showPopover();
    positionExplanation();
  }

  function analysisSections(id, chosen, nameMode) {
    const difference = explain(id, chosen, nameMode);
    if (!difference) return [];
    const sections = [...difference.sections];
    if (difference.key === 'ether-alkyne' && !difference.detail) {
      sections.push({key:'hint', text:'Έλεγξε αν στη δομή υπάρχει τριπλός δεσμός μεταξύ ατόμων C ή ένα άτομο O που συνδέεται με απλούς δεσμούς με δύο άτομα C.'});
    }
    return sections;
  }

  function renderAnalysis(container, sections) {
    const byTopic = new Map();
    for (const {key, text} of sections) {
      const topic = analysisTopic(key);
      if (!topic || !text) continue;
      if (!byTopic.has(topic)) byTopic.set(topic, []);
      byTopic.get(topic).push(element('p', 'matching-analysis-paragraph', text));
    }
    container.replaceChildren(...Array.from(byTopic, ([topic, paragraphs]) => {
      const section = element('section', 'matching-analysis-section');
      section.append(element('h3', '', topic), ...paragraphs);
      return section;
    }));
  }

  function updateExplanation() {
    const boardCard = explainedCard;
    const chosen = pairs.get(boardCard)?.nameId;
    if (!chosen || chosen === boardCard.id || !checked) { closeExplanation(false); return false; }
    const sections = analysisSections(boardCard.id, chosen, nomenclature.value);
    if (!sections.length) { closeExplanation(false); return false; }
    const title = 'Αναλυτική εξήγηση για τη δομή ' + boardCard.letter;
    const selection = 'Επέλεξες «' + nameLabel(chosen) + '».';
    get('explanation-title').textContent = title;
    get('explanation-chosen').textContent = selection;
    get('review-title').textContent = title;
    get('review-chosen').textContent = selection + ' Η αντιστοίχιση είναι λανθασμένη.';
    renderAnalysis(get('explanation-text'), sections);
    renderAnalysis(get('review-text'), sections);
    return true;
  }

  function openExplanation(card) {
    explainedCard = card;
    if (!updateExplanation()) return;
    arrangeExplanation();
    if (!reviewDialog.open) get('explanation-close').focus({preventScroll: true});
  }

  function closeExplanation(restoreFocus) {
    if (!explainedCard) return;
    const {letter} = explainedCard;
    explainedCard = null;
    if (reviewDialog.open) reviewDialog.close();
    clearTimeout(reviewViewer?.timer);
    reviewViewer?.frame?.remove();
    reviewViewer = null;
    if (explanationPanel.matches(':popover-open')) explanationPanel.hidePopover();
    const scroll = reviewScroll;
    reviewScroll = null;
    if (restoreFocus) {
      const trigger = get('feedback').querySelector('.matching-explanation-trigger[data-letter="' + letter + '"]');
      const target = trigger || get('feedback');
      const sameBounds = scroll?.width === window.innerWidth && scroll.height === availableHeight();
      target.focus({preventScroll: Boolean(sameBounds) || !scroll});
      if (sameBounds) {
        if (scroll.parentDialog?.isConnected) scroll.parentDialog.scrollTop = scroll.parentTop;
        scroll.hostWindow?.scrollTo({left:scroll.hostX, top:scroll.hostY, behavior:'instant'});
        window.scrollTo({left:scroll.x, top:scroll.y, behavior:'instant'});
      }
    }
  }

  get('explanation-close').addEventListener('click', () => closeExplanation(true));
  get('review-close').addEventListener('click', () => closeExplanation(true));
  reviewDialog.addEventListener('keydown', event => {
    if (event.key === 'Tab' && event.target === get('review-close') && reviewViewer?.state !== 'ready') {
      event.preventDefault();
    }
  });
  reviewDialog.addEventListener('cancel', event => {
    event.preventDefault();
    closeExplanation(true);
  });
  function dismissExplanation(event) {
    if (event.key === 'Escape' && explainedCard) {
      event.preventDefault();
      event.stopImmediatePropagation();
      closeExplanation(true);
    }
  }
  document.addEventListener('keydown', dismissExplanation, true);

  function makeName(id) {
    const button = element('button', 'matching-name');
    button.type = 'button';
    button.dataset.id = id;
    button.append(element('span', 'matching-name-text', nameLabel(id)));
    button.addEventListener('click', () => choose(null, id));
    return button;
  }

  function showBoard(targets, names, initial, attemptId) {
    pendingDeal = null;
    closeExplanation(false);
    layoutKey = null;
    setNameMode(initial?.nameMode ?? nomenclature.value, targets);
    pairs.clear();
    selected = null;
    checked = initial?.checked === true;
    complete = initial?.solved === true;
    if (!lessonSession && !historical) {
      roundId = attemptId || crypto.randomUUID();
      if (!attemptId) savedAt = 0;
      archiveRecord = null;
      pendingCapture = null;
      captureRunning = false;
      writeRunning = false;
    }
    evidenceReady = evidenceComplete(targets);
    get('round').textContent = lessonSession ? '' : 'Γύρος ' + (++round - exercise.start + 1) + ' από ' + exercise.limit;
    get('names').replaceChildren(...names.map(makeName));
    cards.forEach((card, index) => {
      card.id = targets[index];
      if (card.frame && card.state !== 'error') requestView(card);
      else mountFrame(card);
    });
    initial?.pairs.forEach(([id, nameId], index) => {
      pairs.set(cards.find(card => card.id === id), {nameId, color: pairColors[index]});
    });
    describeMode();
    board.hidden = false;
    scheduleBoardSize();
    display();
  }

  function deal() {
    const targets = practiceDeck.next();
    let names;
    do {
      names = practiceShuffle(targets);
    } while (names.every((id, index) => id === targets[index]));
    return {targets, names};
  }

  function newRound() {
    if (historical || archiveBlocked) {
      if (!liveEntries) return;
      const keepDeck = historical?.data.source === liveSource && Number.isInteger(seed);
      historical = null;
      archiveBlocked = false;
      archiveNotice('');
      useLive();
      if (!keepDeck) seed = crypto.getRandomValues(new Uint32Array(1))[0];
      makeDeck();
      if (keepDeck) for (let i = 0; i < round; i++) deal();
    }
    const next = pendingDeal || deal();
    if (!pendingDeal && nomenclature.value === 'common' && !commonAvailable(next.targets)) {
      pendingDeal = next;
      display();
      return false;
    }
    showBoard(next.targets, next.names);
    return true;
  }

  function newExercise() {
    if (!liveEntries) return;
    window.history.replaceState(null, '', activePracticeUrl());
    historical = null;
    archiveBlocked = false;
    archiveViewing = false;
    archiveNotice('');
    useLive();
    seed = crypto.getRandomValues(new Uint32Array(1))[0];
    makeDeck();
    round = 0;
    exercise = {start: 1, limit: Math.min(3, practiceDeck.count)};
    pendingDeal = null;
    nomenclature.value = initialNameMode;
    ensureCards();
    newRound();
  }

  function restorePractice(previous) {
    if (!previous || !Number.isSafeInteger(previous.round) || previous.round < 1 || previous.round > 1000000 ||
        !Number.isInteger(previous.seed) || previous.seed < 0 || previous.seed > 0xffffffff ||
        !Array.isArray(previous.targets) || !Array.isArray(previous.names) ||
        !Array.isArray(previous.pairs) || previous.pairs.length > size ||
        !Array.from(mode.options, option => option.value).includes(previous.mode) ||
        typeof previous.checked !== 'boolean') return null;
    seed = previous.seed;
    makeDeck();
    let board;
    for (let i = 0; i < previous.round; i++) board = deal();
    const sameOrder = (a, b) => a.length === b.length && a.every((id, index) => id === b[index]);
    if (!sameOrder(previous.targets, board.targets) || !sameOrder(previous.names, board.names) ||
        !previous.pairs.every(pair => Array.isArray(pair) && pair.length === 2 && pair.every(id => board.targets.includes(id))) ||
        new Set(previous.pairs.map(pair => pair[0])).size !== previous.pairs.length ||
        new Set(previous.pairs.map(pair => pair[1])).size !== previous.pairs.length ||
        (previous.checked && previous.pairs.length !== size)) return null;
    round = previous.round - 1;
    exercise = exerciseFor(previous.exercise, previous.round);
    mode.value = previous.mode;
    const solved = previous.checked && previous.pairs.every(([left, right]) => left === right);
    return {...board, pairs: previous.pairs, checked: previous.checked, solved, nameMode: previous.nameMode || 'iupac'};
  }

  window.addEventListener('message', event => {
    if (event.origin !== location.origin || event.data?.channel !== channel) return;
    const card = [...cards, preview, reviewViewer].find(candidate => candidate?.frame?.contentWindow === event.source);
    if (!card) return;
    const message = event.data;
    if (message.type === 'review-height') {
      if (card === reviewViewer && message.ticket === card.request &&
          Number.isFinite(message.height) && message.height >= 80 && message.height <= 400) {
        card.viewport.style.setProperty('--matching-review-height', Math.ceil(message.height) + 'px');
      }
      return;
    }
    if (message.type === 'jsme-load-error') {
      if (card.state !== 'loading' || card.booted) return;
      if (card.retriedBoot) setStage(card, 'error');
      else mountFrame(card, true);
      if (cards.includes(card)) display();
      return;
    }
    if (message.type === 'ready') {
      if (card.booted) return;
      card.booted = true;
      if (card.state === 'loading' || card.timedOut) {
        requestView(card);
        if (cards.includes(card)) display();
      }
      return;
    }
    const recovering = card.timedOut && message.type === 'shown';
    if (message.ticket !== card.request || (card.state !== 'loading' && !recovering)) return;
    if (message.type === 'shown' && message.id === card.id && message.mode === mode.value &&
        message.name?.normalize('NFC') === catalog.get(card.id)) {
      setStage(card, 'ready');
    } else {
      setStage(card, 'error');
    }
    if (cards.includes(card)) {
      display();
      if (reportLessonHeight && cards.every(item => item.state === 'ready')) {
        requestAnimationFrame(reportLessonHeight);
      }
    }
  });

  function hasPracticeExamples() {
    return lessonPractice.added.every(id => cards.some(card => card.id === id));
  }
  function describeMode() {
    get('board').dataset.mode = mode.value;
    get('instruction').textContent = lessonPractice?.observe && hasPracticeExamples() ? lessonPractice.observe : mode.value === '3d'
      ? 'Σύρε τα μοντέλα για περιστροφή. Έπειτα διάλεξε δομή ή όνομα.'
      : 'Αντιστοίχισε κάθε δομή στο όνομά της. Ξεκίνα από όποια στήλη θέλεις.';
  }
  mode.addEventListener('change', () => {
    describeMode();
    for (const card of cards) requestView(card);
    if (cards.length) display();
    sendLesson('state', {state: lessonState()});
  });
  nomenclature.addEventListener('change', () => {
    setNameMode(nomenclature.value, cards.map(card => card.id));
    display();
    sendLesson('naming', {nameMode: nomenclature.value});
  });
  get('reset').addEventListener('click', () => {
    pairs.clear();
    checked = false;
    selected = null;
    display();
    sendLesson('state', {state: lessonState()});
  });
  get('check').addEventListener('click', () => {
    if (get('check').disabled) return;
    checked = true;
    selected = null;
    complete = cards.every(card => pairs.get(card)?.nameId === card.id);
    display();
    sendLesson('state', {state: lessonState()});
    get('feedback').focus({preventScroll: true});
  });
  get('next').addEventListener('click', () => {
    if (newRound()) mode.focus({preventScroll: true});
  });
  get('new').addEventListener('click', () => {
    newExercise();
    mode.focus({preventScroll: true});
  });
  get('retry').addEventListener('click', () => {
    if (!cards.length) {
      // Η κοινή απογραφή κρατά τα αποτελέσματα ελέγχου πόρων για τη διάρκεια της σελίδας.
      if (lessonPractice) location.reload();
      else start();
      return;
    }
    for (const card of cards) if (card.state === 'error') mountFrame(card);
    display();
  });

  function ensureCards() {
    if (cards.length) return;
    cards.push(...letters.map(createCard));
    get('structures').append(...cards.map(card => card.root));
  }
  function libraryExplanation(entry) {
    return {facts: window.NameleculeMatchingChemistry.fromGraph(entry.graph, entry.chain, entry.classification)};
  }
  function useLive() {
    catalog.clear();
    explanations.clear();
    liveEntries.forEach(entry => {
      catalog.set(entry.id, entry.name.trim().normalize('NFC'));
      explanations.set(entry.id, libraryExplanation(entry));
    });
    source = liveSource;
  }
  async function resumeArchive(id, knownRecord) {
    const previous = roundId;
    const record = knownRecord ?? await archive.read(archiveScope, id);
    if (!record || previous !== roundId) return false;
    archiveViewing = Boolean(id);
    const {data} = record;
    const ids = record.snapshots?.map(molecule => molecule.id);
    const usable = data?.kind === 'matching' && data.evaluator === evaluator && ids?.length === size &&
      new Set(ids).size === size && [data.targets, data.names].every(order => Array.isArray(order) &&
        new Set(order).size === size && order.every(key => ids.includes(key))) && Array.isArray(data.pairs) &&
      data.pairs.every(pair => Array.isArray(pair) && pair.length === 2 && pair.every(key => ids.includes(key))) &&
      Number.isSafeInteger(data.round) && data.round >= 1 && data.round <= 1000000 &&
      Array.from(mode.options).some(option => option.value === data.mode);
    if (!usable) {
      archiveBlocked = true;
      historical = null; archiveRecord = null; roundId = null; pendingCapture = null;
      captureRunning = false; writeRunning = false; selected = null; complete = false; checked = false;
      pairs.clear(); board.hidden = true;
      cards.forEach(card => { clearTimeout(card.timer); card.frame?.remove(); card.frame = null; card.state = 'error'; });
      archiveNotice(record.invalid ? 'Η εγγραφή ιστορικού δεν επαληθεύτηκε. Η βαθμολόγηση έχει ανασταλεί.' :
        archiveOutcome(data || {}) + ' Ο αρχικός γύρος δεν μπορεί να αναπαραχθεί.');
      get('new').hidden = false;
      get('change').hidden = false;
      get('return').hidden = !archiveViewing;
      setNavigationBusy(false);
      get('check').disabled = true;
      return true;
    }
    archiveBlocked = !Array.from(mode.options).some(option => record.snapshots.every(molecule =>
      molecule.forms[option.value === 'condensedZigZag' ? 'skeletal' : option.value]));
    historical = record;
    archiveRecord = {molecules: data.molecules, version: record.version};
    roundId = record.id;
    savedAt = Number.isFinite(record.updated) ? record.updated : 0;
    pendingCapture = null;
    captureRunning = false;
    writeRunning = false;
    source = data.source;
    seed = data.seed;
    round = data.round - 1;
    exercise = exerciseFor(data.exercise, data.round);
    mode.value = data.mode;
    catalog.clear();
    explanations.clear();
    record.snapshots.forEach(molecule => {
      catalog.set(molecule.id, molecule.name);
      const current = libraryEntries.find(entry => entry.id === molecule.id && entry.name?.normalize('NFC') === molecule.name &&
        entry.mol === molecule.forms.expanded);
      if (current) explanations.set(molecule.id, libraryExplanation(current));
    });
    if (!evidenceComplete(ids)) archiveViewing = true;
    ensureCards();
    archiveNotice(archiveOutcome(data) + (archiveViewing ? ' Προβάλλονται οι αποθηκευμένες αναπαραστάσεις.' : ' Η προσπάθεια ανακτήθηκε.'));
    showBoard(data.targets, data.names, {...data, nameMode: data.nameMode || 'iupac', solved: data.outcome === 'correct'});
    return true;
  }

  function settingsLink(families, level, nameMode, setup = false) {
    const url = new URL(location.pathname, location.origin);
    if (families) url.searchParams.set('families', families);
    if (level) url.searchParams.set('level', level);
    if (nameMode === 'common') url.searchParams.set('naming', 'common');
    if (setup) url.searchParams.set('setup', '1');
    return url;
  }

  function activePracticeUrl() {
    const url = new URL(location.href);
    for (const key of ['attempt','setup','fresh']) url.searchParams.delete(key);
    return url;
  }

  function lastPractice() {
    try {
      const saved = JSON.parse(localStorage.getItem('namelecule-matching:last-practice'));
      const url = new URL(saved.url, location.origin);
      return url.origin === location.origin && url.pathname === location.pathname && Array.isArray(saved.families) &&
        /^matching:[\w,:-]+$/.test(saved.scope)
        ? {...saved, url:url.href} : null;
    } catch (_) { return null; }
  }

  function unfinished(data) {
    if (!data || !Number.isSafeInteger(data.round) || data.round < 1) return false;
    const limits = exerciseFor(data.exercise, data.round);
    const solved = data.outcome ? data.outcome === 'correct' : data.checked && Array.isArray(data.pairs) &&
      data.pairs.length === size && data.pairs.every(([target, name]) => target === name);
    return !solved || data.round < limits.start + limits.limit - 1;
  }

  async function offerResume(selectionSource) {
    const pending = selectionSource && practiceStore.read(selectionSource);
    let available = unfinished(pending);
    if (!pending && archive) {
      try { available = unfinished((await archive.read(archiveScope))?.data); }
      catch (_) { archiveNotice('Η αποθήκη ιστορικού δεν είναι διαθέσιμη.'); }
    }
    if (available) {
      const resume = element('a', '', 'Συνέχισε την προσπάθεια');
      resume.href = remembered?.url || settingsLink(familyQuery || 'all', levelQuery, initialNameMode);
      get('settings-secondary').prepend(resume);
    }
  }

  async function recoverPractice(pending) {
    let record;
    const attemptId = /^[a-f0-9-]{36}$/.test(pending?.attemptId || '') ? pending.attemptId : null;
    if (archive) {
      try {
        if (attemptId) record = await archive.read(archiveScope, attemptId);
        if (!record) record = await archive.read(archiveScope);
      }
      catch (_) { archiveNotice('Η αποθήκη ιστορικού δεν είναι διαθέσιμη.'); }
    }
    useLive();
    const restored = restorePractice(pending);
    const sameRound = attemptId && record?.id === attemptId && record.data?.source === source &&
      JSON.stringify(record.data.targets) === JSON.stringify(pending.targets) &&
      JSON.stringify(record.data.names) === JSON.stringify(pending.names);
    // The local tab can have a newer state than the last committed IndexedDB write.
    if (restored && sameRound && pending.savedAt > record.updated &&
        (record.data.checked !== restored.checked || record.data.mode !== pending.mode || (record.data.nameMode || 'iupac') !== restored.nameMode ||
        JSON.stringify(record.data.pairs) !== JSON.stringify(restored.pairs))) {
      const outcome = restored.checked ? (restored.solved ? 'correct' : 'wrong') : 'draft';
      const data = {...record.data, pairs:restored.pairs, checked:restored.checked, mode:pending.mode, nameMode:restored.nameMode, outcome};
      return resumeArchive(undefined, {...record,data});
    }
    if (restored && (!record || attemptId && !sameRound)) {
      ensureCards();
      savedAt = Number.isFinite(pending.savedAt) ? pending.savedAt : 0;
      showBoard(restored.targets, restored.names, restored, attemptId);
      return true;
    }
    return Boolean(record && await resumeArchive(undefined,record));
  }

  function mountSettings(selection, selected) {
    const settings = get('settings');
    settings.hidden = false;
    get('instruction').textContent = 'Διάλεξε οικογένειες, δυσκολία και ονοματολογία.';
    get('difficulty').value = levelQuery || '';
    get('practice-name-mode').value = initialNameMode;
    const boxes = [...selection.counts.keys()]
      .sort((a,b) => NameleculeMatchingChemistry.families[a].localeCompare(NameleculeMatchingChemistry.families[b], 'el'))
      .map(key => {
        const label = element('label', '');
        const box = element('input', '');
        box.type = 'checkbox'; box.value = key; box.checked = selected.has(key);
        label.append(box, NameleculeMatchingChemistry.families[key]);
        return {box,label};
      });
    get('families').replaceChildren(...boxes.map(item => item.label));
    const families = () => new Set(boxes.filter(item => item.box.checked).map(item => item.box.value));
    function update() {
      const chosen = families();
      const level = Number(get('difficulty').value);
      const common = get('practice-name-mode').value === 'common';
      const candidates = selection.candidates(chosen, level, common ? 'common' : 'iupac');
      const count = candidates.length;
      get('all-levels').hidden = Boolean(level);
      get('all').checked = chosen.size === boxes.length;
      get('all').indeterminate = chosen.size > 0 && !get('all').checked;
      const shortage = count >= size ? '' : common
        ? ' Χρειάζονται τουλάχιστον τρία μόρια με επαληθευμένες και διακριτές κοινές ονομασίες στις ρυθμίσεις σου.'
        : level ? ' Σε αυτό το επίπεδο, διάλεξε οικογένειες που δίνουν τουλάχιστον τρία μόρια ή άλλαξε δυσκολία.'
          : ' Διάλεξε οικογένειες με τουλάχιστον τρία μόρια.';
      const covered = [...new Set(candidates.map(entry => NameleculeMatchingChemistry.families[entry.classification.seriesKey]))];
      const coverage = common && covered.length ? ' Κοινές ονομασίες στη βιβλιοθήκη για ' +
        covered.map(family => family.toLocaleLowerCase('el')).join(', ') + '.' : '';
      get('eligible').textContent = 'Επιλέξιμα μόρια: ' + count + '.' + coverage + shortage;
      get('start').disabled = count < size;
    }
    settings.onchange = event => {
      if (event.target === get('all')) boxes.forEach(item => { item.box.checked = get('all').checked; });
      update();
    };
    settings.onsubmit = event => {
      event.preventDefault();
      if (get('start').disabled) return;
      const chosen = families();
      const url = settingsLink(chosen.size === boxes.length ? 'all' : [...chosen].sort().join(','), get('difficulty').value, get('practice-name-mode').value);
      url.searchParams.set('fresh', '1');
      location.assign(url);
    };
    update();
  }

  async function start() {
    get('retry').hidden = true;
    try {
      const {eligible} = window.NameleculeMatchingTrios;
      const rows = await window.NameleculeUnifiedLibrary.ready();
      libraryEntries = eligible(rows, null);
      const selection = namesByMode.index(libraryEntries);
      commonIds = namesByMode.distinctCommonNames(libraryEntries);
      const selected = new Set(familyQuery === 'all' ? selection.counts.keys() : familyKeys.filter(key => selection.counts.has(key)));
      const unknownSelection = familyKeys.some(key => !selection.counts.has(key)) || (parameters.has('level') && !levelQuery);
      const filtered = selection.candidates(selected, levelQuery, initialNameMode);
      get('change').href = settingsLink(familyQuery, levelQuery, initialNameMode, true);
      get('return').href = activePracticeUrl();
      if (!fixedPractice && (!familyQuery || unknownSelection || parameters.has('setup') || filtered.length < size)) {
        if (archive && requestedAttempt) {
          try { if (await resumeArchive(requestedAttempt)) return; }
          catch (_) { /* Η αποτυχία της συγκεκριμένης εγγραφής εμφανίζεται παρακάτω. */ }
          archiveNotice('Η επιλεγμένη εγγραφή δεν είναι διαθέσιμη.');
        }
        mountSettings(selection, selected);
        const sourceAtSetup = remembered?.source || (filtered.length >= size &&
          await window.NameleculeViewGamesProgress.identity(filtered));
        await offerResume(sourceAtSetup);
        return;
      }
      const pool = lessonPractice ? window.NameleculeMatchingPractice.pool(lessonPractice) : null;
      const entries = fixedPractice ? eligible(rows, practiceLevel, pool) : filtered;
      if (entries.length < size) throw new Error('Δεν υπάρχουν τρία μόρια για νέα αντιστοίχιση.');
      if (pool && entries.length !== pool.length) throw new Error('Δεν επαληθεύτηκαν όλες οι αναπαραστάσεις της στάσης.');
      liveSource = await window.NameleculeViewGamesProgress.identity(entries);
      liveEntries = entries;
      const selectionForChange = familyQuery || [...new Set(entries.map(row => row.classification.seriesKey))].sort().join(',');
      get('change').href = settingsLink(selectionForChange, levelQuery, initialNameMode, true);
      get('return').href = activePracticeUrl();
      if (!requestedAttempt) {
        const preferences = fixedPractice ? [...new Set(entries.map(row => row.classification.seriesKey))] : [...selected];
        try { localStorage.setItem('namelecule-matching:last-practice', JSON.stringify({scope:archiveScope,
          url:activePracticeUrl().href, source:liveSource, families:preferences, level:levelQuery, nameMode:initialNameMode})); }
        catch (_) { /* Η αποθήκευση της εξάσκησης παραμένει ανεξάρτητη. */ }
      }
      const familyCaption = lessonPractice ? lessonPractice.label : practiceLevel ? 'Αλκάνια' : familyQuery === 'all'
        ? 'Όλες οι οικογένειες' : familyKeys.length === 1 ? NameleculeMatchingChemistry.families[familyKeys[0]] : familyKeys.length + ' οικογένειες';
      const difficultyCaption = levelQuery ? 'Επίπεδο ' + levelQuery : 'Όλες οι δυσκολίες';
      const coverageCaption = initialNameMode === 'common'
        ? [...new Set(entries.map(entry => NameleculeMatchingChemistry.families[entry.classification.seriesKey]))].join(', ') + ' — ' : '';
      get('scope').textContent = (coverageCaption || familyCaption + ' — ') + difficultyCaption + ' — ' + entries.length + ' μόρια';
      if (parameters.has('fresh')) {
        const url = new URL(location.href);
        url.searchParams.delete('fresh');
        window.history.replaceState(null, '', url);
        newExercise();
        return;
      }
      if (requestedAttempt) {
        if (archive) {
          try { if (await resumeArchive(requestedAttempt)) return; }
          catch (_) { /* Η αποτυχία της συγκεκριμένης εγγραφής εμφανίζεται παρακάτω. */ }
        }
        archiveNotice('Η επιλεγμένη εγγραφή δεν είναι διαθέσιμη.');
        get('new').hidden = false;
        get('change').hidden = false;
        get('return').hidden = false;
        return;
      }
      if (await recoverPractice(practiceStore.read(liveSource))) return;
      const older = practiceStore.older(liveSource);
      if (older.length) {
        const completed = older.some(attempt => attempt.checked && attempt.pairs?.length === size &&
          attempt.pairs.every(pair => Array.isArray(pair) && pair[0] === pair[1]));
        archiveNotice((completed ? 'Υπάρχει παλιότερη ολοκληρωμένη αντιστοίχιση. ' : 'Βρέθηκε παλιότερη εγγραφή. ') +
          'Η παλιά εγγραφή διατηρήθηκε στο ιστορικό.');
      }
      newExercise();
    } catch (error) {
      if (archive && (requestedAttempt || familyQuery || fixedPractice)) {
        get('return').href = activePracticeUrl();
        try { if (await resumeArchive(requestedAttempt || undefined)) return; }
        catch (_) { /* Το υπάρχον αρχείο παραμένει αποθηκευμένο. */ }
      }
      get('status').textContent = requestedAttempt ? 'Η επιλεγμένη εγγραφή δεν είναι διαθέσιμη.' : 'Δεν φορτώθηκαν τα δεδομένα του παιχνιδιού.';
      get('retry').hidden = false;
    }
  }

  if (archive) {
    archive.history(archiveScope, get('settings-secondary'), id => {
      const url = get('settings').hidden ? activePracticeUrl() :
        remembered ? new URL(remembered.url) : settingsLink(familyQuery || 'all', levelQuery, initialNameMode);
      url.searchParams.set('attempt', id);
      location.assign(url);
    }, {title:'Ιστορικό εξάσκησης', label(row) {
      if (!Number.isSafeInteger(row.round) || row.round < 1) return 'Μη επαληθεύσιμη εγγραφή';
      const current = exerciseFor(row.exercise,row.round);
      const label = row.exercise ? 'Γύρος ' + (row.round - current.start + 1) + ' από ' + current.limit : 'Γύρος ' + row.round;
      return label + ' — ' + (row.outcome === 'correct' ? 'Ολοκληρώθηκε' : row.outcome === 'wrong' ? 'Χρειάζεται διόρθωση' : 'Σε εξέλιξη');
    }});
  }
  if (lessonSession) {
    document.body.classList.add('matching-lesson');
    window.addEventListener('message', event => {
      if (event.source !== window.parent || event.origin !== location.origin) return;
      const data = event.data;
      if (data?.channel !== lessonChannel || data.session !== lessonSession) return;
      if ((data.type === 'load' || data.type === 'viewport') &&
          Number.isFinite(data.availableHeight) && data.availableHeight >= 80 && data.availableHeight <= 8000) {
        lessonHeight = data.availableHeight;
        scheduleBoardSize();
      }
      if (data.type !== 'load' || cards.length) return;
      const {board, initial} = data;
      etherNamingLesson = data.etherNamingLesson === true;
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
    const main = board.closest('main');
    reportLessonHeight = () => {
      const height = main.getBoundingClientRect().height;
      if (!main.classList.contains('matching-shallow-lesson')) {
        sendLesson('resize', {height});
        return;
      }
      const visibleContent = [document.querySelector('.matching-identity'), get('instruction'),
        get('mode').closest('.matching-toolbar'), board, get('check').closest('.matching-actions'), resultsHeading, get('feedback')]
        .map(node => node.getBoundingClientRect());
      sendLesson('resize', {height, content: {
        top: Math.min(...visibleContent.map(rect => rect.top)),
        bottom: Math.max(...visibleContent.map(rect => rect.bottom))
      }});
    };
    new ResizeObserver(reportLessonHeight).observe(main);
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !get('preview').open) sendLesson('exit');
    });
    sendLesson('ready');
  } else start();
})();

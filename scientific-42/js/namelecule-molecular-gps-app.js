/* Standalone practice shell for the verified Molecular GPS lesson renderer. */
(function (global) {
  "use strict";
  const SOURCE = "other-alcohols";
  const CATEGORY_NAMES = Object.freeze({
    enriched: "Αλκάνια",
    "alkenes-pilot-v1": "Αλκένια",
    "alkynes-completion-v1": "Αλκίνια",
    "alkadienes-completion-v1": "Αλκαδιένια",
    "enynes-completion-v1": "Αλκενίνια",
    monoalcohols: "Κορεσμένες μονοσθενείς αλκοόλες",
    "other-alcohols": "Ακόρεστες ή πολυσθενείς αλκοόλες",
    "saturated-monoaldehyde-completion-v1": "Κορεσμένες μονοσθενείς αλδεΰδες",
    "other-aldehyde-completion-v1": "Διαλδεΰδες και ακόρεστες μονοαλδεΰδες",
    "saturated-monoketone-completion-v1": "Κορεσμένες μονοσθενείς κετόνες",
    "other-ketone-completion-v1": "Ακόρεστες κετόνες",
    "saturated-monocarboxylic-acid-completion-v1": "Κορεσμένα μονοκαρβοξυλικά οξέα",
    "other-carboxylic-acid-completion-v1": "Άλλα καρβοξυλικά οξέα"
  });
  const FAMILY_DISPLAY = Object.freeze({
    hydrocarbon: ["Υδρογονάνθρακες"],
    alcohol: ["Αλκοόλες", "–OH"],
    aldehyde: ["Αλδεΰδες", "–CHO"],
    ketone: ["Κετόνες", "–C(=O)–"],
    carboxylicAcid: ["Καρβοξυλικά οξέα", "–COOH"],
  });
  const FAMILY_SOURCES = Object.freeze({
    hydrocarbon: ["enriched", "alkenes-pilot-v1", "alkynes-completion-v1", "alkadienes-completion-v1", "enynes-completion-v1"],
    alcohol: ["monoalcohols", "other-alcohols"],
    aldehyde: ["saturated-monoaldehyde-completion-v1", "other-aldehyde-completion-v1"],
    ketone: ["saturated-monoketone-completion-v1", "other-ketone-completion-v1"],
    carboxylicAcid: ["saturated-monocarboxylic-acid-completion-v1", "other-carboxylic-acid-completion-v1"]
  });
  const HYDROCARBON_SYMBOLS = Object.freeze({
    enriched: "C–C",
    "alkenes-pilot-v1": "C=C",
    "alkynes-completion-v1": "C≡C",
    "alkadienes-completion-v1": "C=C · C=C",
    "enynes-completion-v1": "C=C · C≡C"
  });
  const TITLES = Object.freeze({
    family: "Κατηγορία οργανικών ενώσεων",
    section: "Υποκατηγορία",
    level: "Επίπεδο δυσκολίας"
  });
  const DIFFICULTIES = ["Βασικό", "Ενδιάμεσο", "Προχωρημένο"];
  const STORAGE_KEY = "namelecule-molecular-gps-standalone-v1";
  const picker = global.document.getElementById("gps-picker");
  const practice = global.document.getElementById("gps-practice");
  const cards = global.document.getElementById("gps-cards");
  const heading = global.document.getElementById("gps-stage-title");
  const symbolNote = global.document.getElementById("gps-symbol-note");
  const introduction = global.document.getElementById("gps-introduction");
  const stagePath = global.document.getElementById("gps-stage-path");
  const previous = global.document.getElementById("gps-previous-stage");
  const skip = global.document.getElementById("gps-skip");
  const gameHost = global.document.getElementById("gps-game-host");
  const status = global.document.getElementById("gps-status");
  const retry = global.document.getElementById("gps-retry");
  const back = global.document.getElementById("gps-back-to-levels");
  const practiceLevel = global.document.getElementById("gps-practice-level");
  const reload = global.document.getElementById("gps-reload");
  const levelNote = global.document.getElementById("gps-level-note");
  const ALL = "all";
  let current = null, loadController = null, categoriesLoading = false, reloadRequired = false;
  let families = [], selectedFamily = null, selectedGroup = null, selectedLevel = null;
  let extensionReady = false;
  const pendingStarts = new Map();
  const extensionPending = "Οι αρχικές τριάδες είναι διαθέσιμες. Η φόρτωση των πρόσθετων μορίων εκκρεμεί.";

  function dependenciesReady() {
    return Boolean(global.NameleculeGeneratedRepairCheckpoint?.loadCanonicalInput &&
      global.NameleculeMolecularGPSLesson?.mount && global.NameleculeMolecularGPSEngine?.loadPoolExtension &&
      global.NameleculeUnifiedNativeSources?.groupsFor && global.NameleculeUnifiedLibrary?.ready &&
      global.NameleculeCheckpointBanks?.get && global.NameleculeGameLevels?.forSource &&
      global.NameleculeGameDiagnostics?.gps && global.NameleculeMolecularDetectiveEngine?.canonicalSnapshot &&
      global.NameleculeChemistryClient?.analyze && global.NameleculeGameProfiles?.get &&
      global.NameleculeRepairGenerator?.createGame && global.NameleculeRepairEngine &&
      global.NameleculeCycleStructures?.create);
  }
  const categoryName = group => CATEGORY_NAMES[group.source] ?? group.label;

  function node(tag, className, text) {
    const value = global.document.createElement(tag);
    if (className) value.className = className;
    if (text !== undefined) value.textContent = text;
    return value;
  }
  function button(text, className, action) {
    const value = node("button", className, text);
    value.type = "button";
    value.addEventListener("click", action);
    return value;
  }
  function formula(family, symbol) {
    const sign = document.createElement('span');
    sign.className = 'nl-sp-symbol';
    sign.textContent = family === 'ketone' ? '' : symbol || '';
    sign.setAttribute('aria-hidden', 'true');
    if (family === 'hydrocarbon' && !symbol) {
      const x = document.createElement('sub');
      const y = document.createElement('sub');
      x.textContent = 'x';
      y.textContent = 'y';
      sign.append('C', x, 'H', y);
    }
    if (family !== 'ketone') return sign;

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

  function storageKey(group, revision) {
    const base = group.source === SOURCE ? STORAGE_KEY : STORAGE_KEY + ":" + group.source;
    return revision ? base + ":" + revision : base;
  }
  function levelRecipe(group, level, poolRevision = null) {
    const idsForLevel = key => poolRevision === null ? group.levels.get(key).ids :
      global.NameleculeMolecularGPSEngine.poolFor(group.source, key, poolRevision);
    if (level !== ALL) {
      const spec = group.levels.get(level);
      return spec && { ...spec, ids:idsForLevel(level) };
    }
    const allLevels = [...group.levels.keys()].sort((left, right) => left - right);
    const anchor = group.levels.get(allLevels[0]);
    const ids = [...new Set(allLevels.flatMap(idsForLevel))];
    return { ...anchor, allLevels, ids, level: allLevels[0] };
  }
  function availableRecipe(group, level) {
    let available = levelRecipe(group, level);
    if (!available) return available;
    const engine = global.NameleculeMolecularGPSEngine;
    for (const poolRevision of [engine.extensionPoolRevision, engine.currentPoolRevision]) {
      if (!engine.poolExtensionReady(poolRevision)) continue;
      const extension = levelRecipe(group, level, poolRevision);
      if (extension.ids.length > available.ids.length) available = { ...extension, poolRevision };
    }
    return available;
  }
  function emptyProgress(group, level) {
    return { version: 1, catalogRevision: levelRecipe(group, level).recipe.catalogRevision, levels: {} };
  }
  function readSaved(group, level) {
    const empty = emptyProgress(group, level);
    try {
      const value = JSON.parse(global.localStorage.getItem(storageKey(group, empty.catalogRevision)) ||
        global.localStorage.getItem(storageKey(group)) || "null");
      return value && value.version === 1 && value.catalogRevision === empty.catalogRevision && value.levels && typeof value.levels === "object"
        ? value : empty;
    } catch (_) { return empty; }
  }
  function writeSaved(group, level, raw) {
    const value = readSaved(group, level);
    value.levels[String(level)] = raw;
    try {
      global.localStorage.setItem(storageKey(group, value.catalogRevision), JSON.stringify(value));
      return true;
    } catch (_) { return false; }
  }
  async function mountLevel(group, level, fresh) {
    if (loadController) loadController.abort();
    const controller = new AbortController();
    loadController = controller;
    if (current) current.destroy();
    current = null;
    status.textContent = "Φορτώνουμε την άσκηση…";
    retry.hidden = true;
    selectedLevel = level;
    try {
      const provider = global.NameleculeGeneratedRepairCheckpoint;
      const engine = global.NameleculeMolecularGPSEngine;
      const sources = global.NameleculeUnifiedNativeSources;
      const lesson = global.NameleculeMolecularGPSLesson;
      const available = availableRecipe(group, level);
      const persisted = readSaved(group, level);
      const savedLevel = persisted.levels[String(level)];
      const startKey = storageKey(group, persisted.catalogRevision) + ":" + level;
      const previous = JSON.stringify(savedLevel ?? null);
      const pending = pendingStarts.get(startKey);
      const start = pending?.previous === previous ? pending.initialState : null;
      if (pending && !start) pendingStarts.delete(startKey);
      const saved = !fresh && start ? start : savedLevel;
      const previousSeed = saved?.version === 1 && typeof saved.seed === "string" && /^[0-9]{1,20}$/.test(saved.seed) ? saved.seed : null;
      const resume = !fresh && previousSeed !== null;
      const poolRevision = (resume ? saved.poolRevision : available.poolRevision) ?? null;
      if (resume && poolRevision !== null && !engine.poolExtensionReady(poolRevision)) {
        showPicker();
        status.textContent = "Η αποθηκευμένη τριάδα χρειάζεται τα πρόσθετα μόρια. Δοκίμασε ξανά τη φόρτωση.";
        return;
      }
      const spec = resume ? levelRecipe(group, level, poolRevision) : available;
      const mixed = spec.allLevels || null;
      const input = await provider.loadCanonicalInput(controller.signal, spec.recipe.catalogRevision);
      if (controller.signal.aborted) return;
      let seed = resume ? previousSeed : provider.freshSeed(previousSeed);
      const round = sources.roundFor(group, spec.level || level, seed);
      const savedIds = Array.isArray(saved?.moleculeIds) ? saved.moleculeIds : [];
      const idsForSeed = seed => engine.getSet(round, seed, input, true, mixed, poolRevision).rounds.map(entry => entry.moleculeId);
      let ids = idsForSeed(seed);
      const sameMolecules = () => savedIds.length === 3 && ids.every(id => savedIds.includes(id));
      for (let retry = 0; fresh && spec.ids.length > 3 && sameMolecules() && retry < 32; retry++) {
        seed = provider.freshSeed(seed);
        ids = idsForSeed(seed);
      }
      if (resume && (poolRevision !== null || saved.moleculeIds) && JSON.stringify(saved.moleculeIds) !== JSON.stringify(ids))
        throw new Error("Η τριάδα δεν συμφωνεί με την αποθηκευμένη σειρά.");
      const draft = { version: 1, seed, currentRound: 0, states: [null, null, null], ...(poolRevision !== null && { poolRevision }) };
      const initial = lesson.restore(round, resume ? saved : draft, input, true, mixed, poolRevision);
      picker.hidden = true;
      practice.hidden = false;
      const legend = level === ALL ? "Όλες οι δυσκολίες" : group.policy.label(level);
      practiceLevel.textContent = categoryName(group) + " — " + legend +
        (fresh && sameMolecules() ? " · Επανάληψη με τα ίδια 3 μόρια" : "");
      status.textContent = "";
      global.scrollTo(0, 0);
      current = lesson.mount(gameHost, {
        round, input, mixed, poolRevision, initialState: initial, continueLabel: "Επιλογή επιπέδου",
        newPracticeLabel: available.ids.length === 3 ? "Επανάληψη με τα ίδια 3 μόρια" : "Άλλη τριάδα για εξάσκηση",
        onStateChange(raw) {
          const savedProgress = writeSaved(group, level, { ...raw, moleculeIds: ids });
          if (savedProgress) pendingStarts.delete(startKey);
          else if (!resume || start) pendingStarts.set(startKey, { previous, initialState: { ...initial, moleculeIds: ids } });
          return savedProgress;
        },
        onContinue() { showPicker(); },
        onNewPractice() { mountLevel(group, level, true); }
      }, true);
      const practiceTitle = gameHost.querySelector(".nl-gps-title");
      if (practiceTitle) {
        skip.href = "#gps-practice";
        skip.textContent = "Πήγαινε στην άσκηση";
        practiceTitle.focus({ preventScroll: true });
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      showPicker();
      status.textContent = "Η άσκηση δεν επαληθεύτηκε. Επίλεξε ξανά επίπεδο.";
    }
  }
  function showPicker() {
    if (current) current.destroy();
    current = null;
    if (loadController) loadController.abort();
    practice.hidden = true;
    picker.hidden = false;
    status.textContent = extensionReady ? "" : extensionPending;
    retry.hidden = extensionReady;
    showLevels(selectedGroup, selectedLevel);
  }

  function showStage(stage, step, detail, entries, focusTarget) {
    if (introduction) introduction.hidden = stage !== "family";
    levelNote.hidden = stage !== "level";
    cards.dataset.stage = stage;
    cards.replaceChildren(...entries);
    previous.hidden = stage === "family";
    symbolNote.hidden = stage !== "section" || selectedFamily.key !== "hydrocarbon";
    heading.textContent = TITLES[stage];
    stagePath.textContent = "Βήμα " + step + " από 3" + (detail ? " — " + detail : "");
    skip.href = "#gps-stage-title";
    skip.textContent = "Πήγαινε στο τρέχον βήμα";
    if (focusTarget === true) {
      global.scrollTo(0, 0);
      heading.focus({ preventScroll: true });
    } else if (focusTarget) {
      (entries.find(card => card.dataset.choice === String(focusTarget)) || heading).focus();
    }
  }

  function moleculeCount(groups) {
    return new Set(groups.flatMap(group => availableRecipe(group, ALL).ids)).size;
  }

  function categoryCard(key, label, { family, symbol }, count, action) {
    const card = button("", "nl-sp-card", action);
    card.dataset.choice = key;
    if (symbol && family !== "hydrocarbon") card.setAttribute("aria-description", symbol);
    card.append(formula(family, symbol), node("strong", "nl-sp-label", label),
      node("span", "nl-sp-count", count + " μόρια"));
    return card;
  }

  // Η ροή του Παζλ 8251 αποκαλύπτει ένα μόνο στάδιο κάθε φορά.
  function showFamilies(focusTarget) {
    selectedFamily = null;
    selectedGroup = null;
    showStage("family", 1, "", families.map(family =>
      categoryCard(family.key, family.label, { family: family.key, symbol: family.symbol },
        moleculeCount(family.groups), () => showSections(family, true))), focusTarget);
  }

  function showSections(family, focusTarget) {
    selectedFamily = family;
    selectedGroup = null;
    const entries = family.groups.map(group => {
      const symbol = HYDROCARBON_SYMBOLS[group.source] ?? family.symbol;
      return categoryCard(group.source, categoryName(group), { family: family.key, symbol },
        moleculeCount([group]), () => showLevels(group, true));
    });
    showStage("section", 2, family.label, entries, focusTarget);
  }

  function showLevels(group, focusTarget) {
    selectedGroup = group;
    const profile = global.NameleculeCheckpointBanks.get(group.levels.values().next().value.recipe.catalogRevision);
    const mixed = availableRecipe(group, ALL);
    const entries = DIFFICULTIES.map((difficulty, index) => {
      const level = index + 1;
      const data = availableRecipe(group, level);
      const card = button("", "nl-sp-card", () => mountLevel(group, level, false));
      card.dataset.choice = level;
      card.dataset.level = level;
      card.disabled = !data;
      const number = node("span", "nl-sp-number", "Επίπεδο " + level);
      const bars = node("span", "nl-sp-bars");
      bars.setAttribute("aria-hidden", "true");
      for (let i = 1; i <= 3; i++) bars.append(node("span", i <= level ? "is-active" : ""));
      const count = data ? new Set(data.ids).size : 0;
      if (data) card.dataset.ids = JSON.stringify(data.ids);
      const alkaneDescriptions = ["Αλυσίδες χωρίς αλκυλομάδες", "Μία αλκυλομάδα", "Δύο ή περισσότερες αλκυλομάδες"];
      const topic = {
        "alkenes-pilot-v1": "του διπλού δεσμού",
        "alkynes-completion-v1": "του τριπλού δεσμού",
        "alkadienes-completion-v1": "των διπλών δεσμών",
        "enynes-completion-v1": "του διπλού και του τριπλού δεσμού",
        "monoalcohols": "της ομάδας –OH",
        "other-alcohols": "των ομάδων –OH",
        "saturated-monoaldehyde-completion-v1": "της ομάδας –CHO",
        "other-aldehyde-completion-v1": "των ομάδων –CHO",
        "saturated-monoketone-completion-v1": "της κετονικής ομάδας",
        "other-ketone-completion-v1": "της κετονικής ομάδας",
        "saturated-monocarboxylic-acid-completion-v1": "της ομάδας –COOH",
        "other-carboxylic-acid-completion-v1": "των ομάδων –COOH"
      }[group.source];
      const activities = ["Εντοπισμός " + topic, "Κύρια αλυσίδα και θέση " + topic,
        "Σύγκριση αριθμήσεων με βάση τη θέση " + topic];
      const fromProfile = profile?.descriptions?.[level];
      const alcoholDescriptions = ["Κύρια αλυσίδα και θέσεις των ομάδων –OH στις πολυόλες",
        "Αρίθμηση με βάση την ομάδα –OH και τον διπλό δεσμό",
        "Αρίθμηση με βάση την ομάδα –OH και τους πολλαπλούς δεσμούς"];
      const description = group.source === "enriched" ? alkaneDescriptions[index] :
        group.source === SOURCE ? alcoholDescriptions[index] :
        fromProfile && !/προαιρετικ|εμβάθυνση|εξάσκηση|απλά παραδείγματα|συνδυαστική εφαρμογή/iu.test(fromProfile)
          ? fromProfile : activities[index];
      card.append(number, node("strong", "nl-sp-label", difficulty), bars,
        node("span", "nl-gps-level-description", description),
        node("span", "nl-sp-count", count + " διαθέσιμα μόρια"));
      return card;
    });
    const combined = button("", "nl-sp-card nl-gps-level-all", () => mountLevel(group, ALL, false));
    combined.dataset.choice = ALL;
    combined.dataset.level = ALL;
    combined.dataset.ids = JSON.stringify(mixed.ids);
    combined.disabled = mixed.ids.length < 3;
    combined.append(node("strong", "nl-sp-label", "Όλες οι δυσκολίες"),
      node("span", "nl-gps-level-description", "Μικτή τριάδα από τη συλλογή"),
      node("span", "nl-sp-count", mixed.ids.length + " μοναδικά διαθέσιμα μόρια"));
    entries.push(combined);
    showStage("level", 3, categoryName(group), entries, focusTarget);
    const memberships = [...group.levels.keys()].reduce((sum, level) => sum + availableRecipe(group, level).ids.length, 0);
    levelNote.hidden = false;
    levelNote.textContent = mixed.ids.length + " μοναδικά μόρια · " + memberships +
      " συμμετοχές στα επίπεδα · 3 διαφορετικά μόρια ανά τριάδα." +
      (memberships > mixed.ids.length ? " Κάποια μόρια εμφανίζονται σε περισσότερα επίπεδα." : "");
  }

  async function loadInput() {
    if (categoriesLoading) return;
    if (reloadRequired) { global.location.reload(); return; }
    categoriesLoading = true;
    reload.hidden = true;
    retry.hidden = true;
    status.textContent = "Φορτώνουμε τις χημικές κατηγορίες…";
    try {
      if (!dependenciesReady()) {
        reloadRequired = true;
        throw new Error("Λείπει πόρος εκκίνησης.");
      }
      const signatureHost = picker.querySelector(".nl-gps-picker-heading");
      if (!signatureHost.querySelector(".nl-gps-learning-signature"))
        signatureHost.append(global.NameleculeMolecularGPSLesson.learningSignature());
      const engine = global.NameleculeMolecularGPSEngine;
      const [groups, extensionLoaded] = await Promise.all([
        global.NameleculeUnifiedNativeSources.groupsFor("gps", { requireComplete: true }),
        engine.loadPoolExtension(AbortSignal.timeout(12000), engine.currentPoolRevision).then(() => true, () => false)
      ]);
      extensionReady = extensionLoaded;
      const bySource = new Map(groups.map(group => [group.source, group]));
      families = Object.entries(FAMILY_SOURCES).map(([key, keys]) => {
        const [label, symbol] = FAMILY_DISPLAY[key];
        return {key, label, symbol, groups: keys.map(source => bySource.get(source)).filter(Boolean)};
      }).filter(family => family.groups.length);
      if (!families.length) throw new Error("Δεν βρέθηκε εγκεκριμένη τριάδα.");

      const link = new URLSearchParams(global.location.search);
      const family = families.find(value => value.key === (selectedFamily?.key || link.get("family")));
      if (family) {
        const group = family.groups.find(value => value.source === (selectedGroup?.source || link.get("section")));
        if (group) {
          selectedFamily = family;
          showLevels(group);
        } else showSections(family);
      } else showFamilies();
      status.textContent = extensionReady ? "" : extensionPending;
      retry.hidden = extensionReady;
    } catch (error) {
      status.textContent = "Οι χημικές κατηγορίες δεν φορτώθηκαν. Δοκίμασε ξανά.";
      retry.hidden = false;
    } finally { categoriesLoading = false; }
  }

  previous.addEventListener("click", () => {
    if (loadController) loadController.abort();
    status.textContent = extensionReady ? "" : extensionPending;
    if (selectedGroup) showSections(selectedFamily, selectedGroup.source);
    else if (selectedFamily) showFamilies(selectedFamily.key);
  });
  skip.addEventListener("click", event => {
    const target = picker.hidden ? gameHost.querySelector(".nl-gps-title") : heading;
    if (!target) return;
    event.preventDefault();
    target.focus();
  });
  retry.addEventListener("click", loadInput);
  back.addEventListener("click", showPicker);
  global.addEventListener("pagehide", () => {
    if (current) current.destroy();
    if (loadController) loadController.abort();
  }, { once: true });
  loadInput();
})(window);

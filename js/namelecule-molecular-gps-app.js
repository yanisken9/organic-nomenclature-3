/* Standalone practice shell for the verified Molecular GPS lesson renderer. */
(function (global) {
  "use strict";
  const SOURCE = "other-alcohols";
  const STORAGE_KEY = "namelecule-molecular-gps-standalone-v1";
  const picker = global.document.getElementById("gps-picker");
  const practice = global.document.getElementById("gps-practice");
  const levelHost = global.document.getElementById("gps-levels");
  const gameHost = global.document.getElementById("gps-game-host");
  const status = global.document.getElementById("gps-status");
  const retry = global.document.getElementById("gps-retry");
  const back = global.document.getElementById("gps-back-to-levels");
  const practiceLevel = global.document.getElementById("gps-practice-level");
  const levels = global.NameleculeGameLevels.forSource(SOURCE);
  const profile = global.NameleculeGameProfiles.get(SOURCE);
  const provider = global.NameleculeGeneratedRepairCheckpoint;
  const lesson = global.NameleculeMolecularGPSLesson;
  const baseRecipe = {
    version: 2,
    setId: profile.setIds[1],
    difficulty: "basic",
    roundCount: 3,
    generatorVersion: "1.0.0",
    catalogRevision: profile.catalog.revision,
    engineSHA256: profile.engineSHA256,
    policyVersion: profile.policyVersion,
    allowedLevels: [1, 2, 3],
    requiredLevels: [1, 2]
  };
  let input = null, current = null, currentLevel = null, loadController = null;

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
  function recipeFor(level, seed) {
    const context = levels.makeContext({ source: SOURCE, level, seed });
    return provider.roundRecipe(baseRecipe, context);
  }
  function readSaved() {
    try {
      const value = JSON.parse(global.localStorage.getItem(STORAGE_KEY) || "null");
      return value && value.version === 1 && value.catalogRevision === profile.catalog.revision && value.levels && typeof value.levels === "object"
        ? value : { version: 1, catalogRevision: profile.catalog.revision, levels: {} };
    } catch (_) {
      return { version: 1, catalogRevision: profile.catalog.revision, levels: {} };
    }
  }
  function writeSaved(level, raw) {
    const value = readSaved();
    value.levels[String(level)] = raw;
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
      return true;
    } catch (_) { return false; }
  }
  function mountLevel(level, fresh) {
    if (!input) return;
    if (current) current.destroy();
    current = null;
    currentLevel = level;
    const saved = readSaved().levels[String(level)];
    const previousSeed = saved && typeof saved.seed === "string" && /^[0-9]{1,20}$/.test(saved.seed) ? saved.seed : null;
    const seed = fresh ? provider.freshSeed(previousSeed) : previousSeed;
    const round = recipeFor(level, seed || provider.freshSeed(null));
    let initial = lesson.restore(round, fresh ? { version: 1, seed, currentRound: 0, states: [null, null, null] } : saved, input, true);
    if (!initial.seed) initial = lesson.restore(round, { version: 1, seed: provider.freshSeed(null), currentRound: 0, states: [null, null, null] }, input, true);
    picker.hidden = true;
    practice.hidden = false;
    practiceLevel.textContent = levels.label(level) + " · Προαιρετική εξάσκηση";
    status.textContent = "Η εξάσκηση είναι ανεξάρτητη από το ξεκλείδωμα της θεωρίας.";
    current = lesson.mount(gameHost, {
      round,
      input,
      initialState: initial,
      continueLabel: "Επιλογή επιπέδου",
      onStateChange(raw) {
        const persisted = writeSaved(level, raw);
        if (raw.solved) status.textContent = persisted
          ? "Ολοκλήρωσες σωστά και τα τρία διαφορετικά μόρια. Η προσπάθεια αποθηκεύτηκε."
          : "Ολοκλήρωσες σωστά και τα τρία διαφορετικά μόρια.";
      },
      onContinue() { showPicker(); },
      onNewPractice() { mountLevel(level, true); }
    }, true);
  }
  function showPicker() {
    if (current) current.destroy();
    current = null;
    currentLevel = null;
    practice.hidden = true;
    picker.hidden = false;
    status.textContent = "Διάλεξε επίπεδο για μια τριάδα τριών διαφορετικών μορίων.";
    levelHost.querySelector("button")?.focus({ preventScroll: true });
  }
  function renderLevels() {
    levelHost.replaceChildren();
    for (const level of [1, 2, 3]) {
      const card = button("", "nl-gps-level-card", () => mountLevel(level, false));
      card.append(node("strong", "", levels.label(level)));
      card.append(node("span", "", profile.descriptions[level]));
      card.append(node("span", "", "Τρία διαφορετικά μόρια ανά τριάδα · " + levels.poolFor(level).length + " διαθέσιμα"));
      levelHost.append(card);
    }
  }
  async function loadInput() {
    if (loadController) loadController.abort();
    loadController = new AbortController();
    retry.hidden = true;
    levelHost.replaceChildren();
    status.textContent = "Επαληθεύουμε τη δεξαμενή μορίων και τις ονομασίες…";
    try {
      input = await provider.loadCanonicalInput(loadController.signal, profile.catalog.revision);
      renderLevels();
      status.textContent = "Διάλεξε επίπεδο για μια τριάδα τριών διαφορετικών μορίων. Η εξάσκηση δεν αλλάζει την πρόοδο μαθήματος.";
    } catch (error) {
      if (error && error.name === "AbortError") return;
      status.textContent = "Δεν ήταν δυνατή η επαλήθευση της δεξαμενής. Έλεγξε τη σύνδεση και δοκίμασε ξανά.";
      retry.hidden = false;
    }
  }
  retry.addEventListener("click", loadInput);
  back.addEventListener("click", showPicker);
  global.addEventListener("pagehide", () => {
    if (current) current.destroy();
    if (loadController) loadController.abort();
  }, { once: true });
  loadInput();
})(window);

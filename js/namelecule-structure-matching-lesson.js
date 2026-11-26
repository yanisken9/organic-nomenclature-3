/* A checkpoint-owned board and receipt for the standalone Matching interface. */
(function (global) {
  "use strict";
  const VERSION = 1;
  const CHANNEL = "namelecule-matching-lesson-v1";
  const GAME_URL = "games/structure-matching.html?v=e96cb976c7c0dd2dc88549a82943fa0faf0247ae6220a44858d75f1c52196911";
  const MODES = ["condensed", "expanded", "skeletal", "condensedZigZag", "3d"];
  const PERMUTATIONS = [[0, 1, 2], [1, 2, 0], [2, 0, 1], [0, 2, 1], [2, 1, 0], [1, 0, 2]];
  const validSeed = value => typeof value === "string" && /^[0-9]{1,20}$/.test(value);
  const validId = value => typeof value === "string" && /^[a-z0-9_]{1,64}$/.test(value);

  function assert(value, message) {
    if (!value) throw new Error(message);
  }

  function shuffled(values, seed) {
    let state = 2166136261;
    for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 16777619) >>> 0;
    const result = values.slice();
    for (let i = result.length - 1; i > 0; i--) {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      const j = (state >>> 0) % (i + 1);
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function distinctTrios(pool) {
    const trios = [];
    for (let first = 0; first < pool.length - 2; first++) {
      for (let second = first + 1; second < pool.length - 1; second++) {
        for (let third = second + 1; third < pool.length; third++) {
          trios.push([pool[first], pool[second], pool[third]]);
        }
      }
    }
    return trios;
  }

  function details(analysis) {
    const family = global.NameleculeCheckpointBanks?.get(analysis.source);
    if (family?.puzzle?.elementProfile === "acyclic-oxygen") {
      const reason = family.series === "ether" ? "Το άτομο O συνδέει δύο ανθρακικές ομάδες." :
        "Παρατήρησε το πλήθος και τη θέση των χαρακτηριστικών ομάδων.";
      return { id: analysis.moleculeId, name: analysis.name.normalize("NFC"), reason,
        hint: "Σύγκρινε την ονομασία με την ανεπτυγμένη δομή." };
    }
    const groups = analysis.hydroxyls || (analysis.hydroxyl ? [analysis.hydroxyl] : []);
    const positions = groups.map(group => group.locant).sort((a, b) => a - b);
    const branches = analysis.branches.slice().sort((a, b) => a.locant - b.locant).map(branch =>
      branch.name + "μάδα στη θέση " + branch.locant);
    const bonds = (analysis.multipleBonds || []).map(bond =>
      (bond.order === 2 ? "διπλός" : "τριπλός") + " δεσμός στη θέση " + bond.locant);
    const reason = ["Η κύρια αλυσίδα έχει " + analysis.chain.length + " άτομα C."];
    if (positions.length) reason.push(positions.length === 1 ? "Η OH είναι στη θέση " + positions[0] + "." :
      "Οι OH είναι στις θέσεις " + positions.join(", ") + ".");
    if (bonds.length) reason.push("Στην κύρια αλυσίδα " + (bonds.length === 1 ? "υπάρχει " : "υπάρχουν ") +
      bonds.join(" και ") + " μεταξύ ατόμων C.");
    if (branches.length) reason.push((branches.length === 1 ? "Υπάρχει " : "Υπάρχουν ") + branches.join(" και ") + ".");
    const hint = bonds.length ? (positions.length ? "Έλεγξε τις θέσεις των OH και τους πολλαπλούς δεσμούς." : "Έλεγξε την κύρια αλυσίδα, τους πολλαπλούς δεσμούς και τις διακλαδώσεις.") :
      positions.length ? "Έλεγξε την κύρια αλυσίδα και τις θέσεις των OH." :
      branches.length ? "Έλεγξε το μήκος της κύριας αλυσίδας, το είδος και τη θέση των διακλαδώσεων." :
        "Μέτρησε τα άτομα C της κύριας αλυσίδας.";
    return { id: analysis.moleculeId, name: analysis.name.normalize("NFC"), reason: reason.join(" "), hint };
  }

  function boardFor(round, seed, input) {
    const provider = global.NameleculeGeneratedRepairCheckpoint;
    provider.adapter.validate(round);
    const source = provider.catalogDescriptor(round.catalogRevision);
    assert(round.version === 2 && round.allowedLevels.includes(round.level) && validSeed(seed) &&
      input.catalog.revision === source.revision && input.catalog.engineSHA256 === source.engineSHA256,
      "Η τριάδα της αντιστοίχισης δεν συμφωνεί με το επίπεδο.");
    // Methane has no skeletal view. Keep all five representations available
    // in the board using the other four straight-chain alkanes at level 1.
    const pool = global.NameleculeGameLevels.forSource(source.id).poolFor(round.level).filter(id => id !== "methane");
    assert(pool.length >= 3, "Χρειάζονται τρία διαφορετικά μόρια.");
    const trios = distinctTrios(pool);
    const trio = trios[Number(BigInt(seed) % BigInt(trios.length))];
    const ids = pool.length === 3 ? PERMUTATIONS[Number(BigInt(seed) % 6n)].map(index => trio[index]) :
      shuffled(trio, round.setId + ":" + seed);
    const entries = ids.map(id => {
      const analysis = input.analyses.find(value => value.moleculeId === id);
      assert(analysis && typeof analysis.name === "string", "Λείπει το επαληθευμένο όνομα της ένωσης.");
      return details(analysis);
    });
    assert(new Set(entries.map(entry => entry.name)).size === 3, "Τα ονόματα της τριάδας πρέπει να διαφέρουν.");
    const names = shuffled(ids, "names:" + round.setId + ":" + seed);
    if (names.every((id, index) => id === ids[index])) names.push(names.shift());
    return { entries, names };
  }

  function nextSeed(previous) {
    // Cycle through distinct sets when possible, and through the six orders
    // when there are exactly three molecules, including at the 20-digit wrap.
    if (!validSeed(previous)) return global.NameleculeGeneratedRepairCheckpoint.freshSeed(previous || null);
    const next = BigInt(previous) + 1n;
    return next < 10n ** 20n ? String(next) : "0";
  }

  function restore(round, raw, input) {
    const seed = raw?.version === VERSION && validSeed(raw.seed) ? raw.seed : null;
    const state = { version: VERSION, seed, pairs: [], checked: false, mode: "condensed", solved: false };
    if (!seed) return state;
    if (MODES.includes(raw.mode)) state.mode = raw.mode;
    if (!Array.isArray(raw.pairs) || raw.pairs.length > 3) return state;
    const ids = input && new Set(boardFor(round, seed, input).names);
    const structures = new Set(), names = new Set();
    for (const pair of raw.pairs) {
      if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(id => validId(id) && (!ids || ids.has(id))) ||
          structures.has(pair[0]) || names.has(pair[1])) return state;
      structures.add(pair[0]);
      names.add(pair[1]);
    }
    state.pairs = raw.pairs.map(pair => pair.slice());
    state.checked = raw.checked === true && state.pairs.length === 3;
    state.solved = !!ids && state.checked && state.pairs.every(([structure, name]) => structure === name);
    return state;
  }

  function mount(host, options) {
    const round = options.round, input = options.input;
    let state = restore(round, options.initialState, input);
    const board = boardFor(round, state.seed, input);
    const document = host.ownerDocument;
    const session = global.crypto.randomUUID();
    const viewport = options.viewport && global.NameleculeGameViewport;
    const layout = viewport?.mount(host, {
      kind: "matching", document: false, inlineActions: true,
      preferred() {
        const region = frame || host.firstElementChild;
        if (!region) return null;
        return viewport.preferred(host, region, frame ? height : Math.max(80, region.offsetHeight), "matching-" + state.seed);
      }
    });
    let frame = null, footer = null, timer = null, height = 0, loaded = false, destroyed = false;

    function button(label, primary, action) {
      const control = document.createElement("button");
      control.type = "button";
      control.className = "nl-quiz-button " + (primary ? "primary" : "secondary");
      control.textContent = label;
      control.addEventListener("click", action);
      return control;
    }
    function cleanup() {
      global.clearTimeout(timer);
      frame?.remove();
      frame = null;
      footer = null;
    }
    function showActions() {
      if (footer || !state.solved) return;
      const label = typeof options.continueLabel === "function" ? options.continueLabel() : options.continueLabel;
      const next = button(label || "Συνεχίζω τη θεωρία", true, () => options.onContinue?.());
      next.setAttribute("data-checkpoint-continue", "");
      footer = document.createElement("div");
      footer.className = "round-next nl-builder-actions";
      footer.append(next);
      if (options.onNewPractice) footer.append(button(options.newPracticeLabel || "Άλλη τριάδα για εξάσκηση", false, options.onNewPractice));
      if (options.onOtherGame) footer.append(button(options.otherGameLabel || "Άλλο παιχνίδι", false, options.onOtherGame));
      host.append(footer);
      options.onSuccessActionsReady?.(true);
      layout?.refresh();
    }
    function fail() {
      cleanup();
      host.removeAttribute("aria-busy");
      const message = document.createElement("p");
      message.className = "nl-quiz-error";
      message.setAttribute("role", "alert");
      message.textContent = "Η αντιστοίχιση δεν φορτώθηκε. Η προσπάθειά σου διατηρήθηκε.";
      host.replaceChildren(message, button("Δοκίμασε ξανά", false, start));
      layout?.refresh();
    }
    function start() {
      cleanup();
      loaded = false;
      height = 220;
      host.setAttribute("aria-busy", "true");
      options.onSuccessActionsReady?.(false);
      frame = document.createElement("iframe");
      frame.className = "nl-matching-lesson-frame";
      frame.title = "Κάνε την αντιστοίχιση";
      frame.style.height = height + "px";
      const url = new URL(GAME_URL, document.baseURI);
      url.searchParams.set("lessonSession", session);
      frame.src = url.href;
      host.replaceChildren(frame);
      layout?.refresh();
      timer = global.setTimeout(fail, 12000);
    }
    function receive(event) {
      if (destroyed || !frame || event.source !== frame.contentWindow || event.origin !== global.location.origin) return;
      const data = event.data;
      if (data?.channel !== CHANNEL || data.session !== session) return;
      if (data.type === "ready") {
        frame.contentWindow.postMessage({ channel: CHANNEL, session, type: "load", board, initial: state }, global.location.origin);
      } else if (data.type === "resize" && Number.isFinite(data.height) && data.height >= 80 && data.height <= 8000) {
        height = Math.ceil(data.height);
        frame.style.height = height + "px";
        layout?.refresh();
      } else if (data.type === "state" && loaded) {
        const previous = state;
        state = restore(round, { ...data.state, version: VERSION, seed: previous.seed }, input);
        if (previous.solved && !state.solved) { state = previous; return; }
        options.onStateChange?.(state);
        if (!previous.solved && state.solved) options.onSolved?.({ kind: "correct" }, state);
        showActions();
      } else if (data.type === "loaded") {
        loaded = true;
        global.clearTimeout(timer);
        host.removeAttribute("aria-busy");
        options.onProgress?.({ current: 1, total: 1 });
        showActions();
      } else if (data.type === "exit") {
        options.onClose?.();
      }
    }
    global.addEventListener("message", receive);
    start();
    return { destroy() {
      destroyed = true;
      global.removeEventListener("message", receive);
      cleanup();
      layout?.destroy();
      options.onProgress?.(null);
      host.removeAttribute("aria-busy");
      host.replaceChildren();
    } };
  }

  const api = Object.freeze({ boardFor, nextSeed, restore, mount });
  global.NameleculeStructureMatchingLesson = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);

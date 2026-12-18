/* A checkpoint-owned board and receipt for the standalone Matching interface. */
(function (global) {
  "use strict";
  const VERSION = 1;
  const CHANNEL = "namelecule-matching-lesson-v1";
  const GAME_URL = "games/structure-matching.html?v=299f3a0cd41823372835011ea6875c784906e04c5b58c543030ca73447c4be8c";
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

  function details(analysis, molecule) {
    const graph = molecule && global.fParseMolV2000(molecule.mol);
    const facts = global.NameleculeMatchingChemistry.fromGraph(graph, analysis.chain, analysis.classification);
    assert(facts, "Λείπουν επαληθευμένα χημικά δεδομένα για την τριάδα.");
    return { id: analysis.moleculeId, name: analysis.name.normalize("NFC"), facts };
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
      return details(analysis, input.catalog.molecules.find(molecule => molecule.id === id));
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

  function boardNameMode(nameMode, board) {
    if (nameMode !== "common") return "iupac";
    const selection = global.NameleculeMatchingSelection;
    if (!board || !selection) return "common"; // The catalog or resolver may still be loading.
    return selection.distinctCommonNames(board.entries).size === board.entries.length ? "common" : "iupac";
  }

  function restore(round, raw, input) {
    const seed = raw?.version === VERSION && validSeed(raw.seed) ? raw.seed : null;
    const state = { version: VERSION, seed, pairs: [], checked: false, mode: "condensed", nameMode: "iupac", solved: false };
    if (!seed) return state;
    if (MODES.includes(raw.mode)) state.mode = raw.mode;
    const board = input && boardFor(round, seed, input);
    state.nameMode = boardNameMode(raw.nameMode, board);
    if (!Array.isArray(raw.pairs) || raw.pairs.length > 3) return state;
    const ids = board && new Set(board.names);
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
    const etherNamingLesson = ["monoether-foundations", "monoether-application"].includes(round.setId) &&
      board.entries.every(entry => entry.facts.family === "ether");
    const document = host.ownerDocument;
    const session = global.crypto.randomUUID();
    const viewport = options.viewport && global.NameleculeGameViewport;
    let frame = null, footer = null, timer = null, height = 0, loaded = false, destroyed = false;
    const layout = viewport?.mount(host, {
      kind: "matching", document: false, inlineActions: true,
      onResize({ availableHeight }) {
        placeActions();
        if (loaded) post("viewport", { availableHeight: frameSpace(availableHeight) });
      },
      preferred() {
        const region = frame || host.firstElementChild;
        if (!region) return null;
        return viewport.preferred(host, region, frame ? height : Math.max(80, region.offsetHeight), "matching-" + state.seed);
      }
    });

    function post(type, data) {
      frame?.contentWindow.postMessage({ channel: CHANNEL, session, type, ...data }, global.location.origin);
    }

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
      footer?.remove();
      frame = null;
      footer = null;
    }
    function placeActions() {
      if (!footer) return;
      const compact = global.matchMedia("(min-width: 1000px) and (max-height: 760px)").matches;
      const toolbar = compact && host.closest(".nl-vp-choice")?.querySelector(".nl-vp-choice-toolbar");
      const parent = toolbar || host;
      if (footer.parentElement === parent) return;
      const focused = document.activeElement;
      const restoreFocus = focused && footer.contains(focused);
      parent.append(footer);
      if (restoreFocus) focused.focus({ preventScroll: true });
    }
    function frameSpace(availableHeight) {
      if (!Number.isFinite(availableHeight) || footer?.parentElement !== host) return availableHeight;
      const gap = parseFloat(global.getComputedStyle(host).rowGap) || 0;
      const margin = parseFloat(global.getComputedStyle(footer).marginTop) || 0;
      return Math.max(80, availableHeight - Math.ceil(footer.getBoundingClientRect().height + gap + margin));
    }

    let alignedFrame = null;

    function alignVisibleActivity(currentFrame, content) {
      if (currentFrame === alignedFrame || !content || !Number.isFinite(content.top) ||
          !Number.isFinite(content.bottom) || content.bottom <= content.top) return;
      global.requestAnimationFrame(() => {
        if (currentFrame !== frame || alignedFrame === frame || !loaded) return;
        const dialog = frame.closest('.nl-vp-dialog');
        if (!dialog?.open) return;
        const dialogTop = dialog.getBoundingClientRect().top + dialog.clientTop;
        const dialogBottom = dialogTop + dialog.clientHeight;
        const viewport = global.visualViewport;
        const visibleTop = Math.max(dialogTop, viewport?.offsetTop || 0);
        const visibleBottom = Math.min(dialogBottom,
          viewport ? viewport.offsetTop + viewport.height : global.innerHeight);
        const frameTop = frame.getBoundingClientRect().top;
        const required = Math.ceil(frameTop + content.bottom + 5 - visibleBottom);
        const beforeClipping = frameTop + content.top - visibleTop - 5;
        // Adjust the initial position only if the entire active area can be
        // shown. Later measurements may include the final document layout.
        if (required <= 0 || global.matchMedia('(min-width: 1000px)').matches) {
          // Desktop matching fits its own viewport. Scrolling the parent here
          // can put the game identity underneath the level toolbar.
          alignedFrame = frame;
        } else if (required <= beforeClipping &&
            required <= dialog.scrollHeight - dialog.clientHeight - dialog.scrollTop) {
          dialog.scrollTop += required;
          alignedFrame = frame;
        }
      });
    }

    function continueLabel() {
      const label = typeof options.continueLabel === "function" ? options.continueLabel() : options.continueLabel;
      return label || "Συνεχίζω τη θεωρία";
    }

    function reserveActions() {
      const next = button(continueLabel(), true, () => options.onContinue?.());
      footer = document.createElement("div");
      footer.className = "round-next nl-builder-actions nl-matching-lesson-actions";
      footer.append(next);
      if (options.onNewPractice) footer.append(button(options.newPracticeLabel || "Άλλη τριάδα για εξάσκηση", false, options.onNewPractice));
      if (options.onOtherGame) footer.append(button(options.otherGameLabel || "Άλλο παιχνίδι", false, options.onOtherGame));
      placeActions();
      showActions();
    }
    function showActions() {
      if (!footer) return;
      footer.classList.toggle("nl-matching-actions-pending", !state.solved);
      footer.inert = !state.solved;
      for (const control of footer.children) control.disabled = !state.solved;
      footer.firstElementChild.toggleAttribute("data-checkpoint-continue", state.solved);
      if (state.solved) {
        footer.firstElementChild.textContent = continueLabel();
        options.onSuccessActionsReady?.(true);
      }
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
      reserveActions();
      layout?.refresh();
      timer = global.setTimeout(fail, 12000);
    }
    function receive(event) {
      if (destroyed || !frame || event.source !== frame.contentWindow || event.origin !== global.location.origin) return;
      const data = event.data;
      if (data?.channel !== CHANNEL || data.session !== session) return;
      if (data.type === "ready") {
        post("load", { board, initial: state, etherNamingLesson, availableHeight: frameSpace(viewport?.availableHeight(host)) });
      } else if (data.type === "resize" && Number.isFinite(data.height) && data.height >= 80 && data.height <= 8000) {
        height = Math.ceil(data.height);
        frame.style.height = height + "px";
        layout?.refresh();
        alignVisibleActivity(frame, data.content);
      } else if (data.type === "naming" && loaded) {
        const nameMode = boardNameMode(data.nameMode, board);
        if (nameMode !== data.nameMode || nameMode === state.nameMode) return;
        state = { ...state, nameMode };
        options.onStateChange?.(state);
      } else if (data.type === "state" && loaded) {
        alignedFrame = frame;
        const previous = state;
        state = restore(round, { ...data.state, version: VERSION, seed: previous.seed, nameMode: previous.nameMode }, input);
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

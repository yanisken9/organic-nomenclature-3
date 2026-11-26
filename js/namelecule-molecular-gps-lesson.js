/* A seeded, accessible main-chain route game shared by standalone and lesson hosts. */
(function (global) {
  "use strict";
  const VERSION = 1, required = new Map(), optional = new Map();
  const engine = () => global.NameleculeMolecularGPSEngine;
  const clone = value => JSON.parse(JSON.stringify(value));
  const validSeed = value => typeof value === "string" && /^[0-9]{1,20}$/.test(value);
  const moduleURL = global.document?.currentScript?.src || null;
  function assert(ok, message) { if (!ok) throw new Error(message); }
  function node(tag, className, text) {
    const value = global.document.createElement(tag);
    if (className) value.className = className;
    if (text !== undefined) value.textContent = text;
    return value;
  }
  function button(text, className, action) {
    const value = node("button", className, text); value.type = "button";
    value.addEventListener("click", action); return value;
  }
  function freshSeed(previous) {
    const provider = global.NameleculeGeneratedRepairCheckpoint;
    assert(provider && typeof provider.freshSeed === "function", "Δεν είναι διαθέσιμος ο δημιουργός προσπάθειας.");
    return provider.freshSeed(previous || null);
  }
  function blank() { return { path: [], attempts: 0, submitted: false, solved: false }; }
  function restore(recipe, raw, input, practice) {
    engine().validateRecipe(recipe);
    const seed = raw && raw.version === VERSION && validSeed(raw.seed) ? raw.seed : null;
    const state = { version: VERSION, seed, currentRound: 0, states: [blank(), blank(), blank()], solved: false };
    if (!seed) return state;
    const set = input ? engine().getSet(recipe, seed, input, practice) : null;
    const values = raw && Array.isArray(raw.states) && raw.states.length === 3 ? raw.states : [null, null, null];
    state.states = values.map((value, index) => engine().snapshot(set && set.rounds[index], value));
    state.currentRound = Number.isInteger(raw.currentRound) && raw.currentRound >= 0 && raw.currentRound < 3 ? raw.currentRound : 0;
    if (set) {
      const first = state.states.findIndex(value => !value.solved);
      if (first >= 0) {
        state.currentRound = Math.min(state.currentRound, first);
        for (let index = first + 1; index < 3; index++) state.states[index] = blank();
      } else { state.currentRound = 2; state.solved = true; }
    }
    return state;
  }
  function cacheFor(practice) { return practice ? optional : required; }
  function getSet(recipe, seed, input, practice) {
    const cache = cacheFor(practice), key = JSON.stringify([recipe, seed, input.catalog.revision, practice === true]);
    if (!cache.has(key)) {
      if (cache.size >= (practice ? 3 : 48)) cache.delete(cache.keys().next().value);
      cache.set(key, engine().getSet(recipe, seed, input, practice));
    }
    return cache.get(key);
  }
  function snapshot(entry, raw) { return engine().snapshot(entry, raw); }
  function mount(host, options, practice) {
    const recipe = options.round, input = options.input;
    const viewport = options.viewport === true ? global.NameleculeGameViewport : null;
    assert(engine() && input, "Το GPS δεν είναι έτοιμο.");
    engine().validateRecipe(recipe);
    let state = restore(recipe, options.initialState, input, practice);
    if (!state.seed) state.seed = freshSeed(null);
    const set = getSet(recipe, state.seed, input, practice);
    let destroyed = false, loadingToken = 0, loadedId = null, loadedSVG = null, loading = false;
    let numberObserver = null;
    host.classList.add("nl-gps-host");
    const layout = viewport?.mount(host, { kind: "gps", document: false, inlineActions: true, preferred: preferredSize });
    function preferredSize({ availableHeight }) {
      const stage = host.querySelector(".nl-gps-stage");
      if (!stage) {
        const error = host.querySelector(".nl-quiz-error");
        return error && viewport.preferred(host, error, error.getBoundingClientRect().height, "gps-error");
      }
      const diagram = stage.querySelector(".nl-gps-svg-host");
      const svg = diagram.firstElementChild;
      if (!svg) return null;
      const key = "gps-" + state.seed + "-" + state.currentRound;
      const answer = stage.querySelector(".nl-gps-answer-panel");
      const heading = answer.firstElementChild;
      const overhead = viewport.preferred(host, stage, 0, key).height;
      const moleculeChrome = viewport.preferred(diagram.parentElement, diagram, 0, key).height;
      const stacked = answer.offsetLeft === diagram.parentElement.offsetLeft;
      const answerHeight = stacked
        ? viewport.preferred(answer, heading, heading.getBoundingClientRect().height, key).height + parseFloat(global.getComputedStyle(stage).rowGap)
        : 0;
      // Fit the whole interactive drawing after accounting for wrapped text and
      // actual answer controls. Very short windows can scroll the game itself.
      const exportHeight = Number(svg.getAttribute("height"));
      const atomFont = Number(svg.getAttribute("data-uniform-atom-font-pixels"));
      const readableHeight = atomFont > 0 ? Math.ceil(exportHeight * 20 / atomFont) : 150;
      const space = Math.max(readableHeight, availableHeight - overhead - moleculeChrome - answerHeight);
      host.style.setProperty("--nl-gps-drawing-limit", Math.floor(space) + "px");
      // In lesson mode this grid always lays out at its intrinsic content height.
      return viewport.preferred(host, stage, stage.getBoundingClientRect().height, key);
    }
    const ready = value => { if (!destroyed && typeof options.onSuccessActionsReady === "function") options.onSuccessActionsReady(value === true); };
    const progress = value => { if (!destroyed && typeof options.onProgress === "function") options.onProgress(value); };
    function publish() {
      state = restore(recipe, state, input, practice);
      if (!destroyed && typeof options.onStateChange === "function") options.onStateChange(clone(state));
    }
    function showError(message) {
      host.replaceChildren(node("p", "nl-quiz-error", message), button("Δοκίμασε ξανά", "nl-quiz-button", render));
      host.removeAttribute("aria-busy"); loading = false;
      layout?.refresh();
    }
    function routeText(path) {
      const value = node("p", "nl-gps-route-status", path.length ? "Διαδρομή: " + path.map((_, index) => index + 1).join(" → ") : "Δεν έχεις επιλέξει ακόμη άτομο C.");
      value.setAttribute("role", "status"); value.setAttribute("aria-live", "polite");
      return value;
    }
    function feedbackBox(entry, roundState) {
      if (!roundState.submitted) return null;
      const correct = roundState.solved;
      const box = node("section", "nl-gps-feedback" + (correct ? " success" : ""));
      box.setAttribute("role", correct ? "status" : "alert"); box.setAttribute("aria-live", "polite");
      const verdict = engine().grade(entry, roundState.path);
      const messages = {
        exact: ["Σωστή κύρια αλυσίδα και αρίθμηση", "Τα άτομα C σχηματίζουν την κύρια αλυσίδα και η σειρά τους δίνει αποδεκτή αρίθμηση."],
        chain: ["Η κύρια αλυσίδα δεν είναι σωστή ακόμη", "Ξανακοίτα ποια άτομα C ανήκουν στην κύρια αλυσίδα και δοκίμασε ξανά."],
        order: ["Βρήκες την κύρια αλυσίδα", "Η αρίθμηση έχει κενό. Κάθε επόμενος αριθμός χρειάζεται να βρίσκεται σε άτομο C που συνδέεται με το προηγούμενο."],
        direction: ["Βρήκες την κύρια αλυσίδα", "Η φορά της αρίθμησης χρειάζεται διόρθωση. Σύγκρινε τις θέσεις που δίνουν οι δύο φορές στα χαρακτηριστικά της ένωσης."],
      };
      const [title, message] = correct && roundState.numbering === 1 && !verdict.correct
        ? ["Η ολοκλήρωσή σου διατηρήθηκε", "Η κύρια αλυσίδα είχε γίνει δεκτή με τους κανόνες της προηγούμενης έκδοσης."]
        : messages[verdict.kind];
      box.append(node("strong", "", title), node("p", "", message));
      return box;
    }
    function drawNumbers(root, path) {
      root.querySelector("[data-gps-numbers]")?.remove();
      if (!path.length) return;
      const inverse = root.getScreenCTM()?.inverse();
      const view = root.viewBox.baseVal;
      if (!inverse || !view.width) return;
      const font = Number(root.dataset.uniformAtomFontPixels);
      const width = Number(root.getAttribute("width"));
      const size = view.width / width * font * 0.67;
      if (!Number.isFinite(size) || size <= 0) return;
      const point = (x, y, matrix) => new global.DOMPoint(x, y).matrixTransform(matrix);
      function measuredBox(element) {
        const raw = element.getBoundingClientRect();
        const corners = [[raw.left, raw.top], [raw.right, raw.top], [raw.left, raw.bottom],
          [raw.right, raw.bottom]].map(([x, y]) => point(x, y, inverse));
        return { left: Math.min(...corners.map(p => p.x)), right: Math.max(...corners.map(p => p.x)),
          top: Math.min(...corners.map(p => p.y)), bottom: Math.max(...corners.map(p => p.y)) };
      }
      const labels = new Map(), occupied = [], bonds = [];
      for (const element of root.querySelectorAll('text[data-namelecule-role="label"], line')) {
        const screen = element.getScreenCTM();
        if (!screen) continue;
        const matrix = inverse.multiply(screen);
        if (element.localName === "line") {
          const a = point(element.x1.baseVal.value, element.y1.baseVal.value, matrix);
          const b = point(element.x2.baseVal.value, element.y2.baseVal.value, matrix);
          bonds.push([a, b]);
          continue;
        }
        const box = measuredBox(element);
        occupied.push(box);
        if (element.hasAttribute("data-gps-atom")) labels.set(Number(element.dataset.gpsAtom), box);
      }
      function distance(x, y, a, b) {
        const dx = b.x - a.x, dy = b.y - a.y;
        const t = Math.max(0, Math.min(1, ((x-a.x)*dx+(y-a.y)*dy) / (dx*dx+dy*dy || 1)));
        return Math.hypot(x-a.x-t*dx, y-a.y-t*dy);
      }
      const group = root.ownerDocument.createElementNS(root.namespaceURI, "g");
      group.setAttribute("aria-hidden", "true");
      group.setAttribute("pointer-events", "none");
      group.setAttribute("data-gps-numbers", "");
      root.append(group);
      for (const [i, atom] of path.entries()) {
        const box = labels.get(atom);
        if (!box) continue;
        const cx = (box.left + box.right) / 2, cy = (box.top + box.bottom) / 2;
        const value = String(i + 1), margin = size * 0.16;
        const number = root.ownerDocument.createElementNS(root.namespaceURI, "text");
        Object.entries({ x: 0, y: 0, fill: "#0b716c", "font-size": size,
          "font-weight": "750", "text-anchor": "middle", "dominant-baseline": "central", "data-gps-number": value })
          .forEach(([key, val]) => number.setAttribute(key, val));
        number.textContent = value;
        group.append(number);
        const ink = measuredBox(number);
        let position;
        for (let ring = 1.15; ring <= 4.15 && !position; ring += 0.25) {
          for (let ray = 0; ray < 16; ray++) {
            const angle = Math.PI / 4 + ray * Math.PI / 8;
            const x = cx + Math.cos(angle) * ring * size, y = cy + Math.sin(angle) * ring * size;
            const space = { left: x+ink.left, right: x+ink.right, top: y+ink.top, bottom: y+ink.bottom };
            const midX = (space.left+space.right) / 2, midY = (space.top+space.bottom) / 2;
            const radius = Math.hypot(space.right-space.left, space.bottom-space.top) / 2;
            if (space.left < view.x || space.right > view.x+view.width ||
                space.top < view.y || space.bottom > view.y+view.height ||
                occupied.some(o => space.left-margin < o.right && space.right+margin > o.left &&
                  space.top-margin < o.bottom && space.bottom+margin > o.top) ||
                bonds.some(([a,b]) => distance(midX,midY,a,b) < radius+margin)) continue;
            position = { x, y }; occupied.push(space); break;
          }
        }
        if (!position) { number.remove(); continue; }
        number.setAttribute("x", position.x);
        number.setAttribute("y", position.y);
      }
    }
    function updateSVG(stage, entry, roundState) {
      const svgHost = stage.querySelector(".nl-gps-svg-host");
      if (loadedId !== entry.moleculeId || !loadedSVG) return false;
      svgHost.replaceChildren(global.document.importNode(loadedSVG, true));
      const root = svgHost.querySelector("svg");
      if (layout) {
        root.classList.toggle("nl-gps-interactive", !roundState.solved);
        // The verified export records the atom font size at its natural width.
        const nativeWidth = Number(root.getAttribute("width"));
        const font = Number(root.getAttribute("data-uniform-atom-font-pixels"));
        if (nativeWidth > 0 && font > 0) {
          const target = parseFloat(global.getComputedStyle(host).getPropertyValue("--nl-game-formula-px")) || 28;
          root.style.setProperty("--nl-gps-drawing-width", (nativeWidth * target / font) + "px");
        }
      }
      const chosen = new Map(roundState.path.map((id, index) => [id, index + 1]));
      for (const label of root.querySelectorAll("[data-gps-atom]")) {
        const id = Number(label.dataset.gpsAtom), number = chosen.get(id), selected = number !== undefined;
        label.setAttribute("aria-label", "Άτομο C " + id + (selected ? ", αριθμός " + number : ""));
        label.classList.toggle("nl-gps-path-atom", selected);
        label.setAttribute("aria-pressed", String(selected));
        label.setAttribute("tabindex", roundState.solved ? "-1" : "0");
        label.setAttribute("aria-disabled", String(roundState.solved));
        label.classList.toggle("nl-gps-locked", roundState.solved);
        label.addEventListener("click", () => chooseAtom(entry, Number(label.getAttribute("data-gps-atom"))));
        label.addEventListener("keydown", event => {
          if (event.key === "Enter" || event.key === " ") { event.preventDefault(); chooseAtom(entry, Number(label.getAttribute("data-gps-atom"))); }
        });
      }
      for (const plate of root.querySelectorAll("[data-gps-backplate]")) {
        const id = Number(plate.getAttribute("data-gps-backplate"));
        plate.classList.toggle("nl-gps-path-backplate", chosen.has(id));
        if (layout && !roundState.solved) plate.addEventListener("click", () => chooseAtom(entry, id));
      }
      const redrawNumbers = () => drawNumbers(root, roundState.path);
      redrawNumbers();
      if (roundState.path.length && global.ResizeObserver) {
        numberObserver = new global.ResizeObserver(redrawNumbers);
        numberObserver.observe(root);
      }
      return true;
    }
    function chooseAtom(entry, id) {
      if (destroyed || loading || state.solved) return;
      const index = state.currentRound, current = state.states[index];
      if (current.solved) return;
      const selection = engine().selectAtom(entry, current.path, id);
      if (!selection.accepted) {
        const note = host.querySelector(".nl-gps-live-note");
        if (note) note.textContent = "Διάλεξε άτομο C του μορίου.";
        layout?.refresh();
        return;
      }
      state.states[index] = { path: selection.path, attempts: current.attempts, submitted: false, solved: false };
      publish(); render();
      const next = host.querySelector('.nl-gps-svg-host [data-gps-atom="' + id + '"]');
      if (next) next.focus({ preventScroll: true });
    }
    function actions(index) {
      const footer = node("div", "nl-gps-actions");
      if (index < 2) footer.append(button("Επόμενο κουίζ →", "nl-quiz-button primary", () => {
        if (!state.states[index].solved) return;
        state.currentRound = index + 1;
        if (layout) host.scrollTop = 0;
        publish(); render();
        const heading = host.querySelector(".nl-gps-title"); if (heading) heading.focus({ preventScroll: true });
      }));
      else {
        const label = typeof options.continueLabel === "function" ? options.continueLabel() : options.continueLabel;
        const next = button(label || "Συνεχίζω τη θεωρία", "nl-quiz-button primary", () => {
          if (state.solved && typeof options.onContinue === "function") options.onContinue();
        });
        next.setAttribute("data-checkpoint-continue", "");
        footer.append(next);
        if (typeof options.onNewPractice === "function") footer.append(button(options.newPracticeLabel || "Άλλη τριάδα για εξάσκηση", "nl-quiz-button secondary", options.onNewPractice));
        if (typeof options.onOtherGame === "function") footer.append(button(options.otherGameLabel || "Άλλο παιχνίδι", "nl-quiz-button secondary", options.onOtherGame));
      }
      return footer;
    }
    async function render(revealResult) {
      if (destroyed) return;
      const token = ++loadingToken, index = state.currentRound, entry = set.rounds[index], roundState = state.states[index];
      ready(false); loading = true;
      numberObserver?.disconnect(); numberObserver = null;
      const identity = node("div", "nl-game-identity nl-gps-identity");
      const logo = node("img", "nl-game-logo nl-gps-logo");
      logo.src = new URL("../games/assets/molecular-gps/molecular-gps-logo.png", moduleURL || global.document.baseURI).href;
      logo.alt = ""; logo.setAttribute("aria-hidden", "true");
      const title = node("h1", "nl-game-title nl-gps-title", "Μοριακό GPS"); title.tabIndex = -1;
      identity.append(logo, title);
      const mission = node("p", "nl-game-mission nl-gps-mission", "Εντόπισε και αρίθμησε την κύρια αλυσίδα.");
      const prompt = node("p", "nl-gps-prompt", "Επίλεξε τα άτομα C με τη σειρά που θέλεις να τα αριθμήσεις.");
      const nameCard = node("section", "nl-gps-name-card"); nameCard.setAttribute("aria-label", "Όνομα της ένωσης");
      nameCard.append(node("p", "nl-gps-name-label", "Το όνομα της ένωσης"), node("p", "nl-game-stimulus-name nl-gps-name", entry.name));
      const count = node("p", "nl-gps-round-count", "Κουίζ " + (index + 1) + "/3"); count.setAttribute("aria-label", "Κουίζ " + (index + 1) + " από 3");
      const moleculePanel = node("section", "nl-gps-molecule-panel");
      moleculePanel.append(node("h2", "nl-gps-panel-title", "Η δομή στο επίκεντρο"));
      const svgHost = node("div", "nl-gps-svg-host nl-game-stimulus-formula"); svgHost.setAttribute("role", "group"); svgHost.setAttribute("aria-label", "Ανεπτυγμένος τύπος. Επίλεξε άτομα C με τη σειρά της αρίθμησης.");
      moleculePanel.append(svgHost, node("p", "nl-gps-route-readout", "Διαδρομή κύριας αλυσίδας"), routeText(roundState.path));
      const liveNote = node("p", "nl-gps-live-note"); liveNote.setAttribute("role", "status"); liveNote.setAttribute("aria-live", "polite");
      const answerPanel = node("section", "nl-gps-answer-panel");
      answerPanel.append(node("h2", "nl-gps-panel-title", "Χάραξε την κύρια αλυσίδα"), node("p", "nl-gps-hint", "Ο πρώτος αριθμός εμφανίζεται στο άτομο C που επιλέγεις πρώτο."), liveNote);
      const controls = node("div", "nl-gps-controls");
      const clear = button("Καθαρισμός διαδρομής", "nl-quiz-button secondary", () => {
        const current = state.states[index]; if (current.solved) return;
        state.states[index] = { path: [], attempts: current.attempts, submitted: false, solved: false }; publish(); render();
      }); clear.disabled = roundState.solved || !roundState.path.length;
      const check = button("Έλεγχος", "nl-quiz-button primary", () => {
        if (!state.states[index].path.length || state.states[index].solved) return;
        const current = state.states[index], result = engine().grade(entry, current.path);
        state.states[index] = { path: current.path.slice(), attempts: current.attempts + 1, submitted: true, solved: result.correct, numbering: 2 };
        if (result.correct && index < 2) state.currentRound = index;
        state.solved = state.states.every(value => value.solved);
        publish(); render(true);
        if (state.solved && typeof options.onSolved === "function") options.onSolved({ kind: "correct" }, clone(state));
      });
      check.disabled = !roundState.path.length || roundState.solved;
      const undo = button("Αναίρεση", "nl-quiz-button secondary", () => {
        const current = state.states[index]; if (current.solved || !current.path.length) return;
        const path = current.path.slice(0, -1);
        state.states[index] = { path, attempts: current.attempts, submitted: false, solved: false };
        publish(); render();
        host.querySelector(".nl-gps-controls button:not([disabled])")?.focus();
      });
      undo.disabled = roundState.solved || !roundState.path.length;
      controls.append(undo, clear, check); answerPanel.append(controls);
      const feedback = feedbackBox(entry, roundState); if (feedback) answerPanel.append(feedback);
      if (roundState.solved) answerPanel.append(actions(index));
      const stage = node("div", "nl-gps-stage"); stage.append(moleculePanel, answerPanel);
      host.replaceChildren(identity, mission, prompt, nameCard, count, stage);
      host.setAttribute("aria-busy", "true"); progress({ current: index + 1, total: 3 });
      try {
        if (loadedId !== entry.moleculeId || !loadedSVG) {
          const svg = await engine().loadSVG(entry);
          if (destroyed || token !== loadingToken) return;
          loadedSVG = svg; loadedId = entry.moleculeId;
        }
        if (destroyed || token !== loadingToken) return;
        updateSVG(stage, entry, roundState);
        host.removeAttribute("aria-busy"); loading = false;
        if (roundState.solved && index === 2 && state.solved) ready(true);
        layout?.refresh();
        if (layout && revealResult === true && feedback) {
          global.requestAnimationFrame(() => {
            if (destroyed || token !== loadingToken) return;
            const bounds = host.getBoundingClientRect();
            const top = feedback.getBoundingClientRect().top;
            const bottom = (answerPanel.querySelector(".nl-gps-actions") || feedback).getBoundingClientRect().bottom;
            const delta = Math.min(top - bounds.top - 4, bottom - bounds.bottom + 4);
            if (delta > 0) host.scrollTop += Math.ceil(delta);
          });
        }
      } catch (error) {
        if (destroyed || token !== loadingToken) return;
        showError("Το μόριο δεν φορτώθηκε ή δεν επαληθεύτηκε. Η πρόοδός σου διατηρήθηκε.");
      }
    }
    publish(); render();
    return { destroy() {
      if (destroyed) return; destroyed = true; loadingToken++; ready(false); progress(null);
      numberObserver?.disconnect();
      layout?.destroy();
      if (layout) host.style.removeProperty("--nl-gps-drawing-limit");
      host.classList.remove("nl-gps-host"); host.removeAttribute("aria-busy"); host.replaceChildren();
    } };
  }
  global.NameleculeMolecularGPSLesson = Object.freeze({ version: VERSION, restore, snapshot, mount });
})(typeof window !== "undefined" ? window : globalThis);

/* Επέκταση της αυτόνομης εξάσκησης μέσω των εγκεκριμένων συνταγών του Συνεργείου. */
(function (global) {
  if (new URLSearchParams(location.search).get("unified") !== "1") return;
  const host = document.getElementById("game-root");
  const engine = global.NameleculeRepairEngine;
  const banks = global.NameleculeCheckpointBanks;
  const provider = global.NameleculeGeneratedRepairCheckpoint;
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const content = document.createElement("section");
  const exercise = document.createElement("div");
  let currentView, request = 0;
  const input = new Map();
  const labels = {
    "alkenes":"Αλκένια", "alkynes":"Αλκίνια", "alkadienes":"Αλκαδιένια", "enynes":"Αλκενίνια",
    "ether":"Αιθέρες", "aldehyde":"Αλδεΰδες", "ketone":"Κετόνες", "carboxylicAcid":"Καρβοξυλικά οξέα"
  };

  function make(tag, text) {
    const el = document.createElement(tag);
    el.textContent = text;
    return el;
  }
  function button(text, fn) {
    const el = make("button", text);
    el.type = "button";
    el.className = "secondary";
    el.addEventListener("click", fn);
    return el;
  }
  function oldLink() {
    const el = make("a", "Αλκάνια και προηγούμενη εξάσκηση");
    el.href = "name-repair.html";
    return el;
  }
  function identity(buffer) {
    return Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2,"0")).join("");
  }
  async function candidates(bank, level, rows) {
    const ids = bank.levelBands[level];
    const tested = await Promise.all(ids.map(async id => {
      const row = rows.get(id), spec = bank.repair[id];
      if (!row?.forms.expanded || row.classification.seriesKey !== bank.series ||
        !bank.structures[id]?.asset || !spec || !row.parts[spec.slot] || row.parts[spec.slot] === spec.wrong) return null;
      const digest = identity(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(row.mol)));
      return digest === banks.expectedSourceSHA256(bank, id) ? id : null;
    }));
    return tested.filter(Boolean);
  }
  async function roundsFor(bank, level, seed) {
    if (!input.has(bank.id)) input.set(bank.id, provider.loadCanonicalInput(undefined, bank.id).catch(error => {
      input.delete(bank.id);
      throw error;
    }));
    const canonical = await input.get(bank.id);
    return banks.repairSet(bank, level, seed, canonical).rounds.map(engine.validateRoundData);
  }
  async function play(bank, level, epoch, fresh = false) {
    status.textContent = "Ετοιμάζονται οι επαληθευμένες δομές.";
    content.hidden = true;
    const key = "namelecule-unified-repair-v1/" + bank.catalog.revision + "/" + level;
    try {
      let stored = null;
      if (!fresh) {
        try { stored = JSON.parse(sessionStorage.getItem(key) || "null"); } catch (_) {}
      }
      const seed = /^\d{1,10}$/.test(stored?.seed || "") ? stored.seed : String(crypto.getRandomValues(new Uint32Array(1))[0]);
      const rounds = await roundsFor(bank, level, seed);
      if (epoch !== request) return;
      const valid = stored && stored.seed === seed && Array.isArray(stored.ids) &&
        JSON.stringify(stored.ids) === JSON.stringify(rounds.map(round => round.moleculeId));
      const states = rounds.map((round,i) => engine.restoreRoundState(round, valid ? stored.states?.[i] : null));
      let position = states.findIndex(state => !state.solved);
      const save = () => {
        try { sessionStorage.setItem(key, JSON.stringify({revision:bank.catalog.revision,seed, ids:rounds.map(round=>round.moleculeId), states})); }
        catch (_) { /* Η προσπάθεια παραμένει στη μνήμη της καρτέλας. */ }
      };
      function show() {
        currentView?.destroy();
        exercise.replaceChildren();
        if (position < 0 || position >= rounds.length) {
          status.textContent = "Ολοκλήρωσες τις τρεις διαφορετικές επισκευές.";
          exercise.append(button("Νέα εξάσκηση", () => { play(bank,level,++request,true); }),
            button("Επιλογή ενότητας", select));
          return;
        }
        const index = position, round = rounds[index];
        const panel = document.createElement("div");
        exercise.append(button("Επιλογή ενότητας", select), panel);
        status.textContent = "Επισκευή " + (index + 1) + " από " + rounds.length;
        currentView = global.NameleculeRepairGame.mountRound(panel,{
          ...global.NameleculeRepairGame.presentationForRound(round,{difficulty:"basic"}),
          initialState:states[index], assetBase:"", continueLabel:"Συνέχεια",
          onStateChange(state) { states[index] = state; save(); },
          onContinue() {
            if (states[index].solved) { position += 1; show(); }
          }
        });
      }
      function select() {
        request += 1;
        currentView?.destroy();
        currentView = null;
        exercise.replaceChildren();
        content.hidden = false;
        status.textContent = "Διάλεξε ενότητα και επίπεδο.";
      }
      save();
      show();
    } catch (error) {
      if (epoch !== request) return;
      status.textContent = "Η εγκεκριμένη τριάδα δεν φορτώθηκε.";
      content.hidden = false;
    }
  }
  async function start() {
    host.replaceChildren(make("h1","Συνεργείο ονομάτων"), oldLink(), status, content, exercise);
    status.textContent = "Ελέγχεται η κοινή βιβλιοθήκη.";
    try {
      const library = global.NameleculeUnifiedLibrary;
      const rows = new Map((await library.ready()).map(row => [row.id,row]));
      const eligible = new Set();
      for (const bank of banks.list().filter(bank => bank.games.includes("repair"))) {
        const section = document.createElement("section");
        const kind = bank.id.startsWith("other-") ? " · Άλλες ενώσεις" :
          bank.id.startsWith("saturated-") ? " · Κορεσμένες ενώσεις" : "";
        section.append(make("h2",labels[bank.series] + kind));
        for (const level of [1,2,3]) {
          const ids = await candidates(bank, level, rows);
          if (ids.length !== 3) continue;
          ids.forEach(id => eligible.add(id));
          const control = button("Επίπεδο " + level + " — " + ids.length + " διαθέσιμα μόρια",() => play(bank,level,++request));
          control.dataset.pool = ids.join(",");
          control.dataset.source = bank.id;
          control.dataset.level = level;
          section.append(control);
        }
        if (section.childElementCount > 1) content.append(section);
      }
      const decisions = await library.assess(row => library.review("repair",row,eligible));
      const count = decisions.filter(entry => entry.decision.accepted).length;
      status.textContent = count + " μοναδικά μόρια στις πρόσθετες ενότητες. Διάλεξε ενότητα και επίπεδο.";
    } catch (error) {
      status.textContent = "Η κοινή βιβλιοθήκη δεν φορτώθηκε.";
    }
  }
  start();
})(window);

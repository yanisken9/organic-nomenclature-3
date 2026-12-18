/* Αυτόνομη πρόσβαση στις εγγενείς αποστολές των επαληθευμένων μαθημάτων. */
(function (global) {
  "use strict";
  const params = new URLSearchParams(location.search);
  if (global.parent !== global || params.has("lessonSession")) return;
  const sources = global.NameleculeUnifiedNativeSources;
  const provider = global.NameleculeGeneratedRepairCheckpoint;
  const lesson = global.NameleculeMolecularDetectiveLesson;
  const host = document.getElementById("unified-detective-families");
  const practice = document.getElementById("unified-detective-practice");
  const roundHost = document.getElementById("unified-detective-round");
  const legacy = document.getElementById("game");
  const back = document.getElementById("unified-detective-back");
  let controller, mounted, returnTo;
  function leave() {
    controller?.abort();
    mounted?.destroy(); mounted = null;
    practice.hidden = true;
    legacy.hidden = false;
    returnTo?.focus();
  }
  async function start(group, level, fresh) {
    controller?.abort();
    mounted?.destroy(); mounted = null;
    const request = new AbortController();
    controller = request;
    legacy.hidden = true;
    practice.hidden = false;
    back.focus();
    roundHost.textContent = "Επαληθεύουμε την τριάδα αποστολών…";
    try {
      const {catalogRevision} = group.levels.get(level).recipe;
      const input = await provider.loadCanonicalInput(request.signal, catalogRevision);
      if (request.signal.aborted) return;
      const key = ["namelecule-unified-detective", group.source, catalogRevision, level].join(":");
      let prior;
      try { prior = JSON.parse(localStorage.getItem(key)); } catch (_) {}
      const previousSeed = prior && typeof prior.seed === "string" && /^[0-9]{1,20}$/.test(prior.seed) ? prior.seed : null;
      const seed = fresh ? provider.freshSeed(previousSeed) : previousSeed || provider.freshSeed(null);
      const round = sources.roundFor(group, level, seed);
      const entries = lesson.getSet(round, seed, input, true).rounds;
      const ids = entries.map(entry => entry.snapshot.moleculeId);
      const missions = entries.map(entry => entry.mission.id);
      if (!fresh && prior?.moleculeIds && (JSON.stringify(prior.moleculeIds) !== JSON.stringify(ids) ||
          JSON.stringify(prior.missionIds) !== JSON.stringify(missions)))
        throw new Error("Η σειρά των αποθηκευμένων αποστολών δεν συμφωνεί με την πηγή.");
      const initialState = lesson.restore(round, fresh || !previousSeed ? {version: 1, seed, currentRound: 0, states: [null, null, null]} : prior, input, true);
      mounted = lesson.mount(roundHost, {
        round, input, initialState, continueLabel: "Επιστροφή στις σειρές",
        onStateChange(state) { try { localStorage.setItem(key, JSON.stringify({ ...state, moleculeIds: ids, missionIds: missions })); } catch (_) {} },
        onContinue: leave, onNewPractice() { start(group, level, true); }
      }, true);
    } catch (_) {
      if (!request.signal.aborted) roundHost.textContent = "Η εγκεκριμένη αποστολή δεν φορτώθηκε. Η αποθηκευμένη προσπάθεια διατηρήθηκε.";
    }
  }
  back.addEventListener("click", leave);
  global.addEventListener("pagehide", leave, {once: true});
  sources.groupsFor("detective").then(groups => {
    for (const group of groups) {
      // Ο υπάρχων αυτόνομος επιλογέας διαθέτει τα επίπεδα Αλκανίων.
      if (group.source === "enriched") continue;
      const details = document.createElement("details");
      details.dataset.source = group.source;
      const title = document.createElement("summary");
      const ids = new Set([...group.levels.values()].flatMap(level => level.ids));
      title.textContent = group.label + " — " + ids.size + " διαθέσιμα μόρια";
      details.append(title);
      for (const [level, data] of group.levels) {
        const action = document.createElement("button");
        action.dataset.level = String(level);
        action.dataset.ids = JSON.stringify(data.ids);
        action.type = "button"; action.className = "secondary";
        action.textContent = group.policy.label(level) + " — " + data.ids.length + " διαθέσιμα μόρια";
        action.addEventListener("click", () => { returnTo = action; start(group, level, false); });
        details.append(action);
      }
      host.append(details);
    }
    host.hidden = !host.childElementCount;
  }).catch(() => { host.hidden = true; });
})(window);

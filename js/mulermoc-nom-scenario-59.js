// mulermoc-nom-scenario-54.js
// Didactic scenarios — linear snapshot sequences (additive module, since v44).
// Drives the core/molview/teaching layers through their public entry points;
// modifies no layer logic.
// Disabled by default: without ?scenario / ?present / #step the page behaves
// exactly like the plain naming app.

var MuLERMoCScenario = {
  SUPPORTED_VERSION: 2,
  steps: [], // legacy mirror of the active scenario (kept in sync; use fScenarioActive())
  index: 0, // legacy mirror of active.index
  title: "untitled-scenario", // legacy mirror of active.title
  author: "Unknown", // legacy mirror of active.author
  created: null, // legacy mirror of active.created (ISO timestamp)
  menuPick: [], // legacy mirror of active.menuPick
  scenarios: [], // multi-scenario: [{id, title, steps[], index, menuPick[]}]
  activeId: null, // explicit active card; Save/pick/Present follow it
  presentId: null, // scenario being presented (set on Play, cleared on Exit)
  seq: 0, // scenario id sequence
  present: false,
  returnToTheoryLibrary: false, // library-launched lessons return there on Exit/Esc
  ready: false,
  applyToken: 0, // S2: bumped per fScenarioApply; stale async follow-ups abort
  checkpointPreparation: null, // cancellable async receipt validation, before changing live step
  checkpointApplied: null, // transient {scenario, index}; blocked navigation never reapplies the viewer
  pending3D: null, // S2: {token, mol, step, done} — name click waits for 3D parse
  authorSettings: null, // pre-Present checkbox states, restored on Exit
  nameBoxLayoutContext: null, // live render context: null = normal v54, 1 = legacy, 2 = v54
  menuPickMode: false, // authoring: show pick checkboxes in the left menu
  authoring: false, // authoring mode: bar + panels + pick UI (off by default)
  authoringOpened: false, // session-only reload warning survives closing the author bar
  pinned: false, // authoring pin-dock: bar docked in-flow at the row's right end (live-only, never in step JSON)
  pinPref: true, // remembered authoring pin choice (default pinned; panel stays closed until opened; live-only, session-scoped, never in step JSON)
  maxEmptyScenarios: 3, // adjustable cap on step-less cards (scNew locks at cap)
  defaultScenarioUrl: "scenarios/Αλκάνια-Αιθάνιο-τεστ.scenario.json", // preloaded as S1 at boot (S2 stays empty); ?scenario= deep links skip this
};

// ── multi-scenario state manager ─────────────────────────────────────
// Each scenario card: {id, title, author, created, steps[], index, menuPick[]}.
// The legacy singletons (MuLERMoCScenario.steps/title/index/menuPick)
// mirror the active card so older playback paths keep working.

// Scenario metadata (v52, additive — no scenarioVersion bump):
// `author` is free text, blank/absent → "Unknown"; `created` is the ISO
// timestamp stamped when the card is created (New/Import) and preserved on
// import when the file carries a valid one.
function fScenarioNowIso() {
  try {
    return new Date().toISOString();
  } catch (e) {
    return null;
  }
}
function fScenarioValidAuthor(v) {
  if (typeof v !== "string") return "Unknown";
  var s = v.replace(/^\s+|\s+$/g, "");
  if (!s) return "Unknown";
  return s.length > 120 ? s.slice(0, 120) : s;
}
function fScenarioValidCreated(v) {
  if (typeof v !== "string" || !v) return null;
  var d = new Date(v);
  if (isNaN(d.getTime())) return null;
  return d.toISOString();
}

// Checkpoints are mandatory authored content. Presence is checked locally so
// an unavailable controller can never silently turn a lesson into plain theory.
function fScenarioHasCheckpoints(scen) {
  return !!(scen && Array.isArray(scen.steps) && scen.steps.some(function (step) {
    return !!step && Object.prototype.hasOwnProperty.call(step, "checkpoint");
  }));
}
function fScenarioCheckpointApi(scen) {
  if (!fScenarioHasCheckpoints(scen)) return null;
  var api = window.NameleculeQuizCheckpoints;
  if (!api || ["validateCheckpoint", "resolveTarget", "onStep", "onExit", "isComplete", "hasCheckpoints"].some(function (key) {
    return typeof api[key] !== "function";
  })) throw new Error("Το υποχρεωτικό κουίζ δεν είναι διαθέσιμο. Ανανέωσε το μάθημα.");
  return api;
}
function fScenarioIsAuthorPreview(scen) {
  var api = window.NameleculeQuizCheckpoints;
  return !!(api && typeof api.isPreview === "function" && api.isPreview(scen));
}
function fScenarioEndAuthorPreview() {
  var api = window.NameleculeQuizCheckpoints;
  if (api && typeof api.endPreview === "function") api.endPreview();
}
function fScenarioResolveCheckpointTarget(scen, requested) {
  var api = fScenarioCheckpointApi(scen);
  if (!api) return requested;
  // Validate again for in-memory authoring changes as well as imported files.
  scen.steps.forEach(function (step) {
    if (step && Object.prototype.hasOwnProperty.call(step, "checkpoint")) api.validateCheckpoint(step.checkpoint);
  });
  if (fScenarioIsAuthorPreview(scen)) return requested;
  var target = api.resolveTarget(scen, requested);
  if (typeof target !== "number" || !isFinite(target) || target !== Math.floor(target) || target < 0 || target > requested) {
    throw new Error("Δεν ήταν δυνατός ο έλεγχος του υποχρεωτικού κουίζ.");
  }
  return target;
}
function fScenarioCheckpointError(error) {
  if (window.fLessonLoadingDone) window.fLessonLoadingDone(true);
  fScenarioToast(error && error.message ? error.message : "Το υποχρεωτικό κουίζ δεν είναι διαθέσιμο.");
}

// Only generated checkpoints need asynchronous restoration. Keep ordinary
// lessons/authored rounds synchronous; never apply a different viewer snapshot
// while canonical answers are being reconstructed.
function fScenarioCancelCheckpointPreparation() {
  var pending = MuLERMoCScenario.checkpointPreparation;
  MuLERMoCScenario.checkpointPreparation = null;
  if (!pending) return;
  pending.controller.abort();
  if (pending.panel) pending.panel.remove();
}
function fScenarioCheckpointContent(scen) {
  return JSON.stringify({ title: scen.title, author: scen.author, steps: scen.steps });
}
function fScenarioPrepareCheckpointTarget(scen, requested, resume) {
  fScenarioCancelCheckpointPreparation();
  var api = fScenarioCheckpointApi(scen);
  if (fScenarioIsAuthorPreview(scen)) return false;
  if (!api || typeof api.prepareTarget !== "function") return false;
  var controller = new AbortController();
  var work = api.prepareTarget(scen, requested, { signal: controller.signal });
  if (!work) return false;
  // A native quiz modal must not cover the pending Retry/Exit surface.
  api.onExit();
  var request = { scenario: scen, content: fScenarioCheckpointContent(scen),
    controller: controller, requested: requested, resume: resume, panel: null };
  MuLERMoCScenario.checkpointPreparation = request;
  var panel = document.createElement("section");
  panel.id = "scCheckpointPreparation";
  panel.className = "lesson-checkpoint-preparation";
  panel.setAttribute("aria-label", "Έλεγχος προόδου κουίζ");
  var status = document.createElement("p");
  status.setAttribute("role", "status");
  status.textContent = "Ελέγχουμε τις αποθηκευμένες επισκευές…";
  var actions = document.createElement("div");
  actions.className = "lesson-checkpoint-preparation-actions";
  var retry = document.createElement("button");
  retry.type = "button";
  retry.className = "nl-quiz-button";
  retry.textContent = "Δοκίμασε ξανά";
  retry.hidden = true;
  var exit = document.createElement("button");
  exit.type = "button";
  exit.className = "nl-quiz-button";
  exit.textContent = "Έξοδος από το μάθημα";
  exit.onclick = fScenarioExitPresent;
  actions.append(retry, exit);
  panel.append(status, actions);
  // Buttons inside this surface must not also trigger presentation shortcuts.
  panel.addEventListener("keydown", function (event) {
    if (event.key === "Escape") { event.preventDefault(); fScenarioExitPresent(); }
    event.stopPropagation();
  });
  var loadingHost = document.documentElement.classList.contains("lesson-loading") &&
    document.getElementById("lessonLoading");
  if (loadingHost) panel.classList.add("is-cold");
  (loadingHost || document.body).appendChild(panel);
  request.panel = panel;
  var next = document.getElementById("scNext");
  if (next) { next.disabled = true; next.setAttribute("aria-disabled", "true"); }
  // Cold startup remains behind its loading screen until Go applies the
  // resolved snapshot. Status/Retry/Exit live inside that screen meanwhile.
  function current() {
    return MuLERMoCScenario.checkpointPreparation === request && !controller.signal.aborted &&
      fScenarioGet(scen.id) === scen && fScenarioCheckpointContent(scen) === request.content;
  }
  function discardStale() {
    if (MuLERMoCScenario.checkpointPreparation === request) {
      fScenarioCancelCheckpointPreparation();
      fScenarioPlayUi();
    }
  }
  retry.onclick = function () { if (current()) resume(); else discardStale(); };
  Promise.resolve(work).then(function () {
    if (!current()) { discardStale(); return; }
    fScenarioCancelCheckpointPreparation();
    resume();
  }, function (error) {
    if (!current()) { discardStale(); return; }
    panel.classList.add("is-error");
    status.textContent = "Δεν ήταν δυνατός ο έλεγχος της προόδου. Δοκίμασε ξανά ή βγες από το μάθημα.";
    retry.hidden = false;
    retry.focus({ preventScroll: true });
  });
  return true;
}

// Name-box identities are an authored contract (including hidden groups and
// replayed highlights). Old snapshots predate the v54 split pieces; preserve
// their slot semantics without changing the saved source JSON. The version is
// additive within scenarioVersion 1 and follows the step through export/import.
function fScenarioValidNameBoxLayout(v, step) {
  if (v === 1 || v === 2) return v;
  // Imported upstream v53/v54 snapshots may already use split-piece IDs
  // without this local compatibility marker. Their explicit semantics win.
  if (typeof v === "undefined" && step) {
    var mode = step.nameAnalysisMode || "";
    if (/^compBranch(Sub|Loc)\d+$/.test(mode) || mode === "compSuffixLocants") return 2;
    if (step.styleName && ["hidden", "gone"].some(function (field) {
      var ids = step.styleName[field];
      return Array.isArray(ids) && ids.some(function (id) {
        return /^comp3(loc|b)\d*$/.test(id) || id === "comp9loc";
      });
    })) return 2;
  }
  return 1;
}
function fScenarioUseLegacyNameBoxes() {
  return MuLERMoCScenario.nameBoxLayoutContext === 1;
}
function fScenarioClearNameBoxLayout() {
  MuLERMoCScenario.nameBoxLayoutContext = null;
}

// After returning from a fused legacy view, an old group selection must not
// silently acquire the meaning of the first newly split piece. Inspect the
// rendered contract rather than guessing from molecule-specific cases.
function fScenarioInvalidateChangedNameBoxSelection(previousLayout) {
  if (previousLayout !== 1 || fScenarioUseLegacyNameBoxes()) return;
  try {
    var splitBranch = nameAnalysisMode === "compSecondSub2" &&
      typeof fSplitBranchPiecesActive === "function" && fSplitBranchPiecesActive();
    var splitSuffix = nameAnalysisMode === "compSuffix" &&
      typeof fSplitSuffixLocantsActive === "function" && fSplitSuffixLocantsActive();
    if (!splitBranch && !splitSuffix) return;
    nameAnalysisMode = "none";
    $(".nameCompBox").removeClass("selected");
    if (typeof fClearHighlights === "function") fClearHighlights();
    if (typeof fUpdateSVG === "function") fUpdateSVG();
    if (typeof fExplainNameComp === "function") fExplainNameComp();
  } catch (eLayout) { /* naming layer unavailable */ }
}
function fScenarioNewId() {
  MuLERMoCScenario.seq = (MuLERMoCScenario.seq || 0) + 1;
  return "s" + MuLERMoCScenario.seq;
}
function fScenarioGet(id) {
  for (var i = 0; i < MuLERMoCScenario.scenarios.length; i++) {
    if (MuLERMoCScenario.scenarios[i].id === id) return MuLERMoCScenario.scenarios[i];
  }
  return null;
}
function fScenarioSyncLegacy() {
  var a = fScenarioActive();
  if (!a) return;
  MuLERMoCScenario.steps = a.steps;
  MuLERMoCScenario.index = a.index;
  MuLERMoCScenario.title = a.title;
  MuLERMoCScenario.author = a.author;
  MuLERMoCScenario.created = a.created;
  MuLERMoCScenario.menuPick = a.menuPick;
}
function fScenarioActive() {
  var a = MuLERMoCScenario.activeId ? fScenarioGet(MuLERMoCScenario.activeId) : null;
  if (a) return a;
  if (MuLERMoCScenario.scenarios.length) {
    MuLERMoCScenario.activeId = MuLERMoCScenario.scenarios[0].id;
    fScenarioSyncLegacy();
    return MuLERMoCScenario.scenarios[0];
  }
  return fScenarioNew("untitled-scenario", true);
}
function fScenarioPresent() {
  var p = MuLERMoCScenario.presentId ? fScenarioGet(MuLERMoCScenario.presentId) : null;
  return p || fScenarioActive();
}
// Corresponding rule titles in the supported theory presentations.
// Keep the corresponding rule title available; its table opens only by request.
function fScenarioShowComponentRule(mode) {
  if (!MuLERMoCScenario.present) return false;
  var lesson = fScenarioPresent();
  return !!lesson && [
    "Αλκάνια-Ονοματολογία και διακλαδώσεις",
    "Αλκάνια · Δύο μέρη με Συνεργείο ονομάτων",
    "Αλκένια-Ονοματολογία και διακλαδώσεις",
    "Αλκίνια-Ονοματολογία και διακλαδώσεις",
    "Αλκαδιένια-Ονοματολογία και διακλαδώσεις",
    "Ονοματολογία Αλκενινίων",
    "Κορεσμένες μονοσθενείς αλκοόλες",
    "Άλλες αλκοόλες",
    "Ονοματολογία Κορεσμένων Μονοαιθέρων",
    "Κορεσμένες μονοσθενείς αλδεΰδες",
    "Άλλες αλδεΰδες",
    "Κορεσμένες μονοσθενείς κετόνες",
    "Άλλες κετόνες",
    "Κορεσμένα μονοκαρβοξυλικά οξέα",
    "Άλλα καρβοξυλικά οξέα"
  ].indexOf(lesson.title) !== -1 &&
    /^(compCarbonsCount|compBondType|compSuffix|compSecondSub1|compSecondSub2|compNumber1|compNumber2|compBondType2|compBondPos|compEndNumber|compAcidNumber3|compAcidSub3)$/.test(mode || "");
}

// Optional authored reference, off for every step that does not request it.
function fScenarioShowAlkoxyRule() {
  if (!MuLERMoCScenario.present) return false;
  var lesson = fScenarioPresent(), step = lesson && lesson.steps[lesson.index];
  return !!(step && step.show && step.show.alkoxyRule === true);
}

function fScenarioNew(title, silent) {
  fScenarioCancelCheckpointPreparation();
  fScenarioEndAuthorPreview();
  var scen = {
    id: fScenarioNewId(),
    title: title || ("scenario-" + (MuLERMoCScenario.seq)),
    author: "Unknown",
    created: fScenarioNowIso(),
    steps: [],
    index: 0,
    menuPick: [],
    showStepNumbers: true,
    reserveTitleSpace: false
  };
  MuLERMoCScenario.scenarios.push(scen);
  MuLERMoCScenario.activeId = scen.id;
  fScenarioSyncLegacy();
  if (!silent) {
    fScenarioBuildPanels();
    fScenarioPaintPickUi();
  }
  return scen;
}
function fScenarioDelete(id) {
  fScenarioCancelCheckpointPreparation();
  fScenarioEndAuthorPreview();
  var i;
  for (i = 0; i < MuLERMoCScenario.scenarios.length; i++) {
    if (MuLERMoCScenario.scenarios[i].id === id) break;
  }
  if (i >= MuLERMoCScenario.scenarios.length) return;
  MuLERMoCScenario.scenarios.splice(i, 1);
  if (!MuLERMoCScenario.scenarios.length) {
    MuLERMoCScenario.activeId = null;
    fScenarioActive();
  } else if (MuLERMoCScenario.activeId === id) {
    MuLERMoCScenario.activeId = MuLERMoCScenario.scenarios[Math.max(0, i - 1)].id;
  }
  fScenarioSyncLegacy();
  fScenarioBuildPanels();
  fScenarioPaintPickUi();
}
function fScenarioSetActive(id) {
  fScenarioCancelCheckpointPreparation();
  var s = fScenarioGet(id);
  if (!s) return;
  if (!fScenarioIsAuthorPreview(s)) fScenarioEndAuthorPreview();
  MuLERMoCScenario.activeId = id;
  fScenarioSyncLegacy();
  fScenarioPaintPickUi();
  var panels = document.querySelectorAll(".scenarioPanel");
  for (var i = 0; i < panels.length; i++) {
    panels[i].classList.toggle("active", panels[i].getAttribute("data-scenario-id") === id);
  }
}
function fScenarioPanelFor(id) {
  return document.querySelector('.scenarioPanel[data-scenario-id="' + id + '"]');
}

// nameAnalysisMode -> name-box id (reverse of the .nameCompBox click map
// in mulermoc-nom-teaching-53.js). comp10/11 depend on chemical class;
// verified after triggering, mismatch falls back to "none".
var fScenarioModeToCompId = {
  compNumber1: "comp0",
  compSecondSub1: "comp1",
  compNumber2: "comp2",
  compSecondSub2: "comp3",
  compAcidNumber3: "acidPrefixNumber3",
  compAcidSub3: "acidPrefixSub3",
  compBondPos: "comp4",
  compCarbonsCount: "comp5",
  compBondType: "comp6",
  compEndNumber: "comp7",
  compBondType2: "comp8",
  compSuffix: "comp9",
  compSuffixLocants: "comp9loc",
  compBranchSub1: "comp3",
  compBranchLoc2: "comp3loc",
  compBranchSub2: "comp3b",
  commonAlkyl1: "comp10",
  esterAlkyl: "comp10",
  commonAlkyl2: "comp11",
  esterEster: "comp11",
  commonEther: "comp12",
};

// S3: older saved scenarios may carry a legacy leading space (" compSecondSub1/2").
// Normalize before comparing or looking up so capture → apply → click
// survives trimming on either side.
function fScenarioNormMode(m) {
  return String(m == null ? "none" : m).replace(/^\s+|\s+$/g, "");
}

function fScenarioCompIdFor(mode) {
  if (Object.prototype.hasOwnProperty.call(fScenarioModeToCompId, mode)) {
    return fScenarioModeToCompId[mode];
  }
  var n = fScenarioNormMode(mode);
  for (var k in fScenarioModeToCompId) {
    if (Object.prototype.hasOwnProperty.call(fScenarioModeToCompId, k) &&
      fScenarioNormMode(k) === n) {
      return fScenarioModeToCompId[k];
    }
  }
  return null;
}

function fScenarioG(name, fallback) {
  // Eval-free live-state reader (T3 hardening). Explicit whitelist over the
  // cross-file globals declared in mulermoc-nom-core/molview-50.js; unknown
  // names yield the fallback (same contract as the old eval version).
  try {
    switch (name) {
      case "selectedMol": return typeof selectedMol !== "undefined" ? selectedMol : fallback;
      case "currentMolName": return typeof currentMolName !== "undefined" ? currentMolName : fallback;
      case "mode2D": return typeof mode2D !== "undefined" ? mode2D : fallback;
      case "mainChainMode": return typeof mainChainMode !== "undefined" ? mainChainMode : fallback;
      case "etherNamingMode": return typeof etherNamingMode !== "undefined" ? etherNamingMode : fallback;
      case "substNamingMode": return typeof substNamingMode !== "undefined" ? substNamingMode : fallback;
      case "nameAnalysisMode": return typeof nameAnalysisMode !== "undefined" ? nameAnalysisMode : fallback;
      case "svgAtomColors2DFlag": return typeof svgAtomColors2DFlag !== "undefined" ? svgAtomColors2DFlag : fallback;
      case "atomColorMode2D": return typeof atomColorMode2D !== "undefined" ? atomColorMode2D : fallback;
      case "molZoom2D": return typeof molZoom2D !== "undefined" ? molZoom2D : fallback;
      case "viewerMaxH": return typeof viewerMaxH !== "undefined" ? viewerMaxH : fallback;
      case "viewerBothH": return typeof viewerBothH !== "undefined" ? viewerBothH : fallback;
      case "mainChainPoolIdx": return typeof mainChainPoolIdx !== "undefined" ? mainChainPoolIdx : fallback;
      case "nameSettingsFlag": return typeof nameSettingsFlag !== "undefined" ? nameSettingsFlag : fallback;
      case "narrateAnalysisFlag": return typeof narrateAnalysisFlag !== "undefined" ? narrateAnalysisFlag : fallback;
      case "vis3D": return typeof vis3D !== "undefined" ? vis3D : fallback;
      case "rotateFlag": return typeof rotateFlag !== "undefined" ? rotateFlag : fallback;
      case "hydrogens3DFlag": return typeof hydrogens3DFlag !== "undefined" ? hydrogens3DFlag : fallback;
      case "atomSymbols3DFlag": return typeof atomSymbols3DFlag !== "undefined" ? atomSymbols3DFlag : fallback;
      default: return fallback;
    }
  } catch (e) {
    return fallback;
  }
}

var _scCheckpointNoticeTimer = null;
function fScenarioClearCheckpointNotice() {
  if (_scCheckpointNoticeTimer !== null) clearTimeout(_scCheckpointNoticeTimer);
  _scCheckpointNoticeTimer = null;
  var notice = document.getElementById("scCheckpointNotice");
  if (notice) {
    notice.hidden = true;
    notice.textContent = "";
  }
}

// A blocked content-only checkpoint has space for feedback in the lesson.
// Molecular steps retain the existing global toast and its placement.
function fScenarioCheckpointNotice(msg) {
  var pc = document.getElementById("pageContainer");
  var row = document.querySelector("#mainAppContainer > .mainApp3Columns");
  var lesson = fScenarioPresent();
  var step = lesson && lesson.steps[lesson.index];
  if (!MuLERMoCScenario.present || !pc || !pc.classList.contains("scContentOnly") ||
      !row || !step || !Object.prototype.hasOwnProperty.call(step, "checkpoint")) {
    fScenarioToast(msg);
    return;
  }
  fScenarioClearCheckpointNotice();
  var toast = document.getElementById("scenarioToast");
  if (toast) toast.classList.remove("show");
  if (window.__scToastTimer) clearTimeout(window.__scToastTimer);
  window.__scToastTimer = null;
  var notice = document.getElementById("scCheckpointNotice");
  if (!notice) {
    notice = document.createElement("div");
    notice.id = "scCheckpointNotice";
    notice.className = "scCheckpointNotice";
    notice.setAttribute("role", "status");
    notice.setAttribute("aria-live", "polite");
    notice.setAttribute("aria-atomic", "true");
    row.appendChild(notice);
  }
  try { if (typeof fMulerTByGr === "function") msg = fMulerTByGr(msg); } catch (e) {}
  notice.hidden = false;
  notice.textContent = msg;
  // Short viewports can put the free lesson space below the fold. Reveal
  // the notice with the smallest scroll; keep focus and the Workshop flow.
  try {
    var bounds = notice.getBoundingClientRect();
    var bar = document.getElementById("scenarioPlayBar");
    var top = bar ? bar.getBoundingClientRect().bottom : 0;
    if (bounds.top < top + 8 || bounds.bottom > window.innerHeight - 16) {
      notice.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  } catch (eScroll) { /* the in-flow notice remains available */ }
  _scCheckpointNoticeTimer = setTimeout(fScenarioClearCheckpointNotice, 2600);
}

function fScenarioToast(msg) {
  fScenarioClearCheckpointNotice();
  var t = document.getElementById("scenarioToast");
  if (!t) return;
  try { if (typeof fMulerTByGr === "function") msg = fMulerTByGr(msg); } catch (e) {}
  t.textContent = msg;
  t.classList.add("show");
  // Overlapping toasts share one element: a stale timer from an earlier
  // toast must not hide its replacement early (e.g. dup notice right after
  // a stale notice).
  try { if (window.__scToastTimer) clearTimeout(window.__scToastTimer); } catch (eC) {}
  try {
    window.__scToastTimer = setTimeout(function () {
      t.classList.remove("show");
      try { window.__scToastTimer = null; } catch (eN) {}
    }, 2600);
  } catch (eT) {
    setTimeout(function () {
      t.classList.remove("show");
    }, 2600);
  }
}

// Destructive-action guard: a small modal confirm (singleton, like the toast).
// ESC / overlay click / Άκυρο cancel; focus lands on the safe button first.
// Used before deleting a scenario and before deleting a step.
var fScenarioConfirmEl = null;
var fScenarioTextPosMenu = null;
var fScenarioConfirmKey = null;
var fScenarioConfirmYes = null;
var fScenarioConfirmPrevFocus = null;
function fScenarioConfirmClose() {
  var ov = fScenarioConfirmEl;
  if (ov) ov.classList.remove("show");
  if (fScenarioConfirmKey) {
    document.removeEventListener("keydown", fScenarioConfirmKey, true);
    fScenarioConfirmKey = null;
  }
  fScenarioConfirmYes = null;
  fScenarioConfirmSetInert(false);
  try {
    if (fScenarioConfirmPrevFocus && document.contains(fScenarioConfirmPrevFocus) &&
      fScenarioConfirmPrevFocus.focus) {
      fScenarioConfirmPrevFocus.focus();
    }
  } catch (eF) { /* focus restore best-effort */ }
  fScenarioConfirmPrevFocus = null;
}
// Keep the background out of the tab order / a11y tree while the modal is up.
// `inert` handles both where supported; the tab trap below covers older engines.
function fScenarioConfirmSetInert(on) {
  if (!document.body) return;
  Array.prototype.forEach.call(document.body.children, function (ch) {
    if (!ch || ch === fScenarioConfirmEl) return;
    if (ch.tagName === "SCRIPT" || ch.tagName === "STYLE" || ch.tagName === "LINK") return;
    if (on) {
      if (ch.hasAttribute("data-scInert")) return;
      ch.setAttribute("data-scInert", "1");
      try { ch.inert = true; } catch (eI) { /* older browsers */ }
    } else {
      if (!ch.hasAttribute("data-scInert")) return;
      ch.removeAttribute("data-scInert");
      try { ch.inert = false; } catch (eO) { /* older browsers */ }
    }
  });
}
function fScenarioConfirmBuild() {
  var ov = document.createElement("div");
  ov.id = "scenarioConfirm";
  ov.setAttribute("role", "dialog");
  ov.setAttribute("aria-modal", "true");
  ov.setAttribute("aria-labelledby", "scConfirmMsg");
  ov.innerHTML =
    "<div class='scConfirmPanel'>" +
    "<div class='scConfirmMsg' id='scConfirmMsg'></div>" +
    "<div class='scConfirmBtns'>" +
    "<button type='button' class='scConfirmNo'>" + ((typeof fMulerT === "function") ? fMulerT("cancel") : "Άκυρο") + "</button>" +
    "<button type='button' class='scConfirmYes'>" + ((typeof fMulerT === "function") ? fMulerT("confirmDelete") : "Διαγραφή") + "</button>" +
    "</div>" +
    "</div>";
  document.body.appendChild(ov);
  fScenarioConfirmEl = ov;
  return ov;
}
function fScenarioConfirm(msg, onYes, yesLabel) {
  var ov = fScenarioConfirmEl;
  if (!ov || !document.body.contains(ov)) ov = fScenarioConfirmBuild();
  if (!ov.classList.contains("show")) {
    try { fScenarioConfirmPrevFocus = document.activeElement; } catch (eAF) { fScenarioConfirmPrevFocus = null; }
  }
  var msgEl = ov.querySelector(".scConfirmMsg");
  var noBtn = ov.querySelector(".scConfirmNo");
  var yesBtn = ov.querySelector(".scConfirmYes");
  if (msgEl) msgEl.textContent = msg || "";
  if (yesBtn) yesBtn.textContent = yesLabel || ((typeof fMulerT === "function") ? fMulerT("confirmDelete") : "Διαγραφή");
  fScenarioConfirmYes = (typeof onYes === "function") ? onYes : null;
  if (yesBtn) yesBtn.onclick = function (e) {
    if (e && e.stopPropagation) e.stopPropagation();
    var fn = fScenarioConfirmYes;
    fScenarioConfirmClose();
    if (fn) fn();
  };
  if (noBtn) noBtn.onclick = function (e) {
    if (e && e.stopPropagation) e.stopPropagation();
    fScenarioConfirmClose();
  };
  // Click on the dim backdrop (not the panel) cancels.
  ov.onclick = function (e) { if (e.target === ov) fScenarioConfirmClose(); };
  // Drop any listener left by a re-entrant open before arming this one.
  if (fScenarioConfirmKey) {
    document.removeEventListener("keydown", fScenarioConfirmKey, true);
    fScenarioConfirmKey = null;
  }
  // Capture phase so ESC cancels the dialog without also closing the author bar.
  fScenarioConfirmKey = function (e) {
    if (e.key === "Escape") {
      if (e.preventDefault) e.preventDefault();
      if (e.stopPropagation) e.stopPropagation();
      fScenarioConfirmClose();
      return;
    }
    // Focus trap: Tab cycles inside the dialog even where `inert` is missing.
    if (e.key === "Tab") {
      var focusables = ov.querySelectorAll(
        "button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])"
      );
      if (!focusables.length) {
        if (e.preventDefault) e.preventDefault();
        return;
      }
      var first = focusables[0];
      var last = focusables[focusables.length - 1];
      var active = document.activeElement;
      var inside = ov.contains(active);
      if (e.shiftKey) {
        if (!inside || active === first) {
          if (e.preventDefault) e.preventDefault();
          last.focus();
        }
      } else if (!inside || active === last) {
        if (e.preventDefault) e.preventDefault();
        first.focus();
      }
    }
  };
  document.addEventListener("keydown", fScenarioConfirmKey, true);
  fScenarioConfirmSetInert(true);
  ov.classList.add("show");
  if (noBtn && noBtn.focus) noBtn.focus();
}

// ── readiness: wait for JSME applet + data + entry points ──────────────
function fScenarioWhenReady(cb) {
  var tries = 0;
  (function poll() {
    tries++;
    try {
      if (
        typeof nameExamples !== "undefined" &&
        nameExamples.methane &&
        typeof fSelectMol === "function" &&
        typeof jsmeNomeclatureApplet !== "undefined" &&
        jsmeNomeclatureApplet
      ) {
        MuLERMoCScenario.ready = true;
        cb();
        return;
      }
    } catch (e) {
      /* keep polling */
    }
    if (tries < 200) {
      setTimeout(poll, 150);
    } else {
      fScenarioToast("Scenario: app did not become ready (JSME/data).");
    }
  })();
}

// ── 3D camera via orientationInfo.moveTo + `show moveto` fallback ─────────
// Primary source is JSmol's own orientation API (the same one JSmol uses
// internally for _saveOrientation): Jmol.getPropertyAsArray(applet,
// "orientationInfo", "info").moveTo. It is synchronous and does not depend
// on parsing `show` console output, which is why `scriptWait("show moveto")`
// alone kept returning "" (capture always null) on some builds.
// Fallbacks: scriptWait("show moveto") and scriptEcho("show moveto").
// The old Jmol.getPropertyAsString(applet, "show moveto") branch stays gone:
// the property API answered with a `getProperty ERROR … Options
// include: …` dump that poisoned stored steps.
// Capture with `rotate off` — a spinning view drifts.
// Stored cameras are always instant: the first token after `moveto` is the
// flight time in seconds (JSmol defaults it to 1.0); we rewrite it to 0.0.
function fScenarioMovetoInstant(s) {
  if (typeof s !== "string") return s;
  return s.replace(/^(\s*moveto\s+)\S+/i, "$10.0");
}
function fScenarioExtractMoveto(raw) {
  if (raw == null) return null;
  var s = String(raw);
  // Unwrap JSON-stringified payloads (\" , \n, outer quotes).
  if (s.indexOf('\\"') >= 0 || s.indexOf("\\n") >= 0) {
    try {
      var un = JSON.parse('"' + s.replace(/"/g, '\\"').replace(/\n/g, "\\n") + '"');
      if (typeof un === "string" && un) s = un;
    } catch (eJson) {
      s = s.replace(/\\n/g, "\n").replace(/\\"/g, '"');
    }
  }
  var lines = s.replace(/\r/g, "").split("\n");
  for (var i = 0; i < lines.length; i++) {
    var l = lines[i].trim().replace(/^"+|"+$/g, "").trim();
    if (/^moveto\b/i.test(l) && /getProperty\s+ERROR/i.test(l) === false) {
      var cand = l.trim();
      if (cand && /;?\s*$/.test(cand)) return fScenarioMovetoInstant(cand);
    }
  }
  return null;
}
function fScenarioGetMoveto() {
  try {
    if (typeof Jmol === "undefined" ||
      typeof jmolAppletNomeclature === "undefined" || !jmolAppletNomeclature) return null;
    // 1. orientationInfo.moveTo — most reliable.
    try {
      if (typeof Jmol.getPropertyAsArray !== "undefined") {
        var info = fJSmolGetPropertyAsArray(jmolAppletNomeclature, "orientationInfo", "info");
        var mt = info && info.moveTo;
        if (typeof mt === "string" && /^moveto\b/i.test(mt.trim())) return fScenarioMovetoInstant(mt.trim());
        if (info && typeof info === "object" && typeof info["moveTo"] === "string" &&
          /^moveto\b/i.test(info["moveTo"].trim())) return fScenarioMovetoInstant(info["moveTo"].trim());
      }
    } catch (eInfo) {
      /* fall through to show moveto */
    }
    // 2. scriptWait("show moveto").
    try {
      if (typeof Jmol.scriptWait !== "undefined") {
        var w = String(fJSmolScriptWait(jmolAppletNomeclature, "show moveto") || "");
        var line = fScenarioExtractMoveto(w);
        if (line) return line;
      }
    } catch (eWait) {
      /* fall through */
    }
    // 3. scriptEcho channel — `show` output sometimes lands here.
    try {
      if (typeof Jmol.scriptEcho !== "undefined") {
        var ec = String(fJSmolScriptEcho(jmolAppletNomeclature, "show moveto") || "");
        var line2 = fScenarioExtractMoveto(ec);
        if (line2) return line2;
      }
    } catch (eEcho) {
      /* 3D unavailable */
    }
  } catch (e) {
    /* 3D unavailable */
  }
  return null;
}

// Strict moveto grammar (S1). A real camera line is `moveto` followed only by
// numbers, whitespace, braces, signs, decimal points, exponent markers and an
// optional trailing `;` — e.g. `moveto 0.0 { 17 896 -444 35.17} 65.75 …`.
// The poisoned `getProperty ERROR …` dump contains other letters, so any
// letter besides e/E (scientific notation like 4.03e-17) or any character
// outside the numeric charset rejects the line → null (default view).
function fScenarioValidMoveto(s) {
  if (typeof s !== "string") return null;
  var line = s.trim().split("\n")[0].trim();
  if (!/^moveto\b/i.test(line) || line.length > 2048) return null;
  var body = line.replace(/^moveto\b/i, "").trim().replace(/;$/, "").trim();
  if (!body || !/^[\d\s.\-+{}eE]+$/.test(body)) return null;
  if (/[a-df-zA-DF-Z]/.test(body)) return null; // letters other than e/E
  var nums = body.match(/-?\d(\.\d+)?([eE][+\-]?\d+)?/g) || [];
  if (nums.length < 5) return null; // not a real camera vector
  return fScenarioMovetoInstant(line);
}

// ── capture ────────────────────────────────────────────────────────────
function fScenarioViewerOn(kind) {
  // kind: "2D" | "3D" — mirrors fToggleViewer2D/3D scope.
  if (kind === "2D") {
    var b = document.getElementById("view2DBtn");
    if (b) return b.classList.contains("active");
    return !document.getElementById("jsmeNomeclatureSVG") ||
      document.getElementById("jsmeNomeclatureSVG").style.display !== "none";
  }
  var b3 = document.getElementById("view3DBtn");
  if (b3) return b3.classList.contains("active");
  return true;
}

function fScenarioCapture() {
  // Draft session (v54 Stage 2): a mid-draft save would store the OLD
  // molecule (selectedMol is untouched by design) — block with a toast.
  if (typeof window !== "undefined" && window.MulerDraft) {
    try {
      var _dl = "Finish the draft first (Submit/Cancel).";
      try { if (typeof fMulerT === "function") { var _t = fMulerT("draftLocked"); if (_t && _t !== "draftLocked") _dl = _t; } } catch (eT) {}
      fScenarioToast(_dl);
    } catch (eD) {}
    return null;
  }
  if (!MuLERMoCScenario.ready) {
    fScenarioToast("Scenario: app not ready yet.");
    return null;
  }
  var act = fScenarioActive();
  var mol = fScenarioG("selectedMol", null);
  if (!mol || typeof nameExamples === "undefined" || !nameExamples[mol]) mol = null;
  var pick = act.menuPick.slice();
  // Menu derivation (no Menu checkbox — the menu follows picks+selection):
  // - single pick, nothing selected → adopted as the step's molecule;
  // - selection wins over a single (stray) pick — subset dropped, no menu;
  // - selection + 2+ picks → molecule step with a browsable subset menu;
  // - no selection + 2+ picks → menu-only step (molecule-less menu);
  // - selection alone (or nothing picked) → molecule step, no menu.
  var adopted = false;
  if (!mol && pick.length === 1) {
    mol = pick[0];
    adopted = true;
  }
  var menuOnly = !mol && pick.length > 1;
  if (!mol && !menuOnly) {
    fScenarioToast("Scenario: select a molecule or pick molecules first.");
    return null;
  }
  var showMenu = menuOnly || (!!mol && pick.length > 1);
  var subset = showMenu ? pick.slice() : [];
  if (showMenu && mol && subset.indexOf(mol) < 0) subset.unshift(mol);
  var spin = !!fScenarioG("rotateFlag", false);
  var moveto = null;
  try {
    var _rawMoveto = (!menuOnly && !adopted && fScenarioViewerOn("3D")) ? fScenarioGetMoveto() : null;
    moveto = fScenarioValidMoveto(_rawMoveto);
    if (_rawMoveto && !moveto) fScenarioToast("3D view not captured — re-capture with rotate off.");
  } catch (eCap) { moveto = null; }
  // Default step title: the live Greek IUPAC name when the loaded
  // molecule matches the capture (fresh `currentMolName`); the dataset
  // key when nothing is loaded (adopted pick); "menu" for menu-only.
  var _liveMol = fScenarioG("selectedMol", null);
  var _greek = fScenarioG("currentMolName", null);
  // Step language: the effective UI language at capture time.
  var _capLang = "gr";
  try { _capLang = (typeof fMulerLang === "function") ? fMulerLang() : "gr"; } catch (e) {}
  if (_capLang !== "en" && _capLang !== "gr") _capLang = "gr";
  var step = {
    n: act.steps.length + 1,
    nameBoxLayout: fScenarioUseLegacyNameBoxes() ? 1 : 2,
    lang: _capLang,
    title: !mol ? "menu" : (_liveMol === mol && _greek ? _greek : mol),
    note: "",
    noteFormat: "html",
    selectedMol: mol,
    mode2D: fScenarioG("mode2D", "condensed"),
    mainChainMode: fScenarioG("mainChainMode", "algorithmic"),
    chainIdx: menuOnly ? 0 : fScenarioValidChainIdx(fScenarioG("mainChainPoolIdx", 0)),
    etherNamingMode: fScenarioG("etherNamingMode", "iupac"),
    substNamingMode: fScenarioG("substNamingMode", "school"),
    nameAnalysisMode: (menuOnly || adopted) ? "none" : fScenarioG("nameAnalysisMode", "none"),
    selectedRule: typeof selectedRule === "number" ? selectedRule : null,
    style2D: {
      atomColors: !!fScenarioG("svgAtomColors2DFlag", false),
      colorMode: fScenarioG("atomColorMode2D", "atom"),
      zigzag: fScenarioG("mode2D", "") === "condensedZigZag",
      zoom: fScenarioValidZoom(fScenarioG("molZoom2D", 2.0)),
    },
    styleName: {
      box: !!window.nameBoxFlag,
      cross: !!window.nameCrossFlag,
      etherNaming: fScenarioG("etherNamingMode", "iupac"),
      panelOpen: !!fScenarioG("nameSettingsFlag", true),
      hidden: Array.isArray(window.nameHiddenComps) ? window.nameHiddenComps.slice() : [],
    },
    styleHighlight: {
      bondAtoms: fScenarioCheck("bondAtomsCheck", true),
      numberingAtoms: fScenarioCheck("highlightNumberingCheck", true),
      numberingBonds: fScenarioCheck("highlightNumberingBondsCheck", true),
    },
    styleText: { fontSizePx: null, textWidthPx: null, columns: null, position: null }, // whole-text size/width/columns/position; null = theme defaults (18px / 980px / 1 col / top)
    audio: { narrate: !!fScenarioG("narrateAnalysisFlag", false) },
    view3D: {
      style: fScenarioG("vis3D", "ballnstick"),
      spin: spin,
      showH: !!fScenarioG("hydrogens3DFlag", true),
      atomSymbols: !!fScenarioG("atomSymbols3DFlag", true),
      moveto: moveto,
    },
    menuSubset: subset,
    menuGroups: ["molecules"], // Ταξινομήσεις Μένου drawer default (flat list)
    show: {
      menu: showMenu,
      viewerButtons: false,
      viewerSettings: false,
      viewers: { "2D": fScenarioViewerOn("2D"), "3D": fScenarioViewerOn("3D") },
      viewerMaxHeight: fScenarioValidViewerMaxHeight(fScenarioG("viewerMaxH", null)),
      viewerBothHeight: fScenarioValidViewerBothHeight(fScenarioG("viewerBothH", null)),
      controls: { "2D": false, "3D": false },
      save: { "2D": false, "3D": false },
      naming: true,
      nameSettings: false,
      nameClick: false,
      nameEye: false,
      nameExpanded: !menuOnly && !!window.nameExpanded,
      audio: false,
      rule: false,
      text: true,
    },
  };
  // Existing lessons key receipts on their serialized steps. Omit this optional
  // v58.17 field on capture when every component is still present.
  if (Array.isArray(window.nameGoneComps) && window.nameGoneComps.length) {
    step.styleName.gone = window.nameGoneComps.slice();
  }
  if (spin) fScenarioToast("Note: 3D spin is on — stored view may drift.");
  MuLERMoCScenario.lastCaptureNote = adopted ? "Single pick adopted as the step molecule." : null;
  // Capture snapshots during a rehearsal without copying learner answers into author data.
  if (MuLERMoCScenario.present) return step;
  // v58 scenario quizzes: an armed quiz at capture time makes this a quiz
  // step; a capture with no quiz signal stays classic. Quiz steps force
  // nameClick on (the task box must stay clickable in Present).
  // Just-solved answers count too (the target clears on exact): solving and
  // then Updating is the natural authoring flow. Consumed on use. Updating a
  // quiz step without a signal keeps the authored task (see
  // fScenarioUpdateStep); removing a quiz is an explicit drawer action. Any
  // menu-carrying capture stores a deferred task (mol ""): the quiz follows
  // whatever gets picked. v58.44: select-ON alone no longer creates a quiz —
  // the drawer master checkbox or an armed/solved target is the explicit
  // author signal.
  try {
    var _liveT = (typeof window !== "undefined") ? window.MulerQuizTarget : null;
    try { if (typeof window !== "undefined") window.__mulerLastCaptureQuizSignal = false; } catch (eSgInit) {}
    if (_liveT && mol && typeof nameExamples !== "undefined" && nameExamples[mol]) {
      // Menu-carrying captures store a deferred task (mol ""): the quiz
      // follows whatever gets picked; menu-less steps pin the molecule.
      step.quiz = { kind: "nameComp", mode: String(_liveT), mol: ((typeof showMenu !== "undefined" && showMenu) || (typeof menuOnly !== "undefined" && menuOnly)) ? "" : String(mol) };
      step.show = step.show || {};
      step.show.nameClick = true;
    } else if (!_liveT && mol && typeof nameExamples !== "undefined" && nameExamples[mol]) {
      var _js = (typeof window !== "undefined") ? window.__mulerJustSolved : null;
      if (_js && _js.mode && _js.mol && String(_js.mol) === String(mol)) {
        step.quiz = { kind: "nameComp", mode: String(_js.mode), mol: ((typeof showMenu !== "undefined" && showMenu) || (typeof menuOnly !== "undefined" && menuOnly)) ? "" : String(mol) };
        step.show = step.show || {};
        step.show.nameClick = true;
        try { if (typeof window !== "undefined") window.__mulerLastCaptureQuizSignal = true; } catch (eSg1) {}
        try { if (typeof window !== "undefined") window.__mulerJustSolved = null; } catch (eJC) {}
      }
    }
    // v58 menu quizzes: menu-only captures carry no molecule, so the task
    // follows whatever gets picked (mol ""). Mode comes from the just-solved
    // answer or the surviving quiz intent when that molecule is in the menu
    // (previewing/deselecting while menu-building disarms the live target,
    // but the intent record outlives teardown, mol-guarded). No select-mode
    // requirement: the records below are only ever written from an armed
    // quiz, so their presence already proves author intent.
    if (!step.quiz && (typeof menuOnly !== "undefined" && menuOnly) && Array.isArray(subset) && subset.length) {
      var _mm = "";
      try {
        var _jsM = (typeof window !== "undefined") ? window.__mulerJustSolved : null;
        if (_jsM && _jsM.mode && _jsM.mol && subset.indexOf(String(_jsM.mol)) >= 0) _mm = String(_jsM.mode);
      } catch (eMM1) { _mm = ""; }
      if (!_mm) {
        try {
          var _qi = (typeof window !== "undefined") ? window.__mulerQuizIntent : null;
          if (_qi && _qi.mode && _qi.mol && subset.indexOf(String(_qi.mol)) >= 0) _mm = String(_qi.mode);
        } catch (eMM2) { _mm = ""; }
      }
      if (_mm) {
        step.quiz = { kind: "nameComp", mode: _mm, mol: "" };
        step.show = step.show || {};
        step.show.nameClick = true;
      }
    }
    if (step.quiz) {
      // Quiz steps force interaction + naming on (the task lives in the name
      // boxes; hidden naming makes the quiz unanswerable).
      step.show = step.show || {};
      step.show.nameClick = true;
      step.show.naming = true;
      // Deferred quizzes default to all component types (v58.38).
      try {
        if (String(step.quiz.mol || "") === "" && !(Object.prototype.toString.call(step.quiz.types) === "[object Array]" && step.quiz.types.length)) {
          step.quiz.types = SCENARIO_QUIZ_TYPES.slice();
        }
      } catch (eTy) {}
      // v58.11: pin the required component set to the step's molecule so the
      // gate never depends on which boxes happen to be capable later. The
      // primary mode is always part of it. Deferred (menu, quiz.mol "")
      // tasks store none: their set is the picked molecule's capable comps.
      try {
        if (step.quiz.mol && mol && typeof nameExamples !== "undefined" && nameExamples[mol]) {
          var _modes = fScenarioQuizCapableModes();
          if (_modes.indexOf(String(step.quiz.mode)) < 0) _modes.unshift(String(step.quiz.mode));
          // v59.04: the step's required set comes from the authored settings.
          // Capture starts from every capable component; the author frees
          // components by untagging them in the drawer. The author's live solve
          // state never subtracts requirements.
          // v58.33: chain required ⇒ its number locants required too.
          try {
            if (_modes.indexOf("compCarbonsCount") >= 0 && typeof fScenarioQuizCapableLocantModes === "function") {
              var _locsCap = fScenarioQuizCapableLocantModes() || [];
              for (var _lci = 0; _lci < _locsCap.length; _lci++) {
                if (_modes.indexOf(_locsCap[_lci]) < 0) _modes.push(_locsCap[_lci]);
              }
            }
          } catch (eLc) {}
          if (_modes.length) {
            step.quiz.modes = _modes;
            step.quiz.modeLabels = fScenarioQuizModeLabelsFor(_modes, step);
          }
        }
      } catch (eQM) {}
      try { if (typeof fScenarioToast === "function") fScenarioToast(fMulerPre("Το κουίζ αποθηκεύτηκε στο βήμα.", "Quiz saved into the step.") + " (" + String(step.quiz.mode) + (step.quiz.mol ? "" : ", menu") + ")"); } catch (eQT0) {}
    }
    // v59.04: quiz steps own their display (auto-arm / solved display) — never
    // replay a stale component highlight, so capture a clean naming mode. The
    // author's live solve state is never stored on the step: the required set
    // and the free complement are authored settings only.
    try {
      if (step.quiz) {
        step.nameAnalysisMode = "none";
        try { delete step.quiz.preSolved; } catch (ePSd) {}
      }
    } catch (ePS) {}
  } catch (eQ) {}
  return step;
}

// ── validation (version policy) ────────────────────────────────────────
// Menu grouping selection (Ταξινομήσεις Μένου drawer checkboxes): subset of
// molecules|chemclass|series; empty/unknown → ["molecules"] flat fallback.
var SCENARIO_MENU_GROUPS = ["molecules", "chemclass", "series"];
// Whole-text size (px): additive optional styleText.fontSizePx, null = theme
// default 18px. Clamp 12–28; invalid → null (no warning text here — the
// validate path adds it so capture stays toast-quiet).
function fScenarioValidFontSizePx(v) {
  if (v === null || typeof v === "undefined" || v === "") return null;
  var n = parseInt(v, 10);
  if (isNaN(n)) return null;
  if (n < 12) return 12;
  if (n > 28) return 28;
  return n;
}
// Whole-text width (px): additive optional styleText.textWidthPx,
// null = theme default 980px. Clamp 320–1200; invalid → null.
function fScenarioValidTextWidthPx(v) {
  if (v === null || typeof v === "undefined" || v === "") return null;
  var n = parseInt(v, 10);
  if (isNaN(n)) return null;
  if (n < 320) return 320;
  if (n > 1200) return 1200;
  return n;
}
// Text columns: additive optional styleText.columns (2 = two columns,
// null = default one column). Only 1|2 stored; 1 collapses to null so
// exports stay minimal. Anything else non-empty is invalid → null.
function fScenarioValidColumns(v) {
  if (v === null || typeof v === "undefined" || v === "") return null;
  var n = parseInt(v, 10);
  if (isNaN(n)) return null;
  if (n >= 2) return 2;
  return null;
}
// Text position: additive optional styleText.position ("left"/"right" or
// null = top). Only a side rail is stored; "top"/missing/invalid collapses to
// null so exports stay minimal. No schema change (scenarioVersion stays 1).
function fScenarioValidTextPosition(v) {
  return v === "left" || v === "right" ? v : null;
}
// 2D zoom level: additive optional style2D.zoom (JSME molecular-area scale).
// Default 2.0 = the long-standing load value. Clamped to the fZoom2D range
// 0.5–6.0; invalid → 2.0. No schema change (scenarioVersion stays 1).
function fScenarioValidZoom(v) {
  var n = parseFloat(v);
  if (isNaN(n)) return 2.0;
  if (n < 0.5) return 0.5;
  if (n > 6.0) return 6.0;
  return n;
}
// Main-chain walk index (v47 stepper): integer >= 0, else 0. Upper clamp
// happens at apply time against the live pool (molecule-dependent).
function fScenarioValidChainIdx(v) {
  if (v === null || typeof v === "undefined" || v === "") return 0;
  var n = parseInt(v, 10);
  if (isNaN(n) || n < 0) return 0;
  return n;
}
// Single-viewer max height (v48): additive optional show.viewerMaxHeight.
// null/empty = Auto (cap a lone viewer at the both-visible height). Absolute
// px, clamped to the live floor/ceiling (VIEWER_MIN_H–VIEWER_MAX_H); the
// string "full" fills the live viewport on whatever screen plays the step
// (resolved per screen, never stored as px). Invalid → null. No schema
// change (scenarioVersion 1).
function fScenarioValidViewerMaxHeight(v) {
  if (v === null || typeof v === "undefined" || v === "") return null;
  if (typeof v === "string" && v.trim().toLowerCase() === "full") return "full";
  var n = parseInt(v, 10);
  if (isNaN(n)) return null;
  if (n < VIEWER_MIN_H) return VIEWER_MIN_H;
  if (n > VIEWER_MAX_H) return VIEWER_MAX_H;
  return n;
}
// Double-viewer height (v48): additive optional show.viewerBothHeight. null/
// empty = Auto (the equal split both viewers get today). COMBINED 2D+3D height
// when two are visible (each viewer takes half), clamped to the VIEWER_BOTH_MIN
// –VIEWER_BOTH_MAX range; "full" fills the live viewport instead (resolved
// per playback screen). Invalid → null. No schema change (scenarioVersion 1).
function fScenarioValidViewerBothHeight(v) {
  if (v === null || typeof v === "undefined" || v === "") return null;
  if (typeof v === "string" && v.trim().toLowerCase() === "full") return "full";
  var n = parseInt(v, 10);
  if (isNaN(n)) return null;
  if (n < VIEWER_BOTH_MIN) return VIEWER_BOTH_MIN;
  if (n > VIEWER_BOTH_MAX) return VIEWER_BOTH_MAX;
  return n;
}
function fScenarioApplyStepFontSize(step) {
  var p = null, pc = null;
  try { p = document.getElementById("scStepText"); } catch (e) { /* no DOM */ }
  if (!p) return;
  try { pc = document.getElementById("pageContainer"); } catch (ePC) { /* no DOM */ }
  var px = step && step.styleText ? fScenarioValidFontSizePx(step.styleText.fontSizePx) : null;
  p.style.fontSize = px ? px + "px" : "";
  // Columns via class (not inline): the small-screen collapse lives in CSS
  // media queries, which cannot beat an inline column-count. A side rail
  // forces one column in CSS; the stored 2-column choice returns when the
  // step falls back to the top card below the rail breakpoint.
  var two = !!(step && step.styleText && fScenarioValidColumns(step.styleText.columns) === 2);
  try {
    if (p.classList) p.classList.toggle("scCols2", two);
  } catch (e) { /* no DOM */ }
  var pos = step && step.styleText ? fScenarioValidTextPosition(step.styleText.position) : null;
  var side = (pos && MuLERMoCScenario.present && showNoteOn(step)) ? pos : null;
  var wasSide = null;
  try {
    if (pc && pc.classList) {
      wasSide = pc.classList.contains("scTextLeft") ? "left" :
        (pc.classList.contains("scTextRight") ? "right" : null);
    }
  } catch (ePc) { /* no page container */ }
  // Class authority lives in fScenarioSyncStepTextLayout, which also runs on
  // resize/exit so the rail classes clear in the <1200px top fallback.
  try { fScenarioSyncStepTextLayout(); } catch (ePlace) { /* placement best-effort */ }
  if (side) p.scrollTop = 0;
  // A side rail changes the app width/height budget; refit viewers once the
  // row has applied. Only on an actual top/side or left/right switch (window
  // resize already has its own fResizeViewers path).
  if (side !== wasSide) {
    try {
      if (typeof fResizeViewers === "function") {
        if (window.requestAnimationFrame) window.requestAnimationFrame(function () { fResizeViewers(); });
        else fResizeViewers();
      }
    } catch (eFit) { /* viewer refit best-effort */ }
  }
}
function fScenarioSideTextAtRail() {
  try {
    if (window.matchMedia) return window.matchMedia("(min-width: 1200px)").matches;
  } catch (eMq) { /* fall through */ }
  try { return window.innerWidth >= 1200; } catch (eW) { return false; }
}
function fScenarioSyncStepTextHeight() {
  var p = null;
  var row = null;
  try { p = document.getElementById("scStepText"); } catch (eP) { /* no DOM */ }
  try { row = document.querySelector("#mainAppContainer > .mainApp3Columns"); } catch (eR) { /* no DOM */ }
  if (!p) return;
  if (!row || p.parentNode !== row) {
    try { if (p.style.maxHeight) p.style.maxHeight = ""; } catch (eC) { /* no style */ }
    return;
  }
  var maxH = 0;
  var ids = ["menuCol", "viewerCol", "analysisCol"];
  for (var i = 0; i < ids.length; i++) {
    var el = null;
    try { el = document.getElementById(ids[i]); } catch (eE) { /* no DOM */ }
    if (!el || el.offsetParent === null) continue;
    var h = 0;
    try { h = el.getBoundingClientRect().height; } catch (eH) { h = 0; }
    if (h > maxH) maxH = h;
  }
  // Full-height rail: fit content up to a viewport-derived cap, then
  // internal-scroll. The flex chain (#pageContainer.presenting > #authorLayout
  // > #mainAppContainer > .mainApp3Columns) fills the viewport, so the free
  // space below the tallest column belongs to the rail too. Available is
  // measured scroll-invariant — rail document-top plus footer height against
  // window.innerHeight — so shrinking the window shrinks the cap even while
  // the page scrolls (live viewport rects would freeze: a scrolled layout
  // recomputes the same creditsTop − railTop, a ratchet that grows but never
  // shrinks). Take the larger of columns vs available so short columns still
  // reach the footer while tall columns keep working.
  var avail = 0;
  try {
    var r = p.getBoundingClientRect();
    var railTopDoc = (r.top || 0) + (window.scrollY || window.pageYOffset || 0);
    var credH = 80;
    try {
      var cred = document.getElementById("creditsUs");
      if (cred && cred.offsetHeight) credH = cred.offsetHeight;
    } catch (eCred) { /* no DOM */ }
    var vh = window.innerHeight || 0;
    if (vh > 0) avail = Math.round(vh - railTopDoc - credH - 20);
  } catch (eA) { avail = 0; }
  var target = maxH;
  if (avail > target) target = avail;
  var next = target > 0 ? Math.round(target) + "px" : "";
  try {
    if (p.style.maxHeight !== next) p.style.maxHeight = next;
  } catch (eS) { /* no style */ }
}
// Presentation top layout: make the note card span exactly the visible app
// columns (menu only when the step shows it, plus viewer + analysis). The card
// is a sibling of #mainAppContainer, so this is measured rather than structural.
function fScenarioClearStepTextFit(p) {
  if (!p || !p.style) return;
  try {
    p.style.removeProperty("--scStepTextFitWidth");
    p.style.removeProperty("--scStepTextFitLeft");
  } catch (eC) { /* no style */ }
}
function fScenarioVisibleStepTextSpan() {
  var left = Infinity, right = -Infinity;
  var ids = ["menuCol", "viewerCol", "analysisCol"];
  for (var i = 0; i < ids.length; i++) {
    var el = null;
    try { el = document.getElementById(ids[i]); } catch (eE) { /* no DOM */ }
    if (!el || el.offsetParent === null) continue;
    var r = null;
    try { r = el.getBoundingClientRect(); } catch (eB) { r = null; }
    if (!r || !(r.width > 0)) continue;
    if (r.left < left) left = r.left;
    if (r.right > right) right = r.right;
  }
  if (!isFinite(left) || !isFinite(right) || !(right > left)) return null;
  return { left: left, right: right, width: right - left };
}
var _scStepTextFitFrame = null;
function fScenarioScheduleStepTextRefit() {
  if (_scStepTextFitFrame !== null) return;
  var run = function () {
    _scStepTextFitFrame = null;
    try { if (typeof fResizeViewers === "function") fResizeViewers(); } catch (eRf) { /* resize unavailable */ }
    fScenarioSyncStepTextHeight();
  };
  try {
    if (window.requestAnimationFrame) _scStepTextFitFrame = window.requestAnimationFrame(run);
    else {
      _scStepTextFitFrame = 1;
      setTimeout(run, 0);
    }
  } catch (eF) {
    _scStepTextFitFrame = null;
    run();
  }
}
function fScenarioSyncStepTextWidth() {
  var p = null, host = null, row = null, pc = null;
  try { p = document.getElementById("scStepText"); } catch (eP) { /* no DOM */ }
  try { host = document.getElementById("authorLayout"); } catch (eH) { /* no DOM */ }
  try { row = document.querySelector("#mainAppContainer > .mainApp3Columns"); } catch (eR) { /* no DOM */ }
  try { pc = document.getElementById("pageContainer"); } catch (eC) { /* no DOM */ }
  if (!p) return false;
  var top = !!(host && row && p.parentNode === host && p.offsetParent !== null &&
    MuLERMoCScenario.present && pc && pc.classList.contains("presenting"));
  if (!top) {
    fScenarioClearStepTextFit(p);
    return false;
  }
  var span = fScenarioVisibleStepTextSpan();
  var hr = null;
  try { hr = host.getBoundingClientRect(); } catch (eB) { hr = null; }
  if (!hr || !(hr.width > 0)) {
    fScenarioClearStepTextFit(p);
    return false;
  }
  // Shared Present content max: applied only to narrow spans (viewer-only)
  // and the all-columns-hidden fallback; wide multi-column spans keep the
  // full measured width so text == columns as before.
  var _max = 900;
  if (!span) {
    var _w0 = Math.min(Math.round(hr.width), _max);
    if (!(_w0 > 0)) {
      fScenarioClearStepTextFit(p);
      return false;
    }
    var _l0 = Math.max(0, Math.round((hr.width - _w0) / 2));
    var _avail0 = Math.max(0, Math.round(hr.width - _l0));
    _w0 = Math.min(_w0, _avail0);
    if (!(_w0 > 0)) {
      fScenarioClearStepTextFit(p);
      return false;
    }
    var nextW0 = _w0 + "px";
    var nextL0 = _l0 + "px";
    var changed0 = false;
    try {
      if (p.style.getPropertyValue("--scStepTextFitWidth") !== nextW0) {
        p.style.setProperty("--scStepTextFitWidth", nextW0);
        changed0 = true;
      }
      if (p.style.getPropertyValue("--scStepTextFitLeft") !== nextL0) {
        p.style.setProperty("--scStepTextFitLeft", nextL0);
        changed0 = true;
      }
    } catch (eS) { /* no style */ }
    return changed0;
  }
  var width, left;
  if (Math.round(span.width) > _max) {
    width = Math.round(span.width);
    left = Math.max(0, Math.round(span.left - hr.left));
  } else {
    width = Math.min(Math.round(span.width), _max);
    left = Math.max(0, Math.round(span.left - hr.left + (span.width - width) / 2));
  }
  var avail = Math.max(0, Math.round(hr.width - left));
  width = Math.min(width, avail);
  if (!(width > 0)) {
    fScenarioClearStepTextFit(p);
    return false;
  }
  var nextW = width + "px";
  var nextL = left + "px";
  var changed = false;
  try {
    if (p.style.getPropertyValue("--scStepTextFitWidth") !== nextW) {
      p.style.setProperty("--scStepTextFitWidth", nextW);
      changed = true;
    }
    if (p.style.getPropertyValue("--scStepTextFitLeft") !== nextL) {
      p.style.setProperty("--scStepTextFitLeft", nextL);
      changed = true;
    }
  } catch (eS) { /* no style */ }
  return changed;
}
function fScenarioSyncStepTextLayout() {
  var p = null;
  var row = null;
  var host = null;
  var main = null;
  var pc = null;
  try { p = document.getElementById("scStepText"); } catch (eP) { /* no DOM */ }
  try { row = document.querySelector("#mainAppContainer > .mainApp3Columns"); } catch (eR) { /* no DOM */ }
  try { host = document.getElementById("authorLayout"); } catch (eH) { /* no DOM */ }
  try { main = document.getElementById("mainAppContainer"); } catch (eM) { /* no DOM */ }
  try { pc = document.getElementById("pageContainer"); } catch (eC) { /* no DOM */ }
  if (!p || !row || !host || !main) return null;
  var side = null;
  try {
    if (MuLERMoCScenario.present && pc && pc.classList.contains("presenting") && fScenarioSideTextAtRail()) {
      var ps = fScenarioPresent();
      var st = ps && ps.steps ? ps.steps[ps.index] : null;
      var pos = st && st.styleText ? fScenarioValidTextPosition(st.styleText.position) : null;
      if (st && pos && showNoteOn(st)) side = pos;
    }
  } catch (eSide) { side = null; }
  // Own the rail classes here (not in fScenarioApplyStepFontSize) so resizes
  // and Exit also clear them when the <1200px fallback applies.
  try {
    if (pc && pc.classList) {
      pc.classList.toggle("scTextLeft", side === "left");
      pc.classList.toggle("scTextRight", side === "right");
    }
  } catch (eCls) { /* no page container */ }
  var moved = false;
  try {
    if (side === "left") {
      if (p.parentNode !== row || row.firstElementChild !== p) {
        row.insertBefore(p, row.firstElementChild);
        moved = true;
      }
    } else if (side === "right") {
      if (p.parentNode !== row || row.lastElementChild !== p) {
        row.appendChild(p);
        moved = true;
      }
    } else if (p.parentNode !== host || p.nextElementSibling !== main) {
      host.insertBefore(p, main);
      moved = true;
    }
  } catch (eMove) { return null; }
  fScenarioSyncStepTextHeight();
  var widthChanged = false;
  try { widthChanged = fScenarioSyncStepTextWidth(); } catch (eW) { widthChanged = false; }
  if (moved || widthChanged) fScenarioScheduleStepTextRefit();
  return side;
}
var _scStepTextRO = null;
var _scStepTextROTimer = null;
var _scStepTextResizeBound = false;
function fInitStepTextSideObserver() {
  try {
    if (_scStepTextRO || typeof ResizeObserver === "undefined") return;
    var row = document.querySelector("#mainAppContainer > .mainApp3Columns");
    if (!row) return;
    _scStepTextRO = new ResizeObserver(function () {
      if (_scStepTextROTimer) clearTimeout(_scStepTextROTimer);
      _scStepTextROTimer = setTimeout(function () {
        _scStepTextROTimer = null;
        fScenarioSyncStepTextHeight();
        try {
          if (fScenarioSyncStepTextWidth()) fScenarioScheduleStepTextRefit();
        } catch (eW) { /* width best-effort */ }
      }, 100);
    });
    _scStepTextRO.observe(row);
    var ids = ["menuCol", "viewerCol", "analysisCol"];
    for (var i = 0; i < ids.length; i++) {
      var col = document.getElementById(ids[i]);
      if (col) _scStepTextRO.observe(col);
    }
  } catch (eRO) { /* observer unavailable */ }
}
function fInitStepTextSideResize() {
  if (_scStepTextResizeBound) return;
  _scStepTextResizeBound = true;
  var timer = null;
  try {
    window.addEventListener("resize", function () {
      fScenarioSyncStepTextLayout();
      // Height-only drags move neither the card nor its fit width, but the
      // viewer budget is viewport-derived — refit unconditionally (rAF-
      // coalesced inside) so viewers track the window live, exactly like
      // the rail cap already does via the layout sync above.
      try { fScenarioScheduleStepTextRefit(); } catch (eRe) { /* refit best-effort */ }
      if (timer) clearTimeout(timer);
      timer = setTimeout(function () {
        timer = null;
        fScenarioSyncStepTextLayout();
        try { fScenarioScheduleStepTextRefit(); } catch (eRe2) { /* refit best-effort */ }
      }, 120);
    });
  } catch (eRz) { /* resize unavailable */ }
}
// Apply a step's stored single-viewer max height and double-viewer height to
// the live molview globals and re-fit the viewers. null resets each to Auto.
// The Fsync calls mirror the values back into the Ρυθμίσεις controls when
// they exist.
function fScenarioApplyViewerMaxHeight(step) {
  var h = step && step.show ? fScenarioValidViewerMaxHeight(step.show.viewerMaxHeight) : null;
  try { viewerMaxH = h; } catch (eV) { /* global unavailable */ }
  var hb = step && step.show ? fScenarioValidViewerBothHeight(step.show.viewerBothHeight) : null;
  try { viewerBothH = hb; } catch (eVb) { /* global unavailable */ }
  try { if (typeof fResizeViewers === "function") fResizeViewers(); } catch (eR) { /* resize unavailable */ }
  try { if (typeof fViewerMaxHeightSync === "function") fViewerMaxHeightSync(); } catch (eU) { /* UI best-effort */ }
  try { if (typeof fViewerBothHeightSync === "function") fViewerBothHeightSync(); } catch (eUb) { /* UI best-effort */ }
}
function fScenarioValidMenuGroups(g) {
  var out = [];
  (Array.isArray(g) ? g : []).forEach(function (m) {
    if (SCENARIO_MENU_GROUPS.indexOf(m) >= 0 && out.indexOf(m) < 0) out.push(m);
  });
  return out.length ? out : ["molecules"];
}
// Opt-in heading artwork is a bounded local preset, never imported HTML/URLs.
// Keep the field absent for plain-title steps so legacy JSON gains no default.
var SCENARIO_TITLE_LOGOS = {
  workshop: {
    src: "games/assets/name-repair/workshop-logo-3d-v1.png",
    title: "Συνεργείο ονομάτων"
  }
};
function fScenarioValidTitleLogo(value) {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(SCENARIO_TITLE_LOGOS, value)
    ? value : null;
}
function fScenarioValidDisabledNameComps(value) {
  if (!Array.isArray(value)) return [];
  return value.filter(function (id, index) {
    return typeof id === "string" &&
      /^(?:comp(?:[0-9]|1[0-2])|comp9loc|comp3(?:b|loc)\d*|acidPrefix(?:Number|Sub)3)$/.test(id) &&
      value.indexOf(id) === index;
  });
}

function fScenarioNameCompDisabled(id, step) {
  if (!MuLERMoCScenario.present) return false;
  var lesson = fScenarioPresent();
  step = step || (lesson && lesson.steps[lesson.index]);
  var ids = step && step.styleName && step.styleName.disabled;
  return Array.isArray(ids) && ids.indexOf(id) !== -1;
}

function fScenarioApplyNameRestrictions(step) {
  var boxes = document.querySelectorAll("#nameAnalysisContainer .nameCompBox");
  for (var i = 0; i < boxes.length; i++) {
    var box = boxes[i];
    var wasDisabled = box.classList.contains("scNameCompDisabled");
    var disabled = fScenarioNameCompDisabled(box.id, step);
    box.classList.toggle("scNameCompDisabled", disabled);
    if (disabled) {
      box.setAttribute("aria-disabled", "true");
      box.classList.remove("selected");
    } else if (wasDisabled) {
      box.removeAttribute("aria-disabled");
    }
  }
}

// Reuse the existing chain controls, moving their one DOM instance outside
// the closed settings panel only for steps that explicitly request them.
function fScenarioApplyChainNavigation(show) {
  var box = document.getElementById("chainStepperBox");
  var host = document.getElementById("scChainNavigation");
  var panel = document.getElementById("nameSettingsPanel");
  var active = MuLERMoCScenario.present && show &&
    show.chainNavigation === true && show.naming !== false;
  if (!active || !box || !panel || !panel.parentNode) {
    if (host) {
      if (box && box.parentNode === host) {
        var home = box.__scChainNavigationHome;
        if (home && home.isConnected) home.appendChild(box);
        else if (panel) panel.appendChild(box);
      }
      host.remove();
    }
    return;
  }
  if (!host) {
    host = document.createElement("div");
    host.id = "scChainNavigation";
    host.className = "scChainNavigation";
    panel.parentNode.insertBefore(host, panel);
  }
  if (box.parentNode !== host) {
    box.__scChainNavigationHome = box.parentNode;
    host.appendChild(box);
  }
  host.setAttribute("role", "group");
  var label = box.querySelector(".settingLabel");
  if (label) host.setAttribute("aria-label", label.textContent);
  ["chainPrevBtn", "chainNextBtn"].forEach(function (id) {
    var button = document.getElementById(id);
    if (button && button.getAttribute("data-tooltip")) {
      button.setAttribute("aria-label", button.getAttribute("data-tooltip"));
    }
  });
  if (typeof fRenderChainStepper === "function") fRenderChainStepper();
}

// Transient display state: never added to a step, exported JSON or quiz receipt.
function fScenarioNumberingDirectionContext() {
  var scenario = fScenarioPresent();
  var step = scenario && scenario.steps && scenario.steps[scenario.index];
  var show = step && step.show;
  if (!MuLERMoCScenario.present || !show || show.numberingDirection !== true ||
      show.naming === false || show.nameClick === false ||
      !show.viewers || show.viewers["2D"] === false || show.viewers["3D"] !== false ||
      step.selectedMol !== selectedMol || fScenarioNameCompDisabled("comp5", step) ||
      (step.styleName && ["hidden", "gone"].some(function (field) {
        return Array.isArray(step.styleName[field]) && step.styleName[field].indexOf("comp5") !== -1;
      }))) {
    MuLERMoCScenario.numberingDirection = null;
    return null;
  }
  var choices = null;
  try {
    choices = fEquivalentParentNumberingDirections(jsmeNomeclatureApplet.molFile(),
      mainChainAtomsList, allAtomsTypeList, bondList);
  } catch (e) { /* not yet ready or unsupported: retain ordinary numbering */ }
  if (!choices) { MuLERMoCScenario.numberingDirection = null; return null; }
  var key = selectedMol + ":" + mainChainAtomsList.join(",");
  var state = MuLERMoCScenario.numberingDirection;
  // Update replaces the step object without entering another presentation
  // step. Identify this live entry by scenario/index/token, then refresh the
  // data reference without silently changing the learner's chosen direction.
  if (!state || state.scenario !== scenario || state.index !== scenario.index ||
      state.token !== MuLERMoCScenario.applyToken || state.key !== key) {
    state = { scenario: scenario, index: scenario.index, token: MuLERMoCScenario.applyToken,
      step: step, key: key, direction: "left" };
    MuLERMoCScenario.numberingDirection = state;
  } else state.step = step;
  return { state: state, choices: choices };
}

function fScenarioNumberingDirectionAtoms() {
  var context = fScenarioNumberingDirectionContext();
  return context ? context.choices[context.state.direction].slice() : null;
}

function fScenarioChooseNumberingDirection(direction) {
  if (direction !== "left" && direction !== "right") return;
  var context = fScenarioNumberingDirectionContext();
  if (!context) return;
  context.state.direction = direction;
  // A deliberate learner action supersedes the delayed initial highlight.
  var pending = MuLERMoCScenario.pending3D;
  if (pending && pending.token === MuLERMoCScenario.applyToken) pending.done = true;
  $(".nameCompBox").removeClass("selected");
  nameAnalysisMode = "none";
  fScenarioClickNameBox(Object.assign({}, context.state.step, { nameAnalysisMode: "compCarbonsCount" }));
  currNumberEl = 0;
  fShowNumbering(0);
  fScenarioApplyNumberingDirection();
}

function fScenarioApplyNumberingDirection() {
  var host = document.getElementById("scNumberingDirection");
  var context = fScenarioNumberingDirectionContext();
  var panel = document.getElementById("nameSettingsPanel");
  if (!context || !panel || !panel.parentNode) {
    if (host) host.remove();
    return;
  }
  var en = context.state.step.lang === "en";
  if (!host) {
    host = document.createElement("div");
    host.id = "scNumberingDirection";
    host.className = "scNumberingDirection";
    host.setAttribute("role", "group");
    var label = document.createElement("span");
    label.id = "scNumberingDirectionLabel";
    host.appendChild(label);
    host.setAttribute("aria-labelledby", label.id);
    ["left", "right"].forEach(function (direction) {
      var button = document.createElement("button");
      button.type = "button";
      button.id = "scNumbering" + (direction === "left" ? "Left" : "Right");
      button.addEventListener("click", function () { fScenarioChooseNumberingDirection(direction); });
      host.appendChild(button);
    });
    panel.parentNode.insertBefore(host, panel);
  }
  document.getElementById("scNumberingDirectionLabel").textContent = en ? "Numbering" : "Αρίθμηση";
  ["left", "right"].forEach(function (direction) {
    var button = document.getElementById("scNumbering" + (direction === "left" ? "Left" : "Right"));
    button.textContent = direction === "left" ? (en ? "From the left" : "Από αριστερά") : (en ? "From the right" : "Από δεξιά");
    button.setAttribute("aria-pressed", context.state.direction === direction ? "true" : "false");
  });
}

function fScenarioDefaults(step, i) {
  var d = {
    n: i + 1,
    nameBoxLayout: 1,
    lang: "gr",
    title: step.selectedMol || "step " + (i + 1),
    note: "",
    noteFormat: "text",
    mode2D: "condensed",
    mainChainMode: "algorithmic",
    chainIdx: 0,
    etherNamingMode: "iupac",
    substNamingMode: "school",
    nameAnalysisMode: "none",
    selectedRule: null,
    style2D: { atomColors: false, colorMode: "atom", zigzag: false, zoom: 2.0 },
    styleName: { box: true, cross: false, etherNaming: "iupac", panelOpen: true, hidden: [] },
    styleHighlight: { bondAtoms: true, numberingAtoms: true, numberingBonds: true },
    styleText: { fontSizePx: null, textWidthPx: null, columns: null, position: null },
    audio: { narrate: false },
    menuSubset: [],
    menuGroups: ["molecules"],
    view3D: { style: "ballnstick", spin: false, showH: true, atomSymbols: true, moveto: null },
    show: {
      menu: false, viewerButtons: false, viewerSettings: false,
      viewers: { "2D": true, "3D": true },
      viewerMaxHeight: "full",
      viewerBothHeight: "full",
      controls: { "2D": false, "3D": false },
      save: { "2D": false, "3D": false },
      naming: true, nameSettings: false, nameEye: false, nameExpanded: false, audio: false, rule: false, text: true,
    },
  };
  var out = Object.assign({}, d, step);
  var titleLogo = fScenarioValidTitleLogo(step.titleLogo);
  if (titleLogo) out.titleLogo = titleLogo;
  else delete out.titleLogo;
  if (Object.prototype.hasOwnProperty.call(step, "checkpoint")) {
    out.checkpoint = fScenarioCheckpointApi({ steps: [step] }).validateCheckpoint(step.checkpoint);
  }
  ["style2D", "styleName", "styleHighlight", "styleText", "audio", "view3D", "show"].forEach(function (k) {
    out[k] = Object.assign({}, d[k], step[k] || {});
  });
  out.show.viewers = Object.assign({}, d.show.viewers, (step.show || {}).viewers || {});
  out.show.controls = Object.assign({}, d.show.controls, (step.show || {}).controls || {});
  out.show.save = Object.assign({}, d.show.save, (step.show || {}).save || {});
  if (Object.prototype.hasOwnProperty.call(out.show, "alkoxyRule")) {
    out.show.alkoxyRule = out.show.alkoxyRule === true;
  }
  if (Object.prototype.hasOwnProperty.call(out.show, "chainNavigation")) {
    out.show.chainNavigation = out.show.chainNavigation === true;
  }
  if (Object.prototype.hasOwnProperty.call(out.show, "numberingDirection")) {
    out.show.numberingDirection = out.show.numberingDirection === true;
  }
  // Single-viewer max height: normalize silently (null = Auto); the validate
  // path warns on non-empty invalid input.
  out.show.viewerMaxHeight = fScenarioValidViewerMaxHeight(
    out.show.viewerMaxHeight === undefined ? null : out.show.viewerMaxHeight
  );
  // Double-viewer height: normalize silently (null = Auto); the validate path
  // warns on non-empty invalid input.
  out.show.viewerBothHeight = fScenarioValidViewerBothHeight(
    out.show.viewerBothHeight === undefined ? null : out.show.viewerBothHeight
  );
  // removed 2026-10-06 (not in this phase): legacy files may still carry
  // externalLinks / show.infoHost — strip silently, no warning.
  delete out.externalLinks;
  if (out.show) delete out.show.infoHost;
  // arrays copy by value, not by reference (steps stay independent)
  out.menuSubset = Array.isArray(step.menuSubset) ? step.menuSubset.slice() : [];
  out.styleName.hidden = Array.isArray(step.styleName && step.styleName.hidden) ? step.styleName.hidden.slice() : [];
  if (Array.isArray(out.styleName.gone)) out.styleName.gone = out.styleName.gone.slice();
  else delete out.styleName.gone;
  if (Object.prototype.hasOwnProperty.call(out.styleName, "disabled")) {
    out.styleName.disabled = fScenarioValidDisabledNameComps(out.styleName.disabled);
  }
  out.menuGroups = fScenarioValidMenuGroups(step.menuGroups);
  // Whole-text size/width/columns: normalize silently (font 12–28, width
  // 320–1200, columns 1|2 → 2 else null). The validate path warns on
  // non-empty invalid input.
  out.styleText = {
    fontSizePx: fScenarioValidFontSizePx(out.styleText ? out.styleText.fontSizePx : null),
    textWidthPx: fScenarioValidTextWidthPx(out.styleText ? out.styleText.textWidthPx : null),
    columns: fScenarioValidColumns(out.styleText ? out.styleText.columns : null),
    position: fScenarioValidTextPosition(out.styleText ? out.styleText.position : null)
  };
  out.n = i + 1;
  out.nameBoxLayout = fScenarioValidNameBoxLayout(step.nameBoxLayout, step);
  // Step language (additive, no version bump): en|gr, legacy/unknown → gr.
  // Silent here; fScenarioValidate warns on invalid present values.
  var _rawLang = step ? step.lang : undefined;
  out.lang = (_rawLang === "en" || _rawLang === "gr") ? _rawLang : "gr";
  return out;
}

function fScenarioValidate(obj) {
  var warnings = [];
  if (!obj || typeof obj !== "object") return { ok: false, warnings: ["Not a scenario object."] };
  var v = obj.scenarioVersion;
  if (typeof v === "undefined") {
    warnings.push("Legacy file (no scenarioVersion) — migrated in memory; Export to upgrade.");
  } else if (v > MuLERMoCScenario.SUPPORTED_VERSION) {
    return { ok: false, warnings: ["File needs a newer app (scenarioVersion " + v + ")."] };
  }
  if (!Array.isArray(obj.steps) || !obj.steps.length) {
    return { ok: false, warnings: ["Scenario has no steps."] };
  }
  var hasCheckpoints = fScenarioHasCheckpoints(obj);
  if (hasCheckpoints && v !== 2) {
    return { ok: false, warnings: ["Mandatory checkpoints require scenarioVersion 2."] };
  }
  if (hasCheckpoints) {
    try {
      var checkpointApi = fScenarioCheckpointApi(obj);
      obj.steps.forEach(function (step) {
        if (step && Object.prototype.hasOwnProperty.call(step, "checkpoint")) checkpointApi.validateCheckpoint(step.checkpoint);
      });
    } catch (eCheckpoint) {
      return { ok: false, warnings: ["Invalid mandatory checkpoint: " + eCheckpoint.message] };
    }
  }
  var steps = [];
  var skippedCheckpoint = false;
  obj.steps.forEach(function (s, i) {
    var hasMol = !!(s && s.selectedMol && typeof nameExamples !== "undefined" && nameExamples[s.selectedMol]);
    if (s && s.selectedMol && !hasMol) {
      if (Object.prototype.hasOwnProperty.call(s, "checkpoint")) skippedCheckpoint = true;
      warnings.push("Step " + (i + 1) + ": unknown molecule '" + s.selectedMol + "' — skipped.");
      return;
    }
    var st = fScenarioDefaults(s, steps.length);
    if (Object.prototype.hasOwnProperty.call(s, "titleLogo") && !fScenarioValidTitleLogo(s.titleLogo)) {
      warnings.push("Step " + (i + 1) + ": invalid title logo discarded (text title used).");
    }
    if (typeof s.nameBoxLayout !== "undefined" && s.nameBoxLayout !== 1 && s.nameBoxLayout !== 2) {
      warnings.push("Step " + (i + 1) + ": invalid name-box layout discarded (legacy layout used).");
    }
    var _rawNF = s && typeof s.noteFormat !== "undefined" ? s.noteFormat : null;
    if (_rawNF !== null && _rawNF !== "" && _rawNF !== "text" && _rawNF !== "html") {
      warnings.push("Step " + (i + 1) + ": invalid note format discarded (text used).");
    }
    st.noteFormat = _rawNF === "html" ? "html" : "text";
    if (st.mode2D === "diagramatic") {
      st.mode2D = "skeletal";
      warnings.push("Step " + (i + 1) + ": legacy 2D mode 'diagramatic' migrated to 'skeletal'.");
    }
    var _rawPx = s && s.styleText ? s.styleText.fontSizePx : null;
    if (_rawPx !== null && typeof _rawPx !== "undefined" && String(_rawPx) !== "" && fScenarioValidFontSizePx(_rawPx) === null) {
      warnings.push("Step " + (i + 1) + ": invalid text size discarded (default 18px used).");
    }
    var _rawW = s && s.styleText ? s.styleText.textWidthPx : null;
    if (_rawW !== null && typeof _rawW !== "undefined" && String(_rawW) !== "" && fScenarioValidTextWidthPx(_rawW) === null) {
      warnings.push("Step " + (i + 1) + ": invalid text width discarded (default auto used).");
    }
    var _rawC = s && s.styleText ? s.styleText.columns : null;
    if (_rawC !== null && typeof _rawC !== "undefined" && String(_rawC) !== "" && fScenarioValidColumns(_rawC) === null && String(_rawC) !== "1") {
      warnings.push("Step " + (i + 1) + ": invalid column count discarded (default 1 column used).");
    }
    var _rawPos = s && s.styleText ? s.styleText.position : null;
    if (_rawPos !== null && typeof _rawPos !== "undefined" && String(_rawPos) !== "" && String(_rawPos) !== "top" && fScenarioValidTextPosition(_rawPos) === null) {
      warnings.push("Step " + (i + 1) + ": invalid text position discarded (top used).");
    }
    var _rawVMH = s && s.show ? s.show.viewerMaxHeight : null;
    if (_rawVMH !== null && typeof _rawVMH !== "undefined" && String(_rawVMH) !== "" && fScenarioValidViewerMaxHeight(_rawVMH) === null) {
      warnings.push("Step " + (i + 1) + ": invalid viewer height discarded (Auto used).");
    }
    var _rawVBH = s && s.show ? s.show.viewerBothHeight : null;
    if (_rawVBH !== null && typeof _rawVBH !== "undefined" && String(_rawVBH) !== "" && fScenarioValidViewerBothHeight(_rawVBH) === null) {
      warnings.push("Step " + (i + 1) + ": invalid double-viewer height discarded (Auto used).");
    }
    var rawMoveto = st.view3D && st.view3D.moveto ? st.view3D.moveto : null;
    st.view3D.moveto = fScenarioValidMoveto(st.view3D.moveto);
    if (rawMoveto && !st.view3D.moveto) {
      warnings.push("Step " + (i + 1) + ": invalid 3D view discarded (default used) — re-capture with rotate off.");
    }
    // Main-chain walk index (v47 stepper): additive, no version bump. Integer
    // >= 0 else 0 (warned when a present value is discarded); clamped to the
    // live pool at apply time since pool length is molecule-dependent.
    var _rawChain = (s && typeof s.chainIdx !== "undefined" && s.chainIdx !== "") ? s.chainIdx : null;
    st.chainIdx = fScenarioValidChainIdx(_rawChain);
    if (_rawChain !== null && st.chainIdx === 0 && String(_rawChain) !== "0") {
      warnings.push("Step " + (i + 1) + ": invalid chain step discarded (default used).");
    }
    // v58 scenario quizzes (additive, no version bump): optional live task.
    // Anything malformed is dropped with a warning; the step stays a plain
    // classic step. Forward-compatible: unknown quiz kinds are kept as-is
    // (future activity types). Worked-example snapshots are retired —
    // classic replay shows solved steps — and are dropped with a warning.
    (function () {
      try {
        var qz = (s && typeof s.quiz !== "undefined") ? s.quiz : undefined;
        if (qz === undefined || qz === null) return;
        if (typeof qz !== "object" || Array.isArray(qz)) {
          warnings.push("Step " + (i + 1) + ": invalid quiz task discarded (classic step kept).");
          return;
        }
        var qm = (qz.mode === null || qz.mode === undefined) ? "" : String(qz.mode);
        var qmol = (qz.mol === null || qz.mol === undefined) ? "" : String(qz.mol);
        // v58.39: infer a pinned molecule for legacy menu-less quiz steps that
        // never stored `mol`; explicit `mol:""` remains deferred/menu.
        try {
          var _stepHasMenuPre = Array.isArray(s.menuSubset) && s.menuSubset.length > 1;
          if ((typeof qz.mol === "undefined" || qz.mol === null) && s.selectedMol && !_stepHasMenuPre) {
            qmol = String(s.selectedMol);
          }
        } catch (eQmInfer) {}
        if (!qm || qm === "none") {
          warnings.push("Step " + (i + 1) + ": quiz task without a mode discarded (classic step kept).");
          return;
        }
        if (qmol && hasMol && qmol !== st.selectedMol) {
          warnings.push("Step " + (i + 1) + ": quiz molecule differs from the step molecule — kept, will not arm there.");
        }
        // v58.11 required set: quiz.modes (+ author labels). Sanitized to a
        // bounded string list; absent/empty = compute per molecule (legacy
        // files and deferred menu quizzes). Unknown modes are kept
        // (forward-compatible) but warned about.
        var _qmList = [];
        try {
          if (Object.prototype.toString.call(qz.modes) === "[object Array]") {
            for (var _mi = 0; _mi < qz.modes.length && _qmList.length < 20; _mi++) {
              var _mv = (qz.modes[_mi] === null || qz.modes[_mi] === undefined) ? "" : String(qz.modes[_mi]);
              if (_mv && _mv !== "none" && _qmList.indexOf(_mv) < 0) _qmList.push(_mv);
            }
          }
        } catch (eQM) { _qmList = []; }
        if (_qmList.length && _qmList.indexOf(qm) < 0) _qmList.unshift(qm);
        // Deferred (menu) tasks are per picked molecule: drop any stored set.
        if (!qmol) _qmList = [];
        try {
          // Only warn for modes that are not a known name-component mode at
          // all: registry resolvers + the box-id map (branch pieces included).
          // Forward-compatible: the task is kept either way.
          var _known = (typeof MULER_QUIZ_TARGET_RESOLVERS !== "undefined" && MULER_QUIZ_TARGET_RESOLVERS) ? MULER_QUIZ_TARGET_RESOLVERS : null;
          var _hasBox = false;
          try { _hasBox = !!(typeof fMulerQuizBoxIdForMode === "function" && fMulerQuizBoxIdForMode(qm)); } catch (eHB) { _hasBox = false; }
          if (_known && !Object.prototype.hasOwnProperty.call(_known, qm) && !_hasBox) {
            warnings.push("Step " + (i + 1) + ": unknown quiz mode '" + qm + "' kept (may not arm).");
          }
        } catch (eKM) {}
        var _qlList = [];
        try {
          if (_qmList.length && Object.prototype.toString.call(qz.modeLabels) === "[object Array]") {
            for (var _li = 0; _li < qz.modeLabels.length && _li < _qmList.length; _li++) {
              var _lv = (qz.modeLabels[_li] === null || qz.modeLabels[_li] === undefined) ? "" : String(qz.modeLabels[_li]);
              _lv = _lv.replace(/\s+/g, " ").replace(/^[-\s]+/, "").replace(/[-\s]+$/, "").trim().slice(0, 24);
              _qlList.push(_lv);
            }
          }
        } catch (eQL) { _qlList = []; }
        st.quiz = {
          kind: (qz.kind === null || qz.kind === undefined) ? "nameComp" : String(qz.kind),
          mode: qm,
          mol: qmol,
          prompt: (qz.prompt === null || qz.prompt === undefined) ? "" : String(qz.prompt),
        };
        if (_qmList.length) st.quiz.modes = _qmList;
        if (_qlList.length && _qlList.length === _qmList.length) st.quiz.modeLabels = _qlList;
        st.requireSolution = (s.requireSolution === false) ? false : true;
        // v58 preSolved: authored solved baseline {mol: [modes]}. Anything
        // malformed is dropped (empty baseline); the task itself is kept.
        (function () {
          try {
            var _pv = (qz && typeof qz.preSolved !== "undefined") ? qz.preSolved : undefined;
            if (_pv === undefined || _pv === null) return;
            var _pm = {};
            if (typeof _pv === "object" && !Array.isArray(_pv)) {
              for (var _pk in _pv) {
                if (!_pk || typeof _pk !== "string") continue;
                var _pa = _pv[_pk];
                if (!Array.isArray(_pa)) continue;
                var _pc = [];
                for (var _pi = 0; _pi < _pa.length && _pc.length < 40; _pi++) {
                  var _ms = (_pa[_pi] === null || _pa[_pi] === undefined) ? "" : String(_pa[_pi]);
                  if (_ms && _ms !== "none" && _pc.indexOf(_ms) < 0) _pc.push(_ms);
                }
                if (_pc.length) _pm[_pk] = _pc;
              }
            }
            st.quiz.preSolved = _pm;
          } catch (ePV) { try { st.quiz.preSolved = {}; } catch (ePV2) {} }
        })();
        // Deferred type set (v58.38): additive, sanitized to known keys;
        // absent stays legacy all-capable.
        (function () {
          try {
            var _tv = (qz && typeof qz.types !== "undefined") ? qz.types : undefined;
            if (_tv === undefined || _tv === null) return;
            var _tout = [];
            if (Object.prototype.toString.call(_tv) === "[object Array]") {
              for (var _ti2 = 0; _ti2 < _tv.length && _tout.length < 16; _ti2++) {
                var _ts = String(_tv[_ti2] || "");
                if (SCENARIO_QUIZ_TYPES.indexOf(_ts) >= 0 && _tout.indexOf(_ts) < 0) _tout.push(_ts);
              }
            }
            if (_tout.length) st.quiz.types = _tout;
            else if (!qmol) warnings.push("Step " + (i + 1) + ": menu quiz has no valid types; treated as legacy all-capable.");
          } catch (eTV) {}
        })();
        // v58.44: author-chosen start component (molecule quizzes only).
        // Absent/empty = idle start (the student picks). Deferred (menu)
        // quizzes never carry one; runtime re-validates against the todo.
        (function () {
          try {
            var _smv = (qz && typeof qz.startMode !== "undefined" && qz.startMode !== null) ? String(qz.startMode) : "";
            if (_smv && _smv !== "none" && qmol) st.quiz.startMode = _smv;
          } catch (eSM) {}
        })();
        if (s && typeof s.quizSnapshot !== "undefined" && s.quizSnapshot !== null) {
          warnings.push("Step " + (i + 1) + ": worked-example snapshots are retired (classic replay shows solved steps) — dropped.");
        }
      } catch (eQV) {
        try { warnings.push("Step " + (i + 1) + ": invalid quiz data discarded (classic step kept)."); } catch (eW) {}
      }
    })();
    // Step language: en|gr kept, legacy/unknown → Greek default.
    var _rawLang = s && typeof s.lang !== "undefined" ? s.lang : null;
    if (_rawLang !== "en" && _rawLang !== "gr" && _rawLang !== null && _rawLang !== "" && typeof _rawLang !== "undefined") {
      warnings.push("Step " + (i + 1) + ": invalid language discarded (Greek used).");
    }
    // menu derivation (mirrors fScenarioCapture; stored show.menu is
    // ignored so legacy files migrate): single pick collapses to the
    // step molecule, selection wins over a stray pick, menu shows only
    // for 2+ picks (molecule + menu, or molecule-less menu-only).
    var kept = [];
    (st.menuSubset || []).forEach(function (m) {
      if (m && typeof nameExamples !== "undefined" && nameExamples[m]) {
        if (kept.indexOf(m) < 0) kept.push(m);
      } else {
        warnings.push("Step " + (i + 1) + ": menu subset drops unknown molecule '" + m + "'.");
      }
    });
    if (!hasMol && kept.length === 1) {
      st.selectedMol = kept[0];
      hasMol = true;
      warnings.push("Step " + (i + 1) + ": single pick adopted as the step molecule.");
    }
    var showMenu = kept.length > 1;
    if (showMenu && hasMol && kept.indexOf(st.selectedMol) < 0) {
      kept.unshift(st.selectedMol);
      warnings.push("Step " + (i + 1) + ": its molecule added to the menu subset.");
    }
    if (!showMenu) kept = [];
    st.show = st.show || {};
    st.show.menu = showMenu;
    // Quiz steps are answerable only with the name boxes visible and
    // clickable — coerce imported/legacy files (no warning: it is implied).
    if (st.quiz && st.quiz.mode && st.quiz.mode !== "none") {
      st.show.nameClick = true;
      st.show.naming = true;
    }
    if (!hasMol) {
      // Menu-only step (selectedMol null): needs a browsable subset.
      if (!kept.length) {
        if (Object.prototype.hasOwnProperty.call(s, "checkpoint")) skippedCheckpoint = true;
        warnings.push("Step " + (i + 1) + ": no molecule and no menu subset — skipped.");
        return;
      }
      // Valid menu-only step: no warning (boot/import stay silent; the
      // save-time "Saved menu-only step" confirmation already informed the author).
    }
    st.menuSubset = kept;
    // v58.44: a menu-less molecule step must not keep a deferred quiz marker
    // (old imports / preserved tasks); pin it to the step molecule.
    try { fScenarioQuizPinMolecule(st); } catch (ePinV) {}
    steps.push(st);
  });
  if (skippedCheckpoint) return { ok: false, warnings: warnings.concat(["A mandatory checkpoint step cannot be skipped."]) };
  if (!steps.length) return { ok: false, warnings: warnings.concat(["No valid steps left."]) };
  // Scenario metadata (additive, no version bump): author defaults to
  // "Unknown" when blank/absent/invalid; a valid creation date is kept,
  // an invalid one is dropped with a warning (the card stamps its own).
  var _author = fScenarioValidAuthor(obj.author);
  if (typeof obj.author !== "undefined" && obj.author !== null &&
    typeof obj.author !== "string") {
    warnings.push("Invalid author discarded (Unknown used).");
  }
  var _created = fScenarioValidCreated(obj.created);
  if (typeof obj.created !== "undefined" && obj.created !== null &&
    obj.created !== "" && !_created) {
    warnings.push("Invalid creation date discarded.");
  }
  return {
    ok: true,
    scenarioVersion: hasCheckpoints ? 2 : 1,
    steps: steps,
    title: obj.title || obj.scenario || "scenario",
    author: _author,
    created: _created,
    showStepNumbers: obj.showStepNumbers !== false,
    reserveTitleSpace: obj.reserveTitleSpace === true,
    warnings: warnings
  };
}

// One-time bar chrome repaint (no rebuild → no state loss): author bar,
// play bar, scenario tab. Panels/rows rebuild via fScenarioRenderList.
function fScenarioRepaintStaticChrome() {
  var T = function (k, gr) { try { return (typeof fMulerT === "function") ? fMulerT(k) : gr; } catch (e) { return gr; } };
  var setT = function (id, k, gr) {
    try { var el = document.getElementById(id); if (el) el.setAttribute("data-tooltip", T(k, gr)); } catch (e) {}
  };
  var setA = function (id, k, gr) {
    try { var el = document.getElementById(id); if (el) el.setAttribute("aria-label", T(k, gr)); } catch (e) {}
  };
  setT("scNew", "newScenario", "Νέο κενό σενάριο");
  setT("scImport", "uploadScenario", "Φόρτωση σεναρίου (JSON)");
  try { var tt = document.querySelector("#scenarioAuthorBar .scTitleText"); if (tt) tt.textContent = T("scenarios", "Σενάρια Παρουσίασης"); } catch (e) {}
  setT("scPin", "pinAside", "Καρφίτσωμα δίπλα στο περιεχόμενο");
  setT("scCloseBar", "close", "Κλείσιμο (ESC)");
  setT("scPrev", "prevStep", "Προηγούμενο βήμα"); setA("scPrev", "prevStep", "Προηγούμενο βήμα");
  setT("scNext", "nextStep", "Επόμενο βήμα"); setA("scNext", "nextStep", "Επόμενο βήμα");
  setT("scExit", "exit", "Έξοδος (ESC)");
  setA("scScenarioId", "scenarioLabel", "Σενάριο παρουσίασης");
  try {
    var tab = document.querySelector(".scTabText");
    if (tab) tab.textContent = T("scenariosShort", "Σενάρια");
    var tabBtn = tab && tab.closest ? tab.closest("[data-tooltip]") : null;
    if (tabBtn) tabBtn.setAttribute("data-tooltip", T("teachingScenarios", "Σενάρια διδασκαλίας"));
  } catch (e) {}
}
// ── apply ──────────────────────────────────────────────────────────────
function fScenarioSetCheck(id, on, selectedCls, unselectedCls) {
  var el = document.getElementById(id);
  if (!el) return;
  var input = null;
  try {
    input = el.matches && el.matches("input") ? el : (el.querySelector ? el.querySelector("input[type='checkbox'], input[type='radio']") : null);
  } catch (eI) { input = null; }
  if (input) input.checked = !!on;
  el.classList.remove(on ? unselectedCls : selectedCls);
  el.classList.add(on ? selectedCls : unselectedCls);
}

// Control-bar visuals mirror the restored globals: radios, checkboxes and
// the style dropdown are click-driven UI that fScenarioApply would otherwise
// leave showing the author's live states in presentation. All lookups are
// guarded; zigzag/disabled states come from fUpdateDiagr2DButton.
function fScenarioSyncControlUi() {
  try {
    if (typeof fUpdateDiagr2DButton === "function") fUpdateDiagr2DButton();
  } catch (e) {
    /* controls unavailable */
  }
  // Panel checkboxes/radios/sliders mirror the restored globals through the
  // viewer-settings registry (single loop; per-row sync lives in molview).
  // Chain-mode radio needs mode2D resolved (done by fUpdateDiagr2DButton
  // above); the loop runs after the 2D-radio paint for the same reason.
  try {
    if (typeof fSyncViewerSettingsUI === "function") fSyncViewerSettingsUI();
  } catch (e) {
    /* controls unavailable */
  }
  try {
    var m2d = typeof mode2D !== "undefined" ? mode2D : "condensed";
    var idx = m2d === "expanded" ? 1 : (m2d === "skeletal" || m2d === "condensedZigZag") ? 2 : 0;
    var btns = document.querySelectorAll("#view2DTools input[name='mode2D']");
    for (var k = 0; k < btns.length; k++) btns[k].checked = (k === idx);
  } catch (e) {
    /* controls unavailable */
  }
  try {
    if (typeof fSyncMode2DUI === "function") fSyncMode2DUI();
  } catch (eM2) {
    /* dropdown unavailable */
  }
  try {
    if (typeof atomSymbols3DFlag !== "undefined") fScenarioSetCheck("atomSymbolsCheck", !!atomSymbols3DFlag, "selectedCheck", "unselectedCheck");
    if (typeof hydrogens3DFlag !== "undefined") fScenarioSetCheck("hydrogensCheck", !!hydrogens3DFlag, "selectedCheck", "unselectedCheck");
    if (typeof fSyncRotate3DBtn === "function") fSyncRotate3DBtn();
  } catch (e) {
    /* controls unavailable */
  }
  // (2D color panel rows sync via the registry loop above.)
  try {
    if (typeof fSyncStyle3DUI === "function" && typeof vis3D !== "undefined") {
      fSyncStyle3DUI(vis3D);
    }
  } catch (e) {
    /* controls unavailable */
  }
  // Master eye-edit button mirrors the live-only authoring flag (single
  // icon + .active highlight).
  try {
    var _eyeBtn = document.getElementById("nameStyleEyeToggle");
    if (_eyeBtn && typeof svgEyeState !== "undefined") {
      _eyeBtn.innerHTML = svgEyeState;
      _eyeBtn.classList.toggle("active", window.nameEyeEdit === true);
    }
  } catch (e) {
    /* naming controls unavailable */
  }
  // Narration toggle mirrors narrateAnalysisFlag (icon + .active highlight).
  try {
    var _narrBtn = document.getElementById("narrateAnalysisToggle");
    if (_narrBtn && typeof svgSpeaker !== "undefined" && typeof svgMute !== "undefined"
      && typeof narrateAnalysisFlag !== "undefined") {
      _narrBtn.innerHTML = narrateAnalysisFlag ? svgSpeaker : svgMute;
      _narrBtn.classList.toggle("active", narrateAnalysisFlag === true);
    }
  } catch (e) {
    /* naming controls unavailable */
  }
}

// Spin switch only (cheap): the 3D toolbar button (#rotate3DBtn) must mirror
// the step's view3D.spin after the async spin restore, not only at the
// pre-load sync.
function fScenarioSyncSpinUi() {
  try {
    if (typeof fSyncRotate3DBtn === "function") fSyncRotate3DBtn();
  } catch (e) { /* controls unavailable */ }
}

// Checkbox settings live only as DOM classes (no JS global) — capture them
// literally; a missing element falls back to the UI default.
function fScenarioCheck(id, fallback) {
  try {
    var el = document.getElementById(id);
    if (!el) return !!fallback;
    return el.classList.contains("selectedCheck");
  } catch (e) {
    return !!fallback;
  }
}

// Author checkbox states (highlight options) stashed on Present entry so Exit
// can restore the author's working settings instead of the step's values.
function fScenarioStashAuthorSettings() {
  MuLERMoCScenario.authorSettings = {
    nameBoxLayoutContext: MuLERMoCScenario.nameBoxLayoutContext,
    bondAtoms: fScenarioCheck("bondAtomsCheck", true),
    numberingAtoms: fScenarioCheck("highlightNumberingCheck", true),
    numberingBonds: fScenarioCheck("highlightNumberingBondsCheck", true),
    nameHidden: Array.isArray(window.nameHiddenComps) ? window.nameHiddenComps.slice() : [],
    nameGone: Array.isArray(window.nameGoneComps) ? window.nameGoneComps.slice() : [],
    nameEyeEdit: window.nameEyeEdit === true,
    rotate: !!(typeof rotateFlag !== "undefined" && rotateFlag),
    zoom: (typeof molZoom2D !== "undefined" ? molZoom2D : 2.0),
    viewerMaxHeight: (typeof viewerMaxH !== "undefined" ? viewerMaxH : null),
    viewerBothHeight: (typeof viewerBothH !== "undefined" ? viewerBothH : null),
    nameExpanded: !!window.nameExpanded,
    menuCollapsed: (function () { try { var m = document.getElementById("menuCol"); return !!(m && m.classList && m.classList.contains("collapsed")); } catch (e) { return false; } })(),
  };
  // Authoring-only chrome: a collapsed menu rail would strand menu-showing
  // steps, so expand for the run (no localStorage write — the stash owns it).
  try {
    var _mc = document.getElementById("menuCol");
    if (_mc && _mc.classList) _mc.classList.remove("collapsed");
    var _mb = document.getElementById("menuCollapseBtn");
    if (_mb) {
      var _mt = "Σύμπτυξη μενού";
      try { if (typeof fMulerT === "function") _mt = fMulerT("collapseMenu"); } catch (eMT) {}
      _mb.setAttribute("data-tooltip", _mt);
      _mb.setAttribute("aria-label", _mt);
      _mb.setAttribute("aria-expanded", "true");
    }
  } catch (eMC) { /* menu expand best-effort */ }
}

function fScenarioRestoreAuthorSettings() {
  var a = MuLERMoCScenario.authorSettings;
  var previousLayout = MuLERMoCScenario.nameBoxLayoutContext;
  if (!a) {
    fScenarioClearNameBoxLayout();
    try {
      if (typeof fShowNameAnalysis === "function") fShowNameAnalysis();
      fScenarioInvalidateChangedNameBoxSelection(previousLayout);
    } catch (eLayout) { /* naming unavailable */ }
    return;
  }
  MuLERMoCScenario.nameBoxLayoutContext =
    a.nameBoxLayoutContext === 1 || a.nameBoxLayoutContext === 2
      ? a.nameBoxLayoutContext : null;
  fScenarioSetCheck("bondAtomsCheck", !!a.bondAtoms, "selectedCheck", "unselectedCheck");
  fScenarioSetCheck("highlightNumberingCheck", a.numberingAtoms !== false, "selectedCheck", "unselectedCheck");
  fScenarioSetCheck("highlightNumberingBondsCheck", a.numberingBonds !== false, "selectedCheck", "unselectedCheck");
  window.nameHiddenComps = Array.isArray(a.nameHidden) ? a.nameHidden.slice() : [];
  window.nameGoneComps = Array.isArray(a.nameGone) ? a.nameGone.slice() : [];
  window.nameEyeEdit = a.nameEyeEdit === true;
  // Author's 3D spin switch comes back too (step applies overwrote it).
  try {
    if (typeof rotateFlag !== "undefined") rotateFlag = a.rotate === true;
    try { if (typeof fScenarioSyncSpinUi === "function") fScenarioSyncSpinUi(); } catch (eSU3) {}
    if (typeof rotate3D === "function") rotate3D();
  } catch (eRot) { /* 3D unavailable */ }
  // Author's menu-collapse rail comes back too (present entry expanded it).
  try {
    if (typeof fMenuCollapseSet === "function") fMenuCollapseSet(a.menuCollapsed === true);
    else { var _mc2 = document.getElementById("menuCol"); if (_mc2 && _mc2.classList) _mc2.classList.toggle("collapsed", a.menuCollapsed === true); }
  } catch (eMC2) { /* menu collapse best-effort */ }
  // Author's live 2D zoom comes back too (step applies overwrote it);
  // re-apply scale + re-render before the naming rebuild below.
  try {
    if (typeof molZoom2D !== "undefined") molZoom2D = fScenarioValidZoom(a.zoom);
    if (typeof jsmeNomeclatureApplet !== "undefined" && jsmeNomeclatureApplet) {
      if (typeof fApplyMol2DScale === "function") fApplyMol2DScale();
      else jsmeNomeclatureApplet.setMolecularAreaScale(typeof molZoom2D !== "undefined" ? molZoom2D : 2.0);
    }
    if (typeof fUpdateSVG === "function") fUpdateSVG();
  } catch (eZoom) {
    /* applet unavailable */
  }
  // Author's live single-viewer max height comes back too (a step apply may
  // have overwritten it). Re-fit the viewers, then mirror into the control.
  try {
    if (typeof viewerMaxH !== "undefined") viewerMaxH = fScenarioValidViewerMaxHeight(a.viewerMaxHeight);
    if (typeof viewerBothH !== "undefined") viewerBothH = fScenarioValidViewerBothHeight(a.viewerBothHeight);
    if (typeof fResizeViewers === "function") fResizeViewers();
    if (typeof fViewerMaxHeightSync === "function") fViewerMaxHeightSync();
    if (typeof fViewerBothHeightSync === "function") fViewerBothHeightSync();
  } catch (eVMH) {
    /* viewer height restore best-effort */
  }
  // Re-render the name boxes with the author's live hidden set (the last
  // present step's view lingers otherwise); the naming-chrome hook no-ops
  // outside presentation.
  try {
    if (typeof fShowNameAnalysis === "function") fShowNameAnalysis();
    fScenarioInvalidateChangedNameBoxSelection(previousLayout);
  } catch (e) {
    /* naming unavailable */
  }
  // Author's live expanded-name state comes back too (step applies overwrote
  // it). Runs after the rebuild above, which preserves same-molecule opens
  // and closes stale ones.
  try {
    if (typeof fNameExpandOpen === "function" && typeof fNameExpandClose === "function") {
      if (a.nameExpanded) fNameExpandOpen();
      else fNameExpandClose();
    }
  } catch (eExp) { /* expand best-effort */ }
  MuLERMoCScenario.authorSettings = null;
}

// ── menu subset pick (per-step LEARN menus) ──────────────────────────────
// Authors tick molecules (and whole groups) in the left menu; each step stores
// its own copy (`menuSubset`). No Menu checkbox: presentation shows the menu
// only for 2+ picks (derived at capture/validate); a single pick collapses
// to the step molecule and selection wins over a stray pick.
function fScenarioPickHas(mol) {
  return fScenarioActive().menuPick.indexOf(mol) >= 0;
}

function fScenarioSetPick(mol, on) {
  if (!mol) return;
  var act = fScenarioActive();
  var i = act.menuPick.indexOf(mol);
  if (on && i < 0) act.menuPick.push(mol);
  if (!on && i >= 0) act.menuPick.splice(i, 1);
  fScenarioSyncLegacy();
  fScenarioPaintPickUi();
}

function fScenarioSetGroupPick(groupKey, on) {
  try {
    var hdr = document.querySelector('.crossMenuLi[data-group-key="' + groupKey + '"]');
    if (!hdr) return;
    var box = hdr.nextElementSibling;
    if (!box) return;
    var rows = box.querySelectorAll(".menuLi");
    var act = fScenarioActive();
    for (var r = 0; r < rows.length; r++) {
      var mol = rows[r].id;
      if (!mol) continue;
      var i = act.menuPick.indexOf(mol);
      if (on && i < 0) act.menuPick.push(mol);
      if (!on && i >= 0) act.menuPick.splice(i, 1);
    }
    fScenarioSyncLegacy();
  } catch (e) {
    /* menu unavailable */
  }
  fScenarioPaintPickUi();
}

// In pick mode, selecting a molecule also picks it for the snapshot menu
// (called from the teaching-layer row click via a guarded hook).
function fScenarioPickOnSelect(mol) {
  if (MuLERMoCScenario.present || !MuLERMoCScenario.authoring || !MuLERMoCScenario.menuPickMode || !mol) return;
  if (!fScenarioPickHas(mol)) fScenarioSetPick(mol, true);
}

// Unpicking the selected molecule also deselects it (viewers go empty via
// the standard path). Guarded: molview always defines it in the app.
function fScenarioDeselectIfUnpicked() {
  try {
    if (typeof selectedMol !== "undefined" && selectedMol &&
      !fScenarioPickHas(selectedMol) &&
      typeof fDeselectMol === "function") {
      fDeselectMol();
    }
  } catch (e) {
    /* selection unavailable */
  }
}

// Free-browse resync (additive, guarded): selecting a flat-menu row (or any
// in-presentation control) rebuilds the name boxes via the standard path,
// which recreates #nameSettingsBtnDiv/#nameSettingsPanel + voice buttons
// without the presentation hides. Re-assert the current step's naming chrome
// so the freshly browsed molecule honors the step's checkboxes.
function fScenarioOnPresentBrowse() {
  try {
    if (!MuLERMoCScenario.present) return;
    fScenarioApplyNamingChrome();
  } catch (e) {
    /* menu unavailable */
  }
}

// (Re)paints the pick UI after every menu rebuild. Author mode: toggle button
// + checkboxes (tri-state group boxes). Present mode: no checkboxes — apply
// the current step's filter instead (covers grouping switches mid-present).
function fScenarioPaintPickUi() {
  try {
    var menu = document.getElementById("nomeclature2Menu");
    if (!menu) return;
    var title = menu.querySelector(".panelTitle");
    // pick-mode toggle button (authoring mode only)
    var btn = document.getElementById("scPickToggle");
    if (!MuLERMoCScenario.present && MuLERMoCScenario.authoring) {
      if (!btn && title) {
        btn = document.createElement("button");
        btn.id = "scPickToggle";
        btn.type = "button";
        btn.className = "checkBoxContainer unselectedCheck";
        btn.innerHTML = '&nbsp;<span class="checkBox"></span><span class="scPickCount" hidden></span>';
        title.appendChild(btn);
      }
      if (btn) {
        btn.classList.remove("is-hidden");
        btn.style.display = "";
        var n = fScenarioActive().menuPick.length;
        var on = !!MuLERMoCScenario.menuPickMode;
        btn.classList.remove("active");
        btn.classList.toggle("selectedCheck", on);
        btn.classList.toggle("unselectedCheck", !on);
        btn.setAttribute("aria-checked", on ? "true" : "false");
        btn.removeAttribute("title");
        btn.setAttribute("data-tooltip", ((typeof fMulerPre === "function") ? fMulerPre("Επιλογή μορίων για το στιγμιότυπο", "Select molecules for the snapshot", (n ? " (" + n + ")" : "")) : ("Επιλογή μορίων για το στιγμιότυπο" + (n ? " (" + n + ")" : ""))));
        var badge = btn.querySelector(".scPickCount");
        if (badge) {
          badge.textContent = n ? String(n) : "";
          if (n) badge.removeAttribute("hidden");
          else badge.setAttribute("hidden", "");
        }
      }
    } else if (btn) {
      btn.classList.add("is-hidden");
    }
    // strip stale boxes (rebuilt menu), then paint or render
    var stale = menu.querySelectorAll(".scPickBox, .scGroupBox");
    for (var s = 0; s < stale.length; s++) stale[s].remove();
    if (MuLERMoCScenario.present) {
      fScenarioRenderPresentMenu();
      return;
    }
    if (!MuLERMoCScenario.menuPickMode) return;
    var rows = menu.querySelectorAll(".menuLi");
    for (var r = 0; r < rows.length; r++) {
      if (!rows[r].id) continue;
      var box = document.createElement("input");
      box.type = "checkbox";
      box.className = "scPickBox";
      box.title = "Include in snapshot menu";
      box.setAttribute("data-mol", rows[r].id);
      box.checked = fScenarioPickHas(rows[r].id);
      rows[r].insertBefore(box, rows[r].firstChild);
    }
    var hdrs = menu.querySelectorAll(".crossMenuLi");
    for (var h = 0; h < hdrs.length; h++) {
      var gbox = document.createElement("input");
      gbox.type = "checkbox";
      gbox.className = "scGroupBox";
      gbox.title = "Include whole group";
      gbox.setAttribute("data-group", hdrs[h].getAttribute("data-group-key") || "");
      var gboxEl = hdrs[h].nextElementSibling;
      var members = gboxEl ? gboxEl.querySelectorAll(".menuLi") : [];
      var picked = 0, total = 0;
      for (var m = 0; m < members.length; m++) {
        if (!members[m].id) continue;
        total++;
        if (fScenarioPickHas(members[m].id)) picked++;
      }
      gbox.checked = total > 0 && picked === total;
      gbox.indeterminate = picked > 0 && picked < total;
      hdrs[h].insertBefore(gbox, hdrs[h].firstChild);
    }
  } catch (e) {
    /* menu unavailable */
  }
}

// Current step's subset when presentation shows the menu, else null.
function fScenarioStepSubset() {
  var ps = fScenarioPresent();
  var st = ps.steps[ps.index];
  if (!MuLERMoCScenario.present || !st || !st.show || st.show.menu !== true) return null;
  return Array.isArray(st.menuSubset) ? st.menuSubset : [];
}

// Flat present menu for subset steps: a simple per-step molecule list with
// LOCAL numbering (1..N of the shown subset) — never the global dataset
// numbering. Rows keep id + .menuLi so selection marking and click-to-browse
// work unchanged. Rebuilt on every present navigation; Exit rebuilds the
// author menu instead (see exit handler).
// Per-step Ταξινομήσεις Μένου (st.menuGroups): ["molecules"] (or empty →
// fallback) renders the flat list; a single classified mode renders the
// subset grouped (collapsible); 2+ checked modes render a present grouping
// switcher (memory-only choice, default = molecules when checked).
function fScenarioMenuFormula(prop) {
  return String((nameExamples[prop] && nameExamples[prop].formula) || prop)
    .replace(/(\d+)/g, "<sub>$1</sub>")
    .replace(/(['='])/g, '<span class="bondSymbol large">&#9552;</span>')
    .replace(/(['_'])/g, '<span class="bondSymbol">&#9776;</span>');
}
function fScenarioMenuRowHtml(prop, n) {
  var sel = prop === selectedMol ? " selectedLi" : "";
  return "<div id='" + prop + "' class='menuLi" + sel + "'><span class='menuLiCounter'>" + n + ".</span><span class='menuLiFormula'> " + fScenarioMenuFormula(prop) + "</span></div>";
}
function fScenarioPresentMenuGroups() {
  try {
    var ps = fScenarioPresent();
    var st = ps && ps.steps ? ps.steps[ps.index] : null;
    if (!MuLERMoCScenario.present || !st || !st.show || st.show.menu !== true) return ["molecules"];
    return fScenarioValidMenuGroups(st.menuGroups);
  } catch (e) {
    return ["molecules"];
  }
}
var SCENARIO_MENU_GROUP_LABELS = { molecules: "Μόρια", chemclass: "Χημικές Τάξεις", series: "Ομόλογες Σειρές" };
function fScenarioMenuGroupLabel(g) {
  try {
    if (typeof fMulerT === "function" && typeof fMulerLang === "function" && fMulerLang() === "en") {
      if (g === "molecules") return fMulerT("moleculesPlural");
      if (g === "chemclass") return fMulerT("chemClasses");
      if (g === "series") return fMulerT("homolSeries");
    }
  } catch (e) {}
  return SCENARIO_MENU_GROUP_LABELS[g] || g;
}
function fScenarioPresentGroupsHtml(subset, mode, counter) {
  var isChem = mode === "chemclass";
  var buckets = {}, labels = {}, order = [];
  subset.forEach(function (prop) {
    if (!prop || !nameExamples[prop]) return;
    var cl = nameExamples[prop].classification || {};
    var key = isChem ? (cl.chemicalClass || "unclassified") : (cl.seriesKey || "unclassified");
    if (!buckets[key]) {
      buckets[key] = [];
      var lab = isChem
        ? ((typeof chemicalClassLabels !== "undefined" && chemicalClassLabels[key]) || cl.taxonomy)
        : ((typeof homologousSeriesLabels !== "undefined" && homologousSeriesLabels[key]) || cl.taxonomy);
      labels[key] = lab || ((typeof fMulerT === "function") ? fMulerT("unclassified") : "Μη ταξινομημένα");
      order.push(key);
    }
    buckets[key].push(prop);
  });
  // canonical author-menu group order first (never drop picked molecules:
  // leftover keys append after it).
  var canon = isChem
    ? (typeof chemicalClassLabels !== "undefined" ? Object.keys(chemicalClassLabels) : [])
    : (typeof homologousSeriesLabels !== "undefined" ? Object.keys(homologousSeriesLabels).concat(["unclassified"]) : []);
  var seen = {};
  var sorted = [];
  canon.concat(order).forEach(function (k) {
    if (!buckets[k] || seen[k]) return;
    seen[k] = true;
    sorted.push(k);
  });
  var html = "";
  // All groups start shut except the one holding the selected molecule
  // (visible selection on step entry / free-browse).
  var selKey = null;
  if (typeof selectedMol !== "undefined" && selectedMol) {
    for (var sk = 0; sk < sorted.length && !selKey; sk++) {
      if (buckets[sorted[sk]].indexOf(selectedMol) >= 0) selKey = sorted[sk];
    }
  }
  sorted.forEach(function (key) {
    var members = buckets[key];
    try {
      if (typeof fSortPropsByCarbonCount === "function") members = fSortPropsByCarbonCount(members.slice());
    } catch (e) {
      /* keep pick order */
    }
    var openCls = key === selKey ? "open" : "closed";
    html += "<div class='scPresentGroup " + openCls + "' data-pgroup-key='" + key + "'>" + labels[key] + "</div><div class='scPresentGroups " + openCls + "'>";
    members.forEach(function (prop) {
      counter.n++;
      html += fScenarioMenuRowHtml(prop, counter.n);
    });
    html += "</div>";
  });
  return html;
}
function fScenarioRenderPresentMenu(view) {
  var subset = fScenarioStepSubset();
  if (!subset) return;
  try {
    var menu = document.getElementById("nomeclature2Menu");
    if (!menu || typeof nameExamples === "undefined") return;
    var groups = fScenarioPresentMenuGroups();
    if (!view || groups.indexOf(view) < 0) {
      view = groups.indexOf("molecules") >= 0 ? "molecules" : groups[0];
    }
    var html = "<div class='panelTitle'>" + ((typeof fMulerT === "function") ? fMulerT("examples") : "Παραδείγματα") + " </div>";
    if (groups.length > 1) {
      html += "<div class='scPresentGrouping' role='group' aria-label='" + ((typeof fMulerT === "function") ? fMulerT("menuGrouping") : "Ομαδοποίηση μενού") + "'>";
      groups.forEach(function (g) {
        html += "<div class='radioCheckContainer " + (g === view ? "selectedRadio" : "unselectedRadio") + "' data-pgroup='" + g + "'>" + ((typeof fScenarioMenuGroupLabel === "function") ? fScenarioMenuGroupLabel(g) : (SCENARIO_MENU_GROUP_LABELS[g] || g)) + "<span class='radioCheck'></span></div>";
      });
      html += "</div>";
    }
    html += "<div class='menuNomeclature2Container'>";
    if (view === "molecules") {
      html += "<div class='menuListContainer'>";
      for (var i = 0; i < subset.length; i++) {
        var prop = subset[i];
        if (!prop || !nameExamples[prop]) continue;
        html += fScenarioMenuRowHtml(prop, i + 1);
      }
      html += "</div>";
    } else {
      // one scroll box for all groups (reuses the menuListContainer cap)
      html += "<div class='menuListContainer'>" + fScenarioPresentGroupsHtml(subset, view, { n: 0 }) + "</div>";
    }
    html += "</div>";
    menu.innerHTML = html;
    // switcher (scenario-owned; the teaching .groupingMode stays hidden in
    // presentation and untouched)
    var sw = menu.querySelectorAll(".scPresentGrouping [data-pgroup]");
    for (var s = 0; s < sw.length; s++) {
      sw[s].onclick = (function (m) {
        return function () { fScenarioRenderPresentMenu(m); };
      })(sw[s].getAttribute("data-pgroup"));
    }
    // collapsible group headers (scenario-owned: no teaching-layer
    // .crossMenuLi deselect side effects). App-identical accordion: opening
    // a group shuts the others, clicking the open one shuts it. Explicit
    // slideUp/slideDown like the main menu (never direction-inferring
    // slideToggle); classes stay the styling authority. Selection and
    // show.rule state are preserved (no fDeselectMol in presentation).
    var hd = menu.querySelectorAll(".scPresentGroup");
    for (var h = 0; h < hd.length; h++) {
      hd[h].onclick = (function (el) {
        return function () {
          var box = el.nextElementSibling;
          if (!box) return;
          var canSlide = (typeof $ !== "undefined" && $(box).slideUp && $(box).slideDown);
          if (el.classList.contains("open")) {
            el.classList.remove("open");
            el.classList.add("closed");
            box.classList.remove("open");
            box.classList.add("closed");
            try {
              if (canSlide) $(box).slideUp(150);
            } catch (e) {
              /* classes already hide */
            }
            return;
          }
          var others = menu.querySelectorAll(".scPresentGroup.open");
          for (var o = 0; o < others.length; o++) {
            others[o].classList.remove("open");
            others[o].classList.add("closed");
          }
          var openBoxes = menu.querySelectorAll(".scPresentGroups.open");
          for (var b = 0; b < openBoxes.length; b++) {
            openBoxes[b].classList.remove("open");
            openBoxes[b].classList.add("closed");
            try {
              if (canSlide) $(openBoxes[b]).slideUp(150);
            } catch (e) {
              /* classes already hide */
            }
          }
          el.classList.remove("closed");
          el.classList.add("open");
          box.classList.remove("closed");
          box.classList.add("open");
          try {
            if (canSlide) $(box).slideDown(150);
          } catch (e) {
            /* classes already show */
          }
        };
      })(hd[h]);
    }
  } catch (e) {
    /* menu unavailable */
  }
}

// Pristine author menu after Exit: presentation replaced the menu DOM with
// the flat subset list, so rebuild it (grouping mode was never touched).
// Re-marks the current molecule; the render hook repaints pick UI.
function fScenarioRestoreAuthorMenu() {
  try {
    if (typeof fInitNomeclatureMenu === "function") fInitNomeclatureMenu();
  } catch (e) {
    /* menu unavailable */
  }
  try {
    if (selectedMol) {
      var rows = document.querySelectorAll("#nomeclature2Menu .menuLi");
      for (var r = 0; r < rows.length; r++) {
        rows[r].classList.toggle("selectedLi", rows[r].id === selectedMol);
      }
    }
  } catch (e) {
    /* menu unavailable */
  }
}

// S2: 3D-parse gate. Called from fFetchAndParse3D completion (molview,
// guarded) so the per-step name highlight runs after 3D analysis exists for
// this molecule. A 2s fallback timer in fScenarioApply covers 3D-hidden steps,
// fetch failures, or a missing hook — whichever fires first wins, stale tokens
// abort.
function fScenarioOn3DParsed(mol) {
  var p = MuLERMoCScenario.pending3D;
  if (!p || p.done || p.mol !== mol) return;
  if (p.token !== MuLERMoCScenario.applyToken) return;
  p.done = true;
  fScenarioClickNameBox(p.step, p.token);
}

function fScenarioClickNameBox(step, token) {
  if (typeof token === "number" && token !== MuLERMoCScenario.applyToken) return; // stale
  if (!step || !step.nameAnalysisMode ||
    fScenarioNormMode(step.nameAnalysisMode) === "none") return;
  // Locked interaction only gates user clicks (CSS .locked); the stored
  // highlight + explanation always replay in presentation.
  var compId = fScenarioCompIdFor(step.nameAnalysisMode);
  var box = compId && document.getElementById(compId);
  if (!box) return;
  if (fScenarioNameCompDisabled(compId, step)) return;
  // Hidden (dash) boxes stay inert: skip the stored highlight replay.
  try {
    if (box.classList && (box.classList.contains("comp-hidden") || box.classList.contains("comp-gone"))) return;
  } catch (e) {
    /* DOM unavailable */
  }
  // The seeded select may have already restored this box (.selected + paint);
  // a plain trigger would toggle it OFF (click handler deselects selected
  // boxes). Drop the class first so the click always takes the select branch
  // and repaints both viewers — 3D may not have been ready at restore time.
  try { if (box.classList) box.classList.remove("selected"); } catch (eS) {}
  // Stored replay must never quiz-arm (bypass flag around the synthetic
  // trigger; genuine row/box clicks are unaffected).
  try { if (typeof window !== "undefined") window.__mulerQuizReplayBypass = true; } catch (eB) {}
  try { $(box).trigger("click"); } finally { try { if (typeof window !== "undefined") window.__mulerQuizReplayBypass = false; } catch (eB2) {} }
  if (fScenarioNormMode(nameAnalysisMode) !== fScenarioNormMode(step.nameAnalysisMode)) {
    nameAnalysisMode = "none";
    $(".nameCompBox").removeClass("selected");
    fClearHighlights();
    fUpdateSVG();
    fExplainNameComp();
  }
}

// ── v58 scenario quizzes ────────────────────────────────────────────────
// A step may carry a quiz task (step.quiz: {kind, mode, modes, modeLabels,
// mol, preSolved}); an armed quiz at capture time stores it, and an existing
// task survives an Update unless the author removes it explicitly. Solved
// display needs no machinery: classic replay shows the solved state.
// requireSolution (default on) gates forward moves; unchecked steps never
// gate. Worked examples are just solved steps — no snapshot layer.

// v58.11 required-mode set. A quiz step stores the name components it
// requires (quiz.modes) plus author-facing labels, captured from the step's
// molecule. Empty/absent = "whatever is capable" (deferred menu quizzes and
// legacy files). Keeping the set with the step means the gate no longer
// depends on which boxes happen to be capable in today's build, and the
// drawer can show the author what the step will demand.
function fScenarioQuizCapableModes() {
  var out = [];
  try {
    var boxes = document.querySelectorAll("#nameAnalysis .nameCompBox");
    for (var i = 0; i < boxes.length; i++) {
      var b = boxes[i];
      if (!b || !b.classList || b.classList.contains("comp-hidden") || b.classList.contains("comp-gone")) continue;
      var id = b.getAttribute ? b.getAttribute("id") : null;
      if (!id) continue;
      var m = (typeof fNameAnalysisModeForBoxId === "function") ? fNameAnalysisModeForBoxId(id) : "none";
      if (!m || m === "none" || out.indexOf(m) >= 0) continue;
      var t = (typeof fMulerQuizResolveTarget === "function") ? fMulerQuizResolveTarget(m) : [];
      if (t && t.length) out.push(m);
    }
  } catch (e) {}
  return out;
}

// Number-locant mode ids that stay locants even when the visible box text is
// empty/dash (stored-only or a temporarily blank position). v58.39: shared by
// the drawer list and the runtime chain rule so both cover bondPos/groupLocants.
function fScenarioQuizStaticLocant(mode) {
  try {
    return ["compNumber1", "compNumber2", "compBondPos", "compEndNumber", "compSuffixLocants", "compBranchLoc2"].indexOf(String(mode)) >= 0 ||
      /^comp3loc\d*$/.test(String(mode));
  } catch (e) { return false; }
}

// Quiz component list for the drawer editor (v58.31): every name component
// of the displayed molecule, in name order, plus stored modes that no longer
// exist (orphans, kept removable). Each entry: {mode,label,capable,hidden,orphan,locant}.
// `locant` marks number-locant boxes (text starts with a digit) — they can be
// free only when compCarbonsCount is free (v58.33).
function fScenarioQuizComponentList(step, storedOnly) {
  var out = [], seen = {};
  var push = function (mode, label, capable, hidden, orphan, locant) {
    try {
      var m = String(mode || "");
      if (!m || m === "none" || seen[m]) return;
      seen[m] = true;
      out.push({
        mode: m,
        label: String(label || "").slice(0, 40),
        capable: capable !== false,
        hidden: hidden === true,
        orphan: orphan === true,
        locant: locant === true,
      });
    } catch (eP) {}
  };
  var staticLocant = function (m) {
    return (typeof fScenarioQuizStaticLocant === "function") ? fScenarioQuizStaticLocant(m) : false;
  };
  try {
    var boxes = storedOnly ? [] : document.querySelectorAll("#nameAnalysis .nameCompBox");
    for (var i = 0; i < boxes.length; i++) {
      var b = boxes[i];
      if (!b || !b.classList) continue;
      var id = b.getAttribute ? b.getAttribute("id") : null;
      if (!id) continue;
      var mode = (typeof fNameAnalysisModeForBoxId === "function") ? fNameAnalysisModeForBoxId(id) : "none";
      if (!mode || mode === "none") continue;
      var label = "";
      try { label = (b.textContent || "").replace(/\s+/g, " ").trim(); } catch (eL) { label = ""; }
      if (!label) { try { label = fScenarioQuizModeLabel(mode); } catch (eL2) { label = mode; } }
      var capable = false;
      try {
        var t = (typeof fMulerQuizResolveTarget === "function") ? fMulerQuizResolveTarget(mode) : [];
        capable = !!(t && t.length);
      } catch (eT) { capable = false; }
      var hidden = !!(b.classList.contains("comp-hidden") || b.classList.contains("comp-gone"));
      if (hidden) capable = false;
      var locant = false;
      try {
        var _btxt = String(label || "").replace(/^[-\s]+/, "").replace(/[-\s]+$/, "");
        locant = /^\d/.test(_btxt) || staticLocant(mode);
      } catch (eLc) { locant = staticLocant(mode); }
      push(mode, label, capable, hidden, false, locant);
    }
  } catch (eD) {}
  // Stored modes missing from the current DOM (orphans): keep them visible so
  // the author can remove them deliberately.
  try {
    var q = (step && step.quiz) || null;
    var stored = (q && Object.prototype.toString.call(q.modes) === "[object Array]") ? q.modes : ((q && q.mode && q.mode !== "none") ? [q.mode] : []);
    var labels = (q && Object.prototype.toString.call(q.modeLabels) === "[object Array]") ? q.modeLabels : [];
    for (var s = 0; s < stored.length; s++) {
      var sm = String(stored[s] || "");
      if (!sm || sm === "none" || seen[sm]) continue;
      var sl = labels[s] ? String(labels[s]) : sm;
      push(sm, sl, true, false, true, staticLocant(sm));
    }
  } catch (eS) {}
  return out;
}

// Capable number-locant modes on the displayed molecule (v58.33): box text
// starts with a digit and the target resolves. Used by the chain rule:
// locants can be free only when compCarbonsCount is free/not required.
function fScenarioQuizCapableLocantModes() {
  var out = [];
  try {
    var boxes = document.querySelectorAll("#nameAnalysis .nameCompBox");
    for (var i = 0; i < boxes.length; i++) {
      var b = boxes[i];
      if (!b || !b.classList || b.classList.contains("comp-hidden") || b.classList.contains("comp-gone")) continue;
      var id = b.getAttribute ? b.getAttribute("id") : null;
      if (!id) continue;
      var m = (typeof fNameAnalysisModeForBoxId === "function") ? fNameAnalysisModeForBoxId(id) : "none";
      if (!m || m === "none" || out.indexOf(m) >= 0) continue;
      var txt = String((b.textContent || "")).replace(/^[-\s]+/, "").replace(/[-\s]+$/, "");
      if (!/^\d/.test(txt) && !((typeof fScenarioQuizStaticLocant === "function") && fScenarioQuizStaticLocant(m))) continue;
      var t = (typeof fMulerQuizResolveTarget === "function") ? fMulerQuizResolveTarget(m) : [];
      if (t && t.length) out.push(m);
    }
  } catch (e) {}
  return out;
}

// Menu-quiz component types (v58.38): a deferred quiz can require only the
// selected component types for every picked molecule; unselected types are
// pre-solved on that molecule (binary contract).
var SCENARIO_QUIZ_TYPES = ["mainChain", "locant", "bondType", "bondPos", "fg", "groupLocants", "branch", "substituent"];
function fScenarioQuizModeType(mode) {
  try {
    var m = String(mode || "");
    if (!m || m === "none") return "";
    if (m === "compCarbonsCount") return "mainChain";
    if (m === "compNumber1" || m === "compNumber2" || m === "compEndNumber" || m === "compBranchLoc2" || /^comp3loc\d*$/.test(m)) return "locant";
    if (m === "compBondType" || m === "compBondType2") return "bondType";
    if (m === "compBondPos") return "bondPos";
    if (m === "compSuffix") return "fg";
    if (m === "compSuffixLocants") return "groupLocants";
    if (m === "compBranchSub1" || m === "compBranchSub2" || /^comp3b\d*$/.test(m)) return "branch";
    if (m === "compSecondSub1" || m === "compSecondSub2" || m === "commonAlkyl1" || m === "commonAlkyl2" ||
        m === "commonEther" || m === "esterAlkyl" || m === "esterEster") return "substituent";
  } catch (e) {}
  return "";
}
// Filter capable modes by the selected type keys (order preserved).
function fScenarioQuizModesForTypes(modes, types) {
  var out = [];
  try {
    var sel = {};
    var list = Array.isArray(types) ? types : [];
    for (var i = 0; i < list.length; i++) sel[String(list[i])] = true;
    var arr = Array.isArray(modes) ? modes : [];
    for (var j = 0; j < arr.length; j++) {
      var t = fScenarioQuizModeType(arr[j]);
      if (t && sel[t]) out.push(arr[j]);
    }
  } catch (e) {}
  return out;
}

// Author-facing label for a required mode (semantic, not the box's name
// fragment — "main chain" instead of "eth"). Capture-language, like a step
// title; the drawer shows the stored labels.
function fScenarioQuizModeLabel(mode) {
  var m = String(mode || "");
  var labels = {
    compCarbonsCount: ["κύρια αλυσίδα", "main chain"],
    compBondType: ["τύπος δεσμού", "bond type"],
    compBondType2: ["τύπος δεσμού", "bond type"],
    compBondPos: ["θέση δεσμού", "bond position"],
    compSuffix: ["χαρακτηριστική ομάδα", "functional group"],
    compSuffixLocants: ["θέσεις ομάδας", "group locants"],
    compNumber1: ["αριθμός θέσης", "locant"],
    compNumber2: ["αριθμός θέσης", "locant"],
    compEndNumber: ["τελικός αριθμός", "end number"],
    compSecondSub1: ["υποκαταστάτης", "substituent"],
    compSecondSub2: ["υποκαταστάτης", "substituent"],
    compBranchSub1: ["διακλάδωση", "branch"],
    compBranchSub2: ["διακλάδωση", "branch"],
    compBranchLoc2: ["θέση διακλάδωσης", "branch position"],
    commonAlkyl1: ["αλκύλιο", "alkyl"],
    commonAlkyl2: ["αλκύλιο", "alkyl"],
    commonEther: ["αιθέρας", "ether"],
    esterAlkyl: ["αλκύλιο εστέρα", "ester alkyl"],
    esterEster: ["εστέρας", "ester"],
  };
  var pair = labels[m];
  if (!pair) return m;
  var en = false;
  try { en = (typeof fMulerIsEN === "function") && fMulerIsEN(); } catch (e) { en = false; }
  return en ? pair[1] : pair[0];
}

// Author-facing labels for a mode list, stored with the step so the drawer
// can describe it without the molecule being loaded.
function fScenarioQuizModeLabels(modes) {
  var out = [];
  try {
    for (var i = 0; i < modes.length && out.length < 20; i++) {
      out.push(String(fScenarioQuizModeLabel(modes[i])).slice(0, 24));
    }
  } catch (e) {}
  return out;
}

// v58.46: real name-component labels for a mode list. The drawer shows real
// tags (not type names) for stored/orphan steps too, so `quiz.modeLabels`
// must carry the live name-box text, not "main chain"/"bond type".
// Priority: live boxes for the step's molecule → per-molecule cache from an
// earlier live render → existing labels by mode → generic type label.
function fScenarioQuizModeLabelsFor(modes, step) {
  var out = [];
  try {
    var stepMol = "";
    try { stepMol = (step && step.selectedMol) ? String(step.selectedMol) : ""; } catch (eM) { stepMol = ""; }
    var liveMol = "";
    try { liveMol = (typeof selectedMol !== "undefined" && selectedMol) ? String(selectedMol) : ""; } catch (eL) { liveMol = ""; }
    var live = {};
    if (stepMol && liveMol && stepMol === liveMol) {
      try {
        var comps = (typeof fScenarioQuizComponentList === "function") ? fScenarioQuizComponentList(null, false) : [];
        for (var ci = 0; ci < comps.length; ci++) {
          var cm = comps[ci];
          if (cm && cm.mode && cm.label) live[String(cm.mode)] = String(cm.label);
        }
      } catch (eC) {}
      if (Object.keys(live).length) {
        try {
          if (!window.__mulerQuizLabelCache) window.__mulerQuizLabelCache = {};
          window.__mulerQuizLabelCache[stepMol] = live;
        } catch (eCache) {}
      }
    }
    var cached = {};
    try {
      if (stepMol && window.__mulerQuizLabelCache && window.__mulerQuizLabelCache[stepMol]) {
        cached = window.__mulerQuizLabelCache[stepMol];
      }
    } catch (eC2) { cached = {}; }
    var old = {};
    try {
      var q = step && step.quiz;
      if (q && Object.prototype.toString.call(q.modes) === "[object Array]" &&
          Object.prototype.toString.call(q.modeLabels) === "[object Array]") {
        for (var oi = 0; oi < q.modes.length && oi < q.modeLabels.length; oi++) {
          var om = String(q.modes[oi] || "");
          if (om) old[om] = String(q.modeLabels[oi] || "");
        }
      }
    } catch (eO) { old = {}; }
    for (var i = 0; i < modes.length && out.length < 20; i++) {
      var m = String(modes[i] || "");
      var lbl = live[m] || cached[m] || old[m] || fScenarioQuizModeLabel(m);
      out.push(String(lbl).slice(0, 24));
    }
  } catch (e) {}
  return out;
}

// The step's stored required-mode set, or null = compute at runtime.
function fScenarioQuizRequiredModes(step) {
  var base = null;
  try {
    var q = step && step.quiz;
    if (!q || !q.mode || q.mode === "none") return null;
    // Deferred menu quizzes: required = capable comps whose type is selected
    // (v58.38); absent types = legacy all-capable. preSolved filtering happens
    // in the todo helper.
    if (String(q.mol || "") === "") {
      if (Object.prototype.toString.call(q.types) === "[object Array]") {
        var _cap = (typeof fScenarioQuizCapableModes === "function") ? fScenarioQuizCapableModes() : [];
        var _req = fScenarioQuizModesForTypes(_cap, q.types);
        // Chain rule: locants/positions are required while the chain is a
        // task. v58.39: an empty result is a valid "nothing to solve on this
        // molecule" set, not legacy all-capable. Use the type map so the
        // runtime matches the chain-locked `locant`/`bondPos`/`groupLocants`
        // chips (not only digit-leading boxes).
        try {
          if (q.types.indexOf("mainChain") >= 0) {
            for (var _ci9 = 0; _ci9 < _cap.length; _ci9++) {
              var _ct9 = fScenarioQuizModeType(_cap[_ci9]);
              if ((_ct9 === "locant" || _ct9 === "bondPos" || _ct9 === "groupLocants") && _req.indexOf(_cap[_ci9]) < 0) {
                _req.push(_cap[_ci9]);
              }
            }
          }
        } catch (eChainT) {}
        return _req;
      }
      return null;
    }
    if (Object.prototype.toString.call(q.modes) === "[object Array]" && q.modes.length) base = q.modes.slice();
  } catch (e) { return null; }
  if (!base) return null;
  // v58.33 chain rule: while the main chain is a required (unsolved) task,
  // number locants are required too — a free locant without the chain is
  // meaningless. Enforced per current molecule so legacy files comply.
  try {
    if (base.indexOf("compCarbonsCount") >= 0) {
      var _chainTask = true;
      try { _chainTask = !(typeof fMulerQuizIsSolved === "function" && fMulerQuizIsSolved("compCarbonsCount")); } catch (eCh) { _chainTask = true; }
      if (_chainTask && typeof fScenarioQuizCapableLocantModes === "function") {
        var _locs = fScenarioQuizCapableLocantModes() || [];
        for (var _li = 0; _li < _locs.length; _li++) {
          if (base.indexOf(_locs[_li]) < 0) base.push(_locs[_li]);
        }
      }
    }
  } catch (eLr) {}
  return base;
}

// Todo set for a step (required ∩ capable ∩ unsolved ∩ visible). null =
// naming panel not built yet (unknown); [] = step completed.
function fScenarioQuizTodo(step) {
  try {
    // A menu-only quiz has no answerable component until a molecule is
    // selected. Navigation independently requires that first selection.
    if (step && step.quiz && step.quiz.mode && step.quiz.mode !== "none" &&
        !step.quiz.mol && !selectedMol &&
        (!step.selectedMol || (Array.isArray(step.menuSubset) && step.menuSubset.length > 1))) return [];
    if (typeof fMulerQuizTodoModes !== "function") return null;
    return fMulerQuizTodoModes(fScenarioQuizRequiredModes(step));
  } catch (e) { return null; }
}

// v58.44: a deferred quiz (quiz.mol "") is only meaningful on a
// menu-carrying step. A molecule step can still carry the marker after an
// Update preserved the old task while the live menu picks were cleared; the
// drawer then renders menu type chips and Present waits for a menu pick.
// Pin it back to the step molecule and drop the menu-only type set. Returns
// true when the step was repaired.
function fScenarioQuizPinMolecule(step) {
  try {
    var q = step && step.quiz;
    if (!q || !q.mode || q.mode === "none") return false;
    // Same emptiness test as the drawer predicate: false/0/[]/null/undefined
    // and "" all count as deferred.
    if (String(q.mol || "") !== "") return false;
    if (!step.selectedMol) return false;
    if (Array.isArray(step.menuSubset) && step.menuSubset.length > 1) return false;
    q.mol = String(step.selectedMol);
    try { delete q.types; } catch (eT) {}
    // A deferred task has no authored modes (it computed them per picked
    // molecule). Once pinned, materialize the capable set when the step's
    // molecule is live so the drawer and Present agree (the checkbox path
    // does the same). Off-molecule renders keep the stored/primary fallback
    // and materialize on apply/Go.
    try {
      var _liveMol = (typeof selectedMol !== "undefined" && selectedMol) ? String(selectedMol) : "";
      if (_liveMol && _liveMol === String(step.selectedMol) &&
          !(Object.prototype.toString.call(q.modes) === "[object Array]" && q.modes.length) &&
          typeof fScenarioQuizCapableModes === "function") {
        var _cap = fScenarioQuizCapableModes();
        if (_cap && _cap.length) {
          q.modes = _cap.slice();
          try { q.modeLabels = fScenarioQuizModeLabelsFor(_cap, step); } catch (eLbl) {}
          if (q.startMode && _cap.indexOf(String(q.startMode)) < 0) {
            try { delete q.startMode; } catch (eSt) {}
          }
        }
      }
    } catch (eCap) {}
    return true;
  } catch (e) { return false; }
}

// v58.39: step-scoped quiz progress key, e.g. scenario:s3#2.
function fScenarioQuizScopeId(scenId, idx) {
  try {
    return "scenario:" + String(scenId || "live") + "#" + String((typeof idx === "number") ? idx : 0);
  } catch (e) { return ""; }
}
// Solved modes for capture/authoring: the step-scoped set, or the legacy
// molecule-only set when no scoped marks exist yet (Go-less authoring). The
// fallback keeps the old authoring flow working while Present stays step-local.
function fScenarioQuizSolvedMapFor(mol, scope) {
  var out = {};
  try {
    var map = (typeof window !== "undefined") ? window.__mulerQuizSolved : null;
    if (!map || typeof fMulerQuizSolvedKeyFor !== "function") return out;
    var sk = fMulerQuizSolvedKeyFor(String(mol), scope);
    var gk = fMulerQuizSolvedKeyFor(String(mol), "");
    var keys = [];
    // Prefer the step-scoped set when it has any marks; the molecule-only
    // set is only the Go-less authoring fallback.
    var _hasScoped = false;
    try {
      var _se = sk ? map[sk] : null;
      if (_se) {
        for (var _smk in _se) {
          if (Object.prototype.hasOwnProperty.call(_se, _smk) && _se[_smk]) { _hasScoped = true; break; }
        }
      }
    } catch (eHS) { _hasScoped = false; }
    if (_hasScoped && sk) keys.push(sk);
    else if (gk) keys.push(gk);
    for (var ki = 0; ki < keys.length; ki++) {
      var entry = map[keys[ki]];
      if (!entry) continue;
      for (var mode in entry) {
        if (!Object.prototype.hasOwnProperty.call(entry, mode)) continue;
        if (entry[mode]) out[String(mode)] = true;
      }
    }
  } catch (e) {}
  return out;
}

// Deep copy of a stored task (Update keeps the authored one verbatim).
function fScenarioCloneQuiz(q) {
  var out = {};
  try {
    if (!q || typeof q !== "object") return null;
    for (var k in q) {
      if (!Object.prototype.hasOwnProperty.call(q, k)) continue;
      var v = q[k];
      if (Object.prototype.toString.call(v) === "[object Array]") out[k] = v.slice();
      else if (v && typeof v === "object") out[k] = fScenarioCloneQuiz(v);
      else out[k] = v;
    }
  } catch (e) { return null; }
  return out;
}

// Live student task, if any: Present + quiz step + live target that belongs
// to the step's todo set (its stored required comps, unsolved). Solved/
// quiescent steps (no target) return null — the reps lock and the classic
// display own those states. Menu steps (no quiz.mol) arm on whatever
// molecule gets picked (see the menu-pick hook below).
function fScenarioStudentTask() {
  try {
    if (typeof MuLERMoCScenario === "undefined" || !MuLERMoCScenario.present) return null;
    var ps = (typeof fScenarioPresent === "function") ? fScenarioPresent() : null;
    if (!ps || !ps.steps || !ps.steps.length) return null;
    var i = ps.index;
    var st = ps.steps[i];
    if (!st || !st.quiz || !st.quiz.mode || st.quiz.mode === "none") return null;
    if (st.quiz.mol && st.selectedMol && st.quiz.mol !== st.selectedMol) return null;
    var t = null;
    try { t = (typeof window !== "undefined") ? window.MulerQuizTarget : null; } catch (eT) {}
    if (!t) return null;
    // Any unsolved required target counts as the task (multi-comp steps need
    // every required comp solved, not just the primary auto-arm mode).
    // Practice after full completion has no live target (solved comps never
    // arm), so it still never gates and never narrows box clicks.
    try {
      if (String(t) === String(st.quiz.mode)) return { quiz: st.quiz, idx: i };
    } catch (eTM) { return null; }
    try {
      if (typeof fMulerQuizIsSolved === "function" && fMulerQuizIsSolved(String(t))) return null;
    } catch (eS) { return null; }
    var _todo = fScenarioQuizTodo(st);
    if (_todo) return (_todo.indexOf(String(t)) >= 0) ? { quiz: st.quiz, idx: i } : null;
    // Panel not built yet: any live target on a quiz step counts (fail-open
    // toward unblocked picks; the gate still needs a known todo set).
    try {
      if (typeof fMulerQuizResolveTarget === "function") {
        var _rt = fMulerQuizResolveTarget(String(t)) || [];
        if (_rt && _rt.length) return { quiz: st.quiz, idx: i };
      }
    } catch (eRT) {}
    return null;
  } catch (e) { return null; }
}

// Navigation gate: leaving a gated step forward requires every quizTodo
// solved — not merely the primary auto-arm mode. Practice after full
// completion has no live target (solved comps never arm), so it never gates;
// a task that was never armed (broken auto-arm, toasted on apply) fails
// open instead of deadlocking. Back/present always allowed;
// requireSolution:false never gates.
function fScenarioNavAllowed(idx) {
  try {
    if (typeof MuLERMoCScenario === "undefined" || !MuLERMoCScenario.present) return true;
    var ps = (typeof fScenarioPresent === "function") ? fScenarioPresent() : null;
    if (!ps || !ps.steps || !ps.steps.length) return true;
    var cur = ps.index;
    if (!(idx > cur)) return true;
    var st = ps.steps[cur];
    if (!st || !st.quiz || !st.quiz.mode || st.quiz.mode === "none") return true;
    if (st.requireSolution === false) return true;
    // Deferred (menu) steps: nothing is answerable until a molecule is
    // picked, and "no molecule" must not read as "nothing left to solve".
    if (!st.quiz.mol) {
      var _lmD = "";
      try { _lmD = (typeof selectedMol !== "undefined" && selectedMol) ? String(selectedMol) : ""; } catch (eLMD) { _lmD = ""; }
      if (!_lmD) {
        try { if (typeof fScenarioToast === "function") fScenarioToast(fMulerPre("Διάλεξε πρώτα ένα μόριο.", "Pick a molecule first.")); } catch (eN1T) {}
        return false;
      }
    }
    // Stale pin (quiz molecule vs loaded molecule): fail open — classic
    // step. The mismatch toast already fired on apply.
    try {
      var _lm = (typeof selectedMol !== "undefined" && selectedMol) ? String(selectedMol) : "";
      if (st.quiz.mol && _lm && st.quiz.mol !== _lm) return true;
    } catch (eMM) { return true; }
    // Every required comp solved for the relevant molecule (pinned, or
    // current pick when deferred): free to advance. Todo = required −
    // solved, so author pre-solved (.freeComp) comps never block.
    var _todoN = fScenarioQuizTodo(st);
    if (_todoN === null) return true; // panel not built: unknown, fail open
    if (_todoN.length === 0) return true;
    // v58.44: no auto-arm — the gate holds on the authored set even when
    // nothing has been armed yet. Fail open only for an unresolvable task
    // (missing/hidden boxes) so a broken step cannot deadlock.
    var _anyUsable = false;
    try {
      for (var _gi = 0; _gi < _todoN.length; _gi++) {
        var _gbid = (typeof fMulerQuizBoxIdForMode === "function") ? fMulerQuizBoxIdForMode(_todoN[_gi]) : null;
        var _gbel = _gbid ? document.getElementById(_gbid) : null;
        if (_gbel && _gbel.classList && !_gbel.classList.contains("comp-hidden") && !_gbel.classList.contains("comp-gone")) {
          _anyUsable = true;
          break;
        }
      }
    } catch (eGU) { _anyUsable = true; }
    if (!_anyUsable) return true;
    try {
      if (typeof fScenarioToast === "function") fScenarioToast(fMulerPre("Λύσε πρώτα το κουίζ για να συνεχίσεις.", "Solve the quiz first to continue."));
    } catch (eT2) {}
    return false;
  } catch (e) { return true; }
}

// v58.44: idle start prompt for a Present quiz step with no armed target.
// v58.51: authoring preview parity — with picking active, the previewed quiz
// step shows the same prompt (pick toggle and Go onto the step). Returns true
// when the prompt was written; the authoring apply tail uses that to cancel
// the pending stored-highlight replay, which would otherwise overwrite it.
// Called from the apply path, after a disarm and from pick-mode entry.
function fScenarioQuizIdlePrompt() {
  try {
    var _isP = false;
    try { _isP = (typeof fMulerSelectPresenting === "function") && fMulerSelectPresenting(); } catch (eP) { _isP = false; }
    if (!_isP) {
      // Authoring is opt-in: authoring mode, not presenting, picking active.
      var _authPick = false;
      try {
        _authPick = !!(typeof MuLERMoCScenario !== "undefined" && MuLERMoCScenario.authoring &&
          !MuLERMoCScenario.present &&
          typeof fMulerSelectActive === "function" && fMulerSelectActive());
      } catch (eAP) { _authPick = false; }
      if (!_authPick) return false;
    }
    if (typeof fScenarioPresent !== "function") return false;
    var ps = fScenarioPresent();
    if (!ps || !ps.steps || !ps.steps.length) return false;
    var st = ps.steps[ps.index];
    if (!st || !st.quiz || !st.quiz.mode || st.quiz.mode === "none") return false;
    var molNow = "";
    try { molNow = (typeof selectedMol !== "undefined" && selectedMol) ? String(selectedMol) : ""; } catch (eIM) { molNow = ""; }
    if (!molNow) return false; // deferred menu quiz: pick a molecule first
    if (st.quiz.mol && String(st.quiz.mol) !== molNow) return false;
    if (typeof window !== "undefined" && window.MulerQuizTarget) return false;
    var _todo = fScenarioQuizTodo(st);
    if (_todo !== null && _todo.length === 0) return false;
    // Authoring has no fScenarioApplyQuiz to paint the task tints; mirror the
    // Present idle branch so required/free components stay visible.
    if (!_isP) {
      try { if (typeof fMulerQuizPaintSolved === "function") fMulerQuizPaintSolved(); } catch (ePT) {}
    }
    if (typeof fMulerQuizIdlePrompt === "function") fMulerQuizIdlePrompt();
    return true;
  } catch (e) { return false; }
}

// Step-applied quiz handling (called at the end of fScenarioApply).
// v58.44: Present never auto-arms. It arms the author-chosen quiz.startMode
// when that mode is still required; an absent/invalid start leaves the step
// idle with the start prompt. Authoring preview stays disarmed classic.
// Picks are cleared per entry; solved state (run progress + authored
// baseline) is kept — solved molecules show their display instead of
// re-quizzing, so revisits never re-quiz.
function fScenarioApplyQuiz(step) {
  try {
    if (!step) return;
    // v58.44: final guard for an in-memory step that never re-rendered after
    // a menu was removed — a menu-less molecule step is pinned, not deferred.
    try { fScenarioQuizPinMolecule(step); } catch (ePinA) {}
    var task = step.quiz || null;
    var hasTask = !!(task && task.mode && task.mode !== "none");
    // v58 bug1: a non-quiz step in Present must leave student mode —
    // otherwise the previous quiz's armed select survives: tints repaint
    // (armed) and fExplainNameComp early-returns (no classic highlight).
    // Light teardown only (run progress __mulerQuizSolved is kept).
    if (!hasTask) {
      var isP0 = false;
      try { isP0 = (typeof fMulerSelectPresenting === "function") && fMulerSelectPresenting(); } catch (eP0) {}
      if (!isP0) return;
      try { if (typeof fMulerQuizDisarm === "function") fMulerQuizDisarm(); } catch (eD9) {}
      try {
        var s9 = (typeof fMulerSelectState === "function") ? fMulerSelectState() : null;
        if (s9) { s9.atoms2D = []; s9.bonds2D = []; s9.atoms3D = []; s9.bonds3D = []; s9.groups = []; }
      } catch (eC9) {}
      try { if (typeof window !== "undefined" && window.MulerUserSelection) window.MulerUserSelection.active = false; } catch (eA9) {}
      try { if (typeof window !== "undefined") window.__mulerStudentArming = false; } catch (eSA9) {}
      try { if (typeof window !== "undefined") window.__mulerQuizIntent = null; } catch (eQI9) {}
      try {
        var host9 = (typeof document !== "undefined") ? document.getElementById("jsmeNomeclatureSVG") : null;
        if (host9 && host9.classList) host9.classList.remove("selecting");
      } catch (eSV9) {}
      try { if (typeof fMulerSelectClear3DPaint === "function") fMulerSelectClear3DPaint(); } catch (eP39) {}
      try { if (typeof removeEcho3D === "function") removeEcho3D(); } catch (eE39) {}
      try { if (typeof fMulerSelectRepaint === "function") fMulerSelectRepaint(); } catch (eR9) {}
      try { if (typeof fMulerQuizPaintSolved === "function") fMulerQuizPaintSolved(); } catch (ePS9) {}
      try { if (typeof fUpdateSVG === "function") fUpdateSVG(); } catch (eU9) {}
      // The §5 stored-highlight replay above ran while still armed (early
      // return, .selected set but no paint) — repaint classic now that the
      // viewer is free. Pending 3D replay (if any) fires later, now clean.
      try { if (typeof fExplainNameComp === "function") fExplainNameComp(); } catch (eEX9) {}
      try { if (typeof fMulerSelectSyncRepsLock === "function") fMulerSelectSyncRepsLock(); } catch (eSL9) {}
      try { if (typeof fMulerSelectSync3DPicking === "function") fMulerSelectSync3DPicking(); } catch (eSP9) {}
      return;
    }
    // Never fight a later apply: kill the pending stored-highlight replay
    // (timer + 3D-parse paths both honor `done`).
    try { if (typeof MuLERMoCScenario !== "undefined" && MuLERMoCScenario.pending3D) MuLERMoCScenario.pending3D.done = true; } catch (eP) {}
    var isP = false;
    try { isP = (typeof fMulerSelectPresenting === "function") && fMulerSelectPresenting(); } catch (eP3) {}
    if (!isP) return;
    // Quiz steps are answerable only with the name boxes visible: coerce an
    // imported/legacy naming-off task instead of silently degrading to a
    // classic step (which would leave the gate "armed-once never" ambiguity).
    try {
      if (step.show && step.show.naming === false) step.show.naming = true;
      if (step.show && step.show.nameClick === false) step.show.nameClick = true;
    } catch (eN) {}
    var molNow = "";
    try { molNow = (typeof selectedMol !== "undefined" && selectedMol) ? String(selectedMol) : ""; } catch (eM) {}
    var presentScenario = fScenarioPresent();
    var stepKey = String(MuLERMoCScenario.presentId || "live") + "#" + presentScenario.index;
    var armKey = stepKey + "|" + task.mode + "|" + (task.mol || molNow);
    var now = Date.now();
    var armedSteps = window.__mulerTaskArmed || (window.__mulerTaskArmed = {});
    // A menu pick and its load may notify us twice. Keep the live answer,
    // including any selections and the forward gate. If the load already
    // disarmed the target, continue and arm it again immediately.
    if (armedSteps[stepKey] && window.__mulerStudentArmKey === armKey &&
        now - window.__mulerStudentArmAt < 1500 &&
        fMulerSelectActive() && fScenarioStudentTask() &&
        !fMulerQuizIsSolved(window.MulerQuizTarget)) return;
    armedSteps[stepKey] = false;
    // Stale task (quiz pins a molecule the step no longer loads): classic
    // fallback — say so, or Present silently shows a non-quiz step.
    if (task.mol && molNow && task.mol !== molNow) {
      try { if (typeof fScenarioToast === "function") fScenarioToast(fMulerPre("Το κουίζ δείχνει άλλο μόριο — το βήμα παίζει κλασικά.", "Quiz points at another molecule — classic step.")); } catch (eMM) {}
      return;
    }
    // Pure-deferred menu quiz (no molecule loaded yet): fresh picks, no
    // stale-DOM arm — the menu-pick hook arms for the picked molecule.
    // Solved marks are untouched (molecule unknown); the pick-time arm
    // clears them for the picked molecule.
    if (!molNow && !task.mol) {
      try { if (typeof fMulerQuizDisarm === "function") fMulerQuizDisarm(); } catch (eD0) {}
      try {
        var s0 = (typeof fMulerSelectState === "function") ? fMulerSelectState() : null;
        if (s0) { s0.atoms2D = []; s0.bonds2D = []; s0.atoms3D = []; s0.bonds3D = []; s0.groups = []; }
      } catch (eC0) {}
      return;
    }
    try { if (typeof window !== "undefined" && window.MulerUserSelection) window.MulerUserSelection.active = true; } catch (eA2) {}
    try {
      var host = (typeof document !== "undefined") ? document.getElementById("jsmeNomeclatureSVG") : null;
      if (host && host.classList) host.classList.add("selecting");
    } catch (eSV) {}
    try { if (typeof fMulerQuizDisarm === "function") fMulerQuizDisarm(); } catch (eD2) {}
    try {
      var s2 = (typeof fMulerSelectState === "function") ? fMulerSelectState() : null;
      if (s2) { s2.atoms2D = []; s2.bonds2D = []; s2.atoms3D = []; s2.bonds3D = []; s2.groups = []; }
    } catch (eC3) {}
    // v59.04: the run is seeded only from the step settings — the required set
    // plus the free complement below. Legacy `preSolved` is ignored: the
    // author's live solve state never seeds a presentation step.
    // v58.31 tag editor contract: unselected capable components are
    // pre-solved (free = capable − required). v58.37: deferred menu quizzes
    // are all-capable tasks per picked molecule — no free complement there
    // (their only tuning is the authored preSolved baseline above).
    try {
      var _deferredTask = (String((task && task.mol) || "") === "");
      // v58.39: any array (including []) is an authored type set; only an
      // absent types field is the legacy all-capable menu quiz.
      var _deferredTypes = _deferredTask && (Object.prototype.toString.call(task && task.types) === "[object Array]");
      // Deferred quizzes with explicit types follow the binary contract
      // (unselected types = free); legacy all-capable deferred quizzes and
      // legacy pinned quizzes (no stored modes) have no free complement —
      // every capable comp is required there.
      if (typeof window !== "undefined" && molNow && task && task.mode) {
        var _reqFree = null;
        try { _reqFree = (typeof fScenarioQuizRequiredModes === "function") ? fScenarioQuizRequiredModes(step) : null; } catch (eRF) { _reqFree = null; }
        var _hasFreeContract = (_deferredTask && _deferredTypes) ||
          (!_deferredTask && Object.prototype.toString.call(_reqFree) === "[object Array]");
        if (_hasFreeContract) {
          if (_reqFree === null || typeof _reqFree === "undefined") _reqFree = [String(task.mode)];
          var _capFree = (typeof fScenarioQuizCapableModes === "function") ? fScenarioQuizCapableModes() : [];
          var _qkFree = (typeof fMulerQuizSolvedKeyFor === "function") ? fMulerQuizSolvedKeyFor(molNow) : molNow;
          if (!window.__mulerQuizSolved) window.__mulerQuizSolved = {};
          if (!window.__mulerQuizSolved[_qkFree]) window.__mulerQuizSolved[_qkFree] = {};
          for (var _fi = 0; _fi < _capFree.length; _fi++) {
            var _fm = String(_capFree[_fi] || "");
            if (!_fm || _reqFree.indexOf(_fm) >= 0) continue;
            window.__mulerQuizSolved[_qkFree][_fm] = true;
          }
        }
      }
    } catch (eFree) {}
    // Multi-comp completion: the step is done only when every required
    // comp is solved. v58.44: Present never auto-arms — it arms only the
    // author-chosen quiz.startMode when that mode is still required; an
    // absent/invalid start leaves the step idle with the start prompt.
    var _todoList = fScenarioQuizTodo(step);
    var _doneNow = false;
    try {
      if (_todoList !== null) _doneNow = (_todoList.length === 0);
      else _doneNow = !!(typeof fMulerQuizIsSolved === "function" && fMulerQuizIsSolved(String(task.mode)));
    } catch (eDN) {}
    if (_doneNow) {
      try { if (typeof fMulerQuizShowSolved === "function") fMulerQuizShowSolved(String(task.mode)); } catch (eSD) {}
      return;
    }
    var _startMode = "";
    try {
      var _storedStart = String(task.startMode || "");
      if (_storedStart && _storedStart !== "none") {
        if (_todoList !== null && _todoList.length) {
          if (_todoList.indexOf(_storedStart) >= 0) _startMode = _storedStart;
        } else {
          var _capStart = (typeof fScenarioQuizCapableModes === "function") ? fScenarioQuizCapableModes() : [];
          if (_capStart.indexOf(_storedStart) >= 0) _startMode = _storedStart;
        }
      }
    } catch (eStart) { _startMode = ""; }
    if (!_startMode) {
      // Idle start: the student picks a component; the prompt owns the
      // explain panel until the first arm. Paint the required/free tints so
      // the authored set stays visible before any arm.
      try { if (typeof fMulerQuizPaintSolved === "function") fMulerQuizPaintSolved(); } catch (ePSI) {}
      try { if (typeof fMulerQuizIdlePrompt === "function") fMulerQuizIdlePrompt(); } catch (eIP) {}
      return;
    }
    try {
      var boxId = (typeof fMulerQuizBoxIdForMode === "function") ? fMulerQuizBoxIdForMode(_startMode) : null;
      var bel = (boxId && typeof document !== "undefined") ? document.getElementById(boxId) : null;
      // A broken start box must not deadlock: fall back to the idle prompt
      // (the nav gate fails open for an unresolvable task).
      if (!bel || (bel.classList && (bel.classList.contains("comp-hidden") || bel.classList.contains("comp-gone")))) {
        try { if (typeof fMulerQuizIdlePrompt === "function") fMulerQuizIdlePrompt(); } catch (eIP2) {}
        return;
      }
      try { if (typeof jQuery !== "undefined") jQuery(".nameCompBox").removeClass("selected"); } catch (eR4) {}
      // The PresentBlocked guard would refuse the arm (no target yet):
      // lift it for this call only.
      var _armed = false;
      try { if (typeof window !== "undefined") window.__mulerStudentArming = true; } catch (eF) {}
      try { if (typeof fMulerQuizArmForBox === "function" && typeof jQuery !== "undefined") _armed = !!fMulerQuizArmForBox(boxId, jQuery("#" + boxId)); } finally { try { if (typeof window !== "undefined") window.__mulerStudentArming = false; } catch (eF2) {} }
      if (_armed) {
        armedSteps[stepKey] = true;
        window.__mulerStudentArmAt = now;
        window.__mulerStudentArmKey = armKey;
      }
      if (!_armed) {
        try { if (typeof fMulerQuizIdlePrompt === "function") fMulerQuizIdlePrompt(); } catch (eIP3) {}
      }
    } catch (eB) {
      try { if (typeof window !== "undefined") window.__mulerLastQuizError = { where: "apply-start", err: String((eB && eB.message) || eB) }; } catch (eSE) {}
      try { if (typeof fMulerQuizIdlePrompt === "function") fMulerQuizIdlePrompt(); } catch (eIP4) {}
    }
  } catch (e) {
    try { if (typeof window !== "undefined") window.__mulerLastQuizError = { where: "apply-outer", err: String((e && e.message) || e) }; } catch (eSE2) {}
  }
}

// Menu quizzes (no task.mol): arm on whatever molecule gets picked, via the
// menu-pick hook. Unlike fScenarioStudentTask (which needs a live target),
// this path is allowed to CREATE the target. requireSolution only gates
// advancing — unchecked steps still arm for practice.
function fScenarioStudentAutoArm() {
  try {
    if (!(typeof fMulerSelectPresenting === "function" && fMulerSelectPresenting())) return;
    if (typeof fScenarioPresent !== "function") return;
    var _ps = fScenarioPresent();
    if (!_ps || !_ps.steps || !_ps.steps.length) return;
    var _st = _ps.steps[_ps.index];
    if (!_st || !_st.quiz || !_st.quiz.mode || _st.quiz.mode === "none") return;
    fScenarioApplyQuiz(_st);
  } catch (e) {
    try { if (typeof window !== "undefined") window.__mulerLastQuizError = { where: "autoarm", err: String((e && e.message) || e) }; } catch (eSE3) {}
  }
}
// The imported eye state belongs to the step, including a menu-only step
// whose first molecule will be picked after the step has been applied.
function fScenarioApplyNameVisibility(step) {
  var style = step.styleName || {};
  window.nameHiddenComps = Array.isArray(style.hidden) ? style.hidden.slice() : [];
  window.nameGoneComps = Array.isArray(style.gone) ? style.gone.slice() : [];
  window.nameEyeEdit = !!(step.show && step.show.nameEye === true);
}
function fScenarioApply(step, { restoreStepSpin = true } = {}) {
  if (!MuLERMoCScenario.ready || !step) return false;
  MuLERMoCScenario.numberingDirection = null;
  fScenarioClearCheckpointNotice();
  // Set before any load or naming repaint, in presentation and Go preview.
  MuLERMoCScenario.nameBoxLayoutContext = fScenarioValidNameBoxLayout(step.nameBoxLayout, step);
  // Step language: the step shows naming + UI in its creation language.
  // Single chokepoint — present navigation, authoring preview, exit align.
  try {
    window.__mulerStepLang = (step.lang === "en" || step.lang === "gr") ? step.lang : "gr";
  } catch (e) { /* private-mode: session language applies */ }
  try {
    window.speechSynthesis && window.speechSynthesis.cancel();
  } catch (e) {
    /* no TTS */
  }
  // Menu-only step (no molecule): deselect first so no previous molecule
  // lingers, then apply chrome + the flat pick menu below.
  if (!step.selectedMol) {
    var menuTok = ++MuLERMoCScenario.applyToken;
    MuLERMoCScenario.pending3D = null;
    try {
      if (typeof fDeselectMol === "function") fDeselectMol();
    } catch (e) {
      /* fall through to chrome */
    }
    fScenarioApplyNameVisibility(step);
    // Display prefs become live (visuals only, no viewer load) so visible
    // bars match the step and carry into flat-menu browsing.
    mode2D = step.mode2D;
    modeSuffix = mode2D === "expanded" ? "_2D_Expanded" : mode2D === "condensed" ? "_2D_Condensed" : "_2D_Skeletal";
    if (step.style2D.zigzag) mode2D = "condensedZigZag";
    atomSymbols3DFlag = !!step.view3D.atomSymbols;
    hydrogens3DFlag = !!step.view3D.showH;
    vis3D = step.view3D.style;
    rotateFlag = !!step.view3D.spin;
    svgAtomColors2DFlag = !!step.style2D.atomColors;
    atomColorMode2D = step.style2D.colorMode;
    molZoom2D = fScenarioValidZoom(step.style2D.zoom);
    fScenarioSyncControlUi();
    fScenarioApplyViewerMaxHeight(step);
    // author's live selectedRule untouched on menu-only steps
    fScenarioChrome(step.show);
    try { if (typeof fMulerRefreshStepChrome === "function") fMulerRefreshStepChrome(); } catch (e) {}
    // v58 scenario quizzes: menu steps arm on the picked molecule (deferred —
    // nothing loaded yet, so this usually no-ops until the menu-pick hook
    // fires fScenarioStudentAutoArm). Run it here so the step-apply path
    // never skips the quiz block.
    try { if (typeof fScenarioApplyQuiz === "function") fScenarioApplyQuiz(step); } catch (eQm) {}
    return true;
  }
  // 1. state globals (same scope as molview/teaching layers)
  selectedMol = step.selectedMol;
  // Scenario-driven selection counts as explicit (like a row click), so the
  // header language toggle keeps carrying it — unlike the silent methane
  // boot default, which must not force ?mol= on toggle.
  try { window.__mulerUserPickedMol = true; } catch (eUp) { /* best-effort */ }
  mode2D = step.mode2D;
  modeSuffix = mode2D === "expanded" ? "_2D_Expanded" : mode2D === "condensed" ? "_2D_Condensed" : "_2D_Skeletal";
  if (step.style2D.zigzag) mode2D = "condensedZigZag";
  mainChainMode = step.mainChainMode;
  etherNamingMode = step.etherNamingMode;
  try { substNamingMode = (step.substNamingMode === "sys") ? "sys" : "school"; } catch (eSN) { try { substNamingMode = "school"; } catch (eSN2) {} }
  atomSymbols3DFlag = !!step.view3D.atomSymbols;
  hydrogens3DFlag = !!step.view3D.showH;
  vis3D = step.view3D.style;
  svgAtomColors2DFlag = !!step.style2D.atomColors;
  atomColorMode2D = step.style2D.colorMode;
  try {
    localStorage.setItem("atomColorMode2D", atomColorMode2D);
  } catch (e) {
    /* private mode */
  }
  window.nameBoxFlag = !!step.styleName.box;
  window.nameCrossFlag = !!step.styleName.cross;
  narrateAnalysisFlag = !!step.audio.narrate;
  nameSettingsFlag = !!step.styleName.panelOpen;
  // No-flash: the load path rebuilds #nameSettingsPanel from this flag, and
  // chrome only closes it afterwards (visible open->close fade). When the
  // step hides the naming controls, render closed on first paint instead.
  // Author mode and nameSettings:true steps keep the stored value.
  try {
    var _nsOff = MuLERMoCScenario.present && step.show && step.show.nameSettings !== true;
    if (_nsOff) {
      nameSettingsFlag = false;
      window.nameSettingsFlag = false;
    } else {
      window.nameSettingsFlag = nameSettingsFlag;
    }
  } catch (e) {
    window.nameSettingsFlag = nameSettingsFlag;
  }
  // Highlight checkboxes (DOM-class-only settings): restore per step so the
  // highlight readers observe snapshot values. Missing group → UI defaults.
  var _sh = step.styleHighlight || {};
  fScenarioSetCheck("bondAtomsCheck", !!_sh.bondAtoms, "selectedCheck", "unselectedCheck");
  fScenarioSetCheck("highlightNumberingCheck", _sh.numberingAtoms !== false, "selectedCheck", "unselectedCheck");
  fScenarioSetCheck("highlightNumberingBondsCheck", _sh.numberingBonds !== false, "selectedCheck", "unselectedCheck");
  if (typeof step.selectedRule === "number") selectedRule = step.selectedRule;
  // Selection follows the step, not the author's live mode: seed the step's
  // stored mode before the load so fShowNameAnalysis restores it (or "none")
  // instead of inheriting the author's selection. Sticky selection across
  // plain menu browsing is untouched (that path never comes through here).
  try { nameAnalysisMode = fScenarioNormMode(step.nameAnalysisMode); } catch (eM) { try { nameAnalysisMode = "none"; } catch (eM2) {} }
  // S2: per-step token — every async follow-up below aborts when a newer
  // step takes over (rapid Prev/Next, hash jumps).
  var token = ++MuLERMoCScenario.applyToken;
  MuLERMoCScenario.pending3D = null;
  // spin off during the jump, restored after the gated moveto
  var wantSpin = !!step.view3D.spin;
  rotateFlag = false;

  // 2. menu selection marker (menu itself may be hidden)
  try {
    $(".menuLi").removeClass("selectedLi");
    $("#" + CSS.escape(step.selectedMol)).addClass("selectedLi");
  } catch (e) {
    /* menu not rendered in this grouping */
  }

  // 3. load molecule through the standard path
  fSelectMol();
  // Re-assert the step's visibility sets and eye control after the load.
  fScenarioApplyNameVisibility(step);
  // Per-step 2D zoom re-asserted after the load: fSelectMol resets zoom to
  // default via fInitProps, then the step's stored level applies on top.
  // Same synchronous task as the load render → single paint, no flash; the
  // stored name-highlight replay (§5 below) paints onto the zoomed render.
  molZoom2D = fScenarioValidZoom(step.style2D.zoom);
  fScenarioApplyViewerMaxHeight(step);
  try {
    if (typeof jsmeNomeclatureApplet !== "undefined" && jsmeNomeclatureApplet) {
      if (typeof fApplyMol2DScale === "function") fApplyMol2DScale();
      else jsmeNomeclatureApplet.setMolecularAreaScale(molZoom2D);
      if (typeof jsmeNomeclatureAppletORGNL !== "undefined" && jsmeNomeclatureAppletORGNL) {
        jsmeNomeclatureAppletORGNL.setMolecularAreaScale(molZoom2D);
      }
    }
  } catch (eZoom) {
    /* applet unavailable */
  }
  // Per-step main-chain walk index re-asserted after the load: fSelectMol
  // resets to pool[0] via fInitProps, then the stored step applies on top.
  // Resolve a stored choice to its most horizontal chemical equivalent,
  // then recompute its name. Out-of-range indices fall back to the winner.
  // Async 3D parsing matches the final numbered chemical identity.
  try {
    if (typeof mainChainPool !== "undefined" && Array.isArray(mainChainPool) &&
      mainChainPool.length > 0) {
      var _ci = fScenarioValidChainIdx(step.chainIdx);
      if (_ci > mainChainPool.length - 1) _ci = 0;
      var _horizontal = fHorizontalEquivalentIndex(mainChainPool, mainChainPool[_ci].chain);
      if (_horizontal >= 0) _ci = _horizontal;
      mainChainPoolIdx = _ci;
      mainChainAtomsList = mainChainPool[_ci].chain.slice();
      fGuessName(true);
      fMatchNumberedMainChain3D();
    }
  } catch (eChain) { /* chain unavailable */ }
  try {
    if (typeof fShowNameAnalysis === "function") fShowNameAnalysis();
  } catch (e) {
    /* naming unavailable */
  }
  // Per-step expanded-name state: set AFTER the naming rebuild above (a
  // molecule switch closes a stale overlay; same-molecule rebuilds preserve
  // it) and BEFORE the highlight replay below, whose reserve/anchor calls
  // observe window.nameExpanded. Skipped when the naming shell is hidden.
  try {
    if (typeof fNameExpandOpen === "function" && typeof fNameExpandClose === "function") {
      var _wantExpand = !!(step.show && step.show.nameExpanded === true) && !!step.selectedMol &&
        !(MuLERMoCScenario.present && step.show && step.show.naming === false);
      if (_wantExpand) fNameExpandOpen();
      else fNameExpandClose();
    }
  } catch (eExp) { /* expand best-effort */ }
  try {
    if (typeof fUpdateSVG === "function") fUpdateSVG();
  } catch (eZoomSvg) {
    /* viewer unavailable */
  }
  rotate3D();
  // 3b. control bars mirror the restored globals (bars keep live states
  // otherwise); runs after the load so representation fallbacks are final.
  fScenarioSyncControlUi();

  // 4. custom 3D camera, gated behind the fLoadMol3D load batch (S2): the
  // data-file `moveto + script init` queued by fLoadMol3D wins, then the
  // per-step camera applies on top. Without a custom view, spin restores now.
  if (step.show.viewers["3D"] && step.view3D.moveto) {
    var appliedInPresent = MuLERMoCScenario.present;
    (function (tok, mv) {
      setTimeout(function () {
        if (tok !== MuLERMoCScenario.applyToken) return; // stale
        try {
          fJSmolScript(jmolAppletNomeclature, mv);
        } catch (e) {
          /* 3D unavailable */
        }
        if (tok === MuLERMoCScenario.applyToken && restoreStepSpin &&
            (!appliedInPresent || MuLERMoCScenario.present)) {
          rotateFlag = wantSpin;
          rotate3D();
          try { if (typeof fScenarioSyncSpinUi === "function") fScenarioSyncSpinUi(); } catch (eSU) {}
        }
      }, 400);
    })(token, step.view3D.moveto);
  } else if (restoreStepSpin) {
    rotateFlag = wantSpin;
    rotate3D();
    try { if (typeof fScenarioSyncSpinUi === "function") fScenarioSyncSpinUi(); } catch (eSU2) {}
  }

  // 5. name highlight via the standard click path, gated on 3D analysis (S2):
  // with a visible 3D viewer the click waits for fScenarioOn3DParsed (or the
  // fallback timer); 2D-only steps click immediately.
  if (step.nameAnalysisMode && fScenarioNormMode(step.nameAnalysisMode) !== "none") {
    if (step.show.viewers["3D"]) {
      MuLERMoCScenario.pending3D = { token: token, mol: step.selectedMol, step: step, done: false };
      (function (tok) {
        setTimeout(function () {
          var p = MuLERMoCScenario.pending3D;
          if (tok !== MuLERMoCScenario.applyToken || !p || p.done || p.token !== tok) return;
          p.done = true;
          fScenarioClickNameBox(p.step, tok);
        }, 2000);
      })(token);
    } else {
      fScenarioClickNameBox(step, token);
    }
  }

  // 6. rule area
  try {
    if (step.show.rule || fScenarioShowComponentRule(step.nameAnalysisMode) || fScenarioShowAlkoxyRule()) {
      $("#ruleTheoryContainer").show();
      if (typeof step.selectedRule === "number" && typeof fShowRuleTheory === "function") {
        fShowRuleTheory();
        $("#ruleTheory").show();
      }
    } else {
      $("#ruleTheoryContainer").hide();
    }
  } catch (e) {
    /* rule DOM unavailable */
  }

  // 7. chrome per show.*
  fScenarioChrome(step.show);
  try { if (typeof fMulerRefreshStepChrome === "function") fMulerRefreshStepChrome(); } catch (e) {}
  // 8. v58 scenario quizzes: Present auto-arms the step's task (student
  // mode). No-ops without quiz fields.
  try { if (typeof fScenarioApplyQuiz === "function") fScenarioApplyQuiz(step); } catch (eQ) {}
  // 9. v58.51: authoring preview parity — with picking active, the previewed
  // quiz step shows the same idle start prompt students see. The prompt owns
  // the explain panel, so cancel the pending stored-highlight replay that
  // would otherwise repaint the classic explanation over it (Present does
  // this inside fScenarioApplyQuiz).
  try {
    if (!MuLERMoCScenario.present && typeof fScenarioQuizIdlePrompt === "function" && fScenarioQuizIdlePrompt()) {
      if (MuLERMoCScenario.pending3D) MuLERMoCScenario.pending3D.done = true;
    }
  } catch (eQP) {}
  return true;
}

function fScenarioHide(id, hide) {
  var el = document.getElementById(id);
  if (el) el.style.display = hide ? "none" : "";
}

// Class-aware twin of fScenarioHide for the 2D/3D control bars, which both
// hiding mechanisms touch: the app's viewer toggles add the `hide` class
// (`display:none !important`) while present-chrome sets inline display only.
// Clearing inline display alone cannot revive a bar carrying a stale `hide`
// class (e.g. left by fScenarioRestoreChrome after a no-3D exit), so both
// are driven here. Every authoring caller of fScenarioChrome is followed by
// fScenarioRestoreChrome(viewers), which re-applies viewer-based hiding.
function fScenarioShowBar(id, show) {
  var el = document.getElementById(id);
  if (!el) return;
  el.style.display = show ? "" : "none";
  if (el.classList) el.classList.toggle("hide", !show);
}

// Presentation CSS hook: #pageContainer.presenting scopes all present-only
// overrides (scenario stylesheet). Display authority stays in CSS; JS only
// flips this one class, so present styling survives menu/name rebuilds.
function fScenarioSyncPresentClass() {
  try {
    var pc = document.getElementById("pageContainer");
    if (pc) {
      pc.classList.toggle("presenting", !!MuLERMoCScenario.present);
      pc.classList.toggle("scContentOnly",
        !!MuLERMoCScenario.present && !fScenarioVisibleStepTextSpan());
      var reserve = MuLERMoCScenario.present && fScenarioPresent().reserveTitleSpace === true;
      pc.classList.toggle("scReserveTitleSpace", !!reserve);
      var bar = document.getElementById("scenarioPlayBar");
      if (reserve && bar) {
        pc.style.setProperty("--sc-playbar-height", bar.getBoundingClientRect().height + "px");
      } else {
        pc.style.removeProperty("--sc-playbar-height");
      }
    }
  } catch (e) {
    /* no DOM */
  }
  try { fScenarioSyncStepTextLayout(); } catch (eTxt) { /* text placement best-effort */ }
}

// Full-chrome restore for Exit: clears BOTH the inline display set by
// fScenarioHide and the `hide` class set by the app's own viewer toggles
// (fToggleViewer2D/3D add it to the overlay tool clusters; `.hide` is
// `display:none !important`, so inline restore alone cannot bring those
// clusters back). Settings chrome (save buttons, menu, viewer buttons, viewer
// settings, naming container) always comes back so all settings buttons are
// available in authoring. Viewer panes + their overlay tools + view buttons
// instead follow the optional `viewers` arg (exit step's show.viewers;
// null/missing defaults both-visible), mirroring fToggleViewer2D/3D scope — so
// exiting a no-3D step leaves 3D hidden with view3DBtn inactive. Capture reads
// the buttons truthfully via fScenarioViewerOn.
function fScenarioRestoreChrome(viewers) {
  var ids = [
    "save2DBtn", "save3DBtn", "view2DTools", "view3DTools",
    "jsmeNomeclatureDIV",
    "viewerCol", "analysisCol",
    "menuCol", "viewerVisBtns", "viewerSettingsBtnDiv", "viewerSettingsPanel",
    "nameAnalysisContainer", "nameSettingsPanel",
  ];
  ids.forEach(function (id) {
    try {
      var el = document.getElementById(id);
      if (!el) return;
      el.style.display = "";
      if (el.classList) el.classList.remove("hide");
    } catch (e) {
      /* no DOM */
    }
  });
  // Present-only width classes never survive a restore: any future
  // restore-without-chrome path would otherwise strand the 900px cap.
  try {
    var _pc = document.getElementById("pageContainer");
    if (_pc && _pc.classList) {
      _pc.classList.remove("present-single-col", "present-single-menu", "present-single-viewer", "present-single-analysis", "present-wide-viewer");
    }
  } catch (ePc) { /* no DOM */ }
  var show2D = !viewers || viewers["2D"] !== false;
  var show3D = !viewers || viewers["3D"] !== false;
  // 2D pane + overlay tools (mirrors fToggleViewer2D: SVG + view2DTools).
  try {
    var b2 = document.getElementById("view2DBtn");
    if (b2 && b2.classList) b2.classList.toggle("active", !!show2D);
    var svg = document.getElementById("jsmeNomeclatureSVG");
    if (svg) svg.style.display = show2D ? "" : "none";
    var r2 = document.getElementById("view2DTools");
    if (r2) {
      r2.style.display = "";
      if (r2.classList) r2.classList.toggle("hide", !show2D);
    }
  } catch (e) {
    /* no 2D DOM */
  }
  // 3D pane + overlay tools (mirrors fToggleViewer3D: applet + view3DTools).
  try {
    var b3 = document.getElementById("view3DBtn");
    if (b3 && b3.classList) b3.classList.toggle("active", !!show3D);
    var ap = document.getElementById("nomeclature3D");
    if (ap) ap.style.display = show3D ? "" : "none";
    var c3 = document.getElementById("view3DTools");
    if (c3) {
      c3.style.display = "";
      if (c3.classList) c3.classList.toggle("hide", !show3D);
    }
    if (show3D && typeof Jmol !== "undefined") {
      try {
        // Same stuck-viewport guard as fToggleViewer3D: re-sync the applet
        // to the now-visible pane before re-rendering.
        var _ap3 = document.getElementById("nomeclature3D");
        var _w3 = (_ap3 && _ap3.clientWidth) || 480;
        var _h3 = (_ap3 && _ap3.clientHeight) || 240;
        if (Jmol.resizeApplet && typeof jmolAppletNomeclature !== "undefined") {
          fJSmolResizeApplet(jmolAppletNomeclature, { width: _w3, height: _h3 });
        }
        fJSmolScript(jmolAppletNomeclature, "refresh");
      } catch (e3) {
        /* 3D unavailable */
      }
    }
  } catch (e4) {
    /* no 3D DOM */
  }
  try {
    if (typeof fSyncViewerSplit === "function") fSyncViewerSplit();
  } catch (eSplit) {
    /* separator best-effort */
  }
}

function showTextOn(step) {
  // Automatic: heading + text show iff the step carries content
  // (title, opt-in heading logo or note). The legacy show.text flag is ignored.
  return !!(step && (step.title || fScenarioValidTitleLogo(step.titleLogo) || step.note));
}

function showNoteOn(step) {
  if (!step || !step.note) return false;
  if (window.MuLERMoCNote && MuLERMoCNote.hasVisibleContent) {
    return MuLERMoCNote.hasVisibleContent(step.note, step.noteFormat);
  }
  return String(step.note).replace(/<[^>]*>/g, "").trim() !== "";
}

function fScenarioRenderNote(el, note, format) {
  if (!el) return;
  if (window.MuLERMoCNote && MuLERMoCNote.renderNote) {
    MuLERMoCNote.renderNote(el, note, format);
    return;
  }
  var div = document.createElement("div");
  div.textContent = note || "";
  el.innerHTML = div.innerHTML.replace(
    /&lt;(\/?)(b|i|u|sup|sub|ul|ol|li|small|big)&gt;/gi,
    function (m, slash, tag) { return "<" + slash + tag.toLowerCase() + ">"; }
  );
}

// Note toolbar helpers (authoring only, display-level): wrap the textarea
// selection with an allowed tag pair, or build a list from selected lines.
// Writes back to st.note via the same path as onchange; render stays safe
// through fScenarioRenderNote / MuLERMoCNote.
function fScenarioWrapNoteSelection(noteInput, st, open, close) {
  if (!noteInput) return;
  try { noteInput.focus(); } catch (e) { /* no DOM */ }
  var val = noteInput.value || "";
  var s = 0, e = val.length;
  try { s = noteInput.selectionStart || 0; e = noteInput.selectionEnd || 0; } catch (err) { /* no selection API */ }
  if (e < s) { var t = s; s = e; e = t; }
  var sel = val.slice(s, e) || "";
  var next = val.slice(0, s) + open + sel + close + val.slice(e);
  noteInput.value = next;
  st.note = next;
  try {
    var pos = s + open.length + sel.length + close.length;
    noteInput.setSelectionRange(pos, pos);
  } catch (err2) { /* no selection API */ }
  fScenarioCheckNoteTags(noteInput);
}
function fScenarioMakeNoteList(noteInput, st, listTag) {
  if (!noteInput) return;
  try { noteInput.focus(); } catch (e) { /* no DOM */ }
  var val = noteInput.value || "";
  var s = 0, e = val.length;
  try { s = noteInput.selectionStart || 0; e = noteInput.selectionEnd || 0; } catch (err) { /* no selection API */ }
  if (e < s) { var t = s; s = e; e = t; }
  var sel = val.slice(s, e) || "";
  var lines = sel.split(/\r?\n/).map(function (ln) { return ln.trim(); }).filter(function (ln) { return ln !== ""; });
  if (!lines.length) lines = [sel || "Στοιχείο λίστας"];
  // Strip a pre-existing single wrap so re-clicking toggles instead of nesting.
  var items = lines.map(function (ln) {
    return "<li>" + ln.replace(/^<li>|<\/li>$/g, "") + "</li>";
  }).join("");
  var block = "<" + listTag + ">" + items + "</" + listTag + ">";
  var next = val.slice(0, s) + block + val.slice(e);
  noteInput.value = next;
  st.note = next;
  try {
    var pos = (val.slice(0, s) + block).length;
    noteInput.setSelectionRange(pos, pos);
  } catch (err2) { /* no selection API */ }
  fScenarioCheckNoteTags(noteInput);
}
function fScenarioCleanNote(noteInput, st) {
  if (!noteInput) return;
  var next = String(noteInput.value || "").replace(/<\/?[^>]*>/g, "");
  noteInput.value = next;
  st.note = next;
  fScenarioCheckNoteTags(noteInput);
}
function fScenarioEscapeNoteAttr(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
function fScenarioInsertNoteSnippet(noteInput, st, snippet) {
  if (!noteInput || !snippet) return;
  try { noteInput.focus(); } catch (e) { /* no DOM */ }
  var val = noteInput.value || "";
  var s = 0, e = val.length;
  try {
    s = noteInput.selectionStart || 0;
    e = noteInput.selectionEnd || 0;
  } catch (err) { /* no selection API */ }
  if (e < s) { var t = s; s = e; e = t; }
  var next = val.slice(0, s) + snippet + val.slice(e);
  noteInput.value = next;
  st.note = next;
  try {
    var pos = s + snippet.length;
    noteInput.setSelectionRange(pos, pos);
  } catch (err2) { /* no selection API */ }
  fScenarioCheckNoteTags(noteInput);
}
function fScenarioNoteTextToHtml(value) {
  if (window.MuLERMoCNote && MuLERMoCNote.legacyTextToHtml) {
    return MuLERMoCNote.legacyTextToHtml(value);
  }
  var div = document.createElement("div");
  div.textContent = String(value || "");
  return div.innerHTML.replace(
    /&lt;(\/?)(b|i|u|sup|sub|ul|ol|li|small|big)&gt;/gi,
    function (m, slash, tag) { return "<" + slash + tag.toLowerCase() + ">"; }
  ).replace(/\r\n/g, "\n").replace(/\n/g, "<br>");
}
var fScenarioNoteImageInputEl = null;
var fScenarioNoteImagePending = null;
function fScenarioGetNoteImageInput() {
  if (fScenarioNoteImageInputEl && document.body.contains(fScenarioNoteImageInputEl)) {
    return fScenarioNoteImageInputEl;
  }
  var input = document.getElementById("scNoteImageFile");
  if (!input) {
    input = document.createElement("input");
    input.type = "file";
    input.id = "scNoteImageFile";
    input.accept = ".png,.jpg,.jpeg,.gif,.webp,image/png,image/jpeg,image/gif,image/webp";
    input.style.display = "none";
    input.setAttribute("aria-hidden", "true");
    input.tabIndex = -1;
    input.addEventListener("change", function () {
      fScenarioReadNoteImageFile(input);
    });
    input.addEventListener("cancel", function () {
      fScenarioNoteImagePending = null;
      input.value = "";
    });
    document.body.appendChild(input);
  }
  fScenarioNoteImageInputEl = input;
  return input;
}
function fScenarioReadNoteImageFile(input) {
  var file = input.files && input.files[0] ? input.files[0] : null;
  var pending = fScenarioNoteImagePending;
  fScenarioNoteImagePending = null;
  try { input.value = ""; } catch (e) { /* input reset best-effort */ }
  if (!file || !pending) return;
  if (file.type && !/^image\/(png|jpe?g|gif|webp)$/i.test(file.type)) {
    fScenarioToast("Αποδεκτές μόνο εικόνες PNG, JPEG, GIF ή WebP.");
    return;
  }
  if (file.size > 512000) {
    fScenarioToast("Η εικόνα είναι πολύ μεγάλη (όριο ~500 KB).");
    return;
  }
  if (!window.FileReader) {
    fScenarioToast("Ο browser δεν υποστηρίζει ανάγνωση αρχείων εικόνας.");
    return;
  }
  var reader = new FileReader();
  reader.onload = function () {
    var url = String(reader.result || "");
    if (!/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(url)) {
      fScenarioToast("Αποδεκτές μόνο εικόνες PNG, JPEG, GIF ή WebP.");
      return;
    }
    if (url.length > 700000) {
      fScenarioToast("Η εικόνα data URI είναι πολύ μεγάλη (όριο ~500 KB).");
      return;
    }
    var defaultAlt = String(file.name || "").replace(/\.[^.]+$/, "");
    if (!pending.ctx || !pending.ctx.isActive || !pending.ctx.isActive()) return;
    fScenarioNoteImageDialogOpen(pending, url, defaultAlt);
  };
  reader.onerror = function () {
    fScenarioToast("Αποτυχία ανάγνωσης της εικόνας.");
  };
  reader.readAsDataURL(file);
}
function fScenarioInsertNoteImage(ctx) {
  if (!ctx) return;
  var input = fScenarioGetNoteImageInput();
  fScenarioNoteImagePending = { ctx: ctx };
  try { input.value = ""; } catch (e) { /* input reset best-effort */ }
  input.click();
}
var fScenarioNoteImageDialogEl = null;
var fScenarioNoteImageDialogPending = null;
function fScenarioNoteImageDimension(value) {
  var raw = String(value || "").trim();
  if (!raw) return { ok: true, value: null };
  if (!/^\d+$/.test(raw)) return { ok: false, value: null };
  var n = parseInt(raw, 10);
  if (isNaN(n) || n < 16 || n > 2000) return { ok: false, value: null };
  return { ok: true, value: String(n) };
}
function fScenarioNoteImageDialogClose() {
  var d = fScenarioNoteImageDialogEl;
  var pending = fScenarioNoteImageDialogPending;
  fScenarioNoteImageDialogPending = null;
  if (d) {
    if (typeof d.close === "function" && d.open) {
      try { d.close(); } catch (e) { d.removeAttribute("open"); }
    } else {
      d.removeAttribute("open");
    }
  }
  try {
    if (pending && pending.ctx && pending.ctx.focus) pending.ctx.focus();
  } catch (eFocus) { /* focus best-effort */ }
}
function fScenarioNoteImageDialogBuild() {
  if (fScenarioNoteImageDialogEl) return fScenarioNoteImageDialogEl;
  var d = document.createElement("dialog");
  d.id = "scNoteImageDialog";
  d.className = "scNoteImageDialog";
  d.setAttribute("aria-labelledby", "scNoteImageTitle");
  d.setAttribute("aria-modal", "true");
  var title = document.createElement("h2");
  title.id = "scNoteImageTitle";
  title.className = "scNoteImageTitle";
  title.textContent = ((typeof fMulerT === "function") ? fMulerT("imageDlg") : "Εικόνα");
  var body = document.createElement("div");
  body.className = "scNoteImageBody";
  var altLabel = document.createElement("label");
  altLabel.className = "scNoteImageField";
  altLabel.appendChild(document.createTextNode(((typeof fMulerT === "function") ? fMulerT("altText") : "Εναλλακτική περιγραφή")));
  var alt = document.createElement("input");
  alt.type = "text";
  alt.className = "scNoteImageAlt";
  alt.required = true;
  altLabel.appendChild(alt);
  body.appendChild(altLabel);
  var dims = document.createElement("div");
  dims.className = "scNoteImageDims";
  var _dimDefs = ((typeof fMulerIsEN === "function") && fMulerIsEN()) ? [["Width (px)", "scNoteImageWidth"], ["Height (px)", "scNoteImageHeight"]] : [["Πλάτος (px)", "scNoteImageWidth"], ["Ύψος (px)", "scNoteImageHeight"]];
  _dimDefs.forEach(function (def) {
    var label = document.createElement("label");
    label.className = "scNoteImageField";
    label.appendChild(document.createTextNode(def[0]));
    var input = document.createElement("input");
    input.type = "number";
    input.min = "16";
    input.max = "2000";
    input.step = "1";
    input.placeholder = "auto";
    input.className = def[1];
    label.appendChild(input);
    dims.appendChild(label);
  });
  body.appendChild(dims);
  var hint = document.createElement("p");
  hint.className = "scNoteImageHint";
  hint.textContent = ((typeof fMulerT === "function") ? fMulerT("sizeAutoHint") : "Κενό = αυτόματο. Προαιρετικά 16–2000 px.");
  body.appendChild(hint);
  var foot = document.createElement("div");
  foot.className = "scNoteImageFoot";
  var cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "scNoteImageBtn";
  cancel.textContent = ((typeof fMulerT === "function") ? fMulerT("cancel") : "Άκυρο");
  cancel.onclick = function (ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    fScenarioNoteImageDialogClose();
  };
  var insert = document.createElement("button");
  insert.type = "button";
  insert.className = "scNoteImageBtn scNoteImageInsert";
  insert.textContent = ((typeof fMulerT === "function") ? fMulerT("insert") : "Εισαγωγή");
  insert.onclick = function (ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    fScenarioNoteImageDialogSubmit();
  };
  foot.appendChild(cancel);
  foot.appendChild(insert);
  d.appendChild(title);
  d.appendChild(body);
  d.appendChild(foot);
  d.addEventListener("cancel", function (ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    fScenarioNoteImageDialogClose();
  });
  d.addEventListener("close", function () {
    fScenarioNoteImageDialogPending = null;
  });
  document.body.appendChild(d);
  fScenarioNoteImageDialogEl = d;
  return d;
}
function fScenarioNoteImageDialogSubmit() {
  var d = fScenarioNoteImageDialogEl;
  var pending = fScenarioNoteImageDialogPending;
  if (!d || !pending) return;
  var altEl = d.querySelector(".scNoteImageAlt");
  var wEl = d.querySelector(".scNoteImageWidth");
  var hEl = d.querySelector(".scNoteImageHeight");
  var alt = String(altEl && altEl.value || "").trim();
  if (!alt) {
    fScenarioToast("Η εναλλακτική περιγραφή εικόνας είναι υποχρεωτική.");
    try { if (altEl) altEl.focus(); } catch (eAlt) { /* focus best-effort */ }
    return;
  }
  var w = fScenarioNoteImageDimension(wEl && wEl.value);
  if (!w.ok) {
    fScenarioToast("Το πλάτος πρέπει να είναι ακέραιος 16–2000 px.");
    try { if (wEl) wEl.focus(); } catch (eW) { /* focus best-effort */ }
    return;
  }
  var h = fScenarioNoteImageDimension(hEl && hEl.value);
  if (!h.ok) {
    fScenarioToast("Το ύψος πρέπει να είναι ακέραιος 16–2000 px.");
    try { if (hEl) hEl.focus(); } catch (eH) { /* focus best-effort */ }
    return;
  }
  var snippet = '<img src="' + fScenarioEscapeNoteAttr(pending.url) +
    '" alt="' + fScenarioEscapeNoteAttr(alt) + '" class="note-img"';
  if (w.value) snippet += ' width="' + w.value + '"';
  if (h.value) snippet += ' height="' + h.value + '"';
  snippet += ">";
  var ctx = pending.ctx;
  if (!ctx || !ctx.isActive || !ctx.isActive()) {
    fScenarioNoteImageDialogClose();
    return;
  }
  fScenarioNoteImageDialogClose();
  ctx.insertHtml(snippet);
  ctx.afterInsert();
}
function fScenarioNoteImageDialogOpen(pending, url, defaultAlt) {
  var d = fScenarioNoteImageDialogBuild();
  fScenarioNoteImageDialogPending = { ctx: pending && pending.ctx, url: url };
  var alt = d.querySelector(".scNoteImageAlt");
  var w = d.querySelector(".scNoteImageWidth");
  var h = d.querySelector(".scNoteImageHeight");
  if (alt) alt.value = defaultAlt || "";
  if (w) w.value = "";
  if (h) h.value = "";
  if (typeof d.showModal === "function") {
    try { d.showModal(); } catch (e) { d.setAttribute("open", ""); }
  } else {
    d.setAttribute("open", "");
  }
  try {
    if (alt) {
      alt.focus();
      alt.select();
    }
  } catch (eFocus) { /* focus best-effort */ }
}
function fScenarioInsertNoteTable(ctx) {
  if (!ctx) return;
  var rows = parseInt(window.prompt(typeof fMulerTByGr === "function" ? fMulerTByGr("Γραμμές πίνακα (1–8)") : "Γραμμές πίνακα (1–8)", "3"), 10);
  if (isNaN(rows)) return;
  rows = Math.max(1, Math.min(8, rows));
  var cols = parseInt(window.prompt(typeof fMulerTByGr === "function" ? fMulerTByGr("Στήλες πίνακα (1–8)") : "Στήλες πίνακα (1–8)", "2"), 10);
  if (isNaN(cols)) return;
  cols = Math.max(1, Math.min(8, cols));
  var html = '<table class="note-table"><thead><tr>';
  for (var c = 1; c <= cols; c++) html += "<th>Κεφαλίδα " + c + "</th>";
  html += "</tr></thead>";
  if (rows > 1) {
    html += "<tbody>";
    for (var r = 1; r < rows; r++) {
      html += "<tr>";
      for (var c2 = 1; c2 <= cols; c2++) html += "<td>Κελί " + r + "." + c2 + "</td>";
      html += "</tr>";
    }
    html += "</tbody>";
  }
  html += "</table>";
  ctx.insertHtml(html);
  ctx.afterInsert();
}
function fScenarioCheckNoteTags(noteInput) {
  if (!noteInput || !noteInput.classList || typeof noteInput.value !== "string") return;
  var val = noteInput.value || "";
  var tags = ["b", "i", "u", "sup", "sub", "ul", "ol", "li", "small", "big"];
  var bad = false;
  for (var k = 0; k < tags.length; k++) {
    var open = (val.match(new RegExp("<" + tags[k] + ">", "gi")) || []).length;
    var shut = (val.match(new RegExp("</" + tags[k] + ">", "gi")) || []).length;
    if (open !== shut) { bad = true; break; }
  }
  noteInput.classList.toggle("tag-warn", bad);
  noteInput.title = bad ? ((typeof fMulerT === "function") ? fMulerT("unclosedTag") : "Μη κλεισμένη ετικέτα — ελέγξτε τα <...>.") : "";
}
function fScenarioNoteContentBar(ctx, opts) {
  opts = opts || {};
  // Inline keeps quick text/list tools; heavy inserts are modal-only.
  var showLists = opts.showLists !== false;
  var showInsert = opts.showInsert !== false;
  var showComponent = opts.showComponent !== false;
  var bar = opts.bar || document.createElement("div");
  if (!opts.bar) bar.className = "scNoteToolbar";
  if (opts.preserveFocus && bar.addEventListener) {
    bar.addEventListener("mousedown", function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest("button") : null;
      if (b) ev.preventDefault();
    });
  }
  function kind() {
    return ctx.format();
  }
  function notify() {
    if (opts.onChange) opts.onChange();
  }
  var formatBtn = null;
  var sizeSelect = null;
  var sizeWrap = null;
  var alignBtn = null;
  function paint() {
    var html = kind() === "html";
    var rich = ctx.isRich ? !!ctx.isRich() : true;
    if (formatBtn) {
      formatBtn.textContent = html ? "HTML" : "TXT";
      if (formatBtn.classList) formatBtn.classList.toggle("active", html);
      formatBtn.setAttribute("data-tooltip", html ? ((typeof fMulerT === "function") ? fMulerT("toPlainText") : "Μορφή HTML — κλικ για απλό κείμενο") : ((typeof fMulerT === "function") ? fMulerT("toHtml") : "Απλό κείμενο — κλικ για HTML"));
      formatBtn.setAttribute("aria-label", html ? ((typeof fMulerT === "function") ? fMulerT("toPlainText") : "Μορφή HTML — κλικ για απλό κείμενο") : ((typeof fMulerT === "function") ? fMulerT("toHtml") : "Απλό κείμενο — κλικ για HTML"));
    }
    if (sizeSelect) {
      sizeSelect.disabled = !rich;
      sizeSelect.setAttribute("aria-label", rich ? ((typeof fMulerT === "function") ? fMulerT("fontSizeSel") : "Μέγεθος επιλεγμένου κειμένου") : ((typeof fMulerT === "function") ? fMulerT("visualOnly") : "Διαθέσιμο στην οπτική επεξεργασία"));
    }
    if (sizeWrap) {
      sizeWrap.setAttribute("data-tooltip", rich ? ((typeof fMulerT === "function") ? fMulerT("fontSizeSel") : "Μέγεθος επιλεγμένου κειμένου") : ((typeof fMulerT === "function") ? fMulerT("visualOnly") : "Διαθέσιμο στην οπτική επεξεργασία"));
    }
    if (alignBtn) {
      alignBtn.disabled = !rich;
      alignBtn.setAttribute("data-tooltip", rich ? ((typeof fMulerT === "function") ? fMulerT("alignSel") : "Στοίχιση επιλεγμένου κειμένου") : ((typeof fMulerT === "function") ? fMulerT("visualOnly") : "Διαθέσιμο στην οπτική επεξεργασία"));
      alignBtn.setAttribute("aria-label", rich ? ((typeof fMulerT === "function") ? fMulerT("alignSel") : "Στοίχιση επιλεγμένου κειμένου") : ((typeof fMulerT === "function") ? fMulerT("visualOnly") : "Διαθέσιμο στην οπτική επεξεργασία"));
    }
    if (opts.onPaint) opts.onPaint(html);
  }
  function ensureHtml() {
    if (kind() !== "html") ctx.ensureHtml();
  }
  if (opts.showFormat !== false) {
    formatBtn = document.createElement("button");
    formatBtn.type = "button";
    formatBtn.className = "scNoteBtn scNoteFormatBtn";
    formatBtn.onclick = function (ev) {
      if (ev && ev.preventDefault) ev.preventDefault();
      ctx.setFormat(kind() === "html" ? "text" : "html");
      paint();
      notify();
    };
    bar.appendChild(formatBtn);
  }
  var noteBtns = [
    ["B", "b", ((typeof fMulerT === "function") ? fMulerT("bold") : "Έντονα")],
    ["I", "i", ((typeof fMulerT === "function") ? fMulerT("italic") : "Πλάγια")],
    ["x²", "sup", ((typeof fMulerT === "function") ? fMulerT("superscript") : "Εκθέτης")],
    ["x₂", "sub", ((typeof fMulerT === "function") ? fMulerT("subscript") : "Δείκτης")],
    ["✕", null, ((typeof fMulerT === "function") ? fMulerT("clearFormat") : "Καθαρισμός μορφοποίησης")]
  ];
  noteBtns.forEach(function (def) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "scNoteBtn";
    if (def[0] === "✕" && window.MuLERIcons && window.MuLERIcons.formatClear) {
      b.innerHTML = window.MuLERIcons.formatClear;
    } else {
      b.textContent = def[0];
    }
    b.setAttribute("data-tooltip", def[2]);
    b.setAttribute("aria-label", def[2]);
    b.onclick = function (ev) {
      if (ev && ev.preventDefault) ev.preventDefault();
      if (def[1]) ctx.wrap(def[1]);
      else ctx.clean();
      paint();
      notify();
    };
    bar.appendChild(b);
  });
  if (showLists) {
    [["ul", ((typeof fMulerT === "function") ? fMulerT("bulletList") : "Λίστα με κουκκίδες"), "unorderedList"],
      ["ol", ((typeof fMulerT === "function") ? fMulerT("numberedList") : "Αριθμημένη λίστα"), "orderedList"]].forEach(function (def) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "scNoteBtn scNoteListBtn";
      var icon = window.MuLERIcons && window.MuLERIcons[def[2]];
      if (icon) b.innerHTML = icon;
      else b.textContent = def[0].toUpperCase();
      b.setAttribute("data-tooltip", def[1]);
      b.setAttribute("aria-label", def[1]);
      b.onclick = function (ev) {
        if (ev && ev.preventDefault) ev.preventDefault();
        ensureHtml();
        if (ctx.list) ctx.list(def[0]);
        paint();
        notify();
      };
      bar.appendChild(b);
    });
  }
  sizeSelect = document.createElement("select");
  sizeSelect.className = "scNoteFontSize";
  sizeSelect.setAttribute("aria-label", ((typeof fMulerT === "function") ? fMulerT("fontSizeSel") : "Μέγεθος επιλεγμένου κειμένου"));
  var sizeDefs = ((typeof fMulerIsEN === "function") && fMulerIsEN()) ? [["", "Size"], ["14", "Small 14"], ["18", "Normal 18"], ["22", "Large 22"], ["26", "Extra large 26"]] : [["", "Μέγεθος"], ["14", "Μικρό 14"], ["18", "Κανονικό 18"], ["22", "Μεγάλο 22"], ["26", "Πολύ μεγάλο 26"]];
  sizeDefs.forEach(function (def) {
    var opt = document.createElement("option");
    opt.value = def[0];
    opt.textContent = def[1];
    sizeSelect.appendChild(opt);
  });
  sizeSelect.onchange = function (ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    var value = sizeSelect.value;
    if (!value) return;
    if (ctx.fontSize) ctx.fontSize(parseInt(value, 10));
    sizeSelect.value = "";
    paint();
    notify();
  };
  sizeWrap = document.createElement("span");
  sizeWrap.className = "scNoteFontSizeWrap";
  sizeWrap.appendChild(sizeSelect);
  bar.appendChild(sizeWrap);
  (function () {
    var defs = [
      ["left", "alignLeft", ((typeof fMulerT === "function") ? fMulerT("alignLeft") : "Αριστερά")],
      ["center", "alignCenter", ((typeof fMulerT === "function") ? fMulerT("alignCenter") : "Κέντρο")],
      ["right", "alignRight", ((typeof fMulerT === "function") ? fMulerT("alignRight") : "Δεξιά")]
    ];
    var alignValue = "left";
    var wrap = document.createElement("span");
    wrap.className = "scTextPosDD scNoteAlignDD";
    alignBtn = document.createElement("button");
    alignBtn.type = "button";
    alignBtn.className = "scNoteBtn scTextPosBtn scNoteAlignBtn";
    alignBtn.setAttribute("aria-haspopup", "menu");
    alignBtn.setAttribute("aria-expanded", "false");
    var menu = document.createElement("div");
    menu.className = "scTextPosMenu scNoteAlignMenu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", ((typeof fMulerT === "function") ? fMulerT("alignMenu") : "Στοίχιση κειμένου"));
    var caret = document.createElement("span");
    caret.className = "scTextPosCaret";
    caret.setAttribute("aria-hidden", "true");
    var itemEls = [];
    defs.forEach(function (def) {
      var opt = document.createElement("button");
      opt.type = "button";
      opt.className = "scTextPosOpt scNoteAlignOpt";
      opt.setAttribute("role", "menuitem");
      opt.setAttribute("data-tooltip", def[2]);
      opt.setAttribute("aria-label", def[2]);
      var icon = window.MuLERIcons && window.MuLERIcons[def[1]];
      if (icon) opt.innerHTML = icon;
      else opt.textContent = def[2];
      opt.onclick = function (ev) {
        if (ev && ev.preventDefault) ev.preventDefault();
        ensureHtml();
        if (ctx.align) ctx.align(def[0]);
        alignValue = def[0];
        paintAlign();
        closeMenu(true);
        paint();
        notify();
      };
      itemEls.push(opt);
      menu.appendChild(opt);
    });
    function paintAlign() {
      var found = null;
      for (var i = 0; i < defs.length; i++) {
        if (defs[i][0] === alignValue) { found = defs[i]; break; }
      }
      var icon = found && window.MuLERIcons && window.MuLERIcons[found[1]];
      if (icon) alignBtn.innerHTML = icon;
      else alignBtn.textContent = found ? found[2] : "A";
      alignBtn.appendChild(caret);
      for (var j = 0; j < itemEls.length; j++) {
        itemEls[j].classList.toggle("active", defs[j][0] === alignValue);
      }
    }
    function closeMenu(restore) {
      if (fScenarioTextPosMenu && fScenarioTextPosMenu.menu === menu) fScenarioTextPosMenu = null;
      menu.classList.remove("open");
      alignBtn.setAttribute("aria-expanded", "false");
      if (restore && alignBtn.focus) alignBtn.focus();
    }
    function openMenu() {
      if (fScenarioTextPosMenu) fScenarioTextPosMenu.close(false);
      menu.style.visibility = "hidden";
      menu.classList.add("open");
      alignBtn.setAttribute("aria-expanded", "true");
      var r = alignBtn.getBoundingClientRect();
      var mw = menu.offsetWidth;
      var mh = menu.offsetHeight;
      var vw = window.innerWidth || document.documentElement.clientWidth;
      var vh = window.innerHeight || document.documentElement.clientHeight;
      var left = r.left;
      if (left + mw > vw - 4) left = vw - mw - 4;
      if (left < 4) left = 4;
      var top = r.bottom + 4;
      if (top + mh > vh - 4) top = r.top - mh - 4;
      if (top < 4) top = 4;
      menu.style.left = Math.round(left) + "px";
      menu.style.top = Math.round(top) + "px";
      menu.style.visibility = "";
      menu.getBoundingClientRect();
      fScenarioTextPosMenu = { menu: menu, btn: alignBtn, close: closeMenu };
      var focusFirst = function () {
        if (!menu.classList.contains("open")) return;
        if (itemEls[0] && itemEls[0].focus) itemEls[0].focus();
      };
      focusFirst();
      if (window.requestAnimationFrame) window.requestAnimationFrame(focusFirst);
      else setTimeout(focusFirst, 0);
    }
    alignBtn.onclick = function (ev) {
      if (ev && ev.preventDefault) ev.preventDefault();
      if (alignBtn.disabled) return;
      if (menu.classList.contains("open")) closeMenu(true);
      else openMenu();
    };
    alignBtn.addEventListener("keydown", function (ev) {
      if (ev.key !== "ArrowDown" && ev.key !== "ArrowUp") return;
      ev.preventDefault();
      if (!menu.classList.contains("open")) {
        openMenu();
        return;
      }
      var idx = -1;
      for (var i = 0; i < itemEls.length; i++) {
        if (itemEls[i] === document.activeElement) { idx = i; break; }
      }
      if (idx < 0) idx = 0;
      else idx = ev.key === "ArrowDown" ? (idx + 1) % itemEls.length : (idx - 1 + itemEls.length) % itemEls.length;
      itemEls[idx].focus();
    });
    menu.addEventListener("keydown", function (ev) {
      var key = ev.key;
      if (key !== "ArrowDown" && key !== "ArrowUp" && key !== "Home" && key !== "End") return;
      ev.preventDefault();
      var idx = 0;
      for (var i = 0; i < itemEls.length; i++) {
        if (itemEls[i] === document.activeElement) { idx = i; break; }
      }
      if (key === "ArrowDown") idx = (idx + 1) % itemEls.length;
      else if (key === "ArrowUp") idx = (idx - 1 + itemEls.length) % itemEls.length;
      else if (key === "Home") idx = 0;
      else idx = itemEls.length - 1;
      itemEls[idx].focus();
    });
    wrap.appendChild(alignBtn);
    wrap.appendChild(menu);
    bar.appendChild(wrap);
    paintAlign();
  })();
  if (showInsert) {
    [["image", ((typeof fMulerT === "function") ? fMulerT("imgShort") : "Εικ."), ((typeof fMulerT === "function") ? fMulerT("imageFromFile") : "Εικόνα από αρχείο (PNG/JPEG/GIF/WebP, ≤500 KB)"), fScenarioInsertNoteImage],
      ["table", ((typeof fMulerT === "function") ? fMulerT("tblShort") : "Πίν."), ((typeof fMulerT === "function") ? fMulerT("insertTable") : "Εισαγωγή πίνακα"), fScenarioInsertNoteTable]].forEach(function (def) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "scNoteBtn scNoteInsertBtn";
      var icon = def[0] === "image"
        ? (window.MuLERIcons && (window.MuLERIcons.image || window.MuLERIcons.saveImage))
        : (window.MuLERIcons && window.MuLERIcons[def[0]]);
      if (icon) b.innerHTML = icon;
      else b.textContent = def[1];
      b.setAttribute("data-tooltip", def[2]);
      b.setAttribute("aria-label", def[2]);
      b.onclick = function (ev) {
        if (ev && ev.preventDefault) ev.preventDefault();
        ensureHtml();
        def[3](ctx);
        paint();
        notify();
      };
      bar.appendChild(b);
    });
  }
  (function () {
    if (!showComponent) return;
    var defs = [
      ["rule-table:1", ((typeof fMulerT === "function") ? fMulerT("comp1Menu") : "1ο συνθετικό")],
      ["rule-table:2", ((typeof fMulerT === "function") ? fMulerT("comp2Menu") : "2ο συνθετικό")],
      ["rule-table:3", ((typeof fMulerT === "function") ? fMulerT("comp3Menu") : "3ο συνθετικό")],
      ["rule-table:4", ((typeof fMulerT === "function") ? fMulerT("groupOrderMenu") : "Σειρά ομάδων")],
      ["rule-table:alkyl", ((typeof fMulerT === "function") ? fMulerT("alkylMenu") : "Αλκύλια")],
      ["rule-table:alkoxy", ((typeof fMulerT === "function") ? fMulerT("alkoxyMenu") : "Αλκοξυομάδες")]
    ];
    var icon = (window.MuLERIcons && (window.MuLERIcons.addPredefinedItem || window.MuLERIcons.book)) || null;
    var wrap = document.createElement("span");
    wrap.className = "scNoteComponentDD";
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "scNoteBtn scNoteComponentBtn";
    btn.setAttribute("aria-haspopup", "menu");
    btn.setAttribute("aria-expanded", "false");
    var menu = document.createElement("div");
    menu.className = "scNoteComponentMenu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", ((typeof fMulerT === "function") ? fMulerT("readyContent") : "Έτοιμο περιεχόμενο"));
    var itemEls = [];
    defs.forEach(function (def) {
      var opt = document.createElement("button");
      opt.type = "button";
      opt.className = "scNoteComponentOpt";
      opt.setAttribute("role", "menuitem");
      opt.textContent = def[1];
      opt.onclick = function (ev) {
        if (ev && ev.preventDefault) ev.preventDefault();
        choose(def[0]);
      };
      itemEls.push(opt);
      menu.appendChild(opt);
    });
    function paintComp() {
      btn.innerHTML = icon || "Σ";
      var caret = document.createElement("span");
      caret.className = "scNoteComponentCaret";
      caret.setAttribute("aria-hidden", "true");
      btn.appendChild(caret);
      var label = ((typeof fMulerT === "function") ? fMulerT("readyContent") : "Έτοιμο περιεχόμενο");
      btn.setAttribute("data-tooltip", label);
      btn.setAttribute("aria-label", label);
    }
    function closeMenu(restore) {
      if (fScenarioTextPosMenu && fScenarioTextPosMenu.menu === menu) fScenarioTextPosMenu = null;
      menu.classList.remove("open");
      btn.setAttribute("aria-expanded", "false");
      if (restore && btn.focus) btn.focus();
    }
    function openMenu() {
      if (fScenarioTextPosMenu) fScenarioTextPosMenu.close(false);
      menu.style.visibility = "hidden";
      menu.classList.add("open");
      btn.setAttribute("aria-expanded", "true");
      var r = btn.getBoundingClientRect();
      var mw = menu.offsetWidth;
      var mh = menu.offsetHeight;
      var vw = window.innerWidth || document.documentElement.clientWidth;
      var vh = window.innerHeight || document.documentElement.clientHeight;
      var left = r.left;
      if (left + mw > vw - 4) left = vw - mw - 4;
      if (left < 4) left = 4;
      var top = r.bottom + 4;
      if (top + mh > vh - 4) top = r.top - mh - 4;
      if (top < 4) top = 4;
      menu.style.left = Math.round(left) + "px";
      menu.style.top = Math.round(top) + "px";
      menu.style.visibility = "";
      menu.getBoundingClientRect();
      fScenarioTextPosMenu = { menu: menu, btn: btn, close: closeMenu };
      var focusFirst = function () {
        if (!menu.classList.contains("open")) return;
        if (itemEls[0] && itemEls[0].focus) itemEls[0].focus();
      };
      focusFirst();
      if (window.requestAnimationFrame) window.requestAnimationFrame(focusFirst);
      else setTimeout(focusFirst, 0);
    }
    function choose(val) {
      ensureHtml();
      ctx.insertHtml('<div data-note-include="' + val + '"></div>', { rerender: true });
      closeMenu(true);
      paint();
      notify();
    }
    btn.onclick = function (ev) {
      if (ev && ev.preventDefault) ev.preventDefault();
      if (menu.classList.contains("open")) closeMenu(true);
      else openMenu();
    };
    btn.addEventListener("keydown", function (ev) {
      if (ev.key !== "ArrowDown" && ev.key !== "ArrowUp") return;
      ev.preventDefault();
      if (!menu.classList.contains("open")) {
        openMenu();
        return;
      }
      var idx = -1;
      for (var i = 0; i < itemEls.length; i++) {
        if (itemEls[i] === document.activeElement) { idx = i; break; }
      }
      if (idx < 0) idx = 0;
      else idx = ev.key === "ArrowDown" ? (idx + 1) % itemEls.length : (idx - 1 + itemEls.length) % itemEls.length;
      itemEls[idx].focus();
    });
    menu.addEventListener("keydown", function (ev) {
      var key = ev.key;
      if (key !== "ArrowDown" && key !== "ArrowUp" && key !== "Home" && key !== "End") return;
      ev.preventDefault();
      var idx = 0;
      for (var i = 0; i < itemEls.length; i++) {
        if (itemEls[i] === document.activeElement) { idx = i; break; }
      }
      if (key === "ArrowDown") idx = (idx + 1) % itemEls.length;
      else if (key === "ArrowUp") idx = (idx - 1 + itemEls.length) % itemEls.length;
      else if (key === "Home") idx = 0;
      else idx = itemEls.length - 1;
      itemEls[idx].focus();
    });
    wrap.appendChild(btn);
    wrap.appendChild(menu);
    bar.appendChild(wrap);
    paintComp();
  })();
  paint();
  return { bar: bar, paint: paint };
}

function fScenarioNoteContextFromInline(state, st, opts) {
  opts = opts || {};
  function copyToStep() {
    st.note = state.draft.note;
    st.noteFormat = "html";
  }
  function sync(markDirty) {
    if (!state || !state.surfaces || !state.surfaces.preview) return;
    if (state.draft.noteFormat !== "html" && !markDirty && !state.dirty) return;
    fScenarioNoteEditorSyncActive(state, !!markDirty);
    copyToStep();
  }
  var ctx = {
    isRich: function () { return true; },
    format: function () { return "html"; },
    setFormat: function () { return "html"; },
    ensureHtml: function () {
      if (state.draft.noteFormat !== "html") sync(true);
    },
    wrap: function (tag) {
      ctx.ensureHtml();
      fScenarioRichWrap(state, tag);
      sync(true);
    },
    list: function (tag) {
      ctx.ensureHtml();
      fScenarioRichMakeList(state, tag);
      sync(true);
    },
    fontSize: function (px) {
      ctx.ensureHtml();
      fScenarioRichSetBlockFontSize(state, px);
      sync(true);
    },
    align: function (align) {
      ctx.ensureHtml();
      fScenarioRichAlignBlocks(state, align);
      sync(true);
    },
    clean: function () {
      ctx.ensureHtml();
      fScenarioRichClean(state);
      sync(true);
    },
    insertHtml: function (html, insOpts) {
      ctx.ensureHtml();
      fScenarioRichInsertHtml(state, html, insOpts);
      sync(true);
    },
    focus: function () {
      try { state.surfaces.preview.focus(); } catch (e) { /* focus best-effort */ }
    },
    checkTags: function () {},
    notify: function () { if (opts.onChange) opts.onChange(); },
    afterInsert: function () {
      sync(true);
      if (opts.onChange) opts.onChange();
    },
    isActive: function () {
      return !!(state.surfaces.preview && document.body.contains(state.surfaces.preview));
    }
  };
  return ctx;
}

var fScenarioNoteEditorEl = null;
var fScenarioNoteEditorState = null;
function fScenarioNoteEditorIsOpen() {
  return !!(fScenarioNoteEditorEl && fScenarioNoteEditorEl.open);
}
function fScenarioNoteEditorRestoreFocus() {
  var state = fScenarioNoteEditorState;
  fScenarioNoteEditorState = null;
  if (!state) return;
  var target = state.expandBtn || (state.inlineEditor && state.inlineEditor.el);
  try {
    if (target && document.contains(target) && target.focus) target.focus();
  } catch (e) { /* focus best-effort */ }
}
function fScenarioNoteEditorClose() {
  var d = fScenarioNoteEditorEl;
  if (!d) return;
  if (typeof d.close === "function" && d.open) {
    d.close();
    return;
  }
  d.removeAttribute("open");
  fScenarioNoteEditorRestoreFocus();
}
function fScenarioNoteEditorSyncActive(state, markDirty) {
  if (!state) return;
  var draft = state.draft;
  if (state.richView === "wysiwyg") {
    if (draft.noteFormat !== "html" && !markDirty && !state.dirty) return;
    draft.note = window.MuLERMoCNote && MuLERMoCNote.serializeEditable
      ? MuLERMoCNote.serializeEditable(state.surfaces.preview)
      : state.surfaces.preview.innerHTML;
    draft.noteFormat = "html";
  } else {
    if (draft.noteFormat !== "html" && !markDirty && !state.dirty) return;
    draft.note = state.surfaces.source.value || "";
    draft.noteFormat = "html";
    fScenarioCheckNoteTags(state.surfaces.source);
  }
  if (markDirty) state.dirty = true;
}
function fScenarioRichSaveSelection(state) {
  if (!state || !state.surfaces || !state.surfaces.preview) return;
  var preview = state.surfaces.preview;
  var sel = window.getSelection ? window.getSelection() : null;
  if (!sel || sel.rangeCount === 0) return;
  var r = sel.getRangeAt(0);
  if (preview.contains(r.commonAncestorContainer)) {
    state.richRange = r.cloneRange();
  }
}
function fScenarioRichRestoreSelection(state) {
  var preview = state.surfaces.preview;
  try { preview.focus(); } catch (e) { /* focus best-effort */ }
  if (!state.richRange) return false;
  var sel = window.getSelection ? window.getSelection() : null;
  if (!sel) return false;
  try {
    sel.removeAllRanges();
    sel.addRange(state.richRange);
    return true;
  } catch (err) {
    return false;
  }
}
function fScenarioRichFocusEnd(state) {
  var preview = state.surfaces.preview;
  try { preview.focus(); } catch (e) { /* focus best-effort */ }
  var sel = window.getSelection ? window.getSelection() : null;
  if (!sel || !document.createRange) return;
  var r = document.createRange();
  r.selectNodeContents(preview);
  r.collapse(false);
  sel.removeAllRanges();
  sel.addRange(r);
  fScenarioRichSaveSelection(state);
}
function fScenarioRichPlaceCaretAfterInclude(state, key) {
  var preview = state.surfaces.preview;
  var nodes = preview.querySelectorAll ? preview.querySelectorAll('[data-note-include="' + key + '"]') : [];
  if (!nodes.length) {
    fScenarioRichFocusEnd(state);
    return;
  }
  var el = nodes[nodes.length - 1];
  try { preview.focus(); } catch (e) { /* focus best-effort */ }
  var sel = window.getSelection ? window.getSelection() : null;
  if (!sel || !document.createRange) return;
  var r = document.createRange();
  r.setStartAfter(el);
  r.collapse(true);
  sel.removeAllRanges();
  sel.addRange(r);
  fScenarioRichSaveSelection(state);
}
function fScenarioNoteEditorRenderPreview(state) {
  var preview = state.surfaces.preview;
  if (!preview) return false;
  state.suppress = true;
  var note = state.draft.noteFormat === "html"
    ? state.draft.note
    : fScenarioNoteTextToHtml(state.draft.note);
  var ok = window.MuLERMoCNote && MuLERMoCNote.renderEditable
    ? MuLERMoCNote.renderEditable(preview, note)
    : false;
  state.suppress = false;
  if (ok) fScenarioRichSaveSelection(state);
  return !!ok;
}
function fScenarioRichInsertHtml(state, html, opts) {
  var preview = state.surfaces.preview;
  if (!preview || !html) return;
  if (!fScenarioRichRestoreSelection(state)) fScenarioRichFocusEnd(state);
  var inserted = false;
  try {
    inserted = document.execCommand("insertHTML", false, html);
  } catch (e) {
    inserted = false;
  }
  if (!inserted) {
    var sel = window.getSelection ? window.getSelection() : null;
    if (sel && sel.rangeCount) {
      var r = sel.getRangeAt(0);
      r.deleteContents();
      var tpl = document.createElement("template");
      tpl.innerHTML = html;
      var frag = tpl.content;
      var last = frag.lastChild;
      r.insertNode(frag);
      if (last) {
        r.setStartAfter(last);
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
      }
    }
  }
  var rerender = !!(opts && opts.rerender) || /data-note-include/i.test(html);
  fScenarioNoteEditorSyncActive(state, true);
  if (rerender) {
    var keyMatch = /data-note-include="([^"]+)"/i.exec(html);
    var key = keyMatch ? keyMatch[1] : "";
    if (fScenarioNoteEditorRenderPreview(state)) {
      if (key) fScenarioRichPlaceCaretAfterInclude(state, key);
      else fScenarioRichFocusEnd(state);
      fScenarioNoteEditorSyncActive(state, true);
    }
  } else {
    fScenarioRichSaveSelection(state);
  }
}
function fScenarioRichWrap(state, tag) {
  var preview = state.surfaces.preview;
  if (!preview) return;
  fScenarioRichRestoreSelection(state);
  var cmd = tag === "b" ? "bold"
    : tag === "i" ? "italic"
      : tag === "u" ? "underline"
        : tag === "sup" ? "superscript"
          : tag === "sub" ? "subscript" : "";
  var ok = false;
  if (cmd) {
    try { document.execCommand("styleWithCSS", false, false); } catch (e) { /* best-effort */ }
    try { ok = document.execCommand(cmd, false, null); } catch (e2) { ok = false; }
  }
  if (!ok) {
    var sel = window.getSelection ? window.getSelection() : null;
    if (!sel || sel.rangeCount === 0) {
      fScenarioRichFocusEnd(state);
      sel = window.getSelection ? window.getSelection() : null;
    }
    if (sel && sel.rangeCount) {
      var r = sel.getRangeAt(0);
      if (r.collapsed) {
        var empty = document.createElement(tag);
        r.insertNode(empty);
        r.setStart(empty, 0);
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
      } else {
        var node = r.commonAncestorContainer;
        if (node && node.nodeType === 3) node = node.parentNode;
        var existing = null;
        while (node && node !== preview) {
          if (node.nodeName && node.nodeName.toLowerCase() === tag) {
            existing = node;
            break;
          }
          node = node.parentNode;
        }
        if (existing) {
          var parent = existing.parentNode;
          while (existing.firstChild) parent.insertBefore(existing.firstChild, existing);
          parent.removeChild(existing);
        } else {
          try {
            var wrapper = document.createElement(tag);
            wrapper.appendChild(r.extractContents());
            r.insertNode(wrapper);
            r.selectNodeContents(wrapper);
            sel.removeAllRanges();
            sel.addRange(r);
          } catch (e3) { /* range crosses blocks */ }
        }
      }
    }
  }
  fScenarioRichSaveSelection(state);
  fScenarioNoteEditorSyncActive(state, true);
}
function fScenarioRichBlockTargets(state, create) {
  var preview = state && state.surfaces ? state.surfaces.preview : null;
  if (!preview) return [];
  if (!fScenarioRichRestoreSelection(state)) fScenarioRichFocusEnd(state);
  var sel = window.getSelection ? window.getSelection() : null;
  if (!sel || sel.rangeCount === 0) return [];
  var range = sel.getRangeAt(0);
  if (!preview.contains(range.commonAncestorContainer)) return [];
  var selector = "p,div,li,blockquote,td,th";
  var blocks = [];
  function addBlock(el) {
    if (!el || !preview.contains(el)) return;
    if (el.closest && el.closest("[data-note-include]")) return;
    if (blocks.indexOf(el) < 0) blocks.push(el);
  }
  if (range.collapsed) {
    var node = range.startContainer;
    if (node && node.nodeType === 3) node = node.parentNode;
    var block = node && node.closest ? node.closest(selector) : null;
    if (block) {
      addBlock(block);
    } else if (create) {
      var div = document.createElement("div");
      div.appendChild(document.createElement("br"));
      range.insertNode(div);
      range.setStart(div, 0);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
      addBlock(div);
    }
  } else {
    var nodes = preview.querySelectorAll ? preview.querySelectorAll(selector) : [];
    for (var i = 0; i < nodes.length; i++) {
      try {
        if (range.intersectsNode(nodes[i])) addBlock(nodes[i]);
      } catch (e) {
        if (nodes[i].contains(range.commonAncestorContainer)) addBlock(nodes[i]);
      }
    }
    if (!blocks.length && create) {
      var wrap = document.createElement("div");
      try {
        wrap.appendChild(range.extractContents());
        range.insertNode(wrap);
        range.selectNodeContents(wrap);
        sel.removeAllRanges();
        sel.addRange(range);
        addBlock(wrap);
      } catch (e2) { /* range crosses blocks */ }
    }
  }
  var result = [];
  for (var j = 0; j < blocks.length; j++) {
    var hasChild = false;
    for (var k = 0; k < blocks.length; k++) {
      if (j !== k && blocks[j].contains(blocks[k])) { hasChild = true; break; }
    }
    if (!hasChild) result.push(blocks[j]);
  }
  return result;
}
function fScenarioRichSetBlockFontSize(state, px) {
  var allowed = [14, 18, 22, 26];
  if (allowed.indexOf(px) < 0) return false;
  var targets = fScenarioRichBlockTargets(state, true);
  if (!targets.length) return false;
  for (var i = 0; i < targets.length; i++) {
    for (var j = 0; j < allowed.length; j++) {
      targets[i].classList.remove("note-fs-" + allowed[j]);
    }
    targets[i].classList.add("note-fs-" + px);
  }
  fScenarioRichSaveSelection(state);
  fScenarioNoteEditorSyncActive(state, true);
  return true;
}
function fScenarioRichClearAlign(el) {
  if (!el || !el.classList) return;
  el.classList.remove("note-align-left");
  el.classList.remove("note-align-center");
  el.classList.remove("note-align-right");
}
function fScenarioRichAlignTargets(state) {
  var preview = state && state.surfaces ? state.surfaces.preview : null;
  var blocks = fScenarioRichBlockTargets(state, true);
  var targets = [];
  for (var i = 0; i < blocks.length; i++) {
    var target = blocks[i];
    // A list item cannot carry alignment independently: align its list.
    if (target && target.nodeName === "LI" && target.closest) {
      var list = target.closest("ul,ol");
      if (list && preview && preview.contains(list)) target = list;
    }
    if (targets.indexOf(target) < 0) targets.push(target);
  }
  return targets;
}
function fScenarioRichAlignBlocks(state, align) {
  if (align !== "left" && align !== "center" && align !== "right") return false;
  var targets = fScenarioRichAlignTargets(state);
  if (!targets.length) return false;
  for (var i = 0; i < targets.length; i++) {
    var target = targets[i];
    fScenarioRichClearAlign(target);
    if (target.nodeName === "UL" || target.nodeName === "OL") {
      var items = target.querySelectorAll ? target.querySelectorAll("li") : [];
      for (var j = 0; j < items.length; j++) fScenarioRichClearAlign(items[j]);
    }
    if (align !== "left") target.classList.add("note-align-" + align);
  }
  fScenarioRichSaveSelection(state);
  fScenarioNoteEditorSyncActive(state, true);
  return true;
}
function fScenarioRichLiftLists(preview) {
  if (!preview) return;
  var lists = preview.querySelectorAll ? preview.querySelectorAll("ul,ol") : [];
  for (var i = 0; i < lists.length; i++) {
    var list = lists[i];
    var parent = list.parentNode;
    if (!parent || parent === preview) continue;
    var tag = parent.nodeName ? parent.nodeName.toLowerCase() : "";
    if (tag !== "p" && tag !== "div") continue;
    if (parent.childNodes.length !== 1) continue;
    parent.parentNode.insertBefore(list, parent);
    parent.parentNode.removeChild(parent);
  }
}
function fScenarioRichMakeList(state, tag) {
  var preview = state && state.surfaces ? state.surfaces.preview : null;
  if (!preview) return false;
  var listTag = tag === "ol" ? "ol" : "ul";
  if (!fScenarioRichRestoreSelection(state)) fScenarioRichFocusEnd(state);
  var ok = false;
  try {
    ok = document.execCommand(listTag === "ol" ? "insertOrderedList" : "insertUnorderedList", false, null);
  } catch (e) {
    ok = false;
  }
  if (ok) {
    fScenarioRichLiftLists(preview);
    fScenarioRichSaveSelection(state);
    fScenarioNoteEditorSyncActive(state, true);
    return true;
  }
  var sel = window.getSelection ? window.getSelection() : null;
  if (!sel || sel.rangeCount === 0) return false;
  var range = sel.getRangeAt(0);
  var lines = String(range.toString() || "").split(/\r?\n/).map(function (line) {
    return line.trim();
  }).filter(function (line) {
    return line !== "";
  });
  if (!lines.length) lines = ["Στοιχείο λίστας"];
  var items = lines.map(function (line) {
    return "<li>" + fScenarioEscapeNoteAttr(line) + "</li>";
  }).join("");
  fScenarioRichInsertHtml(state, "<" + listTag + ">" + items + "</" + listTag + ">");
  fScenarioRichLiftLists(preview);
  fScenarioNoteEditorSyncActive(state, true);
  return true;
}
function fScenarioRichClean(state) {
  var preview = state.surfaces.preview;
  if (!preview) return;
  var tags = ["b", "strong", "i", "em", "u", "s", "sup", "sub", "small", "big", "code", "span", "a"];
  var nodes = preview.querySelectorAll ? preview.querySelectorAll(tags.join(",")) : [];
  for (var i = nodes.length - 1; i >= 0; i--) {
    var el = nodes[i];
    if (el.closest && el.closest("[data-note-include]")) continue;
    var parent = el.parentNode;
    if (!parent) continue;
    while (el.firstChild) parent.insertBefore(el.firstChild, el);
    parent.removeChild(el);
  }
  var styled = preview.querySelectorAll ? preview.querySelectorAll(".note-fs-14,.note-fs-18,.note-fs-22,.note-fs-26,.note-align-left,.note-align-center,.note-align-right") : [];
  for (var s = 0; s < styled.length; s++) {
    styled[s].classList.remove("note-fs-14");
    styled[s].classList.remove("note-fs-18");
    styled[s].classList.remove("note-fs-22");
    styled[s].classList.remove("note-fs-26");
    fScenarioRichClearAlign(styled[s]);
  }
  fScenarioNoteEditorSyncActive(state, true);
  fScenarioRichFocusEnd(state);
}
function fScenarioRichPaste(state, ev) {
  if (!ev || !ev.clipboardData) return;
  ev.preventDefault();
  var html = "";
  var text = "";
  try {
    html = ev.clipboardData.getData("text/html") || "";
    text = ev.clipboardData.getData("text/plain") || "";
  } catch (e) { /* clipboard best-effort */ }
  var safe = html && window.MuLERMoCNote && MuLERMoCNote.sanitizeHtml
    ? MuLERMoCNote.sanitizeHtml(html)
    : null;
  if (safe) {
    fScenarioRichInsertHtml(state, safe);
  } else if (text) {
    var escaped = fScenarioEscapeNoteAttr(text).replace(/\r\n/g, "\n").replace(/\n/g, "<br>");
    fScenarioRichInsertHtml(state, escaped);
  }
}
function fScenarioNoteEditorPaint(state) {
  if (!state || !state.surfaces) return;
  state.surfaces.preview.hidden = state.richView !== "wysiwyg";
  state.surfaces.source.hidden = state.richView !== "source";
  if (state.sourceBtn) {
    var sourceView = state.richView === "source";
    var sourceIcon = window.MuLERIcons && (sourceView ? window.MuLERIcons.code : window.MuLERIcons.itemDetails);
    if (sourceIcon) state.sourceBtn.innerHTML = sourceIcon;
    else state.sourceBtn.textContent = sourceView ? "HTML" : "WYSIWYG";
    state.sourceBtn.classList.toggle("active", sourceView);
    state.sourceBtn.setAttribute("aria-pressed", sourceView ? "true" : "false");
    state.sourceBtn.setAttribute("data-tooltip", sourceView ? ((typeof fMulerT === "function") ? fMulerT("backToVisual") : "Επιστροφή στην οπτική επεξεργασία") : ((typeof fMulerT === "function") ? fMulerT("editHtmlSource") : "Επεξεργασία HTML πηγής"));
    state.sourceBtn.setAttribute("aria-label", sourceView ? ((typeof fMulerT === "function") ? fMulerT("backToVisual") : "Επιστροφή στην οπτική επεξεργασία") : ((typeof fMulerT === "function") ? fMulerT("editHtmlSource") : "Επεξεργασία HTML πηγής"));
  }
  if (state.contentBar && state.contentBar.paint) state.contentBar.paint();
}
function fScenarioNoteEditorSetRichView(state, view) {
  if (!state) return;
  var next = view === "source" ? "source" : "wysiwyg";
  if (state.richView === next) {
    fScenarioNoteEditorPaint(state);
    return;
  }
  if (next === "source") {
    if (state.richView === "wysiwyg" && state.dirty) fScenarioNoteEditorSyncActive(state, false);
    state.surfaces.source.value = state.draft.noteFormat === "html"
      ? state.draft.note
      : fScenarioNoteTextToHtml(state.draft.note);
    state.richView = "source";
    fScenarioCheckNoteTags(state.surfaces.source);
    fScenarioNoteEditorPaint(state);
    try { state.surfaces.source.focus(); } catch (e) { /* focus best-effort */ }
    return;
  }
  if (!state.sourceEdited && state.draft.noteFormat !== "html") {
    state.richView = "wysiwyg";
    if (!fScenarioNoteEditorRenderPreview(state)) {
      state.richView = "source";
      fScenarioToast("Η πλούσια προεπισκόπηση δεν είναι διαθέσιμη· παραμείνατε στην προβολή HTML.");
      fScenarioNoteEditorPaint(state);
      return;
    }
    fScenarioNoteEditorPaint(state);
    fScenarioRichFocusEnd(state);
    return;
  }
  var raw = state.surfaces.source.value || "";
  var safe = window.MuLERMoCNote && MuLERMoCNote.sanitizeHtml
    ? MuLERMoCNote.sanitizeHtml(raw)
    : null;
  if (safe === null) {
    fScenarioToast("Η ασφαλής μορφοποίηση δεν είναι διαθέσιμη· η προεπισκόπηση δεν άλλαξε.");
    return;
  }
  state.draft.note = safe;
  state.draft.noteFormat = "html";
  state.richView = "wysiwyg";
  if (!fScenarioNoteEditorRenderPreview(state)) {
    state.richView = "source";
    fScenarioToast("Η πλούσια προεπισκόπηση δεν είναι διαθέσιμη· παραμείνατε στην προβολή HTML.");
    fScenarioNoteEditorPaint(state);
    return;
  }
  fScenarioNoteEditorPaint(state);
  fScenarioRichFocusEnd(state);
}
function fScenarioNoteContextFromModal(state, opts) {
  opts = opts || {};
  var ctx = {
    isRich: function () { return state.richView === "wysiwyg"; },
    format: function () { return "html"; },
    setFormat: function () { return "html"; },
    ensureHtml: function () {
      if (state.draft.noteFormat !== "html") fScenarioNoteEditorSyncActive(state, true);
    },
    wrap: function (tag) {
      ctx.ensureHtml();
      if (ctx.isRich()) {
        fScenarioRichWrap(state, tag);
      } else {
        fScenarioWrapNoteSelection(state.surfaces.source, {}, "<" + tag + ">", "</" + tag + ">");
        fScenarioNoteEditorSyncActive(state, true);
      }
      if (opts.onChange) opts.onChange();
    },
    list: function (tag) {
      ctx.ensureHtml();
      if (ctx.isRich()) {
        fScenarioRichMakeList(state, tag);
      } else {
        fScenarioMakeNoteList(state.surfaces.source, {}, tag);
        fScenarioNoteEditorSyncActive(state, true);
      }
      if (opts.onChange) opts.onChange();
    },
    fontSize: function (px) {
      if (!ctx.isRich()) return false;
      ctx.ensureHtml();
      fScenarioRichSetBlockFontSize(state, px);
      if (opts.onChange) opts.onChange();
      return true;
    },
    align: function (align) {
      if (!ctx.isRich()) return false;
      ctx.ensureHtml();
      fScenarioRichAlignBlocks(state, align);
      if (opts.onChange) opts.onChange();
      return true;
    },
    clean: function () {
      ctx.ensureHtml();
      if (ctx.isRich()) {
        fScenarioRichClean(state);
      } else {
        fScenarioCleanNote(state.surfaces.source, {});
        fScenarioNoteEditorSyncActive(state, true);
      }
      if (opts.onChange) opts.onChange();
    },
    insertHtml: function (html, insOpts) {
      ctx.ensureHtml();
      if (ctx.isRich()) {
        fScenarioRichInsertHtml(state, html, insOpts);
      } else {
        fScenarioInsertNoteSnippet(state.surfaces.source, {}, html);
        fScenarioNoteEditorSyncActive(state, true);
      }
      if (opts.onChange) opts.onChange();
    },
    focus: function () {
      var surface = state.richView === "source" ? state.surfaces.source : state.surfaces.preview;
      try { surface.focus(); } catch (e) { /* focus best-effort */ }
    },
    checkTags: function () {
      if (ctx.isRich()) return;
      fScenarioCheckNoteTags(state.surfaces.source);
    },
    notify: function () {
      if (opts.onChange) opts.onChange();
    },
    afterInsert: function () {
      fScenarioNoteEditorSyncActive(state, true);
      if (opts.onChange) opts.onChange();
    },
    isActive: function () {
      return fScenarioNoteEditorState === state && fScenarioNoteEditorIsOpen();
    }
  };
  return ctx;
}
function fScenarioNoteEditorApply() {
  var state = fScenarioNoteEditorState;
  if (!state) return;
  var legacyUntouched = state.draft.noteFormat !== "html" && !state.dirty && !state.sourceEdited;
  if (legacyUntouched) {
    state.st.note = state.snapshot.note;
    state.st.noteFormat = state.snapshot.noteFormat;
  } else {
    if (state.richView === "source") {
      state.draft.note = state.surfaces.source.value || "";
    } else {
      state.draft.note = window.MuLERMoCNote && MuLERMoCNote.serializeEditable
        ? MuLERMoCNote.serializeEditable(state.surfaces.preview)
        : state.surfaces.preview.innerHTML;
    }
    var safe = window.MuLERMoCNote && MuLERMoCNote.sanitizeHtml
      ? MuLERMoCNote.sanitizeHtml(state.draft.note)
      : null;
    if (safe === null) {
      fScenarioToast("Η ασφαλής μορφοποίηση δεν είναι διαθέσιμη· η εφαρμογή ακυρώθηκε.");
      return;
    }
    state.st.note = safe;
    state.st.noteFormat = "html";
  }
  if (state.inlineEditor && state.inlineEditor.refresh) state.inlineEditor.refresh();
  if (state.paintFormat) state.paintFormat();
  state.dirty = false;
  fScenarioNoteEditorClose();
}
function fScenarioNoteEditorRequestClose(force) {
  var state = fScenarioNoteEditorState;
  if (!state) {
    fScenarioNoteEditorClose();
    return;
  }
  if (!force) {
    var changed = false;
    if (state.dirty || state.sourceEdited) {
      fScenarioNoteEditorSyncActive(state, false);
      changed = state.draft.note !== state.snapshot.note ||
        state.draft.noteFormat !== state.snapshot.noteFormat;
    }
    if (changed) {
      var ok = window.confirm(typeof fMulerTByGr === "function" ? fMulerTByGr("Υπάρχουν μη αποθηκευμένες αλλαγές. Να απορριφθούν;") : "Υπάρχουν μη αποθηκευμένες αλλαγές. Να απορριφθούν;");
      if (!ok) return;
    }
  }
  state.dirty = false;
  fScenarioNoteEditorClose();
}
function fScenarioNoteEditorBuild() {
  if (fScenarioNoteEditorEl) return fScenarioNoteEditorEl;
  var d = document.createElement("dialog");
  d.id = "scNoteEditor";
  d.className = "scNoteEditor";
  d.setAttribute("aria-labelledby", "scNoteEditorTitle");
  d.setAttribute("aria-modal", "true");
  var head = document.createElement("div");
  head.className = "scNoteEditorHead";
  var title = document.createElement("h2");
  title.id = "scNoteEditorTitle";
  title.className = "scNoteEditorTitle";
  var close = document.createElement("button");
  close.type = "button";
  close.className = "scNoteEditorClose";
  close.setAttribute("data-tooltip", ((typeof fMulerT === "function") ? fMulerT("exitBigEditor") : "Έξοδος από τον μεγάλο επεξεργαστή"));
  close.setAttribute("aria-label", ((typeof fMulerT === "function") ? fMulerT("exitBigEditor") : "Έξοδος από τον μεγάλο επεξεργαστή"));
  if (window.MuLERIcons && window.MuLERIcons.fullScreenExit) close.innerHTML = window.MuLERIcons.fullScreenExit;
  else close.textContent = "✕";
  close.onclick = function (ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    fScenarioNoteEditorRequestClose(false);
  };
  head.appendChild(title);
  head.appendChild(close);
  var tools = document.createElement("div");
  tools.className = "scNoteEditorToolbar";
  var body = document.createElement("div");
  body.className = "scNoteEditorBody";
  var preview = document.createElement("div");
  preview.className = "scNoteEditorPreview";
  preview.setAttribute("role", "textbox");
  preview.setAttribute("aria-multiline", "true");
  preview.setAttribute("aria-label", ((typeof fMulerT === "function") ? fMulerT("richText") : "Πλούσιο κείμενο"));
  preview.setAttribute("data-placeholder", ((typeof fMulerT === "function") ? fMulerT("notePlaceholder") : "Γράψτε το κείμενο του βήματος…"));
  var source = document.createElement("textarea");
  source.className = "scNoteEditorSource";
  source.placeholder = ((typeof fMulerT === "function") ? fMulerT("htmlSource") : "HTML πηγής");
  source.spellcheck = false;
  body.appendChild(preview);
  body.appendChild(source);
  var footer = document.createElement("div");
  footer.className = "scNoteEditorFooter";
  var cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "scNoteEditorBtn";
  cancel.textContent = ((typeof fMulerT === "function") ? fMulerT("cancel") : "Άκυρο");
  cancel.onclick = function (ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    fScenarioNoteEditorRequestClose(false);
  };
  var apply = document.createElement("button");
  apply.type = "button";
  apply.className = "scNoteEditorBtn scNoteEditorApply";
  apply.textContent = ((typeof fMulerT === "function") ? fMulerT("applyBtn") : "Εφαρμογή");
  apply.onclick = function (ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    fScenarioNoteEditorApply();
  };
  footer.appendChild(cancel);
  footer.appendChild(apply);
  d.appendChild(head);
  d.appendChild(tools);
  d.appendChild(body);
  d.appendChild(footer);
  d.addEventListener("cancel", function (ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    fScenarioNoteEditorRequestClose(false);
  });
  d.addEventListener("close", function () {
    fScenarioNoteEditorRestoreFocus();
  });
  ["keyup", "mouseup", "focus", "blur"].forEach(function (name) {
    preview.addEventListener(name, function () {
      if (fScenarioNoteEditorState) fScenarioRichSaveSelection(fScenarioNoteEditorState);
    });
  });
  document.body.appendChild(d);
  fScenarioNoteEditorEl = d;
  return d;
}
function fScenarioOpenNoteEditor(st, inlineEditor, paintFormat, expandBtn) {
  if (!st || !inlineEditor) return;
  var d = fScenarioNoteEditorBuild();
  var preview = d.querySelector(".scNoteEditorPreview");
  var source = d.querySelector(".scNoteEditorSource");
  var tools = d.querySelector(".scNoteEditorToolbar");
  var title = d.querySelector(".scNoteEditorTitle");
  if (title) title.textContent = ((typeof fMulerPre === "function") ? fMulerPre("Κείμενο βήματος ", "Step text ", (st.n || "") + (st.title ? " — " + st.title : "")) : ("Κείμενο βήματος " + (st.n || "") + (st.title ? " — " + st.title : "")));
  tools.innerHTML = "";
  var snapshot = {
    note: String(st.note || ""),
    noteFormat: st.noteFormat === "html" ? "html" : "text"
  };
  var state = {
    st: st,
    inlineEditor: inlineEditor,
    paintFormat: paintFormat,
    expandBtn: expandBtn || null,
    draft: { note: snapshot.note, noteFormat: snapshot.noteFormat },
    snapshot: snapshot,
    dirty: false,
    sourceEdited: false,
    richView: "wysiwyg",
    surfaces: { preview: preview, source: source },
    suppress: false,
    richRange: null,
    ctx: null,
    contentBar: null,
    sourceBtn: null
  };
  fScenarioNoteEditorState = state;
  var sourceBtn = document.createElement("button");
  sourceBtn.type = "button";
  sourceBtn.className = "scNoteBtn scNoteSourceBtn";
  sourceBtn.innerHTML = (window.MuLERIcons && window.MuLERIcons.code) || "HTML";
  sourceBtn.onclick = function (ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    fScenarioNoteEditorSetRichView(state, state.richView === "source" ? "wysiwyg" : "source");
  };
  tools.appendChild(sourceBtn);
  var contentBar = document.createElement("div");
  contentBar.className = "scNoteToolbar";
  tools.appendChild(contentBar);
  state.sourceBtn = sourceBtn;
  state.ctx = fScenarioNoteContextFromModal(state, {
    onChange: function () { fScenarioNoteEditorPaint(state); }
  });
  state.contentBar = fScenarioNoteContentBar(state.ctx, {
    bar: contentBar,
    showFormat: false,
    preserveFocus: true
  });
  source.value = state.draft.noteFormat === "html"
    ? state.draft.note
    : fScenarioNoteTextToHtml(state.draft.note);
  source.oninput = function () {
    if (state.suppress) return;
    state.sourceEdited = true;
    state.draft.note = source.value;
    state.draft.noteFormat = "html";
    state.dirty = true;
    fScenarioCheckNoteTags(source);
    fScenarioNoteEditorPaint(state);
  };
  preview.oninput = function () {
    if (state.suppress) return;
    fScenarioNoteEditorSyncActive(state, true);
    fScenarioNoteEditorPaint(state);
  };
  preview.addEventListener("paste", function (ev) {
    if (state.suppress) return;
    fScenarioRichPaste(state, ev);
    fScenarioNoteEditorPaint(state);
  });
  if (!fScenarioNoteEditorRenderPreview(state)) {
    state.richView = "source";
    source.value = state.draft.noteFormat === "html"
      ? state.draft.note
      : fScenarioNoteTextToHtml(state.draft.note);
    fScenarioToast("Η πλούσια προεπισκόπηση δεν είναι διαθέσιμη· χρησιμοποιήστε την προβολή HTML.");
  }
  fScenarioNoteEditorPaint(state);
  if (typeof d.showModal === "function") {
    try { d.showModal(); } catch (e) { d.setAttribute("open", ""); }
  } else {
    d.setAttribute("open", "");
  }
  if (state.richView === "source") {
    try { source.focus(); } catch (e3) { /* focus best-effort */ }
  } else {
    fScenarioRichFocusEnd(state);
  }
}
// Duplicate a step: deep-clone, insert right after, title gains
// " (αντίγραφο)". No schema change; renumber keeps n gap-free.
function fScenarioDuplicateStep(scenId, idx) {
  var s = (scenId && fScenarioGet(scenId)) || fScenarioActive();
  if (!s || !s.steps || idx < 0 || idx >= s.steps.length) return;
  var src = s.steps[idx];
  var copy;
  try {
    copy = JSON.parse(JSON.stringify(src));
  } catch (e) {
    return;
  }
  copy.title = (src.title || "step") + " " + ((typeof fMulerT === "function") ? fMulerT("stepCopy") : "(αντίγραφο)");
  s.steps.splice(idx + 1, 0, copy);
  fScenarioRenumber(scenId);
  fScenarioToast("Duplicated step " + src.n + " as step " + (idx + 2) + ".");
}

// The text remains the heading's accessible name, even after a successful
// image load. While loading or on error it is also the visible fallback.
// Every callback owns only these nodes; detached/previous-step callbacks do
// nothing and cannot hide a later step title or the restored app title.
function fScenarioRenderTitleLogo(host, presetKey, title, onLayout) {
  var key = fScenarioValidTitleLogo(presetKey);
  if (!host || !key) return;
  var preset = SCENARIO_TITLE_LOGOS[key];
  host.textContent = "";
  host.classList.add("scStepHeadingVisual");
  host.classList.remove("is-loaded");
  var img = document.createElement("img");
  img.className = "scStepHeadingImage";
  img.alt = "";
  img.setAttribute("aria-hidden", "true");
  img.width = 88;
  img.height = 88;
  img.hidden = true;
  var fallback = document.createElement("span");
  fallback.className = "scStepHeadingFallback";
  fallback.textContent = title || preset.title;
  function current() {
    return img.parentNode === host && document.documentElement.contains(host);
  }
  img.onload = function () {
    if (!current()) return;
    img.hidden = false;
    host.classList.add("is-loaded");
    if (onLayout) onLayout();
  };
  img.onerror = function () {
    if (!current()) return;
    img.hidden = true;
    host.classList.remove("is-loaded");
    if (onLayout) onLayout();
  };
  host.appendChild(img);
  host.appendChild(fallback);
  img.src = preset.src;
}

function fScenarioFillStepPanel(step) {
  var h1 = document.getElementById("pageTitle");
  var p = document.getElementById("scStepText");
  if (!h1 || !p) return;
  var appTitle = MuLERMoCScenario.appTitle || h1.textContent || "";
  h1.classList.remove("scStepHeadingHasLogo");
  if (MuLERMoCScenario.present && step && step.n && showTextOn(step)) {
    var logo = fScenarioValidTitleLogo(step.titleLogo);
    if (step.title || logo) {
      h1.textContent = "";
      if (fScenarioPresent().showStepNumbers !== false) {
        var numSpan = document.createElement("span");
        numSpan.className = "scStepNumberTitle";
        numSpan.textContent = step.n + ".";
        h1.appendChild(numSpan);
      }
      if (logo) {
        h1.classList.add("scStepHeadingHasLogo");
        var visual = document.createElement("span");
        h1.appendChild(visual);
        fScenarioRenderTitleLogo(visual, logo, step.title, function () {
          if (!MuLERMoCScenario.present || visual.parentNode !== h1) return;
          try { if (typeof fResizeViewers === "function") fResizeViewers(); } catch (eLogoSize) { /* resize best-effort */ }
          try { fScenarioSyncStepTextLayout(); } catch (eLogoText) { /* text layout best-effort */ }
        });
      } else if (fScenarioPresent().showStepNumbers !== false) {
        h1.appendChild(document.createTextNode(" " + step.title));
      } else {
        h1.textContent = step.title;
      }
    } else {
      h1.textContent = appTitle;
    }
    if (showNoteOn(step)) {
      fScenarioRenderNote(p, step.note, step.noteFormat);
      if (window.NameleculeGameChoicePresentation) {
        window.NameleculeGameChoicePresentation.renderLessonNote(p, step);
      }
    } else {
      p.textContent = "";
      try { p.classList.remove("note-html"); p.classList.remove("mu-note"); } catch (eNoNote) { /* no classList */ }
    }
    fScenarioApplyStepFontSize(step);
  } else {
    // Authoring/main app has no page title: the MolWave header is the h1.
    // #pageTitle exists only as the Present step-title target.
    h1.textContent = "";
    p.textContent = "";
    try { p.classList.remove("note-html"); p.classList.remove("mu-note"); } catch (eCls) { /* no classList */ }
    fScenarioApplyStepFontSize(null);
  }
}

// Naming-chrome authority, shared by step entry (fScenarioChrome) and every
// later rebuild: fShowNameAnalysis() recreates #nameSettingsBtnDiv/
// #nameSettingsPanel + voice buttons without the presentation hides
// (free-browse selection, 2D/chain/ether control switches), so the current
// present step's show.* is re-asserted after any rebuild via
// fScenarioOnPresentBrowse() and the molview rebuild hook. Display-only:
// never mutates step data, nameSettingsFlag, or stored show.* (Export-safe).
// Outside presentation it actively clears any leaked lock/explain hide.
function fScenarioApplyNamingChrome(show) {
  var present = MuLERMoCScenario.present;
  if (!present) {
    fScenarioApplyNameRestrictions(null);
    fScenarioApplyChainNavigation(null);
    fScenarioApplyNumberingDirection();
    fScenarioHide("analysisCol", false);
    // Full interactivity outside presentation: a locked present step must
    // never leak its lock (or its hidden explain line) into authoring —
    // the container node survives box rebuilds, so clear both actively.
    // Nothing outside presentation ever sets them; fExplainNameComp owns
    // the line's content independently.
    try {
      var _nc0 = document.getElementById("nameAnalysisContainer");
      if (_nc0 && _nc0.classList) _nc0.classList.remove("locked");
    } catch (e) {
      /* naming DOM unavailable */
    }
    // Clear a leaked hide, but honor fix 3: zero visible boxes keeps the
    // line hidden — unless the overview table is on with boxes to tabulate
    // (all-hidden rows stay visible with dashed chips; a single hint
    // pointing at dashes is still dead). Runs after the render-path toggle
    // on every authoring rebuild, same verdict.
    var _authNoVis = false;
    var _authNoBox = true;
    try {
      _authNoVis = document.querySelectorAll(".nameCompContainer .nameCompBox:not(.comp-hidden):not(.comp-gone)").length === 0;
      _authNoBox = document.querySelectorAll(".nameCompContainer .nameCompBox").length === 0;
    } catch (e) {
      /* DOM unavailable */
    }
    var _authTableOn = (typeof window !== "undefined" && !!window.nameExplainAll);
    fScenarioHide("nameAnalysisExplain", _authNoVis && (!_authTableOn || _authNoBox));
    return;
  }
  try {
    var _pst = fScenarioPresent();
    var _st = _pst && _pst.steps ? _pst.steps[_pst.index] : null;
    if (!_st) return;
    show = show || _st.show || {};
    fScenarioApplyNameRestrictions(_st);
    // A hidden name panel leaves no column unless this step has a rule.
    // Match the effective rule predicate used by step entry, including
    // component/alkoxy references that do not require show.rule.
    var ruleOn = !!show.rule || fScenarioShowComponentRule(_st.nameAnalysisMode) ||
      fScenarioShowAlkoxyRule();
    // Standalone chain controls keep the step's requested references. Also
    // honor a supported component selected live; legacy layouts are unchanged.
    var liveRuleOn = ruleOn || fScenarioShowComponentRule(
      typeof nameAnalysisMode === "string" ? nameAnalysisMode : "none");
    if (show.chainNavigation === true && !liveRuleOn) fScenarioHide("ruleTheoryContainer", true);
    fScenarioHide("analysisCol", show.naming === false && !ruleOn);
    // naming panel + settings + audio
    fScenarioHide("nameAnalysisContainer", present && show.naming === false);
    // Keep an independently requested rule visible when naming is hidden.
    // The rule-aware column decision above owns the whole analysis column.
    // locked name interaction: boxes ignore mouse clicks in presentation
    // (CSS .locked); the stored highlight + explanation still replay via
    // fScenarioClickNameBox. Hide the explain line only when locked with no
    // stored highlight (the click-hint would be dead); otherwise keep it.
    var locked = !!(present && show.nameClick === false);
    try {
      var _nc = document.getElementById("nameAnalysisContainer");
      if (_nc) _nc.classList.toggle("locked", locked);
    } catch (e) {
      /* naming DOM unavailable */
    }
    var _lockHasHl = !!(_st && _st.nameAnalysisMode &&
      fScenarioNormMode(_st.nameAnalysisMode) !== "none" && _st.selectedMol);
    // Fix 3: zero visible components hides the line even when the lock
    // logic above would keep it (a hint pointing at dashes is dead) —
    // unless the overview table is on with boxes to tabulate (all-hidden
    // rows stay visible with dashed chips). Lock/menu-only hides below
    // still win.
    var _visBoxCount = 0;
    var _allBoxCount = 0;
    try {
      _visBoxCount = document.querySelectorAll(
        ".nameCompContainer .nameCompBox:not(.comp-hidden):not(.comp-gone)",
      ).length;
      _allBoxCount = document.querySelectorAll(
        ".nameCompContainer .nameCompBox",
      ).length;
    } catch (e) {
      /* DOM unavailable */
    }
    var _presTableOn = (typeof window !== "undefined" && !!window.nameExplainAll);
    fScenarioHide(
      "nameAnalysisExplain",
      (locked && !_lockHasHl) || (_visBoxCount === 0 && (!_presTableOn || _allBoxCount === 0)),
    );
    // Menu-only steps show the hint only after a free-browse selection has
    // actually rendered name boxes (no molecule means no clickable target).
    try {
      if (present && (!_st || !_st.selectedMol)) {
        if (locked) {
          fScenarioHide("nameAnalysisExplain", true);
        } else if (show && show.naming !== false && _visBoxCount > 0) {
          fScenarioHide("nameAnalysisExplain", false);
        }
      }
    } catch (e) {
      /* steps unavailable */
    }
    var ns = !(present && show.nameSettings !== true);
    fScenarioHide("nameSettingsBtnDiv", present && !ns);
    var panel = document.getElementById("nameSettingsPanel");
    if (panel && present && !ns) panel.classList.remove("open");
    fScenarioApplyChainNavigation(show);
    fScenarioApplyNumberingDirection();
    // The panel sits above the name boxes: re-pin the floating Explain sheet
    // when chrome mutates it (no-op unless expanded; covers the 0.25s close).
    try { if (typeof fNameExpandRepinDelayed === "function") fNameExpandRepinDelayed(); } catch (eExp) { /* best-effort */ }
    // voice buttons: visible with audio on, or with the naming controls
    var audioOn = !(present && show.audio !== true && show.nameSettings !== true);
    ["narrateAnalysisToggle", "readNameBtn"].forEach(function (id) {
      fScenarioHide(id, !audioOn);
    });
  } catch (e) {
    /* naming DOM unavailable */
  }
}

function fScenarioChrome(show) {
  show = show || {};
  var present = MuLERMoCScenario.present;
  // viewers: hidden viewer is not rendered (mirrors fToggleViewer2D/3D scope)
  var show2D = !show.viewers || show.viewers["2D"] !== false;
  var show3D = !show.viewers || show.viewers["3D"] !== false;
  // Hide the whole presentation shell when neither viewer is requested;
  // the authoring settings remain available outside presentation.
  fScenarioHide("viewerCol", present && !show2D && !show3D);
  ["jsmeNomeclatureDIV", "jsmeNomeclatureSVG"].forEach(function (id) {
    fScenarioHide(id, !show2D);
  });
  fScenarioHide("nomeclature3D", !show3D);
  // A hidden 3D viewer keeps no model (mirrors fToggleViewer3D scope); hiding
  // 2D must not clear the 3D model.
  if (!show3D && typeof Jmol !== "undefined") {
    try {
      fJSmolScript(jmolAppletNomeclature, "zap");
    } catch (e) {
      /* 3D unavailable */
    }
  }
  try {
    if (typeof fSyncViewerSplit === "function") fSyncViewerSplit();
  } catch (eSplit) {
    /* separator best-effort */
  }
  // overlay tools + save buttons (the clusters go through the class-aware
  // helper: a stale `hide` class from a no-viewer exit would otherwise
  // survive the inline-display restore and keep a checked cluster invisible)
  var c2 = show.controls && show.controls["2D"] === true && show2D;
  var c3 = show.controls && show.controls["3D"] === true && show3D;
  fScenarioShowBar("view2DTools", show2D && !(present && !c2));
  fScenarioShowBar("view3DTools", show3D && !(present && !c3));
  // Save-image buttons ride their control bar: the per-step "2D/3D ρυθμίσεις"
  // checkbox (`show.controls`) is the only authoring UI, so a checked bar must
  // also surface its save button. Legacy `show.save` stays an independent OR
  // trigger. Class-aware like the bars above (a stale `hide` class from a
  // no-viewer exit would otherwise defeat the inline-display restore).
  var save2On = !!c2 || (show.save && show.save["2D"] === true && show2D);
  var save3On = !!c3 || (show.save && show.save["3D"] === true && show3D);
  fScenarioShowBar("save2DBtn", !(present && !save2On));
  fScenarioShowBar("save3DBtn", !(present && !save3On));
  // title-bar chrome: always hidden in presentation
  fScenarioHide("viewerVisBtns", present);
  fScenarioHide("viewerSettingsBtnDiv", present);
  fScenarioHide("viewerSettingsPanel", present);
  // menu column: hidden wholesale in presentation, unless this step carries
  // a menu subset to browse (flex row recenters the rest when hidden)
  var _ps = fScenarioPresent();
  var _menuStep = _ps.steps[_ps.index];
  var _menuOn = present && _menuStep && _menuStep.show && _menuStep.show.menu === true;
  fScenarioHide("menuCol", present && !_menuOn);
  // viewer column: hide wholesale in presentation when both viewers are off
  // (flex row recenters the rest, same as menuCol above).
  fScenarioHide("viewerCol", present && !show2D && !show3D);
  // single column: any lone visible column gets the shared Present max
  // (900px) and centers; multi-column steps keep base widths. Wide-viewer
  // is the viewer-only alias.
  try {
    var _ruleColumnOn = !!(show && show.rule) ||
      fScenarioShowComponentRule(_menuStep && _menuStep.nameAnalysisMode) ||
      fScenarioShowAlkoxyRule();
    var _analysisOn = !(show && show.naming === false) || _ruleColumnOn;
    var _viewerOn = !!(show2D || show3D);
    var _nvis = 0;
    if (_menuOn) _nvis++;
    if (_viewerOn) _nvis++;
    if (_analysisOn) _nvis++;
    var _single = !!present && _nvis === 1;
    var _pcw = document.getElementById("pageContainer");
    if (_pcw && _pcw.classList) {
      _pcw.classList.toggle("present-single-col", _single);
      _pcw.classList.toggle("present-single-menu", _single && !!_menuOn);
      _pcw.classList.toggle("present-single-viewer", _single && !!_viewerOn);
      _pcw.classList.toggle("present-single-analysis", _single && !!_analysisOn);
      _pcw.classList.toggle("present-wide-viewer", _single && !!_viewerOn);
    }
  } catch (eW) { /* single-col best-effort */ }
  // pick UI never appears in presentation (paint strips it on rebuilds too)
  if (present) {
    try {
      var _pt = document.getElementById("scPickToggle");
      if (_pt) _pt.classList.add("is-hidden");
      var _pb = document.querySelectorAll("#nomeclature2Menu .scPickBox, #nomeclature2Menu .scGroupBox");
      for (var _pi = 0; _pi < _pb.length; _pi++) _pb[_pi].remove();
    } catch (e) {
      /* menu unavailable */
    }
  }
  // naming panel + settings + audio (shared authority — also re-asserted
  // after every rebuild, see fScenarioApplyNamingChrome)
  fScenarioApplyNamingChrome(show);
  // per-step heading (page h1) + text div below it (title/note, plain text)
  var _txtStep = fScenarioPresent().steps[fScenarioPresent().index];
  fScenarioFillStepPanel(_txtStep);
  fScenarioHide("scStepText", !present || !showNoteOn(_txtStep));
  // The step apply fits the viewers earlier (fScenarioApplyViewerMaxHeight),
  // before this step's text card is written — so re-fit now that the card's
  // height (or its absence) is known, letting a two-viewer present step
  // reserve room for the note. offsetHeight read forces the fresh layout.
  if (present) {
    try { if (typeof fResizeViewers === "function") fResizeViewers(); } catch (eRT) { /* resize best-effort */ }
  }
  // own UI: author bar + drawer follow authoring mode; the edge tab
  // hides only in presentation (see fScenarioSyncAuthorUi)
  fScenarioSyncAuthorUi();
  var pb = document.getElementById("scenarioPlayBar");
  if (pb) pb.style.display = present ? "" : "none";
  // presentation CSS hook (self-heals on every step apply)
  fScenarioSyncPresentClass();
}

// ── authoring mode (right-edge tab) ────────────────────────────────────
// The author bar, drawer and pick UI live behind authoring mode (off by
// default, so the plain page is a clean explorer). The tab itself stays
// visible whenever not presenting; scratch (menuPick, steps) is kept when
// authoring turns off — only the UI hides and pick mode disengages.
function fScenarioSetAuthoring(on) {
  MuLERMoCScenario.authoring = !!on;
  if (on) MuLERMoCScenario.authoringOpened = true;
  if (!MuLERMoCScenario.authoring) {
    fScenarioNoteEditorClose();
    MuLERMoCScenario.menuPickMode = false;
    if (fScenarioTextPosMenu) fScenarioTextPosMenu.close(false);
    // Drawer .open/.active and its scroll are deliberately kept: the drawer
    // is hidden by CSS while the bar is away, so reopening returns to the
    // same open scenario (and Play -> Exit lands on the presented step).
    var teardown = function () {
      fScenarioPaintPickUi();
    };
    // Pinned close: slide the still-DOCKED bar out first (pinned CSS has
    // transition:none, so there is no CSS race), then unpin + hide + teardown
    // from the onDone callback while the bar is held off-screen. Keeping
    // `.open` set for the whole slide (removing it only in onDone) is what
    // avoids the old remove-then-re-add toggle that flashed close→open→close.
    if (MuLERMoCScenario.pinned) {
      if (fScenarioSlideBar(-1, function () {
        fScenarioSetPinned(false);
        fScenarioSyncAuthorUi();
        teardown();
      })) return;
      // no WAAPI / reduced motion: fall back to the original unpin-then-CSS.
      fScenarioSetPinned(false);
    }
    // Unpinned (or fallback): close the bar alone in this frame so its slide
    // animates cleanly; teardown after it lands.
    fScenarioSyncAuthorUi();
    setTimeout(teardown, 260);
    return;
  }
  fScenarioSyncAuthorUi();
  fScenarioPaintPickUi();
  fScenarioApplyPinPref();
  try { if (typeof fScenarioScheduleAuthorBarFit === "function") fScenarioScheduleAuthorBarFit(); } catch (eFit) {}
}

// ── authoring pin-dock (v48) ────────────────────────────────────────────
// Pinned: the bar leaves its fixed overlay and docks at the right edge of
// #pageContainer, spanning its full height (title zone through footer), so
// name settings stay reachable while authoring and only the container
// scrolls. Unpinned: back to a body-level fixed overlay.
// Live-only flag, never captured in step JSON. Reparenting is safe: every
// bar handler is document-delegated and all state lives in
// MuLERMoCScenario/ids. The viewer is frozen at measured pixels while
// docked so the row cannot squeeze the applets.
// ORDER MATTERS: measure first — toggling scPinned restyles the layout, and
// any read after that locks post-dock (stretched) pixels.
function fScenarioSetPinned(on) {
  if (on && fScenarioMobilePortrait()) on = false;
  var bar = document.getElementById("scenarioAuthorBar");
  var pin = document.getElementById("scPin");
  var vc = document.getElementById("viewerCol");
  var row = document.querySelector("#mainAppContainer > .mainApp3Columns");
  var host = document.getElementById("pageContainer");
  if (on) {
    if (!row || !host || !bar) {
      MuLERMoCScenario.pinned = false;
      try { document.body.classList.remove("scPinned"); } catch (eB2) { /* no body */ }
      if (pin) pin.classList.remove("active");
      if (vc) vc.style.flex = "";
      fScenarioToast("Pin unavailable here.");
      return;
    }
    // Measure while the unpinned layout is still intact.
    var w = 0;
    try { w = vc ? vc.getBoundingClientRect().width : 0; } catch (eM) { w = 0; }
    MuLERMoCScenario.pinned = true;
    if (pin) pin.classList.add("active");
    try { document.body.classList.add("scPinned"); } catch (eB) { /* no body */ }
    if (vc && w > 0) vc.style.flex = "0 0 " + Math.round(w) + "px";
    host.appendChild(bar);
    // Scroll cues + keyboard target for the new scroller state; re-check
    // after layout settles (flex + applet resizes land async).
    try { fScenarioSyncScroller(); } catch (eSync) { /* cues best-effort */ }
    try { setTimeout(function () { fScenarioSyncScroller(); }, 300); } catch (eSyncD) { /* cues best-effort */ }
    try { if (typeof fScenarioScheduleAuthorBarFit === "function") fScenarioScheduleAuthorBarFit(); } catch (eFit) {}
  } else {
    MuLERMoCScenario.pinned = false;
    if (pin) pin.classList.remove("active");
    try { document.body.classList.remove("scPinned"); } catch (eB3) { /* no body */ }
    if (vc) vc.style.flex = "";
    if (bar && bar.parentNode !== document.body) document.body.appendChild(bar);
    try {
      var _sc = document.getElementById("mainAppContainer");
      if (_sc) { _sc.classList.remove("scCanScroll"); _sc.removeAttribute("tabindex"); }
    } catch (eSync2) { /* cues best-effort */ }
    try { if (typeof fScenarioScheduleAuthorBarFit === "function") fScenarioScheduleAuthorBarFit(); } catch (eFit2) {}
  }
}

// Pinned author-bar sizing (v58.23): the docked bar is absolutely positioned
// with bottom:0 relative to its container, so without a cap it grows over the
// credits footer and its lower drawer rows become unreachable (scrolling the
// page to them hides the app). Cap it at the first of footer top / viewport
// bottom (8px gap); unpinned keeps CSS sizing (85vh under a fixed top).
// v58.40: pinned authoring also reserves a viewport-tall #authorLayout, so the
// credits footer starts at/below the viewport bottom regardless of drawer
// state. The app keeps its natural content height; the extra area is white
// space and the footer is reached by scrolling.
function fScenarioSyncPinnedAuthorHeight(pinned) {
  try {
    var author = document.getElementById("authorLayout");
    if (!author) return;
    var isPinned = (typeof pinned === "boolean")
      ? pinned
      : !!(document.body && document.body.classList && document.body.classList.contains("scPinned"));
    if (!isPinned) {
      if (author.style.minHeight) author.style.minHeight = "";
      return;
    }
    var r = null;
    try { r = author.getBoundingClientRect(); } catch (eRect) { r = null; }
    if (!r) return;
    var sy = 0;
    try {
      var _se = document.scrollingElement;
      sy = Math.max(
        (_se && _se.scrollTop) || 0,
        (document.documentElement && document.documentElement.scrollTop) || 0,
        (document.body && document.body.scrollTop) || 0,
        window.scrollY || window.pageYOffset || 0
      );
    } catch (eSy) { sy = 0; }
    var topDoc = r.top + sy;
    var vh = 0;
    // Live viewport first: the footer rule is about the actual screen edge.
    try { vh = window.innerHeight || 0; } catch (eVh) { vh = 0; }
    if (!(vh > 0)) {
      try { if (typeof fStableViewportH === "function") vh = fStableViewportH() || 0; } catch (eVh2) { vh = 0; }
    }
    if (!(vh > 0) || !isFinite(topDoc)) return;
    // +1 guard: a sub-pixel footer top inside the viewport would keep the
    // bar fitter in footer-limited mode and shave the drawer again.
    var minH = Math.max(0, Math.ceil(vh - topDoc) + 1);
    var val = minH > 0 ? (minH + "px") : "";
    if (author.style.minHeight !== val) author.style.minHeight = val;
  } catch (e) {}
}
var _scFitBarTimer = null;
function fScenarioFitAuthorBar() {
  try {
    var bar = document.getElementById("scenarioAuthorBar");
    if (!bar) return;
    var pinned = false;
    try { pinned = document.body.classList.contains("scPinned"); } catch (eP) { pinned = false; }
    // Reserve the viewport tall author area first; the footer then starts at
    // or below the viewport bottom, so the bar cap below is viewport-limited.
    fScenarioSyncPinnedAuthorHeight(pinned);
    if (!pinned) { try { bar.style.maxHeight = ""; } catch (eR) {} return; }
    var r = null;
    try { r = bar.getBoundingClientRect(); } catch (eRect) { r = null; }
    if (!r || r.height <= 0) return;
    // Document coordinates: the docked bar scrolls with the page, so
    // viewport-relative tops would change the cap on every scroll.
    var sy = 0;
    try {
      // Body-scrolled layouts report the offset on documentElement/body/
      // scrollingElement depending on quirks/mode: take the largest.
      var _se = document.scrollingElement;
      sy = Math.max(
        (_se && _se.scrollTop) || 0,
        (document.documentElement && document.documentElement.scrollTop) || 0,
        (document.body && document.body.scrollTop) || 0,
        window.scrollY || window.pageYOffset || 0
      );
    } catch (eSy) { sy = 0; }    var barTopDoc = r.top + sy;
    var limitDoc = 0;
    try { limitDoc = sy + (window.innerHeight || 0); } catch (eVp) { limitDoc = 0; }
    var gap = 8; // viewport-limited: keep breathing room under the bar
    try {
      var f = document.querySelector("footer");
      if (f) {
        var fr = f.getBoundingClientRect();
        if (fr.height > 0) {
          var footerTopDoc = fr.top + sy;
          if (footerTopDoc > 0 && footerTopDoc < limitDoc) {
            limitDoc = footerTopDoc;
            gap = 0; // footer-limited: meet the footer edge, no white sliver
          }
        }
      }
    } catch (eF) {}
    // Footer-limited: +10 so the bar's bottom border merges into the footer.
    // Viewport-limited: keep the 8px breathing gap (no overshoot).
    var h = Math.round(limitDoc - barTopDoc - gap) + (gap === 0 ? 10 : 0);
    if (!(h > 0)) h = 0;
    if (h > 0 && h < 220) h = 220; // usable floor on very short viewports
    try { bar.style.maxHeight = h + "px"; } catch (eSet) {}
    try { if (typeof fScenarioSyncScroller === "function") fScenarioSyncScroller(); } catch (eS) {}
  } catch (e) {}
}
function fScenarioScheduleAuthorBarFit() {
  try {
    if (_scFitBarTimer) clearTimeout(_scFitBarTimer);
    _scFitBarTimer = setTimeout(function () { _scFitBarTimer = null; fScenarioFitAuthorBar(); }, 60);
  } catch (e) {}
}
function fScenarioInitAuthorBarFit() {
  if (window._scAuthorBarFit) return;
  window._scAuthorBarFit = true;
  try { window.addEventListener("resize", fScenarioScheduleAuthorBarFit); } catch (eR) {}
  // Footer content can grow/shrink at runtime (credits, notices): re-fit.
  try {
    var f = document.querySelector("footer");
    if (f && typeof ResizeObserver !== "undefined") {
      new ResizeObserver(function () { fScenarioScheduleAuthorBarFit(); }).observe(f);
    }
  } catch (eRO) { /* observer unavailable */ }
  // v58.40: the pinned author min-height depends on where #authorLayout starts;
  // title wrapping and the dev-notice banner change that top without resizing
  // the footer. Re-fit when either changes height.
  try {
    if (typeof ResizeObserver !== "undefined") {
      var _roFit = new ResizeObserver(function () { fScenarioScheduleAuthorBarFit(); });
      var _titleEl = document.getElementById("pageTitle");
      var _noticeEl = document.getElementById("devNotice");
      if (_titleEl) _roFit.observe(_titleEl);
      if (_noticeEl) _roFit.observe(_noticeEl);
    }
  } catch (eRO2) { /* observer unavailable */ }
  fScenarioScheduleAuthorBarFit();
}

// Portrait phones use the bottom-sheet authoring layout, never the desktop
// pin-dock. The sheet leaves the app/menu visible above it.
function fScenarioMobilePortrait() {
  try {
    return !!(window.matchMedia && window.matchMedia("(max-width: 768px) and (orientation: portrait)").matches);
  } catch (e) { return false; }
}

// Orientation change into portrait: drop a pin that was set in landscape so
// the bottom-sheet CSS can take over. The hidden pin button reappears when
// the device returns to landscape.
(function () {
  try {
    if (!window.matchMedia) return;
    var mq = window.matchMedia("(max-width: 768px) and (orientation: portrait)");
    var onPortrait = function (e) {
      if (e && e.matches) {
        MuLERMoCScenario.pinPref = false;
        if (MuLERMoCScenario.pinned) fScenarioSetPinned(false);
      }
      fScenarioApplyMobileAuthorLayout();
      try { fScenarioSyncAuthorUi(); } catch (eS) {}
    };
    if (mq.addEventListener) mq.addEventListener("change", onPortrait);
    else if (mq.addListener) mq.addListener(onPortrait);
  } catch (e) { /* media queries unavailable */ }
})();

// Re-apply the author's remembered pin when the bar returns (authoring only;
// never in presentation). Session-scoped preference (MuLERMoCScenario.pinPref),
// set by the pin button; internal forced unpins (✕/ESC, Present entry) leave it
// untouched so close → reopen and Present → Exit restore the docked bar. Safe
// to call unconditionally: no-ops outside authoring, when unpinned, or when the
// remembered choice is off.
function fScenarioApplyPinPref() {
  if (MuLERMoCScenario.present || !MuLERMoCScenario.authoring) return;
  if (fScenarioMobilePortrait()) return;
  if (!MuLERMoCScenario.pinPref || MuLERMoCScenario.pinned) return;
  if (!document.getElementById("scenarioAuthorBar")) return;
  fScenarioSetPinned(true);
  // Dock reparents the bar and .open lands in the same task, so the CSS
  // transition never sees a clean closed→open pair (reparenting suppresses
  // it) — WAAPI drives the visible motion instead. Only bar-return paths call
  // this helper; the direct pin-button dock stays instant (no animation).
  fScenarioSlideBar(1);
}

function fScenarioReduceMotion() {
  try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; }
  catch (e) { return false; }
}

// Pinned bar slide (dir: 1 = in, -1 = out). WAAPI is imperative, so the
// reparent/same-task .open timing that defeats the CSS transition can't
// suppress it. `.open` stays the state authority (visibility + final
// transform); unsupported/no-WAAPI or reduced-motion just snaps via CSS.
// Returns true when the animation was started (callers fall back on false).
// onDone (out only) runs while the fill still holds the off-screen end pose —
// the caller flips pin/hidden state there so nothing re-appears mid-close.
function fScenarioSlideBar(dir, onDone) {
  var bar = document.getElementById("scenarioAuthorBar");
  if (!bar) return false;
  if (!window.Animation || !bar.animate || fScenarioReduceMotion()) return false;
  var kf = dir < 0
    ? [{ transform: "none" }, { transform: "translateX(100%)" }]
    : [{ transform: "translateX(100%)" }, { transform: "none" }];
  try {
    // Disable the CSS transition FIRST (before any style flush) so toggling
    // .open can never arm a parallel CSS transition alongside the WAAPI slide.
    bar.style.transition = "none";
    // Drop any in-flight slide (rapid reopen during a close) so a stale
    // fill:forwards animation + its onfinish can't fight the new state.
    try { bar.getAnimations().forEach(function (an) { an.cancel(); }); } catch (eAn) { /* older engines */ }
    bar.classList.add("open");
    // Out: hold the end pose (fill) so onDone's state flip (unpin + remove
    // .open) happens off-screen with no flash; then cancel so the base closed
    // CSS (translateX(100%) + hidden) takes over cleanly.
    var a = bar.animate(kf, { duration: 250, easing: "ease", fill: dir < 0 ? "forwards" : "none" });
    a.onfinish = function () {
      try { if (dir < 0 && typeof onDone === "function") onDone(); } catch (eDone) { /* teardown best-effort */ }
      try { a.cancel(); } catch (eCancel) { /* already gone */ }
      bar.style.transition = "";
    };
    return true;
  } catch (e) { bar.style.transition = ""; return false; /* leave to CSS */ }
}

// ── pinned scroll cues (v48) ────────────────────────────────────────────
// Edge buttons + fade show only while pinned AND the container overflows;
// per-side buttons disable at the scroll ends. Called from pin toggles,
// container scroll (passive), and layout settles.
function fScenarioSyncScroller() {
  var sc = document.getElementById("mainAppContainer");
  if (!sc) return;
  var on = !!(MuLERMoCScenario.pinned && sc.scrollWidth > sc.clientWidth + 1);
  sc.classList.toggle("scCanScroll", on);
  if (on) sc.setAttribute("tabindex", "0"); else sc.removeAttribute("tabindex");
  var max = Math.max(sc.scrollWidth - sc.clientWidth, 0);
  var atL = sc.scrollLeft <= 1;
  var atR = sc.scrollLeft >= max - 1;
  var bl = document.getElementById("scScrollLeft");
  var br = document.getElementById("scScrollRight");
  if (bl) bl.disabled = atL;
  if (br) br.disabled = atR;
}

function fScenarioScrollStep(dir) {
  var sc = document.getElementById("mainAppContainer");
  if (!sc) return;
  var reduce = false;
  try { reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (eM) { /* motion unknown */ }
  var step = Math.max(Math.round(sc.clientWidth * 0.8), 50);
  try {
    sc.scrollBy({ left: dir * step, behavior: reduce ? "auto" : "smooth" });
  } catch (eS) {
    sc.scrollLeft += dir * step; // ancient fallback
  }
}

// Drawers live in-flow inside their own panel (down/up via .open), so no
// fixed-top anchoring is needed. Kept as a no-op for older call sites.
function fScenarioPositionDrawer(panel) {
  return;
}

// Author bar follows authoring && !present; the tab hides in presentation
// (clean stage) and shows otherwise. Open drawers (with their Steps .active
// state and scroll) intentionally survive both: the hidden-bar rule in
// css/mulermoc-nom-scenario-52.css hides them while the bar is away, so
// Play -> Exit and close -> reopen return to the same open scenario.
// Steps owns open/close.
function fScenarioSyncAuthorCollapse() {
  var btn = document.getElementById("scAuthorCollapse");
  if (!btn) return;
  var collapsed = !!(document.body && document.body.classList.contains("scAuthorCollapsed"));
  var icon = (window.MuLERIcons && (collapsed ? window.MuLERIcons.maximize : window.MuLERIcons.minimize)) || null;
  if (icon) btn.innerHTML = icon;
  else btn.textContent = collapsed ? "▴" : "▾";
  btn.setAttribute("aria-expanded", collapsed ? "false" : "true");
  var msg = (typeof fMulerT === "function") ? fMulerT(collapsed ? "expandPanel" : "collapsePanel") : (collapsed ? "Ανάπτυξη πίνακα" : "Σύμπτυξη πίνακα");
  btn.setAttribute("data-tooltip", msg);
  btn.setAttribute("aria-label", msg);
}

// Portrait phones keep authoring in the page flow: bar below the app and
// above the footer, tab outside the bar as a fixed launcher. Desktop keeps the
// original body-level bar and the tab inside it.
function fScenarioApplyMobileAuthorLayout() {
  var mobile = fScenarioMobilePortrait();
  var bar = document.getElementById("scenarioAuthorBar");
  var tab = document.getElementById("scenarioAuthorTab");
  var host = document.getElementById("pageContainer");
  var footer = host ? host.querySelector("footer") : null;
  // The tab is always hidden on portrait via CSS; keep it in the bar so
  // desktop continues to own it.
  if (tab) {
    tab.classList.remove("scMobileTab");
    if (bar && tab.parentNode !== bar) bar.insertBefore(tab, bar.firstChild);
  }
  if (mobile) {
    if (bar && host) {
      bar.classList.add("scInlineAuthor");
      if (footer) {
        if (bar.parentNode !== host || bar.nextElementSibling !== footer) host.insertBefore(bar, footer);
      } else if (bar.parentNode !== host) {
        host.appendChild(bar);
      }
    }
  } else {
    document.body.classList.remove("scAuthorCollapsed");
    if (bar) {
      bar.classList.remove("scInlineAuthor");
      if (!MuLERMoCScenario.pinned && bar.parentNode !== document.body) document.body.appendChild(bar);
    }
  }
}

function fScenarioMobileAuthorExpand() {
  if (!fScenarioMobilePortrait()) return;
  if (!MuLERMoCScenario.authoring) fScenarioSetAuthoring(true);
  document.body.classList.remove("scAuthorCollapsed");
  fScenarioSyncAuthorCollapse();
  try { if (typeof fScenarioScheduleAuthorBarFit === "function") fScenarioScheduleAuthorBarFit(); } catch (eFit) {}
}

function fScenarioMobileAuthorCollapse() {
  if (!fScenarioMobilePortrait()) return;
  document.body.classList.add("scAuthorCollapsed");
  fScenarioSyncAuthorCollapse();
  try { if (typeof fScenarioScheduleAuthorBarFit === "function") fScenarioScheduleAuthorBarFit(); } catch (eFit) {}
}

function fScenarioSyncAuthorUi() {
  fScenarioApplyMobileAuthorLayout();
  var showBar = MuLERMoCScenario.authoring && !MuLERMoCScenario.present;
  if (!showBar) {
    if (fScenarioMobilePortrait()) document.body.classList.add("scAuthorCollapsed");
    else document.body.classList.remove("scAuthorCollapsed");
  }
  var tb = document.getElementById("scenarioAuthorBar");
  if (tb) {
    // Classes are the sole visibility authority (inline display would
    // beat them and snap instead of animating).
    tb.style.display = "";
    tb.classList.toggle("open", showBar);
  }
  // Present hides the whole bar (handle travels with it); otherwise the
  // closed bar leaves only the handle peeking out at the right edge.
  if (tb) tb.classList.toggle("is-hidden", !!MuLERMoCScenario.present);
  var tab = document.getElementById("scenarioAuthorTab");
  if (tab) {
    tab.classList.toggle("active", !!MuLERMoCScenario.authoring);
    if (fScenarioMobilePortrait()) tab.classList.toggle("is-hidden", !!MuLERMoCScenario.present || showBar);
    else tab.classList.remove("is-hidden");
  }
  fScenarioSyncAuthorCollapse();
}

// ── file export / import (memory + file, decision A) ────────────────────
// Export is per scenario card (v1 schema unchanged); Import adds a panel.

// Suggested download name: title → filesystem-safe stem + .scenario.json.
// Sanitizes the characters Windows/macOS reject so the Save window and the
// download fallback both start from a valid name.
function fScenarioSuggestFilename(title) {
  var stem = String(title == null ? "" : title)
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!stem) stem = "scenario";
  return stem + ".scenario.json";
}

// Original delivery path: <a download> blob click. Used everywhere the Save
// picker is unavailable (Firefox, Safari, file://, insecure origins) and as
// the fallback when the picker throws. Unchanged behavior for offline/Import.
function fScenarioSaveBlobDownload(filename, blob) {
  try {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 500);
    return true;
  } catch (e) {
    return false;
  }
}

// Save delivery (v52): on Chromium over http(s) the File System Access API
// opens the real Save window (folder + editable name). Cancelling it is a
// silent no-op; any other failure falls back to the download path so Export
// never loses the file. Same JSON bytes either way — no schema change.
function fScenarioSaveBlob(filename, blob) {
  var usePicker = false;
  try {
    // The API itself only exists in secure contexts; `isSecureContext !== false`
    // keeps jsdom/older engines (property undefined) on the picker path while
    // honouring an explicit insecure report (file://).
    usePicker = typeof window.showSaveFilePicker === "function" && window.isSecureContext !== false;
  } catch (e) {
    usePicker = false;
  }
  if (!usePicker) return Promise.resolve(fScenarioSaveBlobDownload(filename, blob));
  return window.showSaveFilePicker({
    suggestedName: filename,
    types: [{ description: "Scenario JSON", accept: { "application/json": [".json"] } }],
  }).then(function (handle) {
    return handle.createWritable().then(function (writable) {
      return writable.write(blob).then(function () {
        return writable.close();
      });
    });
  }).then(function () {
    return true;
  }).catch(function (err) {
    // AbortError: the author dismissed the Save window on purpose.
    if (err && err.name === "AbortError") return false;
    return fScenarioSaveBlobDownload(filename, blob);
  });
}

function fScenarioExport(id) {
  var scen = (id && fScenarioGet(id)) || fScenarioActive();
  if (!scen) return;
  var data = {
    scenarioVersion: fScenarioHasCheckpoints(scen) ? 2 : 1,
    app: "mulermoc-nom-58",
    scenario: scen.title,
    title: scen.title,
    showStepNumbers: scen.showStepNumbers !== false,
    reserveTitleSpace: scen.reserveTitleSpace === true,
    author: fScenarioValidAuthor(scen.author),
    created: scen.created || fScenarioNowIso(),
    steps: scen.steps,
  };
  var blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
  return fScenarioSaveBlob(fScenarioSuggestFilename(scen.title), blob);
}

function fScenarioImportFile(file) {
  var r = new FileReader();
  r.onload = function () {
    try {
      var res = fScenarioValidate(JSON.parse(r.result));
      res.warnings.forEach(fScenarioToast);
      if (!res.ok) return;
      var scen = fScenarioNew(res.title || "imported-scenario", true);
      scen.scenarioVersion = res.scenarioVersion;
      scen.showStepNumbers = res.showStepNumbers;
      scen.reserveTitleSpace = res.reserveTitleSpace;
      scen.steps = res.steps;
      scen.index = 0;
      scen.author = res.author || "Unknown";
      scen.created = res.created || scen.created;
      fScenarioSyncLegacy();
      fScenarioBuildPanels();
      fScenarioToast("Imported " + res.steps.length + " steps as '" + scen.title + "'.");
    } catch (e) {
      fScenarioToast("Import failed: invalid JSON.");
    }
  };
  r.readAsText(file);
}

// A presentation has its own picks, solved answers and capture intent. Keep
// the author's objects detached so neither step replay nor student picks can
// mutate them. A live target and atom indices belong to one molecule/mode.
function fScenarioSetQuizContext(context) {
  var sameView = context && context.view === fMulerSelectMolKey();
  if (!context && (window.MulerQuizTarget || fMulerSelectActive())) fMulerQuizDisarm();
  window.MulerUserSelection = sameView ? context.selection : null;
  fMulerSelectState();
  window.MulerQuizTarget = sameView ? context.target : null;
  window.__mulerQuizReturnTo = sameView ? context.returnTo : null;
  window.__mulerQuizSolved = context ? context.solved : {};
  window.__mulerChainSolved = context ? context.chains : {};
  window.__mulerQuizIntent = context ? context.intent : null;
  window.__mulerJustSolved = context ? context.justSolved : null;
}

function fScenarioBeginQuizRun() {
  if (!MuLERMoCScenario.authorQuiz) {
    MuLERMoCScenario.authorQuiz = {
      view: fMulerSelectMolKey(), selection: fMulerSelectState(),
      mode: fScenarioG("nameAnalysisMode", "none"),
      target: window.MulerQuizTarget, returnTo: window.__mulerQuizReturnTo,
      solved: window.__mulerQuizSolved || {}, chains: window.__mulerChainSolved || {},
      intent: window.__mulerQuizIntent, justSolved: window.__mulerJustSolved
    };
  }
  fScenarioSetQuizContext(null);
  window.__mulerTaskArmed = {};
}

function fScenarioEndQuizRun() {
  var author = MuLERMoCScenario.authorQuiz;
  if (!author) return;
  fScenarioSetQuizContext(author);
  MuLERMoCScenario.authorQuiz = null;
  if (fMulerSelectActive()) {
    if (MuLERMoCScenario.pending3D) MuLERMoCScenario.pending3D.done = true;
    nameAnalysisMode = window.MulerQuizTarget || author.mode;
    var boxId = fMulerQuizBoxIdForMode(nameAnalysisMode);
    document.querySelectorAll("#nameAnalysis .nameCompBox").forEach(function (box) {
      box.classList.toggle("selected", box.id === boxId);
    });
    if (window.MulerQuizTarget) fMulerQuizPrompt();
  }
  fMulerQuizPaintSolved();
  fMulerSelectRepaint();
}

// Exit presentation in place (keeps in-memory steps): restore full chrome
// (menu menu-open + both viewers + all bars) via a transient clone — the
// stored step keeps its authored show.* for a later Export.
function fScenarioExitPresent() {
  MuLERMoCScenario.numberingDirection = null;
  var wasAuthorPreview = fScenarioIsAuthorPreview(fScenarioPresent());
  fScenarioClearCheckpointNotice();
  fScenarioCancelCheckpointPreparation();
  try {
    var checkpointApi = fScenarioCheckpointApi(fScenarioPresent());
    if (checkpointApi) checkpointApi.onExit();
  } catch (eCheckpoint) { /* Exit remains available even if the quiz failed. */ }
  fScenarioEndAuthorPreview();
  MuLERMoCScenario.checkpointApplied = null;
  if (MuLERMoCScenario.present && MuLERMoCScenario.returnToTheoryLibrary && !wasAuthorPreview) {
    location.assign("design/theory-library.html?v=education-completion-20261126");
    return;
  }
  MuLERMoCScenario.present = false;
  MuLERMoCScenario.presentId = null;
  // The author-side replay must start without any residual student picks.
  if (MuLERMoCScenario.authorQuiz) fScenarioSetQuizContext(null);
  MuLERMoCScenario.pending3D = null;
  try {
    history.replaceState(null, "", location.pathname);
  } catch (e) {
    /* file:// */
  }
  try {
    var drawer = document.getElementById("menuDrawer");
    if (drawer) {
      drawer.classList.remove("menu-closed");
      drawer.classList.add("menu-open");
    }
  } catch (e) {
    /* no drawer */
  }
  var _psx = fScenarioPresent();
  try {
    if (_psx && typeof _psx.index !== "undefined") {
      window.__mulerQuizAuthoringScope = fScenarioQuizScopeId(MuLERMoCScenario.activeId, _psx.index);
    }
  } catch (eQScope) {}
  var st = _psx.steps[_psx.index];
  if (st) {
    var s;
    try {
      s = JSON.parse(JSON.stringify(st));
    } catch (e) {
      s = st;
    }
    s.show = s.show || {};
    // Exit aligns with the exit step: keep its stored viewers (a no-3D exit
    // step returns to a no-3D authoring view). Missing/legacy → both visible.
    var _vw = (st.show && st.show.viewers) || null;
    s.show.viewers = {
      "2D": !_vw || _vw["2D"] !== false,
      "3D": !_vw || _vw["3D"] !== false,
    };
    fScenarioApply(s, { restoreStepSpin: false });
    // exit restores settings chrome (all settings buttons available) while
    // viewer panes + bars + view buttons follow the exit step ...
    fScenarioRestoreChrome(s.show.viewers);
    // One-shot 3D reload: a no-3D exit zaps the applet (via fScenarioChrome),
    // so the next 3D re-display must reload the exit molecule once. Toggles
    // otherwise stay refresh-only (see fToggleViewer3D).
    try {
      MuLERMoCScenario.reload3DOnce =
        (s.show.viewers["3D"] === false && !!s.selectedMol &&
          !!((typeof nameExamples !== "undefined" && nameExamples[s.selectedMol])));
    } catch (eFlag) {
      /* flag best-effort */
    }
    // ... the pristine author menu (present replaced it with the flat
    // subset list, so rebuild; the render hook repaints pick UI) ...
    fScenarioRestoreAuthorMenu();
    // ... and the author's own checkbox settings, not the step's
    fScenarioRestoreAuthorSettings();
  } else {
    fScenarioClearNameBoxLayout();
    fScenarioChrome(null);
    fScenarioRestoreChrome();
    fScenarioRestoreAuthorMenu();
  }
  // presentation CSS hook off (apply/chrome above already re-synced it,
  // this covers the no-step path explicitly)
  fScenarioSyncPresentClass();
  // Present → Exit restores the author's remembered pin (session-scoped);
  // guarded by authoring, so a deep-link present exits with no bar/pin.
  fScenarioApplyPinPref();
  // Back in authoring: if this card's drawer was open before Play, bring the
  // step that was on stage back into view (the drawer opens where it was).
  if (MuLERMoCScenario.authoring) {
    fScenarioScrollDrawerToStep(_psx.id, _psx.index);
  }
  // Leave the step language behind: authoring continues in session language.
  try { window.__mulerStepLang = null; } catch (e) {}
  fScenarioEndQuizRun();
  // Student mode may have armed select mode without the entry button (its UI
  // stays hidden in Present): sync the button + canvas class to the live
  // state on exit so authoring never shows an unlit-but-armed mode.
  try {
    var _act = false;
    try { _act = !!(typeof fMulerSelectActive === "function" && fMulerSelectActive()); } catch (eA) {}
    var _sb2 = (typeof document !== "undefined") ? document.getElementById("selectAtomsBtn") : null;
    if (_sb2 && _sb2.classList) { if (_act) _sb2.classList.add("active"); else _sb2.classList.remove("active"); }
    var _sv2 = (typeof document !== "undefined") ? document.getElementById("jsmeNomeclatureSVG") : null;
    if (_sv2 && _sv2.classList) { if (_act) _sv2.classList.add("selecting"); else _sv2.classList.remove("selecting"); }
  } catch (eSS) {}
  try { if (typeof fMulerRefreshStepChrome === "function") fMulerRefreshStepChrome(); } catch (e2) {}
  if (window.fLessonLoadingDone) window.fLessonLoadingDone(false);
}

// Scroll only the card's open drawer to a step row (never the page/bar).
// Exit runs before the pin-dock reparent/width reflow settles, so repeat the
// measurement on the next frame and once more shortly after.
function fScenarioScrollDrawerToStep(scenId, stepIdx) {
  var panel = scenId && fScenarioPanelFor(scenId);
  var d = panel && panel.querySelector(".scenarioDrawer.open");
  if (!d) return;
  var run = function () {
    var row = d.querySelector('.srow[data-idx="' + stepIdx + '"]');
    if (!row) return;
    var dr, rr;
    try {
      dr = d.getBoundingClientRect();
      rr = row.getBoundingClientRect();
    } catch (e) {
      return;
    }
    var pad = 6;
    if (rr.top < dr.top + pad || rr.bottom > dr.bottom - pad) {
      d.scrollTop += rr.top - dr.top - pad;
    }
  };
  if (window.requestAnimationFrame) window.requestAnimationFrame(run);
  else run();
  setTimeout(run, 120);
}

// The editor's screen rehearses a step without creating learner receipts.
// No URL or JSON setting enables this transient, scenario-bound context.
function fScenarioAuthorPreviewBegin(id, startIdx) {
  if (!MuLERMoCScenario.authoring || MuLERMoCScenario.present) return;
  var scen = (id && fScenarioGet(id)) || fScenarioActive();
  var api = window.NameleculeQuizCheckpoints;
  if (!scen || !scen.steps.length) return;
  if (!api || ["beginPreview", "endPreview", "isPreview"].some(function (key) {
    return typeof api[key] !== "function";
  })) {
    fScenarioCheckpointError(new Error("Η προεπισκόπηση δεν είναι διαθέσιμη. Αποθήκευσε το JSON και ανανέωσε τη σελίδα."));
    return;
  }
  fScenarioCancelCheckpointPreparation();
  api.beginPreview(scen);
  fScenarioPresentBegin(scen.id, startIdx, true);
}

// Card Play and ordinary callers always use learner gates. Only the editor
// wrapper above can supply an already established rehearsal context.
function fScenarioPresentBegin(id, startIdx, authorPreview) {
  var scen = (id && fScenarioGet(id)) || fScenarioActive();
  if (authorPreview !== true || !fScenarioIsAuthorPreview(scen)) fScenarioEndAuthorPreview();
  if (!scen || !scen.steps.length) {
    fScenarioEndAuthorPreview();
    fScenarioToast("Save at least one step first.");
    return;
  }
  var start = (typeof startIdx === "number" && isFinite(startIdx))
    ? Math.floor(startIdx)
    : 0;
  start = Math.max(0, Math.min(start, scen.steps.length - 1));
  try {
    if (fScenarioPrepareCheckpointTarget(scen, start, function () { fScenarioPresentBegin(scen.id, start); })) return;
    start = fScenarioResolveCheckpointTarget(scen, start);
  } catch (eCheckpoint) {
    fScenarioEndAuthorPreview();
    fScenarioCheckpointError(eCheckpoint);
    return;
  }
  try {
    history.replaceState(null, "", "#step=" + (start + 1));
  } catch (e) {
    /* file:// */
  }
  fScenarioSetActive(scen.id);
  // Draft minimize runs must not leak into presentation: halt the engine,
  // close the blocking wait window and invalidate the in-flight run (same
  // abort path as Cancel/Draw/teardown).
  try { if (typeof fMolDraftMinWaitAbort === "function") fMolDraftMinWaitAbort(); } catch (eM) {}
  try { if (typeof fMolDraftMinStopEngine === "function") fMolDraftMinStopEngine(); } catch (eM2) {}
  try { if (typeof fMolDraftMinWaitClose === "function") fMolDraftMinWaitClose(); } catch (eM3) {}
  // in-place present (no reload: memory + file keeps steps in this page)
  // Pin-dock is authoring-only: undock first so presentation owns the stage.
  if (MuLERMoCScenario.pinned) fScenarioSetPinned(false);
  fScenarioStashAuthorSettings();
  MuLERMoCScenario.present = true;
  MuLERMoCScenario.presentId = scen.id;
  fScenarioBeginQuizRun();
  scen.index = start;
  fScenarioSyncLegacy();
  var applied = false;
  try {
    applied = !!fScenarioApply(scen.steps[start]);
  } catch (e) {
    applied = false;
  }
  if (!applied) {
    fScenarioEndAuthorPreview();
    MuLERMoCScenario.present = false;
    MuLERMoCScenario.presentId = null;
    fScenarioSyncPresentClass();
    // Undo the stash: a retry would otherwise re-stash the partially applied
    // step state and leak it as the author's settings on the next Exit.
    fScenarioRestoreAuthorSettings();
    fScenarioEndQuizRun();
    try {
      history.replaceState(null, "", location.pathname);
    } catch (eHash) {
      /* file:// */
    }
    if (window.fLessonLoadingDone) window.fLessonLoadingDone(true);
    fScenarioToast("Could not start presentation at step " + (start + 1) + ".");
    return;
  }
  MuLERMoCScenario.checkpointApplied = { scenario: scen, index: start };
  fScenarioPlayUi();
  fScenarioRenderPresentMenu();
  if (window.fLessonLoadingDone) window.fLessonLoadingDone(false);
}

// ── UI (scenario chrome lives in css/mulermoc-nom-scenario-52.css) ─────────
function fScenarioBuildUi() {
  if (!document.getElementById("scenarioToast")) {
    var t = document.createElement("div");
    t.id = "scenarioToast";
    document.body.appendChild(t);
  }
  // per-step educational text below the page title (heading = #pageTitle itself)
  if (!document.getElementById("scStepText")) {
    var textDiv = document.createElement("div");
    textDiv.id = "scStepText";
    textDiv.style.display = "none";
    var textHost = document.getElementById("authorLayout");
    var textAnchor = document.getElementById("mainAppContainer");
    if (textHost) {
      if (textAnchor && textAnchor.parentNode === textHost) textHost.insertBefore(textDiv, textAnchor);
      else textHost.appendChild(textDiv);
    } else {
      var h1 = document.getElementById("pageTitle");
      if (h1 && h1.parentNode) h1.parentNode.insertBefore(textDiv, h1.nextSibling);
      else document.body.appendChild(textDiv);
    }
  }
  try { fInitStepTextSideObserver(); } catch (eTxtRO) { /* observer best-effort */ }
  try { fInitStepTextSideResize(); } catch (eTxtRz) { /* resize best-effort */ }
  // Per-scenario panel actions (resolved via closest .scenarioPanel).
  function fScenarioPanelIdFromEl(el) {
    try {
      var p = el && el.closest ? el.closest(".scenarioPanel") : null;
      return p ? p.getAttribute("data-scenario-id") : null;
    } catch (e) {
      return null;
    }
  }
  // Drawer follows the card: open this panel's drawer (accordion —
  // all others shut), mark its Steps button. Safe if the panel is gone.
  // Toggle helper below closes an open drawer (+ drops Steps .active),
  // otherwise delegates to this open-only path (accordion + empty guard).
  function fScenarioOpenDrawer(id) {
    var panel = id && fScenarioPanelFor(id);
    var all = document.querySelectorAll(".scenarioDrawer");
    for (var ai = 0; ai < all.length; ai++) all[ai].classList.remove("open");
    var btns = document.querySelectorAll(".scenarioPanel .scList");
    for (var bi = 0; bi < btns.length; bi++) btns[bi].classList.remove("active");
    if (!panel) return;
    // Empty scenario (0 steps): never drop a drawer. The accordion above
    // still collapses the other cards; the clicked card activates via its
    // own handler but shows nothing until its first save.
    var _sc = id && fScenarioGet(id);
    if (!_sc || !_sc.steps || !_sc.steps.length) return;
    var d = panel.querySelector(".scenarioDrawer");
    var lb = panel.querySelector(".scList");
    if (d) d.classList.add("open");
    if (lb) lb.classList.add("active");
    try { if (typeof fScenarioScheduleAuthorBarFit === "function") fScenarioScheduleAuthorBarFit(); } catch (eFit) {}
  }
  // Toggle helper: open drawer closes it (+ drops Steps .active),
  // otherwise delegates to the open-only path above.
  function fScenarioToggleDrawer(id) {
    var panel = id && fScenarioPanelFor(id);
    var d = panel && panel.querySelector(".scenarioDrawer");
    if (d && d.classList.contains("open")) {
      d.classList.remove("open");
      var lb = panel.querySelector(".scList");
      if (lb && lb.classList) lb.classList.remove("active");
      try { if (typeof fScenarioScheduleAuthorBarFit === "function") fScenarioScheduleAuthorBarFit(); } catch (eFitT) {}
    } else {
      fScenarioOpenDrawer(id);
    }
  }
  if (!window._scMultiHook) {
    window._scMultiHook = true;
    $(document).on("click", ".scenarioPanel .scSave", function () {
      var id = fScenarioPanelIdFromEl(this);
      if (id) fScenarioSetActive(id);
      // v58.39: a new step starts with its own empty solved scope.
      try {
        var _actPre = fScenarioActive();
        if (_actPre) window.__mulerQuizAuthoringScope = fScenarioQuizScopeId(_actPre.id, _actPre.steps.length);
      } catch (eScPre) {}
      var st = fScenarioCapture();
      if (!st) return;
      var act = fScenarioActive();
      act.steps.push(st);
      fScenarioSyncLegacy();
      fScenarioRenderList(act.id);
      fScenarioOpenDrawer(act.id);
      // v58.42: open the newly added row and scroll the drawer only as far as
      // needed to reveal it. The row is rendered collapsed by fScenarioRenderOne.
      try {
        var _panel = act && fScenarioPanelFor(act.id);
        var _drawer = _panel && _panel.querySelector(".scenarioDrawer");
        var _box = _panel && _panel.querySelector(".scSteps");
        var _row = _box && _box.querySelector(".srow:last-child");
        if (_row) {
          _row.classList.remove("collapsed");
          var _tb = _row.querySelector(".scCollapse");
          if (_tb) {
            try { _tb.innerHTML = (window.MuLERIcons && window.MuLERIcons.minimize) || "▾"; } catch (eIcA) { _tb.textContent = "▾"; }
            _tb.setAttribute("aria-expanded", "true");
          }
        }
        if (_drawer && _row) {
          var _revealStep = function () {
            try {
              var dr = _drawer.getBoundingClientRect();
              var rr = _row.getBoundingClientRect();
              var pad = 8;
              if (rr.height > dr.height - pad * 2) {
                // Taller than the drawer: prefer the row head over the bottom.
                _drawer.scrollTop += rr.top - (dr.top + pad);
              } else if (rr.bottom > dr.bottom - pad) {
                _drawer.scrollTop += rr.bottom - (dr.bottom - pad);
              } else if (rr.top < dr.top + pad) {
                _drawer.scrollTop -= (dr.top + pad) - rr.top;
              }
            } catch (eRev) { /* best-effort */ }
          };
          if (window.requestAnimationFrame) window.requestAnimationFrame(_revealStep);
          else _revealStep();
          setTimeout(_revealStep, 320);
        }
      } catch (e) { /* scroll/open best-effort */ }
      var _note = MuLERMoCScenario.lastCaptureNote;
      MuLERMoCScenario.lastCaptureNote = null;
      fScenarioToast(!st.selectedMol ? "Saved menu-only step " + st.n + " (no molecule selected)." : "Saved step " + st.n + "." + (_note ? " " + _note : ""));
    });
    $(document).on("click", ".scenarioPanel .scList", function (e) {
      var id = fScenarioPanelIdFromEl(this);
      if (id) fScenarioSetActive(id);
      fScenarioToggleDrawer(id);
      if (e && e.stopPropagation) e.stopPropagation();
    });
    // Button-bar gaps toggle the drawer; action buttons keep their own
    // clicks (Add opens-only, Export/Play inert — see their handlers).
    // The closest() guard avoids double-toggling Steps clicks bubbling up.
    $(document).on("click", ".scenarioPanel .scenarioButtonPanel", function (e) {
      if (e && e.target && e.target.closest &&
        e.target.closest("button,input,textarea,select,label,a")) return;
      var id = fScenarioPanelIdFromEl(this);
      if (id) fScenarioSetActive(id);
      fScenarioToggleDrawer(id);
      if (e && e.stopPropagation) e.stopPropagation();
    });
    $(document).on("click", ".scenarioPanel .scExport", function () {
      var id = fScenarioPanelIdFromEl(this);
      fScenarioExport(id || undefined);
    });
    $(document).on("click", ".scenarioPanel .scPresent", function () {
      fScenarioPresentBegin(fScenarioPanelIdFromEl(this));
    });
    $(document).on("click", ".scenarioPanel .scDelete", function () {
      var id = fScenarioPanelIdFromEl(this);
      if (!id) return;
      var sc = fScenarioGet(id);
      var title = (sc && sc.title) ? sc.title : ((typeof fMulerT === "function") ? fMulerT("untitledDoc") : "χωρίς τίτλο");
      fScenarioConfirm(((typeof fMulerIsEN === "function") && fMulerIsEN() ? "Delete scenario «" + title + "»; its steps will be lost." : "Διαγραφή σεναρίου «" + title + "»; Τα βήματά του θα χαθούν."), function () {
        fScenarioDelete(id);
      });
    });
    $(document).on("click", ".scenarioPanel", function (e) {
      var id = this.getAttribute && this.getAttribute("data-scenario-id");
      if (!id) return;
      // Controls handle themselves (Save opens via its own path, Steps
      // toggles, inputs just focus); background clicks select + reveal.
      if (e && e.target && e.target.closest &&
        e.target.closest("button,input,textarea,select,label,a")) return;
      if (id !== MuLERMoCScenario.activeId) fScenarioSetActive(id);
      fScenarioOpenDrawer(id);
    });
    // Collapsed step: clicking empty head space expands (accordion);
    // buttons/inputs/labels/grip keep their own behavior.
    $(document).on("click", ".scenarioPanel .srow.collapsed", function (e) {
      if (e && e.target && e.target.closest &&
        e.target.closest("button,input,textarea,select,label,a,.scDragHandle,[contenteditable]")) return;
      var row = this;
      if (!row || !row.classList || !row.classList.contains("collapsed") || !row.classList.contains("srow")) {
        row = (e && e.target && e.target.closest) ? e.target.closest(".srow.collapsed") : null;
      }
      if (!row || !row.classList || !row.classList.contains("collapsed")) return;
      try {
        var _box = row.parentNode;
        if (_box) {
          var _rows = _box.querySelectorAll(".srow");
          for (var _ri = 0; _ri < _rows.length; _ri++) {
            if (_rows[_ri] !== row && _rows[_ri].classList.contains("collapsed") === false) {
              _rows[_ri].classList.add("collapsed");
              try {
                var _tb = _rows[_ri].querySelector(".scCollapse");
                if (_tb) {
                  _tb.innerHTML = (window.MuLERIcons && window.MuLERIcons.maximize) || "▸";
                  _tb.setAttribute("aria-expanded", "false");
                }
              } catch (eSync) {}
            }
          }
        }
      } catch (eAcc) {}
      row.classList.remove("collapsed");
      try {
        var _btn = row.querySelector(".scCollapse");
        if (_btn) {
          _btn.innerHTML = (window.MuLERIcons && window.MuLERIcons.minimize) || "▾";
          _btn.setAttribute("aria-expanded", "true");
        }
      } catch (eIc) {}
      try { fScenarioRowGo(row); } catch (eGo) {}
    });
    // Keyboard path: tabbing into a collapsed title expands the row.
    $(document).on("focusin", ".scenarioPanel .srow.collapsed input.scStepTitle", function () {
      var row = this.closest ? this.closest(".srow") : null;
      if (!row || !row.classList || !row.classList.contains("collapsed")) return;
      try {
        var _box2 = row.parentNode;
        if (_box2) {
          var _rows2 = _box2.querySelectorAll(".srow");
          for (var _rj = 0; _rj < _rows2.length; _rj++) {
            if (_rows2[_rj] !== row && _rows2[_rj].classList.contains("collapsed") === false) {
              _rows2[_rj].classList.add("collapsed");
              try {
                var _tb2 = _rows2[_rj].querySelector(".scCollapse");
                if (_tb2) {
                  _tb2.innerHTML = (window.MuLERIcons && window.MuLERIcons.maximize) || "▸";
                  _tb2.setAttribute("aria-expanded", "false");
                }
              } catch (eSync2) {}
            }
          }
        }
      } catch (eAcc2) {}
      row.classList.remove("collapsed");
      try {
        var _btn2 = row.querySelector(".scCollapse");
        if (_btn2) {
          _btn2.innerHTML = (window.MuLERIcons && window.MuLERIcons.minimize) || "▾";
          _btn2.setAttribute("aria-expanded", "true");
        }
      } catch (eIc2) {}
    });
    $(document).on("change", ".scenarioPanel .scenarioTitle", function () {
      var id = fScenarioPanelIdFromEl(this);
      var s = (id && fScenarioGet(id)) || fScenarioActive();
      if (s) {
        s.title = this.value || s.title;
        fScenarioSyncLegacy();
      }
    });
    // Author is optional: blank → "Unknown" (stored, so Export never emits
    // an empty author). `input` keeps an in-focus field in sync with the
    // card while typing; `change` normalizes the visible value on blur.
    $(document).on("change input", ".scenarioPanel .scenarioAuthor", function (e) {
      var id = fScenarioPanelIdFromEl(this);
      var s = (id && fScenarioGet(id)) || fScenarioActive();
      if (!s) return;
      s.author = fScenarioValidAuthor(this.value);
      if (e && e.type === "change" && this.value !== s.author) this.value = s.author;
      fScenarioSyncLegacy();
    });
  }
  if (!document.getElementById("scenarioAuthorBar")) {
    var bar = document.createElement("div");
    bar.id = "scenarioAuthorBar";
    // Closed by default via CSS (no .open); the tab reveals it.
    // Inline display is never used here: it would beat the animation classes.
    bar.style.display = "";
    bar.innerHTML =
      "<div id='scenarioPlayBarTitle'><span class='scTitleBtns'><button id='scNew' data-tooltip='" + ((typeof fMulerT === "function") ? fMulerT("newScenario") : "Νέο κενό σενάριο") + "'>+ New</button>" +
      "<button id='scImport' data-tooltip='" + ((typeof fMulerT === "function") ? fMulerT("uploadScenario") : "Φόρτωση σεναρίου (JSON)") + "'>Import</button>" +
      "<input type='file' id='scFile' accept='.json,application/json' style='display:none'></span>" +
      "<span class='scTitleText'>" + ((typeof fMulerT === "function") ? fMulerT("scenarios") : "Σενάρια Παρουσίασης") + "</span><button id='scAuthorCollapse' data-tooltip='" + ((typeof fMulerT === "function") ? fMulerT("collapsePanel") : "Σύμπτυξη πίνακα") + "' aria-label='" + ((typeof fMulerT === "function") ? fMulerT("collapsePanel") : "Σύμπτυξη πίνακα") + "' aria-expanded='false'></button><button id='scPin' data-tooltip='" + ((typeof fMulerT === "function") ? fMulerT("pinAside") : "Καρφίτσωμα δίπλα στο περιεχόμενο") + "'>📌</button><button id='scCloseBar' data-tooltip='" + ((typeof fMulerT === "function") ? fMulerT("close") : "Κλείσιμο (ESC)") + "'>✕</button></div>" +
      "<div id='scenarioPanels'></div>";
    document.body.appendChild(bar);
    fScenarioPaintIconTextBtn(document.getElementById("scNew"), "libraryNew", "+ New");
    fScenarioPaintIconTextBtn(document.getElementById("scImport"), "upload", "Import");
    // Pin button: registry SVG replaces the emoji fallback (kept in the
    // markup for no-registry resilience); tooltip + onclick below untouched.
    var _pinBtn = document.getElementById("scPin");
    if (_pinBtn && window.MuLERIcons && window.MuLERIcons.pin) _pinBtn.innerHTML = window.MuLERIcons.pin;
    // Close-bar button: registry SVG replaces the text fallback (kept in the
    // markup for no-registry resilience); tooltip + onclick below untouched.
    var _closeBtn = document.getElementById("scCloseBar");
    if (_closeBtn && window.MuLERIcons && window.MuLERIcons.closePanel) _closeBtn.innerHTML = window.MuLERIcons.closePanel;
    document.getElementById("scNew").onclick = function () {
      fScenarioMobileAuthorExpand();
      if (fScenarioEmptyCount() >= MuLERMoCScenario.maxEmptyScenarios) {
        fScenarioToast("Fill an empty scenario first (max " + MuLERMoCScenario.maxEmptyScenarios + " empty).");
        return;
      }
      fScenarioNew("scenario-" + (MuLERMoCScenario.seq + 1));
    };
    document.getElementById("scCloseBar").onclick = function () {
      fScenarioSetAuthoring(false);
    };
    var _collapseBtn = document.getElementById("scAuthorCollapse");
    if (_collapseBtn) _collapseBtn.onclick = function () {
      if (!fScenarioMobilePortrait()) return;
      if (document.body.classList.contains("scAuthorCollapsed")) fScenarioMobileAuthorExpand();
      else fScenarioMobileAuthorCollapse();
    };
    document.getElementById("scPin").onclick = function () {
      var next = !MuLERMoCScenario.pinned;
      MuLERMoCScenario.pinPref = next;
      fScenarioSetPinned(next);
    };
    // The collapsed title row is the mobile launcher: tapping it expands.
    // Buttons keep their own actions (New/Import also expand explicitly).
    $(document).on("click", "#scenarioAuthorBar #scenarioPlayBarTitle", function (e) {
      if (!fScenarioMobilePortrait()) return;
      if (e && e.target && e.target.closest && e.target.closest("button,input,label,a")) return;
      if (document.body.classList.contains("scAuthorCollapsed")) fScenarioMobileAuthorExpand();
    });
    // Pinned scroll cues: registry chevrons replace the text fallbacks
    // (kept in markup for no-registry resilience); passive scroll listener
    // keeps the end-states truthful.
    (function () {
      var bl = document.getElementById("scScrollLeft");
      var br = document.getElementById("scScrollRight");
      try {
        if (bl && window.MuLERIcons && window.MuLERIcons.chevronLeft) bl.innerHTML = window.MuLERIcons.chevronLeft;
        if (br && window.MuLERIcons && window.MuLERIcons.chevronRight) br.innerHTML = window.MuLERIcons.chevronRight;
      } catch (eI) { /* icon hydration best-effort */ }
      if (bl) bl.onclick = function () { fScenarioScrollStep(-1); };
      if (br) br.onclick = function () { fScenarioScrollStep(1); };
      var sc = document.getElementById("mainAppContainer");
      if (sc && sc.addEventListener) {
        sc.addEventListener("scroll", function () { fScenarioSyncScroller(); }, { passive: true });
      }
      // Re-evaluate when the container geometry settles (applet resizes,
      // drawer open/close, window drags): cheap measurement, direct call.
      try {
        if (sc && typeof ResizeObserver !== "undefined" && !sc._scRO) {
          sc._scRO = new ResizeObserver(function () { fScenarioSyncScroller(); });
          sc._scRO.observe(sc);
        }
      } catch (eRO) { /* observer unavailable */ }
    })();
    document.getElementById("scImport").onclick = function () {
      fScenarioMobileAuthorExpand();
      document.getElementById("scFile").click();
    };
    document.getElementById("scFile").onchange = function (e) {
      if (e.target.files[0]) fScenarioImportFile(e.target.files[0]);
      e.target.value = "";
    };
    fScenarioActive();
    fScenarioBuildPanels();
    // Authoring handle: child of the bar docked to its left edge, travels with it.
    if (!document.getElementById("scenarioAuthorTab")) {
      var tab = document.createElement("button");
      tab.id = "scenarioAuthorTab";
      tab.type = "button";
      tab.setAttribute("data-tooltip", ((typeof fMulerT === "function") ? fMulerT("teachingScenarios") : "Σενάρια διδασκαλίας"));
      tab.setAttribute("aria-label", ((typeof fMulerT === "function") ? fMulerT("teachingScenarios") : "Σενάρια διδασκαλίας"));
      tab.innerHTML = '<span class="scTabIcon" aria-hidden="true">' + ((window.MuLERIcons && window.MuLERIcons.presentationLine) || (window.MuLERIcons && window.MuLERIcons.screen) || "✎") + '</span><span class="scTabText">' + ((typeof fMulerT === "function") ? fMulerT("scenariosShort") : "Σενάρια") + '</span>';
      tab.onclick = function () {
        fScenarioSetAuthoring(!MuLERMoCScenario.authoring);
      };
      bar.insertBefore(tab, bar.firstChild);
    }
    fScenarioSyncAuthorUi();
    // menu-subset pick wiring (delegated: the menu DOM rebuilds on every
    // grouping switch; row/group clicks are guarded in the teaching layer)
    $(document).on("click", "#scPickToggle", function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      if (MuLERMoCScenario.present || !MuLERMoCScenario.authoring) return;
      MuLERMoCScenario.menuPickMode = !MuLERMoCScenario.menuPickMode;
      var _act = fScenarioActive();
      if (!MuLERMoCScenario.menuPickMode && _act.menuPick.length) {
        _act.menuPick = [];
        fScenarioSyncLegacy();
        fScenarioToast("Menu pick cleared.");
      }
      fScenarioPaintPickUi();
    });
    $(document).on("click", "#nomeclature2Menu .scPickBox, #nomeclature2Menu .scGroupBox", function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
    });
    $(document).on("change", "#nomeclature2Menu .scPickBox", function () {
      if (MuLERMoCScenario.present || !MuLERMoCScenario.authoring) return;
      fScenarioSetPick($(this).attr("data-mol"), this.checked);
      if (!this.checked) fScenarioDeselectIfUnpicked();
    });
    $(document).on("change", "#nomeclature2Menu .scGroupBox", function () {
      if (MuLERMoCScenario.present || !MuLERMoCScenario.authoring) return;
      fScenarioSetGroupPick($(this).attr("data-group"), this.checked);
      if (!this.checked) fScenarioDeselectIfUnpicked();
    });
    // Presentation keys (←/→ steps, ESC exit) + author-bar ESC.
    // Never while typing (caret safety) or with modifiers.
    $(document).on("keydown", function (e) {
      if (!e || e.ctrlKey || e.metaKey || e.altKey) return;
      var t = e.target;
      if (t && /^(input|textarea|select)$/i.test(t.tagName || "")) return;
      if (fScenarioNoteEditorIsOpen()) return;
      if (MuLERMoCScenario.present) {
        if (e.key === "ArrowRight") {
          e.preventDefault();
          fScenarioGo(fScenarioPresent().index + 1);
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          fScenarioGo(fScenarioPresent().index - 1);
        } else if (e.key === "Escape") {
          // v58.11: on a quiz step, Esc means "clear my picks" (molview's
          // student-mode Esc handler) — never "leave the lesson". The
          // presenter exit stays available on passive steps and via its own
          // control, so a student cannot drop out of a lesson by mistake.
          var _quizStepHere = false;
          try {
            var _psE = fScenarioPresent();
            var _stE = _psE && _psE.steps ? _psE.steps[_psE.index] : null;
            _quizStepHere = !!(_stE && _stE.quiz && _stE.quiz.mode && _stE.quiz.mode !== "none");
          } catch (eQE) { _quizStepHere = false; }
          if (_quizStepHere) {
            try { e.preventDefault(); } catch (ePQ) {}
            return;
          }
          fScenarioExitPresent();
        }
        return;
      }
      // ESC closes the author bar (never while presenting — see above).
      if (e.key !== "Escape" || !MuLERMoCScenario.authoring) return;
      fScenarioSetAuthoring(false);
    });
    // Text-position dropdown (fixed menu, one open at a time): outside
    // presses and any scroll/resize dismiss it; ESC closes the menu first so
    // it never also shuts the author bar.
    document.addEventListener("mousedown", function (e) {
      var open = fScenarioTextPosMenu;
      if (!open) return;
      if (open.menu.contains(e.target) || open.btn.contains(e.target)) return;
      open.close(false);
    }, true);
    document.addEventListener("keydown", function (e) {
      var open = fScenarioTextPosMenu;
      if (!open || e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      open.close(true);
    }, true);
    document.addEventListener("focusin", function (e) {
      var open = fScenarioTextPosMenu;
      if (!open) return;
      if (open.menu.contains(e.target) || open.btn.contains(e.target)) return;
      open.close(false);
    }, true);
    window.addEventListener("scroll", function () {
      if (fScenarioTextPosMenu) fScenarioTextPosMenu.close(false);
    }, true);
    window.addEventListener("resize", function () {
      if (fScenarioTextPosMenu) fScenarioTextPosMenu.close(false);
    });
  }
  if (!document.getElementById("scenarioPlayBar")) {
    var pb = document.createElement("div");
    pb.id = "scenarioPlayBar";
    pb.style.display = "none";
    pb.innerHTML =
      "<span id='scScenarioId' aria-label='" + ((typeof fMulerT === "function") ? fMulerT("scenarioLabel") : "Σενάριο παρουσίασης") + "'></span>" +
      "<div id='scenarioPlayBarNextPrevContainer'>" +
      "<button id='scPrev' data-tooltip='" + ((typeof fMulerT === "function") ? fMulerT("prevStep") : "Προηγούμενο βήμα") + "'>◀</button><span id='scPos'>1/1</span><button id='scNext' data-tooltip='" + ((typeof fMulerT === "function") ? fMulerT("nextStep") : "Επόμενο βήμα") + "'>▶</button>" +
      "</div>" +
      // "<b id='scStepTitle'></b><span class='snote' id='scStepNote'></span>" +
      "<button id='scExit' data-tooltip='" + ((typeof fMulerT === "function") ? fMulerT("exit") : "Έξοδος (ESC)") + "'>Exit ✕</button>";
    document.body.appendChild(pb);
    fScenarioPaintIconBtn(document.getElementById("scPrev"), "arrowLeft", ((typeof fMulerT === "function") ? fMulerT("prevStep") : "Προηγούμενο βήμα"));
    fScenarioPaintIconBtn(document.getElementById("scNext"), "arrowRight", ((typeof fMulerT === "function") ? fMulerT("nextStep") : "Επόμενο βήμα"));
    document.getElementById("scPrev").onclick = function () {
      fScenarioGo(fScenarioPresent().index - 1);
    };
    document.getElementById("scNext").onclick = function () {
      fScenarioGo(fScenarioPresent().index + 1);
    };
    document.getElementById("scExit").onclick = fScenarioExitPresent;
  }
}

// ── multi-scenario panels ────────────────────────────────────────────
// #scenarioAuthorBar (singleton: title + New/Import) owns #scenarioPanels.
// Each .scenarioPanel[data-scenario-id] has its own button panel (no Import)
// and its own in-flow .scenarioDrawer (down/up via .open).
// Icon helper: icon-only buttons keep data-tooltip + aria-label text.
// Falls back to the text label when ui-icons.js is unavailable.
function fScenarioPaintIconBtn(btn, key, label) {
  if (!btn) return;
  var icon = (window.MuLERIcons && window.MuLERIcons[key]) || null;
  if (icon) {
    // Steps button keeps its live count badge (see fScenarioRenderOne).
    if (key === "list" && btn.classList && btn.classList.contains("scList")) return;
    btn.innerHTML = icon;
    if (btn.classList) btn.classList.add("scIconBtn");
    if (label) btn.setAttribute("aria-label", label);
  } else if (label && !btn.textContent) {
    btn.textContent = label;
  }
}
// Bar buttons: icon + text (primary actions; labels teach meaning).
// Step-row buttons stay icon-only (see step wiring below).
function fScenarioPaintIconTextBtn(btn, key, text) {
  if (!btn) return;
  var icon = (window.MuLERIcons && window.MuLERIcons[key]) || null;
  if (icon) {
    var span = document.createElement("span");
    span.textContent = text;
    btn.innerHTML = icon;
    btn.appendChild(span);
    if (btn.classList) { btn.classList.add("scIconBtn"); btn.classList.add("scIconTextBtn"); }
    btn.setAttribute("aria-label", text);
  } else if (text) {
    btn.textContent = text;
  }
}
function fScenarioBuildPanels() {
  var host = document.getElementById("scenarioPanels");
  if (!host) return;
  host.innerHTML = "";
  if (!MuLERMoCScenario.scenarios.length) fScenarioActive();
  MuLERMoCScenario.scenarios.forEach(function (scen) {
    var panel = document.createElement("div");
    panel.className = "scenarioPanel" + (scen.id === MuLERMoCScenario.activeId ? " active" : "");
    panel.setAttribute("data-scenario-id", scen.id);
    panel.innerHTML =
      "<div class='scenarioHeader'>" +
      "<span class='scScenarioNo'>S1</span>" +
      "<input type='text' class='scenarioTitle' value='' title='" + ((typeof fMulerT === "function") ? fMulerT("scenTitle") : "Τίτλος σεναρίου") + "'>" +
      "<span class='scCount'>0</span>" +
      "<button class='scDelete' data-tooltip='" + ((typeof fMulerT === "function") ? fMulerT("deleteScenario") : "Διαγραφή σεναρίου") + "'>✕</button>" +
      "</div>" +
      "<div class='scenarioMeta'>" +
      "<label class='scenarioAuthorLabel' for=''>Author:</label>" +
      "<input type='text' class='scenarioAuthor' value='' placeholder='Unknown' " +
      "aria-label='" + ((typeof fMulerT === "function") ? fMulerT("authorShort") : "Συγγραφέας σεναρίου") + "'>" +
      "</div>" +
      "<div class='scenarioButtonPanel'>" +
      "<button class='scSave' data-tooltip='" + ((typeof fMulerT === "function") ? fMulerT("addStep") : "Αποθήκευση προβολής ως βήμα") + "'>Add step</button>" +
      "<button class='scList' data-tooltip='" + ((typeof fMulerT === "function") ? fMulerT("toggleSteps") : "Εμφάνιση/Απόκρυψη βημάτων") + "'>Steps</button>" +
      "<button class='scExport' data-tooltip='" + ((typeof fMulerT === "function") ? fMulerT("downloadScenario") : "Λήψη σεναρίου (JSON)") + "'>Export</button>" +
      "<button class='scPresent' data-tooltip='" + ((typeof fMulerT === "function") ? fMulerT("presentFromStep1") : "Έναρξη παρουσίασης από το βήμα 1") + "'>Play ▶</button>" +
      "</div>" +
      "<div class='scenarioDrawer'>" +
      "<div class='scSteps'></div>" +
      "</div>";
    var ti = panel.querySelector(".scenarioTitle");
    if (ti) ti.value = scen.title || "";
    var ai = panel.querySelector(".scenarioAuthor");
    if (ai) ai.value = scen.author || "";
    fScenarioPaintIconTextBtn(panel.querySelector(".scSave"), "addTask", "Add step");
    fScenarioPaintIconTextBtn(panel.querySelector(".scExport"), "downloadList", "Export");
    fScenarioPaintIconTextBtn(panel.querySelector(".scPresent"), "screen", "Play");
    fScenarioPaintIconBtn(panel.querySelector(".scDelete"), "deleteStep", ((typeof fMulerT === "function") ? fMulerT("deleteScenario") : "Διαγραφή σεναρίου"));
    host.appendChild(panel);
  });
  fScenarioRenderList();
}

// Empty-cap authority: at most maxEmptyScenarios step-less cards. scNew
// locks while the cap is reached (fill an empty card first); a panel's
// Delete locks only when it is the last remaining card AND empty (a sole
// filled card keeps today's delete-then-autocreate fallback). Runs on every
// render via fScenarioRenderOne, so New/Delete/Import/Save/step-delete all
// stay in sync with no extra call sites. Display-only: no step data touched.
function fScenarioEmptyCount() {
  var n = 0;
  for (var i = 0; i < MuLERMoCScenario.scenarios.length; i++) {
    if (!MuLERMoCScenario.scenarios[i].steps.length) n++;
  }
  return n;
}
function fScenarioSyncNewDeleteUi() {
  try {
    var cap = MuLERMoCScenario.maxEmptyScenarios;
    if (!(cap >= 0)) cap = 0;
    var locked = fScenarioEmptyCount() >= cap;
    var nb = document.getElementById("scNew");
    if (nb) {
      nb.disabled = locked;
      if (nb.setAttribute) {
        if (locked) nb.setAttribute("data-tooltip", (typeof fMulerIsEN === "function" && fMulerIsEN() ? "Fill an empty scenario first (up to " + cap + " empty)" : "Συμπληρώστε πρώτα ένα κενό σενάριο (μέχρι " + cap + " κενά)"));
        else nb.setAttribute("data-tooltip", ((typeof fMulerT === "function") ? fMulerT("newScenario") : "Νέο κενό σενάριο"));
      }
    }
    var panels = document.querySelectorAll(".scenarioPanel");
    for (var p = 0; p < panels.length; p++) {
      var pid = panels[p].getAttribute && panels[p].getAttribute("data-scenario-id");
      var sc = (pid && fScenarioGet(pid)) || null;
      var del = panels[p].querySelector(".scDelete");
      if (del) del.disabled = !!sc && !sc.steps.length && MuLERMoCScenario.scenarios.length <= 1;
    }
  } catch (e) {
    /* author bar unavailable */
  }
}

function fScenarioRenderOne(scen) {
  var panel = scen && fScenarioPanelFor(scen.id);
  if (!panel) return;
  var box = panel.querySelector(".scSteps");
  var cnts = panel.querySelectorAll(".scCount");
  var listBtn = panel.querySelector(".scList");
  if (!box) return;
  // Empty-state flags (0 steps): count pills, Steps button, and the card.
  var _empty = scen.steps.length === 0;
  for (var ci = 0; ci < cnts.length; ci++) {
    cnts[ci].textContent = String(scen.steps.length);
    if (cnts[ci].classList) cnts[ci].classList.toggle("is-empty", _empty);
  }
  if (panel.classList) panel.classList.toggle("is-empty", _empty);
  // Positional scenario counter (S1, S2, …): index in scenarios[],
  // recomputed every render so add/delete never leave gaps.
  var _pos = MuLERMoCScenario.scenarios.indexOf(scen);
  var _no = panel.querySelector(".scScenarioNo");
  if (_no) {
    _no.textContent = "S" + (_pos + 1);
  _no.title = ((typeof fMulerPre === "function") ? fMulerPre("Σενάριο ", "Scenario ", (_pos + 1)) : ("Σενάριο " + (_pos + 1)));
  }
  if (listBtn) {
    var _licon = (window.MuLERIcons && window.MuLERIcons.list) || null;
    if (_licon) {
      listBtn.innerHTML = _licon;
      var _ltxt = document.createElement("span");
      _ltxt.textContent = "Steps";
      listBtn.appendChild(_ltxt);
      var _lbadge = document.createElement("span");
      _lbadge.className = "scCountInline";
      _lbadge.textContent = String(scen.steps.length);
      listBtn.appendChild(_lbadge);
      if (listBtn.classList) { listBtn.classList.add("scIconBtn"); listBtn.classList.add("scIconTextBtn"); }
      listBtn.setAttribute("aria-label", ((typeof fMulerPre === "function") ? fMulerPre("Βήματα (", "Steps (", scen.steps.length + ")") : ("Βήματα (" + scen.steps.length + ")")));
    } else {
      listBtn.innerHTML = "";
      listBtn.textContent = "Steps (" + scen.steps.length + ")";
    }
    if (listBtn.classList) listBtn.classList.toggle("is-empty", _empty);
    listBtn.disabled = _empty;
  }
  // Empty scenario (0 steps): gate every button except Add step + Delete.
  // Steps/Export/Play are meaningless with no steps; Save stays live so the
  // author can add the first step. Delete stays live except on the last
  // remaining empty card (locked by fScenarioSyncNewDeleteUi — one empty
  // card is always kept). Re-runs on every render, so the first save
  // re-enables them.
  ["scExport", "scPresent"].forEach(function (cls) {
    var b = panel.querySelector("." + cls);
    if (b) b.disabled = _empty;
  });
  var ti = panel.querySelector(".scenarioTitle");
  if (ti && document.activeElement !== ti && ti.value !== scen.title) ti.value = scen.title || "";
  var ai = panel.querySelector(".scenarioAuthor");
  var _authorShown = scen.author || "";
  if (ai && document.activeElement !== ai && ai.value !== _authorShown) ai.value = _authorShown;
  box.innerHTML = "";
  scen.steps.forEach(function (st, i) {
    var row = document.createElement("div");
    row.className = "srow collapsed";
    row.setAttribute("data-idx", String(i));
    row.setAttribute("draggable", "false");
    // Dedicated drag grip (span, not button, so it is never a step action).
    var grip = document.createElement("span");
    grip.className = "scDragHandle";
    grip.textContent = "⠿";
    grip.setAttribute("data-tooltip", ((typeof fMulerPre === "function") ? fMulerPre("Σύρετε για αναδιάταξη του βήματος ", "Drag to reorder step ", st.n) : ("Σύρετε για αναδιάταξη του βήματος " + st.n)));
    grip.setAttribute("aria-label", ((typeof fMulerPre === "function") ? fMulerPre("Σύρετε για αναδιάταξη του βήματος ", "Drag to reorder step ", st.n) : ("Σύρετε για αναδιάταξη του βήματος " + st.n)));
    grip.setAttribute("tabindex", "0");
    grip.addEventListener("mousedown", function () {
      row.setAttribute("draggable", "true");
    });
    grip.addEventListener("mouseup", function () {
      if (!row.classList.contains("dragging")) row.setAttribute("draggable", "false");
    });

    // v58.14 row architecture: explicit blocks, no absolute positioning.
    // Head = meta rail (grip · number · badges · collapse/delete) above a
    // title + action row. Body = text block (toolbar + note) above settings.
    // CSS and the probe key off classes, never child order.
    var headDiv = document.createElement("div");
    headDiv.className = "srowHead";
    var headTop = document.createElement("div");
    headTop.className = "srowHeadTop";
    var headMain = document.createElement("div");
    headMain.className = "srowHeadMain";
    var bodyDiv = document.createElement("div");
    bodyDiv.className = "srowBody";
    bodyDiv.id = "scStepBody" + i;

    var numWrap = document.createElement("span");
    numWrap.id = "scStep" + i;
    numWrap.className = "scStepNumberWrap";
    var stepNo = document.createElement("span");
    stepNo.className = "stepNumber";
    stepNo.textContent = String(st.n);
    numWrap.appendChild(stepNo);
    headTop.appendChild(numWrap);
    var badgeWrap = document.createElement("span");
    badgeWrap.className = "scStepBadges";
    headTop.appendChild(badgeWrap);
    var toggles = document.createElement("span");
    toggles.className = "scStepToggles";

    var _T = function (k, gr) { try { return (typeof fMulerT === "function") ? fMulerT(k) : gr; } catch (e) { return gr; } };
    var _icon = function (k) { try { return (window.MuLERIcons && window.MuLERIcons[k]) || null; } catch (e) { return null; } };
    // Icon-only step actions (data-tooltip + aria-label keep the meaning).
    // v58.14: explicit class → icon mapping (the old positional
    // querySelectorAll("button") pass broke silently on any DOM reorder).
    var titleWrap = document.createElement("span");
    titleWrap.className = "scStepTitleWrap";
    var titleLabel = document.createElement("span");
    titleLabel.className = "scStepTitleLabel";
    titleLabel.id = "scStepTitleLabel" + i;
    titleLabel.textContent = _T("stepTitle", "Τίτλος βήματος");
    var titleInput = document.createElement("input");
    titleInput.type = "text";
    titleInput.className = "scStepTitle";
    titleInput.placeholder = _T("stepTitle", "Τίτλος βήματος");
    titleInput.setAttribute("aria-labelledby", titleLabel.id);
    titleWrap.appendChild(titleLabel);
    titleWrap.appendChild(titleInput);
    headMain.appendChild(titleWrap);

    var actions = document.createElement("div");
    actions.className = "scStepActions";
    actions.setAttribute("role", "group");
    actions.setAttribute("aria-label", _T("stepActions", "Ενέργειες βήματος"));
    var _action = function (cls, iconKey, tip, label, textFallback) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = cls;
      var ic = _icon(iconKey);
      if (ic) {
        btn.innerHTML = ic;
        if (btn.classList) btn.classList.add("scIconBtn");
      } else {
        btn.textContent = textFallback;
      }
      if (tip) btn.setAttribute("data-tooltip", tip);
      if (label) btn.setAttribute("aria-label", label);
      actions.appendChild(btn);
      return btn;
    };
    _action("scGo", "skip", _T("preview", "Προεπισκόπηση"), _T("preview", "Προεπισκόπηση"), "Go");
    _action("scPresentStep", "screen",
      ((typeof fMulerPre === "function") ? fMulerPre("Παρουσίαση από το βήμα ", "Present from step ", st.n) : ("Παρουσίαση από το βήμα " + st.n)),
      _T("presentFromStep", "Παρουσίαση από αυτό το βήμα"), "▶");
    _action("scUpdate", "reset", _T("updateStep", "Ενημέρωση βήματος από την τρέχουσα προβολή"), _T("updateStep", "Ενημέρωση βήματος από την τρέχουσα προβολή"), "Update");
    _action("scDupe", "copy", _T("dupeStep", "Διπλασιασμός βήματος"), _T("dupeStep", "Διπλασιασμός βήματος"), "⧉");
    _action("scUp", "arrowUp", _T("moveUp", "Επάνω"), _T("moveUp", "Επάνω"), "↑");
    _action("scDown", "arrowDown", _T("moveDown", "Κάτω"), _T("moveDown", "Κάτω"), "↓");
    headMain.appendChild(actions);

    var collapseBtn = document.createElement("button");
    collapseBtn.type = "button";
    collapseBtn.className = "scCollapse scIconBtn";
    try {
      collapseBtn.innerHTML = (window.MuLERIcons && window.MuLERIcons.maximize) || "▸";
    } catch (eIc) { collapseBtn.textContent = "▸"; }
    collapseBtn.setAttribute("data-tooltip", _T("collapseStep", "Collapse/expand step"));
    collapseBtn.setAttribute("aria-label", _T("collapseStep", "Collapse/expand step"));
    collapseBtn.setAttribute("aria-expanded", "false");
    collapseBtn.setAttribute("aria-controls", bodyDiv.id);
    collapseBtn.onclick = function (ev) {
      if (ev && ev.preventDefault) ev.preventDefault();
      var _c = row.classList.toggle("collapsed");
      if (!_c) {
        try {
          var _box = row.parentNode;
          if (_box) {
            var _rows = _box.querySelectorAll(".srow");
            for (var _ri = 0; _ri < _rows.length; _ri++) {
              if (_rows[_ri] !== row && _rows[_ri].classList.contains("collapsed") === false) {
                _rows[_ri].classList.add("collapsed");
                try {
                  var _tb = _rows[_ri].querySelector(".scCollapse");
                  if (_tb) {
                    _tb.innerHTML = (window.MuLERIcons && window.MuLERIcons.maximize) || "▸";
                    _tb.setAttribute("aria-expanded", "false");
                  }
                } catch (eSync) {}
              }
            }
          }
        } catch (eAcc) {}
        try { fScenarioRowGo(row); } catch (eGo) {}
      }
      try {
        collapseBtn.innerHTML = _c
          ? ((window.MuLERIcons && window.MuLERIcons.maximize) || "▸")
          : ((window.MuLERIcons && window.MuLERIcons.minimize) || "▾");
      } catch (eIc2) { collapseBtn.textContent = _c ? "▸" : "▾"; }
      collapseBtn.setAttribute("aria-expanded", _c ? "false" : "true");
    };
    toggles.appendChild(collapseBtn);

    var delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "delete scIconBtn";
    var _delIc = _icon("deleteStep");
    if (_delIc) delBtn.innerHTML = _delIc; else delBtn.textContent = "✕";
    delBtn.setAttribute("data-tooltip", _T("deleteStep", "Διαγραφή"));
    delBtn.setAttribute("aria-label", _T("deleteStep", "Διαγραφή"));
    toggles.appendChild(delBtn);

    // v58.15: head is a 3-column grid — grip pinned top-left, toggles
    // pinned top-right, number/badges + title/actions in the middle column.
    headDiv.appendChild(grip);
    headDiv.appendChild(headTop);
    headDiv.appendChild(toggles);
    headDiv.appendChild(headMain);
    row.appendChild(headDiv);
    row.appendChild(bodyDiv);

    // Step type at a glance: "menu" when the step carries a browsable
    // menu (menu-only or molecule+menu subset), else "molecule".
    // Detail (molecule key / subset size) lives in the tooltip.
    var molBadge = document.createElement("span");
    var _isMenu = !!(st.show && st.show.menu === true);
    molBadge.className = "scMolBadge" + (_isMenu ? " is-menu" : " is-mol");
    var _subN = Array.isArray(st.menuSubset) ? st.menuSubset.length : 0;
    molBadge.setAttribute("data-tooltip", st.selectedMol
      ? st.selectedMol + (_isMenu ? ((typeof fMulerIsEN === "function" && fMulerIsEN()) ? " + menu (" + _subN + ")" : " + μενού (" + _subN + ")") : "")
      : ((typeof fMulerIsEN === "function" && fMulerIsEN()) ? "menu only (" + _subN + ")" : "μόνο μενού (" + _subN + ")"));
    molBadge.textContent = _isMenu ? ((typeof fMulerT === "function") ? fMulerT("menuWord") : "Μενού") : ((typeof fMulerT === "function") ? fMulerT("molecule") : "Μόριο");
    var langBadge = document.createElement("span");
    langBadge.className = "scLangBadge";
    var _sLang = (st.lang === "en") ? "en" : "gr";
    langBadge.textContent = _sLang.toUpperCase();
    try {
      langBadge.setAttribute("data-tooltip", ((typeof fMulerT === "function") ? fMulerT("stepLang") : "Γλώσσα βήματος") + ": " + _sLang.toUpperCase());
      langBadge.setAttribute("aria-label", ((typeof fMulerT === "function") ? fMulerT("stepLang") : "Γλώσσα βήματος"));
    } catch (eLB) {}
    badgeWrap.appendChild(molBadge);
    // Quiz badge: follows the molecule/menu badge (own flex item now, no
    // absolute lang offset or insert-before special case).
    try {
      if (st.quiz && st.quiz.mode && st.quiz.mode !== "none") {
        var quizBadge = document.createElement("span");
        var _qk = "is-quiz";
        try {
          var _kk = String((st.quiz.kind || "nameComp")).toLowerCase().replace(/[^a-z0-9]+/g, "");
          if (_kk && _kk !== "namecomp") _qk += " is-quiz-" + _kk;
        } catch (eK) {}
        quizBadge.className = "scQuizBadge " + _qk;
        quizBadge.textContent = ((typeof fMulerT === "function") ? fMulerT("quizBadge") : "quiz");
        try {
          // v58.11: describe the required components with author labels
          // instead of raw internal mode ids (mode ids only as a fallback).
          var _qlBadge = Array.isArray(st.quiz.modeLabels) ? st.quiz.modeLabels : [];
          var _reqBadge = _qlBadge.length
            ? _qlBadge.join(", ")
            : (Array.isArray(st.quiz.modes) && st.quiz.modes.length
              ? st.quiz.modes.join(", ")
              : ((typeof fMulerT === "function") ? fMulerT("quizPerMolecule") : "per molecule"));
          quizBadge.setAttribute("data-tooltip", ((typeof fMulerT === "function") ? fMulerT("quizStepBadge") : "Βήμα κουίζ") + ": " + _reqBadge);
          quizBadge.setAttribute("aria-label", ((typeof fMulerT === "function") ? fMulerT("quizStepBadge") : "Βήμα κουίζ"));
        } catch (eQB) {}
        badgeWrap.appendChild(quizBadge);
      }
    } catch (eQB2) {}
    badgeWrap.appendChild(langBadge);
    titleInput.value = st.title || "";
    titleInput.onchange = function () {
      st.title = titleInput.value;
      paintTitleLogoPreview();
    };
    var noteInput = document.createElement("div");
    noteInput.className = "snote snoteRich";
    noteInput.setAttribute("data-placeholder", ((typeof fMulerT === "function") ? fMulerT("notePlaceholder") : "Γράψτε το κείμενο του βήματος…"));
    noteInput.setAttribute("aria-label", ((typeof fMulerT === "function") ? fMulerT("stepText") : "Κείμενο βήματος"));
    var inlineState = {
      st: st,
      draft: {
        note: String(st.note || ""),
        noteFormat: st.noteFormat === "html" ? "html" : "text"
      },
      surfaces: { preview: noteInput },
      richView: "wysiwyg",
      suppress: false,
      richRange: null,
      dirty: false,
      inline: true
    };
    function renderInlineNote() {
      var note = st.noteFormat === "html" ? st.note : fScenarioNoteTextToHtml(st.note);
      inlineState.suppress = true;
      var ok = window.MuLERMoCNote && MuLERMoCNote.renderEditable
        ? MuLERMoCNote.renderEditable(noteInput, note)
        : false;
      inlineState.suppress = false;
      if (!ok) {
        noteInput.innerHTML = "";
        noteInput.textContent = String(st.note || "");
        noteInput.setAttribute("contenteditable", "true");
        noteInput.setAttribute("role", "textbox");
        noteInput.setAttribute("aria-multiline", "true");
        if (!noteInput.classList.contains("mu-note")) noteInput.classList.add("mu-note");
      }
      inlineState.draft = {
        note: String(st.note || ""),
        noteFormat: st.noteFormat === "html" ? "html" : "text"
      };
      inlineState.dirty = false;
      inlineState.richRange = null;
    }
    renderInlineNote();
    var inlineEditor = {
      el: noteInput,
      state: inlineState,
      refresh: renderInlineNote
    };
    function commitInline() {
      st.note = inlineState.draft.note;
      if (inlineState.draft.noteFormat === "html") st.noteFormat = "html";
    }
    noteInput.oninput = function () {
      if (inlineState.suppress) return;
      fScenarioNoteEditorSyncActive(inlineState, true);
      commitInline();
    };
    noteInput.addEventListener("paste", function (ev) {
      if (inlineState.suppress) return;
      fScenarioRichPaste(inlineState, ev);
      commitInline();
    });
    ["keyup", "mouseup", "focus", "blur"].forEach(function (name) {
      noteInput.addEventListener(name, function () {
        if (inlineState.suppress) return;
        fScenarioRichSaveSelection(inlineState);
      });
    });
    var noteBar = document.createElement("div");
    noteBar.className = "scNoteToolbar";
    var noteContent;
    var expandBtn = document.createElement("button");
    expandBtn.type = "button";
    expandBtn.className = "scNoteBtn scNoteExpandBtn";
    expandBtn.setAttribute("data-tooltip", ((typeof fMulerT === "function") ? fMulerT("bigEditor") : "Μεγάλος επεξεργαστής — εικόνα, πίνακας, έτοιμο περιεχόμενο, κώδικας"));
    expandBtn.setAttribute("aria-label", ((typeof fMulerT === "function") ? fMulerT("bigEditor") : "Μεγάλος επεξεργαστής — εικόνα, πίνακας, έτοιμο περιεχόμενο, κώδικας"));
    if (window.MuLERIcons && window.MuLERIcons.fullScreen) expandBtn.innerHTML = window.MuLERIcons.fullScreen;
    else expandBtn.textContent = "⤢";
    expandBtn.onclick = function (ev) {
      if (ev && ev.preventDefault) ev.preventDefault();
      fScenarioOpenNoteEditor(st, inlineEditor, noteContent.paint, expandBtn);
    };
    noteBar.appendChild(expandBtn);
    var noteCtx = fScenarioNoteContextFromInline(inlineState, st, {});
    noteContent = fScenarioNoteContentBar(noteCtx, {
      bar: noteBar,
      showFormat: false,
      showInsert: false,
      showComponent: false,
      preserveFocus: true
    });
    // Column toggle (1↔2, default 1): icon button after the content tools,
    // shows the current state + .active highlight when 2-column. Writes
    // st.styleText.columns live (1 collapses to null/default); Update preserves it.
    (function () {
      var tog = document.createElement("button");
      tog.type = "button";
      tog.className = "scNoteBtn scColsToggle";
      tog.setAttribute("data-tooltip", ((typeof fMulerT === "function") ? fMulerT("textColsToggle") : "Στήλες κειμένου: 1/2 (εναλλαγή)"));
      function paintTog() {
        var two = !!(st.styleText && fScenarioValidColumns(st.styleText.columns) === 2);
        var ic = (window.MuLERIcons && (two ? window.MuLERIcons.columns2 : window.MuLERIcons.columns1)) || null;
        if (ic) tog.innerHTML = ic;
        else tog.textContent = two ? "2" : "1";
        if (tog.classList) tog.classList.toggle("active", two);
        tog.setAttribute("aria-pressed", two ? "true" : "false");
        tog.setAttribute("aria-label", two ? ((typeof fMulerT === "function") ? fMulerT("text2Col") : "Κείμενο σε 2 στήλες (εναλλαγή σε 1)") : ((typeof fMulerT === "function") ? fMulerT("text1Col") : "Κείμενο σε 1 στήλη (εναλλαγή σε 2)"));
      }
      tog.onclick = function (ev) {
        if (ev && ev.preventDefault) ev.preventDefault();
        st.styleText = st.styleText || {};
        var two = !!(st.styleText && fScenarioValidColumns(st.styleText.columns) === 2);
        st.styleText.columns = two ? null : 2;
        paintTog();
      };
      paintTog();
      noteBar.appendChild(tog);
    })();
    // Text position (v50): presentation-only top/left/right. Side positions
    // render as a sticky reading rail beside the app on wide screens; narrow
    // screens fall back to the top card in CSS. Width applies to top only and
    // a side rail always uses one column, but both stored values are preserved
    // for switching back. Trigger shows the current icon + caret; the fixed
    // menu is icon-only (data-tooltip + aria-label carry the names).
    (function () {
      var _T2 = function (k, gr) { try { return (typeof fMulerT === "function") ? fMulerT(k) : gr; } catch (e) { return gr; } };
      var defs = [
        ["top", "panelTop", _T2("posTop", "Πάνω")],
        ["left", "panelLeft", _T2("alignLeft", "Αριστερά")],
        ["right", "panelRight", _T2("alignRight", "Δεξιά")]
      ];
      var byKey = {};
      var opts = {};
      function posOf() {
        var p = fScenarioValidTextPosition(st.styleText ? st.styleText.position : null);
        return p || "top";
      }
      function iconOf(def) {
        return (window.MuLERIcons && window.MuLERIcons[def[1]]) || null;
      }
      var wrap = document.createElement("span");
      wrap.className = "scTextPosDD";
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "scNoteBtn scTextPosBtn";
      btn.setAttribute("aria-haspopup", "menu");
      btn.setAttribute("aria-expanded", "false");
      var menu = document.createElement("div");
      menu.className = "scTextPosMenu";
      menu.setAttribute("role", "menu");
      menu.setAttribute("aria-label", ((typeof fMulerT === "function") ? fMulerT("posMenu") : "Θέση κειμένου"));
      defs.forEach(function (def) {
        byKey[def[0]] = def;
        var opt = document.createElement("button");
        opt.type = "button";
        opt.className = "scTextPosOpt";
        opt.setAttribute("role", "menuitemradio");
        opt.setAttribute("data-tooltip", def[2]);
        opt.setAttribute("aria-label", def[2]);
        var ic = iconOf(def);
        if (ic) opt.innerHTML = ic;
        else opt.textContent = def[2];
        opt.onclick = function (ev) {
          if (ev && ev.preventDefault) ev.preventDefault();
          choose(def[0]);
        };
        opts[def[0]] = opt;
        menu.appendChild(opt);
      });
      function paintPos() {
        var key = posOf();
        var def = byKey[key] || defs[0];
        var ic = iconOf(def);
        btn.innerHTML = ic || def[2];
        var caret = document.createElement("span");
        caret.className = "scTextPosCaret";
        caret.setAttribute("aria-hidden", "true");
        btn.appendChild(caret);
        var label = ((typeof fMulerT === "function") ? fMulerT("posMenu") : "Θέση κειμένου") + ": " + def[2];
        btn.setAttribute("data-tooltip", label);
        btn.setAttribute("aria-label", label);
        defs.forEach(function (d) {
          var on = d[0] === key;
          if (opts[d[0]].classList) opts[d[0]].classList.toggle("active", on);
          opts[d[0]].setAttribute("aria-checked", on ? "true" : "false");
        });
      }
      function closeMenu(restore) {
        if (fScenarioTextPosMenu && fScenarioTextPosMenu.menu === menu) fScenarioTextPosMenu = null;
        menu.classList.remove("open");
        btn.setAttribute("aria-expanded", "false");
        if (restore && btn.focus) btn.focus();
      }
      function openMenu() {
        if (fScenarioTextPosMenu) fScenarioTextPosMenu.close(false);
        menu.style.visibility = "hidden";
        menu.classList.add("open");
        btn.setAttribute("aria-expanded", "true");
        var r = btn.getBoundingClientRect();
        var mw = menu.offsetWidth;
        var mh = menu.offsetHeight;
        var vw = window.innerWidth || document.documentElement.clientWidth;
        var vh = window.innerHeight || document.documentElement.clientHeight;
        var left = r.left;
        if (left + mw > vw - 4) left = vw - mw - 4;
        if (left < 4) left = 4;
        var top = r.bottom + 4;
        if (top + mh > vh - 4) top = r.top - mh - 4;
        if (top < 4) top = 4;
        menu.style.left = Math.round(left) + "px";
        menu.style.top = Math.round(top) + "px";
        menu.style.visibility = "";
        // Force the visibility change to apply before focusing a menu item.
        menu.getBoundingClientRect();
        fScenarioTextPosMenu = { menu: menu, btn: btn, close: closeMenu };
        var focusCurrent = function () {
          if (!menu.classList.contains("open")) return;
          var cur = opts[posOf()];
          if (cur && cur.focus) cur.focus();
        };
        focusCurrent();
        // The click that opened the menu can restore focus to the trigger
        // after this handler; re-assert on the next frame.
        if (window.requestAnimationFrame) window.requestAnimationFrame(focusCurrent);
        else setTimeout(focusCurrent, 0);
      }
      function choose(key) {
        st.styleText = st.styleText || {};
        st.styleText.position = key === "top" ? null : key;
        paintPos();
        closeMenu(true);
      }
      btn.onclick = function (ev) {
        if (ev && ev.preventDefault) ev.preventDefault();
        if (menu.classList.contains("open")) closeMenu(true);
        else openMenu();
      };
      // Arrow keys open the menu and enter it even if a mouse click leaves
      // focus on the trigger (browser focus restoration after click).
      btn.addEventListener("keydown", function (ev) {
        if (ev.key !== "ArrowDown" && ev.key !== "ArrowUp") return;
        ev.preventDefault();
        if (!menu.classList.contains("open")) {
          openMenu();
          return;
        }
        var order = [defs[0][0], defs[1][0], defs[2][0]];
        var idx = -1;
        for (var i = 0; i < order.length; i++) {
          if (opts[order[i]] === document.activeElement) { idx = i; break; }
        }
        if (idx < 0) {
          var cur = opts[posOf()];
          if (cur && cur.focus) cur.focus();
          return;
        }
        idx = ev.key === "ArrowDown" ? (idx + 1) % order.length : (idx - 1 + order.length) % order.length;
        var next = opts[order[idx]];
        if (next && next.focus) next.focus();
      });
      menu.addEventListener("keydown", function (ev) {
        var key = ev.key;
        if (key !== "ArrowDown" && key !== "ArrowUp" && key !== "Home" && key !== "End") return;
        ev.preventDefault();
        var order = [defs[0][0], defs[1][0], defs[2][0]];
        var idx = 0;
        for (var i = 0; i < defs.length; i++) {
          if (opts[defs[i][0]] === document.activeElement) { idx = i; break; }
        }
        if (key === "ArrowDown") idx = (idx + 1) % order.length;
        else if (key === "ArrowUp") idx = (idx - 1 + order.length) % order.length;
        else if (key === "Home") idx = 0;
        else if (key === "End") idx = order.length - 1;
        var next = opts[order[idx]];
        if (next && next.focus) next.focus();
      });
      wrap.appendChild(btn);
      wrap.appendChild(menu);
      noteBar.appendChild(wrap);
      paintPos();
    })();
    // Body blocks (v58.14): text (toolbar + note) above the settings rows.
    var textBlock = document.createElement("div");
    textBlock.className = "scStepText";
    textBlock.appendChild(noteBar);
    textBlock.appendChild(noteInput);
    bodyDiv.appendChild(textBlock);
    var settingsBlock = document.createElement("div");
    settingsBlock.className = "scStepSettings";
    bodyDiv.appendChild(settingsBlock);
    var titleLogoRow = document.createElement("div");
    titleLogoRow.className = "scTitleLogoRow";
    var titleLogoLabel = document.createElement("label");
    titleLogoLabel.className = "scTitleLogoLabel";
    var titleLogoEN = typeof fMulerIsEN === "function" && fMulerIsEN();
    titleLogoLabel.appendChild(document.createTextNode(titleLogoEN ? "Heading appearance" : "Μορφή τίτλου"));
    var titleLogoSelect = document.createElement("select");
    titleLogoSelect.className = "scTitleLogoSelect";
    [["", titleLogoEN ? "Title text" : "Κείμενο τίτλου"],
      ["workshop", titleLogoEN ? "Workshop logo" : "Λογότυπο Συνεργείου"]].forEach(function (pair) {
      var option = document.createElement("option");
      option.value = pair[0];
      option.textContent = pair[1];
      titleLogoSelect.appendChild(option);
    });
    titleLogoSelect.value = fScenarioValidTitleLogo(st.titleLogo) || "";
    titleLogoLabel.appendChild(titleLogoSelect);
    titleLogoRow.appendChild(titleLogoLabel);
    var titleLogoPreview = document.createElement("span");
    titleLogoPreview.className = "scTitleLogoPreview";
    titleLogoRow.appendChild(titleLogoPreview);
    settingsBlock.appendChild(titleLogoRow);
    function paintTitleLogoPreview() {
      var key = fScenarioValidTitleLogo(st.titleLogo);
      titleLogoPreview.hidden = !key;
      titleLogoPreview.textContent = "";
      titleLogoPreview.classList.remove("scStepHeadingVisual", "is-loaded");
      if (key) fScenarioRenderTitleLogo(titleLogoPreview, key, st.title);
    }
    titleLogoSelect.onchange = function () {
      var key = fScenarioValidTitleLogo(titleLogoSelect.value);
      if (key) st.titleLogo = key;
      else delete st.titleLogo;
      paintTitleLogoPreview();
    };
    paintTitleLogoPreview();
    // Shared row title (v58.29): every settings row starts with a short label
    // so the drawer reads as sections (Viewers / Naming / Menu / Quiz).
    var _addRowTitle = function (rowEl, key, fallback) {
      var titleEl = document.createElement("span");
      titleEl.className = "scRowTitle";
      titleEl.appendChild(document.createTextNode(((typeof fMulerT === "function") ? fMulerT(key) : fallback)));
      rowEl.appendChild(titleEl);
    };
    // No Text checkbox: heading + text show automatically iff the step
    // carries a title, heading logo or note (see showTextOn); clear all for silence.
    // No Menu checkbox: the menu follows picks + selection (derived at
    // capture/validate — 2+ picks show it, otherwise the step stands alone).
    // Viewer control bars (authored per step; enabled only when that step's
    // viewer is visible — viewers are set live via [2D][3D] before saving).
    var viewersRow = document.createElement("div");
    viewersRow.className = "scShowRow scStepViewersSettings";
    viewersRow.setAttribute("data-sc-row", "viewers");
    _addRowTitle(viewersRow, "rowViewers", "Viewers");
    var _s23 = ((typeof fMulerIsEN === "function") && fMulerIsEN()) ? [["2D settings", "2D"], ["3D settings", "3D"]] : [["2D ρυθμίσεις", "2D"], ["3D ρυθμίσεις", "3D"]];
    _s23.forEach(function (pair) {
      var label = document.createElement("label");
      label.className = "sshow";
      var kind = pair[1];
      var viewerOn = !st.show || !st.show.viewers || st.show.viewers[kind] !== false;
      var ctlCheck = document.createElement("input");
      ctlCheck.type = "checkbox";
      ctlCheck.setAttribute("data-sc-role", "ctl-" + kind);
      ctlCheck.checked = !!(st.show && st.show.controls && st.show.controls[kind] === true);
      ctlCheck.disabled = !viewerOn;
      if (!viewerOn) {
        label.classList.add("disabled");
        label.setAttribute("data-tooltip", ((typeof fMulerPre === "function") ? fMulerPre("Χρειάζεται ορατό το viewer " + kind + " σε αυτό το βήμα (άναψέ το [" + kind + "] πριν την αποθήκευση)", "Needs the " + kind + " viewer visible in this step (toggle [" + kind + "] before saving)") : ("Needs the " + kind + " viewer visible in this step (toggle [" + kind + "] before saving)")));
      }
      ctlCheck.onchange = function () {
        st.show = st.show || {};
        st.show.controls = st.show.controls || {};
        st.show.controls[kind] = ctlCheck.checked;
      };
      label.appendChild(ctlCheck);
      label.appendChild(document.createTextNode(" " + pair[0]));
      viewersRow.appendChild(label);
    });
    settingsBlock.appendChild(viewersRow);
    // Naming row: master visibility switch first (default checked), then the
    // three naming checkboxes. Master off disables the rest (values kept, so
    // re-check restores the prior ticks). Quiz steps force it on and hide it
    // (a quiz with hidden naming is unanswerable) — computed here because the
    // naming row is the first consumer.
    var _isQuizStep = !!(st.quiz && st.quiz.mode && st.quiz.mode !== "none");
    var nameRow = document.createElement("div");
    nameRow.className = "scShowRow scStepNameSettings";
    nameRow.setAttribute("data-sc-row", "naming");
    _addRowTitle(nameRow, "rowNaming", "Ονομασία");
    var namingLabel = document.createElement("label");
    namingLabel.className = "sshow";
    namingLabel.setAttribute("data-tooltip", ((typeof fMulerT === "function") ? fMulerT("showNamingTip") : "Show naming in presentation"));
    var namingCheck = document.createElement("input");
    namingCheck.type = "checkbox";
    namingCheck.setAttribute("data-sc-role", "naming");
    if (_isQuizStep) { st.show = st.show || {}; st.show.naming = true; }
    namingCheck.checked = _isQuizStep ? true : !(st.show && st.show.naming === false);
    if (_isQuizStep) { try { namingCheck.disabled = true; } catch (eND) {} }
    namingLabel.appendChild(namingCheck);
    namingLabel.appendChild(document.createTextNode(" " + ((typeof fMulerT === "function") ? fMulerT("showNaming") : "Εμφάνιση ονομασίας")));
    nameRow.appendChild(namingLabel);
    // Quiz steps: naming must stay visible (the task boxes live there), so the
    // master row is hidden instead of offering a switch that breaks the quiz.
    if (_isQuizStep) { try { namingLabel.style.display = "none"; } catch (eNH) {} }
    // Naming gear + panel.
    var nameCtlLabel = document.createElement("label");
    nameCtlLabel.className = "sshow";
    nameCtlLabel.setAttribute("data-tooltip", ((typeof fMulerT === "function") ? fMulerT("nameSettingsTip") : "Show the naming settings gear + panel in presentation"));
    var nameCtlCheck = document.createElement("input");
    nameCtlCheck.type = "checkbox";
    nameCtlCheck.setAttribute("data-sc-role", "name-settings");
    nameCtlCheck.checked = !!(st.show && st.show.nameSettings === true);
    nameCtlCheck.onchange = function () {
      st.show = st.show || {};
      st.show.nameSettings = nameCtlCheck.checked;
    };
    nameCtlLabel.appendChild(nameCtlCheck);
    nameCtlLabel.appendChild(document.createTextNode(" " + ((typeof fMulerT === "function") ? fMulerT("namingSettingsLower") : "Ρυθμίσεις ονομασίας")));
    nameRow.appendChild(nameCtlLabel);
    // Name-box interaction (user clicks only; stored highlight always
    // replays). Absent = allowed (legacy files); capture stores false.
    // Quiz steps force it on (task boxes must stay clickable) + lock it.
    var nameClickLabel = document.createElement("label");
    nameClickLabel.className = "sshow";
    nameClickLabel.setAttribute("data-tooltip", ((typeof fMulerT === "function") ? fMulerT("nameClickTip") : "Allow clicking the name boxes in presentation"));
    var nameClickCheck = document.createElement("input");
    nameClickCheck.type = "checkbox";
    nameClickCheck.setAttribute("data-sc-role", "name-click");
    if (_isQuizStep) { st.show = st.show || {}; st.show.nameClick = true; }
    nameClickCheck.checked = _isQuizStep ? true : !!(st.show && st.show.nameClick === true);
    nameClickCheck.onchange = function () {
      if (_isQuizStep) { try { nameClickCheck.checked = true; } catch (eQZ) {} return; }
      st.show = st.show || {};
      st.show.nameClick = nameClickCheck.checked;
    };
    nameClickLabel.appendChild(nameClickCheck);
    nameClickLabel.appendChild(document.createTextNode(" " + ((typeof fMulerT === "function") ? fMulerT("nameInteract") : "Διάδραση ονομασίας")));
    nameRow.appendChild(nameClickLabel);
    // Quiz steps: interaction is forced on (task boxes must stay clickable),
    // so the row is hidden rather than showing a locked checkbox.
    if (_isQuizStep) { try { nameClickLabel.style.display = "none"; } catch (eQH) {} }
    // Per-component eye toggles in presentation (Ορατότητα συνθετικών):
    // checked → the master eye switch starts lit and the small eye buttons
    // above each name box stay live during presentation (visibility itself
    // still comes from the stored hidden set); unchecked → master starts
    // unlit, click it to reveal the eyes (needs Ρυθμίσεις ονομασίας shown).
    // Molecule steps only — menu-only steps carry no naming.
    var nameEyeLabel = document.createElement("label");
    nameEyeLabel.className = "sshow";
    nameEyeLabel.setAttribute("data-tooltip", ((typeof fMulerT === "function") ? fMulerT("nameEyeTip") : "Show per-component eye toggles in presentation"));
    var nameEyeCheck = document.createElement("input");
    nameEyeCheck.type = "checkbox";
    nameEyeCheck.setAttribute("data-sc-role", "name-eye");
    nameEyeCheck.checked = !!(st.show && st.show.nameEye === true);
    if (!st.selectedMol) {
      nameEyeCheck.disabled = true;
      nameEyeLabel.classList.add("disabled");
      nameEyeLabel.setAttribute("data-tooltip", ((typeof fMulerT === "function") ? fMulerT("molOnlyNaming") : "Molecule steps only (this step carries no naming)"));
    }
    nameEyeCheck.onchange = function () {
      st.show = st.show || {};
      st.show.nameEye = nameEyeCheck.checked;
    };
    nameEyeLabel.appendChild(nameEyeCheck);
    nameEyeLabel.appendChild(document.createTextNode(" " + ((typeof fMulerT === "function") ? fMulerT("compVisibility") : "Ορατότητα συνθετικών")));
    nameRow.appendChild(nameEyeLabel);
    var _syncNameRow = function (write) {
      // Quiz steps: naming is structurally on (the task lives in the name
      // boxes) — never let a hidden/locked master write false.
      var on = _isQuizStep ? true : namingCheck.checked;
      if (write !== false) {
        st.show = st.show || {};
        st.show.naming = on;
      }
      [[nameCtlCheck, nameCtlLabel, false], [nameClickCheck, nameClickLabel, _isQuizStep], [nameEyeCheck, nameEyeLabel, !st.selectedMol]].forEach(function (t) {
        var chk = t[0], lbl = t[1], locked = t[2];
        var dis = !on || locked;
        chk.disabled = dis;
        if (lbl && lbl.classList) lbl.classList.toggle("disabled", dis);
      });
    };
    namingCheck.onchange = function () { _syncNameRow(true); };
    try { _syncNameRow(false); } catch (eSync) {}
    settingsBlock.appendChild(nameRow);
    // Menu grouping (presentation only, menu-carrying steps only): which
    // menu views the step offers. Μόρια = flat list (default); Τάξεις/Σειρές
    // classify the picked subset. 2+ checked → grouping switcher in
    // presentation; none → flat fallback. Pure molecule steps (no menu)
    // show no trace of this block.
    if (Array.isArray(st.menuSubset) && st.menuSubset.length > 1) {
      // Single-line set: title + 3 checkboxes share a nowrap wrapper so the
      // wrapping row can never split them across lines.
      var menuGroupsRow = document.createElement("div");
      menuGroupsRow.className = "scShowRow scMenuGroupsRow";
      menuGroupsRow.setAttribute("data-sc-row", "menu-groups");
      _addRowTitle(menuGroupsRow, "rowMenu", "Μενού");
      [[((typeof fMulerT === "function") ? fMulerT("moleculesPlural") : "Μόρια"), "molecules"], [((typeof fMulerT === "function") ? fMulerT("chemClasses") : "Χημικές Τάξεις"), "chemclass"], [((typeof fMulerT === "function") ? fMulerT("homolSeries") : "Ομόλογες Σειρές"), "series"]].forEach(function (pair) {
        var gLabel = document.createElement("label");
        gLabel.className = "sshow scMenuGroup";
        var gKind = pair[1];
        var gCheck = document.createElement("input");
        gCheck.type = "checkbox";
        gCheck.setAttribute("data-sc-role", "menu-group-" + gKind);
        // Stored state shown as-is (all-off is valid → flat fallback); only a
        // missing field (legacy) displays the molecules default.
        var _mgShown = Array.isArray(st.menuGroups) ? st.menuGroups : ["molecules"];
        gCheck.checked = _mgShown.indexOf(gKind) >= 0;
        gCheck.onchange = function () {
          var cur = Array.isArray(st.menuGroups) ? st.menuGroups.slice() : ["molecules"];
          // all-off is a valid stored state (renders the flat fallback);
          // the default only applies to fresh captures.
          var at = cur.indexOf(gKind);
          if (gCheck.checked && at < 0) cur.push(gKind);
          if (!gCheck.checked && at >= 0) cur.splice(at, 1);
          cur.sort(function (a, b) { return SCENARIO_MENU_GROUPS.indexOf(a) - SCENARIO_MENU_GROUPS.indexOf(b); });
          st.menuGroups = cur;
        };
        gLabel.appendChild(gCheck);
        gLabel.appendChild(document.createTextNode(" " + pair[0]));
        menuGroupsRow.appendChild(gLabel);
      });
      settingsBlock.appendChild(menuGroupsRow);
    }
    // Quiz settings row (v58 scenario quizzes): no quiz, no quiz settings.
    // Classic steps render nothing here so future quiz options (attempts,
    // hints, order) drop in without layout churn. Kept last: the quiz row
    // follows the menu-settings row when both are present.
    // Quiz settings row: always rendered. One master checkbox controls whether
    // the step is a quiz (replaces the Enable/Remove buttons, v58.34); quiz
    // steps show the gate toggle + the component editor where selected =
    // required, unselected = pre-solved.
    // v58.39: a legacy/menu-less molecule quiz created before the checkbox
    // stored `mol` is pinned here so it renders real tags. v58.44 extends this
    // to an empty/null marker left behind by an Update that cleared the menu:
    // a menu-less molecule step is never a deferred menu quiz. Explicit
    // `mol:""` on a menu-carrying step stays deferred.
    try {
      if (fScenarioQuizPinMolecule(st)) fScenarioSyncLegacy();
    } catch (eQmNorm) {}
    var quizRow = document.createElement("div");
    quizRow.className = "scShowRow scStepQuizSettings";
    quizRow.setAttribute("data-sc-row", "quiz");
    _addRowTitle(quizRow, "rowQuiz", "Κουίζ");
    // The same-molecule check is made inside onchange: a row rendered before
    // the author pressed Go would otherwise keep a stale mismatch (v58.36).
    var quizToggleLabel = document.createElement("label");
    quizToggleLabel.className = "sshow";
    quizToggleLabel.setAttribute("data-tooltip", ((typeof fMulerT === "function") ? fMulerT("quizToggleTip") : "Enable/disable the quiz on this step"));
    var quizToggle = document.createElement("input");
    quizToggle.type = "checkbox";
    quizToggle.setAttribute("data-sc-role", "quiz-enabled");
    quizToggle.checked = _isQuizStep;
    quizToggle.onchange = function () {
      try {
        // Preserve the expanded step row across the structural rebuild below
        // (checking/unchecking switches classic <-> quiz markup). v58.35
        var _rowIdx = "";
        var _wasOpen = false;
        try { _rowIdx = row.getAttribute("data-idx") || ""; } catch (eRIdx) {}
        try { _wasOpen = !row.classList.contains("collapsed"); } catch (eWo) {}
        if (quizToggle.checked) {
          // Menu-carrying steps are deferred quizzes: every picked molecule
          // quizzes all its capable comps (v58.37), so only a nominal primary
          // is stored. No capability/molecule guard here.
          var _menuNow = !st.selectedMol || (Array.isArray(st.menuSubset) && st.menuSubset.length > 1);
          if (_menuNow) {
            var _modeNow = "";
            try { _modeNow = (typeof window !== "undefined" && window.MulerQuizTarget) ? String(window.MulerQuizTarget) : ""; } catch (eMn2) { _modeNow = ""; }
            if (!_modeNow || _modeNow === "none") _modeNow = "compCarbonsCount";
            st.quiz = { kind: "nameComp", mode: _modeNow, mol: "", types: SCENARIO_QUIZ_TYPES.slice() };
            st.requireSolution = true;
            st.show = st.show || {};
            st.show.nameClick = true;
            st.show.naming = true;
          } else {
            // Compare now, not at render time (Go may have loaded the molecule
            // after this row was built).
            var _molNow = "";
            try { _molNow = (typeof selectedMol !== "undefined" && selectedMol) ? String(selectedMol) : ""; } catch (eMn) { _molNow = ""; }
            var _sameMolNow = !st.selectedMol || !!(_molNow && String(st.selectedMol) === _molNow);
            if (!_sameMolNow) {
              if (typeof fScenarioToast === "function") fScenarioToast(((typeof fMulerT === "function") ? fMulerT("quizGoFirst") : "Open the step first (Go) to load its molecule."));
              quizToggle.checked = false;
              return;
            }
            var _cap = (typeof fScenarioQuizCapableModes === "function") ? fScenarioQuizCapableModes() : [];
            if (!_cap.length) {
              if (typeof fScenarioToast === "function") fScenarioToast(((typeof fMulerT === "function") ? fMulerT("quizNoCapable") : "No components with atoms to quiz."));
              quizToggle.checked = false;
              return;
            }
            st.quiz = { kind: "nameComp", mode: String(_cap[0]), modes: _cap.slice(), modeLabels: fScenarioQuizModeLabelsFor(_cap, st), mol: String(st.selectedMol || _molNow) };
            st.requireSolution = true;
            st.show = st.show || {};
            st.show.nameClick = true;
            st.show.naming = true;
          }
        } else {
          st.quiz = null;
          try { delete st.requireSolution; } catch (eDel) {}
        }
        fScenarioSyncLegacy();
        fScenarioRenderList(scen.id);
        if (_wasOpen) {
          try {
            var _selRe = '.scenarioPanel[data-scenario-id="' + String(scen.id).replace(/"/g, "") + '"] .srow[data-idx="' + _rowIdx + '"]';
            var _rowRe = document.querySelector(_selRe);
            if (_rowRe) {
              _rowRe.classList.remove("collapsed");
              var _tbRe = _rowRe.querySelector(".scCollapse");
              if (_tbRe) {
                try { _tbRe.innerHTML = (window.MuLERIcons && window.MuLERIcons.minimize) || "▾"; } catch (eIcR) { _tbRe.textContent = "▾"; }
                _tbRe.setAttribute("aria-expanded", "true");
              }
            }
          } catch (eReopen) {}
        }
        if (typeof fScenarioToast === "function") {
          fScenarioToast(quizToggle.checked
            ? fMulerPre("Το κουίζ ενεργοποιήθηκε.", "Quiz enabled.")
            : fMulerPre("Το κουίζ αφαιρέθηκε — το βήμα είναι κλασικό.", "Quiz removed — step is classic now."));
        }
      } catch (eTgl) { try { quizToggle.checked = _isQuizStep; } catch (eTg2) {} }
    };
    quizToggleLabel.appendChild(quizToggle);
    quizToggleLabel.appendChild(document.createTextNode(" " + ((typeof fMulerT === "function") ? fMulerT("quizEnabled") : "Quiz enabled")));
    quizRow.appendChild(quizToggleLabel);
    // Menu-carrying quizzes are deferred: components differ per molecule, so
    // the drawer shows quiz types (read-only) instead of name tags (v58.37).
    // v58.44: use the same predicate as the master-checkbox handler — the
    // step shape decides, never `quiz.mol`. A stale/deferred marker must not
    // flip a molecule step to type chips (the checkbox recheck already uses
    // this rule, which is why it "fixed" the view).
    var _menuQuiz = !st.selectedMol || (Array.isArray(st.menuSubset) && st.menuSubset.length > 1);
    if (_isQuizStep) {
      var quizReqLabel = document.createElement("label");
      quizReqLabel.className = "sshow";
      quizReqLabel.setAttribute("data-tooltip", ((typeof fMulerT === "function") ? fMulerT("requireSolution") : "Απαίτηση λύσης κουίζ για συνέχεια"));
      var quizReqCheck = document.createElement("input");
      quizReqCheck.type = "checkbox";
      quizReqCheck.setAttribute("data-sc-role", "require-solution");
      quizReqCheck.checked = (st.requireSolution !== false);
      quizReqCheck.onchange = function () {
        st.requireSolution = quizReqCheck.checked;
      };
      quizReqLabel.appendChild(quizReqCheck);
      quizReqLabel.appendChild(document.createTextNode(" " + ((typeof fMulerT === "function") ? fMulerT("requireSolution") : "Απαίτηση λύσης")));
      quizRow.appendChild(quizReqLabel);
      // Component editor (v58.31): tags write quiz.modes directly, so no
      // solve-first authoring is needed. Unselected capable comps are derived
      // as pre-solved at apply (capable − required). Menu quizzes (v58.37)
      // show a read-only type summary instead.
      if (!_menuQuiz) (function (scenId, stepObj, stepIdx) {
        try {
          var _rowScope = fScenarioQuizScopeId(scenId, stepIdx);
          var _sameMolTag = true;
          try {
            _sameMolTag = !stepObj.selectedMol || (typeof selectedMol !== "undefined" && selectedMol && String(stepObj.selectedMol) === String(selectedMol));
          } catch (eSm3) { _sameMolTag = true; }
          // v58.46: keep the stored labels in sync with the real name boxes
          // (or the per-molecule cache) so stored/orphan tags never fall back
          // to generic type names ("main chain", "bond type").
          try {
            var _reqPre = (Object.prototype.toString.call(stepObj.quiz.modes) === "[object Array]" && stepObj.quiz.modes.length)
              ? stepObj.quiz.modes.slice()
              : ((stepObj.quiz.mode && stepObj.quiz.mode !== "none") ? [String(stepObj.quiz.mode)] : []);
            if (_reqPre.length) {
              var _labelsNow = fScenarioQuizModeLabelsFor(_reqPre, stepObj);
              if (_labelsNow.length === _reqPre.length) {
                stepObj.quiz.modeLabels = _labelsNow;
                fScenarioSyncLegacy();
              }
            }
          } catch (eLblNow) {}
          var comps = (typeof fScenarioQuizComponentList === "function") ? fScenarioQuizComponentList(stepObj, !_sameMolTag) : [];
          var req = (Object.prototype.toString.call(stepObj.quiz.modes) === "[object Array]" && stepObj.quiz.modes.length)
            ? stepObj.quiz.modes.slice()
            : ((stepObj.quiz.mode && stepObj.quiz.mode !== "none") ? [String(stepObj.quiz.mode)] : []);
          var wrap = document.createElement("div");
          wrap.className = "scQuizReq";
          wrap.setAttribute("data-sc-role", "quiz-requirements");
          var open = !!(typeof window !== "undefined" && window._scQuizReqOpen === true);
          var head = document.createElement("button");
          head.type = "button";
          head.className = "scQuizReqHead";
          head.setAttribute("data-sc-role", "quiz-req-toggle");
          head.setAttribute("aria-expanded", open ? "true" : "false");
          // (v59.04 removed the live-solve reader; the editor is settings-only.)
          // v59.04: the tag editor is settings-only. The author's live solved
          // state is not consulted here (it never edits a step).
          var _selectedCount = function () {
            var n = 0;
            var chainReq = req.indexOf("compCarbonsCount") >= 0;
            for (var ci2 = 0; ci2 < comps.length; ci2++) {
              var cm = comps[ci2];
              if (!cm || !cm.capable) continue;
              if (req.indexOf(cm.mode) >= 0 || (cm.locant && chainReq)) n++;
            }
            return n;
          };
          var _chainRequired = function () {
            return req.indexOf("compCarbonsCount") >= 0;
          };
          var _headTxt = function () {
            return ((typeof fMulerT === "function") ? fMulerT("quizComponents") : "Quiz components") + " " + _selectedCount() + "/" + comps.length + " " + (open ? "▾" : "▸");
          };
          head.textContent = _headTxt();
          var list = document.createElement("div");
          list.className = "scQuizReqList";
          list.style.display = open ? "" : "none";
          var _tagState = function (tag, comp) {
            try {
              var _locLocked = !!(comp.locant && _chainRequired());
              var _reqNow = (req.indexOf(comp.mode) >= 0) || _locLocked;
              var sel = _reqNow;
              // v58.39: an already-required hidden/atom-less comp stays
              // removable; only adding an incapable comp is blocked.
              var _removable = !comp.capable && _reqNow;
              try { tag.classList.toggle("selected", sel); } catch (eC1) {}
              try { tag.classList.toggle("free", !sel); } catch (eC2) {}
              try { tag.classList.toggle("chain-locked", _locLocked); } catch (eC3) {}
              try { tag.classList.toggle("removable", _removable); } catch (eC4) {}
              try { tag.disabled = !comp.capable && !_reqNow; } catch (eC5) {}
              tag.setAttribute("aria-pressed", sel ? "true" : "false");
              // v58.44: marker for the author-chosen start component.
              try { tag.classList.toggle("is-start", !!(stepObj.quiz.startMode && String(stepObj.quiz.startMode) === comp.mode)); } catch (eIs) {}
              var tip = comp.hidden
                ? ((typeof fMulerT === "function") ? fMulerT("quizTagHiddenTip") : "Hidden component — cannot be quizzed")
                : !comp.capable
                  ? ((typeof fMulerT === "function") ? fMulerT("quizTagIncapableTip") : "No atoms to quiz on this molecule")
                  : _locLocked
                    ? ((typeof fMulerT === "function") ? fMulerT("quizLocantNeedsChain") : "Needs the main chain in the quiz")
                    : sel
                      ? ((typeof fMulerT === "function") ? fMulerT("quizTagRequiredTip") : "Will be asked in the quiz")
                      : ((typeof fMulerT === "function") ? fMulerT("quizTagFreeTip") : "Will be shown solved");
              if (_removable) tip += ((typeof fMulerT === "function") ? " · " + fMulerT("quizTagRemoveTip") : " · click to remove");
              tag.setAttribute("data-tooltip", tip + " · " + comp.mode);
            } catch (eTs) {}
          };
          var _refreshTags = function () {
            try {
              var tags = list.querySelectorAll(".scQuizTag");
              for (var ti = 0; ti < tags.length; ti++) {
                (function (tag) {
                  var m = tag.getAttribute("data-mode") || "";
                  var base = null;
                  for (var xi = 0; xi < comps.length; xi++) { if (comps[xi].mode === m) { base = comps[xi]; break; } }
                  if (base) _tagState(tag, base);
                })(tags[ti]);
              }
            } catch (eRt) {}
          };
          var _toggleMode = function (mode) {
            try {
              // Number locants need the main chain in the quiz (v58.33).
              var _compDef = null;
              for (var cdi = 0; cdi < comps.length; cdi++) { if (comps[cdi].mode === mode) { _compDef = comps[cdi]; break; } }
              if (_compDef && _compDef.locant && _chainRequired()) {
                if (typeof fScenarioToast === "function") fScenarioToast(((typeof fMulerT === "function") ? fMulerT("quizLocantNeedsChain") : "Needs the main chain in the quiz"));
                return;
              }
              // v59.04: settings-only editor. Every capable tag toggles,
              // regardless of what the author has solved in free mode.
              var cur = (Object.prototype.toString.call(stepObj.quiz.modes) === "[object Array]") ? stepObj.quiz.modes.slice() : req.slice();
              var at = cur.indexOf(mode);
              if (at >= 0) {
                if (cur.length <= 1) {
                  if (typeof fScenarioToast === "function") fScenarioToast(((typeof fMulerT === "function") ? fMulerT("quizLastRequired") : "Keep at least one component in the quiz."));
                  return;
                }
                cur.splice(at, 1);
              } else cur.push(mode);
              // Chain still required: persist its locants with it.
              try {
                var _chainAfter = cur.indexOf("compCarbonsCount") >= 0;
                if (_chainAfter) {
                  for (var lpi = 0; lpi < comps.length; lpi++) {
                    if (comps[lpi].locant && comps[lpi].capable && cur.indexOf(comps[lpi].mode) < 0) cur.push(comps[lpi].mode);
                  }
                }
              } catch (eCy) {}
              // Keep the component list's name order.
              var order = [];
              for (var oi = 0; oi < comps.length; oi++) order.push(comps[oi].mode);
              cur.sort(function (a, b) { var ia = order.indexOf(a), ib = order.indexOf(b); if (ia < 0) ia = 999; if (ib < 0) ib = 999; return ia - ib; });
              stepObj.quiz.modes = cur;
              stepObj.quiz.modeLabels = fScenarioQuizModeLabelsFor(cur, stepObj);
              if (cur.indexOf(String(stepObj.quiz.mode)) < 0) stepObj.quiz.mode = cur[0];
              req = cur;
              fScenarioSyncLegacy();
              // In-place update: no list rebuild, so the step row stays open
              // and the drawer keeps its scroll.
              _refreshTags();
              try { _startSync(); } catch (eStartSync) {}
              head.textContent = _headTxt();
              try {
                var rowEl = (typeof fScenarioPanelFor === "function") ? fScenarioPanelFor(scenId) : null;
                var badge = rowEl ? rowEl.querySelector(".scQuizBadge") : null;
                if (badge) {
                  var _bt = ((typeof fMulerT === "function") ? fMulerT("quizStepBadge") : "Quiz step") + ": " + (stepObj.quiz.modeLabels || []).join(", ");
                  badge.setAttribute("data-tooltip", _bt);
                }
              } catch (eBadge) {}
            } catch (eTg) {}
          };
          // v58.44: author-chosen start component. None = Present starts
          // idle with the student prompt. Options are the required, capable,
          // unsolved comps only (a start comp must be part of the task).
          var startWrap = document.createElement("label");
          startWrap.className = "scQuizStart";
          startWrap.setAttribute("data-sc-role", "quiz-start-row");
          var startLabel = document.createElement("span");
          startLabel.className = "scQuizStartLabel";
          startLabel.textContent = ((typeof fMulerT === "function") ? fMulerT("quizStartComp") : "Start component:");
          var startSel = document.createElement("select");
          startSel.className = "scQuizStartSelect";
          startSel.setAttribute("data-sc-role", "quiz-start");
          startSel.setAttribute("data-tooltip", ((typeof fMulerT === "function") ? fMulerT("quizStartTip") : "Component pre-selected when the step starts. None lets the student choose."));
          var _startSync = function () {
            try {
              var curStart = (stepObj.quiz && stepObj.quiz.startMode) ? String(stepObj.quiz.startMode) : "";
              // Rebuild: None + required, capable, unsolved comps.
              startSel.innerHTML = "";
              var noneOpt = document.createElement("option");
              noneOpt.value = "";
              noneOpt.textContent = ((typeof fMulerT === "function") ? fMulerT("quizStartNone") : "None — student chooses");
              startSel.appendChild(noneOpt);
              var startOk = false;
              for (var si = 0; si < comps.length; si++) {
                var cm = comps[si];
                if (!cm || !cm.capable) continue;
                if (req.indexOf(cm.mode) < 0) continue;
                var op = document.createElement("option");
                op.value = cm.mode;
                op.textContent = cm.label || cm.mode;
                startSel.appendChild(op);
                if (curStart && curStart === cm.mode) startOk = true;
              }
              if (!curStart || !startOk) {
                if (curStart) {
                  try { delete stepObj.quiz.startMode; } catch (eDelS) {}
                  fScenarioSyncLegacy();
                  try { _refreshTags(); } catch (eRTagS) {}
                }
                startSel.value = "";
              } else startSel.value = curStart;
            } catch (eSS) {}
          };
          startSel.onchange = function () {
            try {
              var v = String(startSel.value || "");
              if (!v) { try { delete stepObj.quiz.startMode; } catch (eDelS2) {} }
              else stepObj.quiz.startMode = v;
              fScenarioSyncLegacy();
              _refreshTags();
            } catch (eSC) {}
          };
          startWrap.appendChild(startLabel);
          startWrap.appendChild(startSel);
          for (var ci = 0; ci < comps.length; ci++) {
            (function (comp) {
              var tag = document.createElement("button");
              tag.type = "button";
              tag.className = "scQuizTag" + (comp.capable ? "" : " incapable") + (comp.orphan ? " orphan" : "");
              tag.setAttribute("data-sc-role", "quiz-mode-" + comp.mode);
              tag.setAttribute("data-mode", comp.mode);
              tag.disabled = !comp.capable;
              tag.textContent = comp.label || comp.mode;
              _tagState(tag, comp);
              tag.onclick = function (ev) {
                try { if (ev && ev.preventDefault) ev.preventDefault(); if (ev && ev.stopPropagation) ev.stopPropagation(); } catch (e0) {}
                _toggleMode(comp.mode);
              };
              list.appendChild(tag);
            })(comps[ci]);
          }
          head.onclick = function (ev) {
            try { if (ev && ev.preventDefault) ev.preventDefault(); if (ev && ev.stopPropagation) ev.stopPropagation(); } catch (e0) {}
            open = !open;
            try { if (typeof window !== "undefined") window._scQuizReqOpen = open; } catch (eO) {}
            list.style.display = open ? "" : "none";
            head.setAttribute("aria-expanded", open ? "true" : "false");
            head.textContent = _headTxt();
          };
          wrap.appendChild(head);
          wrap.appendChild(list);
          quizRow.appendChild(wrap);
          quizRow.appendChild(startWrap);
          _startSync();
        } catch (eQr) {}
      })(scen.id, st, i);
      else {
        // Menu quiz: switchable type chips + per-molecule pre-solved tuning.
        try {
          var mWrap = document.createElement("div");
          mWrap.className = "scQuizReq scQuizMenuReq";
          mWrap.setAttribute("data-sc-role", "quiz-requirements");
          var mHead = document.createElement("div");
          mHead.className = "scQuizReqHeadStatic";
          mHead.textContent = ((typeof fMulerT === "function") ? fMulerT("quizTypes") : "Quiz types");
          mWrap.appendChild(mHead);
          var mHint = document.createElement("div");
          mHint.className = "scQuizMenuHint";
          mHint.textContent = ((typeof fMulerT === "function") ? fMulerT("quizMenuHint") : "Applies to every picked molecule · solve components with Go to exempt");
          mWrap.appendChild(mHint);
          var mList = document.createElement("div");
          mList.className = "scQuizReqList";
          var mTypes = SCENARIO_QUIZ_TYPES.slice();
          var mSel = (Object.prototype.toString.call(st.quiz.types) === "[object Array]" && st.quiz.types.length)
            ? st.quiz.types.slice()
            : SCENARIO_QUIZ_TYPES.slice();
          var mChipLabels = {
            mainChain: ["κύρια αλυσίδα", "main chain"],
            locant: ["θέσεις", "locants"],
            bondType: ["τύπος δεσμού", "bond type"],
            bondPos: ["θέση δεσμού", "bond position"],
            fg: ["χαρακτηριστική ομάδα", "functional group"],
            groupLocants: ["θέσεις ομάδας", "group locants"],
            branch: ["διακλαδώσεις", "branches"],
            substituent: ["υποκαταστάτες", "substituents"],
          };
          var _mLocantKeys = { locant: true, bondPos: true, groupLocants: true };
          var _mChainLocked = function () { return mSel.indexOf("mainChain") >= 0; };
          var _mChipState = function (chip, key) {
            try {
              var locked = !!_mLocantKeys[key] && _mChainLocked();
              var sel = (mSel.indexOf(key) >= 0) || locked;
              chip.classList.toggle("selected", sel);
              chip.classList.toggle("free", !sel);
              chip.classList.toggle("chain-locked", locked);
              chip.setAttribute("aria-pressed", sel ? "true" : "false");
              var tipKey = locked ? "quizLocantNeedsChain" : (sel ? "quizTagRequiredTip" : "quizTagFreeTip");
              var tip = ((typeof fMulerT === "function") ? fMulerT(tipKey) : (locked ? "Needs the main chain in the quiz" : (sel ? "Will be asked in the quiz" : "Will be shown solved")));
              chip.setAttribute("data-tooltip", tip + " · " + ((typeof fMulerT === "function") ? fMulerT("quizPerMolecule") : "per molecule"));
            } catch (eMs) {}
          };
          var _mRefresh = function () {
            try {
              var chips = mList.querySelectorAll(".scQuizTag.type");
              for (var cj = 0; cj < chips.length; cj++) {
                (function (ch) { _mChipState(ch, ch.getAttribute("data-type") || ""); })(chips[cj]);
              }
            } catch (eMr) {}
          };
          for (var mti = 0; mti < mTypes.length; mti++) {
            (function (key) {
              var chip = document.createElement("button");
              chip.type = "button";
              chip.className = "scQuizTag type";
              chip.setAttribute("data-sc-role", "quiz-type-" + key);
              chip.setAttribute("data-type", key);
              var pair = mChipLabels[key] || [key, key];
              var en = false;
              try { en = (typeof fMulerIsEN === "function") && fMulerIsEN(); } catch (eLg) { en = false; }
              chip.textContent = en ? pair[1] : pair[0];
              _mChipState(chip, key);
              chip.onclick = function (ev) {
                try { if (ev && ev.preventDefault) ev.preventDefault(); if (ev && ev.stopPropagation) ev.stopPropagation(); } catch (e0) {}
                try {
                  if (_mLocantKeys[key] && _mChainLocked()) {
                    if (typeof fScenarioToast === "function") fScenarioToast(((typeof fMulerT === "function") ? fMulerT("quizLocantNeedsChain") : "Needs the main chain in the quiz"));
                    return;
                  }
                  var at2 = mSel.indexOf(key);
                  if (at2 >= 0) {
                    if (mSel.length <= 1) {
                      if (typeof fScenarioToast === "function") fScenarioToast(((typeof fMulerT === "function") ? fMulerT("quizLastRequired") : "Keep at least one component in the quiz."));
                      return;
                    }
                    mSel.splice(at2, 1);
                    // Freeing the chain also frees its locked locants/positions.
                    if (key === "mainChain") {
                      ["locant", "bondPos", "groupLocants"].forEach(function (lk) {
                        var lci = mSel.indexOf(lk);
                        if (lci >= 0) mSel.splice(lci, 1);
                      });
                    }
                  } else {
                    mSel.push(key);
                    // Chain selected ⇒ locants/positions required with it.
                    if (key === "mainChain") {
                      ["locant", "bondPos", "groupLocants"].forEach(function (lk) {
                        if (mSel.indexOf(lk) < 0) mSel.push(lk);
                      });
                    }
                  }
                  // The cascade must not leave a zero-type menu quiz: empty
                  // types would be read as legacy all-capable at runtime.
                  if (!mSel.length) {
                    if (typeof fScenarioToast === "function") fScenarioToast(((typeof fMulerT === "function") ? fMulerT("quizLastRequired") : "Keep at least one component in the quiz."));
                    return;
                  }
                  mSel.sort(function (a, b) { return SCENARIO_QUIZ_TYPES.indexOf(a) - SCENARIO_QUIZ_TYPES.indexOf(b); });
                  st.quiz.types = mSel.slice();
                  fScenarioSyncLegacy();
                  _mRefresh();
                } catch (eTg2) {}
              };
              mList.appendChild(chip);
            })(mTypes[mti]);
          }
          mWrap.appendChild(mList);
          quizRow.appendChild(mWrap);
        } catch (eMq) {}
      }
    }
    settingsBlock.appendChild(quizRow);
    // Class-bound step actions (order-free): Go previews, Present jumps
    // straight into presentation at this step, the rest edit/reorder/delete.
    (function (scenId, idx) {
      var goBtn = row.querySelector(".scGo");
      var presentBtn = row.querySelector(".scPresentStep");
      var updBtn = row.querySelector(".scUpdate");
      var dupBtn = row.querySelector(".scDupe");
      var upBtn = row.querySelector(".scUp");
      var downBtn = row.querySelector(".scDown");
      var delBtn = row.querySelector(".delete");
      if (goBtn) goBtn.onclick = function () {
        if (scenId && scenId !== MuLERMoCScenario.activeId) fScenarioSetActive(scenId);
        fScenarioGo(idx);
      };
      if (presentBtn) presentBtn.onclick = function () {
        fScenarioAuthorPreviewBegin(scenId, idx);
      };
      if (updBtn) updBtn.onclick = function () {
        fScenarioUpdateStep(scenId, idx);
      };
      if (dupBtn) dupBtn.onclick = function () {
        fScenarioDuplicateStep(scenId, idx);
      };
      if (upBtn) upBtn.onclick = function () {
        if (idx === 0) return;
        var s = fScenarioGet(scenId) || fScenarioActive();
        s.steps.splice(idx - 1, 0, s.steps.splice(idx, 1)[0]);
        fScenarioRenumber(scenId);
      };
      if (downBtn) downBtn.onclick = function () {
        var s = fScenarioGet(scenId) || fScenarioActive();
        if (idx >= s.steps.length - 1) return;
        s.steps.splice(idx + 1, 0, s.steps.splice(idx, 1)[0]);
        fScenarioRenumber(scenId);
      };
      if (delBtn) delBtn.onclick = function () {
        fScenarioConfirm(((typeof fMulerPre === "function") ? fMulerPre("Διαγραφή βήματος ", "Delete step ", st.n + ";") : ("Διαγραφή βήματος " + st.n + ";")), function () {
          var s = fScenarioGet(scenId) || fScenarioActive();
          s.steps.splice(idx, 1);
          fScenarioRenumber(scenId);
        });
      };
    })(scen.id, i);
    row.addEventListener("dragstart", function (ev) { fScenarioStepDragStart(ev, scen.id); });
    row.addEventListener("dragover", function (ev) { fScenarioStepDragOver(ev); });
    row.addEventListener("dragleave", function () {
      row.classList.remove("drag-over-before", "drag-over-after");
    });
    row.addEventListener("drop", function (ev) { fScenarioStepDrop(ev, scen.id); });
    row.addEventListener("dragend", function () { fScenarioStepDragEnd(scen.id); });
    box.appendChild(row);
  });
  // empty-cap states (scNew + per-panel Delete) follow every render
  fScenarioSyncNewDeleteUi();
}

// ── per-step drag reorder (authoring, desktop HTML5 DnD) ───────────────────
// Dedicated ⠿ grip arms the row drag (see grip mousedown above); Up/Down
// buttons remain the touch/keyboard fallback. Drop reuses the splice +
// fScenarioRenumber path so numbering/count/legacy stay single-sourced.
function fScenarioStepDragStart(ev, scenId) {
  var row = ev && ev.currentTarget;
  // Only allow drags initiated from the grip handle.
  if (!row || (ev.target && ev.target.closest && !ev.target.closest(".scDragHandle") &&
    ev.target !== row)) {
    if (ev.preventDefault) ev.preventDefault();
    return;
  }
  var idx = row.getAttribute("data-idx");
  try {
    if (ev.dataTransfer) {
      ev.dataTransfer.setData("text/plain", String(idx));
      ev.dataTransfer.effectAllowed = "move";
    }
  } catch (e) { /* Firefox requires setData; ignore failures */ }
  window._scDragFrom = { scenId: scenId, idx: parseInt(idx, 10) };
  if (row.classList) row.classList.add("dragging");
}

function fScenarioStepDragOver(ev) {
  if (ev.preventDefault) ev.preventDefault();
  try {
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = "move";
  } catch (e) { /* noop */ }
  var row = ev && ev.currentTarget;
  if (!row || !row.parentNode) return false;
  var kids = row.parentNode.querySelectorAll(".srow");
  for (var k = 0; k < kids.length; k++) {
    if (kids[k] !== row && kids[k].classList) {
      kids[k].classList.remove("drag-over-before", "drag-over-after");
    }
  }
  var rect = null;
  try {
    rect = row.getBoundingClientRect();
  } catch (e) { rect = null; }
  var after = false;
  if (rect && ev.clientY) after = (ev.clientY - rect.top) > (rect.height / 2);
  if (row.classList) {
    row.classList.toggle("drag-over-before", !after);
    row.classList.toggle("drag-over-after", after);
  }
  return false;
}

function fScenarioStepDrop(ev, scenId) {
  if (ev.preventDefault) ev.preventDefault();
  if (ev.stopPropagation) ev.stopPropagation();
  var from = window._scDragFrom && window._scDragFrom.scenId === scenId
    ? window._scDragFrom.idx : NaN;
  if (isNaN(from)) {
    try {
      from = parseInt(ev.dataTransfer && ev.dataTransfer.getData("text/plain"), 10);
    } catch (e) { from = NaN; }
  }
  var row = ev && ev.currentTarget;
  var toRow = row ? parseInt(row.getAttribute("data-idx"), 10) : NaN;
  fScenarioStepDragEnd(scenId, true);
  if (isNaN(from) || isNaN(toRow)) return false;
  var after = row.classList && row.classList.contains("drag-over-after");
  // Fallback when classes were cleared: use pointer midpoint.
  if (!row.classList.contains("drag-over-before") && !after) {
    try {
      var r = row.getBoundingClientRect();
      after = ev.clientY && (ev.clientY - r.top) > (r.height / 2);
    } catch (e) { after = false; }
  }
  if (from === toRow) return false;
  var s = (scenId && fScenarioGet(scenId)) || fScenarioActive();
  if (!s || !s.steps || from < 0 || from >= s.steps.length) return false;
  var to = toRow + (after ? 1 : 0);
  // Remember scroll + focus: Renumber does a full .scSteps rebuild.
  var panel = scenId && fScenarioPanelFor(scenId);
  var drawer = panel && panel.querySelector(".scenarioDrawer");
  var scTop = drawer ? drawer.scrollTop : null;
  var moved = s.steps.splice(from, 1)[0];
  if (from < to) to--;
  if (to < 0) to = 0;
  if (to > s.steps.length) to = s.steps.length;
  s.steps.splice(to, 0, moved);
  fScenarioRenumber(scenId);
  // Restore scroll, focus the moved grip, announce.
  try {
    var p2 = scenId && fScenarioPanelFor(scenId);
    var d2 = p2 && p2.querySelector(".scenarioDrawer");
    if (d2 && scTop !== null) d2.scrollTop = scTop;
    var box2 = p2 && p2.querySelector(".scSteps");
    var newRow = box2 && box2.querySelectorAll(".srow")[to];
    var g2 = newRow && newRow.querySelector(".scDragHandle");
    if (g2 && g2.focus) g2.focus();
  } catch (e) { /* focus/scroll best-effort */ }
  if (typeof fScenarioToast === "function") {
    fScenarioToast("Step moved to position " + (to + 1) + ".");
  }
  window._scDragFrom = null;
  return false;
}

function fScenarioStepDragEnd(scenId, keepData) {
  var rows = document.querySelectorAll(
    (scenId ? ".scenarioPanel[data-scenario-id='" + scenId + "'] " : "") + ".srow");
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].classList) {
      rows[i].classList.remove("dragging", "drag-over-before", "drag-over-after");
    }
    rows[i].setAttribute("draggable", "false");
  }
  if (!keepData) window._scDragFrom = null;
}

function fScenarioRenderList(id) {
  if (id) {
    var one = fScenarioGet(id);
    if (one) fScenarioRenderOne(one);
    fScenarioSyncLegacy();
    return;
  }
  MuLERMoCScenario.scenarios.forEach(fScenarioRenderOne);
  fScenarioSyncLegacy();
}

function fScenarioRenumber(id) {
  var s = (id && fScenarioGet(id)) || fScenarioActive();
  s.steps.forEach(function (st, i) {
    st.n = i + 1;
  });
  if (s.index >= s.steps.length) {
    s.index = Math.max(0, s.steps.length - 1);
  }
  fScenarioSyncLegacy();
  fScenarioRenderList(s.id);
}

  function fScenarioPlayUi() {
  var ps = fScenarioPresent();
  var st = ps.steps[ps.index];
  var pos = document.getElementById("scPos");
  if (pos) {
    var position = ps.steps.length ? ps.index + 1 + "/" + ps.steps.length : "0/0";
    var previewLabel = (typeof fMulerPre === "function") ? fMulerPre("Δοκιμή", "Preview", "") : "Δοκιμή";
    var previewing = fScenarioIsAuthorPreview(ps);
    pos.textContent = position;
    pos.classList.toggle("scAuthorPreview", previewing);
    if (previewing) {
      var label = document.createElement("span");
      label.className = "scAuthorPreviewLabel";
      label.textContent = previewLabel + " ";
      pos.insertBefore(label, pos.firstChild);
    }
  }
  var ti = document.getElementById("scStepTitle");
  if (ti) ti.textContent = st ? st.n + ". " + (st.title || "") : "";
  var no = document.getElementById("scStepNote");
  if (no) {
    no.textContent = st && window.MuLERMoCNote && MuLERMoCNote.toPlainText
      ? MuLERMoCNote.toPlainText(st.note, st.noteFormat, false)
      : String((st && st.note) || "").replace(/<[^>]*>/g, "").trim();
  }
  // Present identity, full left: scenario name followed by the author
  // (textContent only — both are free-typed). Runs on begin + every step
  // turn, so renames always arrive with the next presentation.
  try {
    var idEl = document.getElementById("scScenarioId");
    if (idEl) {
      var sc = (ps && ps.id && typeof fScenarioGet === "function") ? fScenarioGet(ps.id) : null;
      var title = (sc && sc.title) || "";
      var author = (typeof fScenarioValidAuthor === "function")
        ? fScenarioValidAuthor(sc && sc.author)
        : (String((sc && sc.author) || "").trim() || "Unknown");
      while (idEl.firstChild) idEl.removeChild(idEl.firstChild);
      var tSpan = document.createElement("span");
      tSpan.className = "scScenarioIdTitle";
      tSpan.textContent = title;
      var sep = document.createElement("span");
      sep.className = "scScenarioIdSep";
      sep.setAttribute("aria-hidden", "true");
      sep.textContent = " · ";
      var aSpan = document.createElement("span");
      aSpan.className = "scScenarioIdAuthor";
      aSpan.textContent = author;
      idEl.appendChild(tSpan);
      idEl.appendChild(sep);
      idEl.appendChild(aSpan);
      idEl.setAttribute("title", title + " · " + author);
    }
  } catch (eId) { /* present identity best-effort */ }
  // This path also refreshes the controls after a quiz answer; it never applies
  // a snapshot, so answers/retries preserve the live molecule and viewer state.
  var next = document.getElementById("scNext");
  var blocked = !!MuLERMoCScenario.checkpointPreparation;
  if (!blocked && MuLERMoCScenario.present && fScenarioHasCheckpoints(ps)) {
    try {
      var checkpointApi = fScenarioCheckpointApi(ps);
      blocked = ps.index < ps.steps.length - 1 &&
        fScenarioResolveCheckpointTarget(ps, ps.index + 1) <= ps.index;
      checkpointApi.onStep(ps, ps.index);
    } catch (eCheckpoint) {
      blocked = true;
      fScenarioCheckpointError(eCheckpoint);
    }
  }
  if (!blocked) fScenarioClearCheckpointNotice();
  if (next) {
    next.disabled = blocked;
    next.setAttribute("aria-disabled", blocked ? "true" : "false");
  }
}

// ── Go/Jump pick alignment (authoring) ───────────────────────────────────
// After a successful authoring preview the live pick mirrors the step, so a
// Go → tweak → Update round-trip keeps the menu: steps carrying a subset
// (menu-only, or molecule+menu) restore picks with pick mode on; menu-less
// molecule steps clear picks with pick mode off. Silent by design (unlike
// the pick-toggle path, which toasts on clear). Presentation navigation
// (Prev/Next/Play/deep links) never touches picks.
function fScenarioGoAlignPick(step) {
  if (MuLERMoCScenario.present || !MuLERMoCScenario.authoring || !step) return;
  var act = fScenarioActive();
  if (!act) return;
  var subset = Array.isArray(step.menuSubset) ? step.menuSubset : [];
  var known = [];
  var dropped = 0;
  for (var k = 0; k < subset.length; k++) {
    var mol = subset[k];
    if (mol && typeof nameExamples !== "undefined" && nameExamples[mol]) {
      if (known.indexOf(mol) < 0) known.push(mol);
    } else if (mol) {
      dropped++;
    }
  }
  var wantPick = known.length > 1;
  act.menuPick = wantPick ? known : [];
  MuLERMoCScenario.menuPickMode = wantPick;
  fScenarioSyncLegacy();
  fScenarioPaintPickUi();
  if (dropped > 0) fScenarioToast("Dropped " + dropped + " unknown molecule(s) from the step menu.");
}

// Opening a collapsed step previews it too (same path as .scGo). Closing,
// editing or action-button clicks never re-apply a stored step.
function fScenarioRowGo(row) {
  try {
    if (!row || !row.getAttribute) return;
    var idx = parseInt(row.getAttribute("data-idx"), 10);
    if (!(idx >= 0)) return;
    var panel = (row.closest) ? row.closest(".scenarioPanel") : null;
    var sid = (panel && panel.getAttribute) ? String(panel.getAttribute("data-scenario-id") || "") : "";
    if (sid && sid !== MuLERMoCScenario.activeId) fScenarioSetActive(sid);
    fScenarioGo(idx);
  } catch (e) {}
}

function fScenarioGo(i) {
  var ps = fScenarioPresent();
  if (!ps.steps.length) return;
  i = typeof i === "number" && isFinite(i) ? Math.floor(i) : 0;
  if (i < 0) i = 0;
  if (i >= ps.steps.length) i = ps.steps.length - 1;
  if (!MuLERMoCScenario.present) fScenarioCancelCheckpointPreparation();
  if (MuLERMoCScenario.present) {
    // Native quizzes require sequential forward navigation during a run.
    // A checkpoint-only lesson resolves a jump against its stored receipts.
    if (i > ps.index + 1) {
      var hasNativeQuiz = ps.steps.some(function (step) {
        return step.quiz && step.quiz.mode && step.quiz.mode !== "none";
      });
      if (hasNativeQuiz) i = ps.index + 1;
    }
    if (!fScenarioNavAllowed(i)) {
      try { history.replaceState(null, "", "#step=" + (ps.index + 1)); } catch (eHash) {}
      return;
    }
    var requested = i;
    try {
      if (fScenarioPrepareCheckpointTarget(ps, requested, function () { fScenarioGo(requested); })) return;
      i = fScenarioResolveCheckpointTarget(ps, requested);
    } catch (eCheckpoint) {
      fScenarioCheckpointError(eCheckpoint);
      return;
    }
    var applied = MuLERMoCScenario.checkpointApplied;
    if (i !== requested && i === ps.index && applied && applied.scenario === ps && applied.index === i) {
      // A blocked Next/hash jump at the current checkpoint updates only quiz
      // chrome. Reapplying the snapshot would reset zoom/highlights/camera.
      try { history.replaceState(null, "", "#step=" + (i + 1)); } catch (eHash) { /* file:// */ }
      fScenarioPlayUi();
      fScenarioCheckpointNotice("Λύσε το σύντομο κουίζ για να συνεχίσεις.");
      return;
    }
  }
  ps.index = i;
  // v58.39: authoring quiz progress follows the previewed row; Present uses
  // its own scenario#step scope in fMulerQuizScopeKey().
  try {
    if (!MuLERMoCScenario.present) {
      window.__mulerQuizAuthoringScope = fScenarioQuizScopeId(MuLERMoCScenario.activeId, i);
    }
  } catch (eQS) {}
  fScenarioSyncLegacy();
  try {
    history.replaceState(null, "", "#step=" + (i + 1));
  } catch (e) {
    /* file:// */
  }
  // Fail loud: never show a half-applied step as if it worked.
  var ok = false;
  try {
    ok = !!fScenarioApply(ps.steps[i]);
  } catch (e) {
    ok = false;
  }
  if (!ok) {
    if (window.fLessonLoadingDone) window.fLessonLoadingDone(true);
    fScenarioToast("Could not apply step " + (i + 1) + ".");
    return;
  }
  if (MuLERMoCScenario.present) MuLERMoCScenario.checkpointApplied = { scenario: ps, index: i };
  try {
    fScenarioGoAlignPick(ps.steps[i]);
  } catch (e) {
    /* pick alignment best-effort */
  }
  // Authoring preview: fScenarioChrome hides nothing while !present, so the
  // viewer buttons/bars would keep the live states. Mirror the step's
  // viewers onto the chrome (panes + [2D][3D] actives + control bars), the
  // same helper Exit uses. Presentation navigation skips this (chrome path).
  try {
    if (!MuLERMoCScenario.present && MuLERMoCScenario.authoring) {
      var _st = ps.steps[i];
      fScenarioRestoreChrome(_st && _st.show ? _st.show.viewers : null);
    }
  } catch (e) {
    /* viewer alignment best-effort */
  }
  fScenarioPlayUi();
  fScenarioRenderPresentMenu();
  if (window.fLessonLoadingDone) window.fLessonLoadingDone(false);
}

// ── per-step Update (authoring): Go → tweak live view → Update ───────────
// Captures the current live view via fScenarioCapture() and overwrites the
// stored view snapshot at scen.steps[idx]. Authored layer is preserved:
// title, optional titleLogo, note, styleText.fontSizePx/textWidthPx/columns, and the drawer chrome checkboxes
// (show.controls.2D/3D, show.naming, show.nameSettings, show.nameClick, show.nameEye). Everything visual is refreshed:
// selectedMol, mode2D, mainChainMode, etherNamingMode, nameAnalysisMode
// (clicked name-box highlight), selectedRule, style2D (atom colors, color
// mode, zigzag, zoom), styleName (box/cross/etherNaming/panelOpen), styleHighlight,
// show.nameExpanded (live expand state), audio, view3D (style/spin/showH/atomSymbols/moveto), menuSubset +
// show.menu/show.viewers, menuGroups (Ταξινομήσεις Μένου). No schema change
// (scenarioVersion stays 1).
function fScenarioUpdateStep(scenId, idx) {
  if (scenId && scenId !== MuLERMoCScenario.activeId) fScenarioSetActive(scenId);
  var s = (scenId && fScenarioGet(scenId)) || fScenarioActive();
  if (!s || !s.steps || idx < 0 || idx >= s.steps.length) return;
  var old = s.steps[idx];
  // v58.39: capture reads/writes this row's solved scope.
  try { window.__mulerQuizAuthoringScope = fScenarioQuizScopeId(s.id, idx); } catch (eSc) {}
  var fresh = fScenarioCapture();
  if (!fresh) return; // capture already toasted the reason; no partial overwrite
  var oldKind = !old.selectedMol ? "menu" : "mol";
  var newKind = !fresh.selectedMol ? "menu" : "mol";
  var oldSub = Array.isArray(old.menuSubset) ? old.menuSubset.slice().sort().join("|") : "";
  var newSub = Array.isArray(fresh.menuSubset) ? fresh.menuSubset.slice().sort().join("|") : "";
  // Preserve the authored layer: step identity, heading + text (+ text
  // size), per-step chrome permissions. These are edited directly in the
  // drawer at any time.
  fresh.n = old.n;
  fresh.nameBoxLayout = fScenarioValidNameBoxLayout(old.nameBoxLayout, old);
  fresh.title = old.title;
  var titleLogo = fScenarioValidTitleLogo(old.titleLogo);
  if (titleLogo) fresh.titleLogo = titleLogo;
  else delete fresh.titleLogo;
  fresh.note = old.note;
  fresh.noteFormat = old.noteFormat === "html" ? "html" : "text";
  if (old.styleName && Object.prototype.hasOwnProperty.call(old.styleName, "disabled")) {
    fresh.styleName.disabled = fScenarioValidDisabledNameComps(old.styleName.disabled);
  }
  if (Object.prototype.hasOwnProperty.call(old, "checkpoint")) {
    try {
      fresh.checkpoint = fScenarioCheckpointApi(s).validateCheckpoint(old.checkpoint);
    } catch (eCheckpoint) {
      fScenarioCheckpointError(eCheckpoint);
      return;
    }
  }
  fresh.styleText = {
    fontSizePx: fScenarioValidFontSizePx(old.styleText ? old.styleText.fontSizePx : null),
    textWidthPx: fScenarioValidTextWidthPx(old.styleText ? old.styleText.textWidthPx : null),
    columns: fScenarioValidColumns(old.styleText ? old.styleText.columns : null),
    position: fScenarioValidTextPosition(old.styleText ? old.styleText.position : null)
  };
  fresh.show = fresh.show || {};
  var oldShow = old.show || {};
  fresh.show.controls = oldShow.controls
    ? { "2D": !!oldShow.controls["2D"], "3D": !!oldShow.controls["3D"] }
    : { "2D": false, "3D": false };
  fresh.show.nameSettings = oldShow.nameSettings === true;
  fresh.show.naming = oldShow.naming !== false;
  fresh.show.nameClick = oldShow.nameClick === true;
  fresh.show.nameEye = oldShow.nameEye === true;
  if (Object.prototype.hasOwnProperty.call(oldShow, "alkoxyRule")) {
    fresh.show.alkoxyRule = oldShow.alkoxyRule === true;
  }
  if (Object.prototype.hasOwnProperty.call(oldShow, "chainNavigation")) {
    fresh.show.chainNavigation = oldShow.chainNavigation === true;
  }
  if (Object.prototype.hasOwnProperty.call(oldShow, "numberingDirection")) {
    fresh.show.numberingDirection = oldShow.numberingDirection === true;
    // Presentation chrome can hide 3D while the free-browse toggle stays on.
    // Capture must not invalidate this step's authored 2D-only comparison.
    if (MuLERMoCScenario.present && oldShow.numberingDirection === true &&
        oldShow.viewers && oldShow.viewers["2D"] !== false && oldShow.viewers["3D"] === false) {
      fresh.show.viewers = Object.assign({}, oldShow.viewers);
    }
  }
  // Preserve the authored quiz settings during Update. A live capture may
  // change the primary mode, while the drawer owns required modes and types.
  // The drawer also owns explicit removal of a quiz.
  var _quizKept = false;
  try {
    if (fresh.quiz) {
      if (typeof old.requireSolution !== "undefined") fresh.requireSolution = !!old.requireSolution;
      fresh.show.nameClick = true;
      fresh.show.naming = true;
      try {
        // v59.04: the drawer tags are authoritative for an existing quiz step.
        // A capture (solved or not) never rewrites the authored required set,
        // and the author's live solve state is not part of the step.
        if (old.quiz && Object.prototype.toString.call(old.quiz.modes) === "[object Array]" && old.quiz.modes.length) {
          fresh.quiz.modes = old.quiz.modes.slice();
          fresh.quiz.modeLabels = (Object.prototype.toString.call(old.quiz.modeLabels) === "[object Array]" && old.quiz.modeLabels.length === fresh.quiz.modes.length)
            ? old.quiz.modeLabels.slice()
            : fScenarioQuizModeLabelsFor(fresh.quiz.modes, fresh);
        }
        // Menu quizzes store types, not modes: preserve the authored type
        // subset across Update.
        if (old.quiz && Object.prototype.toString.call(old.quiz.types) === "[object Array]" && old.quiz.types.length) {
          fresh.quiz.types = old.quiz.types.slice();
        }
        // Primary mode must belong to the final required set (both paths).
        try {
          if (Object.prototype.toString.call(fresh.quiz.modes) === "[object Array]" && fresh.quiz.modes.length &&
              fresh.quiz.modes.indexOf(String(fresh.quiz.mode)) < 0) {
            fresh.quiz.mode = fresh.quiz.modes[0];
          }
        } catch (ePm) {}
        // v58.44: preserve the author-chosen start component across Update;
        // drop it when it is no longer part of the final required set.
        try {
          var _oldStart = (old.quiz && old.quiz.startMode) ? String(old.quiz.startMode) : "";
          if (_oldStart) {
            if (Object.prototype.toString.call(fresh.quiz.modes) === "[object Array]" && fresh.quiz.modes.indexOf(_oldStart) >= 0) {
              fresh.quiz.startMode = _oldStart;
            } else {
              try { delete fresh.quiz.startMode; } catch (eDelSt) {}
            }
          }
        } catch (eStU) {}
      } catch (eQm) {}
    } else if (old.quiz && old.quiz.mode) {
      var _oldQuiz = fScenarioCloneQuiz(old.quiz);
      if (_oldQuiz) {
        fresh.quiz = _oldQuiz;
        _quizKept = true;
        if (typeof old.requireSolution !== "undefined") fresh.requireSolution = !!old.requireSolution;
        fresh.show.nameClick = true;
        fresh.show.naming = true;
      }
    }
    // Imported answers stay out of the updated step, including passive capture.
    if (fresh.quiz) delete fresh.quiz.preSolved;
  } catch (eQ) {}
  // v58.44: Update can replace a menu step's subset with an empty one while
  // preserving the old deferred quiz marker. Pin it to the step molecule so
  // the drawer keeps name tags and Present doesn't wait for a menu pick.
  try { fScenarioQuizPinMolecule(fresh); } catch (ePinU) {}
  fresh.menuGroups = fScenarioValidMenuGroups(old.menuGroups);
  s.steps[idx] = fresh;
  fScenarioSyncLegacy();
  fScenarioRenderList(s.id);
  try {
    var _sel = '.scenarioPanel[data-scenario-id="' + String(s.id).replace(/"/g, "") + '"] .srow[data-idx="' + idx + '"]';
    var _row = document.querySelector(_sel);
    if (_row) {
      _row.classList.remove("collapsed");
      var _tb = _row.querySelector(".scCollapse");
      if (_tb) {
        try { _tb.innerHTML = (window.MuLERIcons && window.MuLERIcons.minimize) || "▾"; } catch (eIcE) { _tb.textContent = "▾"; }
        _tb.setAttribute("aria-expanded", "true");
      }
    }
  } catch (eExp) {}
  var msg = ((typeof fMulerPre === "function") ? fMulerPre("Ενημερώθηκε το βήμα ", "Updated step ", fresh.n + ".") : ("Updated step " + fresh.n + "."));
  if (_quizKept) {
    msg += ((typeof fMulerPre === "function") ? fMulerPre(" (το κουίζ διατηρήθηκε.)", " (quiz kept.)") : " (quiz kept.)");
  }
  if (oldKind !== newKind) {
    msg += (newKind === "menu")
      ? ((typeof fMulerPre === "function") ? fMulerPre(" (τώρα χωρίς μόριο.)", " (now menu-only.)") : " (now menu-only.)")
      : ((typeof fMulerPre === "function") ? fMulerPre(" (τώρα με μόριο.)", " (now molecule.)") : " (now molecule.)");
  }
  if (oldSub !== newSub) {
    msg += (fresh.menuSubset && fresh.menuSubset.length)
      ? ((typeof fMulerPre === "function") ? fMulerPre(" Μενού: " + fresh.menuSubset.length + " μόρια.", " Menu: " + fresh.menuSubset.length + " molecules.") : (" Menu: " + fresh.menuSubset.length + " molecules."))
      : ((typeof fMulerPre === "function") ? fMulerPre(" Το μενού καθαρίστηκε.", " Menu cleared.") : " Menu cleared.");
  }
  var extra = MuLERMoCScenario.lastCaptureNote;
  MuLERMoCScenario.lastCaptureNote = null;
  if (extra) msg += " " + extra;
  fScenarioToast(msg);
}

// S3: JSmol readiness wait for deep links. The applet fires the page's
// jmol_isReady (sets window.JSmolReadyFlag); cold ?scenario&present loads
// wait for it before the first fScenarioGo so the camera survives. Falls
// through after ~12s — the S2 gated moveto + parse fallbacks still apply.
function fScenarioWhenJSmolReady(cb) {
  var tries = 0;
  (function poll() {
    tries++;
    try {
      if (window.JSmolReadyFlag === true) {
        cb();
        return;
      }
    } catch (e) {
      /* no window */
    }
    if (tries < 80) {
      setTimeout(poll, 150);
    } else {
      cb();
    }
  })();
}

// ── URL: ?scenario=…&present=1 + #step=N ────────────────────────────────
function fScenarioParseUrl() {
  var q = {};
  try {
    location.search.replace(/^\?/, "").split("&").forEach(function (p) {
      var kv = p.split("=");
      if (kv[0]) q[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || "");
    });
  } catch (e) {
    /* file:// */
  }
  var step = 1;
  try {
    var m = /step=(\d+)/.exec(location.hash);
    if (m) step = Math.max(1, parseInt(m[1], 10));
  } catch (e) {
    /* no hash */
  }
  return { scenario: q.scenario || null, present: q.present === "1", fromTheoryLibrary: q.from === "theory-library", step: step, mol: q.mol || null };
}

function fScenarioBoot() {
  fScenarioBuildUi();
  try { if (typeof fScenarioInitAuthorBarFit === "function") fScenarioInitAuthorBarFit(); } catch (eFit) {}
  // Stash the app title for title-less Present steps; authoring keeps
  // #pageTitle empty (v59.15) and Present writes each step title.
  try {
    var _h = document.getElementById("pageTitle");
    if (_h) MuLERMoCScenario.appTitle = _h.textContent;
  } catch (e) {
    /* no DOM */
  }
  var url = fScenarioParseUrl();
  // Capture the original empty card before waiting for applets/network. A
  // late optional library preload must never target a newly active user card.
  var defaultPreloadCard = url.scenario ? null : fScenarioActive();
  var defaultPreloadSnapshot = defaultPreloadCard ? JSON.stringify(defaultPreloadCard) : null;
  MuLERMoCScenario.present = url.present;
  MuLERMoCScenario.returnToTheoryLibrary = !!(url.scenario && url.present &&
    (url.fromTheoryLibrary || url.scenario === "scenarios/alkenes-nomenclature-branches.scenario.json"));
  fScenarioWhenReady(function () {
    if (!url.scenario && url.mol && typeof nameExamples !== "undefined" && nameExamples[url.mol]) {
      // ?mol= deep link (e.g. language toggle): select through the normal
      // click path so menu, numbering and naming all follow.
      try {
        if (typeof fSelectMol === "function") { selectedMol = url.mol; fSelectMol(); }
      } catch (e) { /* menu click remains the manual path */ }
      // Adopted deep link counts as explicit: keep carrying it on toggle.
      try { window.__mulerUserPickedMol = true; } catch (eUp2) { /* best-effort */ }
      // Mirror the menu click: mark the entry, mark its group header and open
      // its group (no rule-mode header side effects — theory follows header
      // clicks only).
      try {
        var _mb = document.getElementById(url.mol);
        if (_mb && _mb.classList && _mb.classList.contains("menuLi")) {
          document.querySelectorAll(".menuLi.selectedLi").forEach(function (x) { x.classList.remove("selectedLi"); });
          _mb.classList.add("selectedLi");
          var _grp = _mb.closest ? _mb.closest(".exmplContainer") : null;
          if (_grp) { _grp.classList.remove("closed"); _grp.classList.add("open"); }
          var _hdr = _grp && _grp.previousElementSibling ? _grp.previousElementSibling : null;
          if (_hdr && _hdr.classList && _hdr.classList.contains("crossMenuLi")) {
            document.querySelectorAll(".crossMenuLi.selectedLi").forEach(function (x) { x.classList.remove("selectedLi"); });
            _hdr.classList.add("selectedLi");
          }
        }
      } catch (eM) { /* menu highlight best-effort */ }
    }
    if (url.scenario) {
      // same-origin scenarios/*.json only (validated)
      if (/\.\./.test(url.scenario) || !/\.json$/i.test(url.scenario) || /^https?:/i.test(url.scenario)) {
        fScenarioToast("Blocked scenario URL (same-origin .json only).");
        return;
      }
      fetch(url.scenario, { cache: "no-store" })
        .then(function (r) {
          if (!r.ok) throw new Error("HTTP " + r.status);
          return r.json();
        })
        .then(function (obj) {
          var res = fScenarioValidate(obj);
          res.warnings.forEach(fScenarioToast);
          if (!res.ok) {
            if (window.fLessonLoadingDone) window.fLessonLoadingDone(true);
            return;
          }
          var scen = fScenarioNew(res.title || "imported-scenario", true);
          scen.scenarioVersion = res.scenarioVersion;
          scen.showStepNumbers = res.showStepNumbers;
          scen.reserveTitleSpace = res.reserveTitleSpace;
          scen.steps = res.steps;
          scen.index = 0;
          scen.author = res.author || "Unknown";
          scen.created = res.created || scen.created;
          fScenarioSyncLegacy();
          fScenarioBuildPanels();
          MuLERMoCScenario.presentId = scen.id;
          fScenarioWhenJSmolReady(function () {
            var target = Math.min(url.step, res.steps.length) - 1;
            if (url.present) fScenarioPresentBegin(scen.id, target);
            else fScenarioGo(target);
          });
        })
        .catch(function (e) {
          if (window.fLessonLoadingDone) window.fLessonLoadingDone(true);
          fScenarioToast("Could not load scenario (needs http(s); use Import on file://).");
        });
    } else {
      // Default library preload: the empty boot card becomes S1 (stored Greek
      // alkane scenario) and a second empty card is added as S2. Deep links
      // (?scenario=) skip this. file:// fetch failure falls back silently to
      // the single empty boot card (Import remains the offline path).
      fetch(MuLERMoCScenario.defaultScenarioUrl)
        .then(function (r) {
          if (!r.ok) throw new Error("HTTP " + r.status);
          return r.json();
        })
        .then(function (obj) {
          var res = fScenarioValidate(obj);
          res.warnings.forEach(fScenarioToast);
          if (!res.ok) {
            if (url.present) fScenarioToast("Present mode needs ?scenario=… or imported steps.");
            return;
          }
          // Authoring may have started while the fetch was in flight. Keep
          // the user's cards, focus and input; this preload is optional.
          if (!defaultPreloadCard || MuLERMoCScenario.authoringOpened ||
              fScenarioGet(defaultPreloadCard.id) !== defaultPreloadCard ||
              MuLERMoCScenario.activeId !== defaultPreloadCard.id ||
              MuLERMoCScenario.scenarios.length !== 1 ||
              JSON.stringify(defaultPreloadCard) !== defaultPreloadSnapshot) return;
          var s1 = defaultPreloadCard;
          s1.scenarioVersion = res.scenarioVersion;
          s1.title = res.title;
          s1.showStepNumbers = res.showStepNumbers;
          s1.reserveTitleSpace = res.reserveTitleSpace;
          s1.author = res.author || "Unknown";
          s1.created = res.created || s1.created;
          s1.steps = res.steps;
          s1.index = 0;
          s1.menuPick = [];
          fScenarioSyncLegacy();
          fScenarioNew("untitled-scenario", true);
          fScenarioSetActive(s1.id);
          fScenarioBuildPanels();
          if (url.present) {
            MuLERMoCScenario.presentId = s1.id;
            fScenarioWhenJSmolReady(function () {
              // v58.11: a cold ?present=1#step=N link is a teacher deep link
              // and enters at the requested step directly (fScenarioPresentBegin
              // owns stashing + the fresh run); the in-session gate never
              // applies to it.
              fScenarioPresentBegin(s1.id, Math.min(url.step, res.steps.length) - 1);
            });
          }
        })
        .catch(function (e) {
          /* file:// or missing default: keep the single empty boot card */
          if (url.present) fScenarioToast("Present mode needs ?scenario=… or imported steps.");
        });
    }
  });
  window.addEventListener("hashchange", function () {
    var hps = fScenarioPresent();
    if (!MuLERMoCScenario.present || !hps.steps.length) return;
    var m = /step=(\d+)/.exec(location.hash);
    if (m) {
      var i = Math.max(1, parseInt(m[1], 10)) - 1;
      if (i !== hps.index || MuLERMoCScenario.checkpointPreparation) {
        fScenarioGo(i);
      }
    }
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", fScenarioBoot);
} else {
  fScenarioBoot();
}

// Navigating/reloading the document invalidates receipt/round work as well as
// in-page Exit. Late completion must never re-enter an obsolete presentation.
function fScenarioSuspendCheckpointPreparation() {
  if (MuLERMoCScenario.checkpointPreparation) {
    MuLERMoCScenario.checkpointResumeOnShow = MuLERMoCScenario.checkpointPreparation;
  }
  fScenarioCancelCheckpointPreparation();
}
// JSmol starts teardown on beforeunload. Capture runs before its bubbling
// handler, closing the interval in which a receipt could resume a dead viewer.
window.addEventListener("beforeunload", function () {
  fScenarioSuspendCheckpointPreparation();
  // A cancelled navigation can leave this document alive. Refresh only quiz
  // chrome, never its molecular snapshot, once the event has finished.
  setTimeout(function () { if (MuLERMoCScenario.present) fScenarioPlayUi(); }, 0);
}, true);
window.addEventListener("pagehide", function () {
  fScenarioSuspendCheckpointPreparation();
  var api = window.NameleculeQuizCheckpoints;
  if (api && typeof api.onExit === "function") api.onExit();
});
window.addEventListener("pageshow", function (event) {
  if (!event.persisted) return;
  var request = MuLERMoCScenario.checkpointResumeOnShow;
  MuLERMoCScenario.checkpointResumeOnShow = null;
  if (request && fScenarioGet(request.scenario.id) === request.scenario &&
      fScenarioCheckpointContent(request.scenario) === request.content) request.resume();
  else if (MuLERMoCScenario.present) fScenarioPlayUi();
});

window.addEventListener("resize", fScenarioSyncPresentClass);

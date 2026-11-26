/* Canonical main-chain selection for the supported lesson catalogs. */
(function (global) {
  "use strict";
  const VERSION = 1;
  const MAX_ATOMS = 40;
  const moduleURL = global.document?.currentScript?.src || null;
  const requiredSets = new Map(), practiceSets = new Map(), svgCache = new Map();
  const clone = value => JSON.parse(JSON.stringify(value));
  const assert = (ok, message) => { if (!ok) throw new Error(message); };
  const seedValid = value => typeof value === "string" && /^[0-9]{1,20}$/.test(value);

  // These include only routes tied on the complete school nomenclature hierarchy.
  // The source MOL's 1-based atom IDs are retained throughout the interaction.
  const ACCEPTED = Object.freeze({
    propanediol_1_2: [[1, 2, 3]],
    propanetriol: [[1, 2, 3]],
    methyl_2_propanediol_1_2: [[3, 2, 1], [4, 2, 1]],
    butene_3_ol_2: [[1, 2, 3, 4]],
    penten_4_ol_2: [[1, 2, 3, 4, 5]],
    penten_2_ol_1: [[1, 2, 3, 4, 5]],
    methyl_3_buten_3_ol_2: [[1, 2, 3, 4]],
    methyl_3_pentyn_4_ol_2: [[1, 2, 3, 4, 5]],
    methyl_4_penten_4_yn_2_ol_1: [[1, 2, 3, 4, 5]],
    ethyl_3_methyl_4_hexen_3_yn_5_ol_2: [[1, 2, 3, 4, 5, 6]]
  });

  const SVG_SHA256 = Object.freeze({
    butene_3_ol_2: "4e7ca2d2f69e528ef7b097ba5bab5a4858260439c079cf63439fd6fc470ee37a",
    ethyl_3_methyl_4_hexen_3_yn_5_ol_2: "1aaeb804d67f12f6b80acd0b9db30bdd60429db610d4a6775a3430d1bf1d9140",
    methyl_2_propanediol_1_2: "ccb7c51abc57f8990222e8b4db556e6604d051678592cea1bd5681234793efb5",
    methyl_3_buten_3_ol_2: "5b746324f368dc39fef2fd6593955c17a12e6953c66500b0cfcd632e44b3e055",
    methyl_3_pentyn_4_ol_2: "54d08fcaaf4cab8cf67b8d3b18b83f50148da222e5012c517d1faf15fd8fcec2",
    methyl_4_penten_4_yn_2_ol_1: "3bf3cc218a5ca77b335d8a5f7b574dd961ee00f5219e749af946547c01de9387",
    penten_2_ol_1: "2151e46edbab05e555426760df4737dd27611161357ab867ce68049deda61934",
    penten_4_ol_2: "d9901f58d9c8ba793b71f0109bb259126701ec745ee641be0f738972ca6d8ebc",
    propanediol_1_2: "690a5a82d353a9e2d469efb9262fd0e9275592e9e9e77909912ce205b98d49bf",
    propanetriol: "5f580c09dd8b1d02d86b327c74f22fdc9f643a3bcf7f028f7c0633c11266efbd",
    methane: "8f4e242ab525b321c35a5c479b04ec6af226fd2fbdace1f95cad2daa6caf85d4",
    ethane: "1d4eaaadd3e383e1a626f03794cc3b53d43149c8b78de7abcc81b7ec19d3bc8c",
    propane: "281576dc3d950752aedc595df21d979a886ea8b339463160964973057e84a116",
    butane: "af599e7bd7ab3f7e25e9db068db31f87960f9fc67e40807ad563c303171beff7",
    pentane: "6b8f8cfbe2f7d0bf121211dbe52dcbd9bcdaf0d6b71490ab6482f1709623e6cf",
    methyl_2_pentane: "3bcb602334f6f44b8e3c9e428bd8020bcbca93aae3d5b878158227c3d0a84d67",
    dimethyl_2_3_butane: "7cca82e80e3d7ec861a81a23933fcc33e656257ef009ff14f95255d148987e30",
    ethyl_3_dimethyl_2_5_hexane: "3f0c3c15861ead27aec9cf7516a653276fd2738ff9dc367a01f51712458ca672",
    methyl_2_butane: "7c1f11abf21797498bba03ae170311d380ec39adaa38def1b4c04960c843beda",
    methyl_3_pentane: "87068b4f6e92efc571d36f2f5156e77bbc34376257354c60f162dc432784b5fd",
    ethyl_3_pentane: "9b8d5ef9ee567193ed0b31e12054dc8ed7575de1229e1b84744b5a2db8f9ccbf",
    dimethyl_2_2_propane: "16c2cf1c1f2d185aaf1a3c6d16c94dffbf8efb26f9a7b83ad9ce0fbe5c2bd2b3",
    dimethyl_2_2_butane: "33e181cb0b79568548974eccf6aee79dba3b85ba9971ccd39ca236978ea37c06",
    ethyl_3_methyl_2_pentane: "967d5cf0b7eede1db86e9f4ce68edff558124e043fc827fd1c426908ca6cf27a",
    ethanol: "abb29fa7ae27a774c6ddf146b8c94c905a41ebc6b2969908d1b57faac86b482b",
    propanol_1: "b23162d3ae43daec4244be27bbc7b72d26d9d6865d02023079cf68c4741d8bb5",
    butanol_1: "183bfdfec418bf33a1ef2f82dc809101dd00158f8ceaaa19c95815b5fa33dd22",
    butanol_2: "af88b2b8cdc53552423902f60dcf5cbe117648f17f2583255f1b797858e35485",
    methyl_4_pentanol_2: "4f51bf3457bc3f80d0f9e9085420a0dd50c0de31957ff32ce607a89719d61a57",
    methyl_2_propanol_1: "846fbb627b963ef133d1b8d8970029f591466ea8c1b97f2991b9d1e6ab88847b",
    dimethyl_2_2_pentanol_3: "577391445d6dde7201aefbb32bf00558568edbf3d91d6e4381e50217240a76d3",
    isopropyl_4_dimethyl_3_5_heptanol_2: "d0af0952b5a7c33a07016d99937af3041f2048cc80e49cf0e946d29c25fcf3a5",
    ethyl_2_butanol_1: "f18f18a18a1e14c47da447f62aec66135f307f69abcc2a7df7cf7bce086436c9"
  });

  const ASSET_PATHS = Object.freeze({
    enriched: /^assets\/name-repair\/(?:expanded-v2\/)?[a-z0-9_]+\.svg$/,
    monoalcohols: /^assets\/monoalcohols-v1\/[a-z0-9_]+-expanded\.svg$/,
    "other-alcohols": /^assets\/other-alcohols-v1\/[a-z0-9_]+-expanded\.svg$/
  });

  function descriptor(recipe) {
    const provider = global.NameleculeGeneratedRepairCheckpoint;
    assert(provider && typeof provider.catalogDescriptor === "function", "Δεν είναι διαθέσιμη η επαληθευμένη δεξαμενή μορίων.");
    const value = provider.catalogDescriptor(recipe && recipe.catalogRevision);
    assert((global.NameleculeCheckpointBanks?.get(recipe.catalogRevision)?.games.includes("gps") || Object.hasOwn(ASSET_PATHS, value.id)) && value.revision === recipe.catalogRevision, "Η δεξαμενή του μαθήματος δεν υποστηρίζεται από το Μοριακό GPS.");
    return value;
  }
  function validateRecipe(recipe) {
    const provider = global.NameleculeGeneratedRepairCheckpoint;
    assert(provider && provider.adapter && recipe && recipe.version === 2 && recipe.allowedLevels?.includes(recipe.level), "Επίλεξε έγκυρο επίπεδο GPS.");
    provider.adapter.validate(recipe);
    descriptor(recipe);
    return recipe;
  }
  function checkInput(recipe, input) {
    const expected = descriptor(recipe);
    assert(input && input.catalog && input.catalog.revision === expected.revision &&
      input.catalog.engineSHA256 === expected.engineSHA256 && input.catalog.schemaVersion === 1 &&
      (expected.id === "enriched" ? input.catalog.catalogVersion === 2 && input.catalog.profile === undefined :
        input.catalog.catalogVersion === 1 && input.catalog.profile === expected.id) &&
      Array.isArray(input.catalog.molecules) && input.catalog.molecules.length === expected.count &&
      Array.isArray(input.analyses) && input.analyses.length === expected.count &&
      JSON.stringify(input.catalog.molecules.map(value => value && value.id)) === JSON.stringify(expected.moleculeIds) &&
      JSON.stringify(input.analyses.map(value => value && value.moleculeId)) === JSON.stringify(expected.moleculeIds),
      "Η δεξαμενή του GPS δεν συμφωνεί με την επαληθευμένη έκδοση του μαθήματος.");
  }
  function bondMap(snapshot) {
    const atoms = new Map(snapshot.atoms.map(atom => [atom.id, atom]));
    const adj = new Map(snapshot.atoms.filter(atom => atom.element === "C").map(atom => [atom.id, new Set()]));
    snapshot.bonds.forEach(bond => {
      if (atoms.get(bond.a)?.element === "C" && atoms.get(bond.b)?.element === "C") {
        adj.get(bond.a).add(bond.b); adj.get(bond.b).add(bond.a);
      }
    });
    return { atoms, adj };
  }
  function validSelection(entry, path) {
    return Array.isArray(path) && path.length <= entry.carbonIds.length &&
      path.every(id => Number.isSafeInteger(id) && entry.carbonIds.includes(id)) && new Set(path).size === path.length;
  }
  function validPath(entry, path) {
    if (!validSelection(entry, path)) return false;
    const adj = entry.adjacency;
    for (let i = 1; i < path.length; i++) if (!adj.get(path[i - 1])?.has(path[i])) return false;
    return true;
  }
  function samePath(actual, target) { return actual.length === target.length && actual.every((id, index) => id === target[index]); }
  function grade(entry, path) {
    if (!path?.length) return { correct: false, kind: "empty" };
    if (!entry || !validSelection(entry, path) || !entry.acceptedPaths.some(target =>
      target.length === path.length && target.every(id => path.includes(id)))) return { correct: false, kind: "chain" };
    if (!validPath(entry, path)) return { correct: false, kind: "order" };
    const correct = entry.numberedChains.some(target => samePath(path, target));
    return { correct, kind: correct ? "exact" : "direction" };
  }
  function moleculeEntry(input, id) {
    return input.catalog.molecules.find(molecule => molecule.id === id) || null;
  }
  // The Detective verifies equivalent parent atom sets. Order each set along
  // its induced C path so that GPS can continue grading consecutive clicks.
  function orderPath(ids, adjacency) {
    const allowed = new Set(ids);
    const neighbours = id => [...adjacency.get(id)].filter(next => allowed.has(next));
    const start = ids.find(id => neighbours(id).length <= 1);
    const path = [];
    for (let current = start; current !== undefined;) {
      path.push(current);
      current = neighbours(current).find(next => !path.includes(next));
    }
    return path;
  }
  function makeEntry(input, analysis, sourceId) {
    const bank = global.NameleculeCheckpointBanks?.get(input.catalog.revision);
    if (bank?.games.includes("gps")) {
      const structure = input.structures.find(row => row.id === analysis.moleculeId);
      assert(structure, "Λείπει ο επαληθευμένος γράφος GPS.");
      const graph = bondMap(structure);
      return { moleculeId:structure.id, name:analysis.name.normalize("NFC"), sourceId,
        asset:structure.resource.asset, svgSHA256:structure.resource.sha256, snapshot:structure,
        sourceSHA256:structure.sourceSHA256, carbonIds:[...graph.adj.keys()], adjacency:graph.adj,
        acceptedPaths:structure.acceptedPaths, numberedChains:structure.numberedChains,
        cycleBank:bank.catalog.revision, hydroxylCount:0, multipleBonds:analysis.multipleBonds,
        branches:analysis.branches };
    }
    const molecule = moleculeEntry(input, analysis.moleculeId);
    const file = sourceId === "enriched" ? molecule?.id + ".svg" : molecule?.id + "-expanded.svg";
    assert(molecule && typeof molecule.asset === "string" && ASSET_PATHS[sourceId].test(molecule.asset) &&
      molecule.asset.endsWith("/" + file), "Δεν βρέθηκε ο επαληθευμένος ανεπτυγμένος τύπος του μορίου.");
    const source = global.NameleculeMolecularDetectiveEngine;
    assert(source && typeof source.canonicalSnapshot === "function", "Δεν είναι διαθέσιμη η επαληθευμένη δομή του μορίου.");
    const snapshot = source.canonicalSnapshot(molecule, analysis, sourceId);
    const carbonIds = snapshot.atoms.filter(atom => atom.element === "C").map(atom => atom.id);
    const graph = bondMap(snapshot);
    // Keep the existing Other Alcohols receipts tied to the same routes.
    const candidates = sourceId === "other-alcohols" ? ACCEPTED[analysis.moleculeId] :
      source.missions(snapshot).find(mission => mission.family === "parent-chain")?.accepted.map(ids => orderPath(ids, graph.adj));
    assert(candidates && candidates.length && candidates.every(path => path.length === analysis.chain.length &&
      validPath({ carbonIds, adjacency: graph.adj }, path)), "Η διαδρομή κύριας αλυσίδας δεν συμφωνεί με τη δομή.");
    assert(candidates.some(path => samePath(path, analysis.chain) || samePath(path, analysis.chain.slice().reverse())),
      "Η ονομασμένη κύρια αλυσίδα δεν συμφωνεί με την επαληθευμένη ανάλυση.");
    const numbered = analysis.numberedChains;
    const sameAtoms = (a, b) => a.length === b.length && a.every(id => b.includes(id));
    assert(Array.isArray(numbered) && numbered.some(path => samePath(path, analysis.chain)) &&
      numbered.every(path => validPath({ carbonIds, adjacency: graph.adj }, path) &&
        candidates.some(candidate => sameAtoms(path, candidate))) &&
      candidates.every(candidate => numbered.some(path => sameAtoms(path, candidate))),
      "Οι έγκυρες αριθμήσεις δεν συμφωνούν με τις επαληθευμένες κύριες αλυσίδες.");
    assert(typeof SVG_SHA256[molecule.id] === "string", "Δεν έχει καταγραφεί η προέλευση του σχεδίου.");
    return { moleculeId: molecule.id, name: analysis.name.normalize("NFC"), asset: molecule.asset, sourceId,
      sourceSHA256: molecule.sourceSHA256, snapshot, carbonIds, adjacency: graph.adj,
      acceptedPaths: candidates.map(path => path.slice()), numberedChains: numbered.map(path => path.slice()), svgSHA256: SVG_SHA256[molecule.id],
      hydroxylCount: analysis.hydroxyls?.length ?? Number(!!analysis.hydroxyl),
      multipleBondOrders: (analysis.multipleBonds || []).map(bond => bond.order) };
  }
  function hashSeed(text) {
    let value = 2166136261;
    for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 16777619);
    return value >>> 0;
  }
  function shuffled(values, seed) {
    let state = hashSeed(seed); const result = values.slice();
    for (let i = result.length - 1; i > 0; i--) {
      state = (state + 0x6d2b79f5) | 0;
      let n = Math.imul(state ^ (state >>> 15), state | 1); n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
      const j = Math.floor((((n ^ (n >>> 14)) >>> 0) / 4294967296) * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }
  function getSet(recipe, seed, input, practice) {
    validateRecipe(recipe); checkInput(recipe, input);
    assert(seedValid(seed), "Δεν είναι έγκυρος ο σπόρος της προσπάθειας.");
    const sourceId = descriptor(recipe).id;
    const levels = global.NameleculeGameLevels?.forSource(sourceId);
    assert(levels && typeof levels.poolFor === "function", "Δεν είναι διαθέσιμη η δεξαμενή επιπέδων του GPS.");
    const ids = levels.poolFor(recipe.level);
    assert(Array.isArray(ids) && ids.length >= 3, "Δεν υπάρχουν τρία διαφορετικά μόρια σε αυτό το επίπεδο.");
    const key = JSON.stringify([recipe, seed, input.catalog.revision, input.catalog.engineSHA256]);
    const cache = practice ? practiceSets : requiredSets;
    if (cache.has(key)) return cache.get(key);
    const chosen = shuffled(ids, JSON.stringify(["molecular-gps-v1", key])).slice(0, 3);
    const rounds = chosen.map(id => {
      const analysis = input.analyses.find(value => value.moleculeId === id);
      assert(analysis && (sourceId !== "other-alcohols" || analysis.source === sourceId), "Η ανάλυση του μορίου δεν αντιστοιχεί στη δεξαμενή.");
      return makeEntry(input, analysis, sourceId);
    });
    assert(rounds.length === 3 && new Set(rounds.map(round => round.moleculeId)).size === 3,
      "Το GPS χρειάζεται τρία διαφορετικά μόρια.");
    const result = { rounds };
    if (cache.size >= (practice ? 3 : 48)) cache.delete(cache.keys().next().value);
    cache.set(key, result);
    return result;
  }
  function blank() { return { path: [], attempts: 0, submitted: false, solved: false, numbering: 2 }; }
  function snapshot(entry, raw) {
    const out = blank();
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.path) || raw.path.length > MAX_ATOMS ||
        raw.path.some(id => !Number.isSafeInteger(id) || id < 1 || id > MAX_ATOMS) || new Set(raw.path).size !== raw.path.length) return out;
    if (entry && !validSelection(entry, raw.path)) return out;
    out.path = raw.path.slice();
    out.attempts = Number.isSafeInteger(raw.attempts) && raw.attempts >= 0 ? raw.attempts : 0;
    out.submitted = raw.submitted === true && out.attempts > 0 && out.path.length > 0;
    // Preserve a previously submitted round by rechecking it with the rules
    // in effect when it was played. Every new submission explicitly sends 2.
    out.numbering = !entry?.cycleBank && out.submitted && (raw.numbering === undefined || raw.numbering === 1) ? 1 : 2;
    out.solved = !!(entry && out.submitted && (out.numbering === 1
      ? validPath(entry, out.path) && entry.acceptedPaths.some(target =>
        samePath(out.path, target) || samePath(out.path, target.slice().reverse()))
      : grade(entry, out.path).correct));
    return out;
  }
  function restore(recipe, previous, input, practice) {
    validateRecipe(recipe);
    const seed = previous && previous.version === VERSION && seedValid(previous.seed) ? previous.seed : null;
    const state = { version: VERSION, seed, currentRound: 0, states: [blank(), blank(), blank()], solved: false };
    if (!seed) return state;
    const raw = previous && Array.isArray(previous.states) && previous.states.length === 3 ? previous.states : [null, null, null];
    let set = null;
    if (input) set = getSet(recipe, seed, input, practice);
    state.states = raw.map((value, index) => snapshot(set && set.rounds[index], value));
    state.currentRound = Number.isInteger(previous.currentRound) && previous.currentRound >= 0 && previous.currentRound < 3 ? previous.currentRound : 0;
    if (set) {
      const first = state.states.findIndex(round => !round.solved);
      if (first >= 0) {
        state.currentRound = Math.min(state.currentRound, first);
        for (let index = first + 1; index < 3; index++) state.states[index] = blank();
      } else { state.currentRound = 2; state.solved = true; }
    }
    return state;
  }
  function selectAtom(entry, path, atomId) {
    if (!entry || !entry.carbonIds.includes(atomId) || !validSelection(entry, path)) return { path: path.slice(), accepted: false, reason: "carbon" };
    const existing = path.indexOf(atomId);
    if (existing >= 0) return { path: path.slice(0, existing), accepted: true, reason: "undo" };
    return { path: path.concat(atomId), accepted: true, reason: "append" };
  }
  async function loadSVG(entry, options) {
    options = options || {};
    assert(global.fetch && global.DOMParser && global.crypto?.subtle, "Ο φυλλομετρητής δεν υποστηρίζει τη φόρτωση του μοριακού σχεδίου.");
    const cacheKey = entry.moleculeId + ":" + entry.svgSHA256;
    if (svgCache.has(cacheKey)) return global.document.importNode(svgCache.get(cacheKey), true);
    const path = entry.asset;
    const bank = global.NameleculeCheckpointBanks?.get(entry.cycleBank);
    assert((bank?.structures[entry.moleculeId]?.asset === path && /^assets\/[a-z0-9_/-]+\.svg$/.test(path)) || ASSET_PATHS[entry.sourceId]?.test(path), "Μη έγκυρη διαδρομή μοριακού σχεδίου.");
    const url = moduleURL ? new URL("../games/" + path, moduleURL).href : new URL(path, global.document.baseURI).href;
    const response = await global.fetch(url, { cache: "no-cache", signal: options.signal });
    assert(response.ok, "Το ανεπτυγμένο σχέδιο δεν φορτώθηκε.");
    const bytes = await response.arrayBuffer();
    if (options.signal?.aborted) { const error = new Error("Η φόρτωση ακυρώθηκε."); error.name = "AbortError"; throw error; }
    const digest = await global.crypto.subtle.digest("SHA-256", bytes);
    const actual = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("");
    assert(actual === entry.svgSHA256, "Το σχέδιο δεν συμφωνεί με την ελεγμένη έκδοση του μορίου.");
    const text = new TextDecoder().decode(bytes), xml = new global.DOMParser().parseFromString(text, "image/svg+xml");
    const root = xml.documentElement;
    assert(root && root.localName === "svg" && root.namespaceURI === "http://www.w3.org/2000/svg" &&
      !xml.querySelector("parsererror,script,foreignObject,iframe,object,embed"), "Το μοριακό σχέδιο δεν είναι ασφαλές SVG.");
    for (const element of root.querySelectorAll("*")) for (const attr of Array.from(element.attributes || [])) {
      assert(!/^on/i.test(attr.name) && !/javascript:/i.test(attr.value), "Το SVG περιέχει μη επιτρεπτό περιεχόμενο.");
    }
    const labels = Array.from(root.querySelectorAll('text[data-namelecule-role="label"]'))
      .filter(label => label.textContent.trim() === "C");
    const ids = labels.map(label => Number(label.getAttribute("data-namelecule-atom"))).sort((a, b) => a - b);
    assert(JSON.stringify(ids) === JSON.stringify(entry.carbonIds.slice().sort((a, b) => a - b)),
      "Οι ετικέτες C του σχεδίου δεν συμφωνούν με τα άτομα του μορίου.");
    const carbonIdSet = new Set(entry.carbonIds);
    for (const label of labels) {
      const id = Number(label.getAttribute("data-namelecule-atom"));
      assert(carbonIdSet.has(id), "Το σχέδιο περιέχει άγνωστο άτομο C.");
      label.setAttribute("data-gps-atom", String(id));
      label.setAttribute("role", "button"); label.setAttribute("tabindex", "0");
      label.setAttribute("aria-label", "Άτομο C " + id); label.setAttribute("aria-pressed", "false");
    }
    for (const backplate of root.querySelectorAll('rect[data-namelecule-role="backplate"]')) {
      const id = Number(backplate.getAttribute("data-namelecule-atom"));
      if (carbonIdSet.has(id)) backplate.setAttribute("data-gps-backplate", String(id));
    }
    root.classList.add("nl-gps-molecule-svg"); root.setAttribute("role", "group");
    root.setAttribute("aria-label", "Ανεπτυγμένος τύπος. Επίλεξε άτομα C με τη σειρά της αρίθμησης.");
    svgCache.set(cacheKey, root);
    if (svgCache.size > 20) svgCache.delete(svgCache.keys().next().value);
    return global.document.importNode(root, true);
  }

  global.NameleculeMolecularGPSEngine = Object.freeze({ version: VERSION, acceptedRoutes: ACCEPTED, validateRecipe,
    checkInput, getSet, restore, snapshot, validPath, grade, selectAtom, loadSVG });
  if (typeof module !== "undefined" && module.exports) module.exports = global.NameleculeMolecularGPSEngine;
})(typeof window !== "undefined" ? window : globalThis);

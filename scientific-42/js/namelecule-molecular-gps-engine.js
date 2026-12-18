/* Canonical main-chain selection for the supported lesson catalogs. */
(function (global) {
  "use strict";
  const VERSION = 1;
  const MAX_ATOMS = 40;
  const moduleURL = global.document?.currentScript?.src || null;
  const requiredSets = new Map(), practiceSets = new Map(), svgCache = new Map();
  const verifiedEntries = new WeakSet();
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
    penten_2_ol_1: "1cf28d3649c42d31c3a5f3b00b360cce19c853c3a75d963aeec14ac4c47db5b6",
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

  const PILOT_ASSETS = Object.freeze({
    butene_2: Object.freeze({ revision: "83fb31b42110175c31c385b2c0a54380381290a3f931a41970def19b53b80464",
      asset: "assets/gps-canonical-v1/butene_2-expanded.svg",
      assetSHA256: "3382b64d2b83a7b3d262f1903a475c5b6797b6b9028e8569e8d6d27ea0dcdefb" }),
    penten_2_ol_1: Object.freeze({ revision: "e57bdd7e574467dbbcf6c412ba70b5695cf86b6833ef265487473b1e4ecbfec8",
      asset: "assets/gps-canonical-v1/penten_2_ol_1-expanded.svg",
      assetSHA256: "c7c2fa6a10febeddcfdd868951b95f648da7d25749dc7e364456d89d354f7cac" })
  });
  const pilotEntries = new WeakMap();
  const EXTENSION_REVISION = "sc25-v1";
  const EXTENSION_CATALOG = "assets/gps-canonical-v1/sc25-extension.json";
  const EXTENSION_CATALOG_SHA256 = "84788d02ea0ad7c6a6fb9f753e7a29e454b148e1f5415cf6464b72e8b72c1295";
  const CURRENT_EXTENSION_REVISION = "sc26-v1";
  const CURRENT_EXTENSION_CATALOG = "assets/gps-canonical-v1/sc26-extension.json";
  const CURRENT_EXTENSION_SHA256 = "52b5583e592efd97c2464fad12327cccb4e03370b2464e0a08a111e28e181eb8";
  const extensionPools = new Map();
  const extensionDrawings = new WeakMap();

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
  const sameAtoms = (a, b) => a.length === b.length && a.every(id => b.includes(id));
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
  function indexedEntry(structure, analysis, sourceId, catalogRevision) {
    const graph = bondMap(structure);
    return { moleculeId:structure.id, name:analysis.name.normalize("NFC"), sourceId,
      asset:structure.resource.asset, svgSHA256:structure.resource.sha256, snapshot:structure,
      sourceSHA256:structure.sourceSHA256, carbonIds:[...graph.adj.keys()], adjacency:graph.adj,
      acceptedPaths:structure.acceptedPaths, numberedChains:structure.numberedChains,
      cycleBank:catalogRevision, hydroxylCount:0, multipleBonds:analysis.multipleBonds,
      branches:analysis.branches };
  }
  function makeEntry(input, analysis, sourceId) {
    const bank = global.NameleculeCheckpointBanks?.get(input.catalog.revision);
    if (bank?.games.includes("gps")) {
      const structure = input.structures.find(row => row.id === analysis.moleculeId);
      assert(structure, "Λείπει ο επαληθευμένος γράφος GPS.");
      return indexedEntry(structure, analysis, sourceId, bank.catalog.revision);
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
  // An acyclic molecular graph rooted along the numbered parent path.
  // Matching signatures prove that reversing the order preserves the complete
  // connectivity at each number, including bonds and all attached groups.
  function numberingSignature(graph, path) {
    if (!Array.isArray(path) || !path.length || new Set(path).size !== path.length ||
        graph.bonds.length !== graph.atoms.length - 1) return null;
    const elements = new Map(graph.atoms.map(atom => [atom.id,
      [atom.element, atom.charge || 0, atom.isotope || 0]]));
    const edges = new Map([...elements.keys()].map(id => [id, new Map()]));
    for (const { a, b, order } of graph.bonds) {
      if (!edges.has(a) || !edges.has(b) || a === b || edges.get(a).has(b)) return null;
      edges.get(a).set(b, order);
      edges.get(b).set(a, order);
    }
    const seen = new Set(), pending = [path[0]];
    while (pending.length) {
      const id = pending.pop();
      if (seen.has(id)) continue;
      if (!edges.has(id)) return null;
      seen.add(id);
      for (const other of edges.get(id).keys()) if (!seen.has(other)) pending.push(other);
    }
    if (seen.size !== elements.size ||
        path.some((id, i) => elements.get(id)?.[0] !== "C" || (i > 0 && !edges.get(id).has(path[i - 1])))) return null;
    const parent = new Set(path);
    function branch(id, predecessor) {
      const children = [...edges.get(id)]
        .filter(([next]) => next !== predecessor)
        .map(([next, order]) => JSON.stringify([order, branch(next, id)])).sort();
      return [elements.get(id), children];
    }
    return JSON.stringify(path.map((id, i) => {
      const outside = [...edges.get(id)].filter(([other]) => !parent.has(other))
        .map(([other, order]) => JSON.stringify([order, branch(other, id)])).sort();
      return [elements.get(id), i === 0 ? 0 : edges.get(id).get(path[i - 1]), outside];
    }));
  }
  function completeEquivalentDirections(entry) {
    const signatures = new Map();
    for (const path of entry.numberedChains) {
      const signature = numberingSignature(entry.snapshot, path);
      if (signature === null) return;
      if (!signatures.has(path.length)) signatures.set(path.length, new Set());
      signatures.get(path.length).add(signature);
    }
    const carbons = new Set(entry.carbonIds);
    const edges = new Map([...carbons].map(id => [id, []]));
    for (const { a, b } of entry.snapshot.bonds) {
      if (!carbons.has(a) || !carbons.has(b)) continue;
      edges.get(a).push(b);
      edges.get(b).push(a);
    }
    const dirs = entry.numberedChains.slice();
    const parents = entry.acceptedPaths.slice();
    const maxLength = Math.max(...signatures.keys());
    function check(path) {
      const approved = signatures.get(path.length);
      if (approved && !dirs.some(candidate => samePath(candidate, path)) &&
          approved.has(numberingSignature(entry.snapshot, path))) {
        dirs.push(path);
        if (!parents.some(candidate => sameAtoms(candidate, path))) parents.push(path);
      }
      if (path.length >= maxLength) return;
      for (const next of edges.get(path[path.length - 1])) {
        if (!path.includes(next)) check([...path, next]);
      }
    }
    if (Number.isFinite(maxLength)) for (const id of carbons) check([id]);
    entry.numberedChains = dirs;
    entry.acceptedPaths = parents;
  }

  function poolFor(sourceId, level, poolRevision = null) {
    const levels = global.NameleculeGameLevels?.forSource(sourceId);
    assert(levels && typeof levels.poolFor === "function", "Δεν είναι διαθέσιμη η δεξαμενή επιπέδων του GPS.");
    const original = levels.poolFor(level);
    if (poolRevision === null) return original;
    const entries = extensionPools.get(poolRevision);
    assert(entries, "Η έκδοση της δεξαμενής GPS δεν επαληθεύτηκε.");
    return original.concat([...entries.values()]
      .filter(({ row }) => row.sourceId === sourceId && row.level === level).map(({ row }) => row.id));
  }

  function getSet(recipe, seed, input, practice, mixed = null, poolRevision = null) {
    validateRecipe(recipe); checkInput(recipe, input);
    assert(seedValid(seed), "Δεν είναι έγκυρος ο σπόρος της προσπάθειας.");
    const sourceId = descriptor(recipe).id;
    assert(poolRevision === null || practice, "Η νέα δεξαμενή αφορά μόνο αυτόνομη εξάσκηση.");
    if (mixed !== null) assert(practice && Array.isArray(mixed) && mixed.length > 0 &&
      mixed.every((level, index) => [1, 2, 3].includes(level) && (index === 0 || mixed[index - 1] < level)),
      "Η μικτή επιλογή αφορά μόνο αυτόνομη εξάσκηση.");
    const ids = mixed === null ? poolFor(sourceId, recipe.level, poolRevision) :
      [...new Set(mixed.flatMap(level => poolFor(sourceId, level, poolRevision)))];
    const extensions = extensionPools.get(poolRevision);
    assert(poolRevision === null || ids.some(id => extensions.has(id)),
      "Η νέα δεξαμενή δεν αντιστοιχεί στο επίπεδο GPS.");
    assert(Array.isArray(ids) && ids.length >= 3, "Δεν υπάρχουν τρία διαφορετικά μόρια σε αυτό το επίπεδο.");
    const keyFields = [recipe, seed, input.catalog.revision, input.catalog.engineSHA256];
    if (mixed !== null) keyFields.push(mixed);
    // The historical seed input, including field order, is part of each receipt.
    if (poolRevision !== null) keyFields.push(poolRevision);
    const key = JSON.stringify(keyFields);
    const cache = practice ? practiceSets : requiredSets;
    if (cache.has(key)) return cache.get(key);
    const chosen = shuffled(ids, JSON.stringify(["molecular-gps-v1", key])).slice(0, 3);
    const rounds = chosen.map(id => {
      const extension = extensions?.get(id);
      if (extension) {
        assert(extension.row.catalogRevision === input.catalog.revision && extension.row.engineSHA256 === input.catalog.engineSHA256,
          "Το νέο μόριο δεν αντιστοιχεί στην επαληθευμένη δεξαμενή.");
        return extension.entry;
      }
      const analysis = input.analyses.find(value => value.moleculeId === id);
      assert(analysis && (sourceId !== "other-alcohols" || analysis.source === sourceId), "Η ανάλυση του μορίου δεν αντιστοιχεί στη δεξαμενή.");
      const entry = makeEntry(input, analysis, sourceId);
      completeEquivalentDirections(entry);
      const pilot = Object.hasOwn(PILOT_ASSETS, id) ? PILOT_ASSETS[id] : null;
      if (pilot?.revision === input.catalog.revision) {
        entry.asset = pilot.asset;
        entry.svgSHA256 = pilot.assetSHA256;
        Object.defineProperty(entry, "connectivityDiagram", { value: true });
        pilotEntries.set(entry, pilot);
      }
      verifiedEntries.add(entry);
      return entry;
    });
    assert(rounds.length === 3 && new Set(rounds.map(round => round.moleculeId)).size === 3,
      "Το GPS χρειάζεται τρία διαφορετικά μόρια.");
    const result = { rounds };
    if (cache.size >= (practice ? 3 : 48)) cache.delete(cache.keys().next().value);
    cache.set(key, result);
    return result;
  }
  function blank() { return { path: [], attempts: 0, submitted: false, solved: false, numbering: 2 }; }
  function validStoredPath(path) {
    return Array.isArray(path) && path.length <= MAX_ATOMS &&
      path.every(id => Number.isSafeInteger(id) && id > 0 && id <= MAX_ATOMS) &&
      new Set(path).size === path.length;
  }
  function snapshot(entry, raw) {
    const out = blank();
    if (!raw || typeof raw !== "object" || !validStoredPath(raw.path)) return out;
    if (entry && !validSelection(entry, raw.path)) return out;
    out.path = raw.path.slice();
    out.attempts = Number.isSafeInteger(raw.attempts) && raw.attempts >= 0 ? raw.attempts : 0;
    out.submitted = raw.submitted === true && out.attempts > 0 && out.path.length > 0;
    if (Array.isArray(raw.history)) {
      let last = 0;
      const history = [];
      for (const item of raw.history) {
        if (!item || !Number.isSafeInteger(item.attempt) || item.attempt <= last || item.attempt > out.attempts ||
            !validStoredPath(item.path) || item.path.length === 0 || (entry && !validSelection(entry, item.path))) continue;
        last = item.attempt;
        const verdict = ["chain", "order", "direction", "exact"].includes(item.verdict) ? item.verdict : null;
        history.push({ attempt: last, path: item.path.slice(), ...(verdict && { verdict }) });
      }
      if (history.length) out.history = history;
    }
    // Preserve a previously submitted round by rechecking it with the rules
    // in effect when it was played. Every new submission explicitly sends 2.
    out.numbering = !entry?.cycleBank && out.submitted && (raw.numbering === undefined || raw.numbering === 1) ? 1 : 2;
    out.solved = !!(entry && out.submitted && (out.numbering === 1
      ? validPath(entry, out.path) && entry.acceptedPaths.some(target =>
        samePath(out.path, target) || samePath(out.path, target.slice().reverse()))
      : grade(entry, out.path).correct));
    return out;
  }
  function restore(recipe, previous, input, practice, mixed = null, poolRevision = null) {
    validateRecipe(recipe);
    const seed = previous && previous.version === VERSION && seedValid(previous.seed) ? previous.seed : null;
    const state = { version: VERSION, seed, currentRound: 0, states: [blank(), blank(), blank()], solved: false };
    if (!seed) return state;
    const raw = previous && Array.isArray(previous.states) && previous.states.length === 3 ? previous.states : [null, null, null];
    const revision = previous.poolRevision ?? poolRevision;
    const knownRevision = revision === EXTENSION_REVISION || revision === CURRENT_EXTENSION_REVISION;
    assert(revision === null || practice && knownRevision, "Η αποθηκευμένη έκδοση της δεξαμενής GPS δεν συμφωνεί.");
    if (revision !== null) state.poolRevision = revision;
    let set = null;
    if (input) set = getSet(recipe, seed, input, practice, mixed, revision);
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
  async function readAsset(path, expectedSHA256, signal) {
    const url = moduleURL ? new URL("../games/" + path, moduleURL).href : new URL(path, global.document.baseURI).href;
    const response = await global.fetch(url, { cache: "no-cache", signal });
    assert(response.ok, "Ο επαληθευμένος πόρος του μοριακού σχεδίου δεν φορτώθηκε.");
    const bytes = await response.arrayBuffer();
    if (signal?.aborted) { const error = new Error("Η φόρτωση ακυρώθηκε."); error.name = "AbortError"; throw error; }
    assert(await digestSHA256(bytes) === expectedSHA256, "Ο πόρος του σχεδίου δεν συμφωνεί με την ελεγμένη έκδοση του μορίου.");
    return bytes;
  }

  async function digestSHA256(bytes) {
    const digest = await global.crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("");
  }

  const NAME_BOND_MAP_PATH = "assets/gps-canonical-v1/sc26-bond-maps.json";
  const NAME_BOND_MAP_SHA256 = "7da4a8543c0d2ba6261279f58c9eaf172adff0041f806cfeec58ca9699583dc6";
  let nameBondMaps;

  async function loadAnalysisBondMap(entry, svg) {
    assert(verifiedEntries.has(entry), "Η μοριακή εγγραφή δεν επαληθεύτηκε.");
    const strokes = [...svg.querySelectorAll("line")];
    const extension = extensionDrawings.get(entry);
    const shared = !extension && !pilotEntries.has(entry) && !svg.hasAttribute("data-namelecule-geometry-fallback")
      ? await sharedRow(entry) : null;
    let owners;
    if (extension) {
      verifyIndexedDrawing(svg, extension.row, false);
      owners = extension.row.nativeStrokes.map(([id]) => id);
    } else if (shared) {
      verifyIndexedDrawing(svg, shared, false);
      owners = shared.nativeStrokes.map(([id]) => shared.assessmentBondIds[id - 1]);
    } else {
      if (!nameBondMaps) {
        nameBondMaps = readAsset(NAME_BOND_MAP_PATH, NAME_BOND_MAP_SHA256)
          .then(bytes => JSON.parse(new TextDecoder().decode(bytes)))
          .catch(error => { nameBondMaps = null; throw error; });
      }
      const catalog = await nameBondMaps;
      const row = catalog.schemaVersion === 1 && catalog.molecules[entry.moleculeId];
      assert(row?.sourceSHA256 === entry.sourceSHA256 && row.assetSHA256 === entry.svgSHA256,
        "Το σχέδιο και ο χάρτης δεσμών δεν συμφωνούν.");
      owners = row.strokes;
    }
    assert(owners.length === strokes.length, "Λείπουν αντιστοιχίσεις γραμμών δεσμών.");
    const bonds = new Map(entry.snapshot.bonds.map(({ id }) => [id, []]));
    for (const [index, id] of owners.entries()) bonds.get(id)?.push(strokes[index]);
    assert(entry.snapshot.bonds.every(({ id, order }) => bonds.get(id).length === order),
      "Οι γραμμές του σχεδίου δεν αντιστοιχούν στους δεσμούς του μορίου.");
    return bonds;
  }

  async function makeExtensionEntry(row, signal) {
    const catalog = global.NameleculeGeneratedRepairCheckpoint.catalogDescriptor(row.catalogRevision);
    assert(catalog.id === row.sourceId && catalog.engineSHA256 === row.engineSHA256 &&
      !catalog.moleculeIds.includes(row.id) && [1, 2, 3].includes(row.level) &&
      /^[a-z0-9_]+$/.test(row.id) && row.asset === "assets/gps-canonical-v1/" + row.id + "-expanded.svg",
      "Το συμπλήρωμα GPS δεν συμφωνεί με την κοινή δεξαμενή.");
    const mol = global.MOL2D?.[row.id]?.expanded;
    assert(typeof mol === "string" && await digestSHA256(new TextEncoder().encode(mol)) === row.sourceSHA256,
      "Η κοινή πηγή του νέου μορίου δεν επαληθεύτηκε.");
    const molecule = { id:row.id, mol, sourceSHA256:row.sourceSHA256 };
    const [analysis, drawingBytes] = await Promise.all([
      global.NameleculeChemistryClient.analyze(molecule, { signal, source:row.sourceId, engineSHA256:row.engineSHA256 }),
      readAsset(row.asset, row.assetSHA256, signal)
    ]);
    assert(analysis.classification.seriesKey === row.seriesKey && analysis.name.normalize("NFC") === row.name,
      "Η νέα εγγραφή δεν συμφωνεί με την επαληθευμένη χημική ανάλυση.");
    const structure = global.NameleculeCycleStructures.create(molecule, analysis,
      { asset:row.asset, sha256:row.assetSHA256, atoms:row.atoms.length });
    assert(structure.atoms.every((atom, i) => row.atoms[i] === atom.element) &&
      structure.bonds.length === row.bonds.length && structure.bonds.every(({ a, b, order }, i) =>
        row.bonds[i][0] === a && row.bonds[i][1] === b && row.bonds[i][2] === order),
      "Οι δείκτες του νέου σχεδίου δεν συμφωνούν με τον γράφο της αξιολόγησης.");
    const entry = indexedEntry(structure, analysis, row.sourceId, row.catalogRevision);
    entry.analysis = analysis;
    completeEquivalentDirections(entry);
    const pathKeys = paths => paths.map(path => path.join(",")).sort().join(";");
    assert(pathKeys(entry.numberedChains) === pathKeys(row.numberedChains),
      "Οι έγκυρες αριθμήσεις του νέου μορίου δεν συμφωνούν με τη χημική ανάλυση.");
    return { row, entry, drawingBytes };
  }

  async function loadPoolExtension(signal, poolRevision = EXTENSION_REVISION) {
    signal?.throwIfAborted();
    if (extensionPools.has(poolRevision)) return;
    const latest = poolRevision === CURRENT_EXTENSION_REVISION;
    assert(latest || poolRevision === EXTENSION_REVISION, "Άγνωστη έκδοση της δεξαμενής GPS.");
    if (latest) await loadPoolExtension(signal, EXTENSION_REVISION);
    const path = latest ? CURRENT_EXTENSION_CATALOG : EXTENSION_CATALOG;
    const sha = latest ? CURRENT_EXTENSION_SHA256 : EXTENSION_CATALOG_SHA256;
    const bytes = await readAsset(path, sha, signal);
    const catalog = JSON.parse(new TextDecoder().decode(bytes));
    assert(catalog.schemaVersion === 1 && catalog.poolRevision === poolRevision &&
      Array.isArray(catalog.molecules) && new Set(catalog.molecules.map(row => row.id)).size === catalog.molecules.length,
      "Η νέα έκδοση της δεξαμενής GPS δεν επαληθεύτηκε.");
    const parent = latest ? extensionPools.get(EXTENSION_REVISION) : null;
    let rows = catalog.molecules;
    if (latest) {
      assert(catalog.parentPoolRevision === EXTENSION_REVISION && rows.length === 1 &&
        rows[0].id === "propanedioic_acid" && !parent.has(rows[0].id), "Μη έγκυρο συμπλήρωμα GPS.");
      const sources = await global.NameleculePresentationCatalog.read(signal);
      const entry = rows[0];
      const shared = sources.molecules[entry.id];
      assert(sources.schemaVersion === 1 && shared?.revision === entry.moleculeRevision &&
        shared.source3D.file === "mols/nomeclature-moc2/propanedioic_acid_3D.sdf",
        "Η κοινή εγγραφή του νέου μορίου δεν επαληθεύτηκε.");
      await readAsset("../" + shared.source3D.file, shared.source3D.SHA256, signal);
      rows = [{ ...shared, ...entry, sourceSHA256:shared.assessmentSourceSHA256 }];
    }
    const results = await Promise.all(rows.map(row => makeExtensionEntry(row, signal)));
    if (latest) for (const {row, drawingBytes} of results) verifyIndexedDrawing(parseDrawing(drawingBytes), row);
    signal?.throwIfAborted();
    const entries = new Map(parent);
    for (const result of results) {
      const { row, entry, drawingBytes } = result;
      extensionDrawings.set(entry, { row, bytes:drawingBytes });
      verifiedEntries.add(entry);
      entries.set(row.id, result);
    }
    extensionPools.set(poolRevision, entries);
  }

  async function sharedRow(entry, signal) {
    const row = await global.NameleculePresentationCatalog.resolve(entry.moleculeId, {
      form: "expanded", sourceSHA256: entry.sourceSHA256, originalAsset: entry.asset
    }, signal);
    if (!row) return null;
    verifyDrawingIdentity(entry, row);
    return row;
  }

  async function pilotRecord(entry, pilot, signal) {
    signal?.throwIfAborted();
    const catalog = await global.NameleculePresentationCatalog.read(signal);
    const row = catalog.molecules[entry.moleculeId];
    assert(catalog.schemaVersion === 1 && row?.revision === pilot.revision &&
      row.asset === pilot.asset && row.assetSHA256 === pilot.assetSHA256 &&
      row.assessmentSourceSHA256 === entry.sourceSHA256,
      "Η πηγή του σχεδίου και η επαληθευμένη εγγραφή GPS διαφέρουν.");
    verifyDrawingIdentity(entry, row);
    signal?.throwIfAborted();
    return row;
  }

  function verifyDrawingIdentity(entry, row) {
    const { atoms, bonds } = entry.snapshot;
    const atomIds = new Map(atoms.map(atom => [atom.id, atom.element]));
    const bondIds = new Map(bonds.map(bond => [bond.id, bond]));
    const matchesAtoms = row.atoms.length === atomIds.size &&
      row.assessmentAtomIds.length === atomIds.size && new Set(row.assessmentAtomIds).size === atomIds.size &&
      row.atoms.every((element, index) => atomIds.get(row.assessmentAtomIds[index]) === element);
    const matchesBonds = row.bonds.length === bondIds.size &&
      row.assessmentBondIds.length === bondIds.size && new Set(row.assessmentBondIds).size === bondIds.size &&
      row.bonds.every(([a, b, order], index) => {
        const bond = bondIds.get(row.assessmentBondIds[index]);
        const endA = row.assessmentAtomIds[a - 1], endB = row.assessmentAtomIds[b - 1];
        return bond?.order === order && (bond.a === endA && bond.b === endB || bond.b === endA && bond.a === endB);
      });
    assert(matchesAtoms && matchesBonds, "Οι δείκτες του σχεδίου δεν συμφωνούν με τον γράφο της αξιολόγησης.");
  }

  function verifyIndexedDrawing(root, row, extension) {
    const labels = Array.from(root.querySelectorAll('text[data-namelecule-role="label"]'));
    const lines = Array.from(root.querySelectorAll("line"));
    const glyphsMatch = labels.length === row.gpsGlyphs.length && row.gpsGlyphs.every(([id, x, y]) => {
      const label = labels.find(element => Number(element.getAttribute("data-namelecule-atom")) === id);
      return label?.textContent.trim() === row.atoms[id - 1] &&
        label.getAttribute("x") === x && label.getAttribute("y") === y;
    });
    const strokesMatch = lines.length === row.nativeStrokes.length && row.nativeStrokes.every(([, ...ends], index) =>
      ["x1", "y1", "x2", "y2"].every((attribute, coordinate) => lines[index].getAttribute(attribute) === ends[coordinate]));
    assert(glyphsMatch && strokesMatch && !root.querySelector("[data-stereochemistry-unspecified],desc"),
      "Το σχέδιο δεν διατηρεί τις επαληθευμένες ετικέτες και τους δεσμούς.");
    if (extension) lines.forEach((line, index) => line.setAttribute("data-namelecule-bond", String(row.nativeStrokes[index][0])));
  }

  function parseDrawing(bytes) {
    const text = new TextDecoder().decode(bytes), xml = new global.DOMParser().parseFromString(text, "image/svg+xml");
    const root = xml.documentElement;
    assert(root && root.localName === "svg" && root.namespaceURI === "http://www.w3.org/2000/svg" &&
      !xml.querySelector("parsererror,script,foreignObject,iframe,object,embed"), "Το μοριακό σχέδιο δεν είναι ασφαλές SVG.");
    for (const element of root.querySelectorAll("*")) for (const attr of Array.from(element.attributes || [])) {
      assert(!/^on/i.test(attr.name) && !/javascript:/i.test(attr.value), "Το SVG περιέχει μη επιτρεπτό περιεχόμενο.");
    }
    return root;
  }

  async function loadSVG(entry, options = {}) {
    assert(global.fetch && global.DOMParser && global.crypto?.subtle, "Ο φυλλομετρητής δεν υποστηρίζει τη φόρτωση του μοριακού σχεδίου.");
    const path = entry.asset;
    const bank = global.NameleculeCheckpointBanks?.get(entry.cycleBank);
    const pilot = pilotEntries.get(entry), extension = extensionDrawings.get(entry);
    const indexed = pilot || extension?.row;
    assert(indexed ? indexed.asset === path && indexed.assetSHA256 === entry.svgSHA256 :
      (bank?.structures[entry.moleculeId]?.asset === path && /^assets\/[a-z0-9_/-]+\.svg$/.test(path)) || ASSET_PATHS[entry.sourceId]?.test(path),
      "Μη έγκυρη διαδρομή μοριακού σχεδίου.");
    const catalog = global.NameleculePresentationCatalog;
    let shared = null, drawing = null, fallback = false;
    if (!pilot && !extension && catalog.hasCorrection(entry.moleculeId)) {
      try {
        shared = await sharedRow(entry, options.signal);
        if (!shared) throw Error("Ασύμβατη πηγή διόρθωσης γεωμετρίας.");
        const verified = svgCache.get(entry.moleculeId + ":" + shared.assetSHA256);
        if (verified) return global.document.importNode(verified, true);
        drawing = parseDrawing(await catalog.svgBytes(shared, options.signal));
        verifyIndexedDrawing(drawing, shared, false);
      } catch (error) {
        options.signal?.throwIfAborted();
        console.warn("Namelecule: αρχική γεωμετρία GPS.", entry.moleculeId, error);
        shared = null;
        drawing = null;
        fallback = true;
      }
    }
    const row = shared || (pilot ? await pilotRecord(entry, pilot, options.signal) : extension?.row);
    const cacheKey = entry.moleculeId + ":" + (shared?.assetSHA256 ?? entry.svgSHA256);
    if (!fallback && svgCache.has(cacheKey)) return global.document.importNode(svgCache.get(cacheKey), true);
    options.signal?.throwIfAborted();
    const root = drawing ?? parseDrawing(extension?.bytes ?? await readAsset(path, entry.svgSHA256, options.signal));
    if (row && !shared) verifyIndexedDrawing(root, row, extension);
    if (fallback) {
      root.setAttribute("data-namelecule-geometry-fallback", "");
      const title = global.document.createElementNS(root.namespaceURI, "title");
      title.textContent = "Εμφανίζεται ο αρχικός ανεπτυγμένος τύπος.";
      root.prepend(title);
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
    if (!fallback) svgCache.set(cacheKey, root);
    if (svgCache.size > 20) svgCache.delete(svgCache.keys().next().value);
    return global.document.importNode(root, true);
  }

  global.NameleculeMolecularGPSEngine = Object.freeze({ version: VERSION, acceptedRoutes: ACCEPTED, validateRecipe,
    checkInput, getSet, restore, snapshot, validPath, grade, selectAtom, loadSVG, loadAnalysisBondMap, numberingSignature,
    extensionPoolRevision: EXTENSION_REVISION, currentPoolRevision: CURRENT_EXTENSION_REVISION,
    poolExtensionReady: revision => extensionPools.has(revision), loadPoolExtension, poolFor,
    isVerifiedEntry: entry => verifiedEntries.has(entry) });
  if (typeof module !== "undefined" && module.exports) module.exports = global.NameleculeMolecularGPSEngine;
})(typeof window !== "undefined" ? window : globalThis);

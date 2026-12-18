(function (root) {
  'use strict';

  // This pool is deliberately bounded. Targets are derived from the live
  // expanded graph; these profiles validate its identity, never prescribe IDs.
  var starterIds = Object.freeze([
    'methane', 'ethane', 'propane', 'butane', 'pentane',
    'methyl_2_pentane', 'dimethyl_2_3_butane', 'ethyl_3_dimethyl_2_5_hexane',
    'methyl_2_butane', 'methyl_3_pentane', 'ethyl_3_pentane',
    'dimethyl_2_2_propane', 'dimethyl_2_2_butane', 'ethyl_3_methyl_2_pentane',
    'ethene', 'butene_1', 'butene_2', 'butyne_1', 'butyne_2',
    'butadiene_1_2', 'butadiene_1_3', 'ethanol', 'butanol_2',
    'propanal', 'propanone', 'pentanone_3', 'methanoicacid'
  ]);
  // An explicit lesson source extends canonical construction without changing
  // the standalone pool, its categories or its existing assignments.
  var monoalcoholIds = Object.freeze([
    'ethanol', 'propanol_1', 'butanol_1', 'butanol_2', 'methyl_4_pentanol_2',
    'methyl_2_propanol_1', 'dimethyl_2_2_pentanol_3',
    'isopropyl_4_dimethyl_3_5_heptanol_2', 'ethyl_2_butanol_1'
  ]);
  var otherAlcoholSignatures = Object.freeze({
    propanediol_1_2: 'C(1C()1C(1O())1O())',
    propanetriol: 'C(1C(1C(1O())1O())1O())',
    methyl_2_propanediol_1_2: 'C(1C()1C()1C(1O())1O())',
    butene_3_ol_2: 'C(1C()1C(2C())1O())',
    penten_4_ol_2: 'C(1C()1C(1C(2C()))1O())',
    penten_2_ol_1: 'C(1C()1C(2C(1C(1O()))))',
    methyl_3_buten_3_ol_2: 'C(1C()1C(1C()1O())2C())',
    methyl_3_pentyn_4_ol_2: 'C(1C()1C(1C()1C(3C()))1O())',
    methyl_4_penten_4_yn_2_ol_1: 'C(1C()1C(3C(1C(1O())))2C())',
    ethyl_3_methyl_4_hexen_3_yn_5_ol_2: 'C(1C()1C(1C(1C())2C(1C()1C(3C())))1O())'
  });
  var otherAlcoholIds = Object.freeze(Object.keys(otherAlcoholSignatures));
  var componentModes = ['compNumber1', 'compSecondSub1', 'compNumber2', 'compSecondSub2',
    'compBondPos', 'compCarbonsCount', 'compBondType', 'compEndNumber', 'compBondType2', 'compSuffix'];
  var profiles = {
    methane: profile('C', [], 1),
    ethane: profile('CC', [[1, 2, 1]], 2),
    propane: profile('CCC', [[1, 2, 1], [2, 3, 1]], 3),
    butane: profile('CCCC', [[1, 2, 1], [2, 3, 1], [3, 4, 1]], 4),
    pentane: profile('CCCCC', [[1, 2, 1], [2, 3, 1], [3, 4, 1], [4, 5, 1]], 5),
    methyl_2_pentane: profile('CCCCCC', [[1, 2, 1], [2, 3, 1], [3, 4, 1], [4, 5, 1], [2, 6, 1]], 5, 1),
    dimethyl_2_3_butane: profile('CCCCCC', [[1, 2, 1], [2, 3, 1], [3, 4, 1], [2, 5, 1], [3, 6, 1]], 4, 2),
    ethyl_3_dimethyl_2_5_hexane: profile('CCCCCCCCCC', [[1, 2, 1], [2, 3, 1], [3, 4, 1], [4, 5, 1], [5, 6, 1], [2, 7, 1], [3, 8, 1], [8, 9, 1], [5, 10, 1]], 6, { methyl: 2, ethyl: 1 }),
    methyl_2_butane: profile('CCCCC', [[1, 2, 1], [2, 3, 1], [3, 4, 1], [2, 5, 1]], 4, 1),
    methyl_3_pentane: profile('CCCCCC', [[1, 2, 1], [2, 3, 1], [3, 4, 1], [4, 5, 1], [3, 6, 1]], 5, 1),
    ethyl_3_pentane: profile('CCCCCCC', [[1, 2, 1], [2, 3, 1], [3, 4, 1], [4, 5, 1], [3, 6, 1], [6, 7, 1]], 5, { ethyl: 1 }),
    dimethyl_2_2_propane: profile('CCCCC', [[1, 2, 1], [2, 3, 1], [2, 4, 1], [2, 5, 1]], 3, 2),
    dimethyl_2_2_butane: profile('CCCCCC', [[1, 2, 1], [2, 3, 1], [3, 4, 1], [2, 5, 1], [2, 6, 1]], 4, 2),
    ethyl_3_methyl_2_pentane: profile('CCCCCCCC', [[1, 2, 1], [2, 3, 1], [3, 4, 1], [4, 5, 1], [2, 6, 1], [3, 7, 1], [7, 8, 1]], 5, { ethyl: 1, methyl: 1 }),
    ethene: profile('CC', [[1, 2, 2]], 2, 0, 2),
    butene_1: profile('CCCC', [[1, 2, 2], [2, 3, 1], [3, 4, 1]], 4, 0, 2),
    butene_2: profile('CCCC', [[1, 2, 1], [2, 3, 2], [3, 4, 1]], 4, 0, 2),
    butyne_1: profile('CCCC', [[1, 2, 3], [2, 3, 1], [3, 4, 1]], 4, 0, 3),
    butyne_2: profile('CCCC', [[1, 2, 1], [2, 3, 3], [3, 4, 1]], 4, 0, 3),
    butadiene_1_2: profile('CCCC', [[1, 2, 2], [2, 3, 2], [3, 4, 1]], 4, 0, 2),
    butadiene_1_3: profile('CCCC', [[1, 2, 2], [2, 3, 1], [3, 4, 2]], 4, 0, 2),
    ethanol: profile('CCO', [[1, 2, 1], [2, 3, 1]], 2, 0, 1, 'hydroxyl'),
    propanol_1: profile('CCCO', [[1, 2, 1], [2, 3, 1], [3, 4, 1]], 3, 0, 1, 'hydroxyl'),
    butanol_1: profile('CCCCO', [[1, 2, 1], [2, 3, 1], [3, 4, 1], [4, 5, 1]], 4, 0, 1, 'hydroxyl'),
    butanol_2: profile('CCCCO', [[1, 2, 1], [2, 3, 1], [3, 4, 1], [2, 5, 1]], 4, 0, 1, 'hydroxyl'),
    methyl_4_pentanol_2: profile('CCCCCCO', [[1, 2, 1], [2, 3, 1], [3, 4, 1], [4, 5, 1], [4, 6, 1], [2, 7, 1]], 5, 1, 1, 'hydroxyl'),
    methyl_2_propanol_1: profile('CCCCO', [[1, 2, 1], [2, 3, 1], [2, 4, 1], [1, 5, 1]], 3, 1, 1, 'hydroxyl'),
    dimethyl_2_2_pentanol_3: profile('CCCCCCCO', [[1, 2, 1], [2, 3, 1], [3, 4, 1], [4, 5, 1], [2, 6, 1], [2, 7, 1], [3, 8, 1]], 5, 2, 1, 'hydroxyl'),
    isopropyl_4_dimethyl_3_5_heptanol_2: profile('CCCCCCCCCCCCO', [[1, 2, 1], [2, 3, 1], [3, 4, 1], [4, 5, 1], [5, 6, 1], [6, 7, 1], [3, 8, 1], [5, 9, 1], [4, 10, 1], [10, 11, 1], [10, 12, 1], [2, 13, 1]], 7, { methyl: 2, isopropyl: 1 }, 1, 'hydroxyl'),
    ethyl_2_butanol_1: profile('CCCCCCO', [[1, 2, 1], [2, 3, 1], [3, 4, 1], [2, 5, 1], [5, 6, 1], [1, 7, 1]], 4, { ethyl: 1 }, 1, 'hydroxyl'),
    propanal: profile('CCCO', [[1, 2, 1], [2, 3, 1], [1, 4, 2]], 3, 0, 1, 'aldehyde'),
    propanone: profile('CCCO', [[1, 2, 1], [2, 3, 1], [2, 4, 2]], 3, 0, 1, 'carbonyl'),
    pentanone_3: profile('CCCCCO', [[1, 2, 1], [2, 3, 1], [3, 4, 1], [4, 5, 1], [3, 6, 2]], 5, 0, 1, 'carbonyl'),
    methanoicacid: profile('COO', [[1, 2, 2], [1, 3, 1]], 1, 0, 1, 'carboxyl')
  };

  function profile(elements, edges, parentLength, branches, order, group) {
    var atoms = elements.split('').map(function (element, i) { return { id: i + 1, element: element }; });
    var bonds = edges.map(function (edge, i) { return { id: i + 1, a: edge[0], b: edge[1], order: edge[2] }; });
    return { signature: signature(atoms, bonds), parentLength: parentLength,
      branches: typeof branches === 'number' ? { methyl: branches } : branches || {},
      order: order || 1, group: group || null };
  }

  function error(code, message) {
    var problem = new Error(message);
    problem.code = code;
    return problem;
  }

  function idValid(id) { return Number.isSafeInteger(id) && id > 0; }
  function sorted(ids) { return ids.slice().sort(function (a, b) { return a - b; }); }
  function textKey(text) {
    return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[\s\-–—]/g, '');
  }

  function adjacency(atoms, bonds) {
    var adj = new Map();
    atoms.forEach(function (atom) { adj.set(atom.id, []); });
    bonds.forEach(function (bond) {
      adj.get(bond.a).push({ id: bond.b, order: bond.order });
      adj.get(bond.b).push({ id: bond.a, order: bond.order });
    });
    return adj;
  }

  // Exact rooted-tree encoding, independent of atom/bond numbering and layout.
  // Called only with the known tree profiles or after graph validation.
  function signature(atoms, bonds) {
    var heavy = atoms.filter(function (atom) { return atom.element !== 'H'; });
    var byId = new Map(heavy.map(function (atom) { return [atom.id, atom]; }));
    var adj = adjacency(heavy, bonds.filter(function (bond) { return byId.has(bond.a) && byId.has(bond.b); }));
    function encode(id, parent) {
      return byId.get(id).element + '(' + adj.get(id).filter(function (next) {
        return next.id !== parent;
      }).map(function (next) { return next.order + encode(next.id, id); }).sort().join('') + ')';
    }
    return heavy.map(function (atom) { return encode(atom.id, null); }).sort()[0];
  }

  function inspect(snapshot) {
    if (snapshot?.cycleBank && root.NameleculeCheckpointBanks?.get(snapshot.cycleBank)) {
      const graph = root.NameleculeCycleStructures.parse(snapshot.sourceMOL);
      const bank = root.NameleculeCheckpointBanks.get(snapshot.cycleBank);
      if (!bank.structures[snapshot.moleculeId] || !root.NameleculeCycleStructures.equalGraph(graph, snapshot) ||
          snapshot.series !== bank.series || !Array.isArray(snapshot.pieces) ||
          snapshot.pieces.map(p => p.separatorBefore+p.text).join("").normalize("NFC") !== snapshot.correctName)
        throw error("cycle-snapshot", "Η δομή ή τα συνθετικά δεν συμφωνούν με την τράπεζα.");
      return { graph };
    }
    if (!snapshot || typeof snapshot !== 'object' || (!Object.prototype.hasOwnProperty.call(profiles, snapshot.moleculeId) &&
        !Object.prototype.hasOwnProperty.call(otherAlcoholSignatures, snapshot.moleculeId))) {
      throw error('unsupported-molecule', 'Το μόριο δεν ανήκει σε ένα διαθέσιμο επαληθευμένο σύνολο.');
    }
    if (typeof snapshot.correctName !== 'string' || !snapshot.correctName.trim() || snapshot.correctName.length > 300 ||
        !Array.isArray(snapshot.pieces) || !snapshot.pieces.length || snapshot.pieces.length > 30 ||
        !Array.isArray(snapshot.atoms) || !snapshot.atoms.length || snapshot.atoms.length > 40 ||
        !Array.isArray(snapshot.bonds) || snapshot.bonds.length !== snapshot.atoms.length - 1) {
      throw error('snapshot-shape', 'Τα δεδομένα της αποστολής είναι ελλιπή.');
    }
    var pieceIds = new Set();
    snapshot.pieces.forEach(function (piece, i) {
      if (!piece || typeof piece.id !== 'string' || !piece.id || piece.id.length > 80 || pieceIds.has(piece.id) ||
          typeof piece.text !== 'string' || !piece.text.trim() || piece.text.length > 100 ||
          typeof piece.mode !== 'string' || typeof piece.separatorBefore !== 'string' ||
          !/^[ ]*$/.test(piece.separatorBefore) || (i === 0 && piece.separatorBefore !== '')) {
        throw error('name-pieces', 'Τα συνθετικά του ονόματος δεν είναι έγκυρα.');
      }
      pieceIds.add(piece.id);
    });
    if (snapshot.pieces.map(function (piece) { return piece.separatorBefore + piece.text; }).join('').normalize('NFC') !== snapshot.correctName.normalize('NFC')) {
      throw error('name-roundtrip', 'Τα συνθετικά δεν ανασυνθέτουν το όνομα του μορίου.');
    }
    var byId = new Map();
    snapshot.atoms.forEach(function (atom) {
      if (!atom || !idValid(atom.id) || byId.has(atom.id) || ['C', 'H', 'O'].indexOf(atom.element) < 0 ||
          (atom.charge != null && atom.charge !== 0) || (atom.isotope != null && atom.isotope !== 0)) {
        throw error('atom', 'Ο γράφος περιέχει μη έγκυρο ή μη υποστηριζόμενο άτομο.');
      }
      byId.set(atom.id, atom);
    });
    var bondIds = new Set(), edges = new Set(), valences = new Map();
    snapshot.atoms.forEach(function (atom) { valences.set(atom.id, 0); });
    snapshot.bonds.forEach(function (bond) {
      if (!bond || !idValid(bond.id) || bondIds.has(bond.id) || !byId.has(bond.a) || !byId.has(bond.b) ||
          bond.a === bond.b || [1, 2, 3].indexOf(bond.order) < 0) {
        throw error('bond', 'Ο γράφος περιέχει μη έγκυρο δεσμό.');
      }
      var edge = sorted([bond.a, bond.b]).join(':');
      if (edges.has(edge)) throw error('duplicate-edge', 'Ο ίδιος δεσμός καταγράφεται δύο φορές.');
      edges.add(edge);
      bondIds.add(bond.id);
      valences.set(bond.a, valences.get(bond.a) + bond.order);
      valences.set(bond.b, valences.get(bond.b) + bond.order);
    });
    snapshot.atoms.forEach(function (atom) {
      if (valences.get(atom.id) !== { C: 4, H: 1, O: 2 }[atom.element]) {
        throw error('expanded-valence', 'Απαιτείται πλήρης ανεπτυγμένος τύπος με ρητά άτομα H και σωστά σθένη.');
      }
    });
    var adj = adjacency(snapshot.atoms, snapshot.bonds), seen = new Set(), pending = [snapshot.atoms[0].id];
    while (pending.length) {
      var id = pending.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      adj.get(id).forEach(function (next) { if (!seen.has(next.id)) pending.push(next.id); });
    }
    if (seen.size !== snapshot.atoms.length) throw error('disconnected', 'Ο μοριακός γράφος δεν είναι ενιαίος.');
    var chosen = profiles[snapshot.moleculeId] || otherAlcoholProfile(snapshot, { byId: byId, adj: adj });
    if (signature(snapshot.atoms, snapshot.bonds) !== chosen.signature) {
      throw error('molecule-identity', 'Ο γράφος δεν αντιστοιχεί στο επιλεγμένο μόριο.');
    }
    var series = { hydroxyl: 'alcohol', aldehyde: 'aldehyde', carbonyl: 'ketone', carboxyl: 'carboxylicAcid' }[chosen.group];
    var chemicalClass = { hydroxyl: 'alcohols', aldehyde: 'carbonylCompounds', carbonyl: 'carbonylCompounds', carboxyl: 'carboxylicAcids' }[chosen.group];
    if (!series) {
      var doubles = snapshot.bonds.filter(function (bond) { return bond.order === 2; }).length;
      series = chosen.order === 3 ? 'alkynes' : doubles > 1 ? 'alkadienes' : doubles ? 'alkenes' : 'alkanes';
      chemicalClass = 'hydrocarbons';
    }
    if (snapshot.series !== series || snapshot.chemicalClass !== chemicalClass) {
      throw error('classification', 'Η κατηγορία και η ομόλογη σειρά δεν συμφωνούν με τον μοριακό γράφο.');
    }
    return { byId: byId, adj: adj, profile: chosen };
  }

  function validateSnapshot(snapshot) {
    try { inspect(snapshot); return { valid: true, code: 'valid' }; }
    catch (problem) { return { valid: false, code: problem.code || 'snapshot-invalid', message: problem.message }; }
  }

  // The lesson supplies an already digest-verified versioned catalog entry and
  // the analysis of those exact bytes by its pinned core54 Worker. This pure
  // adapter preserves the full MOL indexes; heavy-only indexes are different
  // for, among others, propane and butane, whose first atom is H.
  function canonicalSnapshot(molecule, analysis, sourceOrContext) {
    var source = typeof sourceOrContext === 'object' && sourceOrContext ? sourceOrContext.source : sourceOrContext;
    const bank = root.NameleculeCheckpointBanks?.get(source);
    if (bank?.structures?.[molecule?.id]) {
      const structure = root.NameleculeCycleStructures.create(molecule, analysis, bank.structures[molecule.id]);
      const parts = displayProfiles().displayParts(analysis);
      const pieces = parts.flatMap((part, slot) => part ? [{
        id: "comp"+slot, mode: componentModes[slot], text:part.normalize("NFC"), separatorBefore:""
      }] : []);
      const snapshot = {cycleBank:bank.catalog.revision, moleculeId:molecule.id, sourceMOL:molecule.mol,
        correctName:analysis.name.normalize("NFC"), pieces, atoms:structure.atoms, bonds:structure.bonds,
        chemicalClass:analysis.classification.chemicalClass, series:analysis.classification.seriesKey,
        acceptedPaths:structure.acceptedPaths};
      inspect(snapshot);
      return snapshot;
    }
    var otherAlcohol = source === 'other-alcohols', alcohol = source === 'monoalcohols' || otherAlcohol;
    if ((source != null && ['legacy', 'enriched', 'monoalcohols', 'other-alcohols'].indexOf(source) < 0) ||
        !molecule || (otherAlcohol ? otherAlcoholIds : alcohol ? monoalcoholIds : starterIds.slice(0, 14)).indexOf(molecule.id) < 0 ||
        typeof molecule.mol !== 'string' || molecule.mol.length > 100000 ||
        !/^[a-f0-9]{64}$/.test(molecule.sourceSHA256 || '') || !analysis ||
        analysis.moleculeId !== molecule.id || (otherAlcohol && analysis.source !== source) ||
        analysis.engineSHA256 !== '3f9382b45535ab101546fc70fe6c7264efcfe5ff4b6ea15deb9c4e80a38a5306' ||
        typeof analysis.name !== 'string' || !Array.isArray(analysis.parts) || analysis.parts.length !== 12 ||
        !analysis.classification || analysis.classification.chemicalClass !== (alcohol ? 'alcohols' : 'hydrocarbons') ||
        analysis.classification.seriesKey !== (alcohol ? 'alcohol' : 'alkanes')) {
      throw error('canonical-input', 'Η επαληθευμένη πηγή και η ανάλυση του μαθήματος δεν συμφωνούν.');
    }
    var lines = molecule.mol.split(/\r?\n/), counts = lines[3] || '';
    var atomCount = Number(counts.slice(0, 3)), bondCount = Number(counts.slice(3, 6));
    if (!/^\s*\d+\s*$/.test(counts.slice(0, 3)) || !/^\s*\d+\s*$/.test(counts.slice(3, 6)) ||
        !/V2000\s*$/.test(counts) || !idValid(atomCount) || atomCount > 40 || bondCount !== atomCount - 1 ||
        !lines.slice(4 + atomCount + bondCount).some(function (line) { return /^M  END\s*$/.test(line); })) {
      throw error('canonical-source', 'Ο ανεπτυγμένος μοριακός τύπος του μαθήματος δεν είναι έγκυρος.');
    }
    var atoms = lines.slice(4, 4 + atomCount).map(function (line, i) {
      return { id: i + 1, element: line.slice(31, 34).trim() };
    });
    var bonds = lines.slice(4 + atomCount, 4 + atomCount + bondCount).map(function (line, i) {
      return { id: i + 1, a: Number(line.slice(0, 3)), b: Number(line.slice(3, 6)), order: Number(line.slice(6, 9)) };
    });
    var modes = componentModes, pieces = [];
    var parts = otherAlcohol ? displayProfiles().displayParts(analysis) : analysis.parts;
    parts.forEach(function (part, slot) {
      if (part == null || part === '') return;
      // Preserve the original source boxes; the other-alcohol profile also
      // applies native connecting vowels and retains distinct bond locants.
      if (typeof part !== 'string' || (otherAlcohol ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] : alcohol ? [0, 1, 2, 3, 4, 5, 6, 9] : [0, 1, 2, 3, 5, 6, 9]).indexOf(slot) < 0 || !part.trim()) {
        throw error('canonical-pieces', 'Τα συνθετικά είναι εκτός του επαληθευμένου συνόλου του μαθήματος.');
      }
      pieces.push({ id: 'comp' + slot, text: part.normalize('NFC'), separatorBefore: '', mode: modes[slot] });
    });
    var snapshot = { moleculeId: molecule.id, sourceMOL: molecule.mol, correctName: analysis.name.normalize('NFC'),
      pieces: pieces, atoms: atoms, bonds: bonds, chemicalClass: analysis.classification.chemicalClass,
      series: analysis.classification.seriesKey };
    inspect(snapshot);
    return snapshot;
  }

  function assertCanonicalSnapshot(expected, actual) {
    if (!expected || typeof expected.sourceMOL !== 'string' || !expected.sourceMOL || !actual ||
        ['moleculeId', 'sourceMOL', 'correctName', 'chemicalClass', 'series'].some(function (field) {
          return actual[field] !== expected[field];
        })) throw error('canonical-mismatch', 'Η προβολή δεν συμφωνεί με την επαληθευμένη αποστολή.');
    inspect(expected);
    if (!Array.isArray(actual.pieces) || !Array.isArray(actual.atoms) || !Array.isArray(actual.bonds)) {
      throw error('canonical-mismatch', 'Τα δεδομένα της προβολής είναι ελλιπή.');
    }
    var pieces = actual.pieces.map(function (piece) {
      if (!piece || typeof piece.id !== 'string' || typeof piece.text !== 'string' ||
          typeof piece.separatorBefore !== 'string' || typeof piece.mode !== 'string') {
        throw error('canonical-mismatch', 'Τα συνθετικά της προβολής δεν είναι έγκυρα.');
      }
      return { id: piece.id, text: piece.text.normalize('NFC'), separatorBefore: piece.separatorBefore, mode: piece.mode };
    });
    // The native acid presentation can split the third branch from canonical comp3.
    // Accept only the known adjacent boxes with their original roles and exact text.
    if (expected.cycleBank && [
      'ethyl_3_isopropyl_2_dimethyl_4_5_hexanoic_acid',
      'ethyl_3_isopropyl_2_dimethyl_4_5_hexadien_2_4_dioic_acid',
      'ethyl_2_isopropyl_3_dimethyl_6_6_hepten_2_yn_4_dioic_acid'
    ].indexOf(expected.moleculeId) >= 0) {
      var thirdBranch = expected.pieces.find(function (piece) { return piece.id === 'comp3'; });
      var branchAt = pieces.findIndex(function (piece) { return piece.id === 'comp3'; });
      var branch = pieces[branchAt], thirdLocants = pieces[branchAt + 1], thirdLabel = pieces[branchAt + 2];
      var knownThirdBranch = thirdLocants && thirdLabel &&
        thirdLocants.id === 'acidPrefixNumber3' && thirdLocants.mode === 'compAcidNumber3' &&
        thirdLabel.id === 'acidPrefixSub3' && thirdLabel.mode === 'compAcidSub3';
      if (thirdBranch && branch && knownThirdBranch && branch.mode === thirdBranch.mode &&
          branch.separatorBefore === thirdBranch.separatorBefore &&
          !thirdLocants.separatorBefore && !thirdLabel.separatorBefore &&
          /^-[1-9]\d*(?:,[1-9]\d*)*-$/.test(thirdLocants.text) &&
          branch.text + thirdLocants.text + thirdLabel.text === thirdBranch.text)
        pieces.splice(branchAt, 3, {...thirdBranch});
    }
    // The native viewer can render a fused suffix as two adjacent boxes:
    // comp9loc/compSuffixLocants for the locant and comp9/compSuffix for the
    // suffix. Accept only that precise, lossless rendering of canonical comp9.
    var expectedSuffix = expected.pieces.find(function (piece) { return piece.id === 'comp9'; });
    if (expectedSuffix && pieces.some(function (piece) { return piece.id === 'comp9loc'; })) {
      var splitAt = pieces.findIndex(function (piece) { return piece.id === 'comp9loc'; });
      var locant = pieces[splitAt], suffix = pieces[splitAt + 1];
      if (locant.mode !== 'compSuffixLocants' || locant.separatorBefore !== '' || !suffix ||
          suffix.id !== 'comp9' || suffix.mode !== 'compSuffix' || suffix.separatorBefore !== '' ||
          !/^-[1-9]\d*(?:,[1-9]\d*)*-$/.test(locant.text) ||
          !(/^(?:όλη|διόλη|τριόλη)$/.test(suffix.text) ||
            expected.cycleBank && expected.series === 'ketone' && /^(?:όνη|διόνη|τριόνη)$/.test(suffix.text)) ||
          locant.text + suffix.text !== expectedSuffix.text) {
        throw error('canonical-mismatch', 'Η διαίρεση της κατάληξης δεν αντιστοιχεί στο επαληθευμένο όνομα.');
      }
      pieces.splice(splitAt, 2, { id: 'comp9', text: locant.text + suffix.text,
        separatorBefore: '', mode: 'compSuffix' });
    }
    [['pieces', ['id', 'text', 'separatorBefore', 'mode'], pieces], ['atoms', ['id', 'element'], actual.atoms],
      ['bonds', ['id', 'a', 'b', 'order']]].forEach(function (entry) {
      var field = entry[0], keys = entry[1], observed = entry[2] || actual[field];
      if (!Array.isArray(observed) || observed.length !== expected[field].length || expected[field].some(function (item, i) {
        return !observed[i] || keys.some(function (key) { return observed[i][key] !== item[key]; }) ||
          field === 'atoms' && (observed[i].charge != null && observed[i].charge !== 0 ||
            observed[i].isotope != null && observed[i].isotope !== 0);
      })) throw error('canonical-mismatch', 'Τα συνθετικά ή οι δείκτες της προβολής δεν συμφωνούν με την αποστολή.');
    });
    return expected;
  }

  function uniqueSets(sets) {
    var seen = new Set();
    return sets.map(sorted).filter(function (ids) {
      var key = ids.join(',');
      if (!ids.length || seen.has(key)) return false;
      seen.add(key);
      return true;
    }).sort(function (a, b) { return a.join(',').localeCompare(b.join(',')); });
  }

  function carbonBranches(snapshot, graph, parent) {
    var parentIds = new Set(parent), seen = new Set(), components = [];
    snapshot.atoms.forEach(function (atom) {
      if (atom.element !== 'C' || parentIds.has(atom.id) || seen.has(atom.id)) return;
      var pending = [atom.id], ids = [], attachments = [], root = null;
      while (pending.length) {
        var id = pending.pop();
        if (seen.has(id)) continue;
        seen.add(id); ids.push(id);
        graph.adj.get(id).forEach(function (next) {
          if (graph.byId.get(next.id).element !== 'C') return;
          if (parentIds.has(next.id)) { attachments.push(parent.indexOf(next.id) + 1); root = id; }
          else if (!seen.has(next.id)) pending.push(next.id);
        });
      }
      if (attachments.length !== 1) throw error('branch-attachment', 'Η διακλάδωση δεν έχει μία σύνδεση με την κύρια αλυσίδα.');
      components.push({ ids: sorted(ids), locant: attachments[0], root: root });
    });
    return components;
  }

  function compareVectors(left, right) {
    for (var i = 0; i < Math.min(left.length, right.length); i++) {
      if (left[i] !== right[i]) return left[i] - right[i];
    }
    return left.length - right.length;
  }

  function branchFamily(component, graph) {
    if (component.ids.length === 1) return 'methyl';
    if (component.ids.length === 2) return 'ethyl';
    if (component.ids.length === 3 && graph.adj.get(component.root).filter(function (next) {
      return component.ids.indexOf(next.id) >= 0;
    }).length === 2) return 'isopropyl';
    return null;
  }

  function parentSets(snapshot, graph) {
    if (graph.profile.otherAlcohol) return uniqueSets(otherAlcoholParentPaths(snapshot, graph));
    var carbons = snapshot.atoms.filter(function (atom) { return atom.element === 'C'; }).map(function (atom) { return atom.id; });
    var paths = [], max = 0, hydroxylCarbon = null;
    if (graph.profile.group === 'hydroxyl') {
      var hydroxyl = literalGroups(snapshot, graph).hydroxyl;
      if (hydroxyl.length !== 1) throw error('hydroxyl-parent', 'Απαιτείται μία υδροξυλομάδα για την κύρια αλυσίδα της αλκοόλης.');
      hydroxylCarbon = graph.adj.get(hydroxyl[0][0]).find(function (next) { return graph.byId.get(next.id).element === 'C'; }).id;
    }
    function walk(path) {
      // Eligibility precedes length. A longer path that excludes the atom C
      // bearing OH cannot be an alcohol parent (e.g. 2-ethylbutan-1-ol).
      if (hydroxylCarbon === null || path.indexOf(hydroxylCarbon) >= 0) {
        if (path.length > max) { max = path.length; paths = []; }
        if (path.length === max) paths.push(path);
      }
      graph.adj.get(path[path.length - 1]).forEach(function (next) {
        if (graph.byId.get(next.id).element === 'C' && path.indexOf(next.id) < 0) walk(path.concat(next.id));
      });
    }
    carbons.forEach(function (id) { walk([id]); });
    if (max !== graph.profile.parentLength) throw error('parent-length', 'Δεν βρέθηκε η αναμενόμενη κύρια αλυσίδα.');
    // Bounded neutral acyclic alkanes: longest chain, most substituents, then
    // lowest locant vector. Keep every equivalent eligible atom set. Other
    // approved series have unbranched carbon skeletons and retain their targets.
    if (snapshot.series === 'alkanes') {
      var candidates = paths.map(function (path) {
        var components = carbonBranches(snapshot, graph, path);
        return { path: path, count: components.length, locants: sorted(components.map(function (component) { return component.locant; })) };
      });
      var bestCount = Math.max.apply(null, candidates.map(function (candidate) { return candidate.count; }));
      candidates = candidates.filter(function (candidate) { return candidate.count === bestCount; });
      candidates.sort(function (a, b) { return compareVectors(a.locants, b.locants); });
      paths = candidates.filter(function (candidate) { return compareVectors(candidate.locants, candidates[0].locants) === 0; })
        .map(function (candidate) { return candidate.path; });
    } else if (hydroxylCarbon !== null) {
      var alcoholCandidates = paths.map(function (path) {
        var components = carbonBranches(snapshot, graph, path);
        // Greek alphabetical order of the supported school substituent names:
        // αιθυλο, ισοπροπυλο, μεθυλο. Ignore multiplicative prefixes.
        var alphabetical = ['ethyl', 'isopropyl', 'methyl'].reduce(function (locants, family) {
          return locants.concat(sorted(components.filter(function (component) {
            return branchFamily(component, graph) === family;
          }).map(function (component) { return component.locant; })));
        }, []);
        return { path: path, oh: path.indexOf(hydroxylCarbon) + 1, count: components.length,
          locants: sorted(components.map(function (component) { return component.locant; })), alphabetical: alphabetical };
      });
      function compareAlcohol(left, right) {
        return left.oh - right.oh || right.count - left.count || compareVectors(left.locants, right.locants) || compareVectors(left.alphabetical, right.alphabetical);
      }
      alcoholCandidates.sort(compareAlcohol);
      paths = alcoholCandidates.filter(function (candidate) { return compareAlcohol(candidate, alcoholCandidates[0]) === 0; })
        .map(function (candidate) { return candidate.path; });
    }
    return uniqueSets(paths);
  }

  function literalGroups(snapshot, graph) {
    var groups = { hydroxyl: [], aldehyde: [], carbonyl: [], carboxyl: [] };
    function neighbours(id, element, order) {
      return graph.adj.get(id).filter(function (next) {
        return graph.byId.get(next.id).element === element && next.order === order;
      }).map(function (next) { return next.id; });
    }
    snapshot.atoms.forEach(function (atom) {
      if (atom.element === 'O') {
        var oh = neighbours(atom.id, 'H', 1), oc = neighbours(atom.id, 'C', 1);
        if (oh.length === 1 && oc.length === 1) groups.hydroxyl.push([atom.id, oh[0]]);
      }
      if (atom.element !== 'C') return;
      var oxygen = neighbours(atom.id, 'O', 2), hydroxy = neighbours(atom.id, 'O', 1);
      if (oxygen.length !== 1) return;
      var hydrogens = neighbours(atom.id, 'H', 1), carbon = neighbours(atom.id, 'C', 1);
      if (hydroxy.length === 1) {
        var h = neighbours(hydroxy[0], 'H', 1);
        if (h.length === 1) groups.carboxyl.push([atom.id, oxygen[0], hydroxy[0], h[0]]);
      } else if (hydrogens.length === 1 && carbon.length === 1) {
        groups.aldehyde.push([atom.id, oxygen[0], hydrogens[0]]);
      } else if (carbon.length === 2) {
        groups.carbonyl.push([atom.id, oxygen[0]]);
      }
    });
    return groups;
  }

  function displayProfiles() {
    var api = root.NameleculeGameProfiles;
    if (!api || typeof api.componentInfo !== 'function' || typeof api.displayParts !== 'function') {
      throw error('display-profile', 'Η αντιστοίχιση των συνθετικών του ονόματος δεν είναι διαθέσιμη.');
    }
    return api;
  }

  // The native viewer sends visible boxes and the complete graph, not Worker
  // metadata. Reconstruct the same semantic adapter input from those facts.
  // The bounded signatures above establish identity only; no atom target is
  // stored in them, and every target below follows the actual graph indexes.
  function otherAlcoholProfile(snapshot, graph) {
    var parts = Array(12).fill(''), slots = new Map(), api = displayProfiles();
    snapshot.pieces.forEach(function (piece) {
      var match = /^comp(\d+)$/.exec(piece.id), slot = match ? Number(match[1]) : -1;
      if (slot < 0 || slot >= componentModes.length || slots.has(slot) || piece.mode !== componentModes[slot]) {
        throw error('canonical-pieces', 'Τα συνθετικά δεν αντιστοιχούν στα ορατά πλαίσια του ονόματος.');
      }
      parts[slot] = piece.text; slots.set(slot, piece);
    });
    var groups = literalGroups(snapshot, graph).hydroxyl;
    var hydroxyls = groups.map(function (ids) {
      return { oxygenAtomId: ids[0], hydrogenAtomId: ids[1], carbonAtomId: graph.adj.get(ids[0]).find(function (next) {
        return graph.byId.get(next.id).element === 'C';
      }).id };
    });
    var multipleBonds = snapshot.bonds.filter(function (bond) {
      return bond.order > 1 && graph.byId.get(bond.a).element === 'C' && graph.byId.get(bond.b).element === 'C';
    }).map(function (bond) { return { atomIds: [bond.a, bond.b], order: bond.order }; });
    if (!groups.length || groups.length !== snapshot.atoms.filter(function (atom) { return atom.element === 'O'; }).length ||
        hydroxyls.some(function (group) { return graph.adj.get(group.carbonAtomId).some(function (next) { return next.order > 1; }); })) {
      throw error('hydroxyl-graph', 'Απαιτούνται υδροξυλομάδες με απλούς δεσμούς σε κορεσμένα άτομα C.');
    }
    var analysis = { source: 'other-alcohols', parts: parts, classification: { seriesKey: 'alcohol', chemicalClass: 'alcohols' },
      hydroxyls: hydroxyls, multipleBonds: multipleBonds };
    var roots = { μεθ: 1, αιθ: 2, προπ: 3, βουτ: 4, πεντ: 5, εξ: 6, επτ: 7 };
    var rootMatch = /^(μεθ|αιθ|προπ|βουτ|πεντ|εξ|επτ)[αο]?$/.exec(textKey(parts[5]));
    if (!rootMatch) throw error('root-text', 'Το συνθετικό της κύριας αλυσίδας δεν αναγνωρίζεται.');
    var chosen = { otherAlcohol: true, signature: otherAlcoholSignatures[snapshot.moleculeId], group: 'hydroxyl',
      parentLength: roots[rootMatch[1]], hydroxyls: hydroxyls, branches: {}, branchLocants: {},
      hydroxylLocants: [], bondLocants: { 2: [], 3: [] }, infos: new Map() };
    var suffixCount = 0;
    snapshot.pieces.forEach(function (piece) {
      var slot = Number(piece.id.slice(4)), info = api.componentInfo(analysis, slot), key = textKey(piece.text);
      chosen.infos.set(piece.id, info);
      if (info.role === 'branches') {
        var match = /^(δι|τρι)?(μεθυλο|αιθυλο|ισοπροπυλο)$/.exec(key);
        if (!match) throw error('branch-text', 'Η αλκυλομάδα δεν ανήκει στο υποστηριζόμενο σύνολο.');
        var family = { μεθυλο: 'methyl', αιθυλο: 'ethyl', ισοπροπυλο: 'isopropyl' }[match[2]];
        var count = { δι: 2, τρι: 3 }[match[1]] || 1;
        var locants = api.componentInfo(analysis, slot - 1).locants || [];
        if (chosen.branches[family] || locants.length !== count) throw error('branch-text', 'Οι θέσεις δεν συμφωνούν με την αλκυλομάδα.');
        chosen.branches[family] = count; chosen.branchLocants[family] = sorted(locants);
      } else if (info.role === 'hydroxyl-position' || info.role === 'hydroxyl-ending') {
        chosen.hydroxylLocants = chosen.hydroxylLocants.concat(info.locants || []);
      } else if (info.role === 'double-bond-position' || info.role === 'triple-bond-position') {
        chosen.bondLocants[info.order] = chosen.bondLocants[info.order].concat(info.locants || []);
      }
      if (info.role === 'class' || info.role === 'hydroxyl-ending') {
        var ending = /^(?:\d+(?:,\d+)*)?(δι|τρι)?ολη$/.exec(key);
        if (!ending || (({ δι: 2, τρι: 3 }[ending[1]] || 1) !== hydroxyls.length)) {
          throw error('functional-group', 'Η κατάληξη δεν συμφωνεί με το πλήθος των υδροξυλομάδων.');
        }
        suffixCount++;
      }
      if (info.role === 'bonds') {
        var bondOrder = { αν: 1, ανο: 1, εν: 2, διεν: 2, ιν: 3 }[key];
        var count = multipleBonds.filter(function (bond) { return bond.order === info.order; }).length;
        if (bondOrder !== info.order || info.order > 1 && count !== (key === 'διεν' ? 2 : 1)) {
          throw error('bond-text', 'Το συνθετικό δεν συμφωνεί με τους δεσμούς του μορίου.');
        }
      }
    });
    chosen.hydroxylLocants = sorted(chosen.hydroxylLocants);
    [2, 3].forEach(function (order) {
      chosen.bondLocants[order] = sorted(chosen.bondLocants[order]);
      if (chosen.bondLocants[order].length !== multipleBonds.filter(function (bond) { return bond.order === order; }).length) {
        throw error('bond-locants', 'Οι θέσεις δεν συμφωνούν με τους πολλαπλούς δεσμούς.');
      }
    });
    if (suffixCount !== 1 || chosen.hydroxylLocants.length !== hydroxyls.length) {
      throw error('hydroxyl-locants', 'Οι θέσεις και η κατάληξη δεν συμφωνούν με τις υδροξυλομάδες.');
    }
    return chosen;
  }

  function otherAlcoholParentPaths(snapshot, graph) {
    var chosen = graph.profile, paths = [], max = 0;
    var multiples = snapshot.bonds.filter(function (bond) { return bond.order > 1; });
    function walk(path) {
      // Cover every principal OH and every multiple bond before comparing
      // length. This also excludes an ethyl side path that drops an enyne end.
      if (chosen.hydroxyls.every(function (group) { return path.indexOf(group.carbonAtomId) >= 0; }) &&
          multiples.every(function (bond) { return path.indexOf(bond.a) >= 0 && path.indexOf(bond.b) >= 0; })) {
        if (path.length > max) { max = path.length; paths = []; }
        if (path.length === max) paths.push(path);
      }
      graph.adj.get(path[path.length - 1]).forEach(function (next) {
        if (graph.byId.get(next.id).element === 'C' && path.indexOf(next.id) < 0) walk(path.concat(next.id));
      });
    }
    snapshot.atoms.filter(function (atom) { return atom.element === 'C'; }).forEach(function (atom) { walk([atom.id]); });
    if (max !== chosen.parentLength) throw error('parent-length', 'Το όνομα δεν δηλώνει την πλήρη κύρια αλυσίδα της αλκοόλης.');
    paths = paths.filter(function (path) {
      if (compareVectors(sorted(chosen.hydroxyls.map(function (group) { return path.indexOf(group.carbonAtomId) + 1; })), chosen.hydroxylLocants)) return false;
      if ([2, 3].some(function (order) {
        return compareVectors(sorted(multiples.filter(function (bond) { return bond.order === order; }).map(function (bond) {
          return Math.min(path.indexOf(bond.a), path.indexOf(bond.b)) + 1;
        })), chosen.bondLocants[order]) !== 0;
      })) return false;
      var branches = carbonBranches(snapshot, graph, path), families = Object.keys(chosen.branches);
      return branches.length === families.reduce(function (n, family) { return n + chosen.branches[family]; }, 0) && families.every(function (family) {
        return compareVectors(sorted(branches.filter(function (branch) { return branchFamily(branch, graph) === family; })
          .map(function (branch) { return branch.locant; })), chosen.branchLocants[family]) === 0;
      });
    });
    if (!paths.length) throw error('parent-numbering', 'Η αρίθμηση και τα συνθετικά δεν συμφωνούν με τον μοριακό γράφο.');
    return paths;
  }

  function otherAlcoholMissions(snapshot, graph) {
    var chosen = graph.profile, paths = otherAlcoholParentPaths(snapshot, graph), output = [], families = new Set();
    var branchNames = { μεθυλο: 'methyl', αιθυλο: 'ethyl', ισοπροπυλο: 'isopropyl' };
    function add(piece, kind, family, accepted, prompt, explanation) {
      accepted = uniqueSets(accepted);
      if (!accepted.length || families.has(family)) throw error('mission-target', 'Ο στόχος του συνθετικού δεν είναι έγκυρος.');
      families.add(family);
      output.push({ id: snapshot.moleculeId + ':' + piece.id + ':' + family, pieceId: piece.id,
        kind: kind, family: family, prompt: prompt, explanation: explanation, accepted: accepted });
    }
    snapshot.pieces.forEach(function (piece) {
      var info = chosen.infos.get(piece.id), key = textKey(piece.text);
      if (info.role === 'parent') {
        add(piece, 'atoms', 'parent-chain', paths,
          'Επίλεξε τα άτομα C της κύριας αλυσίδας που δηλώνει το τονισμένο συνθετικό.',
          'Το συνθετικό δηλώνει τα ' + chosen.parentLength + ' άτομα C της κύριας αλυσίδας, που περιλαμβάνει όλες τις OH και τους πολλαπλούς δεσμούς.');
      } else if (info.role === 'branches') {
        var family = branchNames[key.replace(/^(δι|τρι)/, '')];
        var targets = paths.map(function (path) { return carbonBranches(snapshot, graph, path).filter(function (branch) {
          return branchFamily(branch, graph) === family;
        }).reduce(function (ids, branch) { return ids.concat(branch.ids); }, []); });
        add(piece, 'atoms', { methyl: 'branches', ethyl: 'ethyl-branches', isopropyl: 'isopropyl-branches' }[family], targets,
          'Επίλεξε τα άτομα C της αλκυλομάδας που δηλώνει το τονισμένο συνθετικό.',
          'Επιλέγουμε όλα τα άτομα C της αλκυλομάδας έξω από την κύρια αλυσίδα. Τα άτομα H και το άτομο C σύνδεσης της κύριας αλυσίδας μένουν έξω.');
      } else if (info.role === 'bonds' || info.role === 'double-bond-position' || info.role === 'triple-bond-position') {
        var order = info.order, position = info.role !== 'bonds';
        var bonds = snapshot.bonds.filter(function (bond) { return bond.order === order &&
          graph.byId.get(bond.a).element === 'C' && graph.byId.get(bond.b).element === 'C';
        }).map(function (bond) { return bond.id; });
        var label = { 1: 'απλούς', 2: 'διπλούς', 3: 'τριπλούς' }[order];
        add(piece, 'bonds', { 1: 'single-bonds', 2: 'double-bonds', 3: 'triple-bonds' }[order] + (position ? '-position' : ''), [bonds],
          'Επίλεξε τους ' + label + ' δεσμούς μεταξύ ατόμων C ' + (position ? 'των οποίων τη θέση δηλώνει' : 'που δηλώνει') + ' το τονισμένο συνθετικό.',
          position ? 'Ο αριθμός θέσης είναι ο μικρότερος από τους αριθμούς των δύο γειτονικών ατόμων C του αντίστοιχου πολλαπλού δεσμού. Επιλέγουμε τον ίδιο τον δεσμό.' :
            'Το συνθετικό δηλώνει τους ' + label + ' δεσμούς μεταξύ ατόμων C. Επιλέγουμε τους ίδιους τους δεσμούς.');
      } else if (info.role === 'hydroxyl-position') {
        add(piece, 'atoms', 'hydroxyl-position', [chosen.hydroxyls.map(function (group) { return group.carbonAtomId; })],
          'Επίλεξε τα άτομα C που φέρουν τις OH στις θέσεις του τονισμένου συνθετικού.',
          'Οι αριθμοί δηλώνουν τις θέσεις των OH στην κύρια αλυσίδα. Εδώ επιλέγουμε τα άτομα C που συνδέονται με τις OH.');
      } else if (info.role === 'class' || info.role === 'hydroxyl-ending') {
        var atoms = chosen.hydroxyls.reduce(function (ids, group) { return ids.concat(group.oxygenAtomId, group.hydrogenAtomId); }, []);
        add(piece, 'atoms', 'hydroxyl', [atoms],
          'Επίλεξε όλα τα άτομα O και H των υδροξυλομάδων που δηλώνει η τονισμένη κατάληξη.',
          'Η κατάληξη δηλώνει ' + (chosen.hydroxyls.length === 1 ? 'μία υδροξυλομάδα' : chosen.hydroxyls.length + ' υδροξυλομάδες') + '. Κάθε OH περιλαμβάνει το άτομο O και το άτομο H που συνδέεται μαζί του.');
      }
    });
    if (!families.has('parent-chain') || !families.has('hydroxyl')) throw error('missing-mission', 'Δεν αναγνωρίστηκαν όλα τα συνθετικά της αλκοόλης.');
    return output;
  }

  function missions(snapshot) {
    var graph = inspect(snapshot);
    if (snapshot.cycleBank) {
      const bank = root.NameleculeCheckpointBanks.get(snapshot.cycleBank);
      return root.NameleculeCycleStructures.missions(snapshot, [bank.detective[snapshot.moleculeId]].flat());
    }
    if (graph.profile.otherAlcohol) return otherAlcoholMissions(snapshot, graph);
    var chosen = graph.profile, parents = parentSets(snapshot, graph);
    var carbonIds = snapshot.atoms.filter(function (atom) { return atom.element === 'C'; }).map(function (atom) { return atom.id; });
    var branchTargets = {};
    var branchFamilies = Object.keys(chosen.branches).filter(function (family) { return chosen.branches[family] > 0; });
    parents.forEach(function (parent) {
      var components = carbonBranches(snapshot, graph, parent);
      if (components.length !== branchFamilies.reduce(function (total, family) { return total + chosen.branches[family]; }, 0)) {
        throw error('branch-target', 'Το πλήθος των διακλαδώσεων δεν συμφωνεί με το μόριο.');
      }
      branchFamilies.forEach(function (family) {
        var matching = components.filter(function (component) { return branchFamily(component, graph) === family; });
        if (matching.length !== chosen.branches[family]) {
          throw error('branch-target', 'Οι διακλαδώσεις δεν είναι οι αναμενόμενες αλκυλομάδες.');
        }
        if (!branchTargets[family]) branchTargets[family] = [];
        branchTargets[family].push(matching.reduce(function (ids, component) { return ids.concat(component.ids); }, []));
      });
    });
    var groups = literalGroups(snapshot, graph), output = [], families = new Set();
    var roots = { μεθ: 1, αιθ: 2, προπ: 3, βουτ: 4, πεντ: 5, εξ: 6, επτ: 7 };
    var missionFamily = { methyl: 'branches', ethyl: 'ethyl-branches', isopropyl: 'isopropyl-branches' };
    function add(piece, kind, family, accepted, prompt, explanation) {
      accepted = uniqueSets(accepted);
      if (!accepted.length || families.has(family)) throw error('mission-target', 'Δεν βρέθηκε μοναδικός μη κενός στόχος για το συνθετικό.');
      families.add(family);
      output.push({ id: snapshot.moleculeId + ':' + piece.id + ':' + family, pieceId: piece.id,
        kind: kind, family: family, prompt: prompt, explanation: explanation, accepted: accepted });
    }
    snapshot.pieces.forEach(function (piece) {
      var key = textKey(piece.text), rootMatch = /^(μεθ|αιθ|προπ|βουτ|πεντ|εξ|επτ)[αο]?$/.exec(key);
      if (piece.mode === 'compCarbonsCount' && rootMatch) {
        if (roots[rootMatch[1]] !== chosen.parentLength) throw error('root-text', 'Το συνθετικό δεν συμφωνεί με το πλήθος ατόμων C της κύριας αλυσίδας.');
        add(piece, 'atoms', 'parent-chain', parents,
          'Επίλεξε τα άτομα C της κύριας αλυσίδας που δηλώνει το τονισμένο συνθετικό.',
          'Το συνθετικό δηλώνει τα ' + chosen.parentLength + ' άτομα C της κύριας αλυσίδας. Η σειρά επιλογής τους δεν αλλάζει την απάντηση.');
        return;
      }
      if ((piece.mode === 'compBondType' || piece.mode === 'compBondType2') && /^(αν|εν|διεν|ιν)$/.test(key)) {
        var order = key === 'αν' ? 1 : key === 'ιν' ? 3 : 2;
        if (order !== chosen.order) throw error('bond-text', 'Το συνθετικό δεν συμφωνεί με τους δεσμούς του μορίου.');
        var targets = snapshot.bonds.filter(function (bond) {
          return bond.order === order && graph.byId.get(bond.a).element === 'C' && graph.byId.get(bond.b).element === 'C';
        }).map(function (bond) { return bond.id; });
        // Methane and methanoic acid have no C-C edge: never offer an empty task.
        if (!targets.length && order === 1 && carbonIds.length === 1) return;
        if ((key === 'διεν' && targets.length !== 2) || (key === 'εν' && targets.length !== 1)) {
          throw error('bond-multiplier', 'Το συνθετικό δεν συμφωνεί με το πλήθος των πολλαπλών δεσμών.');
        }
        var label = { 1: 'απλούς', 2: 'διπλούς', 3: 'τριπλούς' }[order];
        add(piece, 'bonds', { 1: 'single-bonds', 2: 'double-bonds', 3: 'triple-bonds' }[order], [targets],
          'Επίλεξε όλους τους ' + label + ' δεσμούς μεταξύ ατόμων C που δηλώνει το τονισμένο συνθετικό.',
          'Το συνθετικό δηλώνει τους ' + label + ' δεσμούς μεταξύ ατόμων C. Επιλέγουμε τους ίδιους τους δεσμούς.');
        return;
      }
      var branchMatch = /^(δι)?(μεθυλο|αιθυλο|ισοπροπυλο)$/.exec(key);
      if (/^comp(SecondSub[12]|BranchSub\d+)$/.test(piece.mode) && branchMatch) {
        var familyName = { μεθυλο: 'methyl', αιθυλο: 'ethyl', ισοπροπυλο: 'isopropyl' }[branchMatch[2]];
        var count = branchMatch[1] ? 2 : 1;
        if (chosen.branches[familyName] !== count) throw error('branch-text', 'Το συνθετικό δεν συμφωνεί με τις αλκυλομάδες του μορίου.');
        var groupWords = { methyl: ['της μεθυλομάδας', 'των δύο μεθυλομάδων'], ethyl: ['της αιθυλομάδας', 'των δύο αιθυλομάδων'],
          isopropyl: ['της ισοπροπυλομάδας', 'των δύο ισοπροπυλομάδων'] }[familyName];
        add(piece, 'atoms', missionFamily[familyName], branchTargets[familyName],
          'Επίλεξε τα άτομα C ' + groupWords[count - 1] + ' που δηλώνει το τονισμένο συνθετικό.',
          familyName === 'methyl' ?
            'Κάθε μεθυλομάδα έχει ένα άτομο C έξω από την κύρια αλυσίδα. Τα άτομα H και το άτομο C της κύριας αλυσίδας δεν ανήκουν στην επιλογή.' :
            familyName === 'ethyl' ?
              'Κάθε αιθυλομάδα έχει δύο συνδεδεμένα άτομα C έξω από την κύρια αλυσίδα. Τα άτομα H και το άτομο C της κύριας αλυσίδας δεν ανήκουν στην επιλογή.' :
              'Κάθε ισοπροπυλομάδα έχει τρία άτομα C έξω από την κύρια αλυσίδα και συνδέεται με αυτήν μέσω του μεσαίου ατόμου C. Τα άτομα H και το άτομο C της κύριας αλυσίδας δεν ανήκουν στην επιλογή.');
        return;
      }
      // Native alcohol suffixes may occupy slot 8 / compBondType2. Literal text
      // plus a validated functional graph, rather than a box number, identifies FG.
      var family = { ολη: 'hydroxyl', αλη: 'aldehyde', ονη: 'carbonyl', ικοοξυ: 'carboxyl' }[key];
      if (!family) return; // No locant, isolated multiplier, punctuation or -ιο task.
      if (family !== chosen.group || groups[family].length !== 1) throw error('functional-group', 'Η χαρακτηριστική ομάδα δεν συμφωνεί με το συνθετικό.');
      var words = {
        hydroxyl: ['της υδροξυλομάδας –OH', 'Η υδροξυλομάδα περιλαμβάνει το άτομο O και το άτομο H που συνδέεται μαζί του.'],
        aldehyde: ['της αλδεϋδομάδας –CHO', 'Η αλδεϋδομάδα περιλαμβάνει το άτομο C, το διπλά συνδεδεμένο άτομο O και το αλδεϋδικό άτομο H.'],
        carbonyl: ['της καρβονυλομάδας >C=O', 'Η καρβονυλομάδα περιλαμβάνει το άτομο C και το άτομο O του διπλού δεσμού. Τα γειτονικά άτομα C δεν ανήκουν στην ομάδα.'],
        carboxyl: ['της καρβοξυλομάδας –COOH', 'Η καρβοξυλομάδα περιλαμβάνει το άτομο C, τα δύο άτομα O και το άτομο H του –OH. Το άτομο H που συνδέεται απευθείας με το άτομο C μένει έξω.']
      }[family];
      add(piece, 'atoms', family, groups[family], 'Επίλεξε όλα τα άτομα ' + words[0] + ' που δηλώνει το τονισμένο συνθετικό.', words[1]);
    });
    var expected = 1 + branchFamilies.length + (chosen.group ? 1 : 0) + (carbonIds.length > 1 ? 1 : 0);
    if (output.length !== expected || !families.has('parent-chain') || branchFamilies.some(function (family) {
      return !families.has(missionFamily[family]);
    }) ||
        (chosen.group && !families.has(chosen.group))) {
      throw error('missing-mission', 'Δεν αναγνωρίστηκαν όλα τα αναμενόμενα συνθετικά του μορίου.');
    }
    return output;
  }

  function grade(mission, selection) {
    if (!mission || ['atoms', 'bonds'].indexOf(mission.kind) < 0 || !Array.isArray(mission.accepted) ||
        !mission.accepted.length || mission.accepted.some(function (set) { return !Array.isArray(set) || !set.length || set.some(function (id) { return !idValid(id); }); })) {
      throw error('invalid-mission', 'Η αποστολή δεν έχει έγκυρο στόχο.');
    }
    if (!selection || !Array.isArray(selection.atoms) || !Array.isArray(selection.bonds) ||
        selection.atoms.concat(selection.bonds).some(function (id) { return !idValid(id); })) {
      return { correct: false, kind: 'incorrect' };
    }
    if (!selection.atoms.length && !selection.bonds.length) return { correct: false, kind: 'empty' };
    var other = mission.kind === 'atoms' ? selection.bonds : selection.atoms;
    if (other.length) return { correct: false, kind: 'wrong-kind' };
    var actual = sorted(Array.from(new Set(selection[mission.kind])));
    var exact = mission.accepted.some(function (set) {
      var target = sorted(Array.from(new Set(set)));
      return target.length === actual.length && target.every(function (id, i) { return id === actual[i]; });
    });
    return { correct: exact, kind: exact ? 'exact' : 'incorrect' };
  }

  var api = Object.freeze({ starterIds: starterIds, monoalcoholIds: monoalcoholIds, otherAlcoholIds: otherAlcoholIds, missions: missions, grade: grade, validateSnapshot: validateSnapshot,
    canonicalSnapshot: canonicalSnapshot, assertCanonicalSnapshot: assertCanonicalSnapshot });
  root.NameleculeMolecularDetectiveEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

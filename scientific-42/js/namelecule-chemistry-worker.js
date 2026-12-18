/* One molecule per Worker: the unchanged core54 owns a fresh global scope.
 * No data54, lesson state, DOM, viewer or JSmol is loaded here. */
var selectedMol, mode2D, mainChainMode, jsmeNomeclatureApplet;

(function () {
  'use strict';
  var nlChemistryStarted = false;

  function nlChemistryError(code, message) {
    var error = new Error(message);
    error.code = code;
    return error;
  }

  function nlChemistryValidate(text) {
    if (typeof text !== 'string' || text.length > 100000) {
      throw nlChemistryError('INVALID_MOLECULE', 'Απαιτείται έγκυρος μοριακός τύπος V2000.');
    }
    var graph = fParseMolV2000(text);
    if (!graph || !graph.atoms.length || graph.atoms.length > 128) {
      throw nlChemistryError('INVALID_MOLECULE', 'Ο μοριακός τύπος δεν μπορεί να αναλυθεί.');
    }
    var lines = text.split(/\r?\n/);
    var counts = lines[3].slice(6).replace(/V2000\s*$/, '').trim().split(/\s+/);
    if (!/V2000\s*$/.test(lines[3]) || counts.some(function (n, i) {
      return !/^\d+$/.test(n) || (Number(n) !== 0 && !(i === counts.length - 1 && Number(n) === 999));
    })) throw nlChemistryError('UNSUPPORTED_MOLECULE', 'Δεν υποστηρίζονται πρόσθετα πεδία ή ερωτήματα MOL.');
    var carbonCount = 0;
    graph.atoms.forEach(function (atom, i) {
      if (atom.el === 'C') carbonCount++;
      var metadata = lines[4 + i].slice(34).trim();
      if (!['C', 'H'].includes(atom.el) || (metadata && !metadata.split(/\s+/).every(function (n) { return /^0+$/.test(n); }))) {
        throw nlChemistryError('UNSUPPORTED_MOLECULE', 'Ο πιλότος δέχεται μόνο ουδέτερα αλκάνια χωρίς πρόσθετα χαρακτηριστικά.');
      }
    });
    if (!carbonCount || carbonCount > 20) {
      throw nlChemistryError('UNSUPPORTED_MOLECULE', 'Το μόριο είναι εκτός των ορίων του πιλοτικού ελέγχου.');
    }
    var afterBonds = lines.slice(4 + graph.atoms.length + graph.bonds.length);
    var end = afterBonds.findIndex(function (line) { return /^M  END\s*$/.test(line); });
    if (end < 0 || afterBonds.slice(0, end).some(function (line) { return !!line.trim(); }) ||
        !/^\s*(?:\$\$\$\$\s*)?$/.test(afterBonds.slice(end + 1).join('\n'))) {
      throw nlChemistryError('UNSUPPORTED_MOLECULE', 'Δεν υποστηρίζονται ιδιότητες, ισότοπα ή πολλαπλές εγγραφές MOL.');
    }
    var adjacency = graph.atoms.map(function () { return []; });
    var edges = new Set();
    graph.bonds.forEach(function (bond, i) {
      var key = [Math.min(bond[0], bond[1]), Math.max(bond[0], bond[1])].join('-');
      var tail = lines[4 + graph.atoms.length + i].slice(9).trim();
      if (bond[2] !== 1 || edges.has(key) || (tail && !tail.split(/\s+/).every(function (n) { return /^0+$/.test(n); }))) {
        throw nlChemistryError('UNSUPPORTED_MOLECULE', 'Απαιτούνται απλοί δεσμοί χωρίς στερεοχημικά ή άλλα χαρακτηριστικά.');
      }
      edges.add(key);
      adjacency[bond[0] - 1].push(bond[1] - 1);
      adjacency[bond[1] - 1].push(bond[0] - 1);
    });
    graph.atoms.forEach(function (atom, i) {
      if ((atom.el === 'C' && adjacency[i].length > 4) ||
          (atom.el === 'H' && (adjacency[i].length !== 1 || graph.atoms[adjacency[i][0]].el !== 'C'))) {
        throw nlChemistryError('INVALID_MOLECULE', 'Το σθένος δεν αντιστοιχεί σε ουδέτερο αλκάνιο.');
      }
    });
    var visited = new Set([0]), stack = [0];
    while (stack.length) adjacency[stack.pop()].forEach(function (next) {
      if (!visited.has(next)) { visited.add(next); stack.push(next); }
    });
    if (visited.size !== graph.atoms.length || graph.bonds.length !== graph.atoms.length - 1) {
      throw nlChemistryError('UNSUPPORTED_MOLECULE', 'Απαιτείται ένα συνδεδεμένο άκυκλο αλκάνιο.');
    }
    return { graph: graph, carbonCount: carbonCount };
  }

  function nlChemistryValidateMonoalcohol(text) {
    if (typeof text !== 'string' || text.length > 100000) {
      throw nlChemistryError('INVALID_MOLECULE', 'Απαιτείται έγκυρος μοριακός τύπος V2000.');
    }
    var graph = fParseMolV2000(text);
    if (!graph || !graph.atoms.length || graph.atoms.length > 128) {
      throw nlChemistryError('INVALID_MOLECULE', 'Ο μοριακός τύπος δεν μπορεί να αναλυθεί.');
    }
    var lines = text.split(/\r?\n/);
    var counts = lines[3].slice(6).replace(/V2000\s*$/, '').trim().split(/\s+/);
    if (!/^\s*\d+\s*$/.test(lines[3].slice(0, 3)) || !/^\s*\d+\s*$/.test(lines[3].slice(3, 6)) ||
        !/V2000\s*$/.test(lines[3]) || counts.some(function (n, i) {
          return !/^\d+$/.test(n) || (Number(n) !== 0 && !(i === counts.length - 1 && Number(n) === 999));
        })) throw nlChemistryError('UNSUPPORTED_MOLECULE', 'Δεν υποστηρίζονται πρόσθετα πεδία ή ερωτήματα MOL.');
    var carbonCount = 0, oxygenIndex = -1;
    graph.atoms.forEach(function (atom, i) {
      if (atom.el === 'C') carbonCount++;
      if (atom.el === 'O') {
        if (oxygenIndex !== -1) throw nlChemistryError('UNSUPPORTED_MOLECULE', 'Απαιτείται ακριβώς μία υδροξυλομάδα OH.');
        oxygenIndex = i;
      }
      var line = lines[4 + i], metadata = line.slice(34).trim();
      if (['C', 'H', 'O'].indexOf(atom.el) < 0 ||
          [line.slice(0, 10), line.slice(10, 20), line.slice(20, 30)].some(function (n) { return !n.trim(); }) ||
          (metadata && !metadata.split(/\s+/).every(function (n) { return /^0+$/.test(n); }))) {
        throw nlChemistryError('UNSUPPORTED_MOLECULE', 'Απαιτείται ουδέτερη κορεσμένη μονοσθενής αλκοόλη χωρίς πρόσθετα χαρακτηριστικά.');
      }
    });
    if (!carbonCount || carbonCount > 20 || oxygenIndex < 0) {
      throw nlChemistryError('UNSUPPORTED_MOLECULE', 'Απαιτείται κορεσμένη μονοσθενής αλκοόλη εντός των ορίων του ελέγχου.');
    }
    var afterBonds = lines.slice(4 + graph.atoms.length + graph.bonds.length);
    var end = afterBonds.findIndex(function (line) { return /^M  END\s*$/.test(line); });
    if (end < 0 || afterBonds.slice(0, end).some(function (line) { return !!line.trim(); }) ||
        !/^\s*(?:\$\$\$\$\s*)?$/.test(afterBonds.slice(end + 1).join('\n'))) {
      throw nlChemistryError('UNSUPPORTED_MOLECULE', 'Δεν υποστηρίζονται ιδιότητες, ισότοπα ή πολλαπλές εγγραφές MOL.');
    }
    var adjacency = graph.atoms.map(function () { return []; }), edges = new Set();
    graph.bonds.forEach(function (bond, i) {
      var key = [Math.min(bond[0], bond[1]), Math.max(bond[0], bond[1])].join('-');
      var tail = lines[4 + graph.atoms.length + i].slice(9).trim();
      if (bond[2] !== 1 || edges.has(key) || (tail && !tail.split(/\s+/).every(function (n) { return /^0+$/.test(n); }))) {
        throw nlChemistryError('UNSUPPORTED_MOLECULE', 'Απαιτούνται απλοί δεσμοί χωρίς στερεοχημικά ή άλλα χαρακτηριστικά.');
      }
      edges.add(key);
      adjacency[bond[0] - 1].push(bond[1] - 1);
      adjacency[bond[1] - 1].push(bond[0] - 1);
    });
    graph.atoms.forEach(function (atom, i) {
      var degree = adjacency[i].length;
      if ((atom.el === 'C' && degree !== 4) || (atom.el === 'O' && degree !== 2) ||
          (atom.el === 'H' && (degree !== 1 || ['C', 'O'].indexOf(graph.atoms[adjacency[i][0]].el) < 0))) {
        throw nlChemistryError('INVALID_MOLECULE', 'Απαιτούνται όλα τα άτομα H ρητά και σθένη C τέσσερα, O δύο και H ένα.');
      }
    });
    var oxygenNeighbours = adjacency[oxygenIndex];
    var hydroxylCarbon = oxygenNeighbours.filter(function (i) { return graph.atoms[i].el === 'C'; });
    var hydroxylHydrogen = oxygenNeighbours.filter(function (i) { return graph.atoms[i].el === 'H'; });
    if (hydroxylCarbon.length !== 1 || hydroxylHydrogen.length !== 1) {
      throw nlChemistryError('UNSUPPORTED_MOLECULE', 'Το άτομο O πρέπει να συνδέεται με ένα άτομο C και ένα άτομο H.');
    }
    var visited = new Set([0]), stack = [0];
    while (stack.length) adjacency[stack.pop()].forEach(function (next) {
      if (!visited.has(next)) { visited.add(next); stack.push(next); }
    });
    if (visited.size !== graph.atoms.length || graph.bonds.length !== graph.atoms.length - 1) {
      throw nlChemistryError('UNSUPPORTED_MOLECULE', 'Απαιτείται μία συνδεδεμένη άκυκλη κορεσμένη μονοσθενής αλκοόλη.');
    }
    return { graph: graph, carbonCount: carbonCount, hydroxyl: {
      oxygenAtomId: oxygenIndex + 1, hydrogenAtomId: hydroxylHydrogen[0] + 1, carbonAtomId: hydroxylCarbon[0] + 1
    } };
  }

  // This source is explicitly opt-in; the legacy and monoalcohol validators
  // above retain their original acceptance boundaries and response contracts.
  var checkpointFamilies = Object.freeze({"alkadienes-completion-v1":{"bonds":[2,2],"series":"alkadienes"},"alkenes-pilot-v1":{"bonds":[2],"series":"alkenes"},"alkynes-completion-v1":{"bonds":[3],"series":"alkynes"},"enynes-completion-v1":{"bonds":[2,3],"series":"enynes"},"monoether-completion-v1":{"oxygen":true,"saturatedMono":true,"series":"ether"},"other-aldehyde-completion-v1":{"oxygen":true,"saturatedMono":false,"series":"aldehyde"},"other-carboxylic-acid-completion-v1":{"oxygen":true,"saturatedMono":false,"series":"carboxylicAcid"},"other-ketone-completion-v1":{"oxygen":true,"saturatedMono":false,"series":"ketone"},"saturated-monoaldehyde-completion-v1":{"oxygen":true,"saturatedMono":true,"series":"aldehyde"},"saturated-monocarboxylic-acid-completion-v1":{"oxygen":true,"saturatedMono":true,"series":"carboxylicAcid"},"saturated-monoketone-completion-v1":{"oxygen":true,"saturatedMono":true,"series":"ketone"}});

  function nlChemistryValidateOtherAlcohol(text, family) {
    if (typeof text !== 'string' || text.length > 100000) throw nlChemistryError('INVALID_MOLECULE', 'Απαιτείται έγκυρος μοριακός τύπος V2000.');
    var lines = text.split(/\r?\n/), countLine = lines[3] || '';
    var atomCount = Number(countLine.slice(0, 3)), bondCount = Number(countLine.slice(3, 6));
    var counts = countLine.slice(6).replace(/V2000\s*$/, '').trim().split(/\s+/);
    if (!/^\s*\d+\s*$/.test(countLine.slice(0, 3)) || !/^\s*\d+\s*$/.test(countLine.slice(3, 6)) ||
        !/V2000\s*$/.test(countLine) || counts.some(function (n, i) {
          return !/^\d+$/.test(n) || (Number(n) !== 0 && !(i === counts.length - 1 && Number(n) === 999));
        })) throw nlChemistryError('UNSUPPORTED_MOLECULE', 'Δεν υποστηρίζονται πρόσθετα πεδία ή ερωτήματα MOL.');
    if (!atomCount || atomCount > 128 || !bondCount || lines.length < 4 + atomCount + bondCount) throw nlChemistryError('INVALID_MOLECULE', 'Ο μοριακός τύπος δεν μπορεί να αναλυθεί.');
    var graph = fParseMolV2000(text);
    if (!graph || graph.atoms.length !== atomCount || graph.bonds.length !== bondCount) throw nlChemistryError('INVALID_MOLECULE', 'Ο μοριακός τύπος δεν μπορεί να αναλυθεί.');
    var carbonCount = 0, oxygens = [];
    function zeroMetadata(value) { return !value.trim() || value.trim().split(/\s+/).every(function (n) { return /^0+$/.test(n); }); }
    graph.atoms.forEach(function (atom, i) {
      var line = lines[4 + i];
      if (atom.el === 'C') carbonCount++;
      if (atom.el === 'O') oxygens.push(i);
      if (!['C', 'H', 'O'].includes(atom.el) || !zeroMetadata(line.slice(34)) ||
          [line.slice(0, 10), line.slice(10, 20), line.slice(20, 30)].some(function (n) { return !n.trim() || !Number.isFinite(Number(n)); })) {
        throw nlChemistryError('UNSUPPORTED_MOLECULE', 'Απαιτείται ουδέτερη αλκοόλη με άτομα C, H και O χωρίς πρόσθετα χαρακτηριστικά.');
      }
    });
    if (!carbonCount || carbonCount > 20 || (family && !family.oxygen ? oxygens.length !== 0 : !oxygens.length)) throw nlChemistryError('UNSUPPORTED_MOLECULE', 'Απαιτείται αλκοόλη εντός των ορίων του ελέγχου.');
    var afterBonds = lines.slice(4 + atomCount + bondCount), end = afterBonds.findIndex(function (line) { return /^M  END\s*$/.test(line); });
    if (end < 0 || afterBonds.slice(0, end).some(function (line) { return !!line.trim(); }) ||
        !/^\s*(?:\$\$\$\$\s*)?$/.test(afterBonds.slice(end + 1).join('\n'))) throw nlChemistryError('UNSUPPORTED_MOLECULE', 'Δεν υποστηρίζονται ιδιότητες, ισότοπα ή πολλαπλές εγγραφές MOL.');
    var adjacency = graph.atoms.map(function () { return []; }), valence = graph.atoms.map(function () { return 0; }), edges = new Set(), multipleBonds = [];
    graph.bonds.forEach(function (bond, i) {
      var a = bond[0] - 1, b = bond[1] - 1, order = bond[2], line = lines[4 + atomCount + i];
      if (![line.slice(0, 3), line.slice(3, 6), line.slice(6, 9)].every(function (n) { return /^\s*\d+\s*$/.test(n); }) ||
          !Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= atomCount || b >= atomCount || a === b || ![1, 2, 3].includes(order) || !zeroMetadata(line.slice(9))) {
        throw nlChemistryError('UNSUPPORTED_MOLECULE', 'Απαιτούνται έγκυροι δεσμοί χωρίς στερεοχημικά ή άλλα χαρακτηριστικά.');
      }
      var key = [Math.min(a, b), Math.max(a, b)].join('-');
      var elements = [graph.atoms[a].el, graph.atoms[b].el].sort().join('');
      if (edges.has(key) || order !== 1 && elements !== 'CC' && !(family?.oxygen && elements === 'CO' && order === 2)) throw nlChemistryError('UNSUPPORTED_MOLECULE', 'Πολλαπλοί δεσμοί επιτρέπονται μόνο μεταξύ ατόμων C.');
      edges.add(key); adjacency[a].push(b); adjacency[b].push(a); valence[a] += order; valence[b] += order;
      if (order > 1 && elements === 'CC') multipleBonds.push({ atomIds: [a + 1, b + 1], order: order });
    });
    graph.atoms.forEach(function (atom, i) {
      if (valence[i] !== { C: 4, O: 2, H: 1 }[atom.el] || atom.el === 'H' && !['C', 'O'].includes(graph.atoms[adjacency[i][0]].el)) {
        throw nlChemistryError('INVALID_MOLECULE', 'Απαιτούνται όλα τα άτομα H ρητά και σθένη C τέσσερα, O δύο και H ένα.');
      }
    });
    if (family && !family.oxygen && JSON.stringify(multipleBonds.map(function (bond) { return bond.order; }).sort()) !== JSON.stringify(family.bonds))
      throw nlChemistryError('UNSUPPORTED_MOLECULE', 'Οι πολλαπλοί δεσμοί δεν ταιριάζουν με την ομάδα της άσκησης.');
    var hydroxyls = (family?.oxygen ? [] : oxygens).map(function (oxygen) {
      var carbons = adjacency[oxygen].filter(function (i) { return graph.atoms[i].el === 'C'; });
      var hydrogens = adjacency[oxygen].filter(function (i) { return graph.atoms[i].el === 'H'; });
      if (carbons.length !== 1 || hydrogens.length !== 1 || multipleBonds.some(function (bond) { return bond.atomIds.includes(carbons[0] + 1); })) {
        throw nlChemistryError('UNSUPPORTED_MOLECULE', 'Κάθε OH πρέπει να συνδέεται με κορεσμένο άτομο C.');
      }
      return { oxygenAtomId: oxygen + 1, hydrogenAtomId: hydrogens[0] + 1, carbonAtomId: carbons[0] + 1 };
    });
    var visited = new Set([0]), stack = [0];
    while (stack.length) adjacency[stack.pop()].forEach(function (next) { if (!visited.has(next)) { visited.add(next); stack.push(next); } });
    if (visited.size !== atomCount || bondCount !== atomCount - 1) throw nlChemistryError('UNSUPPORTED_MOLECULE', 'Απαιτείται μία συνδεδεμένη άκυκλη αλκοόλη.');
    return { graph: graph, carbonCount: carbonCount, hydroxyls: hydroxyls, multipleBonds: multipleBonds };
  }

  self.onmessage = function (event) {
    if (nlChemistryStarted) return;
    nlChemistryStarted = true;
    var request = event.data || {};
    try {
      if (request.type !== 'analyze' || typeof request.requestId !== 'string' ||
          !request.molecule || typeof request.molecule.id !== 'string' ||
          !/^[a-f0-9]{64}$/.test(request.engineSHA256 || '') ||
          typeof request.engineURL !== 'string' ||
          request.source !== undefined && !Object.hasOwn(checkpointFamilies, request.source) && !['legacy', 'enriched', 'monoalcohols', 'other-alcohols'].includes(request.source)) {
        throw nlChemistryError('INVALID_REQUEST', 'Η αίτηση ανάλυσης δεν είναι έγκυρη.');
      }
      var verifiedSourceURL = new URL(request.engineURL);
      if (verifiedSourceURL.protocol !== 'blob:' || verifiedSourceURL.origin !== self.location.origin) {
        throw nlChemistryError('INVALID_REQUEST', 'Η πηγή της χημικής μηχανής δεν είναι έγκυρη.');
      }
      // The client created this Blob from the exact bytes it hashed, never a
      // second network read. importScripts executes the unchanged core source.
      importScripts(verifiedSourceURL.href);
      var monoalcohol = request.source === 'monoalcohols', otherAlcohol = request.source === 'other-alcohols', alcohol = monoalcohol || otherAlcohol;
      var family = Object.hasOwn(checkpointFamilies, request.source) ? checkpointFamilies[request.source] : null;
      var validated = otherAlcohol || family ? nlChemistryValidateOtherAlcohol(request.molecule.mol, family) : monoalcohol ? nlChemistryValidateMonoalcohol(request.molecule.mol) : nlChemistryValidate(request.molecule.mol);
      var graph = validated.graph;
      selectedMol = request.molecule.id;
      mode2D = 'expanded';
      mainChainMode = 'algorithmic';
      jsmeNomeclatureApplet = {
        totalNumberOfAtoms: function () { return graph.atoms.length; },
        totalNumberOfBonds: function () { return graph.bonds.length; },
        getAtom: function (_m, i) { return { label: graph.atoms[i - 1].el }; },
        getBond: function (_m, i) { return { atoms: graph.bonds[i - 1].slice(0, 2), order: graph.bonds[i - 1][2] }; },
        molFile: function () { return request.molecule.mol; }
      };
      fAnalyseStructure();
      fDetectMolType();
      fGuessName();
      var classification = fGetMoleculeClassification();
      if ((alcohol ? classification.seriesKey !== 'alcohol' || classification.chemicalClass !== 'alcohols' : classification.seriesKey !== (family ? family.series : 'alkanes')) || typeof currentMolName !== 'string' ||
          !currentMolName || !Array.isArray(nameComponentsList) || nameComponentsList.length !== 12 ||
          !Array.isArray(mainChainAtomsList) || !mainChainAtomsList.length) {
        throw nlChemistryError('ANALYSIS_FAILED', alcohol ? 'Η χημική μηχανή δεν επέστρεψε πλήρη ανάλυση αλκοόλης.' : 'Η χημική μηχανή δεν επέστρεψε πλήρη ανάλυση αλκανίου.');
      }
      if (family?.oxygen) {
        const groupCount = functionalGroupObj[family.series]?.O?.length;
        const saturatedMono = groupCount === 1 && !validated.multipleBonds.length;
        if (!groupCount || classification.functionalGroups.length !== 1 || saturatedMono !== family.saturatedMono)
          throw nlChemistryError('UNSUPPORTED_MOLECULE', 'Οι χαρακτηριστικές ομάδες ή οι δεσμοί δεν ταιριάζουν με την ομάδα της άσκησης.');
      }
      if (monoalcohol) {
        validated.hydroxyl.locant = mainChainAtomsList.indexOf(validated.hydroxyl.carbonAtomId) + 1;
        if (!validated.hydroxyl.locant) throw nlChemistryError('ANALYSIS_FAILED', 'Η κύρια αλυσίδα πρέπει να περιλαμβάνει το άτομο C που φέρει την OH.');
      }
      if (otherAlcohol || family) {
        validated.hydroxyls.forEach(function (hydroxyl) {
          hydroxyl.locant = mainChainAtomsList.indexOf(hydroxyl.carbonAtomId) + 1;
          if (!hydroxyl.locant) throw nlChemistryError('ANALYSIS_FAILED', 'Η κύρια αλυσίδα πρέπει να περιλαμβάνει όλα τα άτομα C που φέρουν OH.');
        });
        validated.multipleBonds.forEach(function (bond) {
          var locants = bond.atomIds.map(function (id) { return mainChainAtomsList.indexOf(id) + 1; });
          if (!locants[0] || !locants[1] || Math.abs(locants[0] - locants[1]) !== 1) throw nlChemistryError('ANALYSIS_FAILED', 'Η κύρια αλυσίδα πρέπει να περιλαμβάνει τους πολλαπλούς δεσμούς.');
          bond.locant = Math.min(locants[0], locants[1]);
        });
      }
      self.postMessage({ type: 'result', requestId: request.requestId, result: {
        moleculeId: selectedMol,
        name: currentMolName,
        parts: nameComponentsList.slice(),
        rootVocabulary: nameMainCompList1.slice(),
        chain: mainChainAtomsList.slice(),
        numberedChains: Array.from(new Map(mainChainPool.flatMap(({ chain }) => {
          return [chain, chain.slice().reverse()].filter(path =>
            fOrientChainPath(path.map(id => id - 1)).every((id, index) => id + 1 === path[index]));
        }).map(path => [path.join(','), path])).values()),
        branches: fGetHydrocarbonSubstituentInfo(),
        classification: classification,
        carbonCount: validated.carbonCount,
        engineSHA256: request.engineSHA256,
        ...(family ? { source: request.source, multipleBonds: validated.multipleBonds } : {}),
        ...(monoalcohol ? { hydroxyl: validated.hydroxyl } : {}),
        ...(otherAlcohol ? { source: 'other-alcohols', hydroxyls: validated.hydroxyls, multipleBonds: validated.multipleBonds } : {})
      }});
    } catch (error) {
      self.postMessage({ type: 'error', requestId: request.requestId, error: {
        code: error.code || 'ENGINE_FAILED',
        message: error.message || 'Η χημική ανάλυση απέτυχε.'
      }});
    } finally {
      self.close();
    }
  };
}());

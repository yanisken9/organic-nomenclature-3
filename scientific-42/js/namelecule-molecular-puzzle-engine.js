(function (root) {
  'use strict';

  // Candidates are bounded trees of fixed atom groups. Carbon is the legacy
  // default; explicit alcohol profiles add OH and, for other-alcohols, C-C
  // multiple bonds. Legacy profile encodings remain unchanged.
  // Coordinates belong to presentation and never determine chemical identity.
  var MAX_NODES = 32;
  var MAX_SOURCE_ATOMS = MAX_NODES * 5;

  function result(valid, code, message) {
    return { valid: valid, code: code, message: message };
  }

  function fail(code, message) {
    return result(false, code, message);
  }

  function isMonoalcohol(profile) {
    return profile === 'monoalcohols' || !!profile &&
      (profile.source === 'monoalcohols' || profile.id === 'monoalcohols');
  }

  function isOtherAlcohol(profile) {
    return profile === 'other-alcohols' || !!profile &&
      (profile.source === 'other-alcohols' || profile.id === 'other-alcohols');
  }

  function isBankHydrocarbon(profile) {
    return root.NameleculeCheckpointBanks?.get(profile)?.puzzle?.elementProfile === "acyclic-carbon";
  }
  function isBankOxygen(profile) {
    return root.NameleculeCheckpointBanks?.get(profile)?.puzzle?.elementProfile === "acyclic-oxygen";
  }
  function element(node) { return node.element === undefined ? 'C' : node.element; }
  function valence(node) { return element(node) === 'O' ? 2 : 4; }

  function inspect(graph, profile) {
    var monoalcohol = isMonoalcohol(profile);
    var otherAlcohol = isOtherAlcohol(profile);
    var oxygen = isBankOxygen(profile);
    var alcohol = monoalcohol || otherAlcohol;
    var multiple = otherAlcohol || isBankHydrocarbon(profile) || oxygen;
    if (!graph || !Array.isArray(graph.nodes) || !Array.isArray(graph.bonds)) {
      return { error: fail('malformed', 'Η κατασκευή δεν μπορεί να ελεγχθεί. Δοκίμασε ξανά.') };
    }
    if (!graph.nodes.length) {
      return { error: fail('empty', 'Πρόσθεσε πρώτα τα κομμάτια του μορίου.') };
    }
    if (graph.nodes.length > MAX_NODES || graph.bonds.length > MAX_NODES * 2) {
      return { error: fail('limit', 'Η κατασκευή έχει υπερβολικά πολλά κομμάτια. Αφαίρεσε όσα δεν χρειάζονται.') };
    }

    var byId = new Map();
    var neighbours = new Map();
    var weights = new Map();
    var orders = new Map();
    for (var i = 0; i < graph.nodes.length; i += 1) {
      var node = graph.nodes[i];
      if (!node || typeof node.id !== 'string' || !node.id.length || node.id.length > 128 ||
          !Number.isInteger(node.hydrogens) || node.hydrogens < 0 || node.hydrogens > 4) {
        return { error: fail('node', 'Κάποιο κομμάτι δεν είναι έγκυρη ομάδα CH₄, CH₃, CH₂, CH ή C.') };
      }
      if (element(node) !== 'C' && !(element(node) === 'O' && (alcohol && node.hydrogens === 1 || oxygen && node.hydrogens <= 1))) {
        return { error: fail('element', otherAlcohol ?
          'Χρησιμοποίησε ομάδες CH₄, CH₃, CH₂, CH και C και ομάδες OH.' : monoalcohol ?
          'Χρησιμοποίησε ομάδες CH₄, CH₃, CH₂, CH και C και μία ομάδα OH.' :
          'Στα αλκάνια χρησιμοποιούμε μόνο ομάδες CH₄, CH₃, CH₂, CH και C.') };
      }
      if (byId.has(node.id)) {
        return { error: fail('duplicate-node', 'Δύο κομμάτια έχουν το ίδιο αναγνωριστικό. Δοκίμασε ξανά.') };
      }
      byId.set(node.id, node);
      neighbours.set(node.id, []);
      weights.set(node.id, 0);
      orders.set(node.id, new Map());
    }

    if (monoalcohol && (graph.nodes.filter(function (atom) { return element(atom) === 'O'; }).length !== 1 ||
        !graph.nodes.some(function (atom) { return element(atom) === 'C'; }))) {
      return { error: fail('oxygen-count', 'Η μονοσθενής αλκοόλη χρειάζεται ακριβώς μία ομάδα OH συνδεδεμένη με άτομο C.') };
    }
    if (otherAlcohol && (!graph.nodes.some(function (atom) { return element(atom) === 'O'; }) ||
        !graph.nodes.some(function (atom) { return element(atom) === 'C'; }))) {
      return { error: fail('oxygen-count', 'Η αλκοόλη χρειάζεται τουλάχιστον μία ομάδα OH συνδεδεμένη με άτομο C.') };
    }

    var seen = new Set();
    for (var j = 0; j < graph.bonds.length; j += 1) {
      var bond = graph.bonds[j];
      if (!bond || typeof bond.a !== 'string' || typeof bond.b !== 'string' ||
          !byId.has(bond.a) || !byId.has(bond.b)) {
        return { error: fail('bond-endpoint', 'Κάποιος δεσμός δεν συνδέει δύο υπάρχοντα κομμάτια.') };
      }
      if (bond.a === bond.b) {
        return { error: fail('self-bond', alcohol ? 'Ένας δεσμός χρειάζεται δύο διαφορετικά άτομα.' : 'Ένας δεσμός χρειάζεται δύο διαφορετικά άτομα C.') };
      }
      if (multiple ? !Number.isInteger(bond.order) || bond.order < 1 || bond.order > 3 : bond.order !== 1) {
        return { error: fail('bond-order', otherAlcohol ? 'Χρησιμοποίησε απλούς, διπλούς ή τριπλούς δεσμούς μεταξύ ατόμων C.' : monoalcohol ? 'Στις κορεσμένες μονοσθενείς αλκοόλες χρησιμοποιούμε μόνο απλούς δεσμούς.' : 'Στα αλκάνια χρησιμοποιούμε μόνο απλούς δεσμούς μεταξύ ατόμων C.') };
      }
      if (oxygen) {
        var elements = [element(byId.get(bond.a)), element(byId.get(bond.b))].sort().join('');
        if (elements === 'OO' || elements === 'CO' && bond.order > 2) {
          return { error: fail('oxygen-bond', 'Στις ενώσεις αυτής της άσκησης το άτομο O συνδέεται με άτομο C με απλό ή διπλό δεσμό.') };
        }
      }
      if (otherAlcohol && (element(byId.get(bond.a)) === 'O' || element(byId.get(bond.b)) === 'O') &&
          (bond.order !== 1 || element(byId.get(bond.a)) === element(byId.get(bond.b)))) {
        return { error: fail('hydroxyl-bond', 'Κάθε ομάδα OH συνδέεται με έναν απλό δεσμό με άτομο C.') };
      }
      var key = JSON.stringify(bond.a < bond.b ? [bond.a, bond.b] : [bond.b, bond.a]);
      if (seen.has(key)) {
        return { error: fail('duplicate-bond', alcohol ? 'Ανάμεσα στα ίδια δύο άτομα υπάρχει ήδη δεσμός.' : 'Ανάμεσα στα ίδια δύο άτομα C υπάρχει ήδη δεσμός.') };
      }
      seen.add(key);
      neighbours.get(bond.a).push(bond.b);
      neighbours.get(bond.b).push(bond.a);
      weights.set(bond.a, weights.get(bond.a) + bond.order);
      weights.set(bond.b, weights.get(bond.b) + bond.order);
      orders.get(bond.a).set(bond.b, bond.order);
      orders.get(bond.b).set(bond.a, bond.order);
    }

    // Diagnose impossible valence immediately, including an attached CH4 group.
    for (var k = 0; k < graph.nodes.length; k += 1) {
      var current = graph.nodes[k];
      if (current.hydrogens + weights.get(current.id) > valence(current)) {
        return { error: fail('overvalence', alcohol || oxygen ? 'Έλεγξε τις ομάδες και τις συνδέσεις τους. Κάθε άτομο C σχηματίζει τέσσερις δεσμούς και το άτομο O δύο.' : 'Κάποιο άτομο C έχει περισσότερους από τέσσερις δεσμούς. Έλεγξε τις ομάδες και τις συνδέσεις τους.') };
      }
    }

    var visited = new Set();
    var pending = [graph.nodes[0].id];
    while (pending.length) {
      var id = pending.pop();
      if (visited.has(id)) continue;
      visited.add(id);
      neighbours.get(id).forEach(function (other) {
        if (!visited.has(other)) pending.push(other);
      });
    }
    if (visited.size !== graph.nodes.length) {
      return { error: fail('disconnected', 'Υπάρχουν κομμάτια που δεν συνδέονται με την υπόλοιπη δομή.') };
    }
    if (graph.bonds.length !== graph.nodes.length - 1) {
      return { error: fail('cycle', isBankHydrocarbon(profile) ? 'Η κατασκευή σχηματίζει δακτύλιο. Εδώ χτίζουμε άκυκλους υδρογονάνθρακες.' : otherAlcohol ? 'Η κατασκευή σχηματίζει δακτύλιο. Εδώ χτίζουμε αλκοόλες ανοικτής αλυσίδας.' : monoalcohol ? 'Η κατασκευή σχηματίζει δακτύλιο. Εδώ χτίζουμε κορεσμένες μονοσθενείς αλκοόλες ανοικτής αλυσίδας.' : 'Η κατασκευή σχηματίζει δακτύλιο. Εδώ χτίζουμε αλκάνια με ανοικτή αλυσίδα.') };
    }
    for (var n = 0; n < graph.nodes.length; n += 1) {
      var atom = graph.nodes[n];
      if (atom.hydrogens + weights.get(atom.id) !== valence(atom)) {
        return { error: fail('hydrogens', oxygen ? 'Έλεγξε τους δεσμούς των κομματιών. Το άτομο C έχει σθένος τέσσερα και το άτομο O δύο.' : alcohol ? 'Οι ομάδες πρέπει να συμφωνούν με τους δεσμούς τους. Κάθε άτομο C σχηματίζει τέσσερις δεσμούς και η ομάδα OH συνδέεται με ένα άτομο C.' : 'Οι ομάδες CH₄, CH₃, CH₂, CH και C πρέπει να συμφωνούν με τους δεσμούς τους. Κάθε άτομο C σχηματίζει συνολικά τέσσερις δεσμούς.') };
      }
      if (otherAlcohol && element(atom) === 'O') {
        var attached = neighbours.get(atom.id)[0];
        if (neighbours.get(attached).some(function (other) { return orders.get(attached).get(other) !== 1; })) {
          return { error: fail('hydroxyl-saturation', 'Η ομάδα OH πρέπει να συνδέεται με άτομο C που σχηματίζει μόνο απλούς δεσμούς.') };
        }
      }
    }
    return { byId: byId, neighbours: neighbours, orders: orders, monoalcohol: monoalcohol, otherAlcohol: otherAlcohol };
  }

  function validate(graph, profile) {
    var checked = inspect(graph, profile);
    return checked.error || result(true, 'valid', isBankOxygen(profile) ? 'Η κατασκευή είναι έγκυρη δομή ανοικτής αλυσίδας.' : isBankHydrocarbon(profile) ? 'Η κατασκευή είναι έγκυρος άκυκλος υδρογονάνθρακας.' : isOtherAlcohol(profile) ? 'Η κατασκευή είναι έγκυρη αλκοόλη ανοικτής αλυσίδας.' : isMonoalcohol(profile) ? 'Η κατασκευή είναι έγκυρη κορεσμένη μονοσθενής αλκοόλη ανοικτής αλυσίδας.' : 'Η κατασκευή είναι έγκυρο αλκάνιο ανοικτής αλυσίδας.');
  }

  function canonical(graph, profile) {
    var checked = inspect(graph, profile);
    if (checked.error) {
      var error = new Error(checked.error.message);
      error.code = checked.error.code;
      throw error;
    }
    // Exact rooted-tree encodings are compared for every possible root. At the
    // bounded size of 32 nodes this is small, and avoids relying on a count or
    // degree signature that would conflate distinct constitutional isomers.
    function encode(id, parent) {
      var children = checked.neighbours.get(id).filter(function (child) {
        return child !== parent;
      }).map(function (child) {
        return ((checked.otherAlcohol || isBankHydrocarbon(profile) || isBankOxygen(profile)) ? checked.orders.get(id).get(child) + ':' : '') + encode(child, id);
      }).sort();
      var node = checked.byId.get(id);
      return '(' + (checked.monoalcohol || checked.otherAlcohol || isBankOxygen(profile) ? element(node) : '') + node.hydrogens + ':' + children.join('') + ')';
    }
    return graph.nodes.map(function (node) { return encode(node.id, null); }).sort()[0];
  }

  function grade(candidate, target, profile) {
    var expected = validate(target, profile);
    if (!expected.valid) {
      return { correct: false, code: 'target-invalid', message: 'Το μόριο της άσκησης δεν μπορεί να ελεγχθεί. Διάλεξε άλλο μόριο.' };
    }
    var checked = validate(candidate, profile);
    if (!checked.valid) {
      return { correct: false, code: checked.code, message: checked.message };
    }
    if (canonical(candidate, profile) === canonical(target, profile)) {
      return { correct: true, code: 'correct', message: 'Σωστά! Η δομή που κατασκεύασες αντιστοιχεί στο όνομα.' };
    }
    return {
      correct: false,
      code: 'mismatch',
      message: isBankOxygen(profile) ? 'Σύγκρινε τις χαρακτηριστικές ομάδες, τη συνδεσμολογία και τις τάξεις των δεσμών.' : isBankHydrocarbon(profile) ? 'Η δομή σου δεν αντιστοιχεί ακόμη στο όνομα. Έλεγξε την κύρια αλυσίδα, το είδος και τις θέσεις των πολλαπλών δεσμών και τις διακλαδώσεις και δοκίμασε ξανά.' : isOtherAlcohol(profile) ? 'Η δομή σου δεν αντιστοιχεί ακόμη στο όνομα. Έλεγξε την κύρια αλυσίδα, το πλήθος και τις θέσεις των ομάδων OH, τους πολλαπλούς δεσμούς και τις διακλαδώσεις και δοκίμασε ξανά.' : isMonoalcohol(profile) ? 'Η δομή σου δεν αντιστοιχεί ακόμη στο όνομα. Έλεγξε την κύρια αλυσίδα και τις θέσεις της ομάδας OH και των διακλαδώσεων και δοκίμασε ξανά.' : 'Η δομή σου δεν αντιστοιχεί ακόμη στο όνομα. Έλεγξε την κύρια αλυσίδα και τις θέσεις των διακλαδώσεων και δοκίμασε ξανά.'
    };
  }

  function sourceError(message) {
    var error = new Error(message);
    error.code = 'source-mol';
    return error;
  }

  function integerField(line, start, length, required) {
    var raw = line.slice(start, start + length).trim();
    if (!raw && !required) return 0;
    if (!/^\d+$/.test(raw)) throw sourceError('Μη έγκυρο αριθμητικό πεδίο στο MOL.');
    return Number(raw);
  }

  function parseMol(mol, profile) {
    var monoalcohol = isMonoalcohol(profile);
    var otherAlcohol = isOtherAlcohol(profile);
    var oxygen = isBankOxygen(profile);
    var alcohol = monoalcohol || otherAlcohol;
    var multiple = otherAlcohol || isBankHydrocarbon(profile) || oxygen;
    if (typeof mol !== 'string' || mol.length > 100000) {
      throw sourceError('Δεν δόθηκε έγκυρο αρχείο MOL.');
    }
    var lines = mol.replace(/\r\n?/g, '\n').split('\n');
    if (lines.length < 5 || !/V2000\s*$/.test(lines[3])) {
      throw sourceError('Απαιτείται αρχείο MOL V2000.');
    }
    var atomCount = integerField(lines[3], 0, 3, true);
    var bondCount = integerField(lines[3], 3, 3, true);
    if (!atomCount || atomCount > MAX_SOURCE_ATOMS || bondCount > MAX_SOURCE_ATOMS * 2 ||
        lines.length < 4 + atomCount + bondCount + 1) {
      throw sourceError('Το μέγεθος ή οι εγγραφές του MOL δεν είναι έγκυρα.');
    }
    if (multiple) {
      for (var field = 6; field < 30; field += 3) {
        if (integerField(lines[3], field, 3, false) !== 0) {
          throw sourceError('Δεν υποστηρίζονται πρόσθετα πεδία ή στερεοχημικοί δείκτες στο MOL.');
        }
      }
    }
    var atoms = [];
    for (var i = 0; i < atomCount; i += 1) {
      var line = lines[4 + i];
      var symbol = line.slice(31, 34).trim();
      var coordinates = [line.slice(0, 10), line.slice(10, 20), line.slice(20, 30)];
      if ((symbol !== 'C' && symbol !== 'H' && !((alcohol || oxygen) && symbol === 'O')) || coordinates.some(function (value) {
        return !value.trim() || !Number.isFinite(Number(value));
      })) {
        throw sourceError(alcohol ? 'Το MOL πρέπει να περιέχει μόνο άτομα C, H και O με έγκυρες συντεταγμένες.' : 'Το MOL πρέπει να περιέχει μόνο άτομα C και H με έγκυρες συντεταγμένες.');
      }
      // This catalog uses explicit hydrogens and neutral, non-isotopic atoms.
      // Reject charge/radical, isotope and implicit-H query fields rather than
      // silently turning a chemically different source into a saturated tree.
      if (line.slice(34, 36).trim() && Number(line.slice(34, 36)) !== 0) {
        throw sourceError('Δεν υποστηρίζονται ισοτοπικές εγγραφές στο MOL.');
      }
      if (integerField(line, 36, 3, false) !== 0 || integerField(line, 42, 3, false) !== 0) {
        throw sourceError('Απαιτούνται ουδέτερα άτομα με ρητά άτομα H στο MOL.');
      }
      if (multiple) {
        for (var atomField = 39; atomField <= 66; atomField += 3) {
          if (integerField(line, atomField, 3, false) !== 0) {
            throw sourceError('Απαιτούνται ουδέτερα, μη ισοτοπικά άτομα χωρίς πρόσθετες ιδιότητες ή στερεοχημικούς δείκτες.');
          }
        }
        if (line.slice(69).trim()) throw sourceError('Το MOL περιέχει πρόσθετα πεδία ατόμων.');
      }
      atoms.push({ symbol: symbol, neighbours: [], orders: new Map(), weight: 0 });
    }
    var sourceBonds = new Set();
    for (var j = 0; j < bondCount; j += 1) {
      var bondLine = lines[4 + atomCount + j];
      var a = integerField(bondLine, 0, 3, true) - 1;
      var b = integerField(bondLine, 3, 3, true) - 1;
      var order = integerField(bondLine, 6, 3, true);
      if (a < 0 || b < 0 || a >= atomCount || b >= atomCount || a === b ||
          (multiple ? order < 1 || order > 3 : order !== 1)) {
        throw sourceError(multiple ? 'Το MOL περιέχει μη έγκυρο δεσμό.' : 'Το MOL περιέχει μη έγκυρο ή μη απλό δεσμό.');
      }
      var elements = [atoms[a].symbol, atoms[b].symbol].sort().join('');
      if (multiple && order !== 1 && elements !== 'CC' && !(oxygen && elements === 'CO' && order === 2)) {
        throw sourceError('Μόνο δεσμοί μεταξύ ατόμων C μπορούν να είναι διπλοί ή τριπλοί.');
      }
      if (otherAlcohol) {
        for (var bondField = 9; bondField < 21; bondField += 3) {
          if (integerField(bondLine, bondField, 3, false) !== 0) {
            throw sourceError('Δεν υποστηρίζονται πρόσθετες ιδιότητες ή στερεοχημικοί δείκτες δεσμών.');
          }
        }
        if (bondLine.slice(21).trim()) throw sourceError('Το MOL περιέχει πρόσθετα πεδία δεσμών.');
      }
      var key = a < b ? a + ':' + b : b + ':' + a;
      if (sourceBonds.has(key)) throw sourceError('Το MOL περιέχει διπλή εγγραφή δεσμού.');
      sourceBonds.add(key);
      atoms[a].neighbours.push(b);
      atoms[b].neighbours.push(a);
      atoms[a].orders.set(b, order);
      atoms[b].orders.set(a, order);
      atoms[a].weight += order;
      atoms[b].weight += order;
    }
    var endIndex = 4 + atomCount + bondCount;
    if (lines[endIndex].trim() !== 'M  END') {
      throw sourceError('Το MOL περιέχει πρόσθετες χημικές ιδιότητες που δεν υποστηρίζονται.');
    }
    // One structure only: do not quietly grade the first record of an SDF.
    if (lines.slice(endIndex + 1).some(function (line) {
      return line.trim() && line.trim() !== '$$$$';
    }) || otherAlcohol && lines.slice(endIndex + 1).filter(function (line) {
      return line.trim() === '$$$$';
    }).length > 1) {
      throw sourceError('Απαιτείται μία μόνο δομή MOL χωρίς πρόσθετες εγγραφές.');
    }

    var graph = { nodes: [], bonds: [] };
    atoms.forEach(function (atom, index) {
      if (atom.symbol === 'H') {
        if (atom.neighbours.length !== 1 || atom.weight !== 1 || (atoms[atom.neighbours[0]].symbol !== 'C' && !((alcohol || oxygen) && atoms[atom.neighbours[0]].symbol === 'O'))) {
          throw sourceError(alcohol ? 'Κάθε άτομο H πρέπει να συνδέεται με ένα άτομο C ή O.' : 'Κάθε άτομο H πρέπει να συνδέεται με ένα άτομο C.');
        }
        return;
      }
      if (atom.weight !== (atom.symbol === 'O' ? 2 : 4)) {
        throw sourceError(atom.symbol === 'O' ? 'Το άτομο O στο MOL πρέπει να έχει δύο ρητούς απλούς δεσμούς.' :
          multiple ? 'Κάθε άτομο C στο MOL πρέπει να έχει συνολικό σθένος τέσσερα με ρητά άτομα H.' :
          'Κάθε άτομο C στο MOL πρέπει να έχει τέσσερις ρητούς απλούς δεσμούς.');
      }
      var hydrogens = atom.neighbours.filter(function (other) { return atoms[other].symbol === 'H'; }).length;
      var id = atom.symbol.toLowerCase() + (index + 1);
      graph.nodes.push(Object.assign({ id: id, hydrogens: hydrogens }, atom.symbol === 'O' ? { element: 'O' } : {}));
      atom.neighbours.forEach(function (other) {
        if (other > index && atoms[other].symbol !== 'H') {
          graph.bonds.push({ a: id, b: atoms[other].symbol.toLowerCase() + (other + 1), order: atom.orders.get(other) });
        }
      });
    });
    var checked = validate(graph, profile);
    if (!checked.valid) throw sourceError(checked.message);
    return graph;
  }

  root.NameleculeMolecularPuzzleEngine = Object.freeze({
    MAX_NODES: MAX_NODES,
    parseMol: parseMol,
    validate: validate,
    grade: grade,
    canonical: canonical
  });
}(typeof globalThis !== 'undefined' ? globalThis : this));

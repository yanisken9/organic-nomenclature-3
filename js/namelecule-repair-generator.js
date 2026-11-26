/* Engine-backed alkane repair rounds. Pure generation: no network, DOM or saved answer tables. */
(function (global) {
  "use strict";

  const VERSION = "1.0.0";
  const WRONG_PART = "Αυτό το συνθετικό συμφωνεί με τη δομή.";
  const NEUTRAL_OBJECTIVE = "Ένα μέρος του ονόματος δεν συμφωνεί με τη δομή. Εντόπισέ το και επισκεύασέ το.";
  const MULTIPLIERS = ["", "", "δι", "τρι", "τετρα", "πεντα", "εξα"];
  const SLOT_LABELS = {
    0: "Θέσεις διακλαδώσεων", 1: "Είδος και πλήθος διακλαδώσεων",
    2: "Θέσεις διακλαδώσεων", 3: "Είδος και πλήθος διακλαδώσεων",
    5: "Μήκος κύριας αλυσίδας", 6: "Είδος δεσμών", 9: "Χημική τάξη"
  };

  function assert(condition, message) { if (!condition) throw new Error("Repair generator: " + message); }
  function nonempty(value) { return typeof value === "string" && value.trim().length > 0; }
  function hasValue(value) { return value !== null && value !== undefined && value !== ""; }
  function hash(value) {
    let result = 2166136261;
    for (let index = 0; index < value.length; index += 1) {
      result ^= value.charCodeAt(index);
      result = Math.imul(result, 16777619);
    }
    return result >>> 0;
  }
  function normalizeSeed(value) {
    if (value === undefined) return "0";
    assert((typeof value === "string" && value.length > 0 && value.length <= 128) ||
      (Number.isSafeInteger(value) && value >= 0), "Invalid seed");
    return String(value);
  }
  function randomSource(seed) {
    let state = hash(seed);
    return function () {
      state += 0x6D2B79F5;
      let value = state;
      value = Math.imul(value ^ (value >>> 15), value | 1);
      value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
      return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(values, random) {
    const result = values.slice();
    for (let index = result.length - 1; index > 0; index -= 1) {
      const destination = Math.floor(random() * (index + 1));
      const value = result[index];
      result[index] = result[destination];
      result[destination] = value;
    }
    return result;
  }
  function joined(parts) { return parts.filter(hasValue).join(""); }
  function localAsset(value) {
    return nonempty(value) && /^assets\/[a-zA-Z0-9_/-]+\.svg$/.test(value) && !value.includes("..");
  }
  function locantsText(values, slot) { return (slot === 2 ? "-" : "") + values.join(",") + "-"; }

  // Check the engine's indexing contract against the supplied structure before
  // using branch locations/counts to construct a misconception. Core still owns
  // selection and numbering of the longest parent chain and the correct name.
  function checkedGraph(molecule, analysis, alcohol) {
    const lines = molecule.mol.split(/\r?\n/);
    const atomCount = Number((lines[3] || "").slice(0, 3));
    const bondCount = Number((lines[3] || "").slice(3, 6));
    assert(Number.isInteger(atomCount) && atomCount > 0 && Number.isInteger(bondCount) && bondCount >= 0,
      "Invalid MOL counts for " + molecule.id);
    const types = lines.slice(4, 4 + atomCount).map(function (line) { return line.slice(31, 34).trim(); });
    assert(types.length === atomCount && types.every(function (type) { return type === "C" || type === "H" || alcohol && type === "O"; }),
      "Expected an alkane structure for " + molecule.id);
    const carbons = types.map(function (type, index) { return type === "C" ? index : -1; }).filter(function (index) { return index >= 0; });
    const neighbors = types.map(function () { return []; });
    let carbonBonds = 0;
    assert(lines.length >= 4 + atomCount + bondCount, "Incomplete MOL for " + molecule.id);
    lines.slice(4 + atomCount, 4 + atomCount + bondCount).forEach(function (line) {
      const a = Number(line.slice(0, 3)) - 1;
      const b = Number(line.slice(3, 6)) - 1;
      const order = Number(line.slice(6, 9));
      assert(Number.isInteger(a) && Number.isInteger(b) && a >= 0 && b >= 0 && a < atomCount && b < atomCount &&
        a !== b && order === 1 && !neighbors[a].includes(b), "Expected unique single bonds for " + molecule.id);
      neighbors[a].push(b);
      neighbors[b].push(a);
      if (types[a] === "C" && types[b] === "C") carbonBonds += 1;
    });
    assert(carbons.length === analysis.carbonCount && carbonBonds === carbons.length - 1,
      "Carbon count/acyclic graph mismatch for " + molecule.id);
    assert(types.every(function (type, index) { return alcohol ? neighbors[index].length === (type === "C" ? 4 : type === "O" ? 2 : 1) : neighbors[index].length <= (type === "C" ? 4 : 1); }),
      "Invalid alkane valence for " + molecule.id);
    const reached = new Set();
    function visit(atom) {
      if (reached.has(atom)) return;
      reached.add(atom);
      neighbors[atom].forEach(visit);
    }
    visit(carbons[0]);
    assert(reached.size === atomCount, "Disconnected structure for " + molecule.id);
    const parent = analysis.chain.map(function (atom) { return atom - 1; });
    assert(parent.length > 0 && new Set(parent).size === parent.length && parent.every(function (atom, index) {
      return Number.isInteger(atom) && types[atom] === "C" && (index === 0 || neighbors[parent[index - 1]].includes(atom));
    }), "Invalid engine parent chain for " + molecule.id);
    if (alcohol) {
      const oxygens = types.map((type, index) => type === "O" ? index : -1).filter(index => index >= 0);
      assert(oxygens.length === 1, "Expected one hydroxyl oxygen");
      const oxygen = oxygens[0], carbon = neighbors[oxygen].filter(index => types[index] === "C");
      assert(carbon.length === 1 && neighbors[oxygen].filter(index => types[index] === "H").length === 1 && parent.includes(carbon[0]), "Expected parent containing hydroxyl-bearing C");
      const locant = parent.indexOf(carbon[0]) + 1;
      assert(locant <= parent.length + 1 - locant, "Hydroxyl numbering priority mismatch");
      const slot = analysis.parts[1] ? 4 : 0;
      assert(!hasValue(analysis.parts[slot]) && parent.length <= 2 || String(analysis.parts[slot]).replace(/-/g, "") === String(locant), "Hydroxyl locant component mismatch");
    }
    const covered = new Set(parent);
    analysis.branches.forEach(function (branch) {
      assert(branch && Number.isInteger(branch.locant) && branch.locant > 0 && branch.locant <= parent.length &&
        Number.isInteger(branch.length) && branch.length > 0 && nonempty(branch.name) && nonempty(branch.signature) &&
        Array.isArray(branch.atoms) && branch.atoms.length === branch.length &&
        branch.atoms.includes(branch.attach) && neighbors[parent[branch.locant - 1]].includes(branch.attach),
      "Invalid engine branch attachment for " + molecule.id);
      branch.atoms.forEach(function (atom) {
        assert(Number.isInteger(atom) && types[atom] === "C" && !covered.has(atom), "Invalid engine branch atoms for " + molecule.id);
        covered.add(atom);
      });
      const connected = new Set();
      function visitBranch(atom) {
        if (connected.has(atom) || !branch.atoms.includes(atom)) return;
        connected.add(atom);
        neighbors[atom].forEach(visitBranch);
      }
      visitBranch(branch.attach);
      assert(connected.size === branch.length && branch.atoms.every(function (atom) {
        return neighbors[atom].filter(function (neighbor) { return parent.includes(neighbor); }).every(function (neighbor) {
          return atom === branch.attach && neighbor === parent[branch.locant - 1];
        });
      }), "Invalid engine branch graph for " + molecule.id);
    });
    assert(covered.size === carbons.length, "Incomplete engine carbon coverage for " + molecule.id);
  }

  function checkedAnalysis(molecule, analysis, alcohol) {
    assert(analysis && analysis.moleculeId === molecule.id && nonempty(analysis.name), "Missing engine result for " + molecule.id);
    assert(Array.isArray(analysis.parts) && analysis.parts.length === 12 && analysis.parts.every(function (part) {
      return part === null || part === undefined || typeof part === "string";
    }) && joined(analysis.parts) === analysis.name, "Engine name/components mismatch for " + molecule.id);
    assert(analysis.classification && analysis.classification.seriesKey === (alcohol ? "alcohol" : "alkanes") &&
      Number.isInteger(analysis.carbonCount) && analysis.carbonCount > 0 &&
      Array.isArray(analysis.chain) && Array.isArray(analysis.branches), "Expected alkane engine result for " + molecule.id);
    assert(Array.isArray(analysis.rootVocabulary) && analysis.rootVocabulary.length >= 3 &&
      analysis.rootVocabulary.every(nonempty) && new Set(analysis.rootVocabulary).size === analysis.rootVocabulary.length &&
      analysis.rootVocabulary[analysis.chain.length - 1] === analysis.parts[5], "Invalid engine root vocabulary for " + molecule.id);
    const activeSlots = analysis.parts.map(function (value, slot) { return hasValue(value) ? slot : -1; }).filter(function (slot) { return slot >= 0; });
    assert(activeSlots.every(function (slot) { return Object.prototype.hasOwnProperty.call(SLOT_LABELS, slot) || alcohol && slot === 4; }) &&
      [5, 6, 9].every(function (slot) { return nonempty(analysis.parts[slot]); }), "Unsupported alkane components for " + molecule.id);
    checkedGraph(molecule, analysis, alcohol);
    const groups = [];
    [0, 2].forEach(function (slot) {
      if (alcohol && slot === 0 && !hasValue(analysis.parts[1])) return;
      if (!hasValue(analysis.parts[slot]) && !hasValue(analysis.parts[slot + 1])) return;
      assert(nonempty(analysis.parts[slot]) && nonempty(analysis.parts[slot + 1]), "Incomplete branch group for " + molecule.id);
      const match = analysis.parts[slot].match(slot === 0 ? /^(\d+(?:,\d+)*)-$/ : /^-(\d+(?:,\d+)*)-$/);
      assert(match, "Unsupported locant component for " + molecule.id);
      const locants = match[1].split(",").map(Number);
      const possible = analysis.branches.filter(function (branch) {
        return analysis.parts[slot + 1].endsWith(branch.name);
      });
      const names = Array.from(new Set(possible.map(function (branch) { return branch.name; })));
      assert(names.length === 1, "Ambiguous engine branch group for " + molecule.id);
      const members = possible.filter(function (branch) { return branch.name === names[0]; });
      assert(members.length === locants.length && JSON.stringify(members.map(function (branch) { return branch.locant; }).sort(function (a, b) { return a - b; })) ===
        JSON.stringify(locants), "Engine branch locants mismatch for " + molecule.id);
      assert(new Set(members.map(function (branch) { return branch.signature; })).size === 1,
        "Unsupported mixed branch group for " + molecule.id);
      groups.push({ slot: slot, text: analysis.parts[slot + 1], base: names[0], locants: locants, members: members });
    });
    assert(groups.reduce(function (sum, group) { return sum + group.members.length; }, 0) === analysis.branches.length,
      "Incomplete branch components for " + molecule.id);
    return { molecule: molecule, analysis: analysis, groups: groups, alcohol: alcohol === true };
  }

  function nameParts(analysis) {
    return analysis.parts.map(function (value, slot) {
      return hasValue(value) ? { id: "component-" + slot, text: value, label: SLOT_LABELS[slot] } : null;
    }).filter(Boolean);
  }
  function feedback(kind) {
    return {
      wrongPart: WRONG_PART,
      unchanged: kind === "order" ? "Μετακίνησε μια ομάδα πριν ελέγξεις την επισκευή." : "Διάλεξε μια αντικατάσταση πριν ελέγξεις την επισκευή.",
      incorrect: "Η επισκευή δεν συμφωνεί ακόμη με τη δομή. Δοκίμασε ξανά."
    };
  }
  function roundBase(record, family, signature, objective, difficulty, successText) {
    return {
      id: "engine-" + record.molecule.id + "-" + family + "-" + hash(signature).toString(16),
      guided: false, title: "Επισκευή ονόματος",
      objective: difficulty === "basic" ? objective : NEUTRAL_OBJECTIVE,
      moleculeId: record.molecule.id, asset: record.molecule.asset,
      diagramAlt: "Ανεπτυγμένος συντακτικός τύπος αλκανίου. Τα άτομα και οι δεσμοί φαίνονται στο διάγραμμα.",
      correctName: record.analysis.name, successText: successText + " Σωστό όνομα: " + record.analysis.name + ".",
      fault: { kind: family, signature: record.molecule.id + ":" + signature }
    };
  }
  function replacement(record, family, slot, wrongValue, values, objective, successText, difficulty) {
    const correctValue = record.analysis.parts[slot];
    assert(wrongValue !== correctValue && new Set(values).size === values.length && values.includes(correctValue), "Invalid generated replacement");
    const result = roundBase(record, family, family + ":" + slot + ":" + wrongValue, objective, difficulty, successText);
    result.kind = "replace";
    result.parts = nameParts(record.analysis).map(function (part) {
      return part.id === "component-" + slot ? { id: part.id, text: wrongValue, label: part.label } : part;
    });
    result.targetPartId = "component-" + slot;
    result.correctValue = correctValue;
    result.choices = values.map(function (value) { return { value: value, label: value }; });
    result.feedback = feedback("replace");
    return result;
  }
  function candidates(record, rootVocabulary, difficulty) {
    const analysis = record.analysis;
    const parentLength = analysis.chain.length;
    const rounds = [];
    const largestLocant = analysis.branches.reduce(function (largest, branch) { return Math.max(largest, branch.locant); }, 0);
    const otherRoots = rootVocabulary.filter(function (entry) {
      // A wrong length must still leave every branch locant inside its proposed
      // parent: do not create a second fault such as position 5 on methane.
      return entry.value !== analysis.parts[5] && entry.count > largestLocant;
    }).sort(function (a, b) {
      // Total-carbon confusion is useful only when it is actually different from
      // the engine's numbered parent; otherwise use adjacent length vocabulary.
      if (analysis.carbonCount !== parentLength && (a.count === analysis.carbonCount) !== (b.count === analysis.carbonCount)) {
        return a.count === analysis.carbonCount ? -1 : 1;
      }
      return Math.abs(a.count - parentLength) - Math.abs(b.count - parentLength) || a.count - b.count;
    });
    assert(otherRoots.length >= 2, "Need three distinct engine-derived parent roots");
    otherRoots.forEach(function (wrongRoot, index) {
      const second = otherRoots[(index + 1) % otherRoots.length];
      const fact = analysis.branches.length ? "Το μόριο έχει " + analysis.carbonCount + " άνθρακες συνολικά, αλλά η κύρια αλυσίδα έχει " + parentLength + "." :
        "Η συνεχής κύρια αλυσίδα έχει " + parentLength + " άτομα άνθρακα.";
      rounds.push(replacement(record, "parent-length", 5, wrongRoot.value, [analysis.parts[5], wrongRoot.value, second.value],
        "Έλεγξε το μήκος της κύριας αλυσίδας και το συνθετικό που το δηλώνει.",
        fact + " Το συνθετικό «" + analysis.parts[5] + "» περιγράφει το μήκος της κύριας αλυσίδας.", difficulty));
    });
    // C1 has no C–C bond. C4+ unsaturation would also require a locant,
    // so it cannot be introduced as a single independent component error.
    if (analysis.branches.length === 0 && parentLength >= 2 && parentLength <= 3 && analysis.parts[6] === "άν") {
      ["έν", "ίν"].forEach(function (wrongValue) {
        rounds.push(replacement(record, "bond-type", 6, wrongValue, [analysis.parts[6], "έν", "ίν"],
          "Έλεγξε το είδος των δεσμών ανάμεσα στα άτομα άνθρακα.",
          "Οι δεσμοί ανάμεσα στα " + parentLength + " άτομα άνθρακα είναι απλοί. Γι’ αυτό χρησιμοποιούμε το συνθετικό «" + analysis.parts[6] + "».", difficulty));
      });
    }
    record.groups.forEach(function (group) {
      const alternatives = new Map();
      const occupancy = {};
      analysis.branches.forEach(function (branch) { occupancy[branch.locant] = (occupancy[branch.locant] || 0) + 1; });
      group.locants.forEach(function (current, index) {
        for (let next = 2; next < parentLength; next += 1) {
          if (next === current || (occupancy[next] || 0) >= 2) continue;
          const changed = group.locants.slice();
          changed[index] = next;
          changed.sort(function (a, b) { return a - b; });
          const value = locantsText(changed, group.slot);
          if (value !== analysis.parts[group.slot]) alternatives.set(value, changed);
        }
      });
      // Reversing a symmetric locant set is the same answer, never a fault.
      const reverse = group.locants.map(function (locant) { return parentLength + 1 - locant; }).sort(function (a, b) { return a - b; });
      const reverseValue = locantsText(reverse, group.slot);
      if (reverseValue !== analysis.parts[group.slot] && reverse.every(function (locant) { return locant > 1 && locant < parentLength; })) {
        const reversedOccupancy = {};
        analysis.branches.filter(function (branch) { return !group.members.includes(branch); }).forEach(function (branch) {
          reversedOccupancy[branch.locant] = (reversedOccupancy[branch.locant] || 0) + 1;
        });
        reverse.forEach(function (locant) { reversedOccupancy[locant] = (reversedOccupancy[locant] || 0) + 1; });
        if (Object.keys(reversedOccupancy).every(function (locant) { return reversedOccupancy[locant] <= 2; })) alternatives.set(reverseValue, reverse);
      }
      const values = Array.from(alternatives.keys());
      values.forEach(function (wrongValue, index) {
        const choices = [analysis.parts[group.slot], wrongValue];
        if (values.length > 1) choices.push(values[(index + 1) % values.length]);
        rounds.push(replacement(record, "branch-locants", group.slot, wrongValue, choices,
          "Έλεγξε τα σημεία σύνδεσης των διακλαδώσεων και τη φορά αρίθμησης.",
          "Οι διακλαδώσεις «" + group.base + "» συνδέονται στις θέσεις " + group.locants.join(", ") + " της κύριας αλυσίδας. " +
          "Οι θέσεις πρέπει να αντιστοιχούν στα σημεία σύνδεσης. Η αρίθμηση συγκρίνεται από τα δύο άκρα, στο πρώτο σημείο διαφοράς.", difficulty));
      });
      if (group.members.length >= 2 && group.members.length < MULTIPLIERS.length &&
        group.text === MULTIPLIERS[group.members.length] + group.base) {
        const counts = [1, group.members.length + 1];
        const choices = [group.text].concat(counts.map(function (count) { return MULTIPLIERS[count] + group.base; }));
        counts.forEach(function (count) {
          rounds.push(replacement(record, "branch-multiplier", group.slot + 1, MULTIPLIERS[count] + group.base, choices,
            "Έλεγξε πόσες ίδιες διακλαδώσεις υπάρχουν και πώς δηλώνεται το πλήθος τους.",
            "Υπάρχουν " + group.members.length + " ίδιες διακλαδώσεις «" + group.base + "», στις θέσεις " + group.locants.join(", ") +
            ". Το συνθετικό «" + group.text + "» δηλώνει μαζί το είδος και το πλήθος τους.", difficulty));
        });
      }
    });
    if (record.groups.length === 2 && record.groups[0].base !== record.groups[1].base) {
      const first = record.groups[0];
      const second = record.groups[1];
      const parentText = joined(analysis.parts.slice(5));
      const firstText = analysis.parts[first.slot].replace(/^-/, "") + first.text;
      const secondText = analysis.parts[second.slot].replace(/^-/, "") + second.text;
      assert(firstText + "-" + secondText + parentText === analysis.name, "Unsupported branch-group composition");
      const round = roundBase(record, "alphabetical-order", "alphabetical-order:reversed", "Έλεγξε την αλφαβητική σειρά των διαφορετικών διακλαδώσεων.", difficulty,
        "Το «" + first.base + "» προηγείται αλφαβητικά του «" + second.base + "». Οι αριθμοί θέσης και τα πολλαπλασιαστικά προθέματα δεν καθορίζουν τη σειρά. Κάθε ομάδα κρατά τις δικές της θέσεις.");
      Object.assign(round, {
        kind: "order", parts: [
          { id: "branch-group-2", text: secondText, label: "Ομάδα διακλαδώσεων με τις θέσεις της" },
          { id: "branch-group-1", text: firstText, label: "Ομάδα διακλαδώσεων με τις θέσεις της" },
          { id: "parent", text: parentText, label: "Κύρια αλυσίδα" }
        ], movablePartIds: ["branch-group-2", "branch-group-1"],
        correctOrder: ["branch-group-1", "branch-group-2"], suffixPartId: "parent", feedback: feedback("order")
      });
      rounds.push(round);
    }
    return rounds;
  }

  function createGame(catalog, analyses, options) {
    if (catalog && catalog.profile === "other-alcohols") return createOtherAlcoholGame(catalog, analyses, options);
    if (catalog && catalog.profile === "monoalcohols") return createAlcoholGame(catalog, analyses, options);
    options = options || {};
    const seed = normalizeSeed(options.seed);
    const difficulty = options.difficulty === undefined ? "basic" : options.difficulty;
    assert(difficulty === "basic" || difficulty === "challenge", "Invalid difficulty");
    assert(catalog && catalog.schemaVersion === 1 && nonempty(catalog.revision) &&
      /^[a-f0-9]{64}$/.test(catalog.engineSHA256) && Array.isArray(catalog.molecules), "Invalid structure catalog");
    const byId = Object.create(null);
    if (Array.isArray(analyses)) analyses.forEach(function (analysis) {
      assert(analysis && nonempty(analysis.moleculeId) && !byId[analysis.moleculeId], "Duplicate engine result");
      byId[analysis.moleculeId] = analysis;
    });
    else {
      assert(analyses && typeof analyses === "object", "Missing engine analyses");
      Object.keys(analyses).forEach(function (id) { byId[id] = analyses[id]; });
    }
    const ids = new Set();
    const records = catalog.molecules.map(function (molecule) {
      assert(molecule && /^[a-zA-Z0-9_-]+$/.test(molecule.id) && !ids.has(molecule.id) &&
        nonempty(molecule.mol) && localAsset(molecule.asset), "Invalid/duplicate catalog molecule");
      ids.add(molecule.id);
      const analysis = byId[molecule.id];
      assert(!analysis || analysis.engineSHA256 === undefined || analysis.engineSHA256 === catalog.engineSHA256,
        "Engine revision mismatch for " + molecule.id);
      return checkedAnalysis(molecule, analysis);
    }).sort(function (a, b) { return a.molecule.id < b.molecule.id ? -1 : a.molecule.id > b.molecule.id ? 1 : 0; });
    const rootByCount = new Map();
    records.forEach(function (record) {
      const count = record.analysis.chain.length;
      const root = record.analysis.parts[5];
      assert(!rootByCount.has(count) || rootByCount.get(count) === root, "Inconsistent engine roots for the same chain length");
      rootByCount.set(count, root);
      assert(JSON.stringify(record.analysis.rootVocabulary) === JSON.stringify(records[0].analysis.rootVocabulary),
        "Inconsistent engine root vocabulary");
    });
    // Bound wrong lengths to the pilot's existing carbon range: importing the
    // engine's C1–C20 grammar must not introduce unrelated long-stem difficulty.
    const largestCarbonCount = records.reduce(function (largest, record) { return Math.max(largest, record.analysis.carbonCount); }, 0);
    const vocabulary = records[0].analysis.rootVocabulary.slice(0, largestCarbonCount).map(function (value, index) {
      return { count: index + 1, value: value };
    });
    const random = randomSource(JSON.stringify([VERSION, catalog.revision, catalog.engineSHA256, seed]));
    const definitions = [
      { id: "alkanes-unbranched", title: "Χωρίς διακλαδώσεις", description: "Επισκεύασε ένα μέρος του ονόματος από τη μοριακή δομή.",
        topics: ["Μήκος αλυσίδας", "Είδος δεσμών"], branched: false },
      { id: "alkanes-branched", title: "Με διακλαδώσεις", description: "Σύνδεσε την κύρια αλυσίδα και τις διακλαδώσεις με το όνομα.",
        topics: ["Κύρια αλυσίδα", "Θέσεις διακλαδώσεων", "Πλήθος και σειρά"], branched: true }
    ];
    const sets = definitions.map(function (definition) {
      const eligible = records.filter(function (record) { return (record.analysis.branches.length > 0) === definition.branched; });
      assert(eligible.length >= 3, "Need three different structures per set");
      const usedFamilies = new Set();
      const rounds = shuffle(eligible, random).slice(0, 3).map(function (record) {
        const available = shuffle(candidates(record, vocabulary, difficulty), random);
        const chosen = available.find(function (round) { return !usedFamilies.has(round.fault.kind); }) || available[0];
        assert(chosen, "No eligible fault for " + record.molecule.id);
        usedFamilies.add(chosen.fault.kind);
        if (chosen.kind === "replace") chosen.choices = shuffle(chosen.choices, random);
        return chosen;
      });
      return { id: definition.id, title: definition.title, description: definition.description, topics: definition.topics, rounds: shuffle(rounds, random) };
    });
    return {
      schemaVersion: 2, title: "Συνεργείο ονομάτων",
      description: "Κάθε μόριο έχει ένα λάθος στο όνομά του. Οι επισκευές παράγονται από την ανάλυση των διαθέσιμων δομών.",
      generatorVersion: VERSION, catalogRevision: catalog.revision, engineSHA256: catalog.engineSHA256,
      seed: seed, difficulty: difficulty, availableMoleculeCount: records.length, sets: sets
    };
  }

  // A separate opt-in keeps historical alkane seeds and receipts unchanged.
  function createAlcoholGame(catalog, analyses, options) {
    options = options || {};
    const seed = normalizeSeed(options.seed), difficulty = options.difficulty || "basic";
    assert(difficulty === "basic" || difficulty === "challenge", "Invalid difficulty");
    assert(catalog.schemaVersion === 1 && catalog.catalogVersion === 1 && /^[a-f0-9]{64}(?::monoalcohols-levels-v1:level-[123])?$/.test(catalog.revision) &&
      /^[a-f0-9]{64}$/.test(catalog.engineSHA256) && Array.isArray(catalog.molecules), "Invalid alcohol catalog");
    const byId = new Map((Array.isArray(analyses) ? analyses : Object.values(analyses || {})).map(value => [value.moleculeId, value]));
    const ids = new Set();
    const records = catalog.molecules.map(molecule => {
      assert(molecule && /^[a-zA-Z0-9_-]+$/.test(molecule.id) && !ids.has(molecule.id) && nonempty(molecule.mol) && localAsset(molecule.asset), "Invalid alcohol record");
      ids.add(molecule.id);
      const analysis = byId.get(molecule.id);
      assert(analysis && analysis.engineSHA256 === catalog.engineSHA256 && analysis.classification.chemicalClass === "alcohols", "Alcohol engine revision/class mismatch");
      return checkedAnalysis(molecule, analysis, true);
    }).sort((a, b) => a.molecule.id.localeCompare(b.molecule.id));
    assert(records.length >= 3, "Three alcohol molecules are required");
    const maximumCarbonCount = Math.max(...records.map(record => record.analysis.carbonCount));
    const vocabulary = records[0].analysis.rootVocabulary.slice(0, maximumCarbonCount).map((value, index) => ({value, count: index + 1}));
    const random = randomSource(JSON.stringify([VERSION, "monoalcohols", catalog.revision, catalog.engineSHA256, seed]));
    function available(record) {
      const analysis = record.analysis, length = analysis.chain.length;
      const hydroxylSlot = analysis.parts[1] ? 4 : 0;
      const hydroxylLocant = analysis.hydroxyl ? analysis.hydroxyl.locant : hasValue(analysis.parts[hydroxylSlot]) ? Number(analysis.parts[hydroxylSlot].replace(/-/g, "")) : 1;
      const shortestParent = Math.max(hasValue(analysis.parts[hydroxylSlot]) ? 3 : 1, 2 * hydroxylLocant - 1,
        ...analysis.branches.map(branch => branch.locant + 1));
      const rounds = [];
      const roots = vocabulary.filter(entry => entry.count >= shortestParent && entry.value !== analysis.parts[5]);
      roots.forEach((wrong, index) => rounds.push(replacement(record, "parent-length", 5, wrong.value,
        Array.from(new Set([analysis.parts[5], wrong.value, roots[(index + 1) % roots.length].value])),
        "Έλεγξε το μήκος της κύριας αλυσίδας που περιλαμβάνει το άτομο C με την OH.",
        "Η κύρια αλυσίδα περιλαμβάνει το άτομο C με την OH και έχει " + length + " άτομα C. Το μόριο έχει συνολικά " + analysis.carbonCount + " άτομα C.", difficulty)));
      const format = value => (hydroxylSlot === 4 ? "-" : "") + value + "-";
      const positions = [];
      for (let position = 1; position <= length; position++) {
        const attached = analysis.branches.filter(branch => branch.locant === position).length;
        const carbonNeighbors = (position === 1 || position === length ? 1 : 2) + attached;
        if (hasValue(analysis.parts[hydroxylSlot]) && position !== hydroxylLocant && carbonNeighbors < 4) positions.push(format(position));
      }
      positions.forEach((wrong, index) => {
        const values = [analysis.parts[hydroxylSlot], wrong];
        if (positions.length > 1) values.push(positions[(index + 1) % positions.length]);
        rounds.push(replacement(record, "hydroxyl-position", hydroxylSlot, wrong, values,
          "Έλεγξε τη θέση της OH και τη φορά αρίθμησης της κύριας αλυσίδας.",
          "Η OH συνδέεται στο άτομο C της θέσης " + hydroxylLocant + ". Επιλέγουμε φορά αρίθμησης που δίνει στην OH τον μικρότερο αριθμό, πριν συγκρίνουμε τις θέσεις των διακλαδώσεων.", difficulty));
      });
      ["αμίνη", "θειόλη"].forEach(wrong => rounds.push(replacement(record, "class-suffix", 9, wrong,
        [analysis.parts[9], "αμίνη", "θειόλη"], "Έλεγξε τη χαρακτηριστική ομάδα OH και το συνθετικό που δηλώνει τη χημική τάξη.",
        "Η χαρακτηριστική ομάδα είναι η OH. Το συνθετικό «" + analysis.parts[9] + "» δηλώνει ότι η ένωση είναι αλκοόλη.", difficulty)));
      record.groups.forEach(group => {
        if (group.members.length < 2 || group.text !== MULTIPLIERS[group.members.length] + group.base) return;
        const choices = [group.text, group.base, MULTIPLIERS[group.members.length + 1] + group.base];
        rounds.push(replacement(record, "branch-multiplier", group.slot + 1, group.base, choices,
          "Έλεγξε το πλήθος των ίδιων διακλαδώσεων.", "Υπάρχουν " + group.members.length + " ίδιες διακλαδώσεις «" + group.base + "», στις θέσεις " + group.locants.join(", ") + ".", difficulty));
      });
      rounds.forEach(round => {
        round.diagramAlt = "Ανεπτυγμένος συντακτικός τύπος κορεσμένης μονοσθενούς αλκοόλης με μία ομάδα OH.";
        if (round.parts) round.parts.forEach(part => {
          if (part.id === "component-" + hydroxylSlot) part.label = "Θέση της OH";
        });
      });
      return rounds;
    }
    const sets = ["monoalcohols-terminal", "monoalcohols-numbering"].map((id, index) => {
      const used = new Set();
      const rounds = shuffle(records, random).slice(0, 3).map(record => {
        const choices = shuffle(available(record), random);
        const round = choices.find(value => !used.has(value.fault.kind)) || choices[0];
        assert(round, "No alcohol repair candidate"); used.add(round.fault.kind);
        round.id = id + "-" + round.id;
        round.choices = shuffle(round.choices, random); return round;
      });
      return {id, title: index ? "Επιλογή αλυσίδας και αρίθμηση" : "Αλκοόλες με ακραία OH",
        description: "Σύνδεσε τη δομή με τα συνθετικά του ονόματος της αλκοόλης.",
        topics: ["Κύρια αλυσίδα", "Θέση της OH", "Χαρακτηριστική ομάδα"], rounds: shuffle(rounds, random)};
    });
    return {schemaVersion: 2, title: "Συνεργείο ονομάτων", description: "Επισκεύασε το όνομα της αλκοόλης με βάση τη δομή.",
      generatorVersion: VERSION, catalogRevision: catalog.revision, engineSHA256: catalog.engineSHA256,
      seed, difficulty, availableMoleculeCount: records.length, sets};
  }

  // This explicit profile has its own validation and seed namespace. Historical
  // alkane/monoalcohol generation does not pass through these transformations.
  function createOtherAlcoholGame(catalog, analyses, options) {
    options = options || {};
    const profiles = global.NameleculeGameProfiles;
    assert(profiles && profiles.displayParts && profiles.componentInfo, "Missing alcohol component mapping");
    const seed = normalizeSeed(options.seed), difficulty = options.difficulty || "basic";
    assert(["basic", "challenge"].includes(difficulty), "Invalid difficulty");
    assert(catalog.schemaVersion === 1 && catalog.catalogVersion === 1 &&
      /^[a-f0-9]{64}(?::other-alcohols-levels-v1:level-[123])?$/.test(catalog.revision) &&
      /^[a-f0-9]{64}$/.test(catalog.engineSHA256) && Array.isArray(catalog.molecules), "Invalid other-alcohol catalog");
    const byId = new Map((Array.isArray(analyses) ? analyses : Object.values(analyses || {})).map(a => [a.moleculeId, a]));
    const ids = new Set();
    const records = catalog.molecules.map(molecule => {
      const raw = byId.get(molecule.id);
      assert(molecule && !ids.has(molecule.id) && /^[a-zA-Z0-9_-]+$/.test(molecule.id) && localAsset(molecule.asset), "Invalid alcohol record");
      ids.add(molecule.id);
      assert(raw && raw.source === "other-alcohols" && raw.engineSHA256 === catalog.engineSHA256 &&
        raw.classification.seriesKey === "alcohol" && raw.classification.chemicalClass === "alcohols" &&
        Array.isArray(raw.hydroxyls) && raw.hydroxyls.length && Array.isArray(raw.multipleBonds), "Invalid alcohol analysis");
      const analysis = Object.assign({}, raw, { parts: profiles.displayParts(raw) });
      assert(joined(analysis.parts) === raw.name && analysis.rootVocabulary[analysis.chain.length - 1] === analysis.parts[5], "Displayed alcohol parts mismatch");
      const lines = molecule.mol.split(/\r?\n/), count = Number(lines[3].slice(0, 3)), bonds = Number(lines[3].slice(3, 6));
      assert(Number.isInteger(count) && count > 0 && Number.isInteger(bonds) && bonds === count - 1, "Invalid acyclic MOL counts");
      const types = lines.slice(4, 4 + count).map(line => line.slice(31, 34).trim());
      const neighbors = types.map(() => []), edges = new Map(), weights = types.map(() => 0);
      assert(types.length === count && types.every(type => ["C", "H", "O"].includes(type)), "Invalid alcohol elements");
      lines.slice(4 + count, 4 + count + bonds).forEach(line => {
        const a = Number(line.slice(0, 3)) - 1, b = Number(line.slice(3, 6)) - 1, order = Number(line.slice(6, 9));
        const key = [Math.min(a, b), Math.max(a, b)].join("-");
        assert(Number.isInteger(a) && Number.isInteger(b) && a >= 0 && b >= 0 && a < count && b < count && a !== b &&
          [1, 2, 3].includes(order) && !edges.has(key) && (order === 1 || types[a] === "C" && types[b] === "C"), "Invalid alcohol bond");
        edges.set(key, order); neighbors[a].push(b); neighbors[b].push(a); weights[a] += order; weights[b] += order;
      });
      assert(edges.size === bonds && types.every((type, i) => weights[i] === (type === "C" ? 4 : type === "O" ? 2 : 1)), "Invalid weighted alcohol valence");
      const seen = new Set(), visit = i => { if (seen.has(i)) return; seen.add(i); neighbors[i].forEach(visit); }; visit(0);
      assert(seen.size === count && types.filter(type => type === "C").length === raw.carbonCount, "Invalid connected alcohol graph");
      const parent = raw.chain.map(i => i - 1);
      assert(parent.length && new Set(parent).size === parent.length && parent.every((i, n) => types[i] === "C" && (!n || neighbors[parent[n - 1]].includes(i))), "Invalid alcohol parent");
      const hydroxyls = types.flatMap((type, i) => {
        if (type !== "O") return [];
        const carbon = neighbors[i].filter(j => types[j] === "C"), hydrogen = neighbors[i].filter(j => types[j] === "H");
        assert(carbon.length === 1 && hydrogen.length === 1 && parent.includes(carbon[0]) && neighbors[carbon[0]].every(j => edges.get([Math.min(j, carbon[0]), Math.max(j, carbon[0])].join("-")) === 1), "Expected saturated parent C bearing OH");
        return [{ oxygenAtomId: i + 1, hydrogenAtomId: hydrogen[0] + 1, carbonAtomId: carbon[0] + 1, locant: parent.indexOf(carbon[0]) + 1 }];
      });
      assert(JSON.stringify(hydroxyls) === JSON.stringify(raw.hydroxyls), "Alcohol OH metadata mismatch");
      const multiple = [];
      edges.forEach((order, key) => { if (order > 1) {
        const pair = key.split("-").map(Number), indices = pair.map(i => parent.indexOf(i));
        assert(indices.every(i => i >= 0) && Math.abs(indices[0] - indices[1]) === 1, "Multiple bond outside parent");
        multiple.push({ atomIds: pair.map(i => i + 1), order, locant: Math.min(...indices) + 1 });
      }});
      const signature = rows => JSON.stringify(rows.map(row => [row.order, row.locant, row.atomIds.slice().sort((a,b) => a-b)]).sort((a,b) => a[1]-b[1]));
      assert(signature(multiple) === signature(raw.multipleBonds), "Multiple bond metadata mismatch");
      return { molecule, analysis, raw, parent, types, neighbors, edges, weights };
    }).sort((a,b) => a.molecule.id.localeCompare(b.molecule.id));
    assert(records.length >= 3, "Three distinct alcohols required");
    const level = Number((catalog.revision.match(/:level-([123])$/) || [])[1]);
    const rootLimit = [0, 4, 5, 6][level] || 6;
    const random = randomSource(JSON.stringify([VERSION, "other-alcohols", catalog.revision, catalog.engineSHA256, seed]));
    const labels = { parent: "Μήκος κύριας αλυσίδας", bonds: "Είδος δεσμού", class: "Πλήθος OH και χημική τάξη",
      "hydroxyl-position": "Θέσεις των OH", "hydroxyl-ending": "Θέση OH και κατάληξη", "double-bond-position": "Θέση διπλού δεσμού",
      "triple-bond-position": "Θέση τριπλού δεσμού", "branch-positions": "Θέσεις διακλαδώσεων", branches: "Διακλαδώσεις" };
    function candidates(record) {
      const a = record.analysis, info = a.parts.map((_, slot) => profiles.componentInfo(record.raw, slot)), rounds = [];
      function add(family, slot, wrongs, objective, explanation) {
        const choices = [...new Set([a.parts[slot], ...wrongs])];
        choices.filter(value => value !== a.parts[slot]).forEach(wrong => rounds.push(replacement(record, family, slot, wrong, choices, objective, explanation, difficulty)));
      }
      const minimum = Math.max(a.hydroxyls.length, ...a.hydroxyls.map(h => h.locant), ...a.multipleBonds.map(b => b.locant + 1), ...a.branches.map(b => b.locant));
      add("parent-length", 5, a.rootVocabulary.slice(0, rootLimit).filter((_, i) => i + 1 >= minimum),
        "Έλεγξε το πλήθος των ατόμων C της κύριας αλυσίδας που περιλαμβάνει τις OH.",
        "Η κύρια αλυσίδα έχει " + a.chain.length + " άτομα C. Το μόριο έχει συνολικά " + a.carbonCount + " άτομα C.");
      info.forEach((part, slot) => {
        if (part.role === "class" || part.role === "hydroxyl-ending") {
          const count = a.hydroxyls.length;
          const wrongs = count > 1 ? ["διόλη", "τριόλη"].filter(value => value !== a.parts[slot]) : [a.parts[slot].replace("όλη", "θειόλη"), a.parts[slot].replace("όλη", "αμίνη")];
          add(count > 1 ? "hydroxyl-count" : "class-suffix", slot, wrongs,
            "Έλεγξε το πλήθος των OH και την κατάληξη που τις δηλώνει.",
            "Στη δομή υπάρχουν " + count + " ομάδες OH. Η κατάληξη «" + a.parts[slot] + "» συμφωνεί με αυτές.");
        }
        if (part.role === "hydroxyl-position" || part.role === "hydroxyl-ending") {
          const allowed = record.parent.map((atom, index) => record.neighbors[atom].every(other => record.edges.get([Math.min(atom, other), Math.max(atom, other)].join("-")) === 1) && record.neighbors[atom].some(other => record.types[other] === "H" || record.types[other] === "O") ? index + 1 : null).filter(Boolean);
          const correct = a.hydroxyls.map(h => h.locant).sort((x,y) => x-y), wrongs = [];
          correct.forEach((position, index) => allowed.forEach(next => {
            const values = correct.slice(); values[index] = next; values.sort((x,y) => x-y);
            if (new Set(values).size !== values.length || JSON.stringify(values) === JSON.stringify(correct)) return;
            wrongs.push(a.parts[slot].replace(/\d+(?:,\d+)*/, values.join(",")));
          }));
          add(correct.length > 1 ? "hydroxyl-positions" : "hydroxyl-position", slot, wrongs.slice(0, 2),
            "Έλεγξε τις θέσεις των OH και τη φορά αρίθμησης της κύριας αλυσίδας.",
            "Οι OH συνδέονται στα άτομα C των θέσεων " + correct.join(", ") + ". Οι θέσεις τους έχουν προτεραιότητα από τους πολλαπλούς δεσμούς και τις διακλαδώσεις.");
        }
        if (part.role === "double-bond-position" || part.role === "triple-bond-position") {
          const actual = a.multipleBonds.filter(bond => bond.order === part.order);
          if (actual.length === 1 && part.locants.length === 1) {
            const old = actual[0], alternatives = [], hydroxylC = new Set(a.hydroxyls.map(h => h.carbonAtomId - 1));
            for (let position = 1; position < record.parent.length; position++) {
              const ends = record.parent.slice(position - 1, position + 1);
              if (position === old.locant || ends.some(atom => hydroxylC.has(atom)) ||
                  record.edges.get([Math.min(...ends), Math.max(...ends)].join("-")) !== 1) continue;
              const valid = record.parent.every(atom => {
                const heavy = record.neighbors[atom].filter(other => record.types[other] !== "H")
                  .reduce((sum, other) => sum + record.edges.get([Math.min(atom, other), Math.max(atom, other)].join("-")), 0);
                return heavy - (old.atomIds.includes(atom + 1) ? part.order - 1 : 0) + (ends.includes(atom) ? part.order - 1 : 0) <= 4;
              });
              if (valid) alternatives.push(a.parts[slot].replace(/\d+/, String(position)));
            }
            add(part.role, slot, alternatives.slice(0, 2),
              "Έλεγξε τη θέση του " + (part.order === 2 ? "διπλού" : "τριπλού") + " δεσμού μεταξύ ατόμων C, με την ίδια αρίθμηση για την OH.",
              "Ο δεσμός συνδέει τα άτομα C των θέσεων " + old.locant + " και " + (old.locant + 1) + ". Δηλώνεται με τη μικρότερη από τις δύο θέσεις, " + old.locant + ".");
          }
        }
        if (part.role === "bonds") {
          const affected = a.multipleBonds.filter(b => b.order === part.order), order = part.order || 1;
          const alternatives = [1, 2, 3].filter(next => next !== order && (order === 1 ? next === 2 : affected.every(bond => bond.atomIds.every(atom => record.weights[atom - 1] - order + next <= 4))));
          const syllable = value => value === 1 ? "αν" : value === 2 ? "εν" : "ιν";
          add("bond-type", slot, alternatives.map(next => syllable(next) + (a.parts[slot].endsWith("ο") ? "ο" : "")),
            "Έλεγξε το είδος των δεσμών μεταξύ ατόμων C που δηλώνει αυτό το συνθετικό.",
            "Το συνθετικό «" + a.parts[slot] + "» δηλώνει " + (order === 1 ? "απλούς" : order === 2 ? "διπλό" : "τριπλό") + " δεσμό μεταξύ ατόμων C.");
        }
      });
      rounds.forEach(round => {
        round.diagramAlt = "Ανεπτυγμένος συντακτικός τύπος αλκοόλης. Δες τα άτομα, τις ομάδες OH και τους δεσμούς.";
        round.parts.forEach(part => { part.label = labels[info[Number(part.id.slice(10))].role] || "Συνθετικό ονόματος"; });
      });
      assert(rounds.length, "No other-alcohol repair candidate"); return rounds;
    }
    const sets = ["other-alcohols-polyols", "other-alcohols-unsaturation"].map((id, index) => {
      const used = new Set();
      const rounds = shuffle(records, random).slice(0, 3).map(record => {
        const choices = shuffle(candidates(record), random), selected = choices.find(round => !used.has(round.fault.kind)) || choices[0];
        used.add(selected.fault.kind); selected.id = id + "-" + selected.id; selected.choices = shuffle(selected.choices, random); return selected;
      });
      return { id, title: index ? "OH και πολλαπλοί δεσμοί" : "Περισσότερες υδροξυλομάδες", description: "Σύνδεσε τη δομή με τα συνθετικά του ονόματος.", topics: ["OH", "Κύρια αλυσίδα", "Δεσμοί μεταξύ ατόμων C"], rounds: shuffle(rounds, random) };
    });
    return { schemaVersion: 2, title: "Συνεργείο ονομάτων", description: "Επισκεύασε το όνομα με βάση τις OH, την αλυσίδα και τους δεσμούς.", generatorVersion: VERSION,
      catalogRevision: catalog.revision, engineSHA256: catalog.engineSHA256, seed, difficulty, availableMoleculeCount: records.length, sets };
  }

  const api = Object.freeze({ version: VERSION, createGame: createGame, normalizeSeed: normalizeSeed });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.NameleculeRepairGenerator = api;
}(typeof globalThis !== "undefined" ? globalThis : this));

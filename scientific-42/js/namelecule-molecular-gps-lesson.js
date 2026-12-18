/* A seeded, accessible main-chain route game shared by standalone and lesson hosts. */
(function (global) {
  "use strict";
  const VERSION = 1, required = new Map(), optional = new Map();
  let reviewDrawingCount = 0;
  const nextReviewDrawingId = () => "nl-gps-reverse-" + (++reviewDrawingCount);
  // Ο βασικός και ο αναλυτικός μαθητικός λόγος χρειάζονται την ίδια διάγνωση και στη στάση.
  const feedbackEvidence = (() => {
    const sorted = values => values.slice().sort((a, b) => a - b);
    const sameSet = (left, right) => left.length === right.length && left.every(id => right.includes(id));
    const list = values => values.length > 1 ? values.slice(0, -1).join(", ") + " και " + values.at(-1) : String(values[0]);
    const position = (path, id) => path.indexOf(id) + 1;
    const normalized = value => String(value || "").normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("el");

    function principalGroup(series, carbons, neighbors) {
      const has = (id, element, order) => neighbors.get(id).some(edge => edge.element === element && edge.order === order);
      const carbonyl = id => has(id, "O", 2);
      const hydroxyl = id => neighbors.get(id).some(edge => edge.element === "O" &&
        edge.order === 1 && has(edge.id, "H", 1));
      switch (series) {
        case "alcohol":
          return { label: "υδροξυλομάδα –OH", plural: "υδροξυλομάδες –OH", forPhrase: "την υδροξυλομάδα –OH",
            carbon: "με την υδροξυλομάδα –OH", carbons: "με τις υδροξυλομάδες –OH", ids: carbons.filter(hydroxyl) };
        case "aldehyde":
          return { label: "αλδεϋδομάδα –CHO", plural: "αλδεϋδομάδες –CHO", forPhrase: "την αλδεϋδομάδα –CHO",
            carbon: "της αλδεϋδομάδας –CHO", carbons: "των αλδεϋδομάδων –CHO", ids: carbons.filter(id => carbonyl(id) && has(id, "H", 1)) };
        case "ketone":
          return { label: "κετονική ομάδα –C(=O)–", plural: "κετονικές ομάδες –C(=O)–", forPhrase: "την κετονική ομάδα –C(=O)–",
            carbon: "της κετονικής ομάδας –C(=O)–", carbons: "των κετονικών ομάδων –C(=O)–",
            ids: carbons.filter(id => carbonyl(id) && neighbors.get(id).filter(edge => edge.element === "C" && edge.order === 1).length === 2) };
        case "carboxylicAcid":
          return { label: "καρβοξυλομάδα –COOH", plural: "καρβοξυλομάδες –COOH", forPhrase: "την καρβοξυλομάδα –COOH",
            carbon: "της καρβοξυλομάδας –COOH", carbons: "των καρβοξυλομάδων –COOH", ids: carbons.filter(id => carbonyl(id) && hydroxyl(id)) };
        default:
          return null;
      }
    }

    function verifiedFeatures(entry, analysis) {
      const atoms = entry.snapshot?.atoms;
      const bonds = entry.snapshot?.bonds;
      if (!Array.isArray(atoms) || !Array.isArray(bonds)) return null;
      const element = new Map(atoms.map(atom => [atom.id, atom.element]));
      const neighbors = new Map(atoms.map(atom => [atom.id, []]));
      for (const { a, b, order } of bonds) {
        neighbors.get(a).push({ id: b, element: element.get(b), order });
        neighbors.get(b).push({ id: a, element: element.get(a), order });
      }
      const carbons = atoms.filter(atom => atom.element === "C").map(atom => atom.id);
      const multiple = bonds.filter(({a, b, order}) => element.get(a) === "C" && element.get(b) === "C" && order > 1);
      const series = analysis?.classification?.seriesKey;
      const groups = principalGroup(series, carbons, neighbors);
      const branchesOn = route => route.flatMap(id => neighbors.get(id).filter(edge => edge.element === "C" && !route.includes(edge.id))
        .map(edge => ({ parent: id, first: edge.id })));
      return { multiple, groups, series, branchesOn, neighbors, carbonIds: new Set(carbons), hydrocarbon: atoms.every(atom => ["C", "H"].includes(atom.element)) };
    }

    function namedBranches(branches, analysis, entry, path, features) {
      if (!Array.isArray(analysis?.chain) || analysis.branches?.length !== branches.length) return [];
      const canonicalSet = sameSet(path, analysis.chain);
      const accepted = canonicalSet ? analysis.chain : entry.numberedChains.find(chain => sameSet(path, chain));
      if (!accepted) return [];
      const { neighbors, branchesOn } = features;
      function subtree(id, from, seen) {
        if (seen.has(id)) return null;
        const linked = [...seen, id];
        const children = [];
        for (const edge of neighbors.get(id)) {
          if (edge.id === from) continue;
          const child = subtree(edge.id, id, new Set(linked));
          if (child === null) return null;
          children.push(JSON.stringify([edge.element, edge.order, child]));
        }
        return children.sort();
      }
      const canonical = canonicalSet ? [] : branchesOn(analysis.chain);
      const named = branches.map(({ parent, first }) => {
        const locant = position(accepted, parent);
        let match;
        if (canonicalSet) {
          match = analysis.branches.find(branch => branch.attach + 1 === first && branch.locant === locant);
        } else {
          const structure = subtree(first, parent, new Set(accepted));
          if (structure === null) return null;
          const comparable = canonical.filter(item => position(analysis.chain, item.parent) === locant &&
            JSON.stringify(subtree(item.first, item.parent, new Set(analysis.chain))) === JSON.stringify(structure));
          const matches = analysis.branches.filter(branch => branch.locant === locant &&
            comparable.some(item => branch.attach + 1 === item.first));
          if (matches.length && matches.every(branch => branch.name === matches[0].name)) match = matches[0];
        }
        return match?.name && { parent, first, name: match.name };
      });
      return named.every(Boolean) ? named : [];
    }

    const multiplicativePrefix = count =>
      [undefined, "", "δι", "τρι", "τετρα", "πεντα", "εξα", "επτα", "οκτα", "εννεα", "δεκα"][count];
    const printedLocants = text => /^-?\d+(?:,\d+)*-$/u.test(text) ?
      text.replace(/^-|-$/gu, "").split(",").map(Number) : [];

    function verifiedBranchTokens(parts, named, path) {
      if (!parts[1]) return named.length ? null : [];
      // The first slots may store several prefixes in one slot. Only the
      // complete verified branch role and its numbered attachments identify it.
      const prefix = parts.slice(0, 4).join("");
      const pieces = [...prefix.matchAll(/(-?\d+(?:,\d+)*-)([^\d-]+)/gu)];
      if (pieces.map(([text]) => text).join("") !== prefix) return null;
      const used = new Set();
      const tokens = [];
      for (const [, positions, label] of pieces) {
        const values = printedLocants(positions);
        const marker = multiplicativePrefix(values.length);
        if (marker === undefined) return null;
        const members = named.filter(({ name }) => normalized(label) === marker + normalized(name));
        if (members.length !== values.length || members.some(member => used.has(member)) ||
            String(locants(path, members.map(({ parent }) => parent))) !== String(values)) return null;
        for (const member of members) used.add(member);
        tokens.push({ positions, label, values, marker, members });
      }
      return used.size === named.length ? tokens : null;
    }

    function branchNames(branches, analysis, entry, path, features) {
      const accepted = entry.numberedChains.find(chain => sameSet(path, chain));
      const parts = analysis && global.NameleculeGameProfiles?.displayParts(analysis);
      if (!accepted || !parts || parts.join("").normalize("NFC") !== entry.name) return [];
      const named = namedBranches(branches, analysis, entry, path, features);
      if (named.length !== branches.length) return [];
      const tokens = verifiedBranchTokens(parts, named, accepted);
      return (tokens || []).map(({ members: [{ name }], members }) => ({
        name, ids: members.map(({ parent }) => parent), token: normalized(name)
      }));
    }

    const parentBonds = (path, bonds) => bonds.filter(({ a, b }) => path.includes(a) && path.includes(b));
    const locants = (path, ids) => sorted(ids.map(id => position(path, id)));
    const bondLocants = (path, bonds) => sorted(bonds.map(({ a, b }) => Math.min(position(path, a), position(path, b))));
    const bondLabel = order => order === 2 ? "διπλός δεσμός" : "τριπλός δεσμός";
    const bondPlural = order => order === 2 ? "διπλοί δεσμοί" : "τριπλοί δεσμοί";

    function numberingSteps(entry, analysis, path, features) {
      if (!features || !features.groups && !features.hydrocarbon) return null;
      const { multiple, groups, branchesOn } = features;
      const branches = branchesOn(path);
      const steps = [];
      if (groups) {
        if (!groups.ids.length || groups.ids.some(id => !path.includes(id))) return null;
        steps.push({ kind: "group", labels: groups.ids.length === 1 ? [groups.label, "η " + groups.label, groups.forPhrase] :
          [groups.plural, "οι " + groups.plural, "τις " + groups.plural], value: order => locants(order, groups.ids),
          rule: "Στην αρίθμηση προηγείται η χαρακτηριστική ομάδα που δηλώνει η κατάληξη του ονόματος." });
      }

      const bonds = parentBonds(path, multiple);
      if (bonds.length === 1) {
        const label = bondLabel(bonds[0].order);
        steps.push({ kind: "bond", labels: [label, "ο " + label], order: bonds[0].order, value: order => bondLocants(order, bonds),
          rule: "Η θέση του δεσμού είναι ο μικρότερος από τους αριθμούς των δύο ατόμων C που συνδέει." });
      } else if (bonds.length) {
        const doubles = bonds.filter(bond => bond.order === 2);
        const mixed = doubles.length > 0 && doubles.length !== bonds.length;
        const label = mixed ? "πολλαπλοί δεσμοί" : bondPlural(bonds[0].order);
        const object = mixed ? "τους πολλαπλούς δεσμούς" : doubles.length ? "τους διπλούς δεσμούς" : "τους τριπλούς δεσμούς";
        steps.push({ kind: "bonds", labels: [label, "οι " + label, object], value: order => bondLocants(order, bonds),
          rule: mixed ? "Συγκρίνουμε σε αύξουσα σειρά τους αριθμούς θέσης όλων των διπλών και τριπλών δεσμών μαζί." :
            "Συγκρίνουμε σε αύξουσα σειρά τους αριθμούς θέσης των " + (doubles.length ? "διπλών" : "τριπλών") + " δεσμών." });
        if (mixed) {
          steps.push({ kind: "double", labels: doubles.length === 1 ? ["διπλός δεσμός", "ο διπλός δεσμός"] :
            ["διπλοί δεσμοί", "οι διπλοί δεσμοί", "τους διπλούς δεσμούς"], value: order => bondLocants(order, doubles),
            rule: "Όταν οι δύο σειρές αριθμών θέσης όλων των πολλαπλών δεσμών ταυτίζονται, συγκρίνουμε χωριστά τους αριθμούς θέσης των διπλών δεσμών." });
        }
      }
      if (branches.length) {
        steps.push({ kind: "branches", labels: branches.length === 1 ? ["διακλάδωση", "η διακλάδωση"] :
          ["διακλαδώσεις", "οι διακλαδώσεις", "τις διακλαδώσεις"], value: order => locants(order, branches.map(branch => branch.parent)),
          rule: "Η θέση μιας διακλάδωσης είναι ο αριθμός του ατόμου C στο οποίο συνδέεται. Συγκρίνουμε τους αριθμούς θέσης σε αύξουσα σειρά." });
        const named = branchNames(branches, analysis, entry, path, features);
        const simpleAlkylNames = ["αιθυλο", "ισοπροπυλο", "μεθυλο", "προπυλο"];
        const alphabetical = named.every(({ token }, index) => simpleAlkylNames.includes(token) &&
          (index === 0 || named[index - 1].token.localeCompare(token, "el") < 0));
        if (named.length > 1) for (const { name, ids } of named) {
          const subject = ids.length === 1 ? "η διακλάδωση «" + name + "»" : "οι διακλαδώσεις «" + name + "»";
          const object = ids.length === 1 ? "τη διακλάδωση «" + name + "»" : "τις διακλαδώσεις «" + name + "»";
          steps.push({ kind: "named-branches", labels: ["Διακλάδωση «" + name + "»", subject, object], value: order => locants(order, ids),
            rule: alphabetical ? "Στη συγκεκριμένη ένωση, μετά τις ισοβαθμίες συγκρίνουμε τις διακλαδώσεις αλφαβητικά." :
              "Όταν οι θέσεις των διακλαδώσεων ισοβαθμούν, συγκρίνουμε τα είδη διακλάδωσης με τη σειρά του ονόματος." });
        }
      }
      return steps;
    }

    function compareSteps(steps, path, oppositePath) {
      return steps.map(({ value, ...step }) => {
        const current = value(path), opposite = value(oppositePath);
        return { ...step, current, opposite, decisiveIndex: current.findIndex((value, i) => value !== opposite[i]) };
      });
    }

    function atPositions(values) {
      if (values.length === 1) return "βρίσκεται στη θέση " + values[0];
      if (values.every(value => value === values[0])) return "βρίσκονται στη θέση " + values[0];
      return "βρίσκονται στις θέσεις " + list(values);
    }

    function positionLabel(values) {
      return values.length === 1 ? "Θέση " + values[0] : "Θέσεις " + list(values);
    }

    function bothDirections(step) {
      const { labels: [, subject], current } = step;
      return "Και από τα δύο άκρα, " + subject + " " + atPositions(current) + ".";
    }

    function criterionTitle(step) {
      const [label] = step.labels;
      return label.charAt(0).toLocaleUpperCase("el") + label.slice(1);
    }

    function tieDetail(step) {
      return positionLabel(step.current) + " και στις δύο αριθμήσεις.";
    }

    function tieLine(step) {
      return criterionTitle(step) + ". " + tieDetail(step);
    }

    function criterionDetails(ties, decisive, detail) {
      return [...ties.map(step => ({ title: criterionTitle(step), text: tieDetail(step) })),
        { title: criterionTitle(decisive), text: detail }];
    }

    function withAction(row, summary, detail, action) {
      return { ...row, summary: [summary, action].filter(Boolean).join(" "), detail, action };
    }

    function bondEndpoints(step) {
      const first = step.current[0], other = step.opposite[0];
      return "Στη δική σου αρίθμηση ο δεσμός ενώνει τα άτομα C με αριθμούς " + first + " και " + (first + 1) +
        ". Η θέση του είναι ο μικρότερος από τους δύο αριθμούς. Από το άλλο άκρο ενώνει τα άτομα C με αριθμούς " +
        other + " και " + (other + 1) + ", οπότε παίρνει τη θέση " + other + ".";
    }

    function comparisonFor(steps, accepted, oppositeAccepted, reverse, decisive) {
      const positionTitles = {
        group: {
          "υδροξυλομάδα –OH": "Θέση της υδροξυλομάδας –OH",
          "υδροξυλομάδες –OH": "Θέσεις των υδροξυλομάδων –OH",
          "αλδεϋδομάδα –CHO": "Θέση του C της αλδεϋδομάδας –CHO",
          "αλδεϋδομάδες –CHO": "Θέσεις των C των αλδεϋδομάδων –CHO",
          "κετονική ομάδα –C(=O)–": "Θέση του C της κετονικής ομάδας –C(=O)–",
          "κετονικές ομάδες –C(=O)–": "Θέσεις των C των κετονικών ομάδων –C(=O)–",
          "καρβοξυλομάδα –COOH": "Θέση του C της καρβοξυλομάδας –COOH",
          "καρβοξυλομάδες –COOH": "Θέσεις των C των καρβοξυλομάδων –COOH"
        },
        bond: { "διπλός δεσμός": "Θέση διπλού δεσμού", "τριπλός δεσμός": "Θέση τριπλού δεσμού" },
        bonds: { "διπλοί δεσμοί": "Θέσεις διπλών δεσμών", "τριπλοί δεσμοί": "Θέσεις τριπλών δεσμών",
          "πολλαπλοί δεσμοί": "Θέσεις διπλών και τριπλών δεσμών" },
        branches: { "διακλάδωση": "Θέση διακλάδωσης", "διακλαδώσεις": "Θέσεις διακλαδώσεων" }
      };
      const decision = steps.indexOf(decisive);
      const considered = decision < 0 ? steps : steps.slice(0, decision + 1);
      const rows = considered.map(step => {
        const [label] = step.labels;
        const kind = step.kind === "double" ? (step.current.length === 1 ? "bond" : "bonds") : step.kind;
        const title = kind === "named-branches" ?
          (step.current.length === 1 ? "Θέση της " : "Θέσεις των ") +
            (step.current.length === 1 ? "διακλάδωσης " : "διακλαδώσεων ") + label.slice("Διακλάδωση ".length) :
          positionTitles[kind][label];
        const decided = step === decisive;
        return { title, current: step.current, opposite: step.opposite, evaluation: decided ? "decision" : "tie",
          decisiveIndex: decided ? step.decisiveIndex : -1 };
      });
      const step = decisive || steps[0];
      const label = step?.labels[0] || "";
      return {
        label: label.charAt(0).toLocaleUpperCase("el") + label.slice(1),
        current: step?.current || [], opposite: step?.opposite || [], decisiveIndex: step?.decisiveIndex ?? -1,
        rows, currentStatus: accepted ? "correct" : "incorrect", oppositeStatus: oppositeAccepted ? "correct" : "incorrect",
        equivalent: accepted && oppositeAccepted,
        caption: "Η αρίθμησή σου. " + (accepted ? "Αποδεκτή φορά." : "Μη αποδεκτή φορά."),
        alternativeCaption: "Από το άλλο άκρο. " + (oppositeAccepted ? "Αποδεκτή φορά." : "Μη αποδεκτή φορά."),
        reversed: reverse
      };
    }

    function directionAction(step) {
      const { current, opposite, decisiveIndex, labels: [, subject] } = step;
      const chosenPosition = current[decisiveIndex];
      const betterPosition = opposite[decisiveIndex];
      const opening = "Ξεκίνα την αρίθμηση από το άλλο άκρο, ";
      if (current.length === 1) {
        const name = subject.replace("«", "“").replace("»", "”");
        return opening + "ώστε " + name + " να έχει τον μικρότερο αριθμό θέσης (" +
          betterPosition + " αντί " + chosenPosition + ").";
      }
      return opening + "ώστε για " + step.labels[2] + " ο πρώτος διαφορετικός αριθμός θέσης να είναι " +
        betterPosition + " αντί " + chosenPosition + ".";
    }

    function directionLanguage(row, sequence, entry, analysis, path, features) {
      if (row.code === "prerequisite") {
        const detail = sequence.status === "correct" ?
          "Η φορά ελέγχεται αφού βρεις τα άτομα C της κύριας αλυσίδας." :
          "Η φορά ελέγχεται όταν έχεις αριθμήσει διαδοχικά όλα τα άτομα C της κύριας αλυσίδας.";
        return { row: { ...row, summary: detail, detail } };
      }
      if (row.status === "neutral" || path.length === 1) return { row };
      const accepted = row.status === "correct";
      const { oppositeAccepted } = row.evidence;
      const reverse = path.slice().reverse();
      const steps = numberingSteps(entry, analysis, path, features);
      if (!steps) return { row };
      const comparisons = compareSteps(steps, path, reverse);
      const decision = comparisons.findIndex(step => step.decisiveIndex >= 0);
      if (accepted && oppositeAccepted) {
        if (decision >= 0) return { row };
        const first = comparisons[0];
        const equivalent = comparisons;
        const summary = equivalent.length === 1 ? bothDirections(first) + " Και οι δύο φορές είναι αποδεκτές." :
          "Ισοδύναμες αποδεκτές αριθμήσεις. Μπορείς να ξεκινήσεις από οποιοδήποτε άκρο.";
        let detailLines;
        if (equivalent.length === 1 && first.kind === "bond") {
          const number = first.current[0];
          detailLines = ["Όποιο άκρο κι αν διαλέξεις, " + first.labels[1] + " ενώνει τα άτομα C με αριθμούς " +
            number + " και " + (number + 1) + ". Έτσι παίρνει τη θέση " + number + " και στις δύο αριθμήσεις."];
        } else {
          detailLines = first ? [...equivalent.map(tieLine), "Κανένα από αυτά τα κριτήρια δεν ξεχωρίζει τη μία φορά."] :
            ["Η αλυσίδα έχει μόνο απλούς δεσμούς και δεν έχει διακλαδώσεις. Μπορείς να ξεκινήσεις από οποιοδήποτε άκρο."];
        }
        return { row: { ...row, summary, detail: detailLines.join(" "), detailLines,
          evidence: { ...row.evidence, equivalentDirection: true, ties: comparisons } },
          comparison: comparisonFor(equivalent, accepted, oppositeAccepted, reverse),
          details: first && equivalent.length === 1 && first.kind === "bond" ?
            [{ title: criterionTitle(first), text: detailLines[0] }] : first ?
              [...equivalent.map(step => ({ title: criterionTitle(step), text: tieDetail(step) })),
                { text: detailLines.at(-1) }] : [{ text: detailLines[0] }] };
      }
      if (!(accepted || oppositeAccepted) || decision < 0) return { row };
      const decisive = comparisons[decision];
      const { current, opposite, decisiveIndex: index, labels: [, subject] } = decisive;
      if ((current[index] < opposite[index]) !== accepted) return { row };
      const ties = comparisons.slice(0, decision);
      const action = accepted ? "" : directionAction(decisive);
      const comparison = comparisonFor(comparisons, accepted, oppositeAccepted, reverse, decisive);

      if (decisive.kind === "bond") {
        const object = decisive.order === 2 ? "διπλό δεσμό" : "τριπλό δεσμό";
        const nearer = ties.some(step => step.kind === "group") ?
          "Οι θέσεις της κύριας χαρακτηριστικής ομάδας είναι ίδιες και από τα δύο άκρα. Γι’ αυτό εδώ κρίνει η θέση του δεσμού." :
          "Για τη συγκεκριμένη ένωση ξεκινάμε από το άκρο που είναι πιο κοντά στον " + object + ".";
        const summary = accepted ? "Ξεκίνησες από το πλησιέστερο άκρο. " +
          subject.charAt(0).toLocaleUpperCase("el") + subject.slice(1) + " παίρνει τη θέση " + current[0] + "." :
          "Με την αρίθμησή σου " + subject + " " + atPositions(current) + ".";
        const detailLines = [...ties.map(tieLine), nearer, bondEndpoints(decisive)];
        return { row: withAction({ ...row, detailLines, evidence: { ...row.evidence, decisive, ties } },
          summary, detailLines.join(" "), action), comparison,
          details: criterionDetails(ties, decisive, [nearer, detailLines.at(-1)].join(" ")) };
      }
      const currentChoice = "Με την αρίθμησή σου " + subject + " " + atPositions(current) + ".";
      const otherChoice = "Από το άλλο άκρο " + atPositions(opposite) + ".";
      const bothChoices = currentChoice + " " + otherChoice;
      const winner = accepted ? current : opposite;
      let summary, rule, application;
      if (decisive.kind === "group" && winner.length === 1) {
        const groupCarbon = features.groups.carbon;
        const terminal = winner[0] === 1 && ["aldehyde", "carboxylicAcid"].includes(features.series);
        const terminalRule = terminal ? "Το άτομο C " + groupCarbon + " ανήκει στην κύρια αλυσίδα και γίνεται C1." : "";
        summary = accepted ? currentChoice : bothChoices;
        const suffix = { alcohol: "όλη", aldehyde: "άλη", ketone: "όνη" }[features.series];
        const fromName = suffix && entry.name.endsWith(suffix) ?
          "Η κατάληξη «-" + suffix + "» δηλώνει " + features.groups.forPhrase + "." : "";
        rule = [fromName, terminalRule, "Η θέση της ομάδας προηγείται στην αρίθμηση."].filter(Boolean).join(" ");
        application = bothChoices;
      } else {
        const firstDifference = current.length > 1 ?
          " Η πρώτη διαφορά είναι " + current[index] + " και " + opposite[index] +
            ". Εκεί προτιμάμε τον μικρότερο αριθμό, το " + winner[index] + "." :
          " Από τις δύο θέσεις προτιμάμε τη μικρότερη, τη θέση " + winner[0] + ".";
        summary = accepted ? currentChoice + " " + positionLabel(opposite) + " από το άλλο άκρο." : bothChoices;
        rule = decisive.rule;
        application = bothChoices + firstDifference;
      }

      const detailLines = [...ties.map(tieLine), rule, application].filter(Boolean);
      return { row: withAction({ ...row, detailLines, evidence: { ...row.evidence, decisive, ties } },
        !accepted && current.length === 1 ? "" : summary, detailLines.join(" "), action), comparison,
        details: criterionDetails(ties, decisive, [rule, application].filter(Boolean).join(" ")) };
    }

    function longestRoutesMissing(entry, length, required) {
      if (!required) return 0;
      let longest = length, containsRequired = false;
      function visit(path) {
        if (path.length > longest) {
          longest = path.length;
          containsRequired = false;
        }
        if (path.length === longest && required(path)) containsRequired = true;
        for (const next of entry.adjacency.get(path.at(-1))) {
          if (!path.includes(next)) visit([...path, next]);
        }
      }
      for (const start of entry.adjacency.keys()) visit([start]);
      return longest > length && !containsRequired ? longest : 0;
    }

    const carbonCount = n => n === 1 ? "ένα άτομο C" : n + " άτομα C";
    const spelledCarbonCount = n => n >= 2 && n <= 9 ?
      ["δύο", "τρία", "τέσσερα", "πέντε", "έξι", "επτά", "οκτώ", "εννέα"][n - 2] + " άτομα C" : carbonCount(n);
    const branchCount = n => n === 0 ? "καμία διακλάδωση" : n === 1 ? "μία διακλάδωση" : n + " διακλαδώσεις";

    function hasFewerBranchesOnEqualRoute(entry, path, requiredGroups, features) {
      const { hydrocarbon, multiple, branchesOn } = features;
      const group = requiredGroups?.ids.length === 1 ? requiredGroups.ids[0] : null;
      const acceptedBranches = branchesOn(path).length;
      if (multiple.length || !acceptedBranches || (!hydrocarbon && group === null)) return false;

      const groupPosition = candidate => {
        if (group === null) return 0;
        const index = candidate.indexOf(group);
        return index < 0 ? -1 : Math.min(index + 1, candidate.length - index);
      };
      const acceptedPosition = groupPosition(path);
      function visit(candidate) {
        if (candidate.length === path.length) {
          return groupPosition(candidate) === acceptedPosition && branchesOn(candidate).length < acceptedBranches;
        }
        return [...entry.adjacency.get(candidate.at(-1))].some(id =>
          !candidate.includes(id) && visit([...candidate, id]));
      }
      return [...entry.adjacency.keys()].some(id => visit([id]));
    }

    function alternativeEnd(path, parents) {
      if (parents.length !== 2) return "";
      const alternative = parents.find(route => !sameSet(route, path));
      const replaced = path.filter(id => !alternative.includes(id));
      const added = alternative.filter(id => !path.includes(id));
      const adjacentEnd = (route, exclusive) => route[0] === exclusive ? route[1] :
        route.at(-1) === exclusive ? route.at(-2) : null;
      const fork = added.length === 1 && replaced.length === 1 && adjacentEnd(path, replaced[0]);
      return fork && fork === adjacentEnd(alternative, added[0]) ?
        "Στο σημείο της διακλάδωσης μπορείς να συνεχίσεις προς οποιοδήποτε από τα δύο ισοδύναμα τελικά άτομα C." : "";
    }

    function changeLastBranch(entry, path) {
      const prefix = path.slice(0, -1);
      if (prefix.length < 2) return "";
      const last = path.at(-1);
      const routes = entry.numberedChains.filter(parent =>
        !parent.includes(last) && parent.length > prefix.length && prefix.every((id, i) => parent[i] === id));
      if (!routes.length) return "";
      const alternatives = [...entry.adjacency.get(prefix.at(-1))].filter(id => id !== last && !prefix.includes(id));
      const next = alternatives.length === 1 ? "τον άλλο κλάδο" :
        "διαδρομή προς άλλον κλάδο που να δίνει " + spelledCarbonCount(routes[0].length);
      return "Με την Αναίρεση βγάλε το άτομο C που αρίθμησες ως " + path.length + " και δοκίμασε " + next + ".";
    }

    function chainLanguage(row, sequence, entry, path, features, analysis) {
      const { length, next } = row.evidence;
      if (!features || !length) return { ...row, action: next };
      const parents = [...new Map(entry.acceptedPaths.map(parent => [sorted(parent).join(","), parent])).values()];
      const numberOfParents = parents.length === 2 ? "δύο" : parents.length;
      const { groups, multiple, branchesOn } = features;
      const connected = sequence.status === "correct";
      const chosen = "Επέλεξες " + carbonCount(path.length) + ".";
      const route = path.length > 1 && connected ?
        "Επέλεξες " + path.length + " διαδοχικά άτομα C." : chosen;
      const requiredGroups = groups?.ids.length && parents.every(parent => groups.ids.every(id => parent.includes(id))) ? groups : null;
      const requiredBonds = multiple.filter(({ a, b }) => parents.every(parent => parent.includes(a) && parent.includes(b)));
      const missingGroups = requiredGroups?.ids.filter(id => !path.includes(id)) || [];
      const selectedBonds = parentBonds(path, requiredBonds);
      const missingBonds = requiredBonds.filter(bond => !selectedBonds.includes(bond));

      const groupText = requiredGroups ? requiredGroups.ids.length === 1 ? "το άτομο C " + requiredGroups.carbon :
        "τα άτομα C " + requiredGroups.carbons : "";
      const doublesOnly = requiredBonds.every(bond => bond.order === 2);
      const triplesOnly = requiredBonds.every(bond => bond.order === 3);
      const bondText = requiredBonds.length === 1 ? "τον " + (doublesOnly ? "διπλό" : "τριπλό") + " δεσμό" :
        requiredBonds.length ? doublesOnly ? "τους " + (requiredBonds.length === 2 ? "δύο " : "") + "διπλούς δεσμούς" :
          triplesOnly ? "τους τριπλούς δεσμούς" :
          requiredBonds.length === 2 ? "τον διπλό και τον τριπλό δεσμό" : "τους διπλούς και τους τριπλούς δεσμούς" : "";
      const requiredParts = [groupText, bondText].filter(Boolean);
      const requiredText = requiredParts.length ? list(requiredParts) : "";
      const chosenBonds = selectedBonds.length;
      const omittedBond = missingBonds.length === 1 ? missingBonds[0] : null;
      const omittedStart = omittedBond && [omittedBond.a, omittedBond.b].find(id => !path.includes(id) &&
        parents.every(parent => parent[0] === id || parent.at(-1) === id) &&
        entry.numberedChains.some(route => route[0] === id));
      const rule = requiredText ?
        "Η κύρια ανθρακική αλυσίδα της συγκεκριμένης ένωσης πρέπει να περιλαμβάνει " + requiredText + "." : "";
      const comparison = parents.length > 1 ?
        "Οι " + numberOfParents + " ισοδύναμες κύριες ανθρακικές αλυσίδες έχουν από " + carbonCount(length) + "." :
        "Η αποδεκτή κύρια αλυσίδα έχει " + carbonCount(length) + ".";

      if (row.status === "correct") {
        const longest = connected && requiredText && longestRoutesMissing(entry, length, parent =>
          (!requiredGroups || requiredGroups.ids.every(id => parent.includes(id))) &&
          requiredBonds.every(({ a, b }) => parent.includes(a) && parent.includes(b)));
        const longer = longest ?
          " Οι μακρύτερες διαδρομές με " + carbonCount(longest) +
          ((requiredGroups?.ids.length || 0) + requiredBonds.length === 1 ?
            " αφήνουν έξω αυτό το υποχρεωτικό τμήμα." : " αφήνουν έξω κάποιο από αυτά τα υποχρεωτικά τμήματα.") : "";
        const branchRule = connected && hasFewerBranchesOnEqualRoute(entry, path, requiredGroups, features) ?
          "Υπάρχει διαδρομή με ίδιο μήκος" + (requiredGroups ? " και ίδια θέση της χαρακτηριστικής ομάδας" : "") +
            " που αφήνει λιγότερες διακλαδώσεις. Με ίσα τα προηγούμενα κριτήρια, επιλέγουμε την αλυσίδα που αφήνει περισσότερες διακλαδώσεις." : "";
        const contains = requiredText ? connected ? " Στην επιλογή σου συμπεριέλαβες " + requiredText + "." :
          " Η επιλογή σου καλύπτει όλα τα άτομα C που χρειάζονται, ακόμη κι αν τα αρίθμησες με άλμα." : "";
        const equivalent = parents.length > 1 ?
          "Υπάρχουν " + numberOfParents + " ισοδύναμες κύριες ανθρακικές αλυσίδες." : "";
        const summary = length === 1 ? row.summary : "Επέλεξες τα " + spelledCarbonCount(length) +
          (parents.length > 1 ? " μιας από τις " + numberOfParents + " ισοδύναμες κύριες αλυσίδες." :
            " της κύριας αλυσίδας.");
        const root = analysis?.parts?.[5];
        const oneCarbon = length === 1 && root && analysis.rootVocabulary?.[0] === root ?
          "Το «" + root + "-» δηλώνει ένα άτομο C στην κύρια αλυσίδα." : "";
        const detail = [(oneCarbon || route) + contains + longer, branchRule, equivalent,
          connected ? alternativeEnd(path, parents) : ""].filter(Boolean).join(" ");
        return { ...row, summary, detail };
      }

      if (missingGroups.length || missingBonds.length) {
        const missing = [];
        if (missingGroups.length) missing.push(requiredGroups.ids.length === 1 ? "Λείπει " + groupText + "." :
          missingGroups.length === 1 ? "Λείπει ένα από τα άτομα C " + requiredGroups.carbons + "." :
            "Λείπουν άτομα C " + requiredGroups.carbons + ".");
        if (omittedBond && chosenBonds > 0) {
          const label = omittedBond.order === 2 ? "διπλός δεσμός" : "τριπλός δεσμός";
          missing.push(connected && requiredBonds.length === 2 && requiredBonds.every(bond => bond.order === omittedBond.order) ?
            "Συμπεριέλαβες έναν από τους δύο " + (omittedBond.order === 2 ? "διπλούς" : "τριπλούς") + " δεσμούς." :
            "Λείπει ένας " + label + ".");
        } else if (missingBonds.length === 1) {
          missing.push("Λείπει ο " + bondLabel(omittedBond.order) + ".");
        } else if (missingBonds.length > 1) {
          const all = doublesOnly ? "οι διπλοί δεσμοί" : triplesOnly ? "οι τριπλοί δεσμοί" : "οι διπλοί και οι τριπλοί δεσμοί";
          missing.push("Λείπουν " + (missingBonds.length === requiredBonds.length ? all :
            missingBonds.length + " από τους απαιτούμενους πολλαπλούς δεσμούς") + ".");
        }

        const action = row.code === "incomplete-chain" ? next : omittedStart && !missingGroups.length ?
          "Ξεκίνα από το τελικό άτομο C του " + (omittedBond.order === 2 ? "διπλού" : "τριπλού") + " δεσμού που άφησες έξω" +
            (requiredBonds.length === 2 ? " και πέρασε και από τους δύο." : ".") :
          "Επίλεξε αλυσίδα που να περιλαμβάνει " + requiredText + ".";
        const selection = missing.join(" ");
        const chemicalOmissions = missingGroups.length ? [
          requiredGroups.ids.length === 1 ? groupText :
            (missingGroups.length === 1 ? "ένα από τα άτομα C " : "άτομα C ") + requiredGroups.carbons
        ] : [];
        const orderNames = new Map([[2, ["έναν διπλό δεσμό", "διπλούς δεσμούς"]], [3, ["έναν τριπλό δεσμό", "τριπλούς δεσμούς"]]]);
        const describeBonds = bonds => Array.from(orderNames, ([order, [single, plural]]) => {
          const count = bonds.filter(bond => bond.order === order).length;
          return count > 1 ? count + " " + plural : count ? single : "";
        }).filter(Boolean);
        if (connected) chemicalOmissions.push(...describeBonds(missingBonds));
        const count = spelledCarbonCount(path.length);
        if (connected && path.length > length) {
          const omitted = missingGroups.length ? chemicalOmissions[0] : list(describeBonds(missingBonds));
          const choice = "Επέλεξες μια συνεχή αλυσίδα με " + carbonCount(path.length) + ", αλλά δεν συμπεριέλαβες " + omitted + ".";
          const priority = missingGroups.length ?
            "Η κάλυψη της κύριας χαρακτηριστικής ομάδας έχει προτεραιότητα έναντι του μήκους της αλυσίδας." :
            "Στη συγκεκριμένη ένωση, η κύρια αλυσίδα πρέπει να περιλαμβάνει " + bondText + ". Το μεγαλύτερο μήκος δεν καλύπτει αυτό το κριτήριο.";
          const accepted = parents.length === 1 ?
            "Επιλέγουμε την αλυσίδα με " + carbonCount(length) + ", η οποία περιλαμβάνει " + requiredText + "." :
            "Οι ισοδύναμες αποδεκτές αλυσίδες έχουν από " + carbonCount(length) + " και περιλαμβάνουν " + requiredText + ".";
          const detailLines = [choice, priority, accepted];
          return withAction({ ...row, detailLines, evidence: { ...row.evidence, missingGroups, missingBonds } },
            choice, detailLines.join(" "), action);
        }
        const omission = connected && path.length === length ?
          "Η ανθρακική αλυσίδα που επέλεξες αποτελείται πράγματι από " + count +
            (chosenBonds === 1 && missingBonds.length === 1 && !missingGroups.length && (doublesOnly || triplesOnly) ?
              ", αλλά περιλαμβάνει μόνο " + describeBonds(selectedBonds)[0] + "." :
              ", αλλά δεν περιλαμβάνει " + list(chemicalOmissions) + ".") : "";
        const equivalentEnd = connected && path.length === length ? alternativeEnd(parents[0], parents) : "";
        const equivalent = equivalentEnd ?
          equivalentEnd + " Έτσι προκύπτουν δύο ισοδύναμες κύριες ανθρακικές αλυσίδες." : comparison;
        const recap = connected ? [route, selection].filter(Boolean).join(" ") : selection;
        return withAction({ ...row, evidence: { ...row.evidence, missingGroups, missingBonds } },
          recap, [omission, rule, equivalent].filter(Boolean).join(" "), action);
      }

      const actualBonds = sorted(parentBonds(path, multiple).map(bond => bond.order));
      const groupPositions = route => {
        const ids = requiredGroups?.ids || [];
        const forward = locants(route, ids);
        const reverse = locants(route.slice().reverse(), ids);
        const first = forward.findIndex((value, i) => value !== reverse[i]);
        return first >= 0 && reverse[first] < forward[first] ? reverse : forward;
      };
      const chosenPositions = groupPositions(path);
      const comparable = connected && path.length === length && (features.hydrocarbon || !!requiredGroups) &&
        parents.every(parent => {
          const orders = sorted(parentBonds(parent, multiple).map(bond => bond.order));
          return groupPositions(parent).every((value, i) => value === chosenPositions[i]) &&
            orders.length === actualBonds.length && orders.every((order, i) => order === actualBonds[i]);
        });
      const parentBranchCounts = comparable ? [...new Set(parents.map(parent => branchesOn(parent).length))] : [];
      const desiredBranches = parentBranchCounts.length === 1 ? parentBranchCounts[0] : null;
      const actualBranches = comparable ? branchesOn(path).length : null;
      if (desiredBranches !== null && actualBranches < desiredBranches) {
        const contrast = "Η διαδρομή σου έχει " + carbonCount(length) + " και αφήνει " + branchCount(actualBranches) + ".";
        const groupTie = !requiredGroups ? "" : chosenPositions.length === 1 ?
          "Και στις δύο αλυσίδες, η " + requiredGroups.label + " μπορεί να πάρει τη θέση " + chosenPositions[0] + "." :
          "Και στις δύο αλυσίδες, οι " + requiredGroups.plural + " μπορούν να πάρουν τις θέσεις " + list(chosenPositions) + ".";
        const rule = "Με ίσο μήκος και τις ίδιες χημικές προϋποθέσεις, επιλέγουμε την αλυσίδα που αφήνει περισσότερες διακλαδώσεις.";
        const nextStep = "Δοκίμασε τον κλάδο που αφήνει " + branchCount(desiredBranches) + ".";
        return withAction({ ...row, evidence: { ...row.evidence, actualBranches, desiredBranches } },
          contrast + " Η κύρια αλυσίδα αφήνει " + branchCount(desiredBranches) + ".",
          [contrast, groupTie, rule].filter(Boolean).join(" "), nextStep);
      }

      let lengthRule = "";
      if (connected && path.length < length) {
        if (rule) lengthRule = "Από τις διαδρομές που καλύπτουν αυτή την προϋπόθεση, προτιμάμε εκείνη με περισσότερα άτομα C.";
        else if (features.hydrocarbon && !multiple.length) lengthRule = "Στα αλκάνια, η κύρια αλυσίδα είναι η μεγαλύτερη συνεχής ανθρακική αλυσίδα.";
      }
      const correction = next?.replace(" Η κύρια αλυσίδα έχει " + carbonCount(length) + ".", "");
      const action = (connected && changeLastBranch(entry, path)) || correction;
      if (connected && path.length < length) {
        const singleBond = !requiredGroups && requiredBonds.length === 1;
        const achievement = singleBond ? "Πέρασες από " + bondText + " με " + spelledCarbonCount(path.length) + "." :
          "Επέλεξες συνεχή διαδρομή με " + spelledCarbonCount(path.length) + ".";
        const reason = "Υπάρχει συνεχής αλυσίδα με " + spelledCarbonCount(length) +
          (singleBond ? " που περνά από τον ίδιο δεσμό." : requiredText ? " που περιλαμβάνει " + requiredText + "." : ".");
        return withAction(row, achievement + " " + reason, [rule, lengthRule, comparison].filter(Boolean).join(" "), action);
      }
      if (row.code === "incomplete-chain") {
        const detail = [route, comparison, rule].filter(Boolean).join(" ");
        return { ...row, detail, action };
      }
      const positions = row.evidence.positions || [];
      const finding = positions.length === 1 ?
        "Το άτομο C που αρίθμησες ως " + positions[0] + " βρίσκεται έξω από κάθε αποδεκτή κύρια αλυσίδα." :
        positions.length > 1 ?
          "Τα άτομα C που αρίθμησες ως " + list(positions) + " βρίσκονται έξω από κάθε αποδεκτή κύρια αλυσίδα." :
          "Τα άτομα C που επέλεξες δεν βρίσκονται όλα στην ίδια αποδεκτή κύρια αλυσίδα.";
      const detail = [finding, comparison, rule].filter(Boolean).join(" ");
      return withAction(row, finding, detail, action);
    }

    function sequenceLanguage(row, chain, path) {
      if (row.status === "correct" && path.length > 1) {
        const detail = chain.status === "correct" ?
          "Αρίθμησες διαδοχικά τα άτομα C, χωρίς να παραλείψεις κάποιο ενδιάμεσο άτομο της αλυσίδας." :
          "Ανάμεσα στα άτομα C που επέλεξες, προχώρησες κάθε φορά στο επόμενο γειτονικό άτομο C.";
        return { ...row, detail };
      }
      if (row.code !== "gap") return row;
      const { from, to, gaps } = row.evidence;
      if (chain.evidence.canFillGaps && chain.evidence.missing === 1 && gaps.length === 1) {
        return { ...row, detail: "Τα άτομα C που αρίθμησες ως " + from + " και " + to +
          " χωρίζονται από ένα ενδιάμεσο άτομο C. Συμπερίλαβέ το όταν αριθμήσεις ξανά." };
      }
      if (chain.status === "correct") {
        const jumps = gaps.map(gap => "από το " + gap.from + " στο " + gap.to);
        const action = "Κράτησε τα ίδια άτομα C και αρίθμησέ τα ξανά από ένα άκρο, περνώντας κάθε φορά στο γειτονικό άτομο της αλυσίδας.";
        const gap = "Τα άτομα C που αρίθμησες ως " + from + " και " + to + " δεν συνδέονται απευθείας.";
        return withAction(row, gap, "Η αρίθμησή σου κάνει άλμα " + list(jumps) + ".", action);
      }
      return row;
    }

    function linkedName(entry, analysis, path, features) {
      if (!features || !entry.numberedChains.some(chain => String(chain) === String(path))) return null;
      const displayParts = global.NameleculeGameProfiles?.displayParts;
      if (!displayParts || analysis.rootVocabulary?.[path.length - 1] !== analysis.parts?.[5]) return null;
      const parts = displayParts(analysis);
      if (parts.join("").normalize("NFC") !== entry.name || !parts[5] || !parts[9]) return null;
      const graph = entry.snapshot.bonds;
      const { groups, neighbors, multiple, branchesOn } = features;
      const targets = [];
      const add = (text, kind, detail, atoms, bonds) => {
        targets.push({ text, kind, detail, atoms: [...new Set(atoms)], bonds: [...new Set(bonds.map(bond => bond.id))] });
      };
      const addMultiplier = (text, marker, subject, count, atoms, bonds) => {
        if (!marker) return text;
        add(text.slice(0, marker.length), "multiplier", "Δηλώνει " + count + " " + subject + ".", atoms, bonds);
        return text.slice(marker.length);
      };
      const within = atoms => graph.filter(({ a, b }) => atoms.includes(a) && atoms.includes(b));
      const parentBondsByOrder = order => within(path).filter(bond => bond.order === order);
      const location = values => {
        const positions = [...new Set(values)];
        return positions.length === 1 ? "στη θέση " + positions[0] : "στις θέσεις " + list(positions);
      };
      const branches = branchesOn(path);
      const named = namedBranches(branches, analysis, entry, path, features);
      if (named.length !== branches.length) return null;
      const branchTokens = verifiedBranchTokens(parts, named, path);
      if (!branchTokens) return null;
      const parentChain = new Set(path);
      const assigned = new Set();
      for (const { positions, label, marker, members, values } of branchTokens) {
        const attachmentAtoms = members.map(({ parent }) => parent);
        const attachmentBonds = [];
        const atoms = [], internalBonds = [];
        for (const { parent, first } of members) {
          if (!parentChain.has(parent) || parentChain.has(first) || assigned.has(first)) return null;
          const branch = new Set([first]);
          const pending = [first];
          while (pending.length) {
            for (const { id } of neighbors.get(pending.pop())) {
              if (parentChain.has(id) || branch.has(id)) continue;
              branch.add(id);
              pending.push(id);
            }
          }
          // In the full graph the component must meet the parent only at
          // the verified attachment. Branch contents never include this cut.
          const boundary = graph.filter(({ a, b }) => branch.has(a) !== branch.has(b));
          if (boundary.length !== 1) return null;
          const [cut] = boundary;
          if (!((cut.a === parent && cut.b === first) || (cut.a === first && cut.b === parent))) return null;
          attachmentBonds.push(cut);
          for (const id of branch) {
            assigned.add(id);
            atoms.push(id);
          }
          internalBonds.push(...graph.filter(({ a, b }) => branch.has(a) && branch.has(b)));
        }
        const detail = values.length === 1 ? "Θέση σύνδεσης " + values[0] + "." :
          new Set(values).size === 1 ? values.length + " συνδέσεις στη θέση " + values[0] + "." :
            "Θέσεις σύνδεσης " + list(values) + ".";
        add(positions, "branch-locants", detail, attachmentAtoms, attachmentBonds);
        // The connection stays visible when naming the branch, while the
        // atom on the parent chain keeps its assessment color.
        const branchBonds = [...attachmentBonds, ...internalBonds];
        const branchName = addMultiplier(label, marker, "ίδιες διακλαδώσεις", members.length, atoms, branchBonds);
        const carbons = atoms.filter(id => features.carbonIds.has(id)).length / members.length;
        const attachments = [...new Set(members.map(({ first }) => neighbors.get(first)
          .filter(edge => edge.element === "C" && !path.includes(edge.id)).length))];
        const attachmentDetail = attachments.length === 1 && attachments[0] > 1 ?
          " Το άτομο C σύνδεσης γειτονεύει με " + spelledCarbonCount(attachments[0]) + " του κλάδου." : "";
        const branchDetail = carbons > 0 && Number.isInteger(carbons) ?
          "Διακλάδωση με " + spelledCarbonCount(carbons) + "." + attachmentDetail :
          detail;
        add(branchName, "branch", branchDetail, atoms, branchBonds);
      }

      const groupIds = groups?.ids || [];
      if (groups && (!groupIds.length || !groupIds.every(id => path.includes(id)))) return null;
      const groupLocants = locants(path, groupIds);
      let equivalentHydrogens = false;
      const fragments = groupIds.map(id => {
        // Η κατάληξη προβάλλει την ομάδα όπως στον κοινό προβολέα.
        const linked = neighbors.get(id);
        const oxygens = linked.filter(edge => edge.element === "O").map(edge => edge.id);
        const atoms = [...oxygens];
        for (const oxygen of oxygens) atoms.push(...neighbors.get(oxygen).filter(edge => edge.element === "H").map(edge => edge.id));
        if (features.series !== "alcohol") atoms.push(id);
        if (features.series === "aldehyde") {
          const hydrogens = linked.filter(edge => edge.element === "H").map(edge => edge.id);
          equivalentHydrogens ||= hydrogens.length > 1;
          atoms.push(...hydrogens);
        }
        if (features.series === "ketone") atoms.push(...linked.filter(edge => edge.element === "C").map(edge => edge.id));
        return atoms;
      });
      const groupBonds = [...new Set(fragments.flatMap(within))];
      const positionText = (values, subject) => subject + " " + location(values) + ".";
      const omittedPositions = values => values.length === 1 ?
        " Η θέση " + values[0] + " εννοείται." :
        " Οι θέσεις " + list(values) + " εννοούνται.";
      const groupSubject = groups && (groupIds.length === 1 ? "Η " + groups.label + " βρίσκεται" : "Οι " + groups.plural + " βρίσκονται");
      const addGroupPositions = text => {
        if (!groupSubject || String(printedLocants(text)) !== String(groupLocants)) return false;
        const oxygenBonds = groupIds.flatMap(id => neighbors.get(id).filter(edge => edge.element === "O")
          .flatMap(edge => within([id, edge.id])));
        add(text, "group-locants", positionText(groupLocants, groupSubject), groupIds, oxygenBonds);
        return true;
      };
      const bothKinds = Boolean(parts[8]);
      const firstOrder = multiple.some(bond => bond.order === 2) ? 2 : multiple.length ? 3 : 1;
      const beforeRoot = parts[4] || (!parts[1] && parts[0]);
      const addBondPositions = (text, order) => {
        const bonds = parentBondsByOrder(order);
        const values = bondLocants(path, bonds);
        if (!values.length || String(printedLocants(text)) !== String(values)) return false;
        const lower = values.map(value => path[value - 1]);
        add(text, "bond-locants", positionText(values, bonds.length === 1 ? "Ο " + bondLabel(order) + " αρχίζει" : "Οι " + bondPlural(order) + " αρχίζουν"), lower, bonds);
        return true;
      };
      const addBondType = (text, order, shownPositions) => {
        const bonds = parentBondsByOrder(order);
        if (!bonds.length && order > 1) return false;
        const values = bondLocants(path, bonds);
        const suffix = normalized(text);
        const stem = ["", "αν", "εν", "ιν"][order];
        const marker = order > 1 ? multiplicativePrefix(bonds.length) : "";
        if (marker === undefined || !new RegExp("^" + marker + stem + "ο?$").test(suffix)) return false;
        const detail = order === 1 ? (bonds.length ? "Απλοί δεσμοί μεταξύ ατόμων C της κύριας αλυσίδας." :
          "Η κύρια αλυσίδα έχει ένα άτομο C και είναι κορεσμένη.") :
          (bonds.length === 1 ? (order === 2 ? "Διπλός δεσμός" : "Τριπλός δεσμός") :
            (order === 2 ? "Διπλοί δεσμοί" : "Τριπλοί δεσμοί")) + " μεταξύ ατόμων C." +
          (shownPositions ? "" : omittedPositions(values));
        const stemText = addMultiplier(text, marker, order === 2 ? "διπλούς δεσμούς" : "τριπλούς δεσμούς", bonds.length, [], bonds);
        add(stemText, "bond-type", detail, order === 1 && !bonds.length ? path : [], bonds);
        return true;
      };
      if (beforeRoot && !(firstOrder === 1 ? addGroupPositions(beforeRoot) : addBondPositions(beforeRoot, firstOrder))) return null;
      const parentSize = spelledCarbonCount(path.length);
      add(parts[5], "parent", parentSize.charAt(0).toLocaleUpperCase("el") + parentSize.slice(1) + " στην κύρια αλυσίδα.", path, []);
      if (!addBondType(parts[6], firstOrder, beforeRoot)) return null;
      if (parts[7] && !(bothKinds ? addBondPositions(parts[7], 3) : addGroupPositions(parts[7]))) return null;
      if (bothKinds && !addBondType(parts[8], 3, parts[7])) return null;
      if (groups) {
        const [inlinePosition] = parts[9].match(/^-\d+(?:,\d+)*-/u) || [];
        if (inlinePosition && !addGroupPositions(inlinePosition)) return null;
        const ending = inlinePosition ? parts[9].slice(inlinePosition.length) : parts[9];
        const endingPattern = { alcohol: "ολη", aldehyde: "αλη", ketone: "ονη", carboxylicAcid: "ικο οξυ" }[features.series];
        const marker = multiplicativePrefix(groupIds.length);
        if (marker === undefined || normalized(ending) !== marker + endingPattern || !groupBonds.length) return null;
        const showsGroupPositions = inlinePosition || parts[7] && !bothKinds || beforeRoot && firstOrder === 1;
        const equivalence = equivalentHydrogens ? " Τα δύο άτομα H είναι ισοδύναμα. Καθένα μπορεί να είναι το H της –CHO." : "";
        const groupAtoms = fragments.flat();
        const endingText = addMultiplier(ending, marker, groups.plural, groupIds.length, groupAtoms, groupBonds);
        const characteristicGroup = groupIds.length === 1 ? groups.forPhrase : "τις " + groups.plural;
        add(endingText, "group-ending", "Δηλώνει " + characteristicGroup + "." +
          (showsGroupPositions ? "" : omittedPositions(groupLocants)) + equivalence, groupAtoms, groupBonds);
      } else {
        if (!features.hydrocarbon || normalized(parts[9]) !== "ιο") return null;
        add(parts[9], "ending", "Τελική κατάληξη του υδρογονάνθρακα. Το προηγούμενο συνθετικό δηλώνει το είδος των δεσμών.", [], []);
      }
      return targets.map(target => target.text).join("").normalize("NFC") === entry.name ? { path, targets } : null;
    }

    function nameLinkage(entry, analysis, path, features, comparison) {
      if (!analysis || !features) return null;
      const submitted = linkedName(entry, analysis, path, features);
      const preferred = comparison?.reversed || entry.numberedChains.find(route => sameSet(path, route));
      const alternate = preferred && linkedName(entry, analysis, preferred, features);
      const accepted = submitted || alternate ? null : entry.numberedChains[0];
      return { submitted, alternate: alternate || (accepted ? linkedName(entry, analysis, accepted, features) : null) };
    }

    function explain(entry, analysis, roundState, diagnosis) {
      const { criteria, notice, selection } = diagnosis;
      const [chain, sequence, direction] = criteria;
      if (notice) return { criteria, notice, sections: [] };
      const path = selection?.path || roundState.path;
      const verifiedAnalysis = analysis?.moleculeId === entry.moleculeId &&
        analysis.name?.normalize("NFC") === entry.name ? analysis : null;
      const features = verifiedFeatures(entry, verifiedAnalysis);
      const enrichedChain = chainLanguage(chain, sequence, entry, path, features, verifiedAnalysis);
      const enrichedDirection = directionLanguage(direction, sequence, entry, verifiedAnalysis, path, features);
      const enrichedSequence = sequenceLanguage(sequence, chain, path);
      const sections = [["Κύρια αλυσίδα", enrichedChain.detail, enrichedChain.detailLines],
        ["Συνέχεια αρίθμησης", enrichedSequence.detail],
        ["Φορά αρίθμησης", enrichedDirection.row.detail, enrichedDirection.row.detailLines]];
      const linkage = nameLinkage(entry, verifiedAnalysis, path, features, enrichedDirection.comparison);
      const name = linkage?.submitted?.targets;
      if (name?.length) sections.push(["Πώς προκύπτει το όνομα", "", name]);
      const actions = [enrichedChain.action, enrichedSequence.action, enrichedDirection.row.action].filter(Boolean);
      if (actions.length) sections.push(["Τι να δοκιμάσεις", actions.join(" ")]);
      return { criteria: [enrichedChain, enrichedSequence, enrichedDirection.row], sections,
        sharedCause: chain.evidence.canFillGaps === true, comparison: enrichedDirection.comparison,
        directionDetails: enrichedDirection.details,
        nameLinkage: linkage };
    }

    return Object.freeze({ explain });
  })();
  global.NameleculeGPSFeedbackEvidence = feedbackEvidence;

  const engine = () => global.NameleculeMolecularGPSEngine;
  const clone = value => JSON.parse(JSON.stringify(value));
  const validSeed = value => typeof value === "string" && /^[0-9]{1,20}$/.test(value);
  const moduleURL = global.document?.currentScript?.src || null;
  const formLabels = { expanded: "Ανεπτυγμένος", condensed: "Συνεπτυγμένος", skeletal: "Σκελετικός", chn: "Σκελετικός CHₙ", threeD: "3D" };
  const additionalForms = ["condensed", "skeletal", "chn", "threeD"];
  const drawingForm = svg => svg.dataset.gpsRepresentation || "expanded";
  const skeletalForm = svg => ["skeletal", "chn"].includes(drawingForm(svg));
  const fixedFrameFont = svg => Number(svg.dataset.gpsFixedFontSize || svg.dataset.gpsCondensedFontSize);
  const singletonConvention = "Σκελετική σύμβαση για μεμονωμένο άτομο C";
  let representations;
  function representationModule() {
    return representations ??= import(new URL("./namelecule-molecular-gps-representations.mjs?v=80c2020cc5a48c8dd004dd0a15092ab992bc4d4d621995424cb8eb1f36a22614", moduleURL).href);
  }
  function assert(ok, message) { if (!ok) throw new Error(message); }
  function node(tag, className, text) {
    const value = global.document.createElement(tag);
    if (className) value.className = className;
    if (text !== undefined) value.textContent = text;
    return value;
  }
  const chemicalToken = /(–C\(=O\)–O–|–C\(=O\)–|–COOH|–CHO|–NH₂|–OH|–O–)/u;
  function setChemicalText(element, text) {
    element.replaceChildren(...text.split(chemicalToken).filter(Boolean).map(part => {
      if (!chemicalToken.test(part)) return part;
      const symbol = node("span", "nl-gps-chemical-token", part);
      // Η αδιάσπαστη μονάδα διατηρείται και χωρίς το φύλλο ανατροφοδότησης.
      symbol.style.whiteSpace = "nowrap";
      symbol.style.overflowWrap = "normal";
      symbol.style.wordBreak = "normal";
      return symbol;
    }));
    return element;
  }

  function nameGroups(targets) {
    // A substituted prefix comprises its locants, multiplier and branch.
    // The parent and its locants, bond stems and ending stay together.
    const groups = [];
    for (const [index,target] of targets.entries()) {
      if (!groups.length || target.kind === "branch-locants" || targets[index-1]?.kind === "branch") groups.push([]);
      groups.at(-1).push({ target,index });
    }
    return groups;
  }
  function renderChemicalName(container, text, targets, renderPart) {
    const vetted = targets?.map(target=>target.text).join("").normalize("NFC") === text;
    const groups = vetted ? nameGroups(targets) : [[{ target:{text},index:0 }]];
    container.replaceChildren(...groups.map(parts => {
      const group = node("span", "nl-gps-name-group");
      group.append(...parts.map(({target,index}) => renderPart ? renderPart(target,index) : target.text));
      return group;
    }));
    container.toggleAttribute("data-gps-dense-name", Boolean(vetted && targets.length >= 13));
  }
  function fitChemicalName(container) {
    if (!container?.clientWidth) return;
    const groups = [...container.querySelectorAll(":scope > .nl-gps-name-group")];
    container.removeAttribute("data-gps-break-name");
    const tooWide = groups.some(group=>group.getBoundingClientRect().width > container.clientWidth+.5);
    container.toggleAttribute("data-gps-break-name", tooWide);
    container.removeAttribute("data-gps-unfitted-name");
    const notice = container.nextElementSibling;
    if (notice?.classList.contains("nl-gps-name-fit-status")) notice.hidden = true;
  }
  function nameFitNotice() {
    const notice = node("p", "nl-gps-name-fit-status", "Η αναδίπλωση αυτής της ονομασίας χρειάζεται επαλήθευση.");
    notice.id = nextReviewDrawingId();
    notice.hidden = true;
    notice.setAttribute("role", "status");
    return notice;
  }
  function fitReviewName(heading) {
    const title = heading?.querySelector(".nl-gps-review-name");
    if (!title || !heading.clientWidth) return;
    heading.removeAttribute("data-gps-name-row");
    title.removeAttribute("data-gps-break-name");
    const groups = [...title.children].map(group => group.getBoundingClientRect());
    const wrapped = groups.some(group => group.top > groups[0].top + 0.5);
    const titleWidth = groups.reduce((total,group) => total + group.width, 0);
    heading.toggleAttribute("data-gps-name-row", wrapped || titleWidth > title.clientWidth + .5 ||
      heading.scrollWidth > heading.clientWidth + 1);
    fitChemicalName(title);
  }

  function revealSubmission(feedback, action, notice) {
    const doc = feedback.ownerDocument;
    const scrollers = [];
    let top = 0, bottom = global.innerHeight;
    for (let frame = feedback.parentElement; frame && frame !== doc.documentElement; frame = frame.parentElement) {
      if (frame === doc.scrollingElement) continue;
      const overflow = global.getComputedStyle(frame).overflowY;
      if (!["auto", "scroll", "overlay", "hidden", "clip"].includes(overflow)) continue;
      if (["auto", "scroll", "overlay"].includes(overflow) && frame.scrollHeight > frame.clientHeight + 1) {
        scrollers.push(frame);
      }
      const border = frame.getBoundingClientRect().top + frame.clientTop;
      top = Math.max(top, border);
      bottom = Math.min(bottom, border + frame.clientHeight);
    }
    const tolerance = 1;
    const available = bottom - top + tolerance;
    if (available <= 0) return;
    const bounds = feedback.getBoundingClientRect();
    const actionBottom = action?.getBoundingClientRect().bottom;
    const announcement = notice?.getBoundingClientRect();
    const first = announcement?.top ?? bounds.top;
    const target = actionBottom && actionBottom - first <= available ? { top: first, bottom: actionBottom } :
      bounds.bottom - first <= available ? { top: first, bottom: bounds.bottom } :
      announcement || (bounds.height <= available ? bounds : feedback.firstElementChild.getBoundingClientRect());
    let delta = target.top < top - tolerance ? Math.floor(target.top - top) :
      target.bottom > bottom + tolerance ? Math.ceil(target.bottom - bottom) : 0;
    for (const scroller of scrollers) {
      if (!delta) return;
      const before = scroller.scrollTop;
      scroller.scrollBy({ top: delta, behavior: "instant" });
      delta -= scroller.scrollTop - before;
    }
    if (delta && !scrollers.length) global.scrollBy({ top: delta, behavior: "instant" });
  }

  function button(text, className, action) {
    const value = node("button", className, text); value.type = "button";
    value.addEventListener("click", action); return value;
  }
  let nextCaptionId = 0;
  function describeDrawing(drawing, caption) {
    caption.id ||= "nl-gps-drawing-caption-" + ++nextCaptionId;
    drawing.setAttribute("aria-describedby", caption.id);
  }
  function learningSignature() {
    const wrapper = node("div", "nl-gps-learning-signature");
    const title = node("p");
    title.append(node("strong", "", "Στο Namelecule δεν υπάρχει χαμένος."));
    const message = node("p");
    message.append(node("em", "", "Μαθαίνεις και όταν κερδίζεις και όταν χάνεις στο παιχνίδι."));
    wrapper.append(title, message);
    return wrapper;
  }
  function freshSeed(previous) {
    const provider = global.NameleculeGeneratedRepairCheckpoint;
    assert(provider && typeof provider.freshSeed === "function", "Δεν είναι διαθέσιμος ο δημιουργός προσπάθειας.");
    return provider.freshSeed(previous || null);
  }
  function blank() { return { path: [], attempts: 0, submitted: false, solved: false }; }
  function restore(recipe, raw, input, practice, mixed = null, poolRevision = null) {
    engine().validateRecipe(recipe);
    const seed = raw && raw.version === VERSION && validSeed(raw.seed) ? raw.seed : null;
    const state = { version: VERSION, seed, currentRound: 0, states: [blank(), blank(), blank()], solved: false,
      ...(poolRevision !== null ? { poolRevision } : {}) };
    if (!seed) return state;
    const set = input ? engine().getSet(recipe, seed, input, practice, mixed, poolRevision) : null;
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
  function getSet(recipe, seed, input, practice, mixed = null, poolRevision = null) {
    const cache = cacheFor(practice), key = JSON.stringify([recipe, seed, input.catalog.revision, practice === true, mixed, poolRevision]);
    if (!cache.has(key)) {
      if (cache.size >= (practice ? 3 : 48)) cache.delete(cache.keys().next().value);
      cache.set(key, engine().getSet(recipe, seed, input, practice, mixed, poolRevision));
    }
    return cache.get(key);
  }
  function snapshot(entry, raw) { return engine().snapshot(entry, raw); }
  const pendingWrites = new Map();

  function createPresentationChannel() {
    const listeners = new Set();
    return Object.freeze({
      subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
      publish(frame) { for (const listener of [...listeners]) listener(frame); }
    });
  }

  function mount(host, options, practice) {
    const recipe = options.round, input = options.input;
    const viewport = options.viewport === true ? global.NameleculeGameViewport : null;
    assert(engine() && input, "Το GPS δεν είναι έτοιμο.");
    engine().validateRecipe(recipe);
    const mixed = options.mixed || null;
    const poolRevision = options.poolRevision ?? null;
    let state = restore(recipe, options.initialState, input, practice, mixed, poolRevision);
    if (!state.seed) state.seed = freshSeed(null);
    const set = getSet(recipe, state.seed, input, practice, mixed, poolRevision);
    const writeKey = JSON.stringify([recipe.catalogRevision, recipe.setId, recipe.level, state.seed, practice, mixed, poolRevision]);
    let committed = JSON.stringify(state);
    const pending = pendingWrites.get(writeKey);
    const retry = pending?.committed === committed ? pending : null;
    if (retry) state = restore(recipe, retry.state, input, practice, mixed, poolRevision);
    else pendingWrites.delete(writeKey);
    let reviewIndex = null, reviewAttempt = null;
    let destroyed = false, loadingToken = 0, loadedId = null, loadedSVG = null, loading = false;
    const alternateDrawings = new Map(), chosenForms = new Map();
    const threeDSurfaces = new WeakMap();
    const zoomControllers = new WeakMap();
    const numberLayouts = new WeakMap();
    const presentation = createPresentationChannel();
    let roundDeck = null;
    const referenceStrokes = new WeakMap();
    const expandedVisuals = new WeakMap();
    let activeDrawing = null, activeReview = null, releaseReview = null;

    function drawingKey(entry) {
      return entry.moleculeId + ":" + entry.sourceSHA256;
    }

    function alternateDrawing(entry) {
      const key = drawingKey(entry);
      if (!alternateDrawings.has(key)) {
        const drawing = { entry, pending: new Set(), failed: new Set() };
        drawing.ready = Promise.all(additionalForms.map(form => loadAlternative(drawing, form)));
        alternateDrawings.set(key, drawing);
      }
      return alternateDrawings.get(key);
    }

    async function loadAlternative(drawing, form) {
      drawing.pending.add(form);
      drawing.failed.delete(form);
      try {
        const adapter = await representationModule();
        drawing[form] = await adapter[form + "Drawing"](drawing.entry);
      } catch {
        drawing[form] = null;
        drawing.failed.add(form);
      } finally {
        drawing.pending.delete(form);
        if (!destroyed && activeDrawing?.alternate === drawing && host.isConnected) syncRepresentation();
      }
    }

    function representationPicker(slot = 0, review = false) {
      const picker = node("div", "nl-gps-representation");
      picker.setAttribute("role", "group");
      picker.setAttribute("aria-label", "Συντακτικός τύπος");
      const compact = node("select", "nl-gps-representation-select");
      compact.setAttribute("aria-label", "Αναπαράσταση του μορίου");
      picker.dataset.gpsPickerSlot = slot;
      if (review) picker.dataset.gpsSingleReviewPicker = "";
      function selectForm(form) {
        if (picker.isConnected) activeDrawing?.select(Number(picker.dataset.gpsPickerSlot),form,picker);
      }
      for (const [form, label] of Object.entries(formLabels)) {
        const control = button(label, "", () => selectForm(form));
        control.dataset.form = form;
        if (form === "chn") control.setAttribute("aria-label", "Σκελετικός με σύμβολα CHₙ");
        control.disabled = true;
        control.setAttribute("aria-pressed", String(form === "expanded"));
        picker.append(control);
        const item = node("option", "", longFormLabel(form));
        item.value = form;
        compact.append(item);
      }
      compact.addEventListener("change", () => selectForm(compact.value));
      picker.append(compact);
      return picker;
    }

    function longFormLabel(form) {
      if (form === "chn") return "Σκελετικός CHₙ";
      if (form === "threeD") return "Τρισδιάστατος (3D)";
      return formLabels[form] + " τύπος";
    }

    function syncRepresentation() {
      if (!activeDrawing) return;
      const { alternate, panes, requests } = activeDrawing;
      activeDrawing.syncControls();
      for (const picker of host.querySelectorAll("[data-gps-picker-slot]")) {
        const slot = Number(picker.dataset.gpsPickerSlot);
        const form = panes[slot]?.form ?? "";
        const pending = requests.get(slot)?.form;
        picker.setAttribute("aria-busy", String(Boolean(pending)));
        for (const control of picker.querySelectorAll("button[data-form]")) {
          const id = control.dataset.form;
          const inUse = panes.some((pane,index) => index !== slot && pane.form === id) ||
            [...requests.entries()].some(([index, request]) => index !== slot && request.form === id);
          control.disabled = inUse || (id !== "expanded" && !alternate[id] &&
            (id !== "threeD" || !alternate.failed.has(id)));
          control.setAttribute("aria-pressed", String(id === form));
          const option = picker.querySelector('option[value="' + id + '"]');
          option.disabled = control.disabled;
          option.textContent = id === pending ? longFormLabel(id)+" — φόρτωση…" : longFormLabel(id);
          if (inUse) control.title = "Εμφανίζεται ήδη στην άλλη όψη";
          else if (alternate.pending.has(id)) control.title = "Ο τύπος φορτώνεται";
          else if (id === "threeD" && alternate.failed.has(id)) control.title = "Επανάληψη φόρτωσης 3D";
          else control.removeAttribute("title");
        }
        picker.querySelector("select").value = pending || form;
      }
    }

    function stopNumberLayout(area) {
      numberLayouts.get(area)?.();
      numberLayouts.delete(area);
      stopDrawingZoom(area);
    }

    function modelReady(view, signal) {
      return new Promise(resolve => {
        const target = view.element;
        function finish(value) {
          observer.disconnect();
          clearTimeout(timer);
          signal.removeEventListener("abort",cancel);
          resolve(value);
        }
        const cancel = () => finish(false);
        function settled() {
          if (view.ready() || target.dataset.gpsModelState === "unavailable") finish(view.ready());
        }
        const observer = new global.MutationObserver(settled);
        const timer = global.setTimeout(cancel,15500);
        observer.observe(target,{attributes:true,attributeFilter:["data-gps-model-state"]});
        signal.addEventListener("abort",cancel,{once:true});
        if (signal.aborted) cancel();
        else settled();
      });
    }

    function initialPairSize(items, visible) {
      let timer, cancelled = false;
      const limit = global.performance.now() + 17000;
      let previous = "", unchanged = 0;
      function measure() {
        if (cancelled || global.performance.now() > limit) return;
        if (visible()) {
          const controls = items.map(({ area, model }) => model?.view || model || zoomControllers.get(area));
          const measured = controls.map(control=>control?.opticalSize());
          if (measured.every(value => value && value.span > 0)) {
            const signature = measured.map(value=>[value.span,value.maximum].map(n=>n.toFixed(2)).join("/")).join(":");
            unchanged = signature === previous ? unchanged + 1 : 0;
            if (unchanged >= 3) {
              // One linear screen-space measure for all projections. The
              // individual fit limits also reserve locants and toolbars.
              if (measured.some(value=>value.personal)) return;
              const sizes = measured.map(value=>value.span);
              const target = items.some(item=>item.model) ?
                Math.min(Math.max(...sizes),...measured.map(value=>value.maximum)) : Math.min(...sizes);
              controls.forEach(control=>control.seedOpticalSize(target));
              return;
            }
            previous = signature;
          }
        }
        timer = global.setTimeout(measure,40);
      }
      timer = global.setTimeout(measure,0);
      return () => { cancelled = true; global.clearTimeout(timer); };
    }

    function createDeck(entry, identity) {
      const key = drawingKey(entry), panes = [], requests = new Map(), zoom = new Map(), initialZoom = new Map();
      let stopInitialSize;
      const savedCameras = new Map();
      const deck = node("div","nl-gps-views");
      const add = node("select","nl-gps-add-view nl-gps-view-control");
      add.setAttribute("aria-label","Προσθήκη δεύτερης όψης");
      const newLabel = node("option","","Προσθήκη δεύτερης όψης");
      newLabel.value = "";
      add.append(newLabel);
      for (const form of Object.keys(formLabels)) {
        const option = node("option","",longFormLabel(form));
        option.value = form;
        add.append(option);
      }
      const announce = node("span","nl-gps-view-status");
      announce.setAttribute("role","status");
      const paneFocus = new Map();
      let frame, alternate, headingPicker, focused = null;
      const focusCameras = new Map();

      function seedDeck() {
        stopInitialSize?.();
        if (panes.length !== 2) return;
        const pair = panes.slice();
        stopInitialSize = initialPairSize(pair,()=>api.current && !focused &&
          !deck.hasAttribute("data-gps-reviewing") &&
          panes.length === pair.length && pair.every((item,i)=>item===panes[i]));
      }

      function focusPane(pane) {
        if (pane) stopInitialSize?.();
        if (!focused && pane) {
          for (const {model} of panes) {
            const camera = model?.view.camera();
            if (camera) focusCameras.set(model.view,camera);
          }
        }
        focused = pane;
        syncControls();
        if (!pane) {
          for (const {model} of panes) {
            const camera = model && focusCameras.get(model.view);
            if (camera) model.view.rememberCamera(camera);
          }
          focusCameras.clear();
        }
      }

      function publishFrame(next) {
        frame = next;
        presentation.publish(next);
      }
      function closeRequest(slot) {
        requests.get(slot)?.cancel();
        requests.delete(slot);
      }
      function createPane(form) {
        const section = node("section","nl-gps-view");
        const actions = node("div","nl-gps-view-header");
        const picker = representationPicker();
        const focus = button("Εστίαση","nl-quiz-button secondary nl-gps-view-focus",() => {
          focusPane(focused === pane ? null : pane);
        });
        const remove = button("Αφαίρεση όψης","nl-quiz-button secondary nl-gps-remove-view",() => removePane(pane));
        actions.append(picker,focus,remove);
        const viewport = node("div","nl-gps-view-viewport");
        const area = node("div","nl-gps-svg-host nl-game-stimulus-formula");
        area.setAttribute("role","group");
        viewport.append(area);
        const convention = node("p","nl-gps-skeletal-convention",singletonConvention);
        convention.hidden = true;
        section.append(actions,viewport,convention);
        const pane = { section,viewport,area,form,picker,focus,remove,convention, model:null, index:0, release:null };
        return pane;
      }
      function remember(pane) {
        if (!pane.model) return;
        const camera = pane.model.view.camera();
        if (camera) savedCameras.set(pane.form,camera);
      }
      function releaseDrawing(pane) {
        stopNumberLayout(pane.area);
        remember(pane);
        pane.model?.view.destroy();
        pane.model = null;
      }
      function mountPaneModel(pane, drawing) {
        const mount = {};
        const view = mount.view = mountModel(drawing,entry,id => {
          if (pane.model === mount && pane.area.firstElementChild === view.element &&
              activeDrawing === api && !frame?.locked && view.ready()) chooseAtom(entry,id,pane);
        },() => { if (pane.model === mount) layout?.refresh(); });
        view.rememberCamera(savedCameras.get("threeD"));
        return mount;
      }
      function viewFrame(pane, next) {
        const form = pane.form;
        pane.section.dataset.gpsViewForm = form;
        pane.section.setAttribute("aria-label",longFormLabel(form));
        pane.picker.querySelector("select").setAttribute("aria-label","Αλλαγή αναπαράστασης · "+longFormLabel(form));
        pane.remove.setAttribute("aria-label","Αφαίρεση όψης · "+longFormLabel(form));
        if (form === "threeD") {
          pane.convention.hidden = true;
          pane.area.removeAttribute("aria-describedby");
          pane.area.setAttribute("aria-label","Τρισδιάστατη μοριακή αναπαράσταση");
          pane.model ??= mountPaneModel(pane,alternate.threeD);
          const { view } = pane.model;
          threeDSurfaces.get(view.element).state = next;
          view.update(next);
          if (pane.area.firstElementChild !== view.element) pane.area.replaceChildren(view.element);
          view.start();
          if (paneFocus.has(pane)) view.focusCarbon(paneFocus.get(pane));
        } else {
          const source = form === "expanded" ? loadedSVG : alternate[form].svg;
          const notices = [];
          if (source.hasAttribute("data-gps-skeletal-singleton")) notices.push(singletonConvention);
          if (source.hasAttribute("data-gps-reference-deviation")) {
            notices.push("Διατηρείται η αρχική φορά του σχεδίου για να διαφυλαχθεί η γεωμετρία του.");
          }
          if (source.hasAttribute("data-namelecule-geometry-fallback")) notices.push("Εμφανίζεται ο αρχικός ανεπτυγμένος τύπος.");
          pane.convention.textContent = notices.join(" ");
          pane.convention.hidden = !notices.length;
          if (pane.convention.hidden) pane.area.removeAttribute("aria-describedby");
          else describeDrawing(pane.area,pane.convention);
          const root = updateSVG(pane.area,entry,next,next.locked,source,zoom,(id,from) => {
            if (activeDrawing === api && pane.area.firstElementChild === from && pane.form === form && !frame.locked)
              chooseAtom(entry,id,pane);
          },initialZoom);
          if (paneFocus.has(pane)) root.querySelector('[data-gps-atom="'+paneFocus.get(pane)+'"]')?.focus({preventScroll:true});
        }
        paneFocus.delete(pane);
      }
      function appendPane(pane) {
        panes.push(pane);
        deck.append(pane.section);
        pane.release = presentation.subscribe(next => viewFrame(pane,next));
      }
      function removePane(pane) {
        if (panes.length < 2) return;
        stopInitialSize?.();
        for (const slot of [...requests.keys()]) closeRequest(slot);
        const leaveFocus = !!focused;
        panes.splice(panes.indexOf(pane),1);
        if (leaveFocus) focusPane(null);
        pane.release();
        releaseDrawing(pane);
        pane.section.remove();
        rememberForms();
        syncRepresentation();
        layout?.refresh();
        add.focus({preventScroll:true});
      }
      function rememberForms() {
        chosenForms.set(key,panes.map(({form}) => form));
      }
      function syncControls() {
        const paired = panes.length === 2;
        deck.toggleAttribute("data-gps-paired",paired);
        if (headingPicker) headingPicker.hidden = paired;
        add.hidden = paired;
        add.value = "";
        add.setAttribute("aria-busy",String(requests.has(panes.length)));
        newLabel.textContent = requests.has(panes.length) ? "Φόρτωση δεύτερης όψης…" : "Προσθήκη δεύτερης όψης";
        for (const option of add.options) {
          option.disabled = option.value !== "" && (panes.some(pane => pane.form === option.value) ||
            requests.get(0)?.form === option.value ||
            (option.value !== "expanded" && !alternate[option.value] &&
              (option.value !== "threeD" || !alternate.failed.has("threeD"))));
        }
        for (const [index,pane] of panes.entries()) {
          pane.index = index;
          pane.picker.dataset.gpsPickerSlot = index;
          pane.section.toggleAttribute("data-gps-view-focused",focused === pane);
          pane.focus.textContent = focused === pane ? "Επαναφορά διάταξης" : "Εστίαση";
          pane.focus.setAttribute("aria-pressed",String(focused === pane));
          pane.picker.hidden = !paired;
          pane.focus.hidden = !paired;
          pane.remove.hidden = !paired;
        }
      }
      async function select(slot, form, initiator) {
        if (!Object.hasOwn(formLabels,form) || slot > panes.length || slot > 1 || !api.current ||
            panes.some((pane,index) => pane.form === form && index !== slot) ||
            [...requests].some(([index,request]) => index !== slot && request.form === form)) {
          syncRepresentation();
          return;
        }
        closeRequest(slot);
        const pane = panes[slot] || createPane(form);
        if (pane === panes[slot] && pane.form === form) {
          syncRepresentation();
          return;
        }
        let shadow, mount;
        const controller = new AbortController();
        const cancel = () => {
          controller.abort();
          mount?.view.destroy();
          shadow?.remove();
        };
        const intent = { form,cancel };
        requests.set(slot,intent);
        announce.textContent = "";
        syncRepresentation();
        const valid = () => api.current && requests.get(slot) === intent && (!panes[slot] || panes[slot] === pane);
        try {
          if (form === "threeD" && alternate.failed.has(form)) await loadAlternative(alternate,form);
          if (!valid()) return;
          if (form !== "expanded" && !alternate[form]) throw new Error("Unverified drawing");
          if (form === "threeD") {
            shadow = node("div","nl-gps-view-staging");
            shadow.inert = true;
            shadow.setAttribute("aria-hidden","true");
            panes[slot === panes.length ? 0 : slot].viewport.append(shadow);
            mount = mountPaneModel(pane,alternate.threeD);
            mount.view.update({...frame,locked:true});
            shadow.append(mount.view.element);
            mount.view.start();
            if (!await modelReady(mount.view,controller.signal)) throw new Error("Unverified JSmol");
            if (!valid()) return;
          }
          releaseDrawing(pane);
          pane.form = form;
          pane.model = mount ?? null;
          mount = null;
          if (!panes.includes(pane)) appendPane(pane);
          requests.delete(slot);
          rememberForms();
          syncRepresentation();
          viewFrame(pane,frame);
          shadow?.remove();
          seedDeck();
          activeReview?.(panes[0].area.firstElementChild,true);
          announce.textContent = "Εμφανίζεται "+longFormLabel(form)+".";
          layout?.refresh();
          if (!initiator?.closest("[data-gps-single-review-picker]") && initiator?.contains(global.document.activeElement) &&
              panes.length === 2) pane.picker.querySelector("select").focus({preventScroll:true});
          if (initiator === add) pane.picker.querySelector("select").focus({preventScroll:true});
        } catch {
          cancel();
          if (valid()) announce.textContent = "Η αναπαράσταση δεν φορτώθηκε. Δοκίμασε ξανά.";
        } finally {
          if (valid()) {
            requests.delete(slot);
            syncRepresentation();
          }
        }
      }
      add.addEventListener("change",() => select(panes.length,add.value,add));
      deck.addEventListener("keydown",event => {
        if (event.key !== "Escape" || !focused) return;
        event.preventDefault();
        event.stopPropagation();
        const pane = focused;
        focusPane(null);
        pane.focus.focus({preventScroll:true});
      });
      const api = {
        identity,key,deck,add,announce,panes,requests,
        get alternate() { return alternate; },
        get current() { return !destroyed && roundDeck === api && deck.isConnected; },
        stage(picker) { headingPicker = picker; },
        connect(drawings,next) {
          alternate = drawings;
          const firstConnection = !panes.length;
          if (firstConnection) {
            const saved = chosenForms.get(key) || ["expanded"];
            const primary = saved[0] === "expanded" || alternate[saved[0]] ? saved[0] : "expanded";
            appendPane(createPane(primary));
            if (saved[1] && saved[1] !== primary && (saved[1] === "expanded" || alternate[saved[1]])) {
              appendPane(createPane(saved[1]));
            }
          }
          syncRepresentation();
          publishFrame(next);
          if (firstConnection) seedDeck();
        },
        syncControls,select,
        focusAtom(pane,id) { paneFocus.set(pane,id); },
        destroy() {
          stopInitialSize?.();
          for (const slot of requests.keys()) closeRequest(slot);
          for (const pane of panes) { pane.release(); releaseDrawing(pane); }
          focusCameras.clear();
        }
      };
      return api;
    }
    let savePending = Boolean(retry), retrySave = retry?.kind || null;
    host.classList.add("nl-gps-host");
    const redesigned = global.getComputedStyle(host).getPropertyValue("--nl-gps-scientific-layout").trim() === "1";
    const layout = viewport?.mount(host, { kind: "gps", document: false, inlineActions: true,
      preferred: redesigned ? undefined : preferredSize });
    const roundBody = redesigned ? node("div", "nl-gps-round-body") : null;
    if (redesigned) {
      host.classList.add("nl-gps-scientific-round");
      const heading = node("div", "nl-gps-round-heading");
      heading.append(gameIdentity(), learningSignature());
      host.replaceChildren(heading, roundBody);
    }
    function gameIdentity() {
      const identity = node("div", "nl-game-identity nl-gps-identity");
      const logo = node("img", "nl-game-logo nl-gps-logo");
      logo.src = new URL("../games/assets/molecular-gps/molecular-gps-logo.png", moduleURL || global.document.baseURI).href;
      logo.alt = "";
      logo.setAttribute("aria-hidden", "true");
      const title = node("h1", "nl-game-title nl-gps-title", "Μοριακό GPS");
      title.tabIndex = -1;
      identity.append(logo, title);
      return identity;
    }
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
      state = restore(recipe, state, input, practice, mixed, poolRevision);
      if (destroyed) return false;
      savePending = typeof options.onStateChange === "function" && options.onStateChange(clone(state)) === false;
      if (!savePending) {
        committed = JSON.stringify(state);
        pendingWrites.delete(writeKey);
      }
      return !savePending;
    }
    function submitProgress() {
      const saved = publish();
      retrySave = saved ? null : "submission";
      render(true);
      if (saved && state.solved && typeof options.onSolved === "function") options.onSolved({ kind: "correct" }, clone(state));
    }
    function showError(message) {
      (roundBody || host).replaceChildren(node("p", "nl-quiz-error", message), button("Δοκίμασε ξανά", "nl-quiz-button", () => render()));
      host.removeAttribute("aria-busy"); loading = false;
      layout?.refresh();
    }
    function routeText(path) {
      const value = node("p", "nl-gps-route-status", path.length ? "Διαδρομή: " + path.map((_, index) => index + 1).join(" → ") : "Δεν έχεις επιλέξει ακόμη άτομο C.");
      value.setAttribute("role", "status"); value.setAttribute("aria-live", "polite");
      return value;
    }
    function unavailableFeedback() {
      const box = node("section", "nl-gps-feedback");
      box.setAttribute("role", "status");
      const heading = node("h2", "nl-gps-feedback-title", "Δεν ήταν δυνατό να ελεγχθεί η υποβολή.");
      heading.tabIndex = -1;
      box.append(heading);
      return box;
    }
    function compareNumbering(comparison, inReview = false) {
      const block = node("section", "nl-gps-comparison" + (inReview ? " nl-gps-review-comparison" : ""));
      const table = node("table", "nl-gps-numbering-table");
      const sides = [
        ["Η αρίθμησή σου", "current", comparison.currentStatus],
        ["Από το άλλο άκρο", "opposite", comparison.oppositeStatus]
      ];
      const states = { tie: ["✓", "Ισοβαθμία"], correct: ["✓", "Αποδεκτή τιμή"], incorrect: ["✗", "Μη αποδεκτή τιμή"] };
      const title = comparison.equivalent ? "Ισοδύναμες αποδεκτές αριθμήσεις" : "Σύγκριση αρίθμησης";
      const head = node("thead");
      const headers = node("tr");
      const featureHeader = node("th", "nl-gps-numbering-title", title);
      featureHeader.scope = "col";
      headers.append(featureHeader);
      for (const [label, , status] of sides) {
        const heading = node("th", "nl-gps-numbering-heading", label);
        heading.scope = "col";
        heading.dataset.status = status;
        heading.append(node("span", "nl-gps-comparison-status", status === "correct" ? "Αποδεκτή φορά" : "Μη αποδεκτή φορά"));
        headers.append(heading);
      }
      head.append(headers);
      const body = node("tbody");
      for (const row of comparison.rows) {
        const line = node("tr");
        const feature = setChemicalText(node("th", "nl-gps-comparison-feature"), row.title);
        feature.scope = "row";
        line.append(feature);
        for (const [, side, status] of sides) {
          const state = row.evaluation === "decision" ? status : row.evaluation;
          const [mark, meaning] = states[state];
          const criterion = node("td", "nl-gps-review-comparison-criterion");
          criterion.dataset.evaluation = state;
          const values = node("span", "nl-gps-comparison-locants");
          row[side].forEach((value, index) => {
            if (index > 0) values.append(", ");
            values.append(node("span", index === row.decisiveIndex ? "nl-gps-comparison-decisive" : "", String(value)));
          });
          const symbol = node("span", "nl-gps-comparison-mark", mark);
          symbol.setAttribute("aria-hidden", "true");
          criterion.append(values, " ", symbol, node("span", "nl-gps-comparison-meaning", meaning));
          line.append(criterion);
        }
        body.append(line);
      }
      table.append(head, body);
      table.setAttribute("aria-label", title);
      block.append(table);
      return block;
    }
    function expandedFeedback(details, explanation) {
      for (const [label, text, lines] of explanation.sections) {
        const section = node("section", "nl-gps-explanation-criterion");
        if (lines?.length > 2 && label === "Φορά αρίθμησης") section.classList.add("nl-gps-explanation-direction");
        if (label === "Πώς προκύπτει το όνομα") section.classList.add("nl-gps-explanation-name");
        if (label === "Τι να δοκιμάσεις") section.classList.add("nl-gps-explanation-action");
        section.append(node("h3", "", label));
        if (label === "Πώς προκύπτει το όνομα") {
          for (const { text: part, detail } of lines) {
            const paragraph = node("p");
            paragraph.append(setChemicalText(node("strong"), part), " — ", setChemicalText(node("span"), detail));
            section.append(paragraph);
          }
        } else {
          for (const line of lines || [text]) section.append(setChemicalText(node("p"), line));
        }
        details.append(section);
      }
    }
    function makePassive(svg, entry, description) {
      if (entry.connectivityDiagram) {
        svg.removeAttribute("aria-hidden");
        svg.setAttribute("role", "img");
        const form = formLabels[drawingForm(svg)];
        svg.setAttribute("aria-label", entry.name + " — " + form + " τύπος");
        describeDrawing(svg, description);
      } else svg.setAttribute("aria-hidden", "true");
      svg.classList.remove("nl-gps-interactive");
      for (const item of svg.querySelectorAll("[data-gps-atom], [data-gps-backplate]")) {
        for (const attr of ["data-gps-atom", "aria-label", "aria-pressed", "aria-disabled", "tabindex", "role"]) {
          item.removeAttribute(attr);
        }
      }
    }
    function skeletalMarkStroke(scale) {
      return Math.min(4.6, Math.max(2.8, 2.25 + 1.15 * scale));
    }
    function visibleBondStroke(group) {
      // Preserve the white space between parallel strokes at small scales.
      const segments = group.map(line => {
        const matrix = line.getScreenCTM();
        const point = (x, y) => new global.DOMPoint(x.baseVal.value, y.baseVal.value).matrixTransform(matrix);
        return [point(line.x1, line.y1), point(line.x2, line.y2)];
      });
      const skeletal = skeletalForm(group[0].ownerSVGElement);
      const projected = skeletal ? Math.hypot(group[0].getScreenCTM().a, group[0].getScreenCTM().b) : 1;
      const preferred = skeletal ? skeletalMarkStroke(projected) : 2.45;
      if (segments.length === 1) return preferred;
      const [a, b] = segments[0];
      const dx = b.x - a.x, dy = b.y - a.y;
      const length = Math.hypot(dx, dy);
      if (!length) return preferred;
      const offsets = segments.map(([p, q]) => ((p.y + q.y - 2 * a.y) * dx -
        (p.x + q.x - 2 * a.x) * dy) / (2 * length)).sort((left, right) => left - right);
      const gap = Math.min(...offsets.slice(1).map((current, index) => current - offsets[index]));
      return Math.min(preferred, gap * (skeletal ? 0.68 : 0.72));
    }

    const unavailableNameMark = " Η επισήμανση στο σχέδιο δεν είναι διαθέσιμη.";

    function groupHighlight(target) {
      return target.kind === "branch" || target.kind === "group-ending" ||
        (target.kind === "multiplier" && target.atoms.length > 0);
    }

    function groupCharacters(label, elements, selected) {
      const primary = Number(label.dataset.nameleculeAtom);
      const visible = (label.dataset.gpsVisibleAtoms || String(primary)).split(" ").map(Number);
      const text = label.textContent;
      const tokens = [...text.matchAll(/([A-Z][a-z]?)([0-9]*)/gu)];
      if (tokens.map(match => match[0]).join("") !== text ||
          visible.some(id => !elements.has(id))) throw new Error("Unverified chemical label");
      const counts = new Map();
      for (const token of tokens) counts.set(token[1],(counts.get(token[1]) || 0) + Number(token[2] || 1));
      const active = new Set();
      for (const [symbol,count] of counts) {
        const ids = visible.filter(id => elements.get(id) === symbol);
        const matching = ids.filter(id => selected.has(id));
        if (count !== ids.length) throw new Error("Unverified chemical symbol count");
        if (!matching.length) continue;
        if (matching.length !== ids.length) throw new Error("Ambiguous part of a chemical symbol");
        for (const token of tokens) if (token[1] === symbol) {
          for (let i=0;i<token[0].length;i++) active.add(token.index+i);
        }
      }
      return active;
    }

    function drawGroupBackdrop(svg, selectedLabels) {
      for (const old of svg.querySelectorAll("[data-gps-group-backdrop]")) old.remove();
      const svgMatrix = svg.getScreenCTM();
      const canvas = svg.ownerDocument.createElement("canvas").getContext("2d");
      if (!svgMatrix || !canvas) return;
      const inverse = svgMatrix.inverse();
      const pixel = Math.max(Math.hypot(inverse.a,inverse.b),Math.hypot(inverse.c,inverse.d));
      const ink = [];
      for (const label of svg.querySelectorAll('text[data-namelecule-role="label"], text[data-gps-number]')) {
        const screen = label.getScreenCTM();
        if (!screen) continue;
        const matrix = inverse.multiply(screen);
        const walker = svg.ownerDocument.createTreeWalker(label,global.NodeFilter.SHOW_TEXT);
        let index = 0;
        for (let child=walker.nextNode();child;child=walker.nextNode()) {
          const style = global.getComputedStyle(child.parentElement);
          canvas.font = [style.fontStyle,style.fontWeight,style.fontSize,style.fontFamily].join(" ");
          for (const ch of child.data) {
            if (index >= label.getNumberOfChars()) break;
            const start = label.getStartPositionOfChar(index);
            const glyph = canvas.measureText(ch);
            const x1 = start.x-glyph.actualBoundingBoxLeft, x2 = start.x+glyph.actualBoundingBoxRight;
            const y1 = start.y-glyph.actualBoundingBoxAscent, y2 = start.y+glyph.actualBoundingBoxDescent;
            const corners = [[x1,y1],[x1,y2],[x2,y1],[x2,y2]].map(([x,y])=>new global.DOMPoint(x,y).matrixTransform(matrix));
            if (x2>x1 && y2>y1) ink.push({label,index,left:Math.min(...corners.map(p=>p.x)),right:Math.max(...corners.map(p=>p.x)),
              top:Math.min(...corners.map(p=>p.y)),bottom:Math.max(...corners.map(p=>p.y))});
            index++;
          }
        }
      }
      const targeted = item => selectedLabels.get(item.label)?.has(item.index);
      const obstacles = ink.filter(item=>!targeted(item));
      const overlaps = (a,b) => a.left<b.right && a.right>b.left && a.top<b.bottom && a.bottom>b.top;
      for (const [label,indices] of selectedLabels) {
        const glyphs = ink.filter(item=>item.label===label && indices.has(item.index));
        if (!glyphs.length) continue;
        const parentMatrix = inverse.multiply(label.parentElement.getScreenCTM());
        const parentInverse = parentMatrix.inverse();
        const plate = svg.querySelector('[data-gps-carbon-plate="'+label.dataset.nameleculeAtom+'"]');
        const anchor = plate?.parentElement === label.parentElement ? plate : label;
        const runs = [];
        for (const item of glyphs) {
          const next = runs.at(-1);
          if (next && next.at(-1).index+1 === item.index) next.push(item);
          else runs.push([item]);
        }
        const frame = svg.viewBox.baseVal;
        function add(cells) {
          const core = {left:Math.min(...cells.map(g=>g.left)),right:Math.max(...cells.map(g=>g.right)),
            top:Math.min(...cells.map(g=>g.top)),bottom:Math.max(...cells.map(g=>g.bottom))};
          const crowded = obstacles.filter(item=>overlaps(core,item));
          if (crowded.length && cells.length > 1) {
            cells.forEach(cell=>add([cell]));
            return;
          }
          let box = core;
          for (const margin of [pixel*1.35,pixel*.65,pixel*.25]) {
            const padded = {left:Math.max(frame.x,core.left-margin),right:Math.min(frame.x+frame.width,core.right+margin),
              top:Math.max(frame.y,core.top-margin),bottom:Math.min(frame.y+frame.height,core.bottom+margin)};
            if (!obstacles.some(item=>overlaps(padded,item))) { box = padded; break; }
          }
          // Glyph ink boxes can intersect in tightly drawn labels. Remove the
          // neighbouring ink area from the background only, preserving both labels.
          const visible = crowded.reduce((pieces,obstacle)=>pieces.flatMap(piece=>{
            if (!overlaps(piece,obstacle)) return [piece];
            const top = Math.max(piece.top,obstacle.top), bottom = Math.min(piece.bottom,obstacle.bottom);
            return [
              {...piece,bottom:top}, {...piece,top:bottom},
              {...piece,right:Math.max(piece.left,obstacle.left),top,bottom},
              {...piece,left:Math.min(piece.right,obstacle.right),top,bottom}
            ].filter(part=>part.right>part.left && part.bottom>part.top);
          }),[box]);
          if (!visible.length) throw new Error("A neighbouring glyph completely covers a group glyph");
          const bounds = visible.map(part=>{
            const a = new global.DOMPoint(part.left,part.top).matrixTransform(parentInverse);
            const b = new global.DOMPoint(part.right,part.bottom).matrixTransform(parentInverse);
            return {left:Math.min(a.x,b.x),right:Math.max(a.x,b.x),top:Math.min(a.y,b.y),bottom:Math.max(a.y,b.y)};
          });
          const background = svg.ownerDocument.createElementNS(svg.namespaceURI,crowded.length ? "path" : "rect");
          background.dataset.gpsGroupBackdrop = label.dataset.nameleculeAtom;
          background.dataset.gpsGroupCharacters = cells.map(cell=>cell.index).join(" ");
          background.setAttribute("aria-hidden","true");
          if (crowded.length) {
            background.setAttribute("d",bounds.map(({left,right,top,bottom})=>
              "M "+left+" "+top+" H "+right+" V "+bottom+" H "+left+" Z").join(" "));
          } else {
            const [{left,right,top,bottom}] = bounds;
            for (const [key,value] of Object.entries({x:left,y:top,width:right-left,height:bottom-top,rx:(bottom-top)*.12}))
              background.setAttribute(key,value);
          }
          anchor.before(background);
        }
        for (const run of runs) add(run);
      }
    }

    function nameAnalysis(entry, title, description, nameTargets) {
      let drawings = [], activeName = null, selected, temporary, request = 0;
      let controls = [];
      const painted = new Map();
      const elements = new Map(entry.snapshot.atoms.map(atom=>[atom.id,atom.element]));
      const message = node("span", "nl-gps-name-note-text");
      message.setAttribute("role", "status");
      const spacing = node("span", "nl-gps-name-note-spacing");
      spacing.setAttribute("aria-hidden", "true");
      description.append(spacing, message);
      function eraseMarks() {
        request++;
        message.replaceChildren();
        for (const drawing of drawings) {
          threeDSurfaces.get(drawing)?.view.setMarks();
          for (const line of painted.get(drawing)?.bonds.flat() || []) line.style.removeProperty("--nl-gps-marked-stroke");
          for (const mark of drawing.querySelectorAll("[data-gps-name-mark]")) mark.removeAttribute("data-gps-name-mark");
          for (const rect of drawing.querySelectorAll("[data-gps-group-backdrop]")) rect.remove();
        }
        painted.clear();
      }
      function fitMarks() {
        for (const [drawing,{bonds,group}] of painted) {
          for (const lines of bonds) {
            if (!lines.length || (lines.length === 1 && !skeletalForm(drawing))) continue;
            const stroke = visibleBondStroke(lines);
            if (stroke > 0) for (const line of lines) line.style.setProperty("--nl-gps-marked-stroke",stroke+"px");
          }
          if (group.size && drawing.checkVisibility()) drawGroupBackdrop(drawing,group);
        }
      }
      function revealSelection(svg, includeNote = true) {
        if (global.matchMedia("(min-width: 1000px)").matches) return;
        const body = svg.closest(".nl-gps-review-body");
        const viewport = body.getBoundingClientRect();
        const figure = svg.closest("figure").getBoundingClientRect();
        const note = description.getBoundingClientRect();
        const margin = 4;
        const bottom = includeNote && note.bottom - figure.top <= body.clientHeight - 2 * margin ? note.bottom : figure.bottom;
        if (figure.top < viewport.top + margin) {
          body.scrollBy({top:figure.top-viewport.top-margin,behavior:"instant"});
        } else if (bottom > viewport.bottom - margin) {
          body.scrollBy({top:bottom-viewport.bottom+margin,behavior:"instant"});
        }
      }
      function clearSelection() {
        selected?.control.setAttribute("aria-pressed","false");
        selected = null;
      }
      function clear() {
        if (!selected) return;
        clearSelection();
        if (!temporary) eraseMarks();
      }
      async function projection(svg,target) {
        const model = threeDSurfaces.get(svg);
        if (model) return {model};
        let labels,bonds;
        if (drawingForm(svg) !== "expanded") {
          const adapter = await representationModule();
          const marks = adapter.indexedMarks(svg,target);
          labels = new Set(marks.labels);
          bonds = target.bonds.map(id=>[...marks.strokes].filter(line=>Number(line.dataset.gpsBond)===id));
          if (drawingForm(svg) === "chn" || (drawingForm(svg) === "skeletal" && groupHighlight(target))) {
            for (const vertex of labels) if (vertex.hasAttribute("data-gps-vertex")) {
              const explicit = svg.querySelector('text[data-namelecule-role="label"][data-namelecule-atom="'+
                vertex.dataset.nameleculeAtom+'"]');
              if (explicit) labels.add(explicit);
            }
          }
        } else {
          const bondMap = await engine().loadAnalysisBondMap(entry,svg);
          labels = target.atoms.map(id=>svg.querySelector('text[data-namelecule-role="label"][data-namelecule-atom="'+id+'"]'));
          bonds = target.bonds.map(id=>bondMap.get(id));
          if (labels.some(label=>!label) || bonds.some(lines=>!lines)) throw new Error("Unavailable target");
        }
        const group = new Map();
        if (groupHighlight(target)) {
          const ids = new Set(target.atoms);
          for (const label of labels) if (label.localName === "text") {
            const active = groupCharacters(label,elements,ids);
            if (active.size) group.set(label,active);
          }
        }
        return {labels,bonds,group};
      }
      function markSVG(svg,target,{labels,bonds,group}) {
        for (const label of labels) {
          if (groupHighlight(target)) {
            if (label.hasAttribute("data-gps-vertex") && drawingForm(svg) === "skeletal")
              label.dataset.gpsNameMark = "atom";
            else if (group.get(label)?.size === label.textContent.length)
              label.dataset.gpsNameMark = "atom";
            continue;
          }
          label.dataset.gpsNameMark = "atom";
          const plate = svg.querySelector('rect[data-namelecule-role="backplate"][data-namelecule-atom="'+label.dataset.nameleculeAtom+'"]');
          if (plate) plate.dataset.gpsNameMark = "backplate";
          const carbonPlate = svg.querySelector('[data-gps-carbon-plate="'+label.dataset.nameleculeAtom+'"]');
          if (carbonPlate) carbonPlate.dataset.gpsNameMark = "carbon-plate";
        }
        if (target.kind.endsWith("-locants")) for (const id of target.atoms) {
          const locant = svg.querySelector('[data-gps-number-atom="'+id+'"]');
          if (locant) locant.dataset.gpsNameMark = "locant";
        }
        painted.set(svg,{bonds,group});
        for (const line of bonds.flat()) line.dataset.gpsNameMark = "bond";
      }
      async function paint(reveal = false) {
        eraseMarks();
        const target = temporary ? activeName?.targets[temporary.index] : selected?.target;
        const destination = temporary?.note || message;
        if (!drawings.length || !target) {
          destination.replaceChildren();
          return;
        }
        setChemicalText(destination,target.detail);
        if (!target.atoms.length && !target.bonds.length) return;
        const token = request;
        const visible = drawings.slice();
        if (reveal) revealSelection(visible[0]);
        try {
          const projections = await Promise.all(visible.map(svg=>projection(svg,target)));
          if (token !== request || !title.isConnected) return;
          const applets = [];
          for (const [index,result] of projections.entries()) {
            if (result.model) applets.push(result.model.view.setMarks(target));
            else markSVG(visible[index],target,result);
          }
          fitMarks();
          const outcomes = await Promise.all(applets);
          if (outcomes.some(ok=>!ok)) throw new Error("Unavailable 3D mark");
        } catch (error) {
          if (token !== request || !title.isConnected) return;
          console.warn("GPS name highlight unavailable",entry.moleculeId,target.kind,error);
          eraseMarks();
          setChemicalText(destination,target.detail+unavailableNameMark);
        }
      }
      function select(control,target,reveal = true) {
        if (!drawings.length) return;
        const togglingOff = selected?.control === control;
        clearSelection();
        if (!togglingOff) {
          selected = {control,target};
          control.setAttribute("aria-pressed","true");
        }
        if (!temporary) paint(reveal);
      }
      function preview(index,note) {
        if (temporary?.index === index && temporary?.note === note) return;
        temporary?.note.replaceChildren();
        temporary = index === undefined ? null : {index,note};
        paint();
      }
      function show(svg,name,acceptedFigure,reservedName = name) {
        const surfaces = Array.isArray(svg) ? svg : (svg ? [svg] : []);
        const figures = Array.isArray(acceptedFigure) ? acceptedFigure : (acceptedFigure ? [acceptedFigure] : []);
        const nameChanged = activeName !== name;
        const drawingChanged = nameChanged || drawings.length !== surfaces.length ||
          drawings.some((old,index)=>old!==surfaces[index]);
        if (nameChanged) clearSelection();
        if (drawingChanged) eraseMarks();
        drawings = surfaces;
        activeName = name;
        if (drawingChanged && (temporary || selected)) paint();
        const ids = figures.map(figure=>figure.id ||= nextReviewDrawingId()).join(" ");
        if (!nameChanged && controls.length) {
          if (ids) for (const {control,target} of controls) {
            if (target.atoms.length || target.bonds.length) control.setAttribute("aria-controls",ids);
          }
          return;
        }
        controls = [];
        description.hidden = !reservedName;
        const notes = reservedName?.targets.map(target=>setChemicalText(node("span"),target.detail+unavailableNameMark)) || [];
        spacing.replaceChildren(...notes);
        if (!name) {
          title.removeAttribute("role");
          title.removeAttribute("aria-label");
          renderChemicalName(title,entry.name,nameTargets);
          fitReviewName(title.closest(".nl-gps-review-heading"));
          return;
        }
        title.setAttribute("role","group");
        title.setAttribute("aria-label","Συνθετικά του ονόματος της ένωσης");
        renderChemicalName(title,entry.name,name.targets,target=>{
          const control = button("","nl-gps-name-component",()=>select(control,target));
          control.setAttribute("aria-pressed","false");
          control.dataset.gpsNameKind = target.kind;
          if (ids && (target.atoms.length || target.bonds.length)) control.setAttribute("aria-controls",ids);
          controls.push({control,target});
          return setChemicalText(control,target.text);
        });
        fitReviewName(title.closest(".nl-gps-review-heading"));
      }
      return {show,clear,preview,fitMarks,
        revealAccepted:()=>{if (drawings.length) revealSelection(drawings[0],false);},
        selectedIndex:()=>controls.findIndex(({control})=>control===selected?.control),
        restoreSelection(index) {
          if (controls[index] && !selected) select(controls[index].control,controls[index].target,false);
        }};
    }

    function centeredReviewFrame(drawings, frame) {
      // Anchor both views to the molecule. Keep the union of their locants
      // inside a symmetric frame so opening the second view cannot move it.
      const molecule = drawingMetrics(drawings[0], true)?.bounds;
      if (!molecule) return frame;
      const centerX = (molecule.left + molecule.right) / 2;
      const centerY = (molecule.top + molecule.bottom) / 2;
      const bounds = drawings.map(drawing => drawing.getBBox());
      const margin = 6;
      const halfWidth = Math.max(...bounds.flatMap(box =>
        [centerX - box.x, box.x + box.width - centerX])) + margin;
      const halfHeight = Math.max(...bounds.flatMap(box =>
        [centerY - box.y, box.y + box.height - centerY])) + margin;
      return [centerX - halfWidth, centerY - halfHeight, 2 * halfWidth, 2 * halfHeight];
    }
    function setReviewFrame(svg, frame, matchIntrinsicSize) {
      svg.setAttribute("viewBox", frame.join(" "));
      if (matchIntrinsicSize) {
        const [, , width, height] = frame;
        svg.setAttribute("width", String(width));
        svg.setAttribute("height", String(height));
      }
    }

    function nameTargetsFor(explanation) {
      return (explanation.nameLinkage?.submitted || explanation.nameLinkage?.alternate)?.targets;
    }
    function reviewDrawings(entry, explanation, title = null) {
      const inline = !title;
      const comparison = explanation.comparison;
      const linkage = inline ? null : explanation.nameLinkage;
      const missingChain = explanation.criteria[0]?.status === "incorrect";
      const solution = missingChain ? entry.numberedChains[0] :
        !comparison && !linkage?.submitted ? linkage?.alternate?.path : null;
      const alternatePath = comparison?.reversed || solution;
      const solutionLabel = missingChain ? "αποδεκτής κύριας αλυσίδας" : "αποδεκτής αρίθμησης";
      const alternateTitle = solution ? (!missingChain ? "Αποδεκτή αρίθμηση" : entry.acceptedPaths.length > 1 ?
        "Μία από τις ισοδύναμες αποδεκτές κύριες αλυσίδες" : "Αποδεκτή κύρια αλυσίδα") : comparison?.alternativeCaption;
      const drawings = node("div", inline ? "nl-gps-comparison-views" : "nl-gps-review-drawings");
      const submitted = node("figure", inline ? "nl-gps-comparison-figure" : "nl-gps-review-submitted");
      const pictureClass = inline ? "nl-gps-comparison-drawing" : "nl-gps-review-picture";
      const picture = node("div", pictureClass);
      const submittedCaption = setChemicalText(node("figcaption"),
        comparison?.caption || "Η αρίθμησή σου");
      submitted.append(picture, submittedCaption);
      const figures = inline ? drawings : node("div", "nl-gps-review-figures");
      figures.append(submitted);
      if (!inline) drawings.append(figures);
      let toggle, alternative, alternatePicture, caption, renderedOriginal, numberToggle, solutionNumbers;
      if (alternatePath) {
        alternative = node("figure", inline ? "nl-gps-comparison-figure" : "nl-gps-review-alternative");
        alternative.id = nextReviewDrawingId();
        alternatePicture = node("div", pictureClass);
        caption = setChemicalText(node("figcaption"), alternateTitle);
        alternative.append(alternatePicture, caption);
        alternative.hidden = true;
        toggle = button("", "nl-quiz-button secondary nl-gps-comparison-toggle", () => {
          if (pair) pairModeToggle(!comparing);
          else showReverse(alternative.hidden);
        });
        if (inline) toggle.style.inlineSize = "min(100%, 21rem)";
        toggle.setAttribute("aria-controls", alternative.id);
        if (inline) drawings.append(toggle, alternative);
        else figures.append(alternative);
        if (missingChain && !inline) {
          alternatePicture.id = nextReviewDrawingId();
          numberToggle = button("", "nl-quiz-button secondary nl-gps-comparison-toggle", () => {
            showNumbers(numberToggle.getAttribute("aria-expanded") !== "true");
          });
          numberToggle.setAttribute("aria-controls", alternatePicture.id);
          drawings.append(numberToggle);
        }
      }
      const description = linkage && node("p", "nl-gps-name-selection");
      if (description) {
        description.hidden = true;
        drawings.append(description);
      }
      const analysis = linkage && nameAnalysis(entry, title, description, nameTargetsFor(explanation));
      // Και οι δύο όψεις χρησιμοποιούν το ίδιο διαθέσιμο ορθογώνιο και κλίμακα.
      let drawingObserver;
      let submittedModel, alternateModel, submittedCamera, alternateCamera;
      const submittedZoom = new Map(), alternateZoom = new Map();
      let pendingComponent = -1;
      const currentModel = () => submittedModel && renderedOriginal?.dataset.gpsRepresentation === "threeD";
      const pairGrid = inline ? null : node("div","nl-gps-review-figures nl-gps-review-pair");
      let pair = null, comparing = false, beforeComparison = -1, pairSelection = -1;
      let pairScroll, beforeComparisonPose, stopInitialSize;
      const compactReview = global.matchMedia("(max-width: 999px)");
      let comparisonPicker = null;
      if (pairGrid) {
        pairGrid.hidden = true;
        drawings.insertBefore(pairGrid,figures);
      }
      function updateComparisonPicker() {
        if (!comparisonPicker) return;
        comparisonPicker.hidden = !pair || !comparing;
        if (comparisonPicker.hidden) {
          comparisonPicker.replaceChildren();
          return;
        }
        if (!comparisonPicker.children.length) {
          comparisonPicker.append(...pair.map(item=>{
            const control = button(formLabels[item.form],"nl-quiz-button secondary",()=>changeComparison(item.form));
            control.dataset.gpsComparisonForm = item.form;
            control.setAttribute("aria-label",longFormLabel(item.form));
            return control;
          }));
        }
        const form = drawingForm(renderedOriginal || pair[0].original);
        for (const control of comparisonPicker.children)
          control.setAttribute("aria-pressed",String(control.dataset.gpsComparisonForm === form));
      }
      function disposePair() {
        stopInitialSize?.();
        for (const item of pair || []) {
          item.observer?.disconnect();
          stopDrawingZoom(item.area);
          item.model?.destroy();
        }
        pair = null;
        pairGrid?.replaceChildren();
        if (pairGrid) pairGrid.hidden = true;
        comparing = false;
        beforeComparison = pairSelection = -1;
        pairScroll = beforeComparisonPose = null;
        drawings.removeAttribute("data-gps-pair-mode");
        if (figures) figures.hidden = false;
        updateComparisonPicker();
      }
      function pairTarget() {
        const name = linkage?.submitted;
        if (!name || !analysis) {
          analysis?.show(null,null,null);
          return;
        }
        const eligible = pair.filter(item=>item.model ?
          item.model.ready() && item.model.hasVisiblePath(name.path) :
          !item.surface.hasAttribute("data-gps-unplaced-number") &&
          [...item.surface.querySelectorAll("[data-gps-number-atom]")]
            .sort((a,b)=>a.dataset.gpsNumber-b.dataset.gpsNumber)
            .map(mark=>Number(mark.dataset.gpsNumberAtom)).join(":") === name.path.join(":"));
        pair.forEach(item=>item.figure.toggleAttribute("data-gps-name-projection",eligible.includes(item)));
        analysis.show(eligible.length ? eligible.map(item=>item.surface) : null,
          eligible.length ? name : null,eligible.map(item=>item.figure),name);
        if (eligible.length && pairSelection >= 0) {
          analysis.restoreSelection(pairSelection);
          if (eligible.length === pair.length) pairSelection = -1;
        }
      }
      function mobileDrawingHeight(container, items) {
        if (!compactReview.matches) return;
        // Allow a tall structure to use more of the mobile drawer. Both
        // frames keep the same height and the normal 3D comparison is separate.
        const preferred = Math.max(...items.map(({area,surface})=>{
          const {width,height} = surface.viewBox.baseVal;
          const toolbar = area.querySelector(".nl-gps-2d-tools")?.offsetHeight ?? 36;
          return area.clientWidth * height / width * .87 + toolbar + 8;
        }));
        if (Number.isFinite(preferred))
          container.style.setProperty("--nl-gps-mobile-drawing-height",Math.round(preferred)+"px");
      }
      function fitPair() {
        if (!pair || comparing || pairGrid.hidden) return;
        const flat = pair.filter(item=>!item.model && item.surface);
        for (const item of flat) {
          if (item.compactFrame && item.compact !== compactReview.matches) {
            item.compact = compactReview.matches;
            setReviewFrame(item.surface,item.compact ? item.compactFrame : item.regularFrame,true);
          }
        }
        mobileDrawingHeight(pairGrid,flat);
        for (const item of pair) {
          const svg = item.surface;
          if (!svg || item.model) continue;
          const bounds = item.area.getBoundingClientRect();
          if (!bounds.width || !bounds.height) continue;
          if (fixedFrameFont(svg)) {
            fitAlternateScale(svg,[bounds],true);
            drawNumbers(svg,item.path);
          }
          const frame = svg.viewBox.baseVal;
          const cap = Number(svg.dataset.gpsVisualScale) || Infinity;
          const scale = Math.min(cap,bounds.width/frame.width,bounds.height/frame.height);
          item.area.style.setProperty("--nl-gps-drawing-width",(frame.width*scale)+"px");
          item.area.style.setProperty("--nl-gps-drawing-height",(frame.height*scale)+"px");
          zoomControllers.get(item.area)?.apply();
        }
        pairTarget();
      }
      function createPair(panes, picker) {
        if (!pairGrid || panes.length !== 2) return false;
        disposePair();
        comparisonPicker = picker;
        figures.hidden = true;
        pairGrid.hidden = false;
        drawings.dataset.gpsPairMode = "forms";
        drawings.toggleAttribute("data-gps-dual-3d",panes.some(pane=>pane.form === "threeD"));
        pair = panes.map(pane=>{
          const figure = node("figure","nl-gps-review-paired-form");
          const area = node("div",pictureClass);
          const title = node("p","nl-gps-review-form-title",longFormLabel(pane.form));
          const label = setChemicalText(node("figcaption"),comparison?.caption || "Η αρίθμησή σου");
          figure.append(area,label,title);
          pairGrid.append(figure);
          return {form:pane.form,original:pane.area.firstElementChild,figure,area,label,model:null,path:[]};
        });
        for (const item of pair) {
          const activeModel = threeDSurfaces.get(item.original);
          if (activeModel) {
            item.model = mountModel(activeModel.drawing,entry,null,fitPair);
            item.model.update({...activeModel.state,locked:true});
            item.surface = item.model.element;
            areaReplace(item);
            item.model.start();
          } else {
            const svg = item.surface = item.original.cloneNode(true);
            svg.removeAttribute("data-gps-selection-pending");
            item.path = [...svg.querySelectorAll("[data-gps-number-atom]")]
              .sort((a,b)=>a.dataset.gpsNumber-b.dataset.gpsNumber).map(mark=>Number(mark.dataset.gpsNumberAtom));
            areaReplace(item);
            if (!fixedFrameFont(svg)) {
              const view = svg.viewBox.baseVal;
              item.regularFrame = [view.x,view.y,view.width,view.height];
              item.compact = false;
              item.compactFrame = centeredReviewFrame([svg],item.regularFrame);
            }
            makePassive(svg,entry,item.label);
            attachDrawingZoom(item.area,svg,new Map(),item.form,analysis?.fitMarks,new Map());
          }
          item.observer = new global.ResizeObserver(fitPair);
          item.observer.observe(item.area);
        }
        function areaReplace(item) { item.area.replaceChildren(item.surface); }
        pairModeToggle(false);
        fitPair();
        const initialPair = pair;
        stopInitialSize = initialPairSize(initialPair,()=>pair === initialPair && !comparing &&
          !pairGrid.hidden && pairGrid.checkVisibility());
        return true;
      }
      function pairModeToggle(show) {
        if (!pair || !toggle) return;
        if (show === comparing) {
          toggle.textContent = show ? "Επιστροφή στις δύο μορφές" : "Σύγκριση αρίθμησης";
          toggle.setAttribute("aria-expanded",String(show));
          return;
        }
        const body = drawings.closest(".nl-gps-review-body");
        if (show) {
          stopInitialSize?.();
          beforeComparisonPose = { width:global.innerWidth,height:global.innerHeight,
            cameras:pair.map(item=>item.model?.camera()) };
          pairScroll = body?.closest("dialog")?.dataset.gpsReviewPane === "drawings" ? body.scrollTop : null;
        }
        comparing = show;
        pairGrid.hidden = show;
        figures.hidden = !show;
        drawings.dataset.gpsPairMode = show ? "comparison" : "forms";
        if (show) {
          beforeComparison = Math.max(pairSelection,analysis?.selectedIndex() ?? -1);
          pairSelection = -1;
          analysis?.show(null,null,null);
          prepare(pair[0].original,false);
          showReverse(true);
          if (beforeComparison >= 0) {
            pendingComponent = beforeComparison;
            showName();
          }
        } else {
          analysis?.show(null,null,null);
          showReverse(false);
          disposeModels();
          drawingObserver?.disconnect();
          renderedOriginal = null;
          pairSelection = beforeComparison;
          drawings.toggleAttribute("data-gps-dual-3d",pair.some(item=>item.form === "threeD"));
          fitPair();
          if (beforeComparisonPose) {
            const {width,height,cameras} = beforeComparisonPose;
            const sameViewport = width === global.innerWidth && height === global.innerHeight;
            pair.forEach((item,index)=>{
              if (cameras[index]) item.model?.rememberCamera(cameras[index],sameViewport);
            });
            beforeComparisonPose = null;
          }
          const beforeScroll = pairScroll;
          pairScroll = null;
          if (beforeScroll > 0) global.requestAnimationFrame(()=>{
            if (pair && !comparing && body?.isConnected) body.scrollTop = beforeScroll;
          });
        }
        updateComparisonPicker();
        toggle.textContent = show ? "Επιστροφή στις δύο μορφές" : "Σύγκριση αρίθμησης";
        toggle.setAttribute("aria-expanded",String(show));
      }
      function changeComparison(form) {
        if (!comparing) return;
        const chosen = pair.find(item=>item.form===form);
        if (chosen && renderedOriginal!==chosen.original) {
          prepare(chosen.original,true);
          updateComparisonPicker();
        }
      }

      function disposeModels() {
        stopDrawingZoom(picture);
        if (alternatePicture) stopDrawingZoom(alternatePicture);
        submittedModel?.destroy();
        alternateModel?.destroy();
        submittedModel = alternateModel = null;
      }
      function fitDrawings() {
        if (currentModel()) { showName(); return; }
        const svg = picture.querySelector("svg");
        const view = svg?.viewBox.baseVal;
        if (!view?.width || !view.height) return;
        if (pair && comparing) mobileDrawingHeight(drawings,[{area:picture,surface:svg}]);
        const bounds = [picture, alternatePicture].filter(Boolean).map(box => box.getBoundingClientRect())
          .filter(box => box.width && box.height);
        if (!bounds.length) return;
        if (fixedFrameFont(svg)) {
          // A stacked picture grows with its own SVG. Its CSS height limit
          // is the space available for comparison, not its current height.
          const stacked = !global.matchMedia("(min-width: 1000px)").matches;
          const limit = parseFloat(global.getComputedStyle(svg).maxHeight) || Infinity;
          const available = stacked ? bounds.map(({ width }) => ({ width, height: limit })) : bounds;
          fitAlternateScale(svg, available, true);
          const reverse = alternatePicture?.querySelector("svg");
          if (reverse) {
            reverse.dataset.gpsVisualScale = svg.dataset.gpsVisualScale;
            setPresentationWidth(reverse);
          }
        }
        const cap = Number(svg.dataset.gpsVisualScale) || Infinity;
        const scale = Math.min(cap, ...bounds.flatMap(box => [box.width / view.width, box.height / view.height]));
        drawings.style.setProperty("--nl-gps-drawing-width", (view.width * scale) + "px");
        drawings.style.setProperty("--nl-gps-drawing-height", (view.height * scale) + "px");
        if (fixedFrameFont(svg)) {
          drawNumbers(svg, fixedNumberPaths.get(svg) || []);
          const reverse = alternatePicture?.querySelector("svg");
          if (reverse && !alternative.hidden && (!numberToggle || numberToggle.getAttribute("aria-expanded") === "true")) {
            drawNumbers(reverse, alternatePath);
          }
        }
        showName();
        zoomControllers.get(picture)?.apply();
        if (alternatePicture) zoomControllers.get(alternatePicture)?.apply();
      }
      function showName() {
        if (!analysis) return;
        if (pair && !comparing) { pairTarget(); return; }
        function targetFigure(active) {
          submitted.toggleAttribute("data-gps-name-projection", active === submitted);
          alternative?.toggleAttribute("data-gps-name-projection", active === alternative);
        }
        for (const [figure, name] of [[alternative, linkage.alternate], [submitted, linkage.submitted]]) {
          if (!name || !figure || figure.hidden ||
              (figure === alternative && numberToggle && numberToggle.getAttribute("aria-expanded") !== "true")) continue;
          if (currentModel()) {
            const view = figure === alternative ? alternateModel : submittedModel;
            const path = view?.path();
            if (path?.length === name.path.length && view.hasVisiblePath(name.path)) {
              targetFigure(figure);
              analysis.show(view.element, name, figure);
              restorePendingComponent();
              return;
            }
            continue;
          }
          const svg = figure.querySelector("svg");
          const numbers = svg && [...svg.querySelectorAll("[data-gps-number-atom]")]
            .sort((a,b)=>Number(a.dataset.gpsNumber)-Number(b.dataset.gpsNumber));
          if (numbers?.length === name.path.length && !svg.hasAttribute("data-gps-unplaced-number") &&
              numbers.every((number,index)=>Number(number.dataset.gpsNumberAtom)===name.path[index])) {
            targetFigure(figure);
            analysis.show(svg, name, figure);
            restorePendingComponent();
            return;
          }
        }
        const reserveSolutionNote = renderedOriginal && fixedFrameFont(renderedOriginal) && numberToggle && !alternative.hidden;
        targetFigure(null);
        analysis.show(null, null, null, reserveSolutionNote ? linkage.alternate : null);
      }
      function restorePendingComponent() {
        if (pendingComponent < 0) return;
        const index = pendingComponent;
        pendingComponent = -1;
        analysis.restoreSelection(index);
      }
      function showNumbers(show) {
        if (currentModel()) {
          alternateModel?.update({ numberingVisible: show });
          numberToggle.setAttribute("aria-expanded", String(show));
          numberToggle.textContent = (show ? "Απόκρυψη" : "Εμφάνιση") + " αποδεκτής αρίθμησης";
          showName();
          return;
        }
        const svg = alternatePicture.querySelector("svg");
        if (show) {
          if (fixedFrameFont(svg)) drawNumbers(svg, alternatePath);
          else if (solutionNumbers) svg.append(solutionNumbers);
        } else {
          solutionNumbers = svg?.querySelector("[data-gps-numbers]") || solutionNumbers;
          solutionNumbers?.remove();
        }
        numberToggle.setAttribute("aria-expanded", String(show));
        numberToggle.textContent = (show ? "Απόκρυψη" : "Εμφάνιση") + " αποδεκτής αρίθμησης";
        showName();
      }
      function showReverse(show) {
        drawings.toggleAttribute("data-gps-dual-3d", Boolean(!inline && show && currentModel()));
        if (alternative) {
          alternative.hidden = !show;
          toggle.setAttribute("aria-expanded", String(show));
          if (!pair) {
            toggle.textContent = (show ? "Απόκρυψη " : "Εμφάνιση ") +
              (solution ? solutionLabel : "της αντίστροφης αρίθμησης");
          }
        }
        if (numberToggle) {
          numberToggle.hidden = !show;
          showNumbers(false);
        }
        else showName();
        if (show) alternateModel?.start();
        if (drawingObserver) fitDrawings();
      }
      showReverse(false);
      function prepare(original, preserveView = false) {
        if (!original || loadedId !== entry.moleculeId) return false;
        const showAlternative = preserveView && alternative && !alternative.hidden;
        const showAlternativeNumbers = preserveView && numberToggle?.getAttribute("aria-expanded") === "true";
        const selectedComponent = preserveView ? Math.max(pendingComponent, analysis?.selectedIndex() ?? -1) : -1;
        pendingComponent = -1;
        // Both views start with the live drawing of the submitted round. Only the
        // passive copy's number overlay and the shared framing may differ.
        if (inline && renderedOriginal === original) return true;
        renderedOriginal = original;
        if (preserveView) {
          if (submittedModel) submittedCamera = submittedModel.camera();
          if (alternateModel) alternateCamera = alternateModel.camera();
        } else {
          submittedCamera = alternateCamera = null;
        }
        disposeModels();
        const model = threeDSurfaces.get(original);
        if (model) {
          analysis?.show(null, null, null);
          pendingComponent = selectedComponent;
          submittedModel = mountModel(model.drawing, entry, null, fitDrawings);
          submittedModel.rememberCamera(submittedCamera);
          submittedModel.update({ ...model.state, locked:true });
          picture.replaceChildren(submittedModel.element);
          setChemicalText(submittedCaption, comparison?.caption || "Η αρίθμησή σου");
          drawings.removeAttribute("data-gps-fixed-frame");
          drawings.classList.remove("nl-gps-review-drawings--between-notes");
          if (alternative) {
            alternateModel = mountModel(model.drawing, entry, null, fitDrawings);
            alternateModel.rememberCamera(alternateCamera);
            alternateModel.update({ path: alternatePath, numberingVisible: !numberToggle && !(inline && solution),
              atoms: Object.fromEntries(alternatePath.map(id => [id,"correct"])),
              direction: solution ? "correct" : comparison.oppositeStatus, locked:true });
            alternatePicture.replaceChildren(alternateModel.element);
          }
          submittedModel.start();
          showReverse(Boolean(showAlternative));
          if (showAlternativeNumbers) showNumbers(true);
          return true;
        }
        const svg = original.cloneNode(true);
        svg.removeAttribute("data-gps-selection-pending");
        picture.replaceChildren(svg);
        const singleton = svg.hasAttribute("data-gps-skeletal-singleton");
        setChemicalText(submittedCaption, (comparison?.caption || "Η αρίθμησή σου") +
          (singleton ? " — " + singletonConvention : ""));
        const fixedFrame = Boolean(fixedFrameFont(svg));
        if (fixedFrame) fixedNumberPaths.set(svg, fixedNumberPaths.get(original) || []);
        drawings.toggleAttribute("data-gps-fixed-frame", fixedFrame);
        if (alternative) {
          const reverse = svg.cloneNode(true);
          reverse.querySelector("[data-gps-numbers]")?.remove();
          alternative.hidden = false;
          alternatePicture.replaceChildren(reverse);
          reverse.dataset.gpsDirection = solution ? "correct" : comparison.oppositeStatus;
          const chosen = new Set(alternatePath);
          for (const item of reverse.querySelectorAll("[data-gps-atom], [data-gps-backplate], [data-gps-carbon-plate]")) {
            const id = Number(item.dataset.gpsAtom || item.dataset.gpsBackplate || item.dataset.gpsCarbonPlate);
            const numbered = chosen.has(id);
            item.classList.toggle("nl-gps-path-atom", item.hasAttribute("data-gps-atom") && numbered);
            item.classList.toggle("nl-gps-path-backplate", !item.hasAttribute("data-gps-atom") && numbered);
            item.classList.remove("nl-gps-diagnostic-atom", "nl-gps-diagnostic-plate");
            item.dataset.gpsAtomStatus = numbered ? "correct" : "neutral";
          }
          drawNumbers(reverse, inline && solution ? [] : alternatePath);
          if (numberToggle) solutionNumbers = reverse.querySelector("[data-gps-numbers]");
          const frame = reverse.viewBox.baseVal;
          const originalFrame = svg.viewBox.baseVal;
          const commonFrame = [originalFrame.x, originalFrame.y,
            Math.max(originalFrame.width, frame.width), Math.max(originalFrame.height, frame.height)];
          const sharedFrame = inline || fixedFrame ? commonFrame : centeredReviewFrame([svg, reverse], commonFrame);
          setReviewFrame(svg, sharedFrame, !inline && !fixedFrame);
          setReviewFrame(reverse, sharedFrame, !inline && !fixedFrame);
          setPresentationWidth(reverse);
          makePassive(reverse, entry, caption);
          attachDrawingZoom(alternatePicture,reverse,alternateZoom,drawingForm(reverse),analysis?.fitMarks);
        }
        if (!inline && !alternative && !fixedFrame) {
          const view = svg.viewBox.baseVal;
          const frame = [view.x, view.y, view.width, view.height];
          setReviewFrame(svg, centeredReviewFrame([svg], frame), true);
        }
        setPresentationWidth(svg);
        makePassive(svg, entry, submittedCaption);
        const view = svg.viewBox.baseVal;
        attachDrawingZoom(picture,svg,submittedZoom,drawingForm(svg),analysis?.fitMarks);
        drawings.classList.toggle("nl-gps-review-drawings--between-notes", view.width < view.height * 1.4);
        if (!inline && global.ResizeObserver) {
          drawingObserver ??= new global.ResizeObserver(fitDrawings);
          drawingObserver.observe(picture);
          if (alternatePicture) drawingObserver.observe(alternatePicture);
        }
        showReverse(Boolean(showAlternative));
        if (showAlternativeNumbers) showNumbers(true);
        analysis?.restoreSelection(selectedComponent);
        fitDrawings();
        return true;
      }
      function reset() {
        drawingObserver?.disconnect();
        analysis?.show(null,null,null);
        disposePair();
        showReverse(false);
        analysis?.clear();
        disposeModels();
        submittedCamera = alternateCamera = null;
        pendingComponent = -1;
        renderedOriginal = null;
      }
      return { drawings, toggle, prepare, reset, createPair, changeComparison,
        closeComparison() {
          if (!comparing) return false;
          pairModeToggle(false);
          toggle.focus({preventScroll:true});
          return true;
        },
        clearName: () => analysis?.clear(),
        previewName: (index, note) => analysis?.preview(index, note), revealAccepted: () => analysis?.revealAccepted() };
    }
    function namePreview(content, targets, previewName) {
      content.classList.add("nl-gps-name-preview");
      const strip = node("div", "nl-gps-preview-components");
      strip.setAttribute("role", "group");
      strip.setAttribute("aria-label", "Συνθετικά του ονόματος της ένωσης");
      const area = node("div", "nl-gps-preview-explanation");
      const sizing = node("span", "nl-gps-preview-sizing");
      sizing.setAttribute("aria-hidden", "true");
      const note = node("span", "nl-gps-preview-note");
      note.setAttribute("role", "status");
      const messages = [...new Set(targets.map(({ detail }) => detail))];
      sizing.append(...messages.map(text => setChemicalText(node("span"), text + unavailableNameMark)));
      area.append(sizing, note);
      content.append(strip, nameFitNotice(), area);

      let hovered, focused, held, active;
      let preferPointer = false;
      function update() {
        fitChemicalName(strip);
        const next = held?.item || (preferPointer ? hovered || focused : focused || hovered);
        if (active === next) return;
        active?.control.removeAttribute("data-gps-preview-active");
        active = next;
        active?.control.setAttribute("data-gps-preview-active", "");
        previewName(active?.index, active ? note : undefined);
      }

      const text = targets.map(target=>target.text).join("").normalize("NFC");
      renderChemicalName(strip, text, targets, (target,index) => {
        const control = setChemicalText(node("button", "nl-gps-preview-component"), target.text);
        control.type = "button";
        control.dataset.gpsNameKind = target.kind;
        const item = { control, index };
        control.addEventListener("pointerenter", event => {
          if (event.pointerType === "touch") return;
          hovered = item;
          preferPointer = true;
          update();
        });
        control.addEventListener("pointerleave", () => {
          if (hovered !== item) return;
          hovered = null;
          update();
        });
        control.addEventListener("focus", () => {
          focused = item;
          preferPointer = false;
          update();
        });
        control.addEventListener("blur", () => {
          if (focused !== item) return;
          focused = null;
          update();
        });
        control.addEventListener("pointerdown", event => {
          if (event.button !== 0 || !event.isPrimary) return;
          // Pointer interactions never latch keyboard focus onto a component.
          event.preventDefault();
          if (event.pointerType !== "touch") return;
          control.setPointerCapture(event.pointerId);
          held = { item, pointerId: event.pointerId };
          update();
        });
        for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
          control.addEventListener(type, event => {
            if (held?.pointerId !== event.pointerId || held.item !== item) return;
            held = null;
            update();
          });
        }
        return control;
      });
      return () => {
        hovered = focused = held = null;
        update();
      };
    }
    function reviewTopics(dialog, explanation, review, body) {
      const topics = node("div", "nl-gps-review-topics");
      topics.setAttribute("role", "group");
      topics.setAttribute("aria-label", "Επιστημονικές επεξηγήσεις");
      const zone = node("div", "nl-gps-topic-zone");
      const focus = element => element.focus({ preventScroll: true });
      const narrow = global.matchMedia("(max-width: 999px)");
      let active = null;
      let previousScroll = null;

      function positionTopic() {
        if (narrow.matches && active?.clearPreview) {
          if (zone.parentElement !== dialog) {
            previousScroll = body.scrollTop;
            dialog.append(zone);
          }
          review.revealAccepted();
        } else if (zone.parentElement === dialog) {
          body.append(zone);
          body.scrollTop = previousScroll;
          previousScroll = null;
        }
        if (active?.clearPreview) fitChemicalName(active.panel.querySelector(".nl-gps-preview-components"));
      }

      function dismiss(returnFocus = true) {
        if (!active) return false;
        const { control, panel, clearPreview } = active;
        active = null;
        control.setAttribute("aria-expanded", "false");
        panel.inert = true;
        clearPreview?.();
        positionTopic();
        if (returnFocus && control.isConnected) focus(control);
        return true;
      }

      const actionLabel = "Τι να δοκιμάσεις";
      const namingLabel = "Πώς προκύπτει το όνομα";
      const sections = explanation.sections.filter(([label]) => label !== namingLabel && label !== actionLabel);
      // A restored success can have an unevaluated numbering direction.
      const fullyCorrect = explanation.criteria.every(({ status }) => status === "correct");
      const label = fullyCorrect ? namingLabel : actionLabel;
      const topic = explanation.sections.find(([name]) => name === label);
      const fallback = fullyCorrect ? "Η πλήρης επιστημονική επεξήγηση του ονόματος δεν είναι διαθέσιμη για αυτή την ένωση." :
        explanation.criteria.find(row => row.status === "incorrect" || row.code === "legacy")?.detail ||
        "Η καθοδήγηση για αυτή την υποβολή δεν είναι διαθέσιμη.";
      sections.push(topic || [label, fallback]);
      for (const [label, text, lines] of sections) {
        const panel = node("section", "nl-gps-topic-panel");
        panel.id = nextReviewDrawingId();
        panel.inert = true;
        panel.setAttribute("role", "region");
        const heading = node("h3", "", label);
        heading.id = nextReviewDrawingId();
        panel.setAttribute("aria-labelledby", heading.id);
        const close = button("Κλείσιμο", "nl-quiz-button secondary", () => dismiss());
        close.setAttribute("aria-label", "Κλείσιμο επεξήγησης");
        const header = node("div", "nl-gps-topic-heading");
        header.append(heading, close);

        const content = node("div", "nl-gps-topic-content");
        content.tabIndex = 0;
        let clearPreview;
        if (label === namingLabel && lines?.length) {
          clearPreview = namePreview(content, lines, review.previewName);
        } else {
          const rows = label === "Φορά αρίθμησης" && explanation.directionDetails ?
            explanation.directionDetails : (lines || [text]).map(text => ({ text }));
          for (const row of rows) {
            const paragraph = node("p");
            if (row.title) {
              paragraph.append(setChemicalText(node("span", "nl-gps-topic-criterion"), row.title), ": ");
            }
            paragraph.append(setChemicalText(node("span"), row.text));
            content.append(paragraph);
          }
        }
        panel.append(header, content);
        zone.append(panel);

        const control = button(label, "nl-quiz-button secondary nl-gps-topic", () => {
          if (active?.control === control) {
            dismiss();
            return;
          }
          dismiss(false);
          active = { control, panel, clearPreview };
          control.setAttribute("aria-expanded", "true");
          panel.inert = false;
          positionTopic();
          const frame = zone.parentElement.getBoundingClientRect();
          const target = close.getBoundingClientRect();
          // On a narrow viewport keep a visible focus without moving the review.
          focus(target.top >= frame.top && target.bottom <= frame.bottom ? close : control);
        });
        if (clearPreview) control.dataset.gpsNameTopic = "";
        control.setAttribute("aria-expanded", "false");
        control.setAttribute("aria-controls", panel.id);
        topics.append(control);
      }
      dialog.addEventListener("click", event => {
        if (!active || active.panel.contains(event.target) || event.target.closest(".nl-gps-topic, .nl-gps-representation, [data-gps-zoom]")) return;
        const control = event.target.closest("button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled)");
        dismiss(!control);
        if (control) focus(control);
      }, true);
      return { topics, zone, dismiss, positionTopic,
        observe: () => narrow.addEventListener("change", positionTopic),
        unobserve: () => narrow.removeEventListener("change", positionTopic) };
    }

    function makeReview(entry, explanation, currentDeck, renderToken) {
      const dialog = node("dialog", "nl-gps-review");
      dialog.setAttribute("aria-label", "Αναλυτική εξήγηση");
      const heading = node("div", "nl-gps-review-heading");
      const close = button("Κλείσιμο", "nl-quiz-button secondary", () => dialog.close());
      close.autofocus = true;
      const title = node("div", "nl-gps-review-name");
      renderChemicalName(title, entry.name, nameTargetsFor(explanation));
      let headingWidth = 0;
      const nameResize = new global.ResizeObserver(() => {
        const width = heading.getBoundingClientRect().width;
        if (width === headingWidth) return;
        headingWidth = width;
        fitReviewName(heading);
      });
      const review = reviewDrawings(entry, explanation, title);
      const nameSlot = node("div", "nl-gps-review-name-slot");
      nameSlot.append(title, nameFitNotice());
      heading.append(node("h2", "", "Αναλυτική εξήγηση"), nameSlot);
      if (review.toggle) heading.append(review.toggle);
      const singlePicker = representationPicker(0,true);
      const comparisonPicker = node("div","nl-gps-review-form-options");
      comparisonPicker.hidden = true;
      comparisonPicker.setAttribute("role","group");
      comparisonPicker.setAttribute("aria-label","Μορφή σύγκρισης αρίθμησης");
      heading.append(singlePicker,comparisonPicker,close);
      const body = node("div", "nl-gps-review-body nl-gps-review-body--topics");
      const comparison = explanation.comparison && compareNumbering(explanation.comparison, true);
      const topics = reviewTopics(dialog, explanation, review, body);
      body.append(review.drawings);
      if (comparison) body.append(comparison);
      body.append(topics.topics, topics.zone);
      body.tabIndex = 0;
      body.setAttribute("role", "region");
      body.setAttribute("aria-label", "Περιεχόμενο αναλυτικής εξήγησης");
      const panes = node("div", "nl-gps-review-panes");
      panes.setAttribute("role","group");
      panes.setAttribute("aria-label","Ενότητες αναλυτικής εξήγησης");
      body.id = nextReviewDrawingId();
      const paneControls = new Map();
      let drawingFocus;
      review.drawings.addEventListener("focusin",event => { drawingFocus = event.target; });
      function openPane(pane, restoreFocus = false) {
        const returning = dialog.dataset.gpsReviewPane !== "drawings" && pane === "drawings";
        dialog.dataset.gpsReviewPane = pane;
        for (const [key,control] of paneControls) control.setAttribute("aria-pressed",String(key === pane));
        body.scrollTop = 0;
        if (restoreFocus && returning && drawingFocus?.isConnected && drawingFocus.checkVisibility()) {
          drawingFocus.focus({preventScroll:true});
        }
      }
      for (const [pane,text] of [["drawings","Αριθμήσεις"],["criteria","Κριτήρια"],["topics","Επεξήγηση"]]) {
        if (pane === "criteria" && !comparison) continue;
        const control = button(text,"nl-quiz-button secondary",() => openPane(pane,true));
        control.setAttribute("aria-controls",body.id);
        paneControls.set(pane,control);
        panes.append(control);
      }
      review.toggle?.addEventListener("click",() => openPane("drawings"));
      dialog.append(heading, panes, body);
      dialog.addEventListener("click", event => {
        if (!event.target.closest(".nl-gps-name-component, .nl-gps-representation, .nl-gps-3d, .nl-gps-2d-tools, .nl-gps-review-panes, .nl-gps-review-form-options, .nl-gps-comparison-toggle, [data-gps-name-topic], .nl-gps-topic-panel:has(> .nl-gps-name-preview)"))
          review.clearName();
      }, true);
      dialog.addEventListener("keydown", event => {
        if (event.key === "Escape" && (topics.dismiss() || review.closeComparison())) {
          event.preventDefault();
          event.stopPropagation();
        }
      }, true);
      let scroll = null;
      const isCurrent = () => renderToken === loadingToken && dialog.isConnected;
      function prepareReview(drawing, preserve = true) {
        if (!isCurrent() || !dialog.open || drawing?.parentElement !== currentDeck.panes[0]?.area) return;
        review.prepare(drawing, preserve);
        topics.positionTopic();
      }
      function release() {
        nameResize.disconnect();
        topics.unobserve();
        topics.dismiss(false);
        review.reset();
        currentDeck.deck.removeAttribute("data-gps-reviewing");
        drawingFocus = undefined;
      }
      function restoreScroll() {
        if (!scroll || scroll.width !== global.innerWidth || scroll.height !== global.innerHeight) return;
        for (const [element, top, left] of scroll.positions) {
          if (element.isConnected && (element.scrollTop !== top || element.scrollLeft !== left)) {
            element.scrollTo({ top, left, behavior: "instant" });
          }
        }
      }
      const trigger = button("Αναλυτική εξήγηση", "nl-quiz-button secondary nl-gps-review-trigger", () => {
        const original = currentDeck.panes[0]?.area.firstElementChild;
        if (!isCurrent() || loading || !original || dialog.open || loadedId !== entry.moleculeId) return;
        // A close event may still be queued when the same dialog is reopened.
        if (releaseReview === release) release();
        const positions = [];
        for (let element = host; element; element = element.parentElement) {
          positions.push([element, element.scrollTop, element.scrollLeft]);
        }
        positions.unshift([roundBody, roundBody.scrollTop, roundBody.scrollLeft]);
        scroll = { width: global.innerWidth, height: global.innerHeight, positions };
        dialog.showModal();
        fitReviewName(heading);
        nameResize.observe(heading);
        topics.observe();
        const paired = currentDeck.panes.length === 2;
        singlePicker.hidden = paired;
        currentDeck.deck.setAttribute("data-gps-reviewing","");
        activeReview = paired ? null : prepareReview;
        releaseReview = release;
        syncRepresentation();
        if (paired) review.createPair(currentDeck.panes,comparisonPicker);
        else review.prepare(original);
        openPane("drawings");
        close.focus({ preventScroll: true });
        restoreScroll();
        body.scrollTop = 0;
      });
      trigger.setAttribute("aria-haspopup", "dialog");
      dialog.addEventListener("cancel", event => {
        event.preventDefault();
        event.stopPropagation();
        if (!topics.dismiss() && !review.closeComparison()) dialog.close();
      });
      dialog.addEventListener("close", () => {
        if (dialog.open) return;
        if (activeReview === prepareReview) activeReview = null;
        if (releaseReview === release) {
          releaseReview = null;
          release();
        }
        if (isCurrent()) {
          trigger.focus({ preventScroll: true });
          restoreScroll();
        }
        scroll = null;
      });
      for (const type of ["wheel", "touchmove"]) {
        dialog.addEventListener(type, event => {
          const scrollArea = body.contains(event.target) ? body :
            topics.zone.parentElement === dialog && topics.zone.contains(event.target) ? topics.zone : null;
          const bottom = scrollArea ? scrollArea.scrollHeight - scrollArea.clientHeight : 0;
          const atWheelLimit = scrollArea && event.type === "wheel" &&
            ((event.deltaY < 0 && scrollArea.scrollTop <= 0) || (event.deltaY > 0 && scrollArea.scrollTop >= bottom - 1));
          if (bottom <= 0 || atWheelLimit) event.preventDefault();
          event.stopPropagation();
        }, { passive: false });
      }
      return [trigger, dialog];
    }
    function submissionMessage(roundState) {
      if (roundState.solved) {
        if (roundState.attempts === 1) return "Εξαιρετικά! Βρήκες τη σωστή διαδρομή με την πρώτη προσπάθεια!";
        const corrected = roundState.history?.some(event => event.attempt < roundState.attempts &&
          ["chain", "order", "direction"].includes(event.verdict) &&
          String(event.path) !== String(roundState.path));
        return corrected ? "Μπράβο! Διόρθωσες τη διαδρομή σου και βρήκες τη λύση!" :
          "Μπράβο, βρήκες τη σωστή διαδρομή!";
      }
      return "";
    }
    function feedbackTitle(explanation) {
      const [chain, sequence, direction] = explanation.criteria;
      if (chain.status === "correct" && sequence.status === "incorrect") return "Σωστή αλυσίδα, με άλμα στην αρίθμηση";
      if (chain.status === "correct" && sequence.status === "correct" && direction.status === "incorrect") {
        return "Μπράβο! Βρήκες τη σωστή κύρια αλυσίδα, αλλά δυστυχώς την αρίθμησες με αντίθετη φορά.";
      }
      if (sequence.status === "correct" && chain.code === "other-chain") return "Συνεχής διαδρομή. Χρειάζεται αλλαγή αλυσίδας.";
      if (chain.code === "incomplete-chain") return sequence.status === "correct" ?
        "Συνεχής διαδρομή. Συμπλήρωσε την κύρια αλυσίδα." :
        "Η επιλογή σου περιλαμβάνει μέρος της κύριας αλυσίδας.";
      if (sequence.status === "incorrect") return "Έλεγξε την επιλογή των ατόμων C και τη συνέχειά τους.";
      return "Η επιλογή των ατόμων C χρειάζεται διόρθωση.";
    }
    function celebration(roundState) {
      const text = submissionMessage(roundState);
      if (!text) return null;
      const section = node("section", "nl-gps-celebration" + (roundState.solved ? " success is-new" : ""));
      section.append(node("h2", "", text));
      return section;
    }
    function criteriaFeedback(entry, roundState, explanation, currentDeck, renderToken) {
      const legacy = explanation.criteria.some(row => row.code === "legacy");
      const technical = explanation.criteria.every(row => row.code === "unverified");
      const title = legacy ? "Η ολοκλήρωσή σου διατηρήθηκε" : technical ? explanation.notice :
        roundState.solved ? "Σωστή κύρια αλυσίδα και αρίθμηση" : feedbackTitle(explanation);
      const box = node("section", "nl-gps-feedback nl-gps-feedback--criteria" + (roundState.solved ? " success" : ""));
      const heading = node("h2", "nl-gps-feedback-title", title);
      heading.tabIndex = -1;
      box.append(heading);
      const criteria = node("dl", "nl-gps-diagnostic");
      const labels = { chain: "Επιλογή κύριας αλυσίδας", sequence: "Συνέχεια αρίθμησης", direction: "Φορά αρίθμησης" };
      const marks = {
        correct: ["✓", "Σωστό"],
        incorrect: ["×", "Χρειάζεται διόρθωση"],
        neutral: ["—", "Δεν αξιολογήθηκε"]
      };
      for (const { id, status, summary } of explanation.criteria) {
        const item = node("div", "nl-gps-diagnostic-row");
        item.dataset.criterion = id;
        const [symbol, description] = marks[status];
        const mark = node("span", "nl-gps-diagnostic-mark " + status, symbol);
        mark.setAttribute("aria-hidden", "true");
        const label = node("dt", "", labels[id]);
        label.prepend(mark);
        label.append(node("span", "nl-gps-diagnostic-status " + status, description));
        const value = setChemicalText(node("dd", "nl-gps-diagnostic-value"), summary);
        item.append(label, value);
        criteria.append(item);
      }
      box.append(criteria);
      if (explanation.fallback) box.append(setChemicalText(node("p", "nl-gps-diagnostic-notice"), explanation.notice));
      if (technical) return box;
      if (redesigned) box.append(...makeReview(entry, explanation, currentDeck, renderToken));
      else {
        const details = node("details", "nl-gps-diagnostic-details");
        const summary = node("summary", "", "Αναλυτική εξήγηση");
        details.append(summary);
        details.addEventListener("keydown", event => {
          if (event.key !== "Escape" || !details.open) return;
          event.preventDefault();
          event.stopPropagation();
          details.open = false;
          summary.focus();
        });
        const review = reviewDrawings(entry, explanation);
        if (review.toggle) {
          details.append(review.drawings);
          details.addEventListener("toggle", () => {
            if (details.open) {
              if (renderToken !== loadingToken || !details.isConnected) return;
              activeReview = review.prepare;
              review.prepare(currentDeck.panes[0]?.area.firstElementChild);
            } else {
              if (activeReview === review.prepare) activeReview = null;
              review.reset();
            }
          });
        }
        if (explanation.comparison) details.append(compareNumbering(explanation.comparison));
        expandedFeedback(details, explanation);
        box.append(details);
      }
      return box;
    }
    const fixedNumberPaths = new WeakMap();

    function bondInterval(box, { a, b, halfWidth }) {
      let start = 0, end = 1;
      if (box.left-halfWidth > box.right+halfWidth || box.top-halfWidth > box.bottom+halfWidth) return null;
      for (const [from, to, low, high] of [
        [a.x, b.x, box.left - halfWidth, box.right + halfWidth],
        [a.y, b.y, box.top - halfWidth, box.bottom + halfWidth],
      ]) {
        const delta = to - from;
        if (!delta) {
          if (from < low || from > high) return null;
          continue;
        }
        const first = (low - from) / delta, last = (high - from) / delta;
        start = Math.max(start, Math.min(first, last));
        end = Math.min(end, Math.max(first, last));
        if (start > end) return null;
      }
      return [start,end];
    }

    function drawNumbers(root, path, emphasis = 1.25, retreat = false) {
      let group = root.querySelector("[data-gps-numbers]");
      if (!path.length) {
        root.removeAttribute("data-gps-unplaced-number");
        group?.remove();
        return;
      }
      const inverse = root.getScreenCTM()?.inverse();
      const view = root.viewBox.baseVal;
      if (!inverse || !view.width) return;
      const font = Number(root.dataset.uniformAtomFontPixels);
      const width = Number(root.getAttribute("width"));
      const fixedFont = fixedFrameFont(root);
      if (fixedFont) fixedNumberPaths.set(root, path);
      const displayScale = Math.hypot(root.getScreenCTM().a, root.getScreenCTM().b);
      const skeletal = skeletalForm(root);
      const locantScale = skeletal ? Math.min(1,1.32/displayScale) : 1;
      const size = (fixedFont || Number(root.dataset.gpsOriginalViewWidth || view.width) / width * font) * 0.67 * locantScale * emphasis;
      if (!Number.isFinite(size) || size <= 0) return;
      const point = (x, y, matrix) => new global.DOMPoint(x, y).matrixTransform(matrix);
      // Measure text as Firefox actually lays it out. The SVG viewport marker
      // accounts for letterboxing and CSS zoom in the same coordinates as text.
      const marker = root.ownerDocument.createElementNS(root.namespaceURI, "rect");
      Object.entries({ x: view.x, y: view.y, width: view.width, height: view.height, visibility: "hidden" })
        .forEach(([key, val]) => marker.setAttribute(key, val));
      root.append(marker);
      const screenView = marker.getBoundingClientRect();
      marker.remove();
      if (!screenView.width || !screenView.height) return;
      const toX = x => view.x + (x - screenView.left) * view.width / screenView.width;
      const toY = y => view.y + (y - screenView.top) * view.height / screenView.height;
      function measuredBox(element) {
        const box = element.getBoundingClientRect();
        return { left: toX(box.left), right: toX(box.right), top: toY(box.top), bottom: toY(box.bottom) };
      }
      const edgePixel = Math.max(view.width / screenView.width, view.height / screenView.height);
      const canvas = root.ownerDocument.createElement("canvas").getContext("2d");
      if (fixedFont && !canvas) return;
      function glyphBox(element, matrix, fallback) {
        if (!canvas) return fallback;
        const span = element.firstElementChild;
        if (span && (element.children.length !== 1 || span.localName !== "tspan" ||
            span.children.length || span.textContent !== element.textContent)) return fallback;
        const glyph = span || element;
        if (!glyph.getNumberOfChars()) return fallback;
        const style = global.getComputedStyle(glyph);
        canvas.font = [style.fontStyle, style.fontWeight, style.fontSize, style.fontFamily].join(" ");
        const metrics = canvas.measureText(element.textContent);
        const { actualBoundingBoxLeft: left, actualBoundingBoxRight: right,
          actualBoundingBoxAscent: ascent, actualBoundingBoxDescent: descent } = metrics;
        if (!(left + right > 0 && ascent + descent > 0)) return fallback;
        const start = glyph.getStartPositionOfChar(0);
        const corners = [
          point(start.x - left, start.y - ascent, matrix), point(start.x + right, start.y - ascent, matrix),
          point(start.x - left, start.y + descent, matrix), point(start.x + right, start.y + descent, matrix),
        ];
        const margin = edgePixel / 2;
        return {
          left: Math.min(...corners.map(p => p.x)) - margin, right: Math.max(...corners.map(p => p.x)) + margin,
          top: Math.min(...corners.map(p => p.y)) - margin, bottom: Math.max(...corners.map(p => p.y)) + margin,
        };
      }
      function condensedGlyphs(element, matrix) {
        const glyphs = [];
        const walker = root.ownerDocument.createTreeWalker(element, global.NodeFilter.SHOW_TEXT);
        let index = 0;
        for (let child = walker.nextNode(); child; child = walker.nextNode()) {
          const style = global.getComputedStyle(child.parentElement);
          canvas.font = [style.fontStyle, style.fontWeight, style.fontSize, style.fontFamily].join(" ");
          for (const character of child.data) {
            const start = element.getStartPositionOfChar(index++);
            const ink = canvas.measureText(character);
            const corners = [
              point(start.x - ink.actualBoundingBoxLeft, start.y - ink.actualBoundingBoxAscent, matrix),
              point(start.x + ink.actualBoundingBoxRight, start.y - ink.actualBoundingBoxAscent, matrix),
              point(start.x - ink.actualBoundingBoxLeft, start.y + ink.actualBoundingBoxDescent, matrix),
              point(start.x + ink.actualBoundingBoxRight, start.y + ink.actualBoundingBoxDescent, matrix),
            ];
            const margin = edgePixel / 2;
            glyphs.push({
              left: Math.min(...corners.map(p => p.x)) - margin, right: Math.max(...corners.map(p => p.x)) + margin,
              top: Math.min(...corners.map(p => p.y)) - margin, bottom: Math.max(...corners.map(p => p.y)) + margin,
            });
          }
        }
        return glyphs;
      }
      const labels = new Map(), carboxyls = new Set(), occupied = [], bonds = [], rings = [];
      for (const element of root.querySelectorAll('text[data-namelecule-role="label"], line, [data-gps-vertex]')) {
        const transform = element.getScreenCTM();
        if (!transform) continue;
        const matrix = inverse.multiply(transform);
        if (element.localName === "line") {
          const a = point(element.x1.baseVal.value, element.y1.baseVal.value, matrix);
          const b = point(element.x2.baseVal.value, element.y2.baseVal.value, matrix);
          const style = global.getComputedStyle(element);
          const stroke = parseFloat(style.strokeWidth);
          const scale = style.vectorEffect === "non-scaling-stroke" ? edgePixel :
            Math.max(Math.hypot(matrix.a, matrix.b), Math.hypot(matrix.c, matrix.d));
          // Include the antialiased edge of the visible stroke at the current zoom.
          const markStroke = skeletal ? skeletalMarkStroke(displayScale) : stroke;
          const halfWidth = (Number.isFinite(markStroke) ? markStroke * scale / 2 : 0) + edgePixel / 2;
          bonds.push({ a, b, halfWidth });
          continue;
        }
        if (element.hasAttribute("data-gps-vertex")) {
          if (root.dataset.gpsRepresentation === "chn") continue;
          const center = point(element.cx.baseVal.value, element.cy.baseVal.value, matrix);
          const marker = element.nextElementSibling;
          const ring = point(marker.cx.baseVal.value, marker.cy.baseVal.value, matrix);
          const radius = marker.r.baseVal.value + 2.25 * edgePixel;
          labels.set(Number(element.dataset.nameleculeAtom), { center, ring, radius });
          rings.push({ x:ring.x, y:ring.y, radius });
          continue;
        }
        const box = measuredBox(element);
        if (fixedFont) {
          const glyphs = condensedGlyphs(element, matrix);
          occupied.push(...glyphs);
          const carbon = glyphs[Number(element.dataset.gpsCarbonCharacter)];
          if (carbon) {
            const id = Number(element.dataset.nameleculeAtom);
            if (root.dataset.gpsRepresentation === "chn") {
              const center = { x: (carbon.left + carbon.right) / 2, y: (carbon.top + carbon.bottom) / 2 };
              labels.set(id, { center, ring: center, radius: 0 });
            } else labels.set(id, carbon);
          }
          continue;
        }
        occupied.push(glyphBox(element, matrix, box));
        if (element.hasAttribute("data-gps-atom")) {
          // A condensed label occupies its full box, but the number belongs to its C glyph.
          const character = element.dataset.gpsCarbonCharacter;
          let anchor = box;
          if (character !== undefined) {
            const glyph = element.getExtentOfChar(Number(character));
            const a = point(glyph.x, glyph.y, matrix), b = point(glyph.x + glyph.width, glyph.y + glyph.height, matrix);
            anchor = { left: a.x, top: a.y, right: b.x, bottom: b.y };
          }
          const id = Number(element.dataset.gpsAtom);
          const carbon = element.querySelector("[data-gps-chain-glyph]");
          if (carbon) {
            anchor = glyphBox(carbon, inverse.multiply(carbon.getScreenCTM()), anchor);
            carboxyls.add(id);
          }
          labels.set(id, anchor);
        }
      }
      const plates = [...root.querySelectorAll("[data-gps-carbon-plate].nl-gps-path-backplate")].map(plate => {
        const previous = plate.width.baseVal.value;
        const x = plate.x.baseVal.value+previous/2, y = plate.y.baseVal.value+previous/2;
        const fitted = Number(plate.dataset.gpsCarbonPlateFitted);
        const baseline = Math.min(fitted, Number(plate.dataset.gpsCarbonPlateBaseline));
        if (previous !== fitted) setCarbonPlate(plate,fitted,x,y);
        const expanded = measuredBox(plate);
        const ratio = fitted ? (fitted-baseline)/(2*fitted) : 0;
        const dx = (expanded.right-expanded.left)*ratio, dy = (expanded.bottom-expanded.top)*ratio;
        const minimum = {left:expanded.left+dx,right:expanded.right-dx,top:expanded.top+dy,bottom:expanded.bottom-dy};
        return {plate,x,y,fitted,baseline,expanded,minimum};
      });
      const overlaps = (a,b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      const canRetreat = !retreat && plates.some(({fitted,baseline})=>fitted > baseline);
      const placements = [];
      function finishPlates() {
        if (!retreat) return;
        for (const {plate,x,y,fitted,baseline,expanded} of plates) {
          if (fitted <= baseline) continue;
          const cx = (expanded.left+expanded.right)/2, cy = (expanded.top+expanded.bottom)/2;
          const halfWidth = (expanded.right-expanded.left)/2, halfHeight = (expanded.bottom-expanded.top)/2;
          let limit = 1;
          for (const ink of placements) {
            if (!overlaps(expanded,ink)) continue;
            const dx = Math.max(ink.left-cx,cx-ink.right,0), dy = Math.max(ink.top-cy,cy-ink.bottom,0);
            limit = Math.min(limit,Math.max(dx/halfWidth,dy/halfHeight));
          }
          if (limit < 1) setCarbonPlate(plate,Math.max(baseline,fitted*limit),x,y);
        }
      }
      function isAvailable(layoutBox, inkBox) {
        return layoutBox.left >= view.x && layoutBox.right <= view.x + view.width &&
          layoutBox.top >= view.y && layoutBox.bottom <= view.y + view.height &&
          !occupied.some(other => overlaps(inkBox,other)) &&
          !plates.some(plate => overlaps(inkBox,retreat ? plate.minimum : plate.expanded)) &&
          !bonds.some(bond => bondInterval(inkBox, bond)) && !rings.some(({x,y,radius}) =>
            Math.hypot(Math.max(inkBox.left - x, x - inkBox.right, 0),
              Math.max(inkBox.top - y, y - inkBox.bottom, 0)) < radius);
      }
      // Keep placements in selection order so adding a label never moves an earlier one.
      if (!group) {
        group = root.ownerDocument.createElementNS(root.namespaceURI, "g");
        group.setAttribute("aria-hidden", "true");
        group.setAttribute("pointer-events", "none");
        group.setAttribute("data-gps-numbers", "");
        root.append(group);
      }
      function numberFor(value, atom, x, y) {
        let number = group.querySelector('[data-gps-number="' + value + '"]');
        if (!number) {
          number = root.ownerDocument.createElementNS(root.namespaceURI, "text");
          Object.entries({ x, y, fill: "#0b716c", "font-weight": "750", "text-anchor": "middle",
            "dominant-baseline": "alphabetic", "data-gps-number": value })
            .forEach(([key, val]) => number.setAttribute(key, val));
          number.textContent = value;
          group.append(number);
        }
        number.setAttribute("font-size", size);
        number.dataset.gpsNumberAtom = atom;
        return number;
      }
      if (skeletal) {
        const shifted = (box, dx, dy) => ({ left:box.left+dx, right:box.right+dx, top:box.top+dy, bottom:box.bottom+dy });
        // Rank close placements around each C. Recover from greedy conflicts
        // without moving the molecule or changing typographic size.
        const angles = Array.from({length:24}, (_, index) => Math.PI / 2 + (index % 2 ? 1 : -1) * Math.ceil(index / 2) * Math.PI / 12);
        const items = path.map((atom, i) => {
          const anchor = labels.get(atom);
          if (!anchor) return null;
          const { center, ring, radius } = anchor;
          const number = numberFor(String(i+1), atom, center.x, center.y);
          const x = Number(number.getAttribute("x")), y = Number(number.getAttribute("y"));
          const layout = measuredBox(number);
          const ink = glyphBox(number, inverse.multiply(number.getScreenCTM()), layout);
          const midX = (ink.left+ink.right)/2, midY = (ink.top+ink.bottom)/2;
          const width = (ink.right-ink.left)/2, height = (ink.bottom-ink.top)/2;
          const gap = Math.max(1.6*edgePixel, size*.13);
          const candidates = [];
          for (let step=0; step<=10; step++) {
            for (const angle of angles) {
              const ux=Math.cos(angle), uy=Math.sin(angle);
              const distance = radius + Math.abs(ux)*width + Math.abs(uy)*height + gap + step*gap*.62;
              const dx = ring.x + ux*distance-midX, dy = ring.y + uy*distance-midY;
              const paint = shifted(ink, dx, dy);
              if (isAvailable(shifted(layout, dx, dy), paint))
                candidates.push({x:x+dx,y:y+dy,paint,dist:Math.hypot(ring.x+ux*distance-center.x,ring.y+uy*distance-center.y)});
            }
          }
          // The generation order breaks ties in favor of a common lower baseline.
          candidates.sort((a,b)=>Math.round(a.dist*100)-Math.round(b.dist*100));
          return {number,candidates};
        }).filter(Boolean);
        const placed = [];
        let remaining = 12000;
        function place(index) {
          if (index === items.length) return true;
          if (--remaining < 0) return false;
          for (const candidate of items[index].candidates) {
            if (placed.some(old => overlaps(old.paint,candidate.paint))) continue;
            placed.push(candidate);
            if (place(index+1)) return true;
            placed.pop();
            if (remaining < 0) break;
          }
          return false;
        }
        const complete = items.length === path.length && place(0);
        root.toggleAttribute("data-gps-unplaced-number", !complete);
        if (!complete) {
          group.remove();
          if (canRetreat) drawNumbers(root,path,emphasis,true);
          else if (emphasis > 1) drawNumbers(root,path,1,retreat);
          return;
        }
        for (const [i, {number}] of items.entries()) {
          number.setAttribute("x",placed[i].x);
          number.setAttribute("y",placed[i].y);
          placements.push(placed[i].paint);
        }
        finishPlates();
        return;
      }
      for (const [i, atom] of path.entries()) {
        const box = labels.get(atom);
        if (!box) continue;
        const value = String(i + 1), gap = size * 0.16;
        const number = numberFor(value, atom, (box.left+box.right)/2, (box.top+box.bottom)/2);
        const originX = Number(number.getAttribute("x")), originY = Number(number.getAttribute("y"));
        const layout = measuredBox(number);
        const matrix = inverse.multiply(number.getScreenCTM());
        // Font line boxes include blank space. Use the visible glyph for collisions,
        // while keeping the typographic box for spacing and viewport containment.
        const ink = glyphBox(number, matrix, layout);
        const inkWidth = layout.right - layout.left, inkHeight = layout.bottom - layout.top;
        const right = box.right + Math.min(gap, Math.max(0, view.x + view.width - inkWidth - box.right));
        // A shared vertical anchor keeps numbers on the same baseline for aligned C.
        const lower = box.bottom + gap + layout.top - originY;
        const center = (box.top + box.bottom) / 2;
        const step = gap / 2;
        const maxRight = Math.floor((view.x + view.width - inkWidth - right) / step);
        const maxDown = Math.floor((view.y + view.height - inkHeight - lower) / step);
        const maxUp = Math.min(Math.floor((lower - view.y) / step), Math.floor((lower + inkHeight / 2 - center) / step));
        let placed = false;
        function placeAt(left, top, acceptsInk) {

          const shiftX = left - layout.left, shiftY = top - layout.top;
          const space = { left, top, right: left + inkWidth, bottom: top + inkHeight };
          const shiftedInk = { left: ink.left + shiftX, right: ink.right + shiftX,
            top: ink.top + shiftY, bottom: ink.bottom + shiftY };
          if (!acceptsInk(shiftedInk) || !isAvailable(space, shiftedInk)) return false;
          number.setAttribute("x", originX + shiftX);
          number.setAttribute("y", originY + shiftY);
          const painted = measuredBox(number);
          const paintedInk = glyphBox(number, matrix, painted);
          if (!isAvailable(painted, paintedInk) || !acceptsInk(paintedInk)) return false;
          occupied.push(paintedInk);
          placements.push(paintedInk);
          return true;
        }
        if (fixedFont) {
          const style = global.getComputedStyle(number);
          canvas.font = [style.fontStyle, style.fontWeight, style.fontSize, style.fontFamily].join(" ");
          const digits = canvas.measureText("0123456789");
          const inkCenter = (ink.left + ink.right) / 2;
          const horizontal = (box.left + box.right) / 2 - inkCenter + layout.left;
          // Use one digit ascent for the whole drawing, even when individual digits
          // have different ink heights. Parallel C glyphs thus share a baseline.
          const below = box.bottom + gap + digits.actualBoundingBoxAscent + layout.top - originY;
          const above = box.top - gap - digits.actualBoundingBoxDescent + layout.top - originY;
          const near = Math.ceil(size * 0.65 / step);
          const away = Math.ceil(size * 4 / step);
          const separated = candidate => Math.hypot(
            Math.max(0, box.left - candidate.right, candidate.left - box.right),
            Math.max(0, box.top - candidate.bottom, candidate.top - box.bottom)
          ) >= gap * 0.55;
          for (const baseline of [below, above]) {
            for (let dx = 0; dx <= near && !placed; dx++) {
              placed = placeAt(horizontal + dx * step, baseline, separated) ||
                (dx > 0 && placeAt(horizontal - dx * step, baseline, separated));
            }
          }
          for (let radius = 1; radius <= away && !placed; radius++) {
            for (let dy = 0; dy <= radius && !placed; dy++) {
              const dx = (radius - dy) * step;
              const y = dy * step;
              placed = placeAt(horizontal + dx, below + y, separated) ||
                (dx > 0 && placeAt(horizontal - dx, below + y, separated)) ||
                placeAt(horizontal + dx, above - y, separated) ||
                (dx > 0 && placeAt(horizontal - dx, above - y, separated));
            }
          }
          if (!placed) {
            if (canRetreat) {
              group.remove();
              drawNumbers(root,path,emphasis,true);
              return;
            }
            number.remove();
          }
          continue;
        }
        function tryPosition(dx, dy) {
          return placeAt(right + dx * step, lower + dy * step, candidate =>
            candidate.left >= box.right && (carboxyls.has(atom) ? candidate.top >= box.bottom :
              (candidate.top + candidate.bottom) / 2 > center));
        }
        // Prefer a nearby position on the same baseline before moving vertically.
        if (!placed && maxUp >= 0 && maxDown >= 0) {
          const maxLeft = Math.floor((ink.left + right - layout.left - box.right) / step);
          for (let dx = 0; dx <= Math.max(maxLeft, 2) && !placed; dx++) {
            placed = (dx <= maxLeft && tryPosition(-dx, 0)) ||
              (dx > 0 && dx <= Math.min(maxRight, 2) && tryPosition(dx, 0));
          }
        }
        // Search outward by distance in the lower-right region only.
        const availableDistance = maxRight + Math.max(maxDown, maxUp);
        const maxDistance = fixedFont || root.dataset.gpsOriginalViewWidth ? availableDistance :
          Math.min(Math.ceil(size * 2 / step), availableDistance);
        for (let distance = 0; distance <= maxDistance && !placed; distance++) {
          for (let dx = 0; dx <= Math.min(maxRight, distance) && !placed; dx++) {
            const dy = distance - dx;
            for (const offset of dy ? [dy, -dy] : [0]) {
              if (offset > maxDown || offset < -maxUp) continue;
              if (!tryPosition(dx, offset)) continue;
              placed = true;
              break;
            }
          }
        }
        if (!placed && canRetreat) {
          group.remove();
          drawNumbers(root,path,emphasis,true);
          return;
        }
        if (!placed && emphasis > 1) {
          group.remove();
          drawNumbers(root,path,1,retreat);
          return;
        }
        if (!placed && !fixedFont && !root.dataset.gpsOriginalViewWidth) {
          // Reserve extra room below and to the right only for a tight drawing.
          root.dataset.gpsOriginalViewWidth = String(view.width);
          root.setAttribute("viewBox", [view.x, view.y, view.width + size * 4, view.height + size * 4].join(" "));
          group.remove();
          drawNumbers(root,path,1,retreat);
          return;
        }
        if (!placed) number.remove();
      }
      finishPlates();
    }
    function referenceBonds(entry) {
      const pairs = new Set((entry.numberedChains[0] || []).slice(1).map((atom, i) => {
        const previous = entry.numberedChains[0][i];
        return [Math.min(previous, atom), Math.max(previous, atom)].join(":");
      }));
      return entry.snapshot.bonds.filter(({ a, b, order }) => order === 1 &&
        pairs.has([Math.min(a, b), Math.max(a, b)].join(":"))).map(({ id }) => id);
    }

    function setPresentationWidth(svg) {
      const cap = Number(svg.dataset.gpsVisualScale);
      if (cap > 0) svg.style.setProperty("--nl-gps-presentation-width", (cap * svg.viewBox.baseVal.width) + "px");
    }

    function drawingMetrics(svg, inkOnly = false) {
      const inverse = svg.getScreenCTM()?.inverse();
      const label = svg.querySelector('text[data-gps-atom]');
      const labelMatrix = label?.getScreenCTM();
      if (!inverse || (!labelMatrix && !fixedFrameFont(svg))) return null;
      const matrix = labelMatrix && inverse.multiply(labelMatrix);
      const font = fixedFrameFont(svg) ||
        parseFloat(global.getComputedStyle(label).fontSize) * Math.hypot(matrix.a, matrix.b);
      if (!(font > 0)) return null;
      const bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
      const visible = 'line, text[data-namelecule-role="label"]';
      for (const element of svg.querySelectorAll(inkOnly ? visible : visible + ', rect[data-namelecule-role="backplate"]')) {
        const part = element.getScreenCTM();
        if (!part) continue;
        const transform = inverse.multiply(part);
        const { x, y, width, height } = element.getBBox();
        for (const [px, py] of [[x, y], [x + width, y], [x, y + height], [x + width, y + height]]) {
          const point = new global.DOMPoint(px, py).matrixTransform(transform);
          bounds.left = Math.min(bounds.left, point.x);
          bounds.top = Math.min(bounds.top, point.y);
          bounds.right = Math.max(bounds.right, point.x);
          bounds.bottom = Math.max(bounds.bottom, point.y);
        }
      }
      if (!Object.values(bounds).every(Number.isFinite)) return null;
      return { font, bounds };
    }

    function prepareCondensedFrame(svg, { font, bounds }) {
      // Reserve space in advance for locants and selection strokes. Redrawing
      // the numbers must not grow the frame or change molecular scale.
      const digits = String(svg.querySelectorAll("[data-gps-atom]").length).length;
      const xPadding = font * 0.6 * digits;
      const yPadding = font * 1.3;
      const width = bounds.right - bounds.left + 2 * xPadding;
      const height = bounds.bottom - bounds.top + 2 * yPadding;
      svg.dataset.gpsCondensedFontSize = String(font);
      svg.setAttribute("viewBox", [bounds.left - xPadding, bounds.top - yPadding, width, height].join(" "));
      svg.setAttribute("width", String(width));
      svg.setAttribute("height", String(height));
    }

    function fitAlternateScale(svg, boxes, review = false) {
      if (skeletalForm(svg)) {
        const view = svg.viewBox.baseVal;
        const viewport = boxes.filter(box => box.width && box.height);
        const available = Math.min(...viewport.flatMap(box => [box.width / view.width, box.height / view.height]));
        const expanded = expandedVisuals.get(loadedSVG);
        let target = 1.32 * 1.1;
        if (expanded && viewport.length && svg.dataset.gpsChemicalWidth > 0) {
          const reference = Math.min(expanded.cap, ...viewport.flatMap(box =>
            [box.width / (review ? expanded.reviewWidth : expanded.width),
              box.height / (review ? expanded.reviewHeight : expanded.height)]));
          const span = (expanded.bounds.right - expanded.bounds.left) * reference;
          const labelLimit = svg.querySelector('text[data-namelecule-role="label"]') ?
            expanded.font * expanded.cap / fixedFrameFont(svg) : Infinity;
          target = Math.max(target, Math.min(span / Number(svg.dataset.gpsChemicalWidth), labelLimit));
        }
        svg.dataset.gpsVisualScale = String(Math.min(target, available));
        setPresentationWidth(svg);
        return;
      }
      const expanded = expandedVisuals.get(loadedSVG);
      const font = Number(svg.dataset.gpsCondensedFontSize);
      if (!expanded || !font || boxes.some(box => !box.width || !box.height)) return;
      const { cap, width, height, reviewWidth, reviewHeight } = expanded;
      const scale = Math.min(cap, ...boxes.flatMap(box => [
        box.width / (review ? reviewWidth : width), box.height / (review ? reviewHeight : height),
      ]));
      svg.dataset.gpsVisualScale = String(scale * expanded.font / font);
      setPresentationWidth(svg);
    }

    function calibrateDrawing(svg, entry, source) {
      const inverse = svg.getScreenCTM()?.inverse();
      const font = Number(svg.dataset.gpsCondensedFontSize) ||
        Number(svg.dataset.uniformAtomFontPixels) * svg.viewBox.baseVal.width / Number(svg.getAttribute("width"));
      if (!inverse || !(font > 0)) return;
      const lines = [...svg.querySelectorAll("line")];
      const ids = referenceBonds(entry);
      const indices = referenceStrokes.get(source);
      const references = indices ? indices.map(index => lines[index]).filter(Boolean) :
        lines.filter(line => ids.includes(Number(line.dataset.gpsBond)));
      const lengths = references.map(line => {
        line.dataset.gpsReferenceBond = "";
        const matrix = inverse.multiply(line.getScreenCTM());
        const a = new global.DOMPoint(line.x1.baseVal.value, line.y1.baseVal.value).matrixTransform(matrix);
        const z = new global.DOMPoint(line.x2.baseVal.value, line.y2.baseVal.value).matrixTransform(matrix);
        return Math.hypot(z.x - a.x, z.y - a.y);
      }).filter(length => Number.isFinite(length) && length > 0).sort((a, b) => a - b);
      const middle = Math.floor(lengths.length / 2);
      const reference = lengths.length % 2 ? lengths[middle] : (lengths[middle - 1] + lengths[middle]) / 2;
      const cap = (reference > 0 ? Math.min(24 / font, 52 / reference) : 20 / font) * 1.1;
      svg.dataset.gpsVisualScale = String(cap);
      svg.dataset.gpsScaleBasis = reference > 0 ? "bond" : "symbol";
      setPresentationWidth(svg);
    }

    function setCarbonPlate(plate, side, x, y) {
      for (const [key,value] of Object.entries({x:x-side/2,y:y-side/2,width:side,height:side,rx:side*.07})) {
        plate.setAttribute(key,value);
      }
    }

    function carbonPlates(root, chosen, atoms) {
      const representation = drawingForm(root);
      if (representation === "skeletal") return;
      const canvas = root.ownerDocument.createElement("canvas").getContext("2d");
      const screen = root.getScreenCTM();
      if (!canvas || !screen) return;
      const inverse = screen.inverse();
      const anchors = [], glyphs = [], bonds = [];
      const ox = Math.hypot(inverse.a,inverse.b), oy = Math.hypot(inverse.c,inverse.d);
      const pixel = Math.max(ox,oy);
      function point(x,y,matrix) {
        return new global.DOMPoint(x,y).matrixTransform(matrix);
      }
      function box(left,top,right,bottom,matrix) {
        const corners = [point(left,top,matrix),point(left,bottom,matrix),
          point(right,top,matrix),point(right,bottom,matrix)];
        return {left:Math.min(...corners.map(p=>p.x)),right:Math.max(...corners.map(p=>p.x)),
          top:Math.min(...corners.map(p=>p.y)),bottom:Math.max(...corners.map(p=>p.y))};
      }
      for (const label of root.querySelectorAll('text[data-namelecule-role="label"][data-namelecule-atom]')) {
        const id = Number(label.dataset.nameleculeAtom);
        const carbon = label.querySelector("[data-gps-carbon-glyph]") ||
          (representation === "expanded" && label.textContent.trim() === "C" ? label : null);
        const character = Number(label.dataset.gpsCarbonCharacter || 0);
        const count = label.getNumberOfChars();
        if (!count) continue;
        const projection = label.getScreenCTM();
        if (!projection) continue;
        const matrix = inverse.multiply(projection);
        const walker = root.ownerDocument.createTreeWalker(label, global.NodeFilter.SHOW_TEXT);
        let index = 0;
        for (let child = walker.nextNode(); child; child = walker.nextNode()) {
          const type = global.getComputedStyle(child.parentElement);
          for (const text of child.data) {
            if (index >= count) break;
            const start = label.getStartPositionOfChar(index);
            const isCarbon = carbon && index === character && Object.hasOwn(atoms,id);
            canvas.font = [type.fontStyle,isCarbon ? 800 : type.fontWeight,type.fontSize,type.fontFamily].join(" ");
            const ink = canvas.measureText(text);
            const left = start.x-ink.actualBoundingBoxLeft, right = start.x+ink.actualBoundingBoxRight;
            const top = start.y-ink.actualBoundingBoxAscent, bottom = start.y+ink.actualBoundingBoxDescent;
            const bounds = box(left,top,right,bottom,matrix);
            if (right > left && bottom > top) glyphs.push(bounds);
            if (isCarbon) {
              const x = (left+right)/2, y = (top+bottom)/2;
              const extent = label.getExtentOfChar(index);
              const before = index ? label.getExtentOfChar(index-1) : null;
              const after = index+1<count ? label.getExtentOfChar(index+1) : null;
              const half = Math.min(Math.max(right-left,bottom-top)*.525,extent.width*.49,
                before ? (x-before.x-before.width)*.98 : Infinity,after ? (after.x-x)*.98 : Infinity);
              if (half > 0 && Number.isFinite(x+y)) anchors.push({id,label,x,y,half,matrix,bounds});
            }
            index++;
          }
        }
      }
      const masks = [...root.querySelectorAll('rect[data-namelecule-role="backplate"]')].flatMap(rect => {
        const style = global.getComputedStyle(rect);
        if (style.fill !== "rgb(255, 255, 255)" || style.fillOpacity !== "1" || style.opacity !== "1") return [];
        const projection = rect.getScreenCTM();
        if (!projection) return [];
        const {x,y,width,height} = rect.getBBox();
        return [{rect, bounds:box(x,y,x+width,y+height,inverse.multiply(projection))}];
      });
      for (const line of root.querySelectorAll('line')) {
        const style = global.getComputedStyle(line);
        const stroke = parseFloat(style.strokeWidth);
        if (style.stroke === "none" || !stroke) continue;
        const projection = line.getScreenCTM();
        if (!projection) continue;
        const matrix = inverse.multiply(projection);
        const scale = style.vectorEffect === "non-scaling-stroke" ? pixel :
          Math.max(Math.hypot(matrix.a,matrix.b),Math.hypot(matrix.c,matrix.d));
        const a = point(line.x1.baseVal.value,line.y1.baseVal.value,matrix);
        const b = point(line.x2.baseVal.value,line.y2.baseVal.value,matrix);
        const halfWidth = stroke*scale/2;
        // The source uses opaque atom backplates to mask the ends of lines.
        // Exclude only the portions fully covered by a later painted backplate.
        let visible = [[0,1]];
        for (const {rect,bounds} of masks) {
          if (!(line.compareDocumentPosition(rect) & global.Node.DOCUMENT_POSITION_FOLLOWING)) continue;
          const hidden = bondInterval(bounds,{a,b,halfWidth:-halfWidth});
          if (!hidden) continue;
          const [low,high] = hidden;
          visible = visible.flatMap(([start,end]) => {
            if (start >= high || end <= low) return [[start,end]];
            const parts = [];
            if (start < low) parts.push([start,low]);
            if (end > high) parts.push([high,end]);
            return parts;
          });
        }
        const at = part => ({x:a.x+(b.x-a.x)*part,y:a.y+(b.y-a.y)*part});
        const cover = masks.filter(({rect})=>line.compareDocumentPosition(rect)&global.Node.DOCUMENT_POSITION_FOLLOWING);
        for (const [start,end] of visible) bonds.push({a:at(start),b:at(end),halfWidth,cover});
      }
      const baseline = 2*Math.min(...anchors.map(({half})=>half));
      const desired = baseline*1.225;
      const view = root.viewBox.baseVal;
      for (const {id,label,x,y,matrix,bounds} of anchors) {
        function fits(side) {
          const radius = side/2;
          const plate = box(x-radius,y-radius,x+radius,y+radius,matrix);
          const gap = pixel*.25;
          return plate.left >= view.x && plate.top >= view.y &&
            plate.right <= view.x+view.width && plate.bottom <= view.y+view.height &&
            !glyphs.some(glyph=>glyph !== bounds && plate.left < glyph.right+gap &&
              plate.right > glyph.left-gap && plate.top < glyph.bottom+gap && plate.bottom > glyph.top-gap) &&
            !bonds.some(bond=>bondInterval(plate,bond) && !bond.cover.some(({bounds})=>
              plate.left >= bounds.left && plate.right <= bounds.right &&
              plate.top >= bounds.top && plate.bottom <= bounds.bottom));
        }
        let side = desired;
        if (!fits(side)) {
          let low = 0, high = desired;
          for (let step=0;step<12;step++) {
            const middle = (low+high)/2;
            if (fits(middle)) low = middle;
            else high = middle;
          }
          side = low;
        }
        const plate = global.document.createElementNS(label.namespaceURI,"rect");
        plate.dataset.gpsCarbonPlate = id;
        plate.dataset.gpsCarbonPlateBaseline = String(baseline);
        plate.dataset.gpsCarbonPlateFitted = String(side);
        plate.dataset.gpsAtomStatus = atoms[id];
        plate.classList.toggle("nl-gps-path-backplate",chosen.has(id));
        if (label.hasAttribute("transform")) plate.setAttribute("transform",label.getAttribute("transform"));
        plate.setAttribute("aria-hidden","true");
        setCarbonPlate(plate,side,x,y);
        const previous = label.previousElementSibling;
        if (representation === "chn" && previous?.hasAttribute("data-gps-vertex")) previous.before(plate);
        else label.before(plate);
      }
    }

    function drawingState(entry, roundState, diagnosis, readOnly) {
      const path = roundState.path.slice();
      const chosen = new Map(path.map((id,index) => [id,index + 1]));
      const chain = diagnosis?.criteria.find(row => row.id === "chain");
      const atoms = {};
      for (const id of entry.carbonIds) {
        if (!chosen.has(id) || !chain || chain.status === "neutral") atoms[id] = "neutral";
        else if (chain.status === "correct" || entry.acceptedPaths.every(route => route.includes(id))) atoms[id] = "correct";
        else atoms[id] = entry.acceptedPaths.some(route => route.includes(id)) ? "neutral" : "incorrect";
      }
      return Object.freeze({ moleculeId: entry.moleculeId, graphSHA256: entry.sourceSHA256, attempts: roundState.attempts,
        path: Object.freeze(path), atoms: Object.freeze(atoms), locked: roundState.solved || readOnly,
        submitted: roundState.submitted, direction: diagnosis?.criteria.find(row => row.id === "direction")?.status || "neutral" });
    }

    function mountModel(drawing, entry, select, refresh) {
      const view = drawing.mount(drawing.model, entry.carbonIds, select, refresh);
      threeDSurfaces.set(view.element, { drawing, view });
      return view;
    }

    function stopDrawingZoom(area) {
      zoomControllers.get(area)?.stop();
      zoomControllers.delete(area);
    }

    function attachDrawingZoom(area, svg, saved, key, refreshMarks, initial) {
      stopDrawingZoom(area);
      const tools = node("div","nl-gps-2d-tools");
      tools.setAttribute("role","group");
      tools.setAttribute("aria-label","Μέγεθος μοριακής αναπαράστασης");
      let scale = saved.get(key) ?? initial?.get(key) ?? 1;
      let geometry;
      function apply() {
        if (!svg.isConnected || !area.clientWidth || !area.clientHeight) return;
        svg.style.removeProperty("transform");
        const view=svg.getBoundingClientRect(), room=area.getBoundingClientRect();
        const left=room.left+5, right=room.right-5;
        const top=tools.getBoundingClientRect().bottom+3, bottom=room.bottom-4;
        const x=view.x+view.width/2, y=view.y+view.height/2;
        const ink=[...svg.querySelectorAll('line, text[data-namelecule-role="label"], [data-gps-vertex-mark]')]
          .map(e=>e.getBoundingClientRect()).filter(r=>r.width || r.height);
        const matrix=svg.getScreenCTM(), frame=svg.viewBox.baseVal;
        if (!ink.length || !view.width || !view.height || !matrix) return;
        // Locants are laid out inside the viewBox. Reserve that frame even before
        // atoms are picked so adding numbers or emphasis cannot change zoom.
        const first=new global.DOMPoint(frame.x,frame.y).matrixTransform(matrix);
        const last=new global.DOMPoint(frame.x+frame.width,frame.y+frame.height).matrixTransform(matrix);
        const fit=Math.min(2.4,
          (x-room.left)/Math.max(1,x-first.x),
          (room.right-x)/Math.max(1,last.x-x),
          (y-top)/Math.max(1,y-first.y),
          (room.bottom-y)/Math.max(1,last.y-y),
          (x-left)/Math.max(1,x-Math.min(...ink.map(r=>r.left))),
          (right-x)/Math.max(1,Math.max(...ink.map(r=>r.right))-x),
          (y-top)/Math.max(1,y-Math.min(...ink.map(r=>r.top))),
          (bottom-y)/Math.max(1,Math.max(...ink.map(r=>r.bottom))-y));
        const displayed=Math.max(.2,Math.min(scale,fit));
        const atomSpan = Math.max(
          Math.max(...ink.map(part=>part.right))-Math.min(...ink.map(part=>part.left)),
          Math.max(...ink.map(part=>part.bottom))-Math.min(...ink.map(part=>part.top)));
        geometry = {atomSpan,fit,displayed};
        svg.style.transform = "scale("+displayed+")";
        svg.dataset.gpsZoomScale = displayed.toFixed(5);
        refreshMarks?.();
        for (const control of tools.children) {
          control.setAttribute("aria-disabled",String(control.dataset.gpsZoom === "in" ?
            displayed>=fit-.005 : scale<=(initial?.has(key) ? .2 : .60)));
        }
      }
      for (const [label,text,step] of [["Σμίκρυνση","−",-.12],["Μεγέθυνση","+",.12]]) {
        const control=button(text,"nl-quiz-button secondary",()=>{
          if (control.getAttribute("aria-disabled")==="true") return;
          scale=Math.max(initial?.has(key) ? .2 : .60,
            Math.min(2.4,Number(svg.dataset.gpsZoomScale)*Math.exp(step)));
          saved.set(key,scale);
          apply();
        });
        control.dataset.gpsZoom = step > 0 ? "in" : "out";
        control.setAttribute("aria-label",label+" συντακτικού τύπου");
        control.title=label;
        tools.append(control);
      }
      area.append(tools);
      const observer=new global.ResizeObserver(apply);
      observer.observe(area);
      zoomControllers.set(area,{
        apply,
        opticalSize() {
          if (!geometry || !svg.checkVisibility({opacityProperty:true,visibilityProperty:true})) return null;
          const {atomSpan,fit,displayed} = geometry;
          return {span:atomSpan*displayed,maximum:atomSpan*fit,personal:saved.has(key)};
        },
        seedOpticalSize(span) {
          if (!initial || !geometry?.atomSpan || saved.has(key)) return;
          scale = Math.max(.2,Math.min(2.4,span/geometry.atomSpan));
          initial.set(key,scale);
          apply();
        },
        stop(){observer.disconnect();tools.remove();}
      });
      apply();
    }

    function updateSVG(svgHost, entry, frame, readOnly, drawing, savedZoom, onSelect, initialZoom) {
      stopNumberLayout(svgHost);
      const root = global.document.importNode(drawing, true);
      const form = formLabels[drawingForm(root)];
      svgHost.setAttribute("aria-label", frame.locked ? form + " τύπος με την αρίθμηση της υποβολής." :
        form + " τύπος. Επίλεξε άτομα C με τη σειρά της αρίθμησης.");
      svgHost.replaceChildren(root);
      const condensed = drawingForm(root) === "condensed";
      const alternate = drawingForm(root) !== "expanded";
      const metrics = alternate || !expandedVisuals.has(drawing) ? drawingMetrics(root) : null;
      if (condensed && metrics) prepareCondensedFrame(root, metrics);
      if (skeletalForm(root) && metrics) {
        const { left, top, right, bottom } = metrics.bounds;
        const padding = 29;
        root.dataset.gpsChemicalWidth = String(right-left);
        const width = right - left + 2 * padding;
        const height = bottom - top + 2 * padding;
        root.setAttribute("viewBox", [left - padding, top - padding, width, height].join(" "));
        root.setAttribute("width", width);
        root.setAttribute("height", height);
      }
      if (!skeletalForm(root)) calibrateDrawing(root, entry, drawing);
      if (alternate) fitAlternateScale(root, [svgHost.getBoundingClientRect()]);
      else if (metrics && Number(root.dataset.gpsVisualScale) > 0) {
        const { width, height } = root.viewBox.baseVal;
        const { left, right, top, bottom } = metrics.bounds;
        expandedVisuals.set(drawing, { ...metrics, width, height, cap: Number(root.dataset.gpsVisualScale),
          reviewWidth: Math.min(width, right - left + 12), reviewHeight: Math.min(height, bottom - top + 12) });
      }
      const { locked, path, atoms, direction } = frame;
      const chosen = new Map(path.map((id,index) => [id,index + 1]));
      if (layout) root.classList.toggle("nl-gps-interactive", !locked);
      if (layout && !redesigned) {
        // The verified export records the atom font size at its natural width.
        const nativeWidth = Number(root.getAttribute("width"));
        const font = Number(root.getAttribute("data-uniform-atom-font-pixels"));
        if (nativeWidth > 0 && font > 0) {
          const target = parseFloat(global.getComputedStyle(host).getPropertyValue("--nl-game-formula-px")) || 28;
          root.style.setProperty("--nl-gps-drawing-width", (nativeWidth * target / font) + "px");
        }
      }
      root.toggleAttribute("data-gps-selection-pending", !frame.submitted && !readOnly);
      root.dataset.gpsDirection = direction;
      for (const label of root.querySelectorAll("[data-gps-atom]")) {
        const id = Number(label.dataset.gpsAtom), number = chosen.get(id), selected = number !== undefined;
        label.setAttribute("aria-label", "Άτομο C " + id + (selected ? ", αριθμός " + number : ""));
        label.classList.toggle("nl-gps-path-atom", selected);
        const status = atoms[id] || "neutral";
        label.dataset.gpsAtomStatus = status;
        label.classList.toggle("nl-gps-diagnostic-atom", status === "incorrect");
        if (selected && status !== "neutral")
          label.setAttribute("aria-label", label.getAttribute("aria-label") + (status === "correct" ? ", σωστό άτομο της κύριας αλυσίδας" : ", εκτός κύριας αλυσίδας"));
        label.setAttribute("aria-pressed", String(selected));
        label.setAttribute("tabindex", locked ? "-1" : "0");
        label.setAttribute("aria-disabled", String(locked));
        label.classList.toggle("nl-gps-locked", locked);
        label.addEventListener("click", () => onSelect(id,root));
        label.addEventListener("keydown", event => {
          if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelect(id,root); }
        });
      }
      for (const plate of root.querySelectorAll("[data-gps-backplate], [data-gps-carbon-plate]")) {
        const id = Number(plate.dataset.gpsBackplate || plate.dataset.gpsCarbonPlate);
        plate.classList.toggle("nl-gps-path-backplate", chosen.has(id));
        const status = atoms[id] || "neutral";
        plate.dataset.gpsAtomStatus = status;
        plate.classList.toggle("nl-gps-diagnostic-plate", status === "incorrect");
        if (layout && !locked && plate.hasAttribute("data-gps-backplate")) plate.addEventListener("click", () => onSelect(id,root));
      }
      carbonPlates(root, chosen, atoms);
      const redrawNumbers = () => drawNumbers(root, path);
      redrawNumbers();
      setPresentationWidth(root);
      attachDrawingZoom(svgHost,root,savedZoom,drawingForm(root),undefined,initialZoom);
      if (path.length || alternate) {
        let numberFrame = 0;
        // A viewport resize can reflow text even when the fitted SVG keeps its dimensions.
        const numberResize = () => {
          if (numberFrame) global.cancelAnimationFrame(numberFrame);
          numberFrame = global.requestAnimationFrame(() => {
            numberFrame = 0;
            if (root.isConnected) {
              if (alternate) fitAlternateScale(root, [svgHost.getBoundingClientRect()]);
              redrawNumbers();
              zoomControllers.get(svgHost)?.apply();
            }
          });
        };
        global.addEventListener("resize", numberResize);
        const numberObserver = new global.ResizeObserver(numberResize);
        numberObserver.observe(alternate ? svgHost : root);
        numberLayouts.set(svgHost,() => {
          global.removeEventListener("resize",numberResize);
          global.cancelAnimationFrame(numberFrame);
          numberObserver.disconnect();
        });
        numberResize();
        if (global.document.fonts?.status === "loading") {
          global.document.fonts.ready.then(() => { if (root.isConnected) numberResize(); });
        }
      }
      return root;
    }
    function chooseAtom(entry, id, pane) {
      if (destroyed || loading || retrySave || state.solved || reviewIndex !== null) return;
      const index = state.currentRound, current = state.states[index];
      if (current.solved) return;
      const selection = engine().selectAtom(entry, current.path, id);
      if (!selection.accepted) {
        const note = host.querySelector(".nl-gps-live-note");
        if (note) note.textContent = "Διάλεξε άτομο C του μορίου.";
        layout?.refresh();
        return;
      }
      state.states[index] = { ...current, path: selection.path, submitted: false, solved: false };
      if (!pane.model || pane.model.view.ownsFocus()) activeDrawing.focusAtom(pane,id);
      publish();
      render();
    }
    function visit(index, focusSelector = null, results = false, attempt = null) {
      reviewIndex = index;
      reviewAttempt = attempt;
      if (!focusSelector && (roundBody || layout)) (roundBody || host).scrollTop = 0;
      render(false, results);
      const focus = host.querySelector(focusSelector || ".nl-gps-title");
      focus?.focus({ preventScroll: true });
      for (const card of host.querySelectorAll(".nl-gps-review-cards [aria-pressed='true']")) {
        const rail = card.parentElement;
        const field = rail.getBoundingClientRect();
        const item = card.getBoundingClientRect();
        const left = item.left - field.left, right = item.right - field.right;
        if (left < 0 || right > 0) rail.scrollBy({ left: left < 0 ? left : right, behavior: "instant" });
      }
    }
    function advanceRound(index) {
      if (destroyed || loading || !state.states[index].solved || index !== state.currentRound ||
          !set.rounds[index + 1]) return;
      state.currentRound = index + 1;
      if (!publish()) {
        state.currentRound = index;
        retrySave = "advance";
        render();
        host.querySelector(".nl-gps-save-retry")?.focus({ preventScroll: true });
        return;
      }
      retrySave = null;
      visit(null);
    }
    function actions() {
      const footer = node("div", "nl-gps-actions");
      if (retrySave) {
        footer.append(button("Επανάληψη αποθήκευσης", "nl-quiz-button primary nl-gps-save-retry", () => {
          if (destroyed || loading) return;
          if (retrySave === "advance") advanceRound(state.currentRound);
          else if (retrySave === "submission") submitProgress();
        }));
        return footer;
      }
      const index = state.currentRound;
      const activeSolved = state.states[index].solved;
      if (reviewIndex !== null) {
        const [label, action] = state.solved ?
          ["Επιστροφή στα αποτελέσματα", () => visit(null, null, true)] :
          activeSolved ? ["Συνέχεια στο επόμενο μόριο", () => advanceRound(index)] :
            ["Επιστροφή στο τρέχον μόριο", () => visit(null)];
        footer.append(button(label, "nl-quiz-button primary", () => {
          if (!destroyed && !loading) action();
        }));
        return footer;
      }
      const previous = state.states.slice(0, index).flatMap((round, position) => round.solved ? [position] : []);
      if (previous.length) footer.append(button(previous.length === 1 ? "Προηγούμενο μόριο" : "Προηγούμενα μόρια",
        "nl-quiz-button secondary", () => {
          if (!destroyed && !loading) visit(previous.at(-1));
        }));
      if (activeSolved && set.rounds[index + 1]) {
        footer.append(button("Επόμενο μόριο →", "nl-quiz-button primary nl-gps-next", () => advanceRound(index)));
      } else if (state.solved && !savePending) footer.append(...completionActions());
      return footer;
    }

    function completionActions(dialog = null) {
      const continuation = typeof options.continueLabel === "function" ? options.continueLabel() : options.continueLabel;
      const standalone = typeof options.continueLabel !== "function" && !options.onProgress;
      const review = "Ανασκόπηση της μαθησιακής σου διαδρομής";
      const choose = continuation || "Συνεχίζω τη θεωρία";
      const moves = standalone
        ? [[review, () => visit(0)], [choose, options.onContinue, true]]
        : [[choose, options.onContinue, true], [review, () => visit(0)]];
      if (typeof options.onNewPractice === "function") {
        const pool = global.NameleculeGameLevels.forSource(set.rounds[0].sourceId).poolFor(recipe.level);
        const practiceLabel = pool.length === set.rounds.length ? "Εξάσκηση με τα ίδια μόρια" : "Άλλη τριάδα για εξάσκηση";
        moves.push([options.newPracticeLabel || practiceLabel, options.onNewPractice]);
      }
      if (typeof options.onOtherGame === "function") moves.push([options.otherGameLabel || "Άλλο παιχνίδι", options.onOtherGame]);
      return moves.filter(([, action]) => typeof action === "function").map(([label, action, isContinuation], index) => {
        const control = button(label, "nl-quiz-button " + (index === 0 ? "primary" : "secondary"), () => {
          if (loading || !state.solved || destroyed) return;
          dialog?.close("action");
          action();
        });
        if (isContinuation) control.setAttribute(dialog ? "data-gps-modal-continue" : "data-checkpoint-continue", "");
        return control;
      });
    }

    function openMissionSummary(index, celebrate) {
      if (destroyed || !state.solved || savePending || reviewIndex !== null || index !== set.rounds.length - 1 ||
          host.querySelector(".nl-gps-mission-summary[open]")) return;
      const solved = state.states.flatMap((round, position) => round.solved ? [set.rounds[position]] : []);
      const dialog = node("dialog", "nl-gps-mission-summary" + (celebrate ? " is-new" : ""));
      if (typeof dialog.showModal !== "function") return;
      const title = celebrate ? "Συγχαρητήρια!" : "Αποτελέσματα τριάδας";
      dialog.setAttribute("aria-label", title);
      const heading = node("div", "nl-gps-mission-heading");
      const mark = node("span", "nl-gps-mission-mark", "✓");
      mark.setAttribute("aria-hidden", "true");
      heading.append(mark, node("h2", "", title));
      const summary = node("p", "nl-gps-mission-total", solved.length + "/" + set.rounds.length + " μόρια");
      const names = node("ol", "nl-gps-mission-molecules");
      for (const entry of solved) {
        const item = node("li");
        if (entry === set.rounds[index]) item.setAttribute("aria-current", "true");
        const drawing = node("span", "nl-gps-mission-molecule");
        drawing.setAttribute("aria-hidden", "true");
        item.append(drawing, node("span", "", entry.name));
        names.append(item);
        engine().loadSVG(entry).then(svg => {
          if (!drawing.isConnected) return;
          const image = node("img");
          image.alt = "";
          const url = global.URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" }));
          for (const type of ["load", "error"]) image.addEventListener(type, () => global.URL.revokeObjectURL(url), { once: true });
          image.src = url;
          drawing.append(image);
        }).catch(() => { /* The verified name remains available if a thumbnail cannot load. */ });
      }
      const controls = node("div", "nl-gps-actions");
      const move = completionActions(dialog);
      const close = button("Κλείσιμο", "nl-quiz-button secondary", () => dialog.close());
      controls.append(...move, close);
      dialog.append(heading);
      if (celebrate) dialog.append(node("p", "", "Ολοκλήρωσες τη μοριακή σου αποστολή!"));
      dialog.append(summary, names);
      if (celebrate) dialog.append(node("p", "", "Κάθε προσπάθεια σε έφερε πιο κοντά στη γνώση!"));
      dialog.append(controls);
      const anchor = host.querySelector(".nl-gps-review-trigger, .nl-gps-feedback-title");
      const continuation = host.querySelector("[data-checkpoint-continue]");
      const modalContinuation = dialog.querySelector("[data-gps-modal-continue]");
      if (modalContinuation) {
        continuation?.removeAttribute("data-checkpoint-continue");
        modalContinuation.setAttribute("data-checkpoint-continue", "");
      }
      dialog.addEventListener("cancel", event => {
        event.preventDefault();
        event.stopPropagation();
        dialog.close();
      });
      dialog.addEventListener("close", () => {
        continuation?.setAttribute("data-checkpoint-continue", "");
        dialog.remove();
        if (dialog.returnValue !== "action" && anchor?.isConnected) anchor.focus({ preventScroll: true });
      });
      host.append(dialog);
      (move[0] || close).autofocus = true;
      dialog.showModal();
      (move[0] || close).focus({ preventScroll: true });
    }
    function reviewButton(label, detail, selected, action) {
      const card = button("", "nl-gps-review-card", action);
      card.setAttribute("aria-pressed", String(selected));
      card.append(node("strong", "", label), node("span", "", detail));
      return card;
    }
    function reviewMolecules(index) {
      const nav = node("nav", "nl-gps-review-nav");
      nav.setAttribute("aria-label", "Επιλογή ολοκληρωμένου μορίου");
      const cards = node("div", "nl-gps-review-cards");
      for (const [i, completed] of state.states.entries()) {
        if (!completed.solved) continue;
        const id = "data-gps-review-molecule";
        const detail = "Λύθηκε · " + completed.attempts + (completed.attempts === 1 ? " προσπάθεια" : " προσπάθειες");
        const card = reviewButton(set.rounds[i].name, detail, i === index,
          () => visit(i, "[" + id + '="' + i + '"]'));
        card.prepend(node("strong", "nl-gps-review-card-ordinal", (i + 1) + "ο μόριο"));
        card.setAttribute(id, String(i));
        cards.append(card);
      }
      nav.append(cards);
      return nav;
    }
    function reviewHistory(completed, index, selected) {
      const section = node("section", "nl-gps-history");
      section.setAttribute("aria-label", "Επιλογή προσπάθειας");
      section.append(node("h2", "", "Η μαθησιακή σου διαδρομή"));
      const history = (completed.history || []).slice();
      if (completed.submitted && !history.some(event => event.attempt === completed.attempts)) {
        history.push({ attempt: completed.attempts, path: completed.path, final: true });
      }
      history.sort((a, b) => a.attempt - b.attempt);
      const cards = node("div", "nl-gps-review-cards");
      const pageSize = 3;
      const pageCount = Math.ceil(history.length / pageSize);
      let page = Math.max(0, Math.floor(history.findIndex(event => event.attempt === selected) / pageSize));
      const outcomeLabel = event => {
        const outcome = event.verdict ? (event.verdict === "exact" ? "correct" : "incorrect") :
          event.final ? (completed.solved ? "correct" : "incorrect") : "neutral";
        const status = outcome === "correct" ? "✓ Επιτυχία" :
          outcome === "incorrect" ? "× Χρειάστηκε διόρθωση" : "— Αρχική κρίση άγνωστη";
        return [outcome, status];
      };
      function attemptCard(event) {
        const { attempt } = event;
        const [outcome, status] = outcomeLabel(event);
        const id = "data-gps-review-attempt";
        const card = reviewButton(attempt + "η προσπάθεια", status, attempt === selected, () =>
          visit(index, "[" + id + '="' + attempt + '"]', false, attempt));
        card.setAttribute(id, String(attempt));
        card.dataset.outcome = outcome;
        return card;
      }
      const group = node("select", "nl-gps-history-page");
      group.setAttribute("aria-label", "Ομάδα προσπαθειών");
      function renderPage() {
        cards.replaceChildren(...history.slice(page * pageSize, (page + 1) * pageSize).map(attemptCard));
      }
      if (pageCount > 1) {
        for (let i = 0; i < pageCount; i++) {
          const first = history[i * pageSize].attempt;
          const last = history[Math.min((i + 1) * pageSize, history.length) - 1].attempt;
          const option = node("option", "", first === last ? "Προσπάθεια " + first : "Προσπάθειες " + first + "–" + last);
          option.value = String(i);
          group.append(option);
        }
        group.value = String(page);
        group.addEventListener("change", () => { page = Number(group.value); renderPage(); });
        section.firstElementChild.after(group);
      }
      renderPage();
      section.append(cards);
      if (completed.attempts > history.length) section.append(node("p", "nl-gps-live-note",
        "Διαθέσιμο ιστορικό: " + history.length + " από " + completed.attempts + " προσπάθειες."));
      return section;
    }
    async function render(revealResult, results = false) {
      if (destroyed) return;
      const token = ++loadingToken, index = reviewIndex ?? state.currentRound, entry = set.rounds[index];
      const savedRound = state.states[index], reviewing = reviewIndex !== null;
      const event = reviewing ?
        savedRound.history?.find(item => item.attempt === (reviewAttempt ?? savedRound.attempts)) : null;
      const selectedAttempt = event?.attempt ?? savedRound.attempts;
      const roundState = event && event.attempt !== savedRound.attempts ? {
        path: event.path, attempts: event.attempt, submitted: true,
        solved: engine().grade(entry, event.path).correct, numbering: 2
      } : savedRound;
      ready(false); loading = true;
      releaseReview?.();
      releaseReview = null;
      activeDrawing = null;
      activeReview = null;
      const identity = JSON.stringify([index,drawingKey(entry),reviewing ? selectedAttempt : null]);
      if (roundDeck?.identity !== identity) {
        roundDeck?.destroy();
        roundDeck = createDeck(entry,identity);
      }
      const currentDeck = roundDeck;
      const mission = redesigned ? null : node("p", "nl-game-mission nl-gps-mission", "Εντόπισε και αρίθμησε την κύρια αλυσίδα.");
      const prompt = node("p", "nl-gps-prompt", reviewing ? "Δες πώς είχες επιλέξει και αριθμήσει τα άτομα C." :
        "Επίλεξε με τη σειρά τα άτομα C της κύριας αλυσίδας.");
      const nameCard = node("section", "nl-gps-name-card"); nameCard.setAttribute("aria-label", "Όνομα της ένωσης");
      nameCard.append(node("p", "nl-gps-name-label", "Το όνομα της ένωσης"), node("p", "nl-game-stimulus-name nl-gps-name", entry.name));
      const total = set.rounds.length;
      const count = node("p", "nl-gps-round-count" + (reviewing ? " nl-gps-review-count" : ""));
      if (reviewing) {
        count.append(node("span", "", "Ανασκόπηση μορίου " + (index + 1) + "/" + total + " · " + selectedAttempt + "η προσπάθεια"),
          node("span", "nl-gps-active-round", state.solved ? "Ολοκληρωμένη τριάδα" :
            "Τρέχον μόριο " + (state.currentRound + 1) + "/" + total +
            (state.states[state.currentRound].solved ? " · Λύθηκε" : " · Σε εξέλιξη")));
      } else {
        count.textContent = "Μόριο " + (index + 1) + "/" + total;
        count.setAttribute("aria-label", "Μόριο " + (index + 1) + " από " + total);
      }
      const moleculePanel = node("section", "nl-gps-molecule-panel");
      const moleculeHeading = node("div", "nl-gps-molecule-heading");
      const headingPicker = representationPicker();
      currentDeck.stage(headingPicker);
      moleculeHeading.append(node("h2", "nl-gps-panel-title", "Η δομή στο επίκεντρο"),headingPicker,currentDeck.add);
      moleculePanel.append(moleculeHeading);
      const moleculeTools = node("div", "nl-gps-molecule-tools");
      const route = node("div", "nl-gps-route");
      route.append(node("p", "nl-gps-route-readout", "Διαδρομή κύριας αλυσίδας"), routeText(roundState.path));
      moleculeTools.append(route);
      moleculePanel.append(currentDeck.deck,moleculeTools,currentDeck.announce);
      const liveNote = node("p", "nl-gps-live-note"); liveNote.setAttribute("role", "status"); liveNote.setAttribute("aria-live", "polite");
      const answerPanel = node("section", "nl-gps-answer-panel");
      answerPanel.append(reviewing ? node("h2", "nl-gps-panel-title", "Η προσπάθειά σου") :
        node("h2", "nl-gps-panel-title nl-gps-initial-instruction", "Επίλεξε και αρίθμησε την κύρια αλυσίδα"), liveNote);
      if (reviewing) {
        moleculePanel.append(reviewMolecules(index));
        answerPanel.append(reviewHistory(savedRound, index, selectedAttempt));
        if (event?.verdict && event.verdict !== engine().grade(entry, event.path).kind) {
          answerPanel.append(node("p", "nl-gps-live-note", event.verdict === "exact" ?
            "Στην αρχική υποβολή η διαδρομή είχε γίνει δεκτή. Παρακάτω εμφανίζεται η σημερινή αξιολόγηση." :
            "Στην αρχική υποβολή η διαδρομή δεν είχε γίνει δεκτή. Παρακάτω εμφανίζεται η σημερινή αξιολόγηση."));
        }
      }
      if (!redesigned && !reviewing) liveNote.before(node("p", "nl-gps-hint", "Ο πρώτος αριθμός εμφανίζεται στο άτομο C που επιλέγεις πρώτο."));
      const controls = node("div", "nl-gps-controls");
      const clear = button("Καθαρισμός διαδρομής", "nl-quiz-button secondary", () => {
        const current = state.states[index]; if (current.solved || reviewIndex !== null || retrySave) return;
        state.states[index] = { ...current, path: [], submitted: false, solved: false }; publish(); render();
      }); clear.disabled = roundState.solved || !roundState.path.length;
      const check = button("Έλεγχος", "nl-quiz-button primary", () => {
        if (destroyed || loading || retrySave || token !== loadingToken || reviewIndex !== null ||
            !state.states[index].path.length || state.states[index].solved) return;
        const current = state.states[index], result = engine().grade(entry, current.path);
        const attempts = current.attempts + 1;
        const history = [...(current.history || []), { attempt: attempts, path: current.path.slice(), verdict: result.kind }];
        state.states[index] = { path: current.path.slice(), attempts, submitted: true, solved: result.correct, numbering: 2, history };
        if (result.correct && index < 2) state.currentRound = index;
        state.solved = state.states.every(value => value.solved);
        submitProgress();
      });
      check.disabled = !roundState.path.length || roundState.solved;
      const undo = button("Αναίρεση", "nl-quiz-button secondary", () => {
        const current = state.states[index]; if (current.solved || !current.path.length || reviewIndex !== null || retrySave) return;
        const path = current.path.slice(0, -1);
        state.states[index] = { ...current, path, submitted: false, solved: false };
        publish(); render();
        host.querySelector(".nl-gps-controls button:not([disabled])")?.focus({ preventScroll: true });
      });
      undo.disabled = roundState.solved || !roundState.path.length;
      if (!reviewing && !roundState.solved && !retrySave) controls.append(undo, clear, check);
      if (retrySave) liveNote.textContent = state.solved ?
        "Η τριάδα λύθηκε, αλλά η πρόοδος δεν αποθηκεύτηκε. Δοκίμασε ξανά πριν φύγεις." :
        "Η πρόοδος δεν αποθηκεύτηκε. Δοκίμασε ξανά πριν συνεχίσεις.";
      const diagnostics = global.NameleculeGameDiagnostics;
      const diagnosis = roundState.submitted && diagnostics?.gps ? diagnostics.gps(entry, roundState,
        engine().grade(entry, roundState.path), engine().isVerifiedEntry?.(entry)) : null;
      let feedback, notice;
      if (diagnosis) {
        const analysis = entry.analysis || input.analyses?.find(value => value.moleculeId === entry.moleculeId);
        const explanation = feedbackEvidence.explain(entry, analysis, roundState, diagnosis);
        feedback = criteriaFeedback(entry, roundState, explanation, currentDeck, token);
        if (revealResult && !reviewing && !state.solved) {
          notice = celebration(roundState);
          if (notice) answerPanel.append(notice);
        }
      } else if (roundState.submitted) feedback = unavailableFeedback();
      if (feedback) answerPanel.append(feedback);
      const navigation = actions();
      const toolbar = node("div", "nl-gps-round-toolbar");
      if (controls.childElementCount) toolbar.append(controls);
      if (navigation.childElementCount) toolbar.append(navigation);
      if (!redesigned && diagnosis) answerPanel.append(learningSignature());
      const stage = node("div", "nl-gps-stage"); stage.append(moleculePanel, answerPanel);
      if (roundBody) {
        roundBody.replaceChildren(prompt, nameCard, count, stage, toolbar);
        if (feedback) {
          const panes = node("div", "nl-gps-round-panes");
          panes.setAttribute("role", "group");
          panes.setAttribute("aria-label", "Ενότητες γύρου");
          const controls = new Map();
          const focusPane = name => {
            stage.dataset.gpsRoundPane = name;
            controls.forEach((control, id) => control.setAttribute("aria-pressed", String(id === name)));
          };
          for (const [id,label,region] of [["drawing","Δομή",moleculePanel],["feedback","Αξιολόγηση",answerPanel]]) {
            region.id = nextReviewDrawingId();
            const control = button(label,"nl-quiz-button secondary",() => focusPane(id));
            control.setAttribute("aria-controls",region.id);
            controls.set(id,control);
            panes.append(control);
          }
          focusPane("feedback");
          stage.prepend(panes);
        }
      }
      else host.replaceChildren(gameIdentity(), mission, prompt, nameCard, count, stage, toolbar);
      host.setAttribute("aria-busy", "true");
      if (!reviewing) progress({ current: state.currentRound + 1, total: 3 });
      try {
        const key = drawingKey(entry);
        const firstDrawing = !alternateDrawings.has(key);
        const alternate = alternateDrawing(entry);
        if (loadedId !== entry.moleculeId || !loadedSVG) {
          const svg = await engine().loadSVG(entry);
          if (destroyed || token !== loadingToken) return;
          const bonds = referenceBonds(entry);
          if (bonds.length) {
            try {
              const map = await engine().loadAnalysisBondMap(entry, svg);
              const lines = [...svg.querySelectorAll("line")];
              referenceStrokes.set(svg, bonds.flatMap(id => (map.get(id) || []).map(line => lines.indexOf(line))));
            } catch { /* An unsupported map keeps the symbol-size reference. */ }
          }
          if (destroyed || token !== loadingToken) return;
          loadedSVG = svg; loadedId = entry.moleculeId;
        }
        if (firstDrawing && alternate.pending.size) {
          // Give local diagrams time to be ready together without blocking the
          // expanded view on a slow optional request.
          let timer;
          const initialWait = new Promise(resolve => { timer = global.setTimeout(resolve, 200); });
          await Promise.race([alternate.ready, initialWait]);
          global.clearTimeout(timer);
        }
        if (destroyed || token !== loadingToken) return;
        const readOnly = reviewing || Boolean(retrySave);
        const frame = drawingState(entry, roundState, diagnosis, readOnly);
        activeDrawing = currentDeck;
        currentDeck.connect(alternate,frame);
        if (alternate.pending.size) alternate.ready.then(() => {
          if (!destroyed && token === loadingToken) {
            syncRepresentation();
            layout?.refresh();
          }
        });
        if (diagnosis && revealResult && global.document.activeElement === global.document.body) {
          feedback.firstElementChild.focus({ preventScroll: true });
        }
        layout?.refresh();
        if (revealResult && feedback) {
          await new Promise(resolve => global.requestAnimationFrame(resolve));
          if (destroyed || token !== loadingToken || !feedback.isConnected) return;
          if (!redesigned) revealSubmission(feedback, toolbar.querySelector(".nl-gps-actions .primary"), notice);
        }
        host.removeAttribute("aria-busy");
        loading = false;
        if (!reviewing && roundState.solved && index === 2 && state.solved && !savePending) {
          ready(true);
          if (revealResult || results) openMissionSummary(index, revealResult === true);
        }
      } catch (error) {
        if (destroyed || token !== loadingToken) return;
        showError("Το μόριο δεν φορτώθηκε ή δεν επαληθεύτηκε. Η πρόοδός σου διατηρήθηκε.");
      }
    }
    if (!retry) publish();
    render();
    return { destroy() {
      if (destroyed) return;
      if (retrySave) pendingWrites.set(writeKey, { state: clone(state), committed, kind: retrySave });
      destroyed = true; loadingToken++; ready(false); progress(null);
      releaseReview?.();
      releaseReview = null;
      roundDeck?.destroy();
      roundDeck = null;
      layout?.destroy();
      if (layout) host.style.removeProperty("--nl-gps-drawing-limit");
      host.classList.remove("nl-gps-host", "nl-gps-scientific-round"); host.removeAttribute("aria-busy"); host.replaceChildren();
    } };
  }
  if (typeof module !== "undefined" && module.exports) module.exports = feedbackEvidence;
  global.NameleculeMolecularGPSLesson = Object.freeze({ version: VERSION, restore, snapshot, mount, learningSignature, createPresentationChannel });
})(typeof window !== "undefined" ? window : globalThis);

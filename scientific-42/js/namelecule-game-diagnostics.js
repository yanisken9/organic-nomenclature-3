/* Serializable submission diagnostics. Official grading belongs to the caller. */
(function (global) {
  "use strict";

  function result(criteria) {
    return { version: 1, criteria };
  }

  const check = (id, status, code, evidence = {}) => ({ id, status, code, evidence });
  const finding = (row, summary, detail = summary) => ({ ...row, summary, detail });
  const list = values => values.length > 1 ? values.slice(0, -1).join(", ") + " και " + values.at(-1) : String(values[0]);

  const labels = Object.freeze({
    chain: "Επιλογή κύριας αλυσίδας", sequence: "Συνέχεια αρίθμησης", direction: "Φορά αρίθμησης"
  });

  function extendPath(path, candidates) {
    if (path.length === 1) {
      const startsAtEnd = candidates.some(route => route[0] === path[0] || route.at(-1) === path[0]);
      return startsAtEnd ? "Από το άτομο C που επέλεξες, προχώρησε στο γειτονικό άτομο C της κύριας αλυσίδας." :
        "Το άτομο C που επέλεξες είναι στο εσωτερικό της κύριας αλυσίδας. Ξεκίνα ξανά από ένα άκρο της.";
    }
    const extensions = candidates.map(route => {
      const first = route.indexOf(path[0]), last = route.indexOf(path.at(-1));
      return first < last ? { start: first > 0, end: last < route.length - 1 } :
        { start: first < route.length - 1, end: last > 0 };
    });
    if (extensions.every(({ start, end }) => start && end)) {
      return "Επέκτεινε τη διαδρομή και από τα δύο άκρα της και αρίθμησέ την ξανά.";
    }
    const startOnly = extensions.some(extension => !extension.end);
    const endOnly = extensions.some(extension => !extension.start);
    if (startOnly && endOnly) return "Μπορείς να επεκτείνεις τη διαδρομή προς ένα από τα δύο άκρα της.";
    if (endOnly) return "Από το τελευταίο άτομο C που αρίθμησες, προχώρησε στο επόμενο γειτονικό άτομο C της κύριας αλυσίδας.";
    return "Η αλυσίδα συνεχίζεται πέρα από το άτομο C που αρίθμησες ως 1. Βρες το γειτονικό άτομο C προς εκείνο το άκρο και αρίθμησε ξανά από το άκρο.";
  }

  function chainFinding(entry, path, matching, gaps) {
    const targetLengths = [...new Set(entry.acceptedPaths.map(target => target.length))];
    const length = targetLengths.length === 1 ? targetLengths[0] : null;
    const evidence = { length, selectedCount: path.length };
    if (matching) {
      const equivalentParentCount = new Set(entry.acceptedPaths
        .map(target => target.slice().sort((a, b) => a - b).join(","))).size;
      const summary = path.length === 1 ? "Επέλεξες το μοναδικό άτομο C του μορίου." :
        equivalentParentCount > 1 ? "Επέλεξες σωστά τα άτομα C μιας από τις ισοδύναμες κύριες ανθρακικές αλυσίδες." :
          "Επέλεξες σωστά τα άτομα C της κύριας ανθρακικής αλυσίδας.";
      return finding(check("chain", "correct", "accepted-chain", { ...evidence, equivalentParentCount }), summary);
    }
    const candidates = entry.acceptedPaths.filter(target => path.every(id => target.includes(id)));
    if (candidates.length) {
      const differences = [...new Set(candidates.map(target => target.length - path.length))];
      const missing = differences.length === 1 ? differences[0] : null;
      const canFillGaps = gaps.length > 0 && candidates.some(route => {
        const indexes = path.map(atom => route.indexOf(atom));
        const first = indexes[0], last = indexes.at(-1), step = Math.sign(last - first);
        return Math.abs(last - first) === route.length - 1 &&
          indexes.slice(1).every((index, i) => (index - indexes[i]) * step > 0);
      });
      const summary = missing === 1 ? "Λείπει ένα άτομο C από τη διαδρομή σου." :
        missing ? "Λείπουν " + missing + " άτομα C από τη διαδρομή σου." : "Επέλεξες μέρος της κύριας αλυσίδας.";
      const next = canFillGaps ? missing === 1 ?
        "Όταν αριθμήσεις ξανά, συμπερίλαβε το ενδιάμεσο άτομο C ανάμεσα στις θέσεις " + gaps[0].from + " και " + gaps[0].to + " της υποβολής σου." :
        (gaps.length === 1 ? "Πέρασε από τα ενδιάμεσα άτομα C στο σημείο όπου έκανες άλμα, κρατώντας τη σειρά σου." :
          "Πέρασε από τα ενδιάμεσα άτομα C στα σημεία όπου έκανες άλμα, κρατώντας τη σειρά σου.") :
        gaps.length ? "Επίλεξε και τα υπόλοιπα άτομα C της κύριας αλυσίδας και αρίθμησέ τα διαδοχικά." :
          extendPath(path, candidates);
      return finding(check("chain", "incorrect", "incomplete-chain", { ...evidence, missing, canFillGaps, next }),
        summary + " " + next);
    }
    const atomIds = path.filter(id => entry.acceptedPaths.every(target => !target.includes(id)));
    const positions = atomIds.map(id => path.indexOf(id) + 1);
    const summary = positions.length === 1 ? "Το άτομο C με αριθμό " + positions[0] + " μένει έξω από κάθε αποδεκτή κύρια αλυσίδα." :
      positions.length ? "Τα άτομα C με αριθμούς " + list(positions) + " μένουν έξω από κάθε αποδεκτή κύρια αλυσίδα." :
        "Τα άτομα C που επέλεξες δεν βρίσκονται όλα στην ίδια αποδεκτή κύρια αλυσίδα.";
    const selected = new Set(path);
    const fork = path.findIndex(id => [...(entry.adjacency.get(id) || [])].filter(neighbor => selected.has(neighbor)).length > 2);
    const switchAt = fork < 0 && !positions.length ? path.findIndex(id => entry.acceptedPaths.some(route => {
      if (!route.includes(id)) return false;
      const neighbors = [...(entry.adjacency.get(id) || [])];
      return neighbors.some(other => selected.has(other) && !route.includes(other)) &&
        neighbors.some(other => route.includes(other) && !selected.has(other));
    })) : -1;
    const reject = positions.length === 1 ? "Άφησε έξω το άτομο C που αρίθμησες ως " + positions[0] + "." :
      positions.length ? "Άφησε έξω τα άτομα C που αρίθμησες ως " + list(positions) + "." :
      fork >= 0 ? "Στο άτομο C που αρίθμησες ως " + (fork + 1) + " διάλεξε διαδρομή που συνδέει μόνο δύο από τους κλάδους του." :
        switchAt >= 0 ? "Στο άτομο C που αρίθμησες ως " + (switchAt + 1) + " δοκίμασε διαφορετικό κλάδο." :
          "Ξεκίνα ξανά από ένα άκρο της κύριας αλυσίδας και έλεγξε ποια άτομα C χρειάζεται να συμπεριλάβεις.";
    const count = length === 1 ? "Η κύρια αλυσίδα έχει ένα άτομο C." :
      length ? "Η κύρια αλυσίδα έχει " + length + " άτομα C." : "";
    const next = gaps.length && positions.length ? reject :
      [reject, path.length !== length ? count : ""].filter(Boolean).join(" ");
    return finding(check("chain", "incorrect", "other-chain", { ...evidence, atomIds, positions, next }),
      summary + " " + next, summary + " " + reject);
  }

  function sequenceFinding(path, chain, gaps) {
    if (gaps.length) {
      const first = gaps[0];
      const { from, to, atomIds } = first;
      const gapText = ({ from, to }) => "τα άτομα C που αρίθμησες ως " + from + " και " + to;
      const summary = "Τα άτομα C που αρίθμησες ως " + from + " και " + to + " δεν συνδέονται απευθείας.";
      const more = gaps.length > 1 ? " Το ίδιο ισχύει για " + list(gaps.slice(1).map(gapText)) + "." : "";
      const sharedCause = chain.evidence.missing === 1 ? "Το ενδιάμεσο άτομο C που λείπει εξηγεί" :
        "Τα ενδιάμεσα άτομα C που λείπουν εξηγούν";
      const reorder = "Αρίθμησε ξανά τα ίδια άτομα C διαδοχικά από ένα άκρο της αλυσίδας.";
      const next = chain.evidence.canFillGaps ?
        sharedCause + (gaps.length === 1 ? " και το άλμα στην αρίθμηση." : " και τα άλματα στην αρίθμηση.") :
        chain.status === "correct" ? reorder :
          "Αρίθμησε ξανά τα άτομα C, περνώντας κάθε φορά σε ένα άτομο που συνδέεται απευθείας με το προηγούμενο.";
      const shortAction = chain.status === "correct" ? " Αρίθμησε τα ίδια άτομα C διαδοχικά από ένα άκρο." : "";
      return finding(check("sequence", "incorrect", "gap", { from, to, atomIds, gaps }),
        summary + shortAction, summary + more + " " + next);
    }
    if (path.length === 1 && chain.status !== "correct") {
      return finding(check("sequence", "neutral", "insufficient-steps", { gaps }),
        "Έχεις αριθμήσει ένα άτομο C. Χρειάζεται και δεύτερο για να ελεγχθεί η συνέχεια.");
    }
    const complete = chain.status === "correct";
    const summary = path.length === 1 ? "Η διαδρομή ολοκληρώνεται με μία επιλογή." :
      complete ? "Αρίθμησες διαδοχικά όλα τα άτομα C της κύριας αλυσίδας." :
        path.length === 2 ? "Τα δύο άτομα C που αρίθμησες συνδέονται απευθείας." :
          "Τα άτομα C που αρίθμησες σχηματίζουν συνεχή διαδρομή.";
    const detail = complete && path.length > 1 ?
      summary + " Κάθε άτομο C συνδέεται απευθείας με το επόμενο στη διαδρομή." : summary;
    return finding(check("sequence", "correct", "connected", { gaps }), summary, detail);
  }

  function directionFinding(entry, state, verdict, matching, connected) {
    if (!matching || !connected) return finding(check("direction", "neutral", "prerequisite"),
      matching ? "Αρίθμησε διαδοχικά τα άτομα C που επέλεξες για να ελεγχθεί η φορά." :
        connected ? "Βρες πρώτα την κύρια ανθρακική αλυσίδα για να ελεγχθεί η φορά αρίθμησης." :
          "Βρες πρώτα την κύρια ανθρακική αλυσίδα και αρίθμησε διαδοχικά τα άτομα C της για να ελεγχθεί η φορά.");
    const path = state.path;
    if (path.length === 1 && verdict.correct) return finding(check("direction", "correct", "accepted-direction"),
      "Έδωσες σωστά τον αριθμό 1.", "Η αρίθμηση ολοκληρώνεται στο 1, αφού υπάρχει μόνο μία θέση.");
    if (!verdict.correct && state.numbering === 1 && state.solved) return finding(check("direction", "neutral", "legacy"),
      "Στην παλιότερη προσπάθειά σου είχε πιστωθεί η επιλογή της αλυσίδας. Η φορά αρίθμησης αξιολογείται στις νέες υποβολές.");
    const oppositeAccepted = entry.numberedChains.some(target =>
      target.length === path.length && target.every((id, i) => id === path[path.length - 1 - i]));
    const evidence = { oppositeAccepted };
    if (verdict.correct) return finding(check("direction", "correct", "accepted-direction", evidence), oppositeAccepted ?
      "Μπορείς να ξεκινήσεις την αρίθμηση από οποιοδήποτε άκρο της αλυσίδας." :
        "Ξεκίνησες την αρίθμηση από το σωστό άκρο της κύριας ανθρακικής αλυσίδας.");
    return finding(check("direction", "incorrect", "unaccepted-direction", evidence), oppositeAccepted ?
      "Από το άλλο άκρο η αρίθμηση γίνεται δεκτή. Ξεκίνα από το άτομο C που αρίθμησες ως " + path.length + "." :
      "Η υποβολή σου δεν δίνει αποδεκτή φορά. Έλεγξε το άκρο έναρξης με βάση το δοσμένο όνομα.");
  }

  function gps(entry, state, verdict, verified) {
    const path = state?.path;
    if (!verified || !path?.length || !["chain", "order", "direction", "exact"].includes(verdict?.kind)) {
      const notice = "Δεν ήταν δυνατό να ελεγχθεί η υποβολή.";
      return { ...result(Object.keys(labels).map(id => finding(check(id, "neutral", "unverified"),
        "Λείπουν τα απαραίτητα στοιχεία για τον έλεγχο."))), notice };
    }
    const matching = verdict.kind !== "chain";
    const gaps = path.slice(1).flatMap((atom, i) => entry.adjacency.get(path[i])?.has(atom) ? [] :
      [{ from: i + 1, to: i + 2, atomIds: [path[i], atom] }]);
    const chain = chainFinding(entry, path, matching, gaps);
    return { ...result([chain, sequenceFinding(path, chain, gaps), directionFinding(entry, state, verdict, matching, !gaps.length)]),
      selection: { path: path.slice(), atomIds: path.slice().sort((a, b) => a - b) } };
  }

  function gpsExplanation(diagnosis) {
    const { criteria, notice } = diagnosis;
    const direction = criteria.find(row => row.id === "direction" && row.status !== "neutral");
    return { criteria, sections: criteria.map(row => [labels[row.id], row.detail]),
      ...(direction ? { caption: direction.summary } : {}),
      ...(notice ? { notice } : { fallback: true, notice: "Η πλήρης αιτιολόγηση δεν είναι διαθέσιμη. Εμφανίζονται όσα μπόρεσαν να ελεγχθούν." }) };
  }

  const api = Object.freeze({ result, check, gps, gpsExplanation });
  global.NameleculeGameDiagnostics = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);

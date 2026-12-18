(function (global) {
  "use strict";
  const { check, result } = global.NameleculeGameDiagnostics;
  const empty = "Η χημική διαφορά δεν έχει επαληθευτεί για αυτό το ζεύγος. Σύγκρινε ξανά το όνομα με τη δομή.";
  const bondNames = { 2: "διπλό", 3: "τριπλό" };
  function difference(target, selected) {
    if (!target || !selected) return null;
    if (Number.isInteger(target.carbon) && Number.isInteger(selected.carbon) && target.carbon !== selected.carbon) {
      return "Η δομή έχει " + target.carbon + " άτομα C. Η δομή της επιλεγμένης κάρτας έχει " +
        selected.carbon + ". Μέτρησε τα άτομα C στη δομή.";
    }
    const a = target.bonds, b = selected.bonds;
    if (a?.length === 1 && b?.length === 1 && a[0].order !== b[0].order) {
      return "Στη δομή φαίνεται " + bondNames[a[0].order] + "ς δεσμός μεταξύ ατόμων C. Η επιλεγμένη κάρτα αντιστοιχεί σε " +
        bondNames[b[0].order] + " δεσμό. Σύγκρινε τις γραμμές του δεσμού.";
    }
    if (a?.length === 1 && b?.length === 1 && a[0].order === b[0].order &&
        Number.isInteger(a[0].locant) && Number.isInteger(b[0].locant) && a[0].locant !== b[0].locant) {
      return "Στη δομή ο " + bondNames[a[0].order] + "ς δεσμός έχει θέση " + a[0].locant +
        ". Η επιλεγμένη κάρτα δηλώνει θέση " + b[0].locant + ". Σύγκρινε τη θέση του δεσμού.";
    }
    if (a && b && (!a.length !== !b.length)) {
      return a.length ? "Η δομή έχει πολλαπλό δεσμό μεταξύ ατόμων C. Η επιλεγμένη κάρτα αντιστοιχεί σε δομή με απλούς δεσμούς. Έλεγξε το είδος των δεσμών." :
        "Στη δομή οι δεσμοί μεταξύ ατόμων C είναι απλοί. Η επιλεγμένη κάρτα αντιστοιχεί σε δομή με πολλαπλό δεσμό. Έλεγξε το είδος των δεσμών.";
    }
    if (Number.isInteger(target.branches) && Number.isInteger(selected.branches) && (!target.branches !== !selected.branches)) {
      return target.branches ? "Η δομή έχει διακλάδωση, ενώ η δομή της επιλεγμένης κάρτας είναι αδιακλάδιστη. Έλεγξε τη συνδεσμολογία των ατόμων C." :
        "Η δομή είναι αδιακλάδιστη, ενώ η δομή της επιλεγμένης κάρτας έχει διακλάδωση. Έλεγξε τη συνδεσμολογία των ατόμων C.";
    }
    return null;
  }

  function matching(pairs) {
    return result(pairs.map(({ label, id, chosen, name, ready, target, selected }) => {
      const status = !ready || !chosen ? "neutral" : id === chosen ? "correct" : "incorrect";
      const detail = status === "incorrect" ? difference(target, selected) : null;
      return check(label, status, detail ? "difference" : status === "incorrect" ? "unverified-difference" : "pair", {
        label: "Δομή " + label + (name ? " — " + name : ""),
        text: status === "neutral" ? "Η προβολή της δομής δεν έχει επαληθευτεί." : status === "incorrect" ? detail || empty : ""
      });
    }));
  }

  function repair(round, state, verdict, family) {
    const correct = verdict.kind === "correct", chosen = state.selectedPartId === round.targetPartId;
    if (round.kind === "order") {
      const known = family === "alphabetical-order";
      return result([check("order", correct ? "correct" : "incorrect", "order", {
        label: "Σειρά ομάδων", text: correct ? "Τοποθέτησες τις ομάδες στη σωστή σειρά." : known
          ? "Η σειρά των ομάδων χρειάζεται διόρθωση. Σύγκρινε αλφαβητικά τα ονόματα των απλών διακλαδώσεων χωρίς τους αριθμούς θέσης και τα πολλαπλασιαστικά προθέματα. Μετακίνησε κάθε ομάδα μαζί με τις θέσεις της."
          : "Έλεγξε τη σειρά των ομάδων με βάση την εκφώνηση."
      })]);
    }
    const value = state.selectedValue;
    const rules = {
      "parent-length": "Η ρίζα δηλώνει το πλήθος ατόμων C της κύριας αλυσίδας. Μέτρησέ τα και σύγκρινε τις επιλογές.",
      "bond-type": "Το συνθετικό δηλώνει το είδος των δεσμών μεταξύ ατόμων C. Έλεγξε στο σχέδιο αν οι δεσμοί είναι απλοί ή πολλαπλοί.",
      "branch-locants": "Οι αριθμοί θέσης δείχνουν τα άτομα C στα οποία συνδέονται οι διακλαδώσεις. Έλεγξε τις θέσεις στην κύρια αλυσίδα.",
      "branch-multiplier": "Ο πολλαπλασιαστής δηλώνει το πλήθος των ίδιων διακλαδώσεων. Μέτρησε τις ίδιες ομάδες στο σχέδιο.",
      "hydroxyl-position": "Ο αριθμός θέσης της OH δείχνει το άτομο C στο οποίο συνδέεται. Εντόπισέ το στην αριθμημένη αλυσίδα."
    };
    const part = round.parts.find(item => item.id === state.selectedPartId);
    const rule = rules[family] || round.choices.find(option => option.value === value)?.feedback ||
      "Σύγκρινε το επιλεγμένο συνθετικό με τη δομή και την εκφώνηση.";
    return result([
      check("part", chosen ? "correct" : "incorrect", "selected-part", {
        label: "Συνθετικό προς επισκευή", partId: part?.id,
        text: chosen ? "Εντόπισες το συνθετικό που χρειάζεται επισκευή." : "Διάλεξε το συνθετικό που αφορά η εκφώνηση."
      }),
      check("replacement", !chosen || value === null ? "neutral" : correct ? "correct" : "incorrect", "replacement", {
        label: "Αντικατάσταση", text: !chosen || value === null ? "Επίλεξε πρώτα το συνθετικό και μια αντικατάσταση." :
          correct ? "Η αντικατάσταση συμφωνεί με τη δομή." :
            (verdict.kind === "unchanged" ? "Κράτησες το αρχικό «" + value + "». " : "Η επιλογή «" + value + "» δεν συμφωνεί με τη δομή. ") + rule
      })
    ]);
  }

  function render(doc, diagnosis) {
    const list = doc.createElement("ul");
    list.className = "nl-game-feedback";
    for (const { status, evidence } of diagnosis.criteria) {
      const row = doc.createElement("li"), heading = doc.createElement("div");
      const label = doc.createElement("strong"), mark = doc.createElement("span");
      const values = { correct: ["✓", "Σωστό"], incorrect: ["×", "Χρειάζεται διόρθωση"], neutral: ["—", "Δεν αξιολογήθηκε"] };
      const [symbol, description] = values[status];
      heading.className = "nl-game-feedback-row";
      label.textContent = evidence.label;
      mark.className = "nl-game-feedback-" + status;
      mark.textContent = symbol + " " + description;
      heading.append(label, mark);
      row.append(heading);
      if (evidence.partId) row.dataset.diagnosticPart = evidence.partId;
      if (evidence.text) {
        const text = doc.createElement("p");
        text.textContent = evidence.text;
        row.append(text);
      }
      list.append(row);
    }
    return list;
  }
  global.NameleculeGameFeedback = Object.freeze({ matching, repair, render });
})(typeof window !== "undefined" ? window : globalThis);

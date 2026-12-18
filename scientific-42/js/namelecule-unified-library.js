/* Κοινή πρόσβαση στη ζωντανή απογραφή. Οι επιλογείς αναθέτουν μόνο επαληθευμένες εγγραφές. */
(function (global) {
  const workerSource = new URL("namelecule-unified-catalog-worker.js", document.currentScript.src);
  const libraryRoot = new URL("../", workerSource);
  const sdfTimeoutMs = 2000;
  const sdfBatchTimeoutMs = 6000;
  let pending;

  function showRetry(message) {
    const show = () => {
      const notice = document.createElement("p");
      const retry = document.createElement("a");
      notice.setAttribute("role", "status");
      retry.href = global.location.href;
      retry.target = "_blank";
      retry.rel = "noopener";
      retry.textContent = "Νέα φόρτωση σε άλλη καρτέλα";
      notice.append(message + " ", retry);
      document.body.prepend(notice);
    };
    if (document.body) show();
    else document.addEventListener("DOMContentLoaded", show, {once:true});
  }

  async function completeForms(rows) {
    let next = 0;
    const batchSignal = AbortSignal.timeout(sdfBatchTimeoutMs);
    async function examine() {
      while (next < rows.length) {
        const row = rows[next++];
        if (!row.forms) {
          row.forms = Object.freeze({condensed:false, expanded:false, skeletal:false, sdf:false});
          Object.freeze(row);
          continue;
        }
        const file = new URL(row.source3D, libraryRoot);
        row.forms.sdf = row.embedded3D;
        if (!row.embedded3D && file.origin === libraryRoot.origin && file.pathname.startsWith(libraryRoot.pathname)) {
          try {
            const signal = AbortSignal.any([batchSignal, AbortSignal.timeout(sdfTimeoutMs)]);
            signal.throwIfAborted();
            const response = await fetch(file, {method:"HEAD", redirect:"error", cache:"no-store", signal});
            row.forms.sdf = response.ok;
            if (!response.ok) row.sdfStatus = "Ο τοπικός πόρος SDF δεν είναι διαθέσιμος.";
          } catch (error) {
            row.sdfStatus = error.name === "TimeoutError"
              ? "Ο τοπικός πόρος SDF άργησε να απαντήσει."
              : "Η επαλήθευση του τοπικού SDF απέτυχε.";
          }
        }
        Object.freeze(row.classification);
        Object.freeze(row.forms);
        Object.freeze(row);
      }
    }
    await Promise.all(Array.from({length:8},examine));
    if (rows.some(row => row.sdfStatus)) {
      showRetry("Ορισμένοι μοριακοί πόροι δεν φορτώθηκαν. Η δραστηριότητα χρησιμοποιεί όσους πόρους έχουν επαληθευτεί.");
    }
    return Object.freeze(rows);
  }
  function ready() {
    if (!pending) {
      pending = new Promise((resolve, reject) => {
        const worker = new Worker(workerSource);
        const timer = setTimeout(() => finish(reject, Error("Η απογραφή άργησε.")), 25000);
        function finish(callback, value) {
          clearTimeout(timer);
          worker.terminate();
          callback(value);
        }
        worker.addEventListener("error", () => finish(reject, Error("Η κοινή βιβλιοθήκη δεν φορτώθηκε.")), {once:true});
        worker.addEventListener("message", ({data}) => {
          if (data.error || !Array.isArray(data.rows)) {
            finish(reject, Error(data.error || "Μη έγκυρη απογραφή."));
            return;
          }
          finish(resolve, completeForms(data.rows));
        }, {once:true});
      }).catch(error => {
        pending = null;
        showRetry("Η κοινή βιβλιοθήκη δεν φορτώθηκε.");
        throw error;
      });
    }
    return pending;
  }
  async function assess(criterion) {
    const rows = await ready();
    return Promise.all(rows.map(async row => ({
      id:row.id,
      decision:row.status ? {accepted:false, reason:row.status} : await criterion(row)
    })));
  }
  function review(game, row, approved = new Set()) {
    if (row.status || !row.forms.expanded) return {accepted:false, reason:row.status || "Λείπει ανεπτυγμένος τύπος."};
    if (game === "builder") return {accepted:row.forms.condensed, reason:row.forms.condensed ? "" : "Λείπει συνεπτυγμένος τύπος."};
    if (game === "matching") {
      const accepted = Object.values(row.forms).every(Boolean);
      return {accepted, reason:accepted ? "" : (row.sdfStatus || "Λείπει υποχρεωτική αναπαράσταση.")};
    }
    if (game === "puzzle" && row.alkaneLevel && global.NameleculeMolecularPuzzleEngine) {
      try {
        const engine = global.NameleculeMolecularPuzzleEngine;
        const graph = engine.parseMol(row.mol);
        if (engine.grade(graph,graph).correct)
          return {accepted:approved.has(row.id), reason:approved.has(row.id) ? "" : "Ο γράφος είναι κατασκευάσιμος. Εκκρεμεί η εγγενής δρομολόγηση."};
      } catch (_) { return {accepted:false, reason:"Ο εγγενής γράφος δεν γίνεται δεκτός."}; }
    }
    const reasons = {
      repair:"Λείπει επαληθευμένη εκφώνηση διόρθωσης.",
      puzzle:"Λείπει συμβατό εγγενές προφίλ.",
      detective:"Λείπει εγκεκριμένη αποστολή.",
      gps:"Λείπει επαληθευμένη απεικόνιση διαδρομής και ισοδύναμων αριθμήσεων."
    };
    if (!Object.hasOwn(reasons,game)) throw Error("Άγνωστο παιχνίδι.");
    return {accepted:approved.has(row.id), reason:approved.has(row.id) ? "" : reasons[game]};
  }
  global.NameleculeUnifiedLibrary = Object.freeze({ready, assess, review});
})(window);

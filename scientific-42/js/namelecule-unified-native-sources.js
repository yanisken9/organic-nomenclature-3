/* Οι εγκεκριμένες συνταγές χρησιμοποιούν την κοινή βιβλιοθήκη και την εγγενή τους πολιτική. */
(function (global) {
  "use strict";
  const root = new URL("../", document.currentScript.src);
  async function read(path, format, signal) {
    const response = await fetch(new URL(path, root), {signal});
    if (!response.ok) throw new Error("Η εγκεκριμένη πηγή δεν φορτώθηκε.");
    return response[format]();
  }
  function isNative(bank, profile, game) {
    if (bank) return bank.games.includes(game);
    return profile || game === "gps" || game === "detective" || game === "puzzle";
  }
  async function assessFor(game, {signal, requireComplete = false} = {}) {
    const [library, theory] = await Promise.all([
      global.NameleculeUnifiedLibrary.ready(), read("design/theory-library.html", "text", signal)
    ]);
    signal?.throwIfAborted();
    const review = global.NameleculeUnifiedLibrary.review;
    const doc = new DOMParser().parseFromString(theory, "text/html");
    const paths = [...new Set([...doc.querySelectorAll(".lesson a[href], a.action[href]")].map(link =>
      new URL(link.getAttribute("href"), new URL("design/theory-library.html", root)).searchParams.get("scenario"))
      .filter(path => path && /^scenarios\/[a-z0-9-]+\.scenario\.json$/.test(path)))];
    if (!paths.length) throw new Error("Δεν βρέθηκαν μαθήματα.");
    const scenarios = await Promise.all(paths.map(path => read(path, "json", signal)));
    const groups = new Map();
    for (const scenario of scenarios) {
      for (const step of scenario.steps) {
        const recipe = step.checkpoint?.round;
        if (recipe?.version !== 2 || recipe.roundCount !== 3) continue;
        const bank = global.NameleculeCheckpointBanks.get(recipe.catalogRevision);
        const profile = ["monoalcohols", "other-alcohols"].map(key => global.NameleculeGameProfiles.get(key))
          .find(value => value.catalog.revision === recipe.catalogRevision);
        if (!isNative(bank, profile, game)) continue;
        const source = bank?.id || profile?.source || "enriched";
        const policy = global.NameleculeGameLevels.forSource(source);
        if (!groups.has(source)) groups.set(source, {
          label: source === "enriched" ? "Αλκάνια" : scenario.title || profile?.categoryLabel,
          policy, source, levels: new Map()
        });
        for (const level of recipe.allowedLevels) {
          const pool = policy.poolFor(level);
          if (pool.length < 3) continue;
          groups.get(source).levels.set(level, { recipe, ids: pool });
        }
      }
    }
    const approved = new Set([...groups.values()].flatMap(group =>
      [...group.levels.values()].flatMap(level => level.ids)));
    const decisions = new Map(library.map(row => [row.id, review(game, row, approved)]));
    // Ο εγγενής αξιολογητής ιστορικών προσπαθειών απαιτεί ακέραιη τη δεξαμενή.
    for (const group of groups.values()) {
      for (const [level, data] of group.levels) {
        if (!data.ids.every(id => decisions.get(id)?.accepted)) {
          if (requireComplete) throw new Error("Η εγκεκριμένη δεξαμενή δεν επαληθεύτηκε πλήρως.");
          group.levels.delete(level);
        }
      }
    }
    return {groups: [...groups.values()].filter(group => group.levels.size), decisions};
  }
  async function groupsFor(game, options) { return (await assessFor(game, options)).groups; }
  function roundFor(group, level, seed) {
    const context = group.policy.makeContext({ source: group.source, level, seed });
    return global.NameleculeGeneratedRepairCheckpoint.roundRecipe(group.levels.get(level).recipe, context);
  }
  global.NameleculeUnifiedNativeSources = Object.freeze({ assessFor, groupsFor, roundFor });
})(window);

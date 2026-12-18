/* Explicit lesson chemistry profiles. Default alkane contracts remain unchanged. */
(function (global) {
  "use strict";
  const ENGINE = "3f9382b45535ab101546fc70fe6c7264efcfe5ff4b6ea15deb9c4e80a38a5306";
  const bands = Object.freeze({
    1: Object.freeze(["ethanol", "propanol_1", "butanol_1"]),
    2: Object.freeze(["butanol_2", "methyl_4_pentanol_2", "methyl_2_propanol_1"]),
    3: Object.freeze(["dimethyl_2_2_pentanol_3", "isopropyl_4_dimethyl_3_5_heptanol_2", "ethyl_2_butanol_1"])
  });
  const ids = Object.freeze([].concat(bands[1], bands[2], bands[3]));
  const catalog = Object.freeze({ id: "monoalcohols", source: "monoalcohols", version: 1, catalogVersion: 1,
    file: "games/data/monoalcohol-structures-v1.json", gameFile: "data/monoalcohol-structures-v1.json",
    revision: "4d3bc341fae79745e52e4512b7027e6307cbc9666c10d4f0971a292b6d6ad820",
    sha256: "03e5736dc5b494872399a0c273a3efb14011c2e80a1da635259f5edee38ad209",
    engineSHA256: ENGINE, count: 9, moleculeIds: ids, ids: ids });
  const monoalcohols = Object.freeze({ id: "monoalcohols", source: "monoalcohols", seriesKey: "alcohol",
    chemicalClass: "alcohols", categoryLabel: "Κορεσμένες μονοσθενείς αλκοόλες",
    policyVersion: "monoalcohols-levels-v1", engineSHA256: ENGINE, moleculeIds: ids, levelBands: bands,
    descriptions: Object.freeze({ 1: "Χωρίς διακλαδώσεις και με ακραία OH",
      2: "Θέση της OH και πρώτες διακλαδώσεις", 3: "Σύνθετη επιλογή αλυσίδας και αρίθμησης" }),
    catalog: catalog, setIds: Object.freeze(["monoalcohols-terminal", "monoalcohols-numbering"]) });
  const otherBands = Object.freeze({
    1: Object.freeze(["propanediol_1_2", "propanetriol", "methyl_2_propanediol_1_2"]),
    2: Object.freeze(["butene_3_ol_2", "penten_4_ol_2", "penten_2_ol_1", "methyl_3_buten_3_ol_2"]),
    3: Object.freeze(["methyl_3_pentyn_4_ol_2", "methyl_4_penten_4_yn_2_ol_1", "ethyl_3_methyl_4_hexen_3_yn_5_ol_2"])
  });
  const otherIds = Object.freeze([].concat(otherBands[1], otherBands[2], otherBands[3]));
  const otherCatalog = Object.freeze({ id: "other-alcohols", source: "other-alcohols", version: 1, catalogVersion: 1,
    file: "games/data/other-alcohol-structures-v1.json", gameFile: "data/other-alcohol-structures-v1.json",
    revision: "e57bdd7e574467dbbcf6c412ba70b5695cf86b6833ef265487473b1e4ecbfec8",
    sha256: "072012c5cc69cafffa70d0dc2892a8e7a31596e1e7a3a0d23b5653bafe5d0a0f",
    engineSHA256: ENGINE, count: 10, moleculeIds: otherIds, ids: otherIds });
  const otherAlcohols = Object.freeze({ id: "other-alcohols", source: "other-alcohols", seriesKey: "alcohol",
    chemicalClass: "alcohols", categoryLabel: "Άλλες αλκοόλες",
    policyVersion: "other-alcohols-levels-v1", engineSHA256: ENGINE, moleculeIds: otherIds, levelBands: otherBands,
    descriptions: Object.freeze({ 1: "Πλήθος OH και επιλογή κύριας αλυσίδας",
      2: "OH, διπλός δεσμός και διακλάδωση", 3: "Τριπλός δεσμός και συνδυασμός πολλαπλών δεσμών" }),
    catalog: otherCatalog, setIds: Object.freeze(["other-alcohols-polyols", "other-alcohols-unsaturation"]) });
  const alkanes = Object.freeze({ id: "alkanes", source: "enriched", seriesKey: "alkanes",
    chemicalClass: "hydrocarbons", policyVersion: "alkanes-levels-v1", engineSHA256: ENGINE });
  function get(reference) {
    const value = reference && typeof reference === "object" ? reference.source || reference.id : reference;
    if (value === "monoalcohols") return monoalcohols;
    if (value === "other-alcohols") return otherAlcohols;
    if (value === undefined || value === null || value === "alkanes" || value === "legacy" || value === "enriched") return alkanes;
    throw new Error("Unknown game chemistry profile");
  }
  function isAlcohol(analysis) {
    return !!analysis && !!analysis.classification && analysis.classification.seriesKey === "alcohol" &&
      analysis.classification.chemicalClass === "alcohols";
  }
  function legacyComponentRole(analysis, slot) {
    if (!analysis || !Array.isArray(analysis.parts) || analysis.parts.length !== 12) throw new Error("Invalid name components");
    if (slot === 5) return "parent";
    if (slot === 6) return "bonds";
    if (slot === 9) return "class";
    if (isAlcohol(analysis) && (slot === 4 || slot === 0 && !analysis.parts[1])) return "hydroxyl-position";
    if (slot === 0 || slot === 2) return "branch-positions";
    if (slot === 1 || slot === 3) return "branches";
    return null;
  }
  function checkedParts(analysis) {
    if (!analysis || !Array.isArray(analysis.parts) || analysis.parts.length !== 12) throw new Error("Invalid name components");
    return analysis.parts.map(function (part) { return part == null ? "" : String(part); });
  }
  // Match the native Greek component boxes: the connector belongs to the
  // preceding box, while the immutable raw core components remain untouched.
  function displayParts(analysis) {
    const parts = checkedParts(analysis);
    const vowels = new Set(["α", "ε", "η", "ι", "ο", "υ", "ω", "ά", "έ", "ή", "ί", "ό", "ύ", "ώ"]);
    function consonant(ch) { return /[\u0370-\u03ff\u1f00-\u1fff]/u.test(ch) && !vowels.has(ch); }
    return parts.map(function (part, slot) {
      if (!part) return "";
      const next = parts.findIndex(function (value, index) { return index > slot && !!value; });
      if (next < 0 || analysis.classification && analysis.classification.chemicalClass === "esters" && slot < 10 && next >= 10) return part;
      const last = part[part.length - 1], first = parts[next][0];
      return consonant(last) && consonant(first) ? part + (["π", "τ", "ξ"].includes(last) && first === "δ" ? "α" : "ο") : part;
    });
  }
  function componentInfo(analysis, slot) {
    const parts = checkedParts(analysis);
    if (!Number.isInteger(slot) || slot < 0 || slot >= 12) throw new Error("Invalid name component slot");
    if (analysis.source !== "other-alcohols") return { role: legacyComponentRole(analysis, slot) };
    if (!parts[slot]) return { role: null };
    if (!isAlcohol(analysis) || !Array.isArray(analysis.hydroxyls) || !analysis.hydroxyls.length || !Array.isArray(analysis.multipleBonds)) throw new Error("Invalid other-alcohol analysis");
    const hydroxylCount = analysis.hydroxyls.length;
    const doubles = analysis.multipleBonds.filter(function (bond) { return bond.order === 2; });
    const triples = analysis.multipleBonds.filter(function (bond) { return bond.order === 3; });
    const locants = (parts[slot].match(/\d+/g) || []).map(Number);
    function hydroxyl(role) { return { role: role, locants: locants, hydroxylCount: hydroxylCount }; }
    function bondPosition(order) { return { role: order === 2 ? "double-bond-position" : "triple-bond-position", locants: locants, order: order }; }
    if (slot === 5) return { role: "parent" };
    if (slot === 1 || slot === 3) return { role: "branches" };
    if (slot === 2 || slot === 0 && parts[1]) return { role: "branch-positions", locants: locants };
    if (slot === 6 || slot === 8) return { role: "bonds", order: slot === 8 ? 3 : doubles.length ? 2 : triples.length ? 3 : 1 };
    if (slot === 9) return locants.length ? hydroxyl("hydroxyl-ending") : { role: "class", hydroxylCount: hydroxylCount };
    if (slot === 0 || slot === 4) return doubles.length || triples.length ? bondPosition(doubles.length ? 2 : 3) : hydroxyl("hydroxyl-position");
    if (slot === 7) return doubles.length && triples.length ? bondPosition(3) : hydroxyl("hydroxyl-position");
    return { role: null };
  }
  function componentRole(analysis, slot) { return analysis && analysis.source === "other-alcohols" ? componentInfo(analysis, slot).role : legacyComponentRole(analysis, slot); }
  const api = Object.freeze({ get: get, monoalcohols: monoalcohols, otherAlcohols: otherAlcohols, alkanes: alkanes,
    isAlcohol: isAlcohol, componentRole: componentRole, componentInfo: componentInfo, displayParts: displayParts });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.NameleculeGameProfiles = api;
}(typeof globalThis !== "undefined" ? globalThis : this));

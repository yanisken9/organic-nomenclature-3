/* Επαληθευμένη κοινή προέλευση ανεπτυγμένων τύπων. */
(function (global) {
  "use strict";
  const root = new URL("../", document.currentScript.src);
  const catalogPath = "games/assets/gps-canonical-v1/provenance.json";
  const catalogSHA = "b23e58efc56ff64c52dbed9e78e6d0d8f3afd45bb026481244112be2e6423e01";
  const correctionIds = new Set(["ethyl_3_isopropyl_2_dimethyl_4_5_hexadien_2_4_dioic_acid"]);
  const encoder = new TextEncoder();
  const images = new Map();
  let pendingCatalog;

  async function digest(bytes) {
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, "0")).join("");
  }

  async function verifiedBytes(path, hash, signal) {
    const url = new URL(path, root);
    url.searchParams.set("v", hash);
    const response = await fetch(url, {redirect:"error", signal:signal ?? AbortSignal.timeout?.(10000)});
    if (!response.ok) throw Error(`Αδυναμία φόρτωσης μοριακού πόρου (HTTP ${response.status}).`);
    const bytes = await response.arrayBuffer();
    if (await digest(bytes) !== hash) throw Error("Ασυμφωνία SHA-256 μοριακού πόρου.");
    signal?.throwIfAborted();
    return bytes;
  }

  function freezeTree(value) {
    if (value && typeof value === "object") {
      Object.values(value).forEach(freezeTree);
      Object.freeze(value);
    }
    return value;
  }

  async function read(signal) {
    signal?.throwIfAborted();
    if (!pendingCatalog) pendingCatalog = verifiedBytes(catalogPath, catalogSHA)
      .then(bytes => JSON.parse(new TextDecoder("utf-8", {fatal:true}).decode(bytes)))
      .then(value => {
        if (value.schemaVersion !== 1 || !value.molecules) throw Error("Άγνωστη έκδοση καταλόγου μοριακών πόρων.");
        return freezeTree(value);
      }).catch(error => { pendingCatalog = undefined; throw error; });
    const data = await pendingCatalog;
    signal?.throwIfAborted();
    return data;
  }

  function isApproved(row) {
    const correction = row?.geometryCorrection;
    return correction?.enabled === true && correction.form === "expanded" &&
      correction.approval?.personal === "accepted" && correction.approval.scientific === "verified";
  }

  function hasCorrection(id) {
    return correctionIds.has(id);
  }

  async function resolve(id, request, signal) {
    if (request.form !== "expanded" || !hasCorrection(id)) return null;
    const catalog = await read(signal);
    const row = Object.hasOwn(catalog.molecules, id) ? catalog.molecules[id] : undefined;
    if (!isApproved(row)) return null;
    const sourceSHA = request.sourceSHA256 ??
      (typeof request.nativeMOL === "string" ? await digest(encoder.encode(request.nativeMOL)) : null);
    if (row.assessmentSourceSHA256 !== sourceSHA || row.geometryCorrection.originalAsset !== request.originalAsset)
      return null;
    return row;
  }

  function svgBytes(row, signal) {
    if (!/^assets\/gps-canonical-v1\/[a-z0-9_]+-expanded\.svg$/.test(row.asset))
      throw Error("Μη έγκυρο παράγωγο μοριακής γεωμετρίας.");
    return verifiedBytes("games/" + row.asset, row.assetSHA256, signal);
  }

  function imageURL(path, hash) {
    const key = path + ":" + hash;
    if (!images.has(key)) images.set(key, verifiedBytes(path, hash)
      .then(bytes => URL.createObjectURL(new Blob([bytes], {type:"image/svg+xml"})))
      .catch(error => { images.delete(key); throw error; }));
    return images.get(key);
  }

  function svgURL(row) {
    return imageURL("games/" + row.asset, row.assetSHA256);
  }

  global.NameleculePresentationCatalog = Object.freeze({
    read, resolve, isApproved, hasCorrection, digest, verifiedBytes, svgBytes, svgURL, imageURL
  });
})(window);

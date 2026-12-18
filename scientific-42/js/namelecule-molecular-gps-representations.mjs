import { alignCondensed } from "./namelecule-gps-orientation.mjs?v=74376dab1af4ffeddce0f52d971e96c230d904667a778c12383582218ce2b428";
/* Οι όψεις του GPS αντλούν από τις ίδιες μοριακές εγγραφές. */
const folder = "games/assets/gps-sc35-condensed/";
const catalogSHA256 = "4bc4394e53b0d7403d6ff490cab7fae1f6579691bc74f4ce265071e63d43691f";
const namespace = "http://www.w3.org/2000/svg";
const textDecoder = new TextDecoder("utf-8", { fatal: true });
const textEncoder = new TextEncoder();
const elementNames = new Set(["svg", "g", "line", "text", "tspan", "rect"]);
let pendingCatalog;

function requireDrawing(condition) {
  if (!condition) throw new Error("Ο συνεπτυγμένος τύπος δεν επαληθεύτηκε.");
}

function orderedEdge(a, b, order) {
  return [Math.min(a, b), Math.max(a, b), order].join(":");
}

function validateReferences(entry, row) {
  const snapshot = entry.snapshot;
  const elements = new Map(snapshot.atoms.map(atom => [atom.id, atom.element]));
  requireDrawing(row.atoms.length === new Set(row.atoms).size &&
    row.atoms.length === [...elements.values()].filter(type => type !== "H").length &&
    row.atoms.every(id => elements.has(id) && elements.get(id) !== "H"));
  const bonds = new Map(snapshot.bonds.map(({a, b, order, id}) => [orderedEdge(a, b, order), id]));
  const nativeBondIds = row.nativeBonds.map(([a, b, order]) =>
    bonds.get(orderedEdge(row.atoms[a - 1], row.atoms[b - 1], order)));
  requireDrawing(nativeBondIds.every(Number.isInteger) && new Set(nativeBondIds).size === nativeBondIds.length);
  const knownBonds = new Set(nativeBondIds);
  const heavyBonds = snapshot.bonds.filter(({ a, b }) => elements.get(a) !== "H" && elements.get(b) !== "H");
  const hiddenBonds = snapshot.bonds.filter(({ a, b }) => elements.get(a) === "H" || elements.get(b) === "H");
  requireDrawing(heavyBonds.length === knownBonds.size &&
    hiddenBonds.length === Object.keys(row.implicitBonds).length &&
    Object.keys(row.visibleAtoms).length === elements.size);
  for (const [id, label] of Object.entries(row.implicitBonds)) {
    const bond = snapshot.bonds.find(bond => bond.id === Number(id));
    requireDrawing(bond?.order === 1 && (elements.get(bond.a) === "H" || elements.get(bond.b) === "H") &&
      row.visibleAtoms[bond.a] === label && row.visibleAtoms[bond.b] === label);
  }
  requireDrawing(row.strokes.every(id => knownBonds.has(id)) &&
    Object.keys(row.collapsed).every(id => knownBonds.has(Number(id))));
  for (const [index, id] of nativeBondIds.entries()) {
    const [a, b, order] = row.nativeBonds[index];
    const visible = row.strokes.filter(value => value === id).length;
    const collapsed = row.collapsed[id];
    requireDrawing(collapsed === undefined ? visible === order :
      !visible && row.visibleAtoms[row.atoms[a - 1]] === collapsed &&
      row.visibleAtoms[row.atoms[b - 1]] === collapsed && elements.get(row.atoms[collapsed - 1]) === "C");
  }
}

function decorate(bytes, row, entry) {
  const root = new DOMParser().parseFromString(textDecoder.decode(bytes), "image/svg+xml").documentElement;
  requireDrawing(root.localName === "svg" && root.namespaceURI === namespace &&
    [...root.querySelectorAll("*")].every(e => e.namespaceURI === namespace && elementNames.has(e.localName) &&
      ![...e.attributes].some(a => /^on/i.test(a.localName) || a.localName === "href")));
  const labels = new Map();
  const carbonIds = new Set(entry.carbonIds);
  const visibleCarbons = new Set();
  for (const label of root.querySelectorAll('text[data-namelecule-role="label"]')) {
    const index = Number(label.dataset.nameleculeAtom);
    const id = row.atoms[index - 1];
    requireDrawing(id && !labels.has(index) && row.visibleAtoms[id] === index);
    labels.set(index, label);
    label.dataset.nameleculeAtom = String(id);
    if (carbonIds.has(id)) {
      const character = Number(label.dataset.gpsCarbonCharacter);
      requireDrawing(label.textContent[character] === "C");
      let offset = 0;
      const glyph = [...label.children].find(part => {
        const begins = offset === character;
        offset += part.textContent.length;
        return begins && part.textContent === "C" && part.localName === "tspan";
      });
      requireDrawing(glyph);
      glyph.dataset.gpsCarbonGlyph = "";
      visibleCarbons.add(id);
      label.dataset.gpsAtom = String(id);
      label.setAttribute("role", "button");
    }
  }
  requireDrawing(visibleCarbons.size === carbonIds.size);
  for (const rect of root.querySelectorAll('rect[data-namelecule-role="backplate"]')) {
    const index = Number(rect.dataset.nameleculeAtom);
    requireDrawing(labels.has(index));
    rect.dataset.nameleculeAtom = labels.get(index).dataset.nameleculeAtom;
    if (labels.get(index).hasAttribute("data-gps-atom")) rect.dataset.gpsBackplate = rect.dataset.nameleculeAtom;
  }
  const lines = [...root.querySelectorAll("line")];
  requireDrawing(lines.length === row.strokes.length);
  lines.forEach((line, index) => { line.dataset.gpsBond = String(row.strokes[index]); });
  for (const [id, index] of Object.entries(row.visibleAtoms)) {
    const label = labels.get(index);
    requireDrawing(label && entry.snapshot.atoms.some(atom => atom.id === Number(id)));
    label.dataset.gpsVisibleAtoms = [label.dataset.gpsVisibleAtoms, id].filter(Boolean).join(" ");
  }
  for (const [id, index] of Object.entries({ ...row.collapsed, ...row.implicitBonds })) {
    const label = labels.get(index);
    requireDrawing(label);
    label.dataset.gpsCollapsedBonds = [label.dataset.gpsCollapsedBonds, id].filter(Boolean).join(" ");
  }
  root.classList.add("nl-gps-molecule-svg");
  root.dataset.gpsRepresentation = "condensed";
  const width = Number(root.getAttribute("width"));
  const font = Number(root.dataset.uniformAtomFontPixels);
  requireDrawing(width > 0 && font > 0);
  // The viewer's page background is outside the chemical drawing. Keep
  // atom backplates and use the GPS viewport, not the export viewport.
  const background = root.querySelector(':scope > g > rect[x="0"][y="0"][fill="white"][stroke="none"]:not([data-namelecule-role])');
  background?.remove();
  root.style.removeProperty("width");
  root.style.removeProperty("height");
  root.setAttribute("role", "group");
  root.setAttribute("aria-label", "Συνεπτυγμένος τύπος");
  return root;
}

export async function condensedDrawing(entry) {
  const catalog = window.NameleculePresentationCatalog;
  pendingCatalog ??= catalog.verifiedBytes(folder + "manifest.json", catalogSHA256)
    .then(bytes => JSON.parse(textDecoder.decode(bytes)))
    .catch(error => { pendingCatalog = undefined; throw error; });
  const data = await pendingCatalog;
  requireDrawing(data.schemaVersion === 2);
  if (!Object.hasOwn(data.molecules, entry.moleculeId)) return null;
  const row = data.molecules[entry.moleculeId];
  requireDrawing(window.NameleculeMolecularGPSEngine.isVerifiedEntry(entry) &&
    row.assessmentSHA256 === entry.sourceSHA256 && /^[a-z0-9_]+$/.test(entry.moleculeId));
  if (row.sourceFile) {
    requireDrawing(row.sourceFile === `mols/namelecule-monoalcohols-v1/${entry.moleculeId}_2D_Condensed.mol`);
    await catalog.verifiedBytes(row.sourceFile, row.sourceSHA256);
  } else {
    const source = window.MOL2D?.[entry.moleculeId]?.condensed;
    requireDrawing(typeof source === "string" && await catalog.digest(textEncoder.encode(source)) === row.sourceSHA256);
  }
  validateReferences(entry, row);
  const bytes = await catalog.verifiedBytes(folder + entry.moleculeId + ".svg", row.svgSHA256);
  return { svg: await alignCondensed(entry, decorate(bytes, row, entry)), originalTopics: data.originalTopicMolecules.includes(entry.moleculeId) };
}

export function indexedMarks(svg, target) {
  const labels = new Set();
  const strokes = new Set();
  for (const id of target.atoms) {
    const matches = svg.querySelectorAll('[data-gps-visible-atoms~="' + id + '"]');
    if (!matches.length) throw new Error("Λείπει η αντίστοιχη ορατή ομάδα.");
    matches.forEach(label => labels.add(label));
  }
  for (const id of target.bonds) {
    const lines = svg.querySelectorAll('[data-gps-bond="' + id + '"]');
    if (lines.length) lines.forEach(line => strokes.add(line));
    else {
      const matches = svg.querySelectorAll('[data-gps-collapsed-bonds~="' + id + '"]');
      if (!matches.length) throw new Error("Λείπει η αντίστοιχη ορατή ομάδα δεσμών.");
      matches.forEach(label => labels.add(label));
    }
  }
  return { labels, strokes };
}

export async function skeletalDrawing(entry, showCarbonHydrogens = false) {
  const adapter = await import("./namelecule-molecular-gps-skeletal.mjs?v=8b4a2772299d6d722f9dbff184cff3ea1c44dbf9d4342224fd54d2d84b2a6b2a");
  return adapter.skeletalDrawing(entry, showCarbonHydrogens);
}

export function chnDrawing(entry) {
  return skeletalDrawing(entry, true);
}

export async function threeDDrawing(entry) {
  const adapter = await import("./namelecule-molecular-gps-3d.mjs?v=40a2deb24ae0ea1f13312849a6c35824804f1cf92fa10a2ad3f0afae2caa5ebd");
  const model = await adapter.fetch3DModel(entry);
  return model && { model, mount: adapter.mount3D };
}

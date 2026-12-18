import { angleFor, rotated } from "./namelecule-gps-orientation.mjs?v=74376dab1af4ffeddce0f52d971e96c230d904667a778c12383582218ce2b428";
/* Indexed skeletal presentation of the same assessed molecular graph. */
const catalogPath = "games/assets/gps-sc40-skeletal/manifest.json";
const catalogDigest = "5276c996b79b2346d24d44a01fef1477bea56fbe697cbc826fb8fa6555d07a64";
const svgNamespace = "http://www.w3.org/2000/svg";
const atomFontSize = 18;
const fontFamily = "system-ui, sans-serif";
let pendingCatalog;

function requireSkeletal(condition) {
  if (!condition) throw new Error("Ο σκελετικός τύπος δεν επαληθεύτηκε.");
}

function svgElement(name, attributes) {
  const element = document.createElementNS(svgNamespace, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

function chemicalLabel(atom, neighbours, count, showCarbonHydrogens) {
  if (atom.element === "C") {
    const cumulene = neighbours.length === 2 && neighbours.every(({order}) => order === 2);
    if (cumulene) return { text: "C", elementIndex: 0 };
    const singleNeighbours = neighbours.length === 2 && neighbours.every(({order}) => order === 1);
    const aligned = singleNeighbours && (() => {
      const [a,b] = neighbours.map(neighbour => [neighbour.x - atom.x, neighbour.y - atom.y]);
      return (a[0]*b[0]+a[1]*b[1]) / (Math.hypot(...a)*Math.hypot(...b)) < Math.cos(175 * Math.PI / 180);
    })();
    if (!showCarbonHydrogens && count > 2 && !aligned) return null;
  } else if (atom.element !== "O") return { text: atom.element, elementIndex: 0 };
  if (!atom.h) return { text: atom.element, elementIndex: 0 };
  const hydrogen = atom.h === 1 ? "H" : "H" + atom.h;
  const horizontal = neighbours.map(neighbour => (neighbour.x - atom.x) /
    Math.hypot(neighbour.x - atom.x, neighbour.y - atom.y));
  const hydrogenFirst = neighbours.length === 1 ? neighbours[0].x > atom.x + 8 :
    showCarbonHydrogens && Math.max(0, ...horizontal) > -Math.min(0, ...horizontal);
  return { text: hydrogenFirst ? hydrogen + atom.element : atom.element + hydrogen,
    elementIndex: hydrogenFirst ? hydrogen.length : 0 };
}

function labelFor(atom, specification, context, groups, measureGlyphs) {
  const { text, elementIndex } = specification;
  const isDigit = character => /[0-9]/u.test(character);
  const characters = [...text].map(character => {
    const size = isDigit(character) ? atomFontSize * .72 : atomFontSize;
    context.font = size + "px " + fontFamily;
    return { character, width: context.measureText(character).width, size };
  });
  const symbol = characters[elementIndex];
  const before = characters.slice(0, elementIndex).reduce((sum, item) => sum + item.width, 0);
  const start = atom.x - before - symbol.width / 2;
  const width = characters.reduce((sum,item) => sum + item.width, 0);
  const y = atom.y + atomFontSize * .35;
  const label = svgElement("text", { x: start, y, "font-size": atomFontSize,
    "font-family": fontFamily, fill: "#253b40", "pointer-events": "none",
    "data-namelecule-role": "label", "data-namelecule-atom": atom.id,
    "data-gps-visible-atoms": groups.atoms.join(" "),
    "data-gps-collapsed-bonds": groups.bonds.join(" ") });
  const ink = [];
  let x = start;
  for (const [index, { character, size, width }] of characters.entries()) {
    let glyph;
    if (isDigit(character)) {
      glyph = svgElement("tspan", measureGlyphs ? {"font-size":size} : {"font-size":size,"baseline-shift":"sub"});
    } else if (index === elementIndex && atom.element === "O") {
      glyph = svgElement("tspan", { fill:"#FF0D0D", "data-gps-oxygen":"" });
    } else if (index === elementIndex && atom.element === "C") {
      glyph = svgElement("tspan", { "data-gps-skeletal-carbon":"" });
    } else if (character === "H") {
      glyph = svgElement("tspan", { fill:"#909090" });
    } else if (index === elementIndex) {
      glyph = svgElement("tspan", { "data-gps-element-ink":"" });
    }
    if (measureGlyphs) {
      glyph ??= svgElement("tspan", {});
      const baseline = y + (isDigit(character) ? size*.32 : 0);
      glyph.setAttribute("x",x);
      glyph.setAttribute("y",baseline);
      context.font = (index === elementIndex && character === "C" ? "800 " : "") + size + "px " + fontFamily;
      const visible = context.measureText(character);
      const gap = 1.5;
      ink.push({left:x-visible.actualBoundingBoxLeft-gap,right:x+visible.actualBoundingBoxRight+gap,
        top:baseline-visible.actualBoundingBoxAscent-gap,bottom:baseline+visible.actualBoundingBoxDescent+gap});
    }
    if (glyph) {
      glyph.textContent = character;
      label.append(glyph);
    } else label.append(character);
    x += width;
  }
  return { label, ink, rectangle: { left: start - 2, right: start + width + 2,
    top: atom.y - atomFontSize * .45 - 2, bottom: atom.y + atomFontSize * .54 + 2 } };
}

function lineClearance(x, y, dx, dy, box) {
  if (!box || x < box.left || x > box.right || y < box.top || y > box.bottom) return 0;
  return Math.min(dx > 0 ? (box.right - x) / dx : dx < 0 ? (box.left - x) / dx : Infinity,
    dy > 0 ? (box.bottom - y) / dy : dy < 0 ? (box.top - y) / dy : Infinity);
}

function rayExit(x, y, dx, dy, box, length) {
  let near = 0, far = length;
  for (const [p,v,low,high] of [[x,dx,box.left,box.right],[y,dy,box.top,box.bottom]]) {
    if (Math.abs(v)<1e-8) {
      if (p<low || p>high) return 0;
      continue;
    }
    const a=(low-p)/v, b=(high-p)/v;
    near=Math.max(near,Math.min(a,b));
    far=Math.min(far,Math.max(a,b));
    if (near>far) return 0;
  }
  return far;
}

function bondStrokes(bond, positions, labels, measured) {
  const a = positions.get(bond.a), b = positions.get(bond.b);
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  requireSkeletal(len > 1);
  const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
  const separation = bond.order === 3 ? 5 : 6;
  return Array.from({ length: bond.order }, (_, index) => {
    const offset = (index - (bond.order - 1) / 2) * separation;
    const ax = a.x - uy * offset, ay = a.y + ux * offset;
    const bx = b.x - uy * offset, by = b.y + ux * offset;
    const inset = Math.abs(offset) * .75;
    const exit = (id,x,y,dx,dy) => measured ? Math.max(0,
      ...(labels.get(id)?.ink ?? []).map(box => rayExit(x,y,dx,dy,box,len))) :
      lineClearance(x,y,dx,dy,labels.get(id)?.rectangle);
    const start = Math.max(inset,exit(a.id,ax,ay,ux,uy));
    const end = Math.max(inset,exit(b.id,bx,by,-ux,-uy));
    return {x1:ax+ux*start,y1:ay+uy*start,x2:bx-ux*end,y2:by-uy*end,length:len-start-end,ratio:(len-start-end)/len};
  });
}

function drawBond(bond, positions, labels, measured) {
  return bondStrokes(bond,positions,labels,measured).map(({x1,y1,x2,y2,length,ratio}) => {
    requireSkeletal(length>2);
    return svgElement("line", { x1,y1,x2,y2,stroke: "#253b40", "stroke-width": 1.65,
      ...(measured ? {"data-gps-visible-bond-ratio":ratio} : {}),
      "stroke-linecap": "round", "vector-effect": "non-scaling-stroke", "data-gps-bond": bond.id });
  });
}

function positionHydrogens(variants, bonds, positions, labels) {
  const score = () => bonds.reduce((penalty,bond) =>
    penalty + bondStrokes(bond,positions,labels,true).reduce((sum,{ratio}) =>
      sum + Math.max(0,.37-ratio)**2 + (1-ratio)*.015,0),0);
  let best = score();
  for (let pass=0; pass<3; pass++) {
    let changed = false;
    for (const [id,others] of variants) {
      const previous = labels.get(id);
      let choice = previous;
      for (const candidate of others) {
        labels.set(id,candidate);
        const penalty = score();
        if (penalty<best-1e-8) {
          best = penalty;
          choice = candidate;
        }
      }
      labels.set(id,choice);
      changed ||= choice !== previous;
    }
    if (!changed) break;
  }
}

async function createSkeletalSVG(entry, row, showCarbonHydrogens) {
  const { atoms, bonds } = entry.snapshot;
  const types = new Map(atoms.map(atom => [atom.id, atom.element]));
  const heavy = atoms.filter(atom => atom.element !== "H");
  const positions = new Map();
  for (const [id, element, x, y, h] of row.atoms) {
    requireSkeletal(!positions.has(id) && element !== "H" && types.get(id) === element &&
      [x, y].every(Number.isFinite) && Number.isInteger(h) && h >= 0);
    positions.set(id, { id, element, x, y, h });
  }
  requireSkeletal(positions.size === heavy.length);
  const angle = await angleFor(entry,positions);
  if (angle) for (const atom of positions.values()) Object.assign(atom,rotated(atom,angle));
  const grouped = new Map(heavy.map(({id}) => [id, { atoms:[id], bonds:[], neighbours:[] }]));
  const actual = [];
  for (const bond of bonds) {
    const { a, b, order, id } = bond;
    if (positions.has(a) && positions.has(b)) {
      grouped.get(a).neighbours.push({ ...positions.get(b), order });
      grouped.get(b).neighbours.push({ ...positions.get(a), order });
      actual.push(bond);
    } else {
      const [present, hydrogen] = positions.has(a) ? [a,b] : [b,a];
      requireSkeletal(positions.has(present) && types.get(hydrogen) === "H" && order === 1);
      const group = grouped.get(present);
      group.atoms.push(hydrogen);
      group.bonds.push(id);
    }
  }
  requireSkeletal(actual.length === row.bonds.length && row.bonds.length === new Set(row.bonds).size &&
    row.bonds.every(id => actual.some(bond => bond.id === id)));
  const context = document.createElement("canvas").getContext("2d");
  requireSkeletal(context);
  const labels = new Map();
  const variants = new Map();
  const vertices = [];
  const carbons = [...positions.values()].filter(atom => atom.element === "C");
  for (const atom of positions.values()) {
    const group = grouped.get(atom.id);
    requireSkeletal(atom.h === group.bonds.length);
    const label = chemicalLabel(atom, group.neighbours, positions.size, showCarbonHydrogens);
    if (!label) continue;
    const make = specification => {
      const result = labelFor(atom,specification,context,group,showCarbonHydrogens);
      if (showCarbonHydrogens && atom.element === "C") {
        result.label.dataset.gpsCarbonCharacter = specification.elementIndex;
        result.label.querySelector("[data-gps-skeletal-carbon]").dataset.gpsCarbonGlyph = "";
      }
      return result;
    };
    const initial = make(label);
    labels.set(atom.id,initial);
    if (showCarbonHydrogens && atom.h && atom.element === "C") {
      const hydrogen = label.text.replace("C","");
      const alternative = label.elementIndex ? {text:"C"+hydrogen,elementIndex:0} :
        {text:hydrogen+"C",elementIndex:hydrogen.length};
      variants.set(atom.id,[initial,make(alternative)]);
    }
  }
  if (showCarbonHydrogens) positionHydrogens(variants,actual,positions,labels);
  for (const atom of carbons) {
      const group = grouped.get(atom.id);
      const nearest = Math.min(...carbons.filter(other => other !== atom)
        .map(other => Math.hypot(other.x - atom.x, other.y - atom.y)));
      const hitRadius = Math.min(12, nearest * .48);
      const vertex = svgElement("circle", { cx: atom.x, cy: atom.y, r: hitRadius, role: "button",
        "data-gps-atom": atom.id, "data-gps-vertex": "", "data-namelecule-atom": atom.id,
        "data-gps-visible-atoms": group.atoms.join(" "),
        "data-gps-collapsed-bonds": group.bonds.join(" ") });
      // An explicit carbon label, including its H and subscript, sits inside
      // its circle. The atom coordinate and its hit target stay at the C.
      const box = labels.get(atom.id)?.rectangle;
      const radius = Math.min(7.5, hitRadius * .72);
      const marker = showCarbonHydrogens ? null : svgElement("circle", {
        cx: box ? (box.left + box.right) / 2 : atom.x,
        cy: box ? (box.top + box.bottom) / 2 : atom.y,
        r: box ? Math.hypot(box.right - box.left, box.bottom - box.top) / 2 : radius,
        "data-gps-vertex-mark": "", "pointer-events": "none", "aria-hidden": "true"
      });
      vertices.push({ vertex, marker, label: labels.get(atom.id)?.label });
  }
  requireSkeletal(vertices.length === entry.carbonIds.length &&
    entry.carbonIds.every(id => positions.get(id)?.element === "C"));
  const regions = [...positions.values()].map(({x,y})=>({left:x-1,right:x+1,top:y-1,bottom:y+1}));
  regions.push(...Array.from(labels.values(), ({rectangle}) => rectangle));
  const padding = 25;
  const left = Math.min(...regions.map(box => box.left)) - padding;
  const top = Math.min(...regions.map(box => box.top)) - padding;
  const width = Math.max(...regions.map(box => box.right)) + padding - left;
  const height = Math.max(...regions.map(box => box.bottom)) + padding - top;
  const root = svgElement("svg", { width, height, viewBox: [left, top, width, height].join(" "),
    class: "nl-gps-molecule-svg", role: "group", "aria-label": showCarbonHydrogens ? "Σκελετικός τύπος με σύμβολα CHₙ" : "Σκελετικός τύπος",
    "data-gps-representation": showCarbonHydrogens ? "chn" : "skeletal", "data-uniform-atom-font-pixels": atomFontSize,
    "data-gps-fixed-font-size": atomFontSize });
  if (angle === null) root.dataset.gpsReferenceDeviation = "";
  else if (angle) root.dataset.gpsReferenceRotation=String(angle);
  if (positions.size === 1 && vertices.length === 1) root.dataset.gpsSkeletalSingleton = "";
  for (const bond of actual) root.append(...drawBond(bond, positions, labels, showCarbonHydrogens));
  root.append(...vertices.flatMap(({vertex, marker, label}) => [vertex, marker, label].filter(Boolean)));
  for (const [id, {label}] of labels) if (positions.get(id).element !== "C") root.append(label);
  return root;
}

export async function skeletalDrawing(entry, showCarbonHydrogens = false) {
  const catalog = window.NameleculePresentationCatalog;
  pendingCatalog ??= catalog.verifiedBytes(catalogPath, catalogDigest)
    .then(bytes => JSON.parse(new TextDecoder("utf-8", {fatal:true}).decode(bytes)))
    .catch(error => { pendingCatalog = undefined; throw error; });
  const data = await pendingCatalog;
  requireSkeletal(data.schemaVersion === 1 && window.NameleculeMolecularGPSEngine.isVerifiedEntry(entry));
  if (!Object.hasOwn(data.molecules, entry.moleculeId)) return null;
  const row = data.molecules[entry.moleculeId];
  requireSkeletal(row.assessmentSHA256 === entry.sourceSHA256);
  if (row.sourceMode === "native-indexed") requireSkeletal(row.sourceSHA256 === entry.sourceSHA256);
  else if (row.sourceMode === "library-provenance") {
    requireSkeletal(row.sourceFile === `mols/namelecule-monoalcohols-v1/${entry.moleculeId}_2D_Skeletal.mol`);
    await catalog.verifiedBytes(row.sourceFile, row.sourceSHA256);
  } else {
    requireSkeletal(["library-unique", "library-historical-index"].includes(row.sourceMode));
    const source = window.MOL2D?.[entry.moleculeId]?.skeletal;
    requireSkeletal(typeof source === "string" && await catalog.digest(new TextEncoder().encode(source)) === row.sourceSHA256);
  }
  return { svg: await createSkeletalSVG(entry, row, showCarbonHydrogens) };
}

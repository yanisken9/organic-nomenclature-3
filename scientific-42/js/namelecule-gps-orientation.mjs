/* Projection of the same assessed carbon IDs onto the expanded reference. */
const references = new WeakMap();
const margin = .105;

export function withMeasurableDrawing(svg, inspect) {
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;left:-6000px;top:0;width:800px;height:400px;visibility:hidden;pointer-events:none";
  document.body.append(box);
  box.append(svg);
  try { return inspect(); }
  finally { svg.remove(); box.remove(); }
}

function glyphAnchor(label) {
  const index = Number(label.dataset.gpsCarbonCharacter ?? Math.max(0, label.textContent.indexOf("C")));
  if (label.textContent[index] === "C") {
    const {x,y,width,height} = label.getExtentOfChar(index);
    return new DOMPoint(x + width / 2, y + height / 2);
  }
  const {x,y,width,height} = label.getBBox();
  return new DOMPoint(x + width / 2, y + height / 2);
}

function drawnPositions(svg) {
  const transform = svg.getScreenCTM().inverse();
  return new Map([...svg.querySelectorAll("text[data-gps-atom], text[data-namelecule-role='label']")].map(label =>
    [Number(label.dataset.nameleculeAtom), glyphAnchor(label).matrixTransform(label.getScreenCTM()).matrixTransform(transform)]));
}

function referencePositions(entry) {
  if (!references.has(entry)) {
    const ready = window.NameleculeMolecularGPSEngine.loadSVG(entry)
      .then(svg => withMeasurableDrawing(svg, () => drawnPositions(svg)))
      .catch(error => { references.delete(entry); throw error; });
    references.set(entry, ready);
  }
  return references.get(entry);
}

function difference(points, first, last) {
  const a = points.get(first), b = points.get(last);
  if (!a || !b) throw new Error("Missing indexed carbon anchor");
  const x = b.x - a.x, y = b.y - a.y, length = Math.hypot(x,y);
  if (!length) throw new Error("Coincident parent endpoints");
  return {x:x/length,y:y/length};
}

// Horizontal reference paths constrain the signed projection. Vertical paths
// constrain its absolute value. Each feasible interval is bounded by the
// rotations where a constraint reaches its limit, so no angle grid is needed.
export function resolveAngle(chains, reference, positions, { halfTurnsOnly = false } = {}) {
  const constraints = [], seen = new Set();
  for (const chain of chains) {
    if (chain.length < 2) continue;
    const ends = [chain[0],chain.at(-1)].sort((a,b)=>a-b);
    const key = ends.join(":");
    if (seen.has(key)) continue;
    seen.add(key);
    const target = difference(reference,...ends);
    const source = difference(positions,...ends);
    if (Math.abs(target.x) < margin) {
      constraints.push({...source,min:-.098,max:.098,vertical:true});
    } else {
      const sign = Math.sign(target.x);
      constraints.push({x:source.x*sign,y:source.y*sign,min:margin,max:1,vertical:false});
    }
  }
  if (!constraints.length) return 0;
  const project = (v,angle) => v.x*Math.cos(angle)-v.y*Math.sin(angle);
  const fits = angle => constraints.every(v=>{
    const value=project(v,angle);
    return value>=v.min-1e-10 && value<=v.max+1e-10;
  });
  if (fits(0)) return 0;
  if (fits(Math.PI)) return Math.PI;
  // The orthogonal condensed drawing keeps its horizontal and vertical strokes.
  if (halfTurnsOnly) return null;

  const wrap = angle => Math.atan2(Math.sin(angle),Math.cos(angle));
  const candidates = constraints.flatMap(v=>{
    const peak = -Math.atan2(v.y,v.x);
    const limits = [Math.acos(v.min),Math.acos(v.max)];
    return [peak,...limits.flatMap(delta=>[peak-delta,peak+delta])];
  }).map(wrap).filter(fits);
  if (!candidates.length) return null;

  // Prioritize agreement of every path, then horizontal development and
  // minimal change from the original drawing.
  const quality = angle => constraints.reduce((sum,v)=>
    sum+(v.vertical ? -Math.abs(project(v,angle)) : project(v,angle)),0);
  return candidates.sort((a,b)=>quality(b)-quality(a)||Math.abs(a)-Math.abs(b)||a-b)[0];
}

export async function angleFor(entry, positions, options) {
  return resolveAngle(entry.numberedChains, await referencePositions(entry), positions, options);
}

export function rotated(point, angle, pivot = {x:0,y:0}) {
  const x = point.x-pivot.x, y = point.y-pivot.y;
  return {x:pivot.x+x*Math.cos(angle)-y*Math.sin(angle),
    y:pivot.y+x*Math.sin(angle)+y*Math.cos(angle)};
}

function setAnchor(element, key, value) { element.setAttribute(key, value.toFixed(7)); }

export async function alignCondensed(entry, svg) {
  const angle = await angleFor(entry, withMeasurableDrawing(svg,()=>drawnPositions(svg)), { halfTurnsOnly:true });
  if (angle === null) svg.dataset.gpsReferenceDeviation = "";
  if (!angle) return svg;
  return withMeasurableDrawing(svg,()=>{
    const rootMatrix=svg.getScreenCTM(), inverse=rootMatrix.inverse();
    const view=svg.viewBox.baseVal;
    const pivot={x:view.x+view.width/2,y:view.y+view.height/2};
    const locate = (point,matrix) => {
      const inRoot=point.matrixTransform(matrix).matrixTransform(inverse);
      const next=rotated(inRoot,angle,pivot);
      return new DOMPoint(next.x,next.y).matrixTransform(rootMatrix).matrixTransform(matrix.inverse());
    };
    for(const line of svg.querySelectorAll("line")){
      const matrix=line.getScreenCTM();
      for(const suffix of [1,2]){
        const end=locate(new DOMPoint(line["x"+suffix].baseVal.value,line["y"+suffix].baseVal.value),matrix);
        setAnchor(line,"x"+suffix,end.x);
        setAnchor(line,"y"+suffix,end.y);
      }
    }
    const elements=new Map(entry.snapshot.atoms.map(atom=>[atom.id,atom.element]));
    for(const text of svg.querySelectorAll("text[data-namelecule-role='label']")){
      const atom=Number(text.dataset.nameleculeAtom);
      const matrix=text.getScreenCTM();
      const anchor=glyphAnchor(text);
      const destination=locate(anchor,matrix);
      const oldBox=text.getBBox();
      const plate=svg.querySelector('rect[data-namelecule-role="backplate"][data-namelecule-atom="'+atom+'"]');
      const terminal=entry.snapshot.bonds.filter(({a,b})=>
        (a===atom&&elements.get(b)!=="H")||(b===atom&&elements.get(a)!=="H")).length===1;
      // Reverse whole element/H subgroups only at an end whose horizontal
      // direction reverses. Characters and subscripts themselves stay upright.
      if(terminal&&Math.cos(angle)<0&&text.children.length>1){
        const groups=[...text.children];
        if(groups.map(group=>group.textContent).join("")!==text.textContent)
          throw new Error("Unsupported condensed label groups");
        const baseline = text.y.baseVal.getItem(0).value;
        for(const group of groups) {
          group.removeAttribute("x");
          group.setAttribute("y", baseline);
        }
        text.replaceChildren(...groups.reverse());
        if(text.hasAttribute("data-gps-carbon-character"))
          text.dataset.gpsCarbonCharacter=String(text.textContent.indexOf("C"));
      }
      const moved=glyphAnchor(text);
      const dx=destination.x-moved.x, dy=destination.y-moved.y;
      // Translate the entire freshly typeset label, including explicit x's
      // on hydrogen groups in exports that did not need reordering.
      text.setAttribute("transform", "translate("+dx+" "+dy+")");
      if(plate){
        const newBox=text.getBBox();
        setAnchor(plate,"x",Number(plate.getAttribute("x"))+newBox.x-oldBox.x+dx);
        setAnchor(plate,"y",Number(plate.getAttribute("y"))+newBox.y-oldBox.y+dy);
        setAnchor(plate,"width",Number(plate.getAttribute("width"))+newBox.width-oldBox.width);
        setAnchor(plate,"height",Number(plate.getAttribute("height"))+newBox.height-oldBox.height);
      }
    }
    svg.dataset.gpsReferenceRotation=String(angle);
    return svg;
  });
}

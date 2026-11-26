/* Shared indexed representation. Chemistry and naming come from the verified worker. */
(function (global) {
  "use strict";
  function parse(mol) {
    const lines = mol.split(/\r?\n/);
    const atomCount = Number(lines[3].slice(0, 3)), bondCount = Number(lines[3].slice(3, 6));
    if (!atomCount || atomCount > 128 || bondCount !== atomCount - 1) throw Error("Invalid source graph");
    return {
      atoms: lines.slice(4, 4 + atomCount).map((line,i) => ({ id:i+1, element:line.slice(31,34).trim() })),
      bonds: lines.slice(4 + atomCount, 4 + atomCount + bondCount).map((line,i) =>
        ({ id:i+1, a:Number(line.slice(0,3)), b:Number(line.slice(3,6)), order:Number(line.slice(6,9)) }))
    };
  }
  function create(molecule, analysis, resource) {
    const graph = parse(molecule.mol);
    if (molecule.id !== analysis.moleculeId || graph.atoms.length !== resource?.atoms ||
        !Array.isArray(analysis.numberedChains) || !analysis.numberedChains.length)
      throw Error("Graph and asset mismatch");
    const c = new Set(graph.atoms.filter(atom=>atom.element === "C").map(atom=>atom.id));
    const adjacency = new Map([...c].map(id=>[id,new Set()]));
    for (const bond of graph.bonds) if (c.has(bond.a) && c.has(bond.b)) {
      adjacency.get(bond.a).add(bond.b);
      adjacency.get(bond.b).add(bond.a);
    }
    const paths = analysis.numberedChains;
    if (!paths.every(path=>path.length === analysis.chain.length && new Set(path).size === path.length &&
        path.every((id,i)=>c.has(id) && (!i || adjacency.get(path[i-1]).has(id)))))
      throw Error("Invalid canonical paths");
    for (const descriptor of analysis.multipleBonds || []) {
      if (!graph.bonds.some(b=>b.order===descriptor.order && descriptor.atomIds.includes(b.a) && descriptor.atomIds.includes(b.b)))
        throw Error("Invalid multiple bond identity");
    }
    return { id:molecule.id, sourceSHA256:molecule.sourceSHA256, sourceMOL:molecule.mol, ...graph, resource,
      numberedChains:paths, acceptedPaths:[...new Map(paths.map(path=>[path.slice().sort((a,b)=>a-b).join(","),path])).values()] };
  }
  function equalGraph(graph, actual) {
    return ["atoms","bonds"].every(key=>Array.isArray(actual[key]) && graph[key].length===actual[key].length &&
      graph[key].every((item,i)=>Object.entries(item).every(([field,value])=>actual[key][i]?.[field]===value)));
  }
  function missions(snapshot, targets) {
    const labels = {
      "single-bonds": ["απλούς", 1], "double-bonds": ["διπλούς", 2], "triple-bonds": ["τριπλούς", 3]
    };
    const carbon = new Set(snapshot.atoms.filter(a=>a.element==="C").map(a=>a.id));
    return targets.map(target=>{
      const spec = typeof target === "string" ? { key:target } : target;
      const family = spec.key;
      const bondTarget = labels[family];
      const kind = bondTarget || spec.kind === "bonds" ? "bonds" : "atoms";
      const pieceId = family === "parent-chain" ? "comp5" : bondTarget ? (family === "triple-bonds" && snapshot.series === "enynes" ? "comp8" : "comp6") : spec.pieceId;
      const accepted = family === "parent-chain" ? snapshot.acceptedPaths : bondTarget ?
        [snapshot.bonds.filter(b=>b.order===bondTarget[1] && carbon.has(b.a) && carbon.has(b.b)).map(b=>b.id)] : spec.accepted;
      const valid = new Set(snapshot[kind].map(item=>item.id));
      if (!snapshot.pieces.some(p=>p.id===pieceId) || !Array.isArray(accepted) || !accepted.length ||
          !accepted.every(set=>Array.isArray(set) && set.length && new Set(set).size===set.length && set.every(id=>valid.has(id))))
        throw Error("Invalid target for this graph");
      const prompt = family === "parent-chain" ? "Επίλεξε τα άτομα C της κύριας αλυσίδας." : bondTarget ?
        "Επίλεξε τους "+bondTarget[0]+" δεσμούς μεταξύ ατόμων C." : spec.prompt;
      const explanation = family === "parent-chain" ? "Η κύρια αλυσίδα περιλαμβάνει τους πολλαπλούς δεσμούς που χαρακτηρίζουν την ένωση." : bondTarget ?
        "Ελέγχουμε την τάξη των δεσμών μεταξύ ατόμων C." : spec.explanation;
      if (!prompt || !explanation) throw Error("Invalid mission text");
      return { id:snapshot.moleculeId+":"+pieceId+":"+family, pieceId, kind, family, prompt, explanation, accepted };
    });
  }
  global.NameleculeCycleStructures = Object.freeze({ parse, create, equalGraph, missions });
})(typeof window !== "undefined" ? window : globalThis);

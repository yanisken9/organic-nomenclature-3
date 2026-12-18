/* Απομονωμένη προβολή επαληθευμένου πόρου μέσα στον υπάρχοντα μοριακό προβολέα. */
(() => {
  'use strict';
  const fields = {condensed: 'structure2D_Condensed', expanded: 'structure2D_Expanded', skeletal: 'structure2D_Skeletal'};
  const chains = ['mainChain_Condensed', 'mainChain_Expanded', 'mainChain_Skeletal'];
  const ordinaryValence = {C: 4, O: 2, N: 3, F: 1, Cl: 1, Br: 1, I: 1};
  const chargedValence = {'O:-1': 1, 'N:1': 4};
  let overlay;
  function layout(entry) {
    const data = {};
    if (Number.isFinite(entry?.initialZoom3D) && entry.initialZoom3D > 0) data.initialZoom3D = entry.initialZoom3D;
    for (const key of chains) {
      if (Array.isArray(entry?.[key]) && entry[key].length <= 128 && entry[key].every(Number.isSafeInteger))
        data[key] = entry[key].slice();
    }
    return data;
  }
  function clear() {
    if (!overlay) return;
    if (overlay.entry) nameExamples[overlay.id] = overlay.entry;
    else delete nameExamples[overlay.id];
    overlay = null;
  }
  function show(snapshot, mode, exactReplay) {
    clear();
    const id = snapshot.id;
    if (!/^[a-zA-Z0-9_-]+$/.test(id) || !snapshot.forms[mode === 'condensedZigZag' ? 'skeletal' : mode])
      throw new Error('Η ιστορική απεικόνιση δεν ανακτήθηκε.');
    overlay = {id, entry: Object.hasOwn(nameExamples, id) ? nameExamples[id] : null};
    const entry = {...layout(snapshot.layout), sdf3D: snapshot.forms['3d'], classification: {}, nameleculeExactReplay: exactReplay === true};
    for (const [key, field] of Object.entries(fields)) entry[field] = snapshot.forms[key];
    nameExamples[id] = entry;
    selectedMol = id;
    mode2D = mode === '3d' ? 'condensed' : mode;
    modeSuffix = mode2D === 'condensed' ? '_2D_Condensed' : mode2D === 'expanded' ? '_2D_Expanded' : '_2D_Skeletal';
    if (mode === '3d') {
      fLoadMol3D();
    } else {
      fLoadMol2D();
    }
  }
  function chemicalSignature(text, require3D = false) {
    const record = fParseMolV2000(text);
    if (!record || record.atoms.length > 256) return null;
    const marker = record.head[1].slice(20, 22).toUpperCase();
    const dimension = /^[23]D$/.test(marker) ? marker : record.head[1].match(/(?:^|[\s\d])([23]D)(?=\s|$)/i)?.[1].toUpperCase();
    if (require3D && ((text.match(/^M  END[ \t]*\r?$/gm) || []).length !== 1 ||
        dimension === '2D' || (dimension !== '3D' &&
          record.atoms.every(atom => Math.abs(atom.z) < 1e-6)))) return null;
    const graph = fHeavyAdj2D3D(record.atoms.map(atom => atom.el), record.bonds);
    const heavy = Object.keys(graph.heavy).map(Number);
    if (!heavy.length || heavy.length > 64 || Object.keys(graph.ord).length !== heavy.length - 1) return null;
    const visited = new Set();
    function visit(index) {
      if (visited.has(index)) return;
      visited.add(index);
      graph.adj[index].forEach(visit);
    }
    visit(heavy[0]);
    if (visited.size !== heavy.length) return null;
    const explicitH = new Array(record.atoms.length).fill(0);
    const degree = new Array(record.atoms.length).fill(0);
    let heavyBonds = 0;
    for (const [a, b, order] of record.bonds) {
      if (![1, 2, 3].includes(order)) return null;
      degree[a - 1]++;
      degree[b - 1]++;
      const hydrogenA = record.atoms[a - 1].el === 'H';
      const hydrogenB = record.atoms[b - 1].el === 'H';
      if (!hydrogenA && !hydrogenB) heavyBonds++;
      else if (order !== 1 || hydrogenA === hydrogenB) return null;
      else explicitH[hydrogenA ? b - 1 : a - 1]++;
    }
    if (heavyBonds !== heavy.length - 1 || record.atoms.some((atom, index) => atom.el === 'H' &&
        (degree[index] !== 1 || atom.charge || atom.isotope || atom.massDifference || atom.radical))) return null;
    const labels = new Map();
    for (const index of heavy) {
      const atom = record.atoms[index];
      const valence = atom.charge ? chargedValence[atom.el + ':' + atom.charge] : ordinaryValence[atom.el];
      const hydrogens = valence - graph.adj[index].reduce((sum, other) => sum + fOrderOf2D3D(graph.ord, index, other), 0);
      if (!Number.isInteger(hydrogens) || hydrogens < explicitH[index] || atom.radical) return null;
      labels.set(index, JSON.stringify([atom.el, hydrogens, atom.charge, atom.isotope, atom.massDifference]));
    }
    function encode(index, parent) {
      const children = graph.adj[index].filter(other => other !== parent).map(other =>
        fOrderOf2D3D(graph.ord, index, other) + encode(other, index));
      return '(' + labels.get(index) + children.sort().join('') + ')';
    }
    return heavy.map(index => encode(index, -1)).sort()[0];
  }
  async function capture(id, name) {
    const entry = Object.hasOwn(nameExamples, id) && nameExamples[id];
    if (!entry || overlay) return null;
    const forms = Object.fromEntries(Object.entries(fields).map(([mode, field]) => [mode, entry[field]]));
    const required = chemicalSignature(forms.condensed);
    if (!required) return null;
    if (entry.sdf3D && !entry.file3D) forms['3d'] = entry.sdf3D;
    else if (entry.file3D) {
      try {
        const url = new URL(entry.file3D, document.baseURI);
        if (url.origin === location.origin) {
          const response = await fetch(url, {signal: AbortSignal.timeout(3500), redirect: 'error'});
          if (response.ok) forms['3d'] = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(await response.arrayBuffer());
        }
      } catch (_) { /* Η 2D προσπάθεια μπορεί να αρχειοθετηθεί χωρίς διαθέσιμο 3D. */ }
    }
    try {
      const current = await window.NameleculeLegacyStereoDepiction?.archiveExpandedMol?.(id, entry);
      if (current && !overlay && nameExamples[id] === entry) forms.expanded = current;
    } catch (_) { /* Το διαθέσιμο αρχικό αρχείο παραμένει επαληθεύσιμο. */ }
    for (const mode of ['expanded', 'skeletal', '3d']) {
      if (forms[mode] && chemicalSignature(forms[mode], mode === '3d') !== required) delete forms[mode];
    }
    return {id, name, forms, layout: layout(entry)};
  }
  function ready3D() {
    try { return Boolean(overlay && fMuler3DModel?.source === fMuler3DSourceKey() &&
      typeof fMuler3DModelReady === 'function' && fMuler3DModelReady()); }
    catch (_) { return false; }
  }
  window.NameleculeHistoricalMoleculeView = Object.freeze({capture, show, clear, ready3D});
})();

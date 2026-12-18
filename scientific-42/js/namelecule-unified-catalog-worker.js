/* Η βιβλιοθήκη και ο πυρήνας φορτώνονται στην ίδια απομονωμένη διεργασία. */
self.window = self;
importScripts("jsme-nick-nomeclature-moc2-data_59.js?v=42cabafa333cc1aa6df3ee65f89ed590f6270ea13f673183eab85557819f57bc",
  "MULERMOC_namelecule_monoalcohols_v1_data.js",
  "mulermoc-nom-core-59-ester-4d490ca09af0-integration-audit-20261210.js?v=1afd8942ae3d3be49467600a137147cfb61649dd1443408633927d008724750e");

var selectedMol, mode2D = "Expanded", mainChainMode = "algorithmic", jsmeNomeclatureApplet;

function catalogueEntry(id, entry) {
  selectedMol = id;
  const record = MOL2D[id] || {};
  const mol = record.expanded || entry.structure2D_Expanded;
  if (!mol) return { id, status:"Λείπει ανεπτυγμένος τύπος." };
  const graph = fParseMolV2000(mol);
  if (!graph) return { id, status:"Ασύμβατος ανεπτυγμένος τύπος." };
  jsmeNomeclatureApplet = {
    totalNumberOfAtoms: () => graph.atoms.length,
    totalNumberOfBonds: () => graph.bonds.length,
    getAtom: (_, i) => ({ label: graph.atoms[i - 1].el }),
    getBond: (_, i) => ({ atoms: graph.bonds[i - 1].slice(0, 2), order: graph.bonds[i - 1][2] }),
    molFile: () => mol
  };
  fInitNamingProps();
  fAnalyseStructure();
  fDetectMolType();
  fGuessName();
  const classification = fGetMoleculeClassification();
  const branchCount = substituentGroupsCount(graph, mainChainAtomsList);
  const alkaneLevel = classification.seriesKey === "alkanes" ? Math.min(3, branchCount + 1) : null;
  const forms = {
    condensed: Boolean(record.condensed || entry.structure2D_Condensed),
    expanded: true,
    skeletal: Boolean(record.skeletal || entry.structure2D_Skeletal),
    sdf: Boolean(entry.file3D || entry.sdf3D)
  };
  return {
    id, name: currentMolName, classification, forms, mol, graph, alkaneLevel,
    source3D: entry.file3D || "mols/nomeclature-moc2/" + id + "_3D.sdf", embedded3D: Boolean(entry.sdf3D),
    chain: Array.from(mainChainAtomsList || []),
    parts: Array.from(nameComponentsList || [])
  };
}

function substituentGroupsCount(graph, chain) {
  const parent = new Set(chain);
  return graph.bonds.filter(([a,b]) => parent.has(a) !== parent.has(b) &&
    graph.atoms[a-1].el === "C" && graph.atoms[b-1].el === "C").length;
}

try {
  for (const [id, entry] of Object.entries(self.nameExamplesCustom || {})) {
    if (!Object.hasOwn(nameExamples, id)) nameExamples[id] = entry;
  }
  const rows = Object.entries(nameExamples).map(([id, entry]) => {
    try { return catalogueEntry(id, entry); }
    catch (error) { return {id, status:"Η χημική ανάλυση της εγγραφής δεν ολοκληρώθηκε."}; }
  });
  self.postMessage({rows});
} catch (error) {
  self.postMessage({ error: String(error.message || error) });
}

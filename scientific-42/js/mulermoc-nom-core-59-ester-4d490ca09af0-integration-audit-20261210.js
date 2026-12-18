// mulermoc-nom-core-54.js
// Pure analysis engine — no DOM, no jQuery.
// Reads molecular data from JSME API / parsed SDF text.
// Writes to shared globals consumed by mulermoc-nom-molview-53.js.

// ── Analysis globals (2D) ──────────────────────────────────────────────────
let atomsCount, bondsCount
let carbonHydrogens = []
let bondList, multiBondListCC, svgBondList, atomValenceList
let multiBondsObj = { CCd: [], CCt: [], COd: [], CNt: [] }
let molBondType
let mainChainAtomsList
let mainChainAtoms3D = []
let allAtomsTypeList
let atomTypeObj, atomTypes
let atomConnectivityList
let functionalGroupObj, functionalGroupsList

// ── Analysis globals (3D, populated asynchronously from SDF) ──────────────
let allAtomsTypeList3D = []
let atomTypeObj3D = {}
let atomTypes3D = []
let atomConnectivityList3D = []
let atomValenceList3D = []
let bondList3D = []
let multiBondListCC3D = []
let multiBondsObj3D = { CCd: [], CCt: [], COd: [], CNt: [] }
let functionalGroupObj3D = {}
let molType

let carbons = 0

// ── fCalcMainChain shared state (read by fValidateMainChain) ──────────────────
let anchorCarbons = {}       // all FG-bearing C atoms (used for scoring + substituent tier)
let principalFgCarbons = {}  // subset: alcohol/ketone/amine — priority over multi-bonds
let anchorSubstName = {}     // Greek prefix-substituent names per anchor C (halogen/nitro); Tier-4 tiebreaker
let ccDoubleBondKeys = {}
let ccTripleBondKeys = {}
let terminalFgCarbons = {} // forced-C1 subset (acid/ester-carbonyl/cyanide/aldehyde); Rule A (was function-local; shared with fOrientChainPath)
// ── Main-chain stepper pools (v47): ranked multiple-bond-first candidates ────
// Each entry: {chain (1-based, oriented), len, fg, fgCover, anchors, multi, dbl}.
// Pool[0] is the adopted main chain on fresh molecule loads. Rebuilt on every
// fCalcMainChain[/3D] run (per molecule per mode); the walk index survives
// same-molecule rebuilds (mode switches, naming recomputes) so the stepped
// chain is kept — only fInitProps (molecule load/deselect) zeroes it.
let mainChainPool = []
let mainChainPoolIdx = 0

// ── fCalcMainChain3D shared state (read by fValidateMainChain3D) ─────────────
let anchorCarbons3D = {}
let principalFgCarbons3D = {}
let ccDoubleBondKeys3D = {}
let ccTripleBondKeys3D = {}
let terminalFgCarbons3D = {}
let mainChainPool3D = []
// Owner molecule at 3D-pool build time (3D parse is async; the stepper
// only highlights 3D when this matches the live selection).
let mainChainPool3DKey = null
// 2D↔3D heavy-atom correspondence (v54 stepper fix): the 2D (JSME) and 3D
// (SDF) pools rank the same molecule from different atom orderings, so
// ordinal stepping diverges on reordered graphs — and signatures cannot tell
// symmetry-equivalent chains apart (neopentane: 6 identical C–C–C paths).
// Cache: Array (0-based full-list 2D idx → 0-based full-list 3D idx) plus
// the 3D heavy adjacency for contiguity checks. Rebuilt when the key or the
// heavy-atom counts stop matching; cleared in fInitProps like the pools.
let molAtomMap2D3D = null
let molAtomMapKey = null
let molAtomMapSource3D = null

// ── Naming globals ────────────────────────────────────────────────────────
let nameComponentsList = []
let currentMolName = ""
let currentMolCommonName = ""
let etherInfo = null
let etherInfo3D = null
// B1 owned-shared: written in fCalcMainChain/fInitNamingProps, read (typeof-guarded) in molview.
let esterInfo = null
let alkylSubstituentNames = {}
let alkoxyNames = {}
let nameMainCompList1 = []
let nameMainCompObj3 = {}
let nameMultiPrefix = []
// Single source of truth for P-41 functional-group seniority
// (carboxylicAcid > ester > cyanide > aldehyde > ketone > alcohol > amine;
// nitro/ether/halogen unranked, lose to everything ranked).
const gFunctionalGroupsOrder = ["carboxylicAcid", "ester", "cyanide", "aldehyde", "ketone", "alcohol", "amine", "nitro"]
// fGuessName is fail-closed (a wrong name is worse than none): anything outside
// these sets declines. Single-group naming covers the groups below; with several
// groups the principal must be a suffix group and the rest simple prefixes.
const gNamableElements = ["C", "H", "N", "O", "F", "Cl", "Br", "I"]
const gNamableSingleGroups = ["hydrocarbon", "halogen", "nitro", "alcohol", "ketone", "ether", "aldehyde", "cyanide", "carboxylicAcid", "ester"]
const gNamablePrincipalGroups = ["carboxylicAcid", "cyanide", "aldehyde", "ketone", "alcohol"]
const gNamablePrefixGroups = ["carboxylicAcid", "cyanide", "aldehyde", "ketone", "alcohol", "amine", "nitro", "halogen"]
let molTaxonomy = ""

function fGetMoleculeClassification() {
    const carbonCarbonDoubleBonds = multiBondsObj.CCd.length
    const carbonCarbonTripleBonds = multiBondsObj.CCt.length
    let bondSeries = "alkanes"

    if (carbonCarbonDoubleBonds > 0 && carbonCarbonTripleBonds > 0) {
        bondSeries = "enynes"
    } else if (carbonCarbonDoubleBonds > 0) {
        bondSeries = carbonCarbonDoubleBonds > 1 ? "alkadienes" : "alkenes"
    } else if (carbonCarbonTripleBonds > 0) {
        bondSeries = "alkynes"
    }

    const functionalGroups = Object.keys(functionalGroupObj)
    const hasCarboxylicAcid = functionalGroups.includes("carboxylicAcid")
    const hasCyanide = functionalGroups.includes("cyanide")
    const specialSeriesKey = hasCarboxylicAcid && functionalGroups.includes("amine")
        ? "aminoAcids"
        : hasCarboxylicAcid && functionalGroups.includes("aldehyde")
            ? "oxoCarboxylicAcids"
        : hasCarboxylicAcid && functionalGroups.includes("alcohol")
            ? "hydroxyAcids"
        : hasCarboxylicAcid && functionalGroups.includes("ketone")
            // IUPAC single class (oxocarboxylic acids): the ketoAcids series
            // is retired — acid+ketone merges into oxoCarboxylicAcids, named
            // with the οξο- prefix + locant (not κετο-).
            ? "oxoCarboxylicAcids"
            : hasCyanide && functionalGroups.includes("alcohol")
                ? "hydroxyNitriles"
            : null
    // Highest-priority group wins (gFunctionalGroupsOrder rank); unranked groups
    // (halogen/ether/CCamine/...) tie after all ranked ones in insertion order
    // (stable sort). Previously find() returned the first-inserted ranked group.
    const _rankOf = (group) => {
        const _i = gFunctionalGroupsOrder.indexOf(group);
        return _i < 0 ? gFunctionalGroupsOrder.length : _i;
    };
    const principalFunctionalGroup = functionalGroups.slice().sort((a, b) => _rankOf(a) - _rankOf(b))[0] || "hydrocarbon"
    const seriesKey = specialSeriesKey || (principalFunctionalGroup === "hydrocarbon" ? bondSeries : principalFunctionalGroup)
    const chemicalClass = (() => {
        if (["alkanes", "alkenes", "alkadienes", "alkynes", "enynes"].includes(seriesKey)) {
            return "hydrocarbons"
        }
        if (seriesKey === "halogen") return "alkylHalides"
        if (seriesKey === "alcohol") return "alcohols"
        if (seriesKey === "ether") return "ethers"
        if (seriesKey === "aldehyde" || seriesKey === "ketone") return "carbonylCompounds"
        if (seriesKey === "ester") return "esters"
        if (["carboxylicAcid", "oxoCarboxylicAcids", "ketoAcids", "hydroxyAcids", "aminoAcids"].includes(seriesKey)) {
            return "carboxylicAcids"
        }
        if (["cyanide", "hydroxyNitriles"].includes(seriesKey)) return "nitriles"
        if (seriesKey === "amine") return "amines"
        if (seriesKey === "nitro") return "nitro"
        return "unclassified"
    })()

    return {
        taxonomy: molTaxonomy,
        carbonCount: carbons,
        principalFunctionalGroup,
        bondSeries,
        seriesKey,
        chemicalClass,
        functionalGroups,
    }
}

// ── fInitNamingProps ──────────────────────────────────────────────────────

function fInitNamingProps() {
    nameMainCompList1 = ["μεθ", "αιθ", "προπ", "βουτ", "πεντ", "εξ", "επτ", "οκτ", "εννε", "δεκ", "ενδεκ", "δωδεκ", "δεκατρι", "δεκατεσσερ", "δεκαπεντ", "δεκαεξ", "δεκαεπτ", "δεκαοκτ", "δεκαεννι", "εικοσ"]

    nameMainCompObj3 = {
        hydrocarbon: { suffix: "ιο", substitute: "" },
        halogen: { suffix: 'ιο', substitute: { Br: "βρωμο", I: "ιωδο", F: "φθορο", Cl: "χλωρο" } },
        alcohol: { suffix: 'όλη', substitute: "υδροξυ" },
        aldehyde: { suffix: 'άλη', substitute: "οξο" },
        ketone: { suffix: 'όνη', substitute: "οξο" }, // systematic substitutive prefix (traditional κετο- retired)
        carboxylicAcid: { suffix: 'ικό οξύ', substitute: "καρβοξυ" },
        cyanide: { suffix: 'νιτρίλιο', substitute: "κυανο" },
        amine: { suffix: 'αμίνη', substitute: "αμινο" },
        nitro: { suffix: 'ιο', substitute: "νιτρο" },
        ether: { suffix: 'ιο', substitute: "αλκοξυ" },
        ester: { suffix: 'ικός', substitute: "εστερο" }
    }

    alkoxyNames = {}
    for (let _ai = 0; _ai < nameMainCompList1.length; _ai++) {
        alkoxyNames[_ai + 1] = nameMainCompList1[_ai] + "οξυ"
    }

    alkylSubstituentNames = {
        1: "μεθυλο",
        2: "αιθυλο",
        3: "προπυλο",
        4: "βουτυλο",
        5: "πεντυλο",
        6: "εξυλο",
        7: "επτυλο",
        8: "οκτυλο",
        9: "εννεϋλο",
        10: "δεκυλο",
        11: "ενδεκυλο",
        12: "δωδεκυλο",
        13: "δεκατριυλο",
        14: "δεκατεσσερυλο",
        15: "δεκαπεντυλο",
        16: "δεκαεξυλο",
        17: "δεκαεπτυλο",
        18: "δεκαοκτυλο",
        19: "δεκαεννυλο",
        20: "εικοσυλο"
    }

    nameMultiPrefix = ["", "δι", "τρι", "τετρα", "πεντα", "εξα", "επτα", "οκτα"]
}

// ── fAnalyseStructure ─────────────────────────────────────────────────────

function fAnalyseStructure() {
    unsaturatedEsterResult = null;
    let currAtomType, currBond, bondOrder, bondAtom1, bondAtom2, atomType1, atomType2;
    carbons = 0
    atomTypeObj = {}
    atomTypes = []
    if (!jsmeNomeclatureApplet) {
        // console.error("jsmeNomeclatureApplet is not initialized.");
        return;
    }
    atomsCount = jsmeNomeclatureApplet.totalNumberOfAtoms();
    bondsCount = jsmeNomeclatureApplet.totalNumberOfBonds();
    allAtomsTypeList = Array(atomsCount)
    for (let i = 1; i < atomsCount + 1; i++) {
        currAtomType = jsmeNomeclatureApplet.getAtom(0, i).label
        allAtomsTypeList[i - 1] = currAtomType
        if (!atomTypes.includes(currAtomType)) {
            atomTypes.push(currAtomType)
        }
        if (atomTypeObj.hasOwnProperty(currAtomType)) {
            atomTypeObj[currAtomType] += 1
        } else {
            atomTypeObj[currAtomType] = 1
        }
    }

    //// calculate the valencce and connectivity of each atom
    atomConnectivityList = Array(atomsCount).fill(0)
    atomValenceList = Array(atomsCount).fill(0)
    for (let i = 1; i < bondsCount + 1; i++) {
        currBond = jsmeNomeclatureApplet.getBond(0, i);

        bondOrder = currBond.order
        bondAtom1 = currBond.atoms[0]
        bondAtom2 = currBond.atoms[1]

        if (allAtomsTypeList[bondAtom2 - 1] == "H" || allAtomsTypeList[bondAtom1 - 1] == "H") { continue }

        if (Array.isArray(atomConnectivityList[bondAtom1 - 1])) {
            atomConnectivityList[bondAtom1 - 1].push(bondAtom2 - 1)
        } else {
            atomConnectivityList[bondAtom1 - 1] = [bondAtom2 - 1]
        }

        if (Array.isArray(atomConnectivityList[bondAtom2 - 1])) {
            atomConnectivityList[bondAtom2 - 1].push(bondAtom1 - 1)
        } else {
            atomConnectivityList[bondAtom2 - 1] = [bondAtom1 - 1]
        }

        atomValenceList[bondAtom1 - 1] = atomValenceList[bondAtom1 - 1] + bondOrder
        atomValenceList[bondAtom2 - 1] = atomValenceList[bondAtom2 - 1] + bondOrder
    }

    //// calculate the hydrogens of each cabon atom
    for (let i = 0; i < atomsCount; i++) {
        if (allAtomsTypeList[i] == 'C') {
            carbonHydrogens[i] = 4 - atomValenceList[i]
            carbons += 1
        } else {
            carbonHydrogens[i] = 0
        }
    }

    //// analyse bonds

    bondList = Array(bondsCount)
    multiBondListCC = []
    multiBondsObj = { CCd: [], CCt: [], COd: [], CNt: [] }
    svgBondList = []
    let svgBondCounter = 0
    for (let i = 1; i < bondsCount + 1; i++) {
        let currBond = jsmeNomeclatureApplet.getBond(0, i);
        bondOrder = currBond.order
        svgBondCounter += 1
        svgBondList.push(svgBondCounter)
        svgBondCounter += (bondOrder - 1)
        bondAtom1 = currBond.atoms[0]
        atomType1 = jsmeNomeclatureApplet.getAtom(0, bondAtom1).label
        bondAtom2 = currBond.atoms[1]
        atomType2 = jsmeNomeclatureApplet.getAtom(0, bondAtom2).label
        bondList[i - 1] = [bondAtom1, bondAtom2, bondOrder]
        if (bondOrder > 1 && atomType1 == atomType2 && atomType1 == 'C') {
            multiBondListCC.push(i)
        }
        switch (bondOrder) {
            case 2:
                if (atomType1 == atomType2 && atomType1 == 'C') {
                    multiBondsObj.CCd.push(i)
                }

                if ((atomType1 == "O" && atomType2 == 'C') || (atomType1 == "C" && atomType2 == 'O')) {
                    multiBondsObj.COd.push(i)
                }
                break;
            case 3:
                if (atomType1 == atomType2 && atomType1 == 'C') {
                    multiBondsObj.CCt.push(i)
                }
                if ((atomType1 == "N" && atomType2 == 'C') || (atomType1 == "C" && atomType2 == 'N')) {
                    multiBondsObj.CNt.push(i)
                }
                break;
        }
    }

}

// ── fDetectMolType ────────────────────────────────────────────────────────

function fDetectMolType() {
    let myAtomTypes, myFunctionalGroup, myXcount, myStart, myHetero, myXAtomIndex;
    let theAtom1, theAtom2, etherO, etherNeighbors, carbonylC, carbonylNeighbors;
    let nAtom, ketoneO, ketoneIdx, myX, theCarbon, esterFound;
    molType = ""
    molTaxonomy = ""
    functionalGroupObj = {}
    myAtomTypes = Object.keys(atomTypeObj)

    if (atomTypes.length == 1) { ///// only Carbon atoms
        if (atomTypes.includes("C")) {
            molType = 'hydrocarbon-'
            molTaxonomy = "Υδρογονάνθρακες"
            functionalGroupObj.hydrocarbon = { C: [1] }
        } else {
            molType = "not organic"
        }
    } else {
        molType = "homolog-"

        for (let t = 0; t < myAtomTypes.length; t++) {
            if (myAtomTypes[t] == "C") {
                continue
            } else {
                myHetero = myAtomTypes[t]
            }

            if (["Cl", "Br", "F", "I"].includes(myHetero)) {
                myX = "X"
            } else {
                myX = myHetero
            }

            myXcount = atomTypeObj[myHetero]
            myStart = allAtomsTypeList.indexOf(myHetero)
            switch (myX) {
                case "X":
                    myFunctionalGroup = "halogen"
                    molTaxonomy = "Υδρογονάνθρακες"
                    for (let i = 0; i < myXcount; i++) {
                        for (let j = myStart; j < allAtomsTypeList.length; j++) {
                            if (allAtomsTypeList[j] == myHetero) {
                                myXAtomIndex = j
                                if (functionalGroupObj.hasOwnProperty(myFunctionalGroup)) {
                                    if (functionalGroupObj[myFunctionalGroup].hasOwnProperty(myHetero)) {
                                        functionalGroupObj[myFunctionalGroup][myHetero][functionalGroupObj[myFunctionalGroup][myHetero].length] = j
                                    } else {
                                        functionalGroupObj[myFunctionalGroup][myHetero] = [j]
                                    }
                                } else {
                                    functionalGroupObj[myFunctionalGroup] = {}
                                    functionalGroupObj[myFunctionalGroup][myHetero] = [j]
                                }
                                myStart = j + 1
                                break
                            }
                        }
                    }
                    break;
                case "N":
                    for (let i = 0; i < myXcount; i++) {
                        for (let j = myStart; j < allAtomsTypeList.length; j++) {
                            if (allAtomsTypeList[j] == myHetero) {
                                myXAtomIndex = j
                                //check if terminal
                                if (atomConnectivityList[j].length == 1) { // is terminal
                                    // check bond order from valency
                                    switch (atomValenceList[j]) {
                                        case 1:// single bond
                                            myFunctionalGroup = "amine"
                                            molTaxonomy = "Αμίνες"
                                            break;
                                        case 2:// double bond 
                                            myFunctionalGroup = "imine"
                                            molTaxonomy = "Ιμίνες"
                                            break;
                                        case 3:// triple bond
                                            myFunctionalGroup = "cyanide"
                                            molTaxonomy = "Νιτρίλια"
                                            break;
                                        default:// unexpected valence: fall back to amine, never leave stale
                                            myFunctionalGroup = "amine"
                                            molTaxonomy = "Αμίνες"
                                            break;
                                    }
                                } else { //is not terminal: classify by bond-order counts, not summed valence
                                    // (valence-sum misclassifies R3N as imine and leaves R-NO2 unmatched)
                                    let nSingleN = 0, nDoubleN = 0, nTripleN = 0, nDoubleON = 0, nDoubleCN = 0, nON = 0, nCN = 0;
                                    if (Array.isArray(bondList)) {
                                        for (let b = 0; b < bondList.length; b++) {
                                            const bb = bondList[b];
                                            if (!Array.isArray(bb)) { continue; }
                                            let nbN = -1;
                                            if (bb[0] === j + 1) { nbN = bb[1] - 1; }
                                            else if (bb[1] === j + 1) { nbN = bb[0] - 1; }
                                            else { continue; }
                                            const nbTypeN0 = allAtomsTypeList[nbN];
                                            if (nbTypeN0 === "O") { nON++; }
                                            if (nbTypeN0 === "C") { nCN++; }
                                            if (bb[2] === 1) { nSingleN++; }
                                            else if (bb[2] === 2) {
                                                nDoubleN++;
                                                if (nbTypeN0 === "O") { nDoubleON++; }
                                                if (nbTypeN0 === "C") { nDoubleCN++; }
                                            }
                                            else if (bb[2] === 3) { nTripleN++; }
                                        }
                                    }
                                    if (nON === 2 && nCN === 1 && nSingleN >= 1 && nDoubleON >= 1) {
                                        // R-NO2 incl. JSME charge-separated form (1 C-single + 1 O-single + 1 O-double)
                                        myFunctionalGroup = "nitro";
                                        molTaxonomy = "Νιτροενώσεις";
                                    } else if (nTripleN >= 1) {
                                        myFunctionalGroup = "cyanide";
                                        molTaxonomy = "Νιτρίλια";
                                    } else if (nDoubleCN >= 1) {
                                        // non-terminal C=N
                                        myFunctionalGroup = "CCimine";
                                        molTaxonomy = "Ιμίνες";
                                    } else {
                                        // all-single (secondary/tertiary amine, incl. R3N)
                                        myFunctionalGroup = "CCamine";
                                        molTaxonomy = "Αμίνες";
                                    }
                                }
                                if (functionalGroupObj.hasOwnProperty(myFunctionalGroup)) {
                                    functionalGroupObj[myFunctionalGroup][myHetero][functionalGroupObj[myFunctionalGroup][myHetero].length] = j
                                } else {
                                    functionalGroupObj[myFunctionalGroup] = {}
                                    functionalGroupObj[myFunctionalGroup][myHetero] = [j]
                                }
                                myStart = j + 1
                                // console.log("found N functional group: ", functionalGroupObj)
                                break
                            }
                        }
                    }
                    break;
                case "O":
                    for (let i = 0; i < myXcount; i++) {
                        for (let j = myStart; j < allAtomsTypeList.length; j++) {
                            if (allAtomsTypeList[j] == myHetero) {
                                myXAtomIndex = j
                                //check if terminal
                                if (atomConnectivityList[j].length == 1) { // is terminal
                                    if (allAtomsTypeList[atomConnectivityList[j][0]] === "N") {
                                        // O on N is never an alcohol/carbonyl: a nitro O belongs to the
                                        // nitro group (detected from N); nitroso/N-oxide/N-OH are unsupported.
                                        myFunctionalGroup = fIsNitroNitrogen(atomConnectivityList[j][0], allAtomsTypeList, atomConnectivityList) ? null : "unsupported"
                                    } else {
                                    // check bond order from valency
                                    switch (atomValenceList[j]) {
                                        case 1:// single bond
                                            myFunctionalGroup = "alcohol"
                                            molTaxonomy = "Αλκοόλες"
                                            break;
                                        case 2:// double bond
                                            theCarbon = atomConnectivityList[j]
                                            // connectivity is a neighbor list; the carbonyl C is its first entry
                                            theCarbon = Array.isArray(theCarbon) ? theCarbon[0] : theCarbon
                                            // Methanal has C=O and no carbon neighbour (heavy-atom valence 2).
                                            if (typeof theCarbon !== 'undefined' && (atomValenceList[theCarbon] == 3 ||
                                                (atomValenceList[theCarbon] == 2 && atomConnectivityList[theCarbon].length == 1))) {
                                                myFunctionalGroup = "aldehyde"
                                                molTaxonomy = "Αλδεϋδες"
                                            } else {
                                                myFunctionalGroup = "ketone"
                                                molTaxonomy = "Κετόνες"
                                            }
                                            break;
                                    }
                                    }
                                } else { //is not terminal   
                                    myFunctionalGroup = "ether"
                                    molTaxonomy = "Αιθέρες"
                                }
                                if (myFunctionalGroup === null) {
                                    // nitro O: nothing to register
                                } else if (functionalGroupObj.hasOwnProperty(myFunctionalGroup)) {
                                    functionalGroupObj[myFunctionalGroup][myHetero][functionalGroupObj[myFunctionalGroup][myHetero].length] = j
                                } else {
                                    functionalGroupObj[myFunctionalGroup] = {}
                                    functionalGroupObj[myFunctionalGroup][myHetero] = [j]
                                }
                                myStart = j + 1
                                break
                            }
                        }
                    }

                    // check if acid 
                    if (functionalGroupObj.hasOwnProperty("alcohol") && functionalGroupObj.hasOwnProperty("ketone")) {
                        for (let a = functionalGroupObj.alcohol.O.length - 1; a >= 0; a--) {
                            theAtom1 = atomConnectivityList[functionalGroupObj.alcohol.O[a]][0]
                            for (let k = functionalGroupObj.ketone.O.length - 1; k >= 0; k--) {
                                theAtom2 = atomConnectivityList[functionalGroupObj.ketone.O[k]][0]
                                if (theAtom1 == theAtom2) {
                                    if (allAtomsTypeList[theAtom1] == "C") {
                                        myFunctionalGroup = "carboxylicAcid"
                                        molTaxonomy = "Καροξυλικά οξέα"
                                    } else if (allAtomsTypeList[theAtom1] == "N") {
                                        myFunctionalGroup = "nitro"
                                        myHetero = "N"
                                        molTaxonomy = "Υδρογονάνθρακες"
                                    }

                                    if (myFunctionalGroup == "carboxylicAcid") {
                                        if (functionalGroupObj.hasOwnProperty(myFunctionalGroup)) {
                                            functionalGroupObj[myFunctionalGroup][myHetero][functionalGroupObj[myFunctionalGroup][myHetero].length] = [functionalGroupObj.alcohol.O[a], functionalGroupObj.ketone.O[k]]
                                        } else {
                                            functionalGroupObj[myFunctionalGroup] = {}
                                            functionalGroupObj[myFunctionalGroup][myHetero] = [[functionalGroupObj.alcohol.O[a], functionalGroupObj.ketone.O[k]]]
                                        }
                                    }
                                    functionalGroupObj.alcohol.O.splice(a, 1)
                                    functionalGroupObj.ketone.O.splice(k, 1)

                                }
                            }
                        }
                        if (functionalGroupObj.alcohol.O.length == 0) {
                            delete functionalGroupObj.alcohol
                        }
                        if (functionalGroupObj.ketone.O.length == 0) {
                            delete functionalGroupObj.ketone
                        }
                    }

                    // check if acid from alcohol+aldehyde (HCOOH: carbonyl C has valence 3, mis-detected as aldehyde)
                    if (functionalGroupObj.hasOwnProperty("alcohol") && functionalGroupObj.hasOwnProperty("aldehyde")) {
                        for (let a = functionalGroupObj.alcohol.O.length - 1; a >= 0; a--) {
                            theAtom1 = atomConnectivityList[functionalGroupObj.alcohol.O[a]][0]
                            for (let k = functionalGroupObj.aldehyde.O.length - 1; k >= 0; k--) {
                                theAtom2 = atomConnectivityList[functionalGroupObj.aldehyde.O[k]][0]
                                if (theAtom1 == theAtom2 && allAtomsTypeList[theAtom1] == "C") {
                                    myFunctionalGroup = "carboxylicAcid"
                                    molTaxonomy = "Καροξυλικά οξέα"
                                    myHetero = "O"
                                    if (functionalGroupObj.hasOwnProperty(myFunctionalGroup)) {
                                        functionalGroupObj[myFunctionalGroup][myHetero][functionalGroupObj[myFunctionalGroup][myHetero].length] = [functionalGroupObj.alcohol.O[a], functionalGroupObj.aldehyde.O[k]]
                                    } else {
                                        functionalGroupObj[myFunctionalGroup] = {}
                                        functionalGroupObj[myFunctionalGroup][myHetero] = [[functionalGroupObj.alcohol.O[a], functionalGroupObj.aldehyde.O[k]]]
                                    }
                                    functionalGroupObj.alcohol.O.splice(a, 1)
                                    functionalGroupObj.aldehyde.O.splice(k, 1)
                                }
                            }
                        }
                        if (functionalGroupObj.alcohol.O.length == 0) {
                            delete functionalGroupObj.alcohol
                        }
                        if (functionalGroupObj.aldehyde.O.length == 0) {
                            delete functionalGroupObj.aldehyde
                        }
                    }

                    // check if ester: bridging O (ether) + double O (ketone) share same carbonyl C
                    // Scope: saturated acyclic mono-esters R-C(=O)-O-R'
                    if (functionalGroupObj.hasOwnProperty("ether") && functionalGroupObj.hasOwnProperty("ketone")) {
                        for (let e = functionalGroupObj.ether.O.length - 1; e >= 0; e--) {
                            etherO = functionalGroupObj.ether.O[e]
                            etherNeighbors = atomConnectivityList[etherO] || []
                            esterFound = false
                            for (let ni = 0; ni < etherNeighbors.length && !esterFound; ni++) {
                                carbonylC = etherNeighbors[ni]
                                if (allAtomsTypeList[carbonylC] != "C") continue
                                if (atomValenceList[carbonylC] < 3) continue
                                carbonylNeighbors = atomConnectivityList[carbonylC] || []
                                for (let k = 0; k < carbonylNeighbors.length && !esterFound; k++) {
                                    nAtom = carbonylNeighbors[k]
                                    if (allAtomsTypeList[nAtom] == "O" && atomValenceList[nAtom] == 2 && functionalGroupObj.ketone.O.indexOf(nAtom) >= 0) {
                                        ketoneO = nAtom
                                        ketoneIdx = functionalGroupObj.ketone.O.indexOf(nAtom)
                                        myFunctionalGroup = "ester"
                                        molTaxonomy = "Εστέρες"
                                        if (functionalGroupObj.hasOwnProperty(myFunctionalGroup)) {
                                            functionalGroupObj[myFunctionalGroup][myHetero][functionalGroupObj[myFunctionalGroup][myHetero].length] = [ketoneO, etherO]
                                        } else {
                                            functionalGroupObj[myFunctionalGroup] = {}
                                            functionalGroupObj[myFunctionalGroup][myHetero] = [[ketoneO, etherO]]
                                        }
                                        functionalGroupObj.ether.O.splice(e, 1)
                                        functionalGroupObj.ketone.O.splice(ketoneIdx, 1)
                                        esterFound = true
                                    }
                                }
                            }
                        }
                        if (functionalGroupObj.ether.O.length == 0) {
                            delete functionalGroupObj.ether
                        }
                        if (functionalGroupObj.ketone.O.length == 0) {
                            delete functionalGroupObj.ketone
                        }
                    }
                    // check if formate ester from ether+aldehyde (HCOOR': formyl C has valence 3, mis-detected as aldehyde)
                    // Mirrors the HCOOH alcohol+aldehyde acid check above; an aldehyde O whose C neighbors
                    // the ether O is the formyl carbonyl (O=C(H)-O), i.e. an ester by definition.
                    if (functionalGroupObj.hasOwnProperty("ether") && functionalGroupObj.hasOwnProperty("aldehyde")) {
                        for (let e = functionalGroupObj.ether.O.length - 1; e >= 0; e--) {
                            etherO = functionalGroupObj.ether.O[e]
                            etherNeighbors = atomConnectivityList[etherO] || []
                            esterFound = false
                            for (let ni = 0; ni < etherNeighbors.length && !esterFound; ni++) {
                                carbonylC = etherNeighbors[ni]
                                if (allAtomsTypeList[carbonylC] != "C") continue
                                if (atomValenceList[carbonylC] < 3) continue
                                carbonylNeighbors = atomConnectivityList[carbonylC] || []
                                for (let k = 0; k < carbonylNeighbors.length && !esterFound; k++) {
                                    nAtom = carbonylNeighbors[k]
                                    if (allAtomsTypeList[nAtom] == "O" && atomValenceList[nAtom] == 2 && functionalGroupObj.aldehyde.O.indexOf(nAtom) >= 0) {
                                        ketoneO = nAtom
                                        ketoneIdx = functionalGroupObj.aldehyde.O.indexOf(nAtom)
                                        myFunctionalGroup = "ester"
                                        molTaxonomy = "Εστέρες"
                                        if (functionalGroupObj.hasOwnProperty(myFunctionalGroup)) {
                                            functionalGroupObj[myFunctionalGroup][myHetero][functionalGroupObj[myFunctionalGroup][myHetero].length] = [ketoneO, etherO]
                                        } else {
                                            functionalGroupObj[myFunctionalGroup] = {}
                                            functionalGroupObj[myFunctionalGroup][myHetero] = [[ketoneO, etherO]]
                                        }
                                        functionalGroupObj.ether.O.splice(e, 1)
                                        functionalGroupObj.aldehyde.O.splice(ketoneIdx, 1)
                                        esterFound = true
                                    }
                                }
                            }
                        }
                        if (functionalGroupObj.ether.O.length == 0) {
                            delete functionalGroupObj.ether
                        }
                        if (functionalGroupObj.aldehyde.O.length == 0) {
                            delete functionalGroupObj.aldehyde
                        }
                    }
                    break;
            }

        }
    }

}

// ── fCalcMainChain ────────────────────────────────────────────────────────────
// Algorithmically determines the main (longest) carbon chain following IUPAC rules.
// Populates global `mainChainAtomsList` with 1-based JSME atom numbers, C1 → Cn.
//
// Requires (set by fAnalyseStructure + fDetectMolType before this is called):
//   allAtomsTypeList, atomsCount, atomConnectivityList, bondList, multiBondsObj,
//   functionalGroupObj
//
// Algorithm:
//   1.  Build carbon-only adjacency subgraph (0-based indices)
//   2.  Trivial case: single carbon → done
//   3.  Identify terminal carbons (degree ≤ 1 in C-only graph)
//   4.  DFS from each terminal → enumerate all terminal-to-terminal simple paths
//   5.  Collect anchor carbons (C bonded to heteroatoms) from functionalGroupObj
//   6.  Build CC multi-bond lookup sets for scoring
//   7.  Score each candidate path (most multi-bonds → most doubles → longest → most FG anchors)
//   8.  Orient selected path: forced-C1 rule (aldehyde/acid/cyanide) OR lowest-locant rule
//   9.  Write result to mainChainAtomsList (1-based)
//  10.  Validate against stored nameExamples data via fValidateMainChain()

// ── fOrientChainPath ────────────────────────────────────────────────
// Extracted verbatim from fCalcMainChain Step 8 (v47 stepper): Rule A
// forced-C1 + Rule B lowest-locant tiers. Pure move — behavior identical.
// v49: carbon-branch tiebreaks are graph-based and share the same 0-based
// contract in 2D and 3D. Restrict them to connected acyclic C/H structures.
function fIsAcyclicHydrocarbonGraph(connList, typeList) {
    if (!Array.isArray(connList) || !Array.isArray(typeList) || !typeList.length) return false
    if (typeList.some(function (t) { return t !== "C" && t !== "H" })) return false
    const carbons = []
    let edges = 0
    for (let i = 0; i < typeList.length; i++) {
        if (typeList[i] !== "C") continue
        carbons.push(i)
        const ns = Array.isArray(connList[i]) ? connList[i] : []
        edges += ns.filter(function (n) { return typeList[n] === "C" }).length
    }
    if (!carbons.length || edges / 2 !== carbons.length - 1) return false
    const seen = new Set([carbons[0]]), stack = [carbons[0]]
    while (stack.length) {
        const ns = connList[stack.pop()]
        for (const n of (Array.isArray(ns) ? ns : [])) {
            if (typeList[n] !== "C" || seen.has(n)) continue
            seen.add(n); stack.push(n)
        }
    }
    return seen.size === carbons.length
}

function fIsAcyclicAlcoholGraph(conn, types, bonds) {
    if (!Array.isArray(types) || !Array.isArray(bonds)) return false
    const oxygens = types.map((t, i) => t === 'O' ? i : -1).filter(i => i >= 0)
    return oxygens.length > 0 && !types.some(t => !['C', 'H', 'O'].includes(t)) &&
        oxygens.every(i => Array.isArray(conn[i]) && conn[i].length === 1 && types[conn[i][0]] === 'C') &&
        bonds.every(b => (types[b[0]-1] === 'C' && types[b[1]-1] === 'C') ? [1,2,3].includes(b[2]) : b[2] === 1) &&
        fIsAcyclicHydrocarbonGraph(conn, types.map(t => t === 'O' ? 'H' : t))
}
// Bounded support: acyclic C/H/O mono- and dialdehydes, with C-C unsaturation.
function fIsAcyclicAldehydeGraph(conn, types, bonds) {
    if (!Array.isArray(types) || !Array.isArray(bonds) || types.some(t => !['C','H','O'].includes(t))) return false
    const os = types.map((t,i) => t === 'O' ? i : -1).filter(i => i >= 0)
    if (os.length < 1 || os.length > 2) return false
    const carbonyls = new Set()
    for (const o of os) {
        const ns = (conn[o] || []).filter(n => types[n] !== 'H')
        if (ns.length !== 1 || types[ns[0]] !== 'C' || carbonyls.has(ns[0]) ||
            (conn[ns[0]] || []).filter(n => types[n] === 'C').length > 1) return false
        const ob = bonds.filter(b => b[0]-1 === o || b[1]-1 === o)
        if (ob.length !== 1 || ob[0][2] !== 2) return false
        carbonyls.add(ns[0])
    }
    return bonds.every(b => {
        const a = types[b[0]-1], c = types[b[1]-1]
        if (a === 'O' || c === 'O') return b[2] === 2
        if (a === 'C' && c === 'C') return [1,2,3].includes(b[2])
        return b[2] === 1
    }) && fIsAcyclicHydrocarbonGraph(conn, types.map(t => t === 'O' ? 'H' : t))
}
// One internal C=O, otherwise a saturated acyclic carbon tree.
function fIsAcyclicSaturatedMonoketoneGraph(conn, types, bonds) {
    if (!Array.isArray(types) || !Array.isArray(bonds) || types.some(t => !['C','H','O'].includes(t))) return false
    const os = types.map((t,i) => t === 'O' ? i : -1).filter(i => i >= 0)
    if (os.length !== 1) return false
    const ns = (conn[os[0]] || []).filter(n => types[n] !== 'H')
    if (ns.length !== 1 || types[ns[0]] !== 'C' ||
        (conn[ns[0]] || []).filter(n => types[n] === 'C').length !== 2) return false
    const ob = bonds.filter(b => b[0]-1 === os[0] || b[1]-1 === os[0])
    return ob.length === 1 && ob[0][2] === 2 && bonds.every(b => b === ob[0] || b[2] === 1) &&
        fIsAcyclicHydrocarbonGraph(conn, types.map(t => t === 'O' ? 'H' : t))
}
// Acyclic C/H/O mono-/diketones only; every O is an internal carbonyl.
// Retain the original saturated-monoketone path byte-for-byte above.
function fIsAcyclicKetoneGraph(conn, types, bonds) {
    if (fIsAcyclicSaturatedMonoketoneGraph(conn, types, bonds)) return true
    if (!Array.isArray(types) || !Array.isArray(bonds) || types.some(t => !['C','H','O'].includes(t))) return false
    const os = types.map((t,i) => t === 'O' ? i : -1).filter(i => i >= 0)
    if (os.length < 1 || os.length > 2) return false
    for (const o of os) {
        const ns = conn[o] || []
        if (ns.length !== 1 || types[ns[0]] !== 'C' ||
            (conn[ns[0]] || []).filter(n => types[n] === 'C').length !== 2) return false
    }
    if (!bonds.every(b => {
        const a = types[b[0]-1], c = types[b[1]-1]
        if (a === 'O' || c === 'O') return b[2] === 2
        return a === 'C' && c === 'C' ? [1,2,3].includes(b[2]) : b[2] === 1
    })) return false
    return fIsAcyclicHydrocarbonGraph(conn, types.map(t => t === 'O' ? 'H' : t))
}
// One terminal COOH, otherwise a saturated acyclic C/H/O carbon tree.
// Accept implicit or explicit hydroxyl H; exclude esters and mixed functions.
function fIsAcyclicSaturatedMonoacidGraph(conn, types, bonds) {
    if (!Array.isArray(conn) || !Array.isArray(types) || !Array.isArray(bonds) ||
        types.some(t => !['C','H','O'].includes(t))) return false
    const os = types.map((t,i) => t === 'O' ? i : -1).filter(i => i >= 0)
    if (os.length !== 2) return false
    let acidC = -1, doubleCount = 0
    for (const o of os) {
        const ns = (conn[o] || []).filter(n => types[n] !== 'H')
        if (ns.length !== 1 || types[ns[0]] !== 'C' || (acidC >= 0 && acidC !== ns[0])) return false
        acidC = ns[0]
        const ob = bonds.filter(b => b[0]-1 === o || b[1]-1 === o)
        const co = ob.find(b => b[0]-1 === acidC || b[1]-1 === acidC)
        if (!co || ![1,2].includes(co[2])) return false
        if (co[2] === 2) { if (ob.length !== 1) return false; doubleCount++ }
        else if (ob.length > 2 || ob.some(b => b !== co &&
            (b[2] !== 1 || types[(b[0]-1 === o ? b[1] : b[0])-1] !== 'H'))) return false
    }
    return doubleCount === 1 &&
        (conn[acidC] || []).filter(n => types[n] === 'C').length <= 1 &&
        bonds.every(b => b[2] === 1 || (b[2] === 2 &&
            ((b[0]-1 === acidC && types[b[1]-1] === 'O') ||
             (b[1]-1 === acidC && types[b[0]-1] === 'O')))) &&
        fIsAcyclicHydrocarbonGraph(conn, types.map(t => t === 'O' ? 'H' : t))
}
// One/two terminal COOH groups, otherwise an unsaturated acyclic C/H skeleton.
// Exclude esters, mixed O functions, other elements and carbon rings.
function fIsAcyclicUnsaturatedAcidGraph(conn, types, bonds) {
    if (!Array.isArray(conn) || !Array.isArray(types) || !Array.isArray(bonds) ||
        types.some(t => !['C','H','O'].includes(t))) return false
    const os = types.map((t,i) => t === 'O' ? i : -1).filter(i => i >= 0)
    if (![2,4].includes(os.length)) return false
    const groups = new Map()
    for (const o of os) {
        const ns = (conn[o] || []).filter(n => types[n] !== 'H')
        if (ns.length !== 1 || types[ns[0]] !== 'C') return false
        const c = ns[0], ob = bonds.filter(b => b[0]-1 === o || b[1]-1 === o)
        const co = ob.find(b => b[0]-1 === c || b[1]-1 === c)
        if (!co || ![1,2].includes(co[2])) return false
        if (co[2] === 2 ? ob.length !== 1 : ob.length > 2 || ob.some(b =>
            b !== co && (b[2] !== 1 || types[(b[0]-1 === o ? b[1] : b[0])-1] !== 'H'))) return false
        if (!groups.has(c)) groups.set(c, [])
        groups.get(c).push(co[2])
    }
    if (groups.size !== os.length/2 || [...groups].some(([c, orders]) =>
        orders.length !== 2 || orders.sort().join(',') !== '1,2' ||
        (conn[c] || []).filter(n => types[n] === 'C').length !== 1)) return false
    if (types.some((t,i) => t === 'C' && bonds.filter(b =>
        b[0]-1 === i || b[1]-1 === i).reduce((sum,b) => sum+b[2], 0) > 4)) return false
    // Analysis connectivity deliberately omits H; validate H against full bonds.
    if (types.some((t,i) => {
        if (t !== 'H') return false
        const hb = bonds.filter(b => b[0]-1 === i || b[1]-1 === i)
        return hb.length !== 1 || hb[0][2] !== 1 ||
            !['C','O'].includes(types[(hb[0][0]-1 === i ? hb[0][1] : hb[0][0])-1])
    })) return false
    if (!bonds.some(b => types[b[0]-1] === 'C' && types[b[1]-1] === 'C' && b[2] > 1)) return false
    if (!bonds.every(b => {
        const a = types[b[0]-1], c = types[b[1]-1]
        return a === 'C' && c === 'C' ? [1,2,3].includes(b[2]) :
            a === 'O' || c === 'O' ? [1,2].includes(b[2]) : b[2] === 1
    })) return false
    return fIsAcyclicHydrocarbonGraph(conn, types.map(t => t === 'O' ? 'H' : t))
}
function fSupportsAcyclicAcidGraph(conn, types, bonds) {
    return fIsAcyclicSaturatedMonoacidGraph(conn, types, bonds) ||
        fIsAcyclicUnsaturatedAcidGraph(conn, types, bonds)
}
// Bounded support: one acyclic, saturated C-O-C ether, no other elements.
function fIsAcyclicMonoetherGraph(conn, types, bonds) {
    if (!Array.isArray(conn) || !Array.isArray(types) || !Array.isArray(bonds)) return false
    const heavy = types.map((t,i) => t !== 'H' ? i : -1).filter(i => i >= 0)
    const os = heavy.filter(i => types[i] === 'O')
    if (os.length !== 1 || types.some(t => !['C','H','O'].includes(t)) ||
        bonds.some(b => b[2] !== 1) ||
        (conn[os[0]] || []).filter(n => types[n] === 'C').length !== 2) return false
    const edges = bonds.filter(b => types[b[0]-1] !== 'H' && types[b[1]-1] !== 'H')
    if (edges.length !== heavy.length - 1) return false
    const seen = new Set(), todo = [os[0]]
    while (todo.length) {
        const a = todo.pop(); if (seen.has(a)) continue; seen.add(a)
        for (const n of (conn[a] || [])) if (types[n] !== 'H' && !seen.has(n)) todo.push(n)
    }
    return seen.size === heavy.length
}
// Bounded branch naming: one saturated acyclic ester, including formates.
// Inspect the full heavy-atom tree: the bridging O must not close a lactone.
// These arrays carry elements/bonds, not formal-charge metadata.
function fIsAcyclicSaturatedMonoesterGraph(conn, types, bonds) {
    if (!Array.isArray(conn) || !Array.isArray(types) || !Array.isArray(bonds) ||
        types.some(t => !['C','H','O'].includes(t))) return false
    const os = types.map((t,i) => t === 'O' ? i : -1).filter(i => i >= 0)
    if (os.length !== 2 || bonds.some(b => !Array.isArray(b) || b.length < 3 ||
        !Number.isInteger(b[0]) || !Number.isInteger(b[1]) || b[0] === b[1] ||
        b[0] < 1 || b[1] < 1 || b[0] > types.length || b[1] > types.length ||
        ![1,2].includes(b[2]))) return false
    const incident = i => bonds.filter(b => b[0]-1 === i || b[1]-1 === i)
    const other = (b,i) => b[0]-1 === i ? b[1]-1 : b[0]-1
    const carbonylO = os.find(o => {
        const bs = incident(o)
        return bs.length === 1 && bs[0][2] === 2 && types[other(bs[0],o)] === 'C'
    })
    if (carbonylO === undefined) return false
    const carbonylBond = incident(carbonylO)[0], carbonylC = other(carbonylBond,carbonylO)
    const bridgeO = os.find(o => o !== carbonylO), bridgeBonds = incident(bridgeO)
    if (bridgeBonds.length !== 2 || bridgeBonds.some(b => b[2] !== 1 || types[other(b,bridgeO)] !== 'C') ||
        new Set(bridgeBonds.map(b => other(b,bridgeO))).size !== 2 ||
        !bridgeBonds.some(b => other(b,bridgeO) === carbonylC) ||
        bonds.some(b => b !== carbonylBond && b[2] !== 1)) return false
    for (let i = 0; i < types.length; i++) {
        const bs = incident(i)
        if (types[i] === 'C' && bs.reduce((n,b) => n+b[2],0) > 4) return false
        if (types[i] === 'H' && (bs.length !== 1 || bs[0][2] !== 1 || types[other(bs[0],i)] !== 'C')) return false
    }
    const heavy = types.map((t,i) => t !== 'H' ? i : -1).filter(i => i >= 0)
    if (bonds.filter(b => types[b[0]-1] !== 'H' && types[b[1]-1] !== 'H').length !== heavy.length-1) return false
    const seen = new Set(), todo = [carbonylC]
    while (todo.length) {
        const i = todo.pop(); if (seen.has(i)) continue; seen.add(i)
        for (const b of incident(i)) { const n = other(b,i); if (types[n] !== 'H' && !seen.has(n)) todo.push(n) }
    }
    return seen.size === heavy.length
}
function fCarbonFragment(attach, conn, types) {
    const seen = new Set(), todo = [attach]
    while (todo.length) {
        const a = todo.pop(); if (seen.has(a) || types[a] !== 'C') continue
        seen.add(a); for (const n of (conn[a] || [])) if (!seen.has(n) && types[n] === 'C') todo.push(n)
    }
    return Array.from(seen)
}
function fRootedCarbonSignature(root, fragment, conn) {
    const inside = new Set(fragment)
    function walk(a, parent) {
        return 'C(' + (conn[a] || []).filter(n => n !== parent && inside.has(n))
            .map(n => walk(n,a)).sort().join('') + ')'
    }
    return walk(root, -1)
}
// Keep the school common-name connector before iso- and Latin sec-/tert-.
// The same labels feed the textual name and the clickable viewer boxes.
function fEtherCommonLabels(stems) {
    const labels = stems.slice()
    for (let i=0;i<labels.length-1;i++) {
        if (/^ισο/.test(labels[i+1])) {
            labels[i] += 'ο'; labels[i+1] = 'ϊ'+labels[i+1].slice(1)
        } else if (/^(sec|tert)-/.test(labels[i+1])) labels[i] += 'ο-'
    }
    return labels
}
function fEtherNameSortKey(name) { return String(name).replace(/^(sec|tert)-/, '') }
// The unsaturated path supports one acyclic monoether with an unbranched
// parent and a saturated terminally attached linear alkoxy substituent.
function fBindUnsaturatedEtherToParent() {
    const e = etherInfo
    const heavyTree = fIsAcyclicMonoetherGraph(atomConnectivityList, allAtomsTypeList,
        bondList.map(([a,b,order]) => [a,b,allAtomsTypeList[a-1] === 'C' && allAtomsTypeList[b-1] === 'C' ? 1 : order]))
    if (!e || !heavyTree || e.fragA.length === e.fragB.length) fDeclineNaming("ακόρεστος αιθέρας εκτός υποστηριζόμενου πεδίου")
    const onA = mainChainAtomsList.includes(e.cA + 1)
    const onB = mainChainAtomsList.includes(e.cB + 1)
    if (onA === onB) fDeclineNaming("δεν τεκμηριώνεται η πρόσδεση της αλκοξυομάδας")
    const parentFrag = onA ? e.fragA : e.fragB, alkoxyFrag = onA ? e.fragB : e.fragA
    const parentAttachC = onA ? e.cA : e.cB, alkoxyAttachC = onA ? e.cB : e.cA
    const alkoxy = new Set(alkoxyFrag)
    const carbonDegree = index => atomConnectivityList[index].filter(neighbor => alkoxy.has(neighbor)).length
    const alkoxyName = alkoxyNames[alkoxyFrag.length]
    if (mainChainAtomsList.length !== parentFrag.length || parentFrag.length <= alkoxyFrag.length || !alkoxyName ||
        carbonDegree(alkoxyAttachC) > 1 || alkoxyFrag.some(index => carbonDegree(index) > 2) ||
        bondList.some(([a,b,order]) => order > 1 && (alkoxy.has(a-1) || alkoxy.has(b-1)))) {
        fDeclineNaming("ακόρεστος αιθέρας με μη υποστηριζόμενη αλυσίδα ή αλκοξυομάδα")
    }
    Object.assign(e, {parentFrag, alkoxyFrag, parentAttachC, alkoxyAttachC, parentLen:parentFrag.length,
        alkoxyLen:alkoxyFrag.length, symmetric:false, locant:fMainChainLocant(parentAttachC+1), alkoxyName})
    return e
}

// Prefix descriptors are shared by naming and highlight dispatch.
function fEtherPrefixGroups() {
    if (!etherInfo) return []
    if (multiBondListCC.length) {
        const name = etherInfo.alkoxyName
        return name ? [{kind:'alkoxy', name, label:name, locants:String(etherInfo.locant), members:[]}] : []
    }
    if (!fIsAcyclicMonoetherGraph(atomConnectivityList, allAtomsTypeList, bondList)) return []
    const e = etherInfo, names = {}
    for (const b of fGetHydrocarbonSubstituentInfo()) {
        if (!names[b.name]) names[b.name] = []
        names[b.name].push(b)
    }
    const groups = Object.keys(names).map(name => ({kind:'alkyl', name:name,
        label:nameMultiPrefix[names[name].length-1]+name,
        locants:names[name].map(b=>b.locant).sort((a,b)=>a-b).join(','), members:names[name]}))
    const name = fAlkylGroupName(e.alkoxyLen,e.alkoxyAttachC,'alkoxy',e.alkoxyFrag) || alkoxyNames[e.alkoxyLen]
    groups.push({kind:'alkoxy', name:name, label:name,
        locants:String(mainChainAtomsList.indexOf(e.parentAttachC+1)+1), members:[]})
    return groups.sort((a,b)=>fEtherNameSortKey(a.name)<fEtherNameSortKey(b.name)?-1:1)
}
function fSupportsAlkylBranchPrefixes() {
    // This acid extension supports alkyl branches only, never alkenyl/alkynyl.
    if (functionalGroupsList.length === 1 && functionalGroupsList[0] === 'carboxylicAcid' &&
        fIsAcyclicUnsaturatedAcidGraph(atomConnectivityList, allAtomsTypeList, bondList) &&
        bondList.some(([a,b,order]) => order > 1 &&
            allAtomsTypeList[a-1] === 'C' && allAtomsTypeList[b-1] === 'C' &&
            (!mainChainAtomsList.includes(a) || !mainChainAtomsList.includes(b)))) return false
    return functionalGroupsList.length === 1 && (functionalGroupsList[0] === 'hydrocarbon' ||
        (functionalGroupsList[0] === 'aldehyde' &&
            fIsAcyclicAldehydeGraph(atomConnectivityList, allAtomsTypeList, bondList)) ||
        (functionalGroupsList[0] === 'carboxylicAcid' &&
            fSupportsAcyclicAcidGraph(atomConnectivityList, allAtomsTypeList, bondList)) ||
        (functionalGroupsList[0] === 'ketone' &&
            fIsAcyclicKetoneGraph(atomConnectivityList, allAtomsTypeList, bondList)) ||
        (functionalGroupsList[0] === 'alcohol' &&
            fIsAcyclicAlcoholGraph(atomConnectivityList, allAtomsTypeList, bondList)) ||
        (functionalGroupsList[0] === 'ester' &&
            fIsAcyclicSaturatedMonoesterGraph(atomConnectivityList, allAtomsTypeList, bondList)))
}

function fCarbonBranchLocants(path, connList, typeList) {
    const main = new Set(path), locants = []
    for (let i = 0; i < path.length; i++) {
        const ns = Array.isArray(connList[path[i]]) ? connList[path[i]] : []
        for (const n of ns) {
            if (typeList[n] === "C" && !main.has(n)) locants.push(i + 1)
        }
    }
    return locants
}

// First differing locant wins; never compare sums (e.g. 2,3,5 < 2,4,5).
function fCompareLocantSets(a, b) {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const x = i < a.length ? a[i] : Infinity
        const y = i < b.length ? b[i] : Infinity
        if (x !== y) return x < y ? -1 : 1
    }
    return 0
}

function fOrientChainPath(path) {
    let oriented = path.slice()  // working copy; do not mutate input

    // Check whether a forced-C1 carbon is present in this path
    let forcedC1 = -1
    let forcedC1Priority = -1
    const termFgKeys = Object.keys(terminalFgCarbons)
    for (let ti = 0; ti < termFgKeys.length; ti++) {
        const tc = parseInt(termFgKeys[ti])
        // Pick the highest-priority FG carbon on the path (handles molecules with two terminal FGs,
        // e.g. oxo-acid: CHO priority=1 vs COOH priority=3 → COOH wins as C1).
        if (oriented.indexOf(tc) >= 0 && terminalFgCarbons[tc] > forcedC1Priority) {
            forcedC1 = tc
            forcedC1Priority = terminalFgCarbons[tc]
        }
    }

    // Two eligible terminal FG carbons of equal top priority tie (diacids,
    // dialdehydes, dinitriles — any graph): no forced C1; the locant tiers
    // below decide, and full ties keep the input order, i.e. the chain is
    // direction-free. (The old aldehyde/unsaturated-acid-only condition
    // missed saturated diacids such as propanedioic and
    // 2,3-dihydroxybutanedioic acid, pinning an arbitrary direction.)
    // Single-terminal and mixed-priority (oxo-acid) cases are untouched: the
    // === forcedC1Priority filter still isolates exactly those.
    if (forcedC1 >= 0 &&
        termFgKeys.filter(k => oriented.includes(Number(k)) && terminalFgCarbons[k] === forcedC1Priority).length >= 2) forcedC1 = -1
    if (forcedC1 >= 0) {
        // Forced-C1 must be at index 0
        if (oriented[oriented.length - 1] === forcedC1) {
            // Currently at tail → reverse so it becomes the head
            oriented = oriented.slice().reverse()
        }
    } else {
        // No forced C1 → use lowest-locant rule.
        // IUPAC hierarchy: FG locants take priority over multi-bond locants.
        // Three-tier IUPAC priority for direction:
        //   Tier 1 — principal characteristic groups (alcohol/ketone/amine): suffix FGs beat everything
        //   Tier 2 — multiple bonds (C=C, C≡C): beat prefix substituents
        //   Tier 3 — detachable prefixes (halogen/nitro): lowest priority
        //   e.g. pent-4-en-2-ol:       FG(fwd)=[2] < FG(rev)=[4]  → tier 1 decides
        //        4-bromo-but-1-ene:    FG tied=[]   → multiBond(fwd)=[1] < multiBond(rev)=[3] → tier 2 decides

        function getPrincipalFgLocantSet(path) {
            const locants = []
            const ancKeys = Object.keys(principalFgCarbons)
            for (let ai = 0; ai < ancKeys.length; ai++) {
                const pos = path.indexOf(parseInt(ancKeys[ai]))
                if (pos >= 0) locants.push(pos + 1)
            }
            locants.sort(function(a, b) { return a - b })
            return locants
        }
        function getMultiBondLocantSet(path) {
            const locants = []
            for (let i = 0; i < path.length - 1; i++) {
                const key = Math.min(path[i], path[i+1]) + '_' + Math.max(path[i], path[i+1])
                if (ccDoubleBondKeys[key] || ccTripleBondKeys[key]) locants.push(i + 1)
            }
            locants.sort(function(a, b) { return a - b })
            return locants
        }
        function getDoubleBondLocantSet(path) {
            const locants = []
            for (let i = 0; i < path.length - 1; i++) {
                const key = Math.min(path[i], path[i+1]) + '_' + Math.max(path[i], path[i+1])
                if (ccDoubleBondKeys[key]) locants.push(i + 1)
            }
            locants.sort(function(a, b) { return a - b })
            return locants
        }
        function getSubstituentLocantSet(path) {
            // halogen / nitro: anchorCarbons that are NOT principalFgCarbons
            const locants = []
            const ancKeys = Object.keys(anchorCarbons)
            for (let ai = 0; ai < ancKeys.length; ai++) {
                const ac = parseInt(ancKeys[ai])
                if (principalFgCarbons[ac]) continue
                const pos = path.indexOf(ac)
                if (pos >= 0) locants.push(pos + 1)
            }
            // v49: acyclic hydrocarbon alkyl branches join the detachable-prefix tier
            if ((fIsAcyclicHydrocarbonGraph(atomConnectivityList, allAtomsTypeList) || fIsAcyclicAlcoholGraph(atomConnectivityList, allAtomsTypeList, bondList) || fIsAcyclicMonoetherGraph(atomConnectivityList, allAtomsTypeList, bondList) || fIsAcyclicAldehydeGraph(atomConnectivityList, allAtomsTypeList, bondList) || fIsAcyclicKetoneGraph(atomConnectivityList, allAtomsTypeList, bondList) || fSupportsAcyclicAcidGraph(atomConnectivityList, allAtomsTypeList, bondList) || fIsAcyclicSaturatedMonoesterGraph(atomConnectivityList, allAtomsTypeList, bondList))) {
                locants.push(...fCarbonBranchLocants(path, atomConnectivityList, allAtomsTypeList))
            }
            locants.sort(function(a, b) { return a - b })
            return locants
        }
        function lexLess(a, b) {
            const maxLen = Math.max(a.length, b.length)
            for (let i = 0; i < maxLen; i++) {
                const la = (i < a.length) ? a[i] : Infinity
                const lb = (i < b.length) ? b[i] : Infinity
                if (la < lb) return true
                if (lb < la) return false
            }
            return false
        }

        const rev = oriented.slice().reverse()
        const fwdFg = getPrincipalFgLocantSet(oriented)
        const revFg = getPrincipalFgLocantSet(rev)
        let useForward = true
        if (lexLess(revFg, fwdFg)) {
            // Tier 1: reversed gives lower principal-FG locants
            useForward = false
        } else if (!lexLess(fwdFg, revFg)) {
            // Tier 1 tied → Tier 2: multi-bond locants
            const fwdMb = getMultiBondLocantSet(oriented)
            const revMb = getMultiBondLocantSet(rev)
            if (lexLess(revMb, fwdMb)) {
                useForward = false
            } else if (!lexLess(fwdMb, revMb)) {
                // Tier 2 tied → Tier 2b: double bonds get lower locants than triple bonds
                const fwdDb = getDoubleBondLocantSet(oriented)
                const revDb = getDoubleBondLocantSet(rev)
                if (lexLess(revDb, fwdDb)) {
                    useForward = false
                } else if (!lexLess(fwdDb, revDb)) {
                    // Tier 2b tied → Tier 3: substituent (halogen/nitro) locants
                    const fwdSub = getSubstituentLocantSet(oriented)
                    const revSub = getSubstituentLocantSet(rev)
                    if (lexLess(revSub, fwdSub)) {
                        useForward = false
                    } else if (!lexLess(fwdSub, revSub)) {
                        // Tier 4: alphabetical priority — give lowest locant to the
                        // alphabetically-first substituent name (IUPAC; Greek alphabet here).
                        // e.g. βρωμο < χλωρο → Br must get the lower locant.
                        function getSubstituentAlphaList(path) {
                            const pairs = []
                            const acKeys = Object.keys(anchorSubstName)
                            for (let ai = 0; ai < acKeys.length; ai++) {
                                const ac = parseInt(acKeys[ai])
                                if (principalFgCarbons[ac]) continue
                                const pos = path.indexOf(ac)
                                if (pos < 0) continue
                                const names = anchorSubstName[ac]
                                for (let ni = 0; ni < names.length; ni++) {
                                    pairs.push([names[ni], pos + 1])
                                }
                            }
                            pairs.sort(function(a, b) {
                                if (a[0] < b[0]) return -1
                                if (a[0] > b[0]) return 1
                                return a[1] - b[1]
                            })
                            return pairs
                        }
                        if (((!Object.keys(ccDoubleBondKeys).length && !Object.keys(ccTripleBondKeys).length) ||
                        fIsAcyclicUnsaturatedAcidGraph(atomConnectivityList, allAtomsTypeList, bondList)) &&
                            (fIsAcyclicHydrocarbonGraph(atomConnectivityList, allAtomsTypeList) || fIsAcyclicAlcoholGraph(atomConnectivityList, allAtomsTypeList, bondList) || fIsAcyclicMonoetherGraph(atomConnectivityList, allAtomsTypeList, bondList) || fIsAcyclicAldehydeGraph(atomConnectivityList, allAtomsTypeList, bondList) || fIsAcyclicKetoneGraph(atomConnectivityList, allAtomsTypeList, bondList) || fSupportsAcyclicAcidGraph(atomConnectivityList, allAtomsTypeList, bondList) || fIsAcyclicSaturatedMonoesterGraph(atomConnectivityList, allAtomsTypeList, bondList))) {
                            if (fCompareLocantSets(
                                fCarbonBranchAlphabeticalKey(rev, atomConnectivityList, allAtomsTypeList),
                                fCarbonBranchAlphabeticalKey(oriented, atomConnectivityList, allAtomsTypeList)) < 0) useForward = false
                        }
                        const fwdAlpha = getSubstituentAlphaList(oriented)
                        const revAlpha = getSubstituentAlphaList(rev)
                        for (let ai = 0; ai < fwdAlpha.length && ai < revAlpha.length; ai++) {
                            if (fwdAlpha[ai][0] !== revAlpha[ai][0]) break
                            if (revAlpha[ai][1] < fwdAlpha[ai][1]) { useForward = false; break }
                            if (fwdAlpha[ai][1] < revAlpha[ai][1]) break
                        }
                    }
                }
            }
        }
        if (!useForward) oriented = oriented.slice().reverse()
    }
    return oriented
}

function fCalcMainChain() {

    // ── Step 1: Carbon-only adjacency list (all indices 0-based) ─────────────────
    // Restrict the molecular graph to C–C bonds only, ignoring all heteroatoms.
    // This gives the pure carbon skeleton that IUPAC naming operates on.
    const carbAtoms = []  // 0-based indices of every C atom
    for (let i = 0; i < atomsCount; i++) {
        if (allAtomsTypeList[i] === 'C') carbAtoms.push(i)
    }

    // cAdj[c] = array of 0-based indices of carbons directly bonded to carbon c
    const cAdj = {}
    for (let ci = 0; ci < carbAtoms.length; ci++) {
        const c = carbAtoms[ci]
        cAdj[c] = []
        if (Array.isArray(atomConnectivityList[c])) {
            for (let ni = 0; ni < atomConnectivityList[c].length; ni++) {
                const nb = atomConnectivityList[c][ni]
                if (allAtomsTypeList[nb] === 'C') cAdj[c].push(nb)
            }
        }
    }

    // ── Step 2: Trivial case — single carbon (methane, methanoic acid, etc.) ─────
    if (carbAtoms.length === 1) {
        mainChainAtomsList = [carbAtoms[0] + 1]  // 0-based → 1-based JSME number
        mainChainPool = [{ chain: mainChainAtomsList.slice(), len: 1, fg: null, fgCover: 0, anchors: 0, multi: 0, dbl: 0 }]
        mainChainPoolIdx = 0
        fValidateMainChain()
        return
    }

    // ── Step 3: Terminal carbons (chain endpoints / leaf nodes) ─────────────────
    // degree 1 in C-only graph = tip of a chain or branch.
    // Simple linear chain → exactly 2 terminals.
    // Branched chain → 3 or more terminals (each branch tip is a terminal).
    const terminals = carbAtoms.filter(function(c) { return cAdj[c].length <= 1 })
    if (terminals.length === 0) {
        // Cyclic C-skeleton: out of scope (engine is acyclic-only). Same
        // deterministic fallback as the null-path case below, flagged in console.
        // console.warn("fCalcMainChain: cyclic molecule, acyclic naming applied as fallback")
        mainChainAtomsList = carbAtoms.map(function(c) { return c + 1 })
        mainChainPool = [{ chain: mainChainAtomsList.slice(), len: mainChainAtomsList.length, fg: null, fgCover: 0, anchors: 0, multi: 0, dbl: 0 }]
        mainChainPoolIdx = 0
        fValidateMainChain()
        return
    }

    // ── Step 4: DFS — enumerate all simple paths between terminal pairs ──────────
    // For acyclic (tree) graphs there is exactly ONE simple path between any two nodes,
    // so deduplication by unordered {start, end} pair is sufficient.
    // The stack holds [currentNode, pathSoFar]; a path is complete when no unvisited
    // C-neighbour remains (dead end = terminal, or revisiting would create a cycle).
    // This structure correctly handles future branched molecules: every leaf-to-leaf
    // path is found in a single pass.

    function dfsAllPaths(start) {
        const result = []
        const stack = [[start, [start]]]  // each entry: [currentNode, pathArray]
        while (stack.length > 0) {
            const top = stack.pop()
            const node = top[0], path = top[1]
            // Collect C-neighbours not yet visited in this path
            const unvisited = []
            const neighbours = cAdj[node]
            for (let k = 0; k < neighbours.length; k++) {
                if (path.indexOf(neighbours[k]) < 0) unvisited.push(neighbours[k])
            }
            if (unvisited.length === 0) {
                // Cannot extend further — path is complete
                result.push(path)
            } else {
                // Extend to each unvisited neighbour
                for (let k = 0; k < unvisited.length; k++) {
                    stack.push([unvisited[k], path.concat([unvisited[k]])])
                }
            }
        }
        return result
    }

    // Collect all terminal-to-terminal paths, deduplicated by canonical {start, end} key
    const candidatePaths = []
    const seenPairs = {}
    for (let ti = 0; ti < terminals.length; ti++) {
        const t = terminals[ti]
        const paths = dfsAllPaths(t)
        for (let pi = 0; pi < paths.length; pi++) {
            const p = paths[pi]
            const otherEnd = p[p.length - 1]
            // Discard paths that don't reach a terminal at both ends
            if (cAdj[otherEnd].length > 1) continue
            // Canonical pair key avoids collecting A→B and B→A as two separate paths
            const pairKey = Math.min(t, otherEnd) + '_' + Math.max(t, otherEnd)
            if (!seenPairs[pairKey]) {
                seenPairs[pairKey] = true
                candidatePaths.push(p)
            }
        }
    }

    // ── Step 5: Anchor and forced-C1 carbons from functionalGroupObj ─────────────
    // anchorCarbons: every C atom directly bonded to a heteroatom of a detected FG.
    //   These Cs SHOULD sit on the main chain (secondary scoring criterion).
    // terminalFgCarbons: subset where IUPAC always places the FG at C1 (no locant):
    //   aldehyde (-CHO), carboxylicAcid (-COOH), cyanide (-C≡N).
    //   Finding one in the best path forces the chain direction (C1 end).
    // Note: halogen, alcohol, amine, ketone, nitro all get numeric locants → NOT forced-C1.

    anchorCarbons = {}       // all FG-bearing C atoms — also read by fValidateMainChain
    principalFgCarbons = {}  // subset: alcohol/ketone/amine (beat multi-bonds in orientation)
    anchorSubstName = {}     // reset: rebuilt each call for Tier-4 tiebreaker
    terminalFgCarbons = {} // sub-set: aldehyde/acid/cyanide — forced to C1 (Rule A)
    const principalByFg = {}  // alcohol/ketone/amine anchors per group; only the senior group is principal

    const fgKeys = Object.keys(functionalGroupObj)
    for (let fi = 0; fi < fgKeys.length; fi++) {
        const fg = fgKeys[fi]
        if (fg === 'hydrocarbon') continue  // no heteroatom → no anchor C
        const fgData = functionalGroupObj[fg]
        const heteroKeys = Object.keys(fgData)
        for (let hi = 0; hi < heteroKeys.length; hi++) {
            const heteroAtoms = fgData[heteroKeys[hi]]
            for (let ei = 0; ei < heteroAtoms.length; ei++) {
                const entry = heteroAtoms[ei]
                let anchorC = null
                if (Array.isArray(entry)) {
                    // Paired entry (carboxylicAcid): [o_alcohol_idx, o_ketone_idx].
                    // Both O atoms are bonded to the same COOH C — use the first O to reach it.
                    if (Array.isArray(atomConnectivityList[entry[0]])) {
                        anchorC = atomConnectivityList[entry[0]][0]
                    }
                } else {
                    // Single heteroatom index — its first (only, for terminal atoms) C neighbour
                    if (Array.isArray(atomConnectivityList[entry])) {
                        anchorC = fAnchorCarbonOf(entry, atomConnectivityList, allAtomsTypeList)
                    }
                }
                if (anchorC !== null) {
                    anchorCarbons[anchorC] = true
                    if (fg === 'ether' && Array.isArray(atomConnectivityList[entry])) {
                        // Ether O bridges two carbons: anchor BOTH sides so the
                        // parent-side attachment scores and orients the chain.
                        for (let _ni = 0; _ni < atomConnectivityList[entry].length; _ni++) {
                            const _nb = atomConnectivityList[entry][_ni]
                            if (allAtomsTypeList[_nb] === 'C') {
                                anchorCarbons[_nb] = true
                                if (!multiBondListCC.length) principalFgCarbons[_nb] = true
                            }
                        }
                    }
                    if (fg === 'carboxylicAcid') {
                        terminalFgCarbons[anchorC] = 4  // highest IUPAC priority: always C1 when on chain
                    } else if (fg === 'ester') {
                        terminalFgCarbons[anchorC] = 3  // ester carbonyl C: always C1 of acid chain
                        // also anchor the alcohol-side C (2nd O neighbour) for completeness
                        if (Array.isArray(entry) && entry.length > 1 && Array.isArray(atomConnectivityList[entry[1]])) {
                            const _oNbrs = atomConnectivityList[entry[1]]
                            for (let _oi = 0; _oi < _oNbrs.length; _oi++) {
                                if (_oNbrs[_oi] !== anchorC && allAtomsTypeList[_oNbrs[_oi]] === 'C') {
                                    anchorCarbons[_oNbrs[_oi]] = true
                                }
                            }
                        }
                    } else if (fg === 'cyanide') {
                        terminalFgCarbons[anchorC] = 2
                    } else if (fg === 'aldehyde') {
                        terminalFgCarbons[anchorC] = 1  // demoted when higher-priority FG also present
                    } else if (fg === 'alcohol' || fg === 'ketone' || fg === 'amine') {
                        // Principal characteristic groups: suffix FGs that rank above multi-bonds
                        if (!principalByFg[fg]) principalByFg[fg] = []
                        principalByFg[fg].push(anchorC)
                    }
                    // halogen / nitro: also store Greek name for Tier-4 alphabetical tiebreaker
                    if (fg === 'halogen') {
                        const gName = nameMainCompObj3.halogen.substitute[heteroKeys[hi]]
                        if (gName) {
                            if (!anchorSubstName[anchorC]) anchorSubstName[anchorC] = []
                            anchorSubstName[anchorC].push(gName)
                        }
                    } else if (fg === 'nitro') {
                        if (!anchorSubstName[anchorC]) anchorSubstName[anchorC] = []
                        anchorSubstName[anchorC].push(nameMainCompObj3.nitro.substitute)
                    }
                }
            }
        }
    }

    // Only the senior of alcohol/ketone/amine is the suffix group that fixes the
    // numbering; a junior one (e.g. OH beside C=O) is a prefix and joins the
    // detachable-prefix tier (5-hydroxypentan-2-one, not 1-hydroxypentan-4-one).
    for (let gi = 0; gi < gFunctionalGroupsOrder.length; gi++) {
        const seniorCs = principalByFg[gFunctionalGroupsOrder[gi]]
        if (seniorCs) {
            for (let ci = 0; ci < seniorCs.length; ci++) principalFgCarbons[seniorCs[ci]] = true
            break
        }
    }

    // ── Step 6: CC multi-bond lookup (canonical 0-based "minIdx_maxIdx" keys) ────
    // Precompute sets of bond keys so scoring helpers run in O(path_length) per path.
    ccDoubleBondKeys = {}  // also read by fValidateMainChain
    ccTripleBondKeys = {}  // also read by fValidateMainChain
    for (let bi = 0; bi < multiBondsObj.CCd.length; bi++) {
        const bIdx = multiBondsObj.CCd[bi]
        const a1 = bondList[bIdx - 1][0] - 1  // bondList entries are 1-based → 0-based
        const a2 = bondList[bIdx - 1][1] - 1
        ccDoubleBondKeys[Math.min(a1, a2) + '_' + Math.max(a1, a2)] = true
    }
    for (let bi = 0; bi < multiBondsObj.CCt.length; bi++) {
        const bIdx = multiBondsObj.CCt[bi]
        const a1 = bondList[bIdx - 1][0] - 1
        const a2 = bondList[bIdx - 1][1] - 1
        ccTripleBondKeys[Math.min(a1, a2) + '_' + Math.max(a1, a2)] = true
    }

    // Helpers — operate on 0-based path arrays
    function countDoubleBonds(path) {
        let n = 0
        for (let i = 0; i < path.length - 1; i++) {
            if (ccDoubleBondKeys[Math.min(path[i], path[i+1]) + '_' + Math.max(path[i], path[i+1])]) n++
        }
        return n
    }
    function countMultiBonds(path) {
        let n = 0
        for (let i = 0; i < path.length - 1; i++) {
            const key = Math.min(path[i], path[i+1]) + '_' + Math.max(path[i], path[i+1])
            if (ccDoubleBondKeys[key] || ccTripleBondKeys[key]) n++
        }
        return n
    }
    function countAnchorsInPath(path) {
        let n = 0
        for (let i = 0; i < path.length; i++) { if (anchorCarbons[path[i]]) n++ }
        return n
    }

    // For saturated monoethers, keep the larger carbon component and an
    // O-bearing parent path. The alkoxy attachment must have a parent locant.
    if (fIsAcyclicMonoetherGraph(atomConnectivityList, allAtomsTypeList, bondList)) {
        const sizes = candidatePaths.map(p => fCarbonFragment(p[0],atomConnectivityList,allAtomsTypeList).length)
        const largest = Math.max(...sizes)
        const o = allAtomsTypeList.indexOf('O'), attached = (atomConnectivityList[o] || []).filter(c=>allAtomsTypeList[c]==='C')
        for (let i=candidatePaths.length-1;i>=0;i--)
            if (sizes[i] !== largest || !attached.some(c=>candidatePaths[i].includes(c))) candidatePaths.splice(i,1)
    }

    // ── Step 7: Score candidates and select the best path ────────────────────────
    // IUPAC priority:
    //   a) Most total CC multi-bonds on the chain (C=C + C≡C)      ← primary
    //   b) Most CC double bonds specifically                       ← secondary
    //   c) Longest chain (most C atoms)                            ← tertiary
    //   d) Most anchor carbons included (FG-bearing Cs on chain)   ← quaternary
    let bestPath = null
    let bestLen = -1, bestAnchors = -1, bestMulti = -1, bestDouble = -1

    for (let ci = 0; ci < candidatePaths.length; ci++) {
        const p       = candidatePaths[ci]
        const pLen    = p.length
        const pAnch   = countAnchorsInPath(p)
        const pMulti  = countMultiBonds(p)
        const pDouble = countDoubleBonds(p)

        const isBetter = (
            pMulti > bestMulti ||
            (pMulti === bestMulti && pDouble > bestDouble) ||
            (pMulti === bestMulti && pDouble === bestDouble && pLen > bestLen) ||
            (pMulti === bestMulti && pDouble === bestDouble && pLen === bestLen && pAnch > bestAnchors)
        )
        if (isBetter) {
            bestPath = p; bestLen = pLen; bestAnchors = pAnch; bestMulti = pMulti; bestDouble = pDouble
        }
    }

    if (!bestPath) {
        // Fallback: should never occur for a valid organic molecule
        mainChainAtomsList = carbAtoms.map(function(c) { return c + 1 })
        mainChainPool = [{ chain: mainChainAtomsList.slice(), len: mainChainAtomsList.length, fg: null, fgCover: 0, anchors: 0, multi: 0, dbl: 0 }]
        mainChainPoolIdx = 0
        fValidateMainChain()
        return
    }

    // ── Step 8: Orient the path — determine C1 → Cn direction ────────────────────
    // Rule A — Forced C1 (aldehyde / carboxylicAcid / cyanide):
    //   The anchor C of these FGs is always C1 (no locant appears in the IUPAC name).
    //   If the forced-C1 carbon is currently at the END of the path → reverse.
    // Rule B — Lowest locants (all other molecule types):
    //   Compute sorted locant sets for both forward and reversed orientations.
    //   Pick the direction whose locant set is lexicographically smaller
    //   (first-differing locant wins — standard IUPAC lowest-locant criterion).

    // (Rule A / Rule B tiers live in fOrientChainPath; shared with the pool builder.)
    let oriented = fOrientChainPath(bestPath)

    // ── Step 8b: Ether two-chain split (R-O-R') ─────────────────────────────────
    // Carbon-only graph disconnects at O. Identify the two alkyl fragments so
    // fGuessName can name parent alkane + alkoxy prefix. Parent = fragment
    // containing the chosen best path (longest wins by scoring above).
    etherInfo = null
    if (functionalGroupObj && functionalGroupObj.ether && functionalGroupObj.ether.O && functionalGroupObj.ether.O.length > 0) {
        const _eO = functionalGroupObj.ether.O[0]
        const _eNbrs = (atomConnectivityList[_eO] || []).filter(function (n) { return allAtomsTypeList[n] === 'C' })
        if (_eNbrs.length >= 2) {
            const _cA = _eNbrs[0], _cB = _eNbrs[1]
            const _bfsFrag = function (start) {
                const seen = {}, q = [start]
                seen[start] = true
                while (q.length > 0) {
                    const _n = q.pop()
                    const _nbs = cAdj[_n] || []
                    for (let _bi = 0; _bi < _nbs.length; _bi++) {
                        if (!seen[_nbs[_bi]]) { seen[_nbs[_bi]] = true; q.push(_nbs[_bi]) }
                    }
                }
                return Object.keys(seen).map(function (x) { return parseInt(x) })
            }
            const _fragA = _bfsFrag(_cA), _fragB = _bfsFrag(_cB)
            const _inFrag = function (frag, node) { return frag.indexOf(node) >= 0 }
            const _parentIsA = _inFrag(_fragA, oriented[0])
            const _parentFrag = _parentIsA ? _fragA : _fragB
            const _alkoxyFrag = _parentIsA ? _fragB : _fragA
            const _parentAttach = _parentIsA ? _cA : _cB
            const _alkoxyAttach = _parentIsA ? _cB : _cA
            etherInfo = {
                oIdx: _eO,
                cA: _cA, cB: _cB,
                fragA: _fragA, fragB: _fragB,
                parentFrag: _parentFrag, alkoxyFrag: _alkoxyFrag,
                parentAttachC: _parentAttach, alkoxyAttachC: _alkoxyAttach,
                parentLen: _parentFrag.length, alkoxyLen: _alkoxyFrag.length,
                symmetric: fIsAcyclicMonoetherGraph(atomConnectivityList,allAtomsTypeList,bondList)
                    ? fRootedCarbonSignature(_cA,_fragA,atomConnectivityList) === fRootedCarbonSignature(_cB,_fragB,atomConnectivityList)
                    : _fragA.length === _fragB.length,
                locant: oriented.indexOf(_parentAttach) + 1
            }
        }
    }

    // ── Step 8c: Ester two-part split (R-C(=O)-O-R') ────────────────────────────
    // Carbon-only graph disconnects at the single-bond O. The acid part is the
    // fragment containing the carbonyl C (always the parent); the alcohol part
    // is the fragment on the other side of the bridging O.
    // Scope v41: saturated acyclic mono-esters.
    esterInfo = null
    if (functionalGroupObj && functionalGroupObj.ester && functionalGroupObj.ester.O && functionalGroupObj.ester.O.length > 0) {
        const _esPair = functionalGroupObj.ester.O[0]
        const _esKetoneO = _esPair[0], _esEtherO = _esPair[1]
        const _esCarbonylC = (atomConnectivityList[_esKetoneO] || []).filter(function (n) { return allAtomsTypeList[n] === 'C' })[0]
        const _esONbrs = (atomConnectivityList[_esEtherO] || []).filter(function (n) { return allAtomsTypeList[n] === 'C' })
        let _esAlcoholC = null
        for (let _oi = 0; _oi < _esONbrs.length; _oi++) {
            if (_esONbrs[_oi] !== _esCarbonylC) { _esAlcoholC = _esONbrs[_oi]; break }
        }
        if (_esCarbonylC !== undefined && _esAlcoholC !== null) {
            const _bfsFragEs = function (start) {
                const seen = {}, q = [start]
                seen[start] = true
                while (q.length > 0) {
                    const _n = q.pop()
                    const _nbs = cAdj[_n] || []
                    for (let _bi = 0; _bi < _nbs.length; _bi++) {
                        if (!seen[_nbs[_bi]]) { seen[_nbs[_bi]] = true; q.push(_nbs[_bi]) }
                    }
                }
                return Object.keys(seen).map(function (x) { return parseInt(x) })
            }
            const _acidFrag = _bfsFragEs(_esCarbonylC)
            const _alcoholFrag = _bfsFragEs(_esAlcoholC)
            esterInfo = {
                oDouble: _esKetoneO, oSingle: _esEtherO,
                carbonylC: _esCarbonylC, alcoholAttachC: _esAlcoholC,
                acidFrag: _acidFrag, alcoholFrag: _alcoholFrag,
                acidLen: _acidFrag.length, alcoholLen: _alcoholFrag.length
            }
        }
    }

    // ── Step 8d: FG-aware multiple-bond-first pool (v47 stepper) ────────────────
    // Chains covering the top-priority FG anchors (fTopFgAnchorSet; halogens/
    // hydrocarbon unranked, ether recorded without requirement), then the best
    // multiple-bond tier (most C=C/C≡C → most C=C → longest; fRankChainPool).
    // Falls back to the best tier overall when nothing covers the anchors.
    // etherInfo/esterInfo above intentionally keep the legacy `oriented` pick;
    // that pick is unfiltered, so it must never be used as the displayed main
    // chain — pool[0] (Step 9) is authoritative.
    mainChainPool = fRankChainPool(candidatePaths,
        fTopFgAnchorSet(functionalGroupObj, atomConnectivityList, allAtomsTypeList),
        function (p) { return [p.length, countAnchorsInPath(p), countMultiBonds(p), countDoubleBonds(p)] },
        fOrientChainPath, atomConnectivityList, allAtomsTypeList, bondList)

    // ── Step 9: Write mainChainAtomsList (1-based JSME atom numbers) ─────────────
    // v47: adopted pool entry at the live walk index. Fresh molecule loads land
    // on pool[0] (fInitProps zeroed the index); same-molecule rebuilds (mode
    // switches, fGuessName recomputes) keep the stepped chain instead of
    // yanking it back to the winner. Convert 0-based internal C indices back
    // to 1-based JSME atom numbers, the format consumed by fGuessName
    // (indexOf, locant arithmetic). Validation warnings below flag any
    // molecule where chemistry now picks differently (data-review signal for
    // the refinement workstream).
    if (typeof mainChainPoolIdx !== "number" || mainChainPoolIdx < 0 ||
        mainChainPoolIdx > mainChainPool.length - 1) {
        mainChainPoolIdx = 0
    }
    const horizontalIdx = mainChainPool.length ? fHorizontalEquivalentIndex(mainChainPool, mainChainPool[mainChainPoolIdx].chain) : -1
    if (horizontalIdx >= 0) mainChainPoolIdx = horizontalIdx
    mainChainAtomsList = (mainChainPool.length > 0
        ? mainChainPool[mainChainPoolIdx].chain.slice()
        : oriented.map(function(c) { return c + 1 }))

    // ── Step 10: Validate against stored data ────────────────────────────────────
    fValidateMainChain()
}

// ── fValidateMainChain ────────────────────────────────────────────────────────
// Compares computed mainChainAtomsList against the hand-curated nameExamples data.
// Logs to console only — no side-effects on any global.
// Outcomes per molecule:
//   ✓  exact match (length + atoms + direction)
//   DIRECTION MISMATCH — correct atoms but wrong end chosen as C1
//   ATOM MISMATCH — wrong atoms selected
//   LENGTH MISMATCH — wrong chain length

function fValidateMainChain() {
    if (!selectedMol || typeof nameExamples === 'undefined' || !nameExamples[selectedMol]) return

    // Map display mode to the correct stored-chain key suffix
    let suffix = '_Condensed'
    if (typeof mode2D !== 'undefined') {
        if      (mode2D === 'expanded')    suffix = '_Expanded'
        else if (mode2D === 'skeletal') suffix = '_Skeletal'
    }

    const stored = nameExamples[selectedMol]['mainChain' + suffix]
    if (!stored || stored.length === 0) return  // no stored data for this mode — skip

    const calc = mainChainAtomsList

    // Check 1: chain length
    if (calc.length !== stored.length) {
        // console.warn('[fCalcMainChain] LENGTH MISMATCH  "' + selectedMol + '"' +
            // '  calc=[' + calc + ']  stored=[' + stored + ']')
        return
    }

    // Check 2: same atom set (direction-agnostic)
    const calcSet = {}, storedSet = {}
    for (let i = 0; i < calc.length;   i++) calcSet[calc[i]]     = true
    for (let i = 0; i < stored.length; i++) storedSet[stored[i]] = true
    let sameAtoms = true
    const sk = Object.keys(storedSet)
    for (let i = 0; i < sk.length; i++) { if (!calcSet[sk[i]])    { sameAtoms = false; break } }
    if (sameAtoms) {
        const ck = Object.keys(calcSet)
        for (let i = 0; i < ck.length; i++) { if (!storedSet[ck[i]]) { sameAtoms = false; break } }
    }
    if (!sameAtoms) {
        // console.warn('[fCalcMainChain] ATOM MISMATCH  "' + selectedMol + '"' +
            // '  calc=[' + calc + ']  stored=[' + stored + ']')
        return
    }

    // Check 3: exact direction match
    let sameDir = true
    for (let i = 0; i < calc.length; i++) { if (calc[i] !== stored[i]) { sameDir = false; break } }
    if (sameDir) {
        // console.log('[fCalcMainChain] \u2713  "' + selectedMol + '"  [' + calc + ']')
        return
    }

    // Check 3b: reversed direction matches stored
    const rev = calc.slice().reverse()
    let revMatch = true
    for (let i = 0; i < rev.length; i++) { if (rev[i] !== stored[i]) { revMatch = false; break } }
    if (revMatch) {
        // Only a true mismatch if the two orientations produce different locant sets.
        // e.g. but-2-ene: both ends give locant 2 → equivalent, not an error.
        function _locants(chain) {
            const locs = []
            const ancKeys = Object.keys(anchorCarbons)
            for (let ai = 0; ai < ancKeys.length; ai++) {
                const pos = chain.indexOf(parseInt(ancKeys[ai]) + 1) // chain is 1-based
                if (pos >= 0) locs.push(pos + 1)
            }
            for (let i = 0; i < chain.length - 1; i++) {
                const a = chain[i] - 1, b = chain[i + 1] - 1  // 1-based → 0-based for key
                const key = Math.min(a, b) + '_' + Math.max(a, b)
                if (ccDoubleBondKeys[key] || ccTripleBondKeys[key]) locs.push(i + 1)
            }
            locs.sort(function(a, b) { return a - b })
            return locs.join(',')
        }
        if (_locants(calc) === _locants(stored)) {
            // console.log('[fCalcMainChain] \u2713  "' + selectedMol + '"  [' + calc + ']  (equivalent direction)')
        } else {
            // console.warn('[fCalcMainChain] DIRECTION MISMATCH  "' + selectedMol + '"' +
                // '  calc=[' + calc + ']  (reversed would match)  stored=[' + stored + ']')
        }
    } else {
        // console.warn('[fCalcMainChain] ORDER MISMATCH  "' + selectedMol + '"' +
            // '  calc=[' + calc + ']  stored=[' + stored + ']')
    }
}

// ── fCalcMainChain3D ──────────────────────────────────────────────────────────
// 3D version of fCalcMainChain — operates on SDF-parsed *3D globals.
// Populates mainChainAtoms3D with 1-based SDF atom numbers, C1 → Cn.
// Called from fFetchAndParse3D() after fDetectMolType3D().
// Validation mode: result is logged to console; stored mainChain3D still drives display.

// ── fOrientChainPath3D ──────────────────────────────────────────────
// Extracted verbatim from fCalcMainChain Step 8 (v47 stepper): Rule A
// forced-C1 + Rule B lowest-locant tiers. Pure move — behavior identical.
function fOrientChainPath3D(path) {
    let oriented3D = path.slice()

    let forcedC1_3D = -1
    let forcedC1Priority3D = -1
    const termFgKeys3D = Object.keys(terminalFgCarbons3D)
    for (let ti = 0; ti < termFgKeys3D.length; ti++) {
        const tc = parseInt(termFgKeys3D[ti])
        if (oriented3D.indexOf(tc) >= 0 && terminalFgCarbons3D[tc] > forcedC1Priority3D) {
            forcedC1_3D = tc
            forcedC1Priority3D = terminalFgCarbons3D[tc]
        }
    }

    // Mirror 2D: equal top-priority terminal groups leave direction to the
    // locant tiers; complete ties preserve the supplied path in either view.
    if (forcedC1_3D >= 0 &&
        termFgKeys3D.filter(k => oriented3D.includes(Number(k)) && terminalFgCarbons3D[k] === forcedC1Priority3D).length >= 2) forcedC1_3D = -1
    if (forcedC1_3D >= 0) {
        if (oriented3D[oriented3D.length - 1] === forcedC1_3D) {
            oriented3D = oriented3D.slice().reverse()
        }
    } else {
        function getPrincipalFgLocantSet3D(path) {
            const locants = []
            const ancKeys = Object.keys(principalFgCarbons3D)
            for (let ai = 0; ai < ancKeys.length; ai++) {
                const pos = path.indexOf(parseInt(ancKeys[ai]))
                if (pos >= 0) locants.push(pos + 1)
            }
            locants.sort(function(a, b) { return a - b })
            return locants
        }
        function getMultiBondLocantSet3D(path) {
            const locants = []
            for (let i = 0; i < path.length - 1; i++) {
                const key = Math.min(path[i], path[i+1]) + '_' + Math.max(path[i], path[i+1])
                if (ccDoubleBondKeys3D[key] || ccTripleBondKeys3D[key]) locants.push(i + 1)
            }
            locants.sort(function(a, b) { return a - b })
            return locants
        }
        function getDoubleBondLocantSet3D(path) {
            const locants = []
            for (let i = 0; i < path.length - 1; i++) {
                const key = Math.min(path[i], path[i+1]) + '_' + Math.max(path[i], path[i+1])
                if (ccDoubleBondKeys3D[key]) locants.push(i + 1)
            }
            locants.sort(function(a, b) { return a - b })
            return locants
        }
        function getSubstituentLocantSet3D(path) {
            const locants = []
            const ancKeys = Object.keys(anchorCarbons3D)
            for (let ai = 0; ai < ancKeys.length; ai++) {
                const ac = parseInt(ancKeys[ai])
                if (principalFgCarbons3D[ac]) continue
                const pos = path.indexOf(ac)
                if (pos >= 0) locants.push(pos + 1)
            }
            // v49: acyclic hydrocarbon alkyl branches join the detachable-prefix tier
            if ((fIsAcyclicHydrocarbonGraph(atomConnectivityList3D, allAtomsTypeList3D) || fIsAcyclicAlcoholGraph(atomConnectivityList3D, allAtomsTypeList3D, bondList3D) || fIsAcyclicMonoetherGraph(atomConnectivityList3D, allAtomsTypeList3D, bondList3D) || fIsAcyclicAldehydeGraph(atomConnectivityList3D, allAtomsTypeList3D, bondList3D) || fIsAcyclicKetoneGraph(atomConnectivityList3D, allAtomsTypeList3D, bondList3D) || fSupportsAcyclicAcidGraph(atomConnectivityList3D, allAtomsTypeList3D, bondList3D) || fIsAcyclicSaturatedMonoesterGraph(atomConnectivityList3D, allAtomsTypeList3D, bondList3D))) {
                locants.push(...fCarbonBranchLocants(path, atomConnectivityList3D, allAtomsTypeList3D))
            }
            locants.sort(function(a, b) { return a - b })
            return locants
        }
        function lexLess3D(a, b) {
            const maxLen = Math.max(a.length, b.length)
            for (let i = 0; i < maxLen; i++) {
                const la = (i < a.length) ? a[i] : Infinity
                const lb = (i < b.length) ? b[i] : Infinity
                if (la < lb) return true
                if (lb < la) return false
            }
            return false
        }

        const rev3D = oriented3D.slice().reverse()
        const fwdFg3D = getPrincipalFgLocantSet3D(oriented3D)
        const revFg3D = getPrincipalFgLocantSet3D(rev3D)
        let useForward3D = true
        if (lexLess3D(revFg3D, fwdFg3D)) {
            useForward3D = false
        } else if (!lexLess3D(fwdFg3D, revFg3D)) {
            const fwdMb3D = getMultiBondLocantSet3D(oriented3D)
            const revMb3D = getMultiBondLocantSet3D(rev3D)
            if (lexLess3D(revMb3D, fwdMb3D)) {
                useForward3D = false
            } else if (!lexLess3D(fwdMb3D, revMb3D)) {
                // Tier 2 tied → Tier 2b: double bonds get lower locants than triple bonds
                const fwdDb3D = getDoubleBondLocantSet3D(oriented3D)
                const revDb3D = getDoubleBondLocantSet3D(rev3D)
                if (lexLess3D(revDb3D, fwdDb3D)) {
                    useForward3D = false
                } else if (!lexLess3D(fwdDb3D, revDb3D)) {
                    // Tier 2b tied → Tier 3: substituent (halogen/nitro) locants
                    const fwdSub3D = getSubstituentLocantSet3D(oriented3D)
                    const revSub3D = getSubstituentLocantSet3D(rev3D)
                    if (lexLess3D(revSub3D, fwdSub3D)) useForward3D = false
                    else if (!lexLess3D(fwdSub3D, revSub3D) &&
                        ((!Object.keys(ccDoubleBondKeys3D).length && !Object.keys(ccTripleBondKeys3D).length) ||
                        fIsAcyclicUnsaturatedAcidGraph(atomConnectivityList3D, allAtomsTypeList3D, bondList3D)) &&
                        (fIsAcyclicHydrocarbonGraph(atomConnectivityList3D, allAtomsTypeList3D) || fIsAcyclicAlcoholGraph(atomConnectivityList3D, allAtomsTypeList3D, bondList3D) || fIsAcyclicUnsaturatedAcidGraph(atomConnectivityList3D, allAtomsTypeList3D, bondList3D)) &&
                        fCompareLocantSets(
                            fCarbonBranchAlphabeticalKey(rev3D, atomConnectivityList3D, allAtomsTypeList3D),
                            fCarbonBranchAlphabeticalKey(oriented3D, atomConnectivityList3D, allAtomsTypeList3D)) < 0) useForward3D = false
                }
            }
        }
        if (!useForward3D) oriented3D = oriented3D.slice().reverse()
    }
    return oriented3D
}

function fCalcMainChain3D() {

    const atomsCount3D = allAtomsTypeList3D.length

    // ── Step 1: Carbon-only adjacency list (0-based) ─────────────────────────────
    const carbAtoms3D = []
    for (let i = 0; i < atomsCount3D; i++) {
        if (allAtomsTypeList3D[i] === 'C') carbAtoms3D.push(i)
    }

    const cAdj3D = {}
    for (let ci = 0; ci < carbAtoms3D.length; ci++) {
        const c = carbAtoms3D[ci]
        cAdj3D[c] = []
        if (Array.isArray(atomConnectivityList3D[c])) {
            for (let ni = 0; ni < atomConnectivityList3D[c].length; ni++) {
                const nb = atomConnectivityList3D[c][ni]
                if (allAtomsTypeList3D[nb] === 'C') cAdj3D[c].push(nb)
            }
        }
    }

    // ── Step 2: Trivial case — single carbon ─────────────────────────────────────
    if (carbAtoms3D.length === 1) {
        mainChainAtoms3D = [carbAtoms3D[0] + 1]
        mainChainPool3D = [{ chain: mainChainAtoms3D.slice(), len: 1, fg: null, fgCover: 0, anchors: 0, multi: 0, dbl: 0 }]
        mainChainPool3DKey = (typeof selectedMol !== "undefined" ? selectedMol : null)
        fValidateMainChain3D()
        return
    }

    // ── Step 3: Terminal carbons ──────────────────────────────────────────────────
    const terminals3D = carbAtoms3D.filter(function(c) { return cAdj3D[c].length <= 1 })
    if (terminals3D.length === 0) {
        // Cyclic C-skeleton: out of scope (engine is acyclic-only, mirrors 2D).
        // console.warn("fCalcMainChain3D: cyclic molecule, acyclic naming applied as fallback")
        mainChainAtoms3D = carbAtoms3D.map(function(c) { return c + 1 })
        mainChainPool3D = [{ chain: mainChainAtoms3D.slice(), len: mainChainAtoms3D.length, fg: null, fgCover: 0, anchors: 0, multi: 0, dbl: 0 }]
        mainChainPool3DKey = (typeof selectedMol !== "undefined" ? selectedMol : null)
        fValidateMainChain3D()
        return
    }

    // ── Step 4: DFS — enumerate all simple paths between terminal pairs ──────────
    function dfsAllPaths3D(start) {
        const result = []
        const stack = [[start, [start]]]
        while (stack.length > 0) {
            const top = stack.pop()
            const node = top[0], path = top[1]
            const unvisited = []
            const neighbours = cAdj3D[node]
            for (let k = 0; k < neighbours.length; k++) {
                if (path.indexOf(neighbours[k]) < 0) unvisited.push(neighbours[k])
            }
            if (unvisited.length === 0) {
                result.push(path)
            } else {
                for (let k = 0; k < unvisited.length; k++) {
                    stack.push([unvisited[k], path.concat([unvisited[k]])])
                }
            }
        }
        return result
    }

    const seen3D = {}
    const candidatePaths3D = []
    for (let ti = 0; ti < terminals3D.length; ti++) {
        const paths = dfsAllPaths3D(terminals3D[ti])
        for (let pi = 0; pi < paths.length; pi++) {
            const p = paths[pi]
            const last = p[p.length - 1]
            if (!terminals3D.includes(last)) continue
            const key = Math.min(p[0], last) + '_' + Math.max(p[0], last)
            if (!seen3D[key]) {
                seen3D[key] = true
                candidatePaths3D.push(p)
            }
        }
    }

    // ── Step 5: Anchor carbons from functionalGroupObj3D ─────────────────────────
    anchorCarbons3D = {}
    principalFgCarbons3D = {}
    terminalFgCarbons3D = {}

    const principalByFg3D = {}  // senior of alcohol/ketone/amine only (mirrors the 2D Step 5)
    const fgKeys3D = Object.keys(functionalGroupObj3D)
    for (let fi = 0; fi < fgKeys3D.length; fi++) {
        const fg = fgKeys3D[fi]
        if (fg === 'hydrocarbon') continue
        const fgData = functionalGroupObj3D[fg]
        const heteroKeys = Object.keys(fgData)
        for (let hi = 0; hi < heteroKeys.length; hi++) {
            const heteroAtoms = fgData[heteroKeys[hi]]
            for (let ei = 0; ei < heteroAtoms.length; ei++) {
                const entry = heteroAtoms[ei]
                let anchorC = null
                if (Array.isArray(entry)) {
                    if (Array.isArray(atomConnectivityList3D[entry[0]])) {
                        anchorC = atomConnectivityList3D[entry[0]][0]
                    }
                } else {
                    if (Array.isArray(atomConnectivityList3D[entry])) {
                        anchorC = fAnchorCarbonOf(entry, atomConnectivityList3D, allAtomsTypeList3D)
                    }
                }
                if (anchorC !== null) {
                    anchorCarbons3D[anchorC] = true
                    if (fg === 'ether' && multiBondListCC3D.length) {
                        for (const neighbor of atomConnectivityList3D[entry]) {
                            if (allAtomsTypeList3D[neighbor] === 'C') anchorCarbons3D[neighbor] = true
                        }
                    }
                    if (fg === 'carboxylicAcid') {
                        terminalFgCarbons3D[anchorC] = 4
                    } else if (fg === 'ester') {
                        terminalFgCarbons3D[anchorC] = 3
                        if (Array.isArray(entry) && entry.length > 1 && Array.isArray(atomConnectivityList3D[entry[1]])) {
                            const _oNbrs = atomConnectivityList3D[entry[1]]
                            for (let _oi = 0; _oi < _oNbrs.length; _oi++) {
                                if (_oNbrs[_oi] !== anchorC && allAtomsTypeList3D[_oNbrs[_oi]] === 'C') {
                                    anchorCarbons3D[_oNbrs[_oi]] = true
                                }
                            }
                        }
                    } else if (fg === 'cyanide') {
                        terminalFgCarbons3D[anchorC] = 2
                    } else if (fg === 'aldehyde') {
                        terminalFgCarbons3D[anchorC] = 1
                    } else if (fg === 'alcohol' || fg === 'ketone' || fg === 'amine') {
                        if (!principalByFg3D[fg]) principalByFg3D[fg] = []
                        principalByFg3D[fg].push(anchorC)
                    }
                }
            }
        }
    }
    for (let gi = 0; gi < gFunctionalGroupsOrder.length; gi++) {
        const seniorCs3D = principalByFg3D[gFunctionalGroupsOrder[gi]]
        if (seniorCs3D) {
            for (let ci = 0; ci < seniorCs3D.length; ci++) principalFgCarbons3D[seniorCs3D[ci]] = true
            break
        }
    }

    // ── Step 6: CC multi-bond lookup sets ────────────────────────────────────────
    ccDoubleBondKeys3D = {}
    ccTripleBondKeys3D = {}
    for (let bi = 0; bi < multiBondsObj3D.CCd.length; bi++) {
        const bIdx = multiBondsObj3D.CCd[bi]
        const a1 = bondList3D[bIdx - 1][0] - 1
        const a2 = bondList3D[bIdx - 1][1] - 1
        ccDoubleBondKeys3D[Math.min(a1, a2) + '_' + Math.max(a1, a2)] = true
    }
    for (let bi = 0; bi < multiBondsObj3D.CCt.length; bi++) {
        const bIdx = multiBondsObj3D.CCt[bi]
        const a1 = bondList3D[bIdx - 1][0] - 1
        const a2 = bondList3D[bIdx - 1][1] - 1
        ccTripleBondKeys3D[Math.min(a1, a2) + '_' + Math.max(a1, a2)] = true
    }

    function countDoubleBonds3D(path) {
        let n = 0
        for (let i = 0; i < path.length - 1; i++) {
            if (ccDoubleBondKeys3D[Math.min(path[i], path[i+1]) + '_' + Math.max(path[i], path[i+1])]) n++
        }
        return n
    }
    function countMultiBonds3D(path) {
        let n = 0
        for (let i = 0; i < path.length - 1; i++) {
            const key = Math.min(path[i], path[i+1]) + '_' + Math.max(path[i], path[i+1])
            if (ccDoubleBondKeys3D[key] || ccTripleBondKeys3D[key]) n++
        }
        return n
    }
    function countAnchorsInPath3D(path) {
        let n = 0
        for (let i = 0; i < path.length; i++) { if (anchorCarbons3D[path[i]]) n++ }
        return n
    }

    // For saturated monoethers, keep the larger carbon component and an
    // O-bearing parent path. The alkoxy attachment must have a parent locant.
    if (fIsAcyclicMonoetherGraph(atomConnectivityList3D, allAtomsTypeList3D, bondList3D)) {
        const sizes = candidatePaths3D.map(p => fCarbonFragment(p[0],atomConnectivityList3D,allAtomsTypeList3D).length)
        const largest = Math.max(...sizes)
        const o = allAtomsTypeList3D.indexOf('O'), attached = (atomConnectivityList3D[o] || []).filter(c=>allAtomsTypeList3D[c]==='C')
        for (let i=candidatePaths3D.length-1;i>=0;i--)
            if (sizes[i] !== largest || !attached.some(c=>candidatePaths3D[i].includes(c))) candidatePaths3D.splice(i,1)
    }

    // ── Step 7: Score candidates (same priority as 2D) ───────────────────────────
    //   multi-bonds → double bonds → length → FG anchors
    let bestPath3D = null
    let bestLen3D = -1, bestAnchors3D = -1, bestMulti3D = -1, bestDouble3D = -1

    for (let ci = 0; ci < candidatePaths3D.length; ci++) {
        const p       = candidatePaths3D[ci]
        const pLen    = p.length
        const pAnch   = countAnchorsInPath3D(p)
        const pMulti  = countMultiBonds3D(p)
        const pDouble = countDoubleBonds3D(p)

        const isBetter = (
            pMulti > bestMulti3D ||
            (pMulti === bestMulti3D && pDouble > bestDouble3D) ||
            (pMulti === bestMulti3D && pDouble === bestDouble3D && pLen > bestLen3D) ||
            (pMulti === bestMulti3D && pDouble === bestDouble3D && pLen === bestLen3D && pAnch > bestAnchors3D)
        )
        if (isBetter) {
            bestPath3D = p; bestLen3D = pLen; bestAnchors3D = pAnch; bestMulti3D = pMulti; bestDouble3D = pDouble
        }
    }

    if (!bestPath3D) {
        mainChainAtoms3D = carbAtoms3D.map(function(c) { return c + 1 })
        mainChainPool3D = [{ chain: mainChainAtoms3D.slice(), len: mainChainAtoms3D.length, fg: null, fgCover: 0, anchors: 0, multi: 0, dbl: 0 }]
        mainChainPool3DKey = (typeof selectedMol !== "undefined" ? selectedMol : null)
        fValidateMainChain3D()
        return
    }

    // ── Step 8: Orient the path ───────────────────────────────────────────────────
    // (Rule A / Rule B tiers live in fOrientChainPath3D; shared with the pool builder.)
    let oriented3D = fOrientChainPath3D(bestPath3D)

    // ── Step 8d: FG-aware multiple-bond-first pool (v47 stepper, 3D mirror) ──────
    // Same filter/rank contract as 2D Step 8d, on 3D globals. Rank-parallel
    // stepping walks the same index on both sides (independent numbering).
    mainChainPool3D = fRankChainPool(candidatePaths3D,
        fTopFgAnchorSet(functionalGroupObj3D, atomConnectivityList3D, allAtomsTypeList3D),
        function (p) { return [p.length, countAnchorsInPath3D(p), countMultiBonds3D(p), countDoubleBonds3D(p)] },
        fOrientChainPath3D, atomConnectivityList3D, allAtomsTypeList3D, bondList3D)
    mainChainPool3DKey = (typeof selectedMol !== "undefined" ? selectedMol : null)

    // ── Step 9: Write mainChainAtoms3D (1-based SDF atom numbers) ────────────────
    // v47: adopted pool entry at the live walk index (rank-parallel with 2D).
    // Clamped locally without touching the shared index (2D owns it); same
    // molecule implies same pool length, so this only bites pathologically.
    var _ni3 = (typeof mainChainPoolIdx === "number") ? mainChainPoolIdx : 0
    if (_ni3 < 0 || _ni3 > mainChainPool3D.length - 1) _ni3 = 0
    mainChainAtoms3D = (mainChainPool3D.length > 0
        ? mainChainPool3D[_ni3].chain.slice()
        : oriented3D.map(function(c) { return c + 1 }))

    fMatchNumberedMainChain3D()
    // ── Step 10: Validate against stored data ────────────────────────────────────
    fValidateMainChain3D()
}

// ── fValidateMainChain3D ──────────────────────────────────────────────────────
// Compares computed mainChainAtoms3D against nameExamples[mol].mainChain3D.
// Logs to console only — no side-effects on any global.

function fValidateMainChain3D() {
    if (!selectedMol || typeof nameExamples === 'undefined' || !nameExamples[selectedMol]) return

    const stored3D = nameExamples[selectedMol].mainChain3D
    if (!stored3D || stored3D.length === 0) return

    const calc3D = mainChainAtoms3D

    if (calc3D.length !== stored3D.length) {
        // console.warn('[fCalcMainChain3D] LENGTH MISMATCH  "' + selectedMol + '"' +
            // '  calc=[' + calc3D + ']  stored=[' + stored3D + ']')
        return
    }

    const calcSet3D = {}, storedSet3D = {}
    for (let i = 0; i < calc3D.length;   i++) calcSet3D[calc3D[i]]     = true
    for (let i = 0; i < stored3D.length; i++) storedSet3D[stored3D[i]] = true
    let sameAtoms3D = true
    const sk3D = Object.keys(storedSet3D)
    for (let i = 0; i < sk3D.length; i++) { if (!calcSet3D[sk3D[i]])    { sameAtoms3D = false; break } }
    if (sameAtoms3D) {
        const ck3D = Object.keys(calcSet3D)
        for (let i = 0; i < ck3D.length; i++) { if (!storedSet3D[ck3D[i]]) { sameAtoms3D = false; break } }
    }
    if (!sameAtoms3D) {
        // console.warn('[fCalcMainChain3D] ATOM MISMATCH  "' + selectedMol + '"' +
            // '  calc=[' + calc3D + ']  stored=[' + stored3D + ']')
        return
    }

    let sameDir3D = true
    for (let i = 0; i < calc3D.length; i++) { if (calc3D[i] !== stored3D[i]) { sameDir3D = false; break } }
    if (sameDir3D) {
        // console.log('[fCalcMainChain3D] \u2713  "' + selectedMol + '"  [' + calc3D + ']')
        return
    }

    const rev3D = calc3D.slice().reverse()
    let revMatch3D = true
    for (let i = 0; i < rev3D.length; i++) { if (rev3D[i] !== stored3D[i]) { revMatch3D = false; break } }
    if (revMatch3D) {
        function _locants3D(chain) {
            const locs = []
            const ancKeys = Object.keys(anchorCarbons3D)
            for (let ai = 0; ai < ancKeys.length; ai++) {
                const pos = chain.indexOf(parseInt(ancKeys[ai]) + 1)  // chain is 1-based
                if (pos >= 0) locs.push(pos + 1)
            }
            for (let i = 0; i < chain.length - 1; i++) {
                const a = chain[i] - 1, b = chain[i + 1] - 1
                const key = Math.min(a, b) + '_' + Math.max(a, b)
                if (ccDoubleBondKeys3D[key] || ccTripleBondKeys3D[key]) locs.push(i + 1)
            }
            locs.sort(function(a, b) { return a - b })
            return locs.join(',')
        }
        if (_locants3D(calc3D) === _locants3D(stored3D)) {
            // console.log('[fCalcMainChain3D] \u2713  "' + selectedMol + '"  [' + calc3D + ']  (equivalent direction)')
        } else {
            // console.warn('[fCalcMainChain3D] DIRECTION MISMATCH  "' + selectedMol + '"' +
                // '  calc=[' + calc3D + ']  (reversed would match)  stored=[' + stored3D + ']')
        }
    } else {
        // console.warn('[fCalcMainChain3D] ORDER MISMATCH  "' + selectedMol + '"' +
            // '  calc=[' + calc3D + ']  stored=[' + stored3D + ']')
    }
}

// ── Main-chain pool builders (v47 stepper) ─────────────────────────────────────
// Top-priority ranked FG present (gFunctionalGroupsOrder rank). Hydrocarbon,
// halogen are unranked → {fg: null}. Ether is ranked-out by design (its O
// bridges two disconnected C-fragments, so no single chain can cover it) →
// {fg: 'ether', anchors: []}: pool falls back to the longest tier. Anchor
// extraction mirrors Step 5 neighbor logic (single hetero → first C neighbor,
// explicit-H safe; paired O,O acid/ester → carbonyl-side C).
function fTopFgAnchorSet(fgObj, connList, typeList) {
    var top = null, ri
    if (fgObj) {
        for (ri = 0; ri < gFunctionalGroupsOrder.length; ri++) {
            var fk = gFunctionalGroupsOrder[ri]
            if (fgObj.hasOwnProperty(fk) && fgObj[fk] && Object.keys(fgObj[fk]).length > 0) { top = fk; break }
        }
    }
    if (!top) return { fg: null, anchors: [] }
    // Ether O bridges two disconnected C-fragments, so no single chain can
    // cover an ether anchor pair — record the FG for the reason line but
    // require nothing (pool falls back to the longest tier = legacy pick,
    // i.e. the parent fragment).
    if (top === 'ether') return { fg: 'ether', anchors: [] }
    var seen = {}, found = []
    var data = fgObj[top], hks = Object.keys(data), hi, ei
    function _takeC(nbs) {
        for (var k = 0; k < nbs.length; k++) {
            if (typeList[nbs[k]] === 'C' && !seen.hasOwnProperty(nbs[k])) {
                seen[nbs[k]] = true
                found.push(nbs[k])
                return
            }
        }
    }
    for (hi = 0; hi < hks.length; hi++) {
        var entries = data[hks[hi]]
        for (ei = 0; ei < entries.length; ei++) {
            var entry = entries[ei]
            if (Array.isArray(entry)) {
                if (Array.isArray(connList[entry[0]])) _takeC(connList[entry[0]])
            } else {
                if (Array.isArray(connList[entry])) _takeC(connList[entry])
            }
        }
    }
    return { fg: top, anchors: found }
}

// Rank terminal-to-terminal paths into the stepper pool: keep only chains
// covering all required anchors (when any), then keep the best multiple-bond
// tier (most C=C/C≡C → most C=C → longest chain), sorted by the same priority
// with FG anchors as the final tiebreak. All chains tied on the tier stay in
// the pool so the stepper can still explore equivalent alternatives. For
// acyclic alkanes (v49) the final tier also checks branch count/locants. Each
// entry is oriented via orientFn and stored 1-based. Empty input → empty pool.
function fRankChainPool(paths, req, scoreFn, orientFn, connList, typeList, bonds) {
    var i, a
    var inScope = paths, usedFilter = false
    if (req.anchors.length > 0) {
        var hit = []
        for (i = 0; i < paths.length; i++) {
            var covers = true
            for (a = 0; a < req.anchors.length; a++) {
                if (paths[i].indexOf(req.anchors[a]) < 0) { covers = false; break }
            }
            if (covers) hit.push(paths[i])
        }
        if (hit.length > 0) { inScope = hit; usedFilter = true }
    }
    var scored = []
    for (i = 0; i < inScope.length; i++) {
        var s = scoreFn(inScope[i])
        scored.push({ p: inScope[i], i: i, len: s[0], an: s[1], mu: s[2], db: s[3] })
    }
    if (scored.length === 0) return []

    // Best tier: multiple bonds first, then double bonds, then chain length.
    var bestMu = -1, bestDb = -1, bestLen = -1
    for (i = 0; i < scored.length; i++) {
        if (scored[i].mu > bestMu) bestMu = scored[i].mu
    }
    for (i = 0; i < scored.length; i++) {
        if (scored[i].mu === bestMu && scored[i].db > bestDb) bestDb = scored[i].db
    }
    for (i = 0; i < scored.length; i++) {
        if (scored[i].mu === bestMu && scored[i].db === bestDb && scored[i].len > bestLen) {
            bestLen = scored[i].len
        }
    }
    var top = []
    for (i = 0; i < scored.length; i++) {
        if (scored[i].mu === bestMu && scored[i].db === bestDb && scored[i].len === bestLen) {
            top.push(scored[i])
        }
    }
    scored = top

    // v49: saturated acyclic hydrocarbons — among equally long eligible parents,
    // maximize the number of carbon branches, then minimize their oriented
    // locants. Retain every graph-equivalent winner. Multiple-bond and FG
    // parent-pool ranking deliberately keeps its existing priorities.
    const alcohol = fIsAcyclicAlcoholGraph(connList, typeList, bonds)
    const ketone = fIsAcyclicKetoneGraph(connList, typeList, bonds)
    if (alcohol || ketone) {
        const oxygens = typeList.map((t, i) => t === 'O' ? i : -1).filter(i => i >= 0)
        const key = c => oxygens.map(o => orientFn(c.p).indexOf(connList[o][0]) + 1).sort((a,b) => a-b)
        let best = key(scored[0])
        for (const c of scored) if (fCompareLocantSets(key(c), best) < 0) best = key(c)
        scored = scored.filter(c => fCompareLocantSets(key(c), best) === 0)
        // Multiple-bond locants precede branch locants when OH positions tie.
        for (const order of [0, 2]) {
            const multiKey = c => {
                const path = orientFn(c.p), out = []
                for (let i = 0; i < path.length-1; i++) {
                    const bond = bonds.find(b => (b[0]-1 === path[i] && b[1]-1 === path[i+1]) || (b[1]-1 === path[i] && b[0]-1 === path[i+1]))
                    if (bond && (order ? bond[2] === order : bond[2] > 1)) out.push(i+1)
                }
                return out.sort((a,b) => a-b)
            }
            let bestMulti = multiKey(scored[0])
            for (const c of scored) if (fCompareLocantSets(multiKey(c), bestMulti) < 0) bestMulti = multiKey(c)
            scored = scored.filter(c => fCompareLocantSets(multiKey(c), bestMulti) === 0)
        }
    }
    if ((bestMu === 0 && fIsAcyclicHydrocarbonGraph(connList, typeList)) || alcohol || fIsAcyclicAldehydeGraph(connList, typeList, bonds) || fIsAcyclicKetoneGraph(connList, typeList, bonds) || fSupportsAcyclicAcidGraph(connList, typeList, bonds) || fIsAcyclicSaturatedMonoesterGraph(connList, typeList, bonds)) {
        let bestBranches = -1
        for (const candidate of scored) {
            candidate.branchCount = fCarbonBranchLocants(candidate.p, connList, typeList).length
            bestBranches = Math.max(bestBranches, candidate.branchCount)
        }
        scored = scored.filter(function (c) { return c.branchCount === bestBranches })
        if (bestBranches > 0) {
            let bestLocants = null
            for (const candidate of scored) {
                candidate.branchLocants = fCarbonBranchLocants(orientFn(candidate.p), connList, typeList)
                if (bestLocants === null || fCompareLocantSets(candidate.branchLocants, bestLocants) < 0) {
                    bestLocants = candidate.branchLocants
                }
            }
            scored = scored.filter(function (c) { return fCompareLocantSets(c.branchLocants, bestLocants) === 0 })
            let bestAlpha = null
            for (const candidate of scored) {
                candidate.branchAlpha = fCarbonBranchAlphabeticalKey(orientFn(candidate.p), connList, typeList)
                if (bestAlpha === null || fCompareLocantSets(candidate.branchAlpha, bestAlpha) < 0) bestAlpha = candidate.branchAlpha
            }
            scored = scored.filter(c => fCompareLocantSets(c.branchAlpha, bestAlpha) === 0)
        }
    }

    scored.sort(function (x, y) {
        if (y.mu !== x.mu) return y.mu - x.mu
        if (y.db !== x.db) return y.db - x.db
        if (y.len !== x.len) return y.len - x.len
        if (y.an !== x.an) return y.an - x.an
        return x.i - y.i
    })
    var pool = []
    for (i = 0; i < scored.length; i++) {
        var o = orientFn(scored[i].p)
        pool.push({
            chain: o.map(function (c) { return c + 1 }),
            len: scored[i].len,
            fg: req.fg,
            fgCover: usedFilter ? req.anchors.length : 0,
            anchors: scored[i].an, multi: scored[i].mu, dbl: scored[i].db
        })
    }
    return pool
}

// ── fGetHydrocarbonSubstituentInfo ─────────────────────────────────────────
// Detects carbon branches attached to the selected main chain and returns
// their locant and alkyl-name metadata for simple branched hydrocarbons.

// ── Branched-alkyl (iso-/sec-) naming ────────────────────────────────────────
// Rooted C3/C4 carbon-tree degrees distinguish iso-, sec- and tert- groups.
// Common alkyl names include all three C4 shapes; systematic alkoxy retains
// only the established isopropoxy and the permitted tert-butoxy prefix.
// Other shapes return null for the existing caller fallback.
function fAlkylGroupName(len, attachC, kind, fragment, connList, typeList, bonds) {
    // The longer names are valid only for a saturated carbon path attached
    // at an endpoint. Carbon count alone cannot identify an alkyl group.
    const unavailable = "[μη υποστηριζόμενη ομάδα]"
    if (attachC == null || !fragment) return len >= 9 ? unavailable : null
    connList = connList || atomConnectivityList; typeList = typeList || allAtomsTypeList
    const inside = new Set(fragment)
    if (len >= 9) {
        if (len > 20 || inside.size !== len || !inside.has(attachC) ||
            [...inside].some(i => typeList[i] !== 'C')) return unavailable
        if (!bonds) {
            if (connList === atomConnectivityList && typeList === allAtomsTypeList) bonds = bondList
            else if (connList === atomConnectivityList3D && typeList === allAtomsTypeList3D) bonds = bondList3D
        }
        if (!Array.isArray(bonds)) return unavailable
        const internal = bonds.filter(b => inside.has(b[0] - 1) && inside.has(b[1] - 1))
        if (internal.length !== len - 1 || internal.some(b => b[2] !== 1)) return unavailable
        const degree = i => (connList[i] || []).filter(n => inside.has(n)).length
        if (degree(attachC) !== 1 || [...inside].filter(i => degree(i) === 1).length !== 2 ||
            [...inside].some(i => degree(i) < 1 || degree(i) > 2)) return unavailable
        const seen = new Set([attachC]), stack = [attachC]
        while (stack.length) for (const n of connList[stack.pop()] || []) {
            if (inside.has(n) && !seen.has(n)) { seen.add(n); stack.push(n) }
        }
        if (seen.size !== len) return unavailable
        if (kind === 'alkoxy') return alkoxyNames[len] || unavailable
        return kind === 'substituent' ? (alkylSubstituentNames[len] || unavailable) : unavailable
    }
    if (![3,4].includes(len)) return null
    if (inside.size !== len || [...inside].some(i => typeList[i] !== 'C')) return null
    const degree = i => (connList[i] || []).filter(n => inside.has(n)).length
    const d = degree(attachC), degrees = [...inside].map(degree).sort().join(',')
    let names = null
    if (len === 3 && degrees === '1,1,2' && d === 2)
        names = {substituent:'ισοπροπυλο',alkoxy:'ισοπροποξυ'}
    if (len === 4 && degrees === '1,1,2,2' && d === 2)
        names = {substituent:'sec-βουτυλο'}
    if (len === 4 && degrees === '1,1,1,3')
        names = d === 3 ? {substituent:'tert-βουτυλο',alkoxy:'tert-βουτοξυ'} : {substituent:'ισοβουτυλο'}
    return names && names[kind] || null
}
// Graph-local descriptors work with independently numbered 2D/3D graphs.
// Main-chain and explicit H atoms never enter a carbon branch fragment.
function fDescribeCarbonBranches(path, connList, typeList) {
    const main = new Set(path), branches = []
    for (let pos = 0; pos < path.length; pos++) {
        for (const attach of (connList[path[pos]] || [])) {
            if (typeList[attach] !== "C" || main.has(attach)) continue
            const side = new Set([attach]), stack = [attach]
            while (stack.length) {
                for (const n of (connList[stack.pop()] || [])) {
                    if (typeList[n] !== "C" || main.has(n) || side.has(n)) continue
                    side.add(n); stack.push(n)
                }
            }
            // Rooted carbon-tree identity distinguishes equal-sized n-/iso groups.
            function rooted(node, seen) {
                const nextSeen = new Set(seen); nextSeen.add(node)
                return "C(" + (connList[node] || [])
                    .filter(n => side.has(n) && !nextSeen.has(n))
                    .map(n => rooted(n, nextSeen)).sort().join("") + ")"
            }
            branches.push({
                locant: pos + 1, length: side.size, attach: attach,
                atoms: Array.from(side), signature: rooted(attach, new Set()),
                name: fAlkylGroupName(side.size, attach, "substituent", side, connList, typeList)
                    || alkylSubstituentNames[side.size] || "αλκυλο"
            })
        }
    }
    return branches
}
function fGetHydrocarbonSubstituentInfo() {
    if (!Array.isArray(mainChainAtomsList)) return []
    return fDescribeCarbonBranches(mainChainAtomsList.map(n => n - 1), atomConnectivityList, allAtomsTypeList)
}

// ── Fail-closed main-chain locants (v54.23) ─────────────────────────────────
// indexOf()+1 yields 0 for off-main-chain atoms (the 0,0-dichloro bug). All
// naming-output sites must route through here and decline on null — a wrong
// locant is worse than no name (oracle-validated engine contract).
function fMainChainLocant(atomNo1b) {
    try {
        if (!Array.isArray(mainChainAtomsList)) return null
        const p = mainChainAtomsList.indexOf(atomNo1b)
        return p >= 0 ? p + 1 : null
    } catch (eL) { return null }
}
function fDeclineNaming(reason) {
    throw new Error("[NOM-DECLINE] " + (reason || "unsupported structure"))
}

// ── Decorated (hetero-substituted alkyl) branches, v1 (v54.23) ─────────────
// Single-hetero saturated acyclic branches only: exactly one F/Cl/Br/I or
// nitro-N (N with >=1 O neighbour and exactly one C neighbour) on an
// otherwise carbon-only branch; every C-C/C-hetero/main-attach bond single;
// side graph a tree. Anything else (multi-hetero, unsaturated, non-halo/
// nitro hetero, ambiguous longest base path) returns null for that branch —
// left unclaimed so the fail-closed locant guards decline downstream.
// School Greek forms (P3 blessing pending before UI exposure is claimed):
// base = longest carbon path from the attach atom (attach = position 1);
// L==1: heteroPrefix+base (χλωρομεθυλο); L>1: pos-heteroPrefix+base
// (2-χλωροαιθυλο). Multiplied groups take parens iff the name carries a
// locant digit (διχλωρομεθυλο vs δι(2-χλωροαιθυλο), P-16.3.4(a) analogue).
function fIsNitroNitrogen(idx, typeList, connList) {
    try {
        if (!typeList || typeList[idx] !== "N" || !Array.isArray(connList[idx])) return false
        const nbs = connList[idx]
        let cCount = 0, oCount = 0
        for (let i = 0; i < nbs.length; i++) {
            const t = typeList[nbs[i]]
            if (t === "C") cCount++
            else if (t === "O") oCount++
        }
        // nitro = exactly one C and two O (nitroso / N-oxide / nitrate esters excluded)
        return oCount === 2 && cCount === 1 && nbs.length === 3
    } catch (eN) { return false }
}
// A hetero group attaches to the parent chain through carbon. A nitro N also
// lists its O neighbours (in bond order), so [0] may be an O: take the first C.
function fAnchorCarbonOf(idx, connList, typeList) {
    const nbs = Array.isArray(connList[idx]) ? connList[idx] : []
    for (let i = 0; i < nbs.length; i++) if (typeList[nbs[i]] === "C") return nbs[i]
    return nbs.length ? nbs[0] : null
}
function fBondOrder1b(a1b, b1b) {
    try {
        if (!Array.isArray(bondList)) return null
        for (let i = 0; i < bondList.length; i++) {
            const b = bondList[i]
            if (!Array.isArray(b)) continue
            if ((b[0] === a1b && b[1] === b1b) || (b[0] === b1b && b[1] === a1b)) return b[2]
        }
        return null
    } catch (eB) { return null }
}
function fDescribeDecoratedBranches(path, connList, typeList) {
    try {
        if (!Array.isArray(path) || !path.length) return []
        const main = new Set(path), out = []
        for (let pos = 0; pos < path.length; pos++) {
            for (const attach of (connList[path[pos]] || [])) {
                if (typeList[attach] !== "C" || main.has(attach)) continue
                // carbon-only side fragment (same walk as fDescribeCarbonBranches)
                const side = new Set([attach]), stack = [attach]
                while (stack.length) {
                    for (const n of (connList[stack.pop()] || [])) {
                        if (typeList[n] !== "C" || main.has(n) || side.has(n)) continue
                        side.add(n); stack.push(n)
                    }
                }
                const dec = fNameDecoratedBranch(path[pos], attach, side, main, connList, typeList)
                if (dec) {
                    dec.locant = pos + 1
                    out.push(dec)
                }
            }
        }
        return out
    } catch (eD) { return [] }
}
function fNameDecoratedBranch(mainAtom0b, attach0b, side, main, connList, typeList) {
    try {
        // hetero attachments on the side fragment
        const hets = []
        for (const s of side) {
            for (const nn of (connList[s] || [])) {
                if (main.has(nn) || side.has(nn)) continue
                const t = typeList[nn]
                if (t === "H" || t === "" || t == null) continue
                hets.push({ el: t, idx: nn, onSide: s })
            }
        }
        if (hets.length !== 1) return null
        const h = hets[0]
        let heteroPrefix = null
        if (Object.prototype.hasOwnProperty.call(nameMainCompObj3.halogen.substitute, h.el)) {
            heteroPrefix = nameMainCompObj3.halogen.substitute[h.el]
        } else if (h.el === "N" && fIsNitroNitrogen(h.idx, typeList, connList)) {
            heteroPrefix = nameMainCompObj3.nitro.substitute
        } else return null
        // single bonds everywhere: main-attach, side C-C, side-hetero
        if (fBondOrder1b(mainAtom0b + 1, attach0b + 1) !== 1 && typeof bondList !== "undefined" && bondList.length) {
            // bondList may be absent in unit contexts; only enforce when known
            const _o = fBondOrder1b(mainAtom0b + 1, attach0b + 1)
            if (_o !== null && _o !== 1) return null
        }
        if (fBondOrder1b(h.onSide + 1, h.idx + 1) !== 1) {
            const _ho = fBondOrder1b(h.onSide + 1, h.idx + 1)
            if (_ho !== null && _ho !== 1) return null
        }
        const sideArr = Array.from(side)
        let internal = 0
        for (const s of sideArr) {
            for (const nn of (connList[s] || [])) {
                if (side.has(nn) && nn > s) {
                    const _o = fBondOrder1b(s + 1, nn + 1)
                    if (_o !== null && _o !== 1) return null
                    internal++
                }
            }
        }
        if (internal !== sideArr.length - 1) return null // cyclic or bridged
        // longest carbon path(s) from the attach atom
        const paths = fLongestPathsFrom(attach0b, side, connList)
        if (!paths.length) return null
        const L = paths[0].length
        // The v1 name describes one rooted path only. A fork would leave
        // side carbons unnamed; leave it unclaimed so naming declines.
        if (L !== side.size || L > 8 || !alkylSubstituentNames[L]) return null
        // hetero must sit on every longest path at the same distance
        let heteroDist = -1
        for (const p of paths) {
            if (p.length !== L) return null
            const di = p.indexOf(h.onSide)
            if (di < 0) return null
            if (heteroDist < 0) heteroDist = di
            else if (heteroDist !== di) return null
        }
        const base = alkylSubstituentNames[L]
        let name
        if (L === 1) name = heteroPrefix + base
        else name = (heteroDist + 1) + "-" + heteroPrefix + base
        return { name: name, hetero: h.el, heteroIdx: h.idx, length: L, atoms: sideArr, attach: attach0b }
    } catch (eN2) { return null }
}
function fLongestPathsFrom(start, side, connList) {
    const best = []
    let bestLen = 0
    function dfs(node, visited, path) {
        if (path.length > bestLen) { bestLen = path.length; best.length = 0; best.push(path.slice()) }
        else if (path.length === bestLen) best.push(path.slice())
        for (const n of (connList[node] || [])) {
            if (!side.has(n) || visited.has(n)) continue
            visited.add(n); path.push(n)
            dfs(n, visited, path)
            path.pop(); visited.delete(n)
        }
    }
    dfs(start, new Set([start]), [start])
    return best
}
function fGetDecoratedBranchInfo() {
    try {
        if (!Array.isArray(mainChainAtomsList)) return []
        return fDescribeDecoratedBranches(mainChainAtomsList.map(n => n - 1), atomConnectivityList, allAtomsTypeList)
    } catch (eG) { return [] }
}

function fCarbonBranchAlphabeticalKey(path, connList, typeList) {
    return fDescribeCarbonBranches(path, connList, typeList)
        .sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : a.locant - b.locant)
        .map(b => b.locant)
}

// Molecular numbering signature, independent of atom indices and pool order.
function fCarbonChainSignature(chain, connList, typeList) {
    const path = chain.map(n => n - 1)
    return JSON.stringify([path.length, fDescribeCarbonBranches(path, connList, typeList)
        .map(b => [b.locant, b.signature]).sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0))])
}

// Ordered heavy-atom tree identity, including bond orders and every side group.
// Equal signatures mean identical chemistry at every numbered parent position.
// Explicit H numbering and drawing coordinates do not enter chemical identity.
// Decline cyclic/bridged side graphs instead of guessing their equivalence.
function fNumberedChainSignature(chain, types, bonds) {
    if (!Array.isArray(chain) || !chain.length) return null
    const adj = types.map(() => [])
    for (const [a, b, order] of bonds) {
        if (/^\[?H\]?$/.test(types[a - 1]) || /^\[?H\]?$/.test(types[b - 1])) continue
        adj[a - 1].push([b - 1, order]); adj[b - 1].push([a - 1, order])
    }
    const path = chain.map(n => n - 1), parent = new Set(path), seen = new Set(path)
    let valid = parent.size === path.length
    function side(atom, from) {
        if (seen.has(atom)) { valid = false; return '' }
        seen.add(atom)
        const children = adj[atom].filter(e => e[0] !== from)
            .map(([n, order]) => order + ':' + side(n, atom)).sort()
        return types[atom] + '(' + children.join(',') + ')'
    }
    const result = path.map((atom, i) => {
        if (!adj[atom]) { valid = false; return null }
        const next = i + 1 < path.length ? adj[atom].find(e => e[0] === path[i + 1]) : null
        if (i + 1 < path.length && !next) valid = false
        for (const [n] of adj[atom]) {
            if (parent.has(n) && n !== path[i - 1] && n !== path[i + 1]) valid = false
        }
        return [types[atom], next ? next[1] : 0,
            adj[atom].filter(e => !parent.has(e[0]))
                .map(([n, order]) => order + ':' + side(n, atom)).sort()]
    })
    return valid ? JSON.stringify(result) : null
}

// Prefer the flattest left-to-right progressing drawing only within an exact
// numbered-chemistry equivalence class. Keep pool order and chemical direction.
function fHorizontalEquivalentIndex(pool, reference) {
    if (!pool.length || !Array.isArray(reference)) return -1
    const signature = fNumberedChainSignature(reference, allAtomsTypeList, bondList)
    if (signature === null) return -1
    let lines, countsLine
    try {
        const text = typeof jsmeNomeclatureApplet.molFile === 'function'
            ? jsmeNomeclatureApplet.molFile()
            : (typeof window !== 'undefined' && window.MOL2D && window.MOL2D[selectedMol]
                ? window.MOL2D[selectedMol][mode2D] : null)
        if (!text) return -1
        lines = text.split(/\r?\n/)
        countsLine = fMolCountsLine(lines)
        if (countsLine < 0 || Number(lines[countsLine].slice(0, 3)) !== allAtomsTypeList.length) return -1
    } catch (e) { return -1 }
    const coords = lines.slice(countsLine + 1, countsLine + 1 + allAtomsTypeList.length).map(line =>
        [Number(line.slice(0, 10)), Number(line.slice(10, 20))])
    function score(chain) {
        let vertical = 0, travel = 0, length = 0
        for (let i = 1; i < chain.length; i++) {
            const a = coords[chain[i - 1] - 1], b = coords[chain[i] - 1]
            const dx = b[0] - a[0], dy = b[1] - a[1]
            vertical += Math.abs(dy); travel += Math.abs(dx); length += Math.hypot(dx, dy)
        }
        const span = Math.abs(coords[chain[chain.length - 1] - 1][0] - coords[chain[0] - 1][0])
        return length > 0 ? (vertical + travel - span) / length : Infinity
    }
    let best = pool.findIndex(p => p.chain.length === reference.length &&
        p.chain.every((n, i) => n === reference[i]))
    let bestScore = score(reference)
    for (let i = 0; i < pool.length; i++) {
        if (fNumberedChainSignature(pool[i].chain, allAtomsTypeList, bondList) !== signature) continue
        const value = score(pool[i].chain)
        if (Number.isFinite(value) && value < bestScore - 1e-8) { best = i; bestScore = value }
    }
    return best
}

// Independently numbered 3D atoms must match chemistry, not a 2D pool ordinal.
function fMatchNumberedMainChain3D() {
    if (mainChainPool3DKey !== selectedMol || !mainChainPool3D.length) return
    // Atom-map first: exact correspondence, symmetry-safe and consistent
    // with what the stepper will show for the same 2D chain.
    try {
        if (typeof fTranslateChain2D3D === "function") {
            var _m3 = fTranslateChain2D3D(mainChainAtomsList)
            if (_m3) { mainChainAtoms3D = _m3.slice(); return }
        }
    } catch (eM) {}
    const signature = fNumberedChainSignature(mainChainAtomsList, allAtomsTypeList, bondList)
    if (signature === null) return
    const match = mainChainPool3D.find(p =>
        fNumberedChainSignature(p.chain, allAtomsTypeList3D, bondList3D) === signature)
    if (match) mainChainAtoms3D = match.chain.slice()
}

// ── 2D↔3D heavy-atom map (v54 stepper fix) ─────────────────────────────────
// Backtracking isomorphism between the 2D heavy-atom graph (JSME index space)
// and the 3D one (SDF position space) on (element, heavy-degree, bond-order)
// invariants. Graphs here are tiny and acyclic — sub-millisecond. Any valid
// isomorphism will do: bijectivity alone guarantees distinct 2D chains map
// to distinct 3D chains, so stepping visibly cycles symmetric equivalents.
// Heavy atoms only (explicit-H counts legitimately differ between MOL/SDF).
// Pure engine code: no DOM, no jQuery.
function fHeavyAdj2D3D(types, bonds) {
    var n = 0
    try { n = types.length } catch (eN) { n = 0 }
    var heavy = {}, adj = [], ord = {}
    for (var i = 0; i < n; i++) {
        var t = null
        try { t = types[i] } catch (eT) {}
        if (t == null) continue
        var s = String(t)
        if (s === "H" || s === "h" || s === "") continue
        heavy[i] = true
        adj[i] = []
    }
    try {
        for (var b = 0; b < bonds.length; b++) {
            var bb = bonds[b]
            if (!bb) continue
            var x = (bb[0] | 0) - 1, y = (bb[1] | 0) - 1, o = bb[2] || 1
            if (!heavy[x] || !heavy[y]) continue
            adj[x].push(y); adj[y].push(x)
            var k = (x < y) ? x + "-" + y : y + "-" + x
            if (!ord[k] || ord[k] < o) ord[k] = o
        }
    } catch (eB) {}
    return { adj: adj, ord: ord, heavy: heavy }
}

function fOrderOf2D3D(ord, a, b) {
    var k = (a < b) ? a + "-" + b : b + "-" + a
    return ord[k] || 1
}

function fBuildHeavyMap2D3D(ignoreOrder) {
    try {
        if (typeof allAtomsTypeList === "undefined" || typeof allAtomsTypeList3D === "undefined") return null
        if (typeof bondList === "undefined" || typeof bondList3D === "undefined") return null
        if (!allAtomsTypeList || !allAtomsTypeList3D || !bondList || !bondList3D) return null
        var A = fHeavyAdj2D3D(allAtomsTypeList, bondList)
        var B = fHeavyAdj2D3D(allAtomsTypeList3D, bondList3D)
        var N2 = [], N3 = [], degA = {}, degB = {}
        for (var i in A.heavy) { i = +i; N2.push(i); degA[i] = A.adj[i].length }
        for (var j in B.heavy) { j = +j; N3.push(j); degB[j] = B.adj[j].length }
        if (!N2.length || N2.length !== N3.length) return null
        var elA = function (x) { try { return String(allAtomsTypeList[x]) } catch (e) { return "" } }
        var elB = function (y) { try { return String(allAtomsTypeList3D[y]) } catch (e) { return "" } }
        // Rare-element / high-degree first: tiny search tree on these graphs.
        N2.sort(function (p, q) {
            if (degA[q] !== degA[p]) return degA[q] - degA[p]
            if (elA(p) < elA(q)) return -1
            if (elA(p) > elA(q)) return 1
            return p - q
        })
        var assign = {}, used = {}
        var consistent = function (x, y) {
            var nbrs = A.adj[x] || []
            for (var k = 0; k < nbrs.length; k++) {
                var nx = nbrs[k]
                if (!(nx in assign)) continue
                var ny = assign[nx]
                if ((B.adj[y] || []).indexOf(ny) < 0) return false
                if (!ignoreOrder && fOrderOf2D3D(B.ord, y, ny) !== fOrderOf2D3D(A.ord, x, nx)) return false
            }
            // Reverse: every already-mapped 3D neighbor of y must be the image
            // of a 2D neighbor of x (forward-only checks admit spurious maps).
            var yNbrs = B.adj[y] || []
            for (var r = 0; r < yNbrs.length; r++) {
                var ny2 = yNbrs[r], wx = null
                for (var q in assign) { if (assign[q] === ny2) { wx = +q; break } }
                if (wx === null) continue
                if (nbrs.indexOf(wx) < 0) return false
                if (!ignoreOrder && fOrderOf2D3D(A.ord, x, wx) !== fOrderOf2D3D(B.ord, y, ny2)) return false
            }
            return true
        }
        var bt = function (pos) {
            if (pos >= N2.length) return true
            var x = N2[pos]
            for (var c = 0; c < N3.length; c++) {
                var y = N3[c]
                if (used[y]) continue
                if (elB(y) !== elA(x)) continue
                if (degB[y] !== degA[x]) continue
                assign[x] = y; used[y] = true
                if (consistent(x, y) && bt(pos + 1)) return true
                delete assign[x]; used[y] = false
            }
            return false
        }
        if (!bt(0)) return null
        var arr = []
        try { arr.length = allAtomsTypeList.length } catch (eL) {}
        for (var m in assign) arr[+m] = assign[m]
        return { arr: arr, adj3: B.adj, n2: allAtomsTypeList.length, n3: allAtomsTypeList3D.length }
    } catch (e) { return null }
}

// Translate a 1-based 2D (JSME) chain to 1-based 3D (SDF/JSmol atomno) positions.
// Null when no exact correspondence exists (caller falls back to signature,
// then ordinal, then leaves 3D untouched).
function fTranslateChain2D3D(chain) {
    try {
        if (!Array.isArray(chain) || !chain.length) return null
        if (typeof selectedMol === "undefined" || !selectedMol) return null
        var n2 = 0, n3 = 0
        try { n2 = allAtomsTypeList.length; n3 = allAtomsTypeList3D.length } catch (eL) { return null }
        if (!n2 || !n3) return null
        var M = null
        try { M = molAtomMap2D3D } catch (eG) { M = null }
        var K = null
        try { K = molAtomMapKey } catch (eK) { K = null; }
        // Representation switches can reorder atoms without changing counts.
        // Key every ordered graph input and the source records (which include
        // charge/isotope/stereo fields), not just the selected molecule/size.
        var source2D = null;
        try { source2D = jsmeNomeclatureApplet.molFile(); } catch (eSource) {}
        var graphKey = JSON.stringify([selectedMol, allAtomsTypeList, bondList,
            allAtomsTypeList3D, bondList3D, source2D, molAtomMapSource3D]);
        if (!M || !M.arr || K !== graphKey || M.n2 !== n2 || M.n3 !== n3) {
            M = fBuildHeavyMap2D3D(false)
            try { molAtomMap2D3D = M; molAtomMapKey = graphKey } catch (eS) {}
        }
        if (!M || !M.arr) return null
        var out = []
        for (var k = 0; k < chain.length; k++) {
            var i2 = chain[k] - 1, i3 = M.arr[i2]
            if (i3 == null || i3 < 0) return null
            out.push(i3 + 1)
        }
        for (var c = 0; c < out.length - 1; c++) {
            var a = out[c] - 1, b = out[c + 1] - 1
            if (!M.adj3[a] || M.adj3[a].indexOf(b) < 0) return null
        }
        return out
    } catch (e) { return null }
}

// ── 2D-variant Mol generators (v54 Stage 2) ─────────────────────────────────
// Pure V2000 text tools: parse once, derive the school-geometry siblings.
// Condensed = linear main chain + orthogonal branches (school form); expanded
// = condensed + explicit H; skeletal comes from JSME (molview side, scientific
// zigzag). Deterministic and offline. No DOM, no jQuery.
// Locate a bounded V2000 counts line in standard or short JSME headers.
// The atom and bond counts are separate three-column fields: contiguous
// three-digit values (e.g. 101100) are valid and need no whitespace separator.
// Versionless legacy records retain their standard index-3 counts line.
// Returns the line index (0..7), or -1 when either fixed-width field is invalid.
function fMolCountsLine(lines) {
  try {
    if (!lines || !lines.length) return -1;
    for (var i = 0, lim = Math.min(lines.length, 8); i < lim; i++) {
      var L = lines[i];
      if (typeof L !== 'string' || !/\bV2000\b/.test(L)) continue;
      if (/^\d{1,3}$/.test(L.substring(0, 3).trim()) &&
          /^\d{1,3}$/.test(L.substring(3, 6).trim())) return i;
    }
    // Older library SDFs omit the version tag. Preserve their existing strict
    // standard-header read without treating arbitrary short-header lines as counts.
    var legacy = lines[3];
    if (typeof legacy === 'string' && !/V\d+/.test(legacy) &&
        /^\d{1,3}$/.test(legacy.substring(0, 3).trim()) &&
        /^\d{1,3}$/.test(legacy.substring(3, 6).trim())) return 3;
  } catch (e) {}
  return -1;
}

// V2000 atom-block charge code -> net charge.
function fMolChargeFromCode(code) {
  switch (code | 0) {
    case 1: return 3;
    case 2: return 2;
    case 3: return 1;
    case 5: return -1;
    case 6: return -2;
    case 7: return -3;
    default: return 0;
  }
}

// Same bounded valences as the Namelecule 3D graph/formula checks.
function fMolEffectiveValence(el, charge) {
  if (!charge) return MOLGEN_STDVALENCE[el] == null ? null : MOLGEN_STDVALENCE[el];
  var charged = { C: { '-1': 3, 1: 3 }, N: { '-1': 2, 1: 4 }, O: { '-1': 1, 1: 3 },
    F: { '-1': 0 }, Cl: { '-1': 0 }, Br: { '-1': 0 }, I: { '-1': 0 } };
  return charged[el] && charged[el][charge] != null ? charged[el][charge] : null;
}

// Atoms hidden behind an SUP (superatom/abbreviation) S-group, e.g. N^O2 in
// the school form. Indices are 1-based, as in SAL records.
function fMolSupAtomSet(mLines) {
  var sup = {}, out = {};
  if (!mLines || !mLines.length) return out;
  var i, tk, n, q, gid, ty;
  for (i = 0; i < mLines.length; i++) {
    tk = String(mLines[i]).trim().split(/\s+/);
    if (tk[1] !== "STY") continue;
    n = parseInt(tk[2], 10) || 0;
    for (q = 0; q < n; q++) {
      gid = parseInt(tk[3 + q * 2], 10);
      ty = String(tk[4 + q * 2] || "").toUpperCase();
      if (ty === "SUP") sup[gid] = 1;
    }
  }
  for (i = 0; i < mLines.length; i++) {
    tk = String(mLines[i]).trim().split(/\s+/);
    if (tk[1] !== "SAL") continue;
    gid = parseInt(tk[2], 10);
    if (!sup[gid]) continue;
    n = parseInt(tk[3], 10) || 0;
    for (q = 0; q < n; q++) out[parseInt(tk[4 + q], 10)] = 1;
  }
  return out;
}

function fParseMolV2000(text) {
  try {
    if (!text) return null;
    var lines = String(text).split(/\r?\n/);
    var ci = fMolCountsLine(lines);
    if (ci < 0) return null;
    var nA = Number(lines[ci].substring(0, 3)), nB = Number(lines[ci].substring(3, 6));
    if (!Number.isInteger(nA) || !Number.isInteger(nB) || nA < 0 || nB < 0 || lines.length < ci + 1 + nA + nB) return null;
    var atoms = [], bonds = [];
    for (var i = 0; i < nA; i++) {
      var L = lines[ci + 1 + i], code = Number(L.substring(36, 39));
      var x = Number(L.substring(0, 10)), y = Number(L.substring(10, 20)), z = Number(L.substring(20, 30));
      var el = L.substring(31, 34).trim();
      if (L.length < 34 || !el || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || !Number.isInteger(code) || code < 0 || code > 7 ||
          ![0, 10, 20].every(function (start) { return L.substring(start, start + 10).trim(); })) return null;
      atoms.push({ sourceIndex: i + 1, x: x, y: y, z: z, el: el, sourceLine: L, tail: L.substring(34), charge: fMolChargeFromCode(code),
        massDifference: Number(L.substring(34, 36)), isotope: null, radical: code === 4 ? 2 : 0,
        parity: Number(L.substring(39, 42)), hydrogenCount: Number(L.substring(42, 45)),
        valence: Number(L.substring(48, 51)) });
    }
    for (var j = 0; j < nB; j++) {
      var B = lines[ci + 1 + nA + j], a = Number(B.substring(0, 3)), b = Number(B.substring(3, 6)), o = Number(B.substring(6, 9));
      if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || a > nA || b < 1 || b > nA || a === b || !Number.isInteger(o) || o < 1) return null;
      var bond = [a, b, o, B.substring(9, 12), B.substring(12)];
      bond.tail = B.substring(9); bond.sourceLine = B; bond.sourceIndex = j + 1; bonds.push(bond);
    }
    var properties = [], mLines = [], ended = false;
    for (var k = ci + 1 + nA + nB; k < lines.length; k++) {
      var P = lines[k];
      if (/^M  END\s*$/.test(P)) { ended = true; break; }
      mLines.push(P);
      if (!P.trim()) continue;
      var match = /^M  (CHG|ISO|RAD)\s+/.exec(P);
      if (!match) { properties.push(P); continue; }
      var fields = P.trim().split(/\s+/), count = Number(fields[2]);
      if (!Number.isInteger(count) || count < 1 || fields.length !== 3 + 2 * count) return null;
      for (var q = 0; q < count; q++) {
        var index = Number(fields[3 + q * 2]), value = Number(fields[4 + q * 2]);
        if (!Number.isInteger(index) || index < 1 || index > nA || !Number.isInteger(value)) return null;
        atoms[index - 1][{ CHG: 'charge', ISO: 'isotope', RAD: 'radical' }[match[1]]] = value;
      }
    }
    if (!ended) return null;
    var head = lines.slice(Math.max(0, ci - 3), ci);
    while (head.length < 3) head.unshift('');
    atoms.forEach(function (atom) {
      atom.chg = atom.charge; atom.rest = atom.tail;
      atom.sourceCharge = atom.charge; atom.sourceIsotope = atom.isotope; atom.sourceRadical = atom.radical;
    });
    var trailer = lines.slice(k + 1), endsWithNewline = /\r?\n$/.test(text);
    if (endsWithNewline) trailer.pop();
    return { head: head, headerLines: lines.slice(0, ci), countsLine: lines[ci], countsTail: lines[ci].substring(6),
      atoms: atoms, bonds: bonds, nAtoms: nA, nBonds: nB, properties: properties, mLines: mLines,
      endLine: lines[k], trailer: trailer, eol: /\r\n/.test(text) ? '\r\n' : '\n', endsWithNewline: endsWithNewline };
  } catch (e) { return null; }
}

// Rebuild a CHG/ISO/RAD line from remapped (atom, value) pairs.
function fMolMetaPairLine(tag, pairs) {
  var s = "M  " + String(tag).padEnd(3, " ") + String(pairs.length).padStart(3, " ");
  for (var i = 0; i < pairs.length; i++) {
    s += String(pairs[i][0]).padStart(4, " ") + String(pairs[i][1]).padStart(4, " ");
  }
  return s;
}

// Rebuild an SAL/SBL line from remapped index lists.
function fMolMetaSListLine(tag, gid, refs, map) {
  var list = [];
  for (var i = 0; i < refs.length; i++) {
    var r = map ? map[refs[i]] : refs[i];
    if (r) list.push(r);
  }
  var s = "M  " + String(tag) + String(gid).padStart(4, " ") + String(list.length).padStart(3, " ");
  for (var j = 0; j < list.length; j++) s += String(list[j]).padStart(4, " ");
  return s;
}

// The metadata-only native writer takes old→new index maps. If a group
// loses any referenced atom/bond, remove all records for that group. The
// parsed-record path instead has the graph and can recompute SUP vectors.
function fRemapMolMeta(lines, atomMap, bondMap) {
  if (!lines || !lines.length) return [];
  if (!atomMap && !bondMap) return lines.slice();
  var drop = {}, out = [];
  function fields(line) { return line.trim().split(/\s+/); }
  function index(map, id) { return map ? map[id] : Number(id); }
  for (var line of lines) {
    var f = fields(line), tag = f[1], map = tag === 'SAL' ? atomMap : bondMap;
    if (tag === 'SAL' || tag === 'SBL') {
      if (f.length !== 4 + Number(f[3])) return null;
      if (f.slice(4).some(function (id) { return !index(map, id); })) drop[f[2]] = true;
    }
    if (tag === 'SBV' && !index(bondMap, f[3])) drop[f[2]] = true;
  }
  for (var line of lines) {
    var f = fields(line), tag = f[1];
    if (!line.trim()) { out.push(line); continue; }
    if (tag === 'CHG' || tag === 'ISO' || tag === 'RAD' || tag === 'STY' || tag === 'SLB') {
      if (f.length !== 3 + 2 * Number(f[2])) return null;
      var groupPair = tag === 'STY' || tag === 'SLB', pairs = [];
      for (var n = 3; n < f.length; n += 2) {
        var mapped = groupPair ? !drop[f[n]] && f[n] : index(atomMap, f[n]);
        if (mapped) pairs.push([mapped, f[n + 1]]);
      }
      if (pairs.length) {
        // STY has a four-column ID followed by a space and a left-aligned type.
        out.push(tag === 'STY' ? 'M  STY' + String(pairs.length).padStart(3) +
          pairs.map(function (p) { return String(p[0]).padStart(4) + ' ' + p[1]; }).join('') :
          fMolMetaPairLine(tag, pairs));
      }
    } else if (['SAL','SBL','SBV','SMT'].includes(tag)) {
      if (drop[f[2]]) continue;
      if (tag === 'SAL' || tag === 'SBL') {
        out.push(fMolMetaSListLine(tag, f[2], f.slice(4), tag === 'SAL' ? atomMap : bondMap));
      } else if (tag === 'SBV') {
        out.push(line.substring(0, 10) + String(index(bondMap, f[3])).padStart(4) + line.substring(14));
      } else out.push(line);
    } else return null;
  }
  return out;
}

// Uniformly scale M-line display coordinates (`M  SBV` label vectors).
function fScaleMolMeta(lines, s) {
  if (!lines || !lines.length || !(s > 0)) return lines || [];
  return lines.map(function (line) {
    var tk = String(line).trim().split(/\s+/);
    if (tk[1] !== "SBV") return line;
    var x = parseFloat(tk[4]), y = parseFloat(tk[5]);
    if (!isFinite(x) || !isFinite(y)) return line;
    return "M  SBV" + String(parseInt(tk[2], 10)).padStart(4, " ") +
      String(parseInt(tk[3], 10)).padStart(4, " ") +
      (x * s).toFixed(4).padStart(10, " ") + (y * s).toFixed(4).padStart(10, " ");
  });
}

// Drop every S-group line (used by the fully explicit expanded form).
function fDropMolSGroups(lines) {
  if (!lines || !lines.length) return [];
  return lines.filter(function (line) {
    var tk = String(line).trim().split(/\s+/);
    var tag = tk[1] || "";
    return !/^S(TY|LB|AL|BL|MT|BV|DG|ST|CN|PL|CD|DI|AP|NC|XD|ED|EM|SQ|MT)$/.test(tag);
  });
}

// Coordinates keep their original spelling when their value is unchanged,
// including negative zero. New/moved positions use fixed-width V2000 fields.
function fMolNum(value) {
  return Object.is(value, -0) ? '-0.0000' : Number(value).toFixed(4);
}

// Accept both the upstream and Namelecule field names. For a parsed record,
// either alias may be edited; an unchanged alias does not shadow that edit.
function fMolFieldValue(local, upstream, original) {
  if (local == null) return upstream;
  if (upstream != null && local === original) return upstream;
  return local;
}

function fWriteMolV2000(head, atoms, bonds, meta, atomMap, bondMap) {
  try {
    if (atoms.length > 999 || bonds.length > 999) return null;
    // Upstream callers may provide explicit old→new maps and plain records.
    // Recover source identities for our strict atom/bond and SUP remapper.
    function restoreSources(records, sources, map, copy) {
      if (!map || !sources) return records;
      var result = records.slice(), seen = {};
      for (var key of Object.keys(map)) {
        var id = map[key];
        if (!id) continue;
        if (!sources[key - 1] || !Number.isInteger(id) || !result[id - 1] || seen[id]) throw Error('invalid source map');
        seen[id] = true;
        result[id - 1] = copy(sources[key - 1], records[id - 1]);
      }
      return result;
    }
    atoms = restoreSources(atoms, meta && meta.atoms, atomMap, function (source, atom) {
      return Object.assign({}, source, atom, {sourceIndex: source.sourceIndex});
    });
    bonds = restoreSources(bonds, meta && meta.bonds, bondMap, function (source, bond) {
      var b = Object.assign(fCopyMolBond2D(source, bond[0], bond[1]), bond);
      b.sourceIndex = source.sourceIndex;
      return b;
    });
    var header = [head && head[0] != null ? head[0] : '',
      head && head[1] != null ? head[1] : '  MuLERMoC 2D', head && head[2] != null ? head[2] : ''];
    var out = header;
    if (meta && meta.headerLines) {
      var nHead = meta.headerLines.length;
      out = nHead < 3 ? header.slice(3 - nHead) : meta.headerLines.slice(0, nHead - 3).concat(header);
    }
    var sameBody = meta && meta.nAtoms === atoms.length && meta.nBonds === bonds.length;
    out.push(sameBody && meta.countsLine ? meta.countsLine :
      String(atoms.length).padStart(3, ' ') + String(bonds.length).padStart(3, ' ') +
      (meta && meta.countsTail != null ? meta.countsTail : '  0  0  0  0  0  0  0  0  0  0999 V2000'));
    var pairs = { CHG: [], ISO: [], RAD: [] };
    for (var i = 0; i < atoms.length; i++) {
      var a = atoms[i], raw = a.sourceLine || '', sourceTail = raw ? raw.substring(34) : undefined;
      var tail = fMolFieldValue(a.tail, a.rest, sourceTail);
      if (tail == null) tail = ' 0  0  0  0  0  0  0  0  0  0  0  0';
      var charge = fMolFieldValue(a.charge, a.chg, a.sourceCharge);
      if (charge == null) charge = fMolChargeFromCode(Number(tail.substring(2, 5)));
      var explicitCharge = a.charge != null || a.chg != null;
      if ((explicitCharge && charge !== a.sourceCharge) || (a.sourceRadical != null && a.radical !== a.sourceRadical)) {
        var code = ({ 3: 1, 2: 2, 1: 3, '-1': 5, '-2': 6, '-3': 7 })[charge] || 0;
        tail = tail.padEnd(5, ' ');
        tail = tail.substring(0, 2) + String(code).padStart(3, ' ') + tail.substring(5);
      }
      var symbol = String(a.el || 'C'), xyz = [a.x, a.y, a.z == null ? 0 : a.z];
      if (symbol.length > 3 || !xyz.every(Number.isFinite)) return null;
      var coords = xyz.map(function (v, dim) {
        var field = raw.substring(dim * 10, dim * 10 + 10);
        return field && Object.is(v, Number(field)) ? field : fMolNum(v).padStart(10, ' ');
      });
      if (coords.some(function (field) { return field.length !== 10; })) return null;
      var line = coords.join('') + (raw && raw.substring(31, 34).trim() === symbol ?
        raw.substring(30, 34) : ' ' + symbol.padEnd(3, ' ')) + tail;
      var original = meta && meta.atoms && meta.atoms[i];
      sameBody = sameBody && original && a.sourceIndex === i + 1 && line === original.sourceLine &&
        charge === original.sourceCharge && a.isotope === original.sourceIsotope && a.radical === original.sourceRadical;
      out.push(line);
      if (charge) pairs.CHG.push([i + 1, charge]);
      if (a.isotope) pairs.ISO.push([i + 1, a.isotope]);
      if (a.radical) pairs.RAD.push([i + 1, a.radical]);
    }
    for (var j = 0; j < bonds.length; j++) {
      var b = bonds[j], rawBond = b.sourceLine || '';
      var slots = b[3] != null || b[4] != null ?
        (b[3] != null ? String(b[3]).padStart(rawBond ? Math.min(3, rawBond.substring(9).length) : 3, ' ') : '  0') +
        (b[4] != null ? b[4] : '  0  0') : undefined;
      var bondTail = fMolFieldValue(b.tail, slots, rawBond ? rawBond.substring(9) : undefined);
      var fields = b.slice(0, 3).map(function (v, n) {
        var field = rawBond.substring(3 * n, 3 * n + 3);
        return field && Number(field) === v ? field : String(v).padStart(3, ' ');
      });
      var bondLine = fields.join('') + (bondTail != null ? bondTail : '  0  0  0');
      sameBody = sameBody && meta.bonds && meta.bonds[j] && b.sourceIndex === j + 1 &&
        bondLine === meta.bonds[j].sourceLine;
      out.push(bondLine);
    }
    if (meta && meta.mLines && (sameBody || !meta.properties)) {
      // Untouched CTAB (or native, already-remapped property lines).
      var lines = sameBody ? meta.mLines : fRemapMolMeta(meta.mLines, atomMap, bondMap);
      if (!lines) return null;
      out.push.apply(out, lines);
    } else {
      if (meta && meta.properties) {
        var properties = fRemapMolProperties2D(meta, atoms, bonds);
        if (!properties) return null;
        out.push.apply(out, properties);
      }
      Object.keys(pairs).forEach(function (kind) {
        for (var at = 0; at < pairs[kind].length; at += 8) {
          var group = pairs[kind].slice(at, at + 8);
          out.push(fMolMetaPairLine(kind, group));
        }
      });
    }
    out.push(meta && meta.endLine || 'M  END');
    if (meta && meta.trailer) out.push.apply(out, meta.trailer);
    var eol = meta && meta.eol || '\n';
    return out.join(eol) + (meta && meta.endsWithNewline === false ? '' : eol);
  } catch (e) { return null; }
}

// Bounded SUP Sgroup support covers the library's expanded abbreviations.
// Atom/bond lists follow reindexing; new H join their parent's group, and
// crossing-bond vectors follow the new coordinates. Other group types/records
// cannot be safely interpreted here and reject the transformation.
function fRemapMolProperties2D(m, atoms, bonds) {
  try {
    var atomMap = {}, bondMap = {}, groups = {}, declared = {}, emitted = {}, out = [];
    atoms.forEach(function (a, i) { if (a.sourceIndex) atomMap[a.sourceIndex] = i + 1; });
    bonds.forEach(function (b, i) { if (b.sourceIndex) bondMap[b.sourceIndex] = i + 1; });
    for (var i = 0; i < m.properties.length; i++) {
      var line = m.properties[i], fields = line.trim().split(/\s+/), kind = fields[1];
      if (kind === 'STY') {
        var count = Number(fields[2]);
        if (!Number.isInteger(count) || count < 1 || fields.length !== 3 + 2 * count) return null;
        for (var j = 0; j < count; j++) {
          if (fields[4 + 2 * j] !== 'SUP') return null;
          declared[fields[3 + 2 * j]] = true;
        }
      } else if (kind === 'SAL') {
        var g = fields[2], n = Number(fields[3]), members = fields.slice(4).map(Number);
        if (members.length !== n || members.some(function (x) { return !Number.isInteger(x) || x < 1 || x > m.atoms.length; })) return null;
        groups[g] = (groups[g] || []).concat(members);
      } else if (!['SLB','SBL','SMT','SBV'].includes(kind)) return null;
    }
    if (Object.keys(groups).some(function (g) { return !declared[g]; })) return null;
    function list(kind, group, values) {
      if (!values.length) return false;
      for (var k = 0; k < values.length; k += 15) {
        var part = values.slice(k, k + 15);
        out.push('M  ' + kind + String(group).padStart(4, ' ') + String(part.length).padStart(3, ' ') +
          part.map(function (x) { return String(x).padStart(4, ' '); }).join(''));
      }
      return true;
    }
    for (var at = 0; at < m.properties.length; at++) {
      var P = m.properties[at], f = P.trim().split(/\s+/), type = f[1];
      if (type === 'SAL') {
        if (emitted[f[2]]) continue;
        emitted[f[2]] = true;
        var members = groups[f[2]], mapped = members.filter(function (x) { return atomMap[x] != null; })
          .map(function (x) { return atomMap[x]; });
        atoms.forEach(function (a, index) {
          if (a.parentSourceIndex && members.includes(a.parentSourceIndex)) mapped.push(index + 1);
        });
        if (!list(type, f[2], mapped)) return null;
      } else if (type === 'SBL') {
        var count = Number(f[3]), ids = f.slice(4).map(Number);
        if (ids.length !== count || ids.some(function (x) { return !Number.isInteger(x) || x < 1 || x > m.bonds.length; })) return null;
        var mappedBonds = ids.filter(function (x) { return bondMap[x] != null; }).map(function (x) { return bondMap[x]; });
        if (!list(type, f[2], mappedBonds)) return null;
      } else if (type === 'SBV') {
        var newBond = bondMap[Number(f[3])], group = groups[f[2]];
        if (!newBond || !group) return null;
        var b = bonds[newBond - 1], sourceBond = m.bonds[Number(f[3]) - 1];
        var firstInside = group.includes(sourceBond[0]), secondInside = group.includes(sourceBond[1]);
        if (firstInside === secondInside) return null;
        var inside = atoms[(firstInside ? b[0] : b[1]) - 1], outside = atoms[(firstInside ? b[1] : b[0]) - 1];
        out.push('M  SBV' + String(f[2]).padStart(4, ' ') + String(newBond).padStart(4, ' ') +
          (outside.x - inside.x).toFixed(4).padStart(10, ' ') + (outside.y - inside.y).toFixed(4).padStart(10, ' '));
      } else out.push(P);
    }
    return out;
  } catch (e) { return null; }
}

function fMolCanTransform2D(m, removeHydrogens) {
  if (!m || !m.atoms.length || Number(m.countsTail.substring(6, 9)) ||
      !fRemapMolProperties2D(m, m.atoms, m.bonds)) return false;
  if (m.atoms.some(function (a) {
    return a.parity || a.hydrogenCount || a.valence || a.radical ||
      !['C','N','O','S','P','F','Cl','Br','I','H'].includes(a.el) ||
      (a.el === 'H' && (a.charge || (removeHydrogens && (a.massDifference || a.isotope))));
  })) return false;
  return m.bonds.every(function (b) { return b[2] <= 3 && !Number((b.tail || '').substring(0, 3)); });
}

function fCopyMolAtom2D(a, x, y) {
  return Object.assign({}, a, { x: x == null ? a.x : x, y: y == null ? a.y : y });
}

function fCopyMolBond2D(b, a, c) {
  var copy = [a, c, b[2], b[3], b[4]];
  copy.tail = b.tail; copy.sourceLine = b.sourceLine; copy.sourceIndex = b.sourceIndex; return copy;
}

function fIsHeavyEl2D(el) {
  var s = String(el == null ? "" : el);
  return !(s === "H" || s === "h" || s === "");
}

// Heavy subgraph, atom order and coordinates kept, bonds renumbered.
function fStripHydrogensMol(text) {
  try {
    var m = fParseMolV2000(text);
    if (!fMolCanTransform2D(m, true)) return null;
    var map = {}, atoms = [];
    for (var i = 0; i < m.atoms.length; i++) {
      if (!fIsHeavyEl2D(m.atoms[i].el)) continue;
      map[i + 1] = atoms.length + 1;
      atoms.push(fCopyMolAtom2D(m.atoms[i]));
    }
    if (!atoms.length) return null;
    var bonds = [];
    for (var j = 0; j < m.bonds.length; j++) {
      var b = m.bonds[j];
      if (map[b[0]] && map[b[1]]) bonds.push(fCopyMolBond2D(b, map[b[0]], map[b[1]]));
    }
    return fWriteMolV2000(m.head, atoms, bonds, m);
  } catch (e) { return null; }
}

var MOLGEN_STDVALENCE = { C: 4, N: 3, O: 2, F: 1, Cl: 1, Br: 1, I: 1, S: 2, P: 3 }; // S/P: single-bond default; hypervalent forms unsupported (no auto-H beyond this)

// Minimum clearance for a newly placed H against placed atoms that are
// neither its parent nor vicinal to it (same rule as the overlap harness:
// geminal/vicinal closeness is natural). Below this, the next-largest
// angular gap is tried; the best candidate always wins, so clean molecules
// keep byte-identical coords and only colliding placements move.
const MOLGEN_H_MINSEP = 0.4;

// 2D layout bond lengths (MOL units, hardcoded — adjust manually here).
// v59 frame: heavy–heavy 1.17, C–H/O–H/N–H 0.78 (the stored-data convention).
// Every slot (condensed, expanded skeleton, zigzag) uses the same heavy length.
const MOLGEN_CC_LEN = 1.17;
const MOLGEN_CH_LEN = 0.78;

// Expanded form: heavy skeleton + explicit H at MOLGEN_CH_LEN, placed by
// largest-free-sector bisection (connectivity is what matters). Pre-existing
// explicit H are kept; missing ones are topped up. Elements outside
// MOLGEN_STDVALENCE: kept, never added to (no silent H).
// Missing H use supported charge-aware valences; query, radical and stereo inputs fail closed.
function fGenExpandedMol(text, options) {
  try {
    var m = fParseMolV2000(text);
    if (!fMolCanTransform2D(m, false)) return null;
    var n = m.atoms.length;
    var adj = [], ord = {};
    for (var a = 0; a < n; a++) adj[a] = [];
    for (var b = 0; b < m.bonds.length; b++) {
      var bb = m.bonds[b];
      var x = bb[0] - 1, y = bb[1] - 1;
      if (x < 0 || y < 0 || x >= n || y >= n) continue;
      adj[x].push(y); adj[y].push(x);
      var k = (x < y) ? x + "-" + y : y + "-" + x;
      if (!ord[k] || ord[k] < bb[2]) ord[k] = bb[2];
    }
    var atoms = [];
    for (var c = 0; c < n; c++) atoms.push(fCopyMolAtom2D(m.atoms[c]));
    var bonds = [];
    for (var d = 0; d < m.bonds.length; d++) bonds.push(fCopyMolBond2D(m.bonds[d], m.bonds[d][0], m.bonds[d][1]));
    var HLEN = MOLGEN_CH_LEN;
    for (var h = 0; h < n; h++) {
      var el = String(m.atoms[h].el || "");
      if (!fIsHeavyEl2D(el)) continue;
      var v = fMolEffectiveValence(el, m.atoms[h].charge);
      if (v == null) return null;
      var used = 0;
      for (var q = 0; q < adj[h].length; q++) {
        var nb = adj[h][q];
        var kk = (h < nb) ? h + "-" + nb : nb + "-" + h;
        used += ord[kk] || 1;
      }
      if (used > v) return null;
      var missing = v - used;
      // Heteroatom with a single heavy neighbour and two missing H (NH2):
      // place the pair symmetrically at ±60° about the away direction so the
      // angle is H-N-H ≈ 120°, not the 90° carbon pattern. One-H heteroatoms
      // (O-H) keep the largest-gap placement below (opposite the C-O bond).
      if (el !== "C" && missing === 2 && adj[h].length === 1) {
        var _nbh = adj[h][0];
        var _away = Math.atan2(atoms[h].y - atoms[_nbh].y, atoms[h].x - atoms[_nbh].x);
        var _clearAt = function (qx, qy, par) {
          for (var _ci = 0; _ci < atoms.length; _ci++) {
            if (_ci === par) continue;
            if (adj[_ci].indexOf(par) >= 0) continue;
            if (Math.hypot(qx - atoms[_ci].x, qy - atoms[_ci].y) < MOLGEN_H_MINSEP) return false;
          }
          return true;
        };
        var _q1x = atoms[h].x + HLEN * Math.cos(_away - Math.PI / 3);
        var _q1y = atoms[h].y + HLEN * Math.sin(_away - Math.PI / 3);
        var _q2x = atoms[h].x + HLEN * Math.cos(_away + Math.PI / 3);
        var _q2y = atoms[h].y + HLEN * Math.sin(_away + Math.PI / 3);
        if (_clearAt(_q1x, _q1y, h) && _clearAt(_q2x, _q2y, h) && Math.hypot(_q1x - _q2x, _q1y - _q2y) >= MOLGEN_H_MINSEP) {
          atoms.push({ x: _q1x, y: _q1y, el: "H", parentSourceIndex: h + 1 });
          var _n1 = atoms.length - 1;
          adj[h].push(_n1); adj.push([h]);
          bonds.push([h + 1, _n1 + 1, 1, "  0", "  0  0"]);
          atoms.push({ x: _q2x, y: _q2y, el: "H", parentSourceIndex: h + 1 });
          var _n2 = atoms.length - 1;
          adj[h].push(_n2); adj.push([h]);
          bonds.push([h + 1, _n2 + 1, 1, "  0", "  0  0"]);
          continue;
        }
      }
      for (var t = 0; t < missing; t++) {
        var angs = [];
        for (var r = 0; r < adj[h].length; r++) {
          var p = atoms[adj[h][r]];
          angs.push(Math.atan2(p.y - atoms[h].y, p.x - atoms[h].x));
        }
        angs.sort(function (p1, p2) { return p1 - p2; });
        // Candidate gaps, largest first. The old code took the largest gap
        // unconditionally; we keep that as the first try (clean molecules are
        // unaffected) and fall through to smaller gaps only on collision.
        var gaps = [];
        if (!angs.length) { gaps.push({ a: 0, g: 2 * Math.PI }); }
        else {
          for (var s = 0; s < angs.length; s++) {
            var a1 = angs[s], a2 = (s + 1 < angs.length) ? angs[s + 1] : angs[0] + 2 * Math.PI;
            gaps.push({ a: a1 + (a2 - a1) / 2, g: a2 - a1 });
          }
          gaps.sort(function (g1, g2) { return g2.g - g1.g; });
        }
        var SEPN = MOLGEN_H_MINSEP;
        // Clearance of a candidate point against placed atoms under the
        // vicinal rule (harness-identical): the parent itself, atoms bonded
        // to it, and H whose own parent is bonded to (or is) it are skipped.
        var minClear = function (qx, qy, par) {
          var md = 1e9;
          for (var cI = 0; cI < atoms.length; cI++) {
            if (cI === par) continue;
            var cEl = String(atoms[cI].el || "");
            var cIsH = (cEl === "H" || cEl === "h");
            if (cIsH) {
              var cPar = -1;
              for (var cR = 0; cR < adj[cI].length; cR++) {
                var cCand = adj[cI][cR];
                if (!fIsHeavyEl2D(String(atoms[cCand].el || ""))) continue;
                cPar = cCand; break;
              }
              if (cPar === par) continue;
            }
            var dd = Math.hypot(qx - atoms[cI].x, qy - atoms[cI].y);
            if (dd < md) md = dd;
          }
          return md;
        };
        // Heavy parent of a placed H (its bond partner); -1 when unknown.
        var heavyParOf = function (idx) {
          for (var hR = 0; hR < adj[idx].length; hR++) {
            var hCand = adj[idx][hR];
            if (!fIsHeavyEl2D(String(atoms[hCand].el || ""))) continue;
            return hCand;
          }
          return -1;
        };
        var bestX = atoms[h].x + HLEN, bestY = atoms[h].y, bestD = -1;
        var splayed = false;
        for (var gI = 0; gI < gaps.length; gI++) {
          var cx = atoms[h].x + HLEN * Math.cos(gaps[gI].a);
          var cy = atoms[h].y + HLEN * Math.sin(gaps[gI].a);
          var md = minClear(cx, cy, h), mOff = -1;
          if (md < SEPN) {
            // Nearest offender, for the symmetric-splay attempt below.
            var mBest = 1e9;
            for (var oI = 0; oI < atoms.length; oI++) {
              if (oI === h || adj[oI].indexOf(h) >= 0) continue;
              var oEl = String(atoms[oI].el || "");
              if ((oEl === "H" || oEl === "h")) {
                var oPar = heavyParOf(oI);
                if (oPar === h || (oPar >= 0 && adj[h].indexOf(oPar) >= 0)) continue;
              }
              var oD = Math.hypot(cx - atoms[oI].x, cy - atoms[oI].y);
              if (oD < mBest) { mBest = oD; mOff = oI; }
            }
          }
          if (md > bestD) { bestD = md; bestX = cx; bestY = cy; }
          if (md >= SEPN) break;
          // Symmetric splay (first colliding gap only): when the offender is
          // a placed H, rotate it and the candidate apart by equal and
          // opposite steps around their own parents (bond lengths kept), so
          // both stay near their ideal sectors instead of one jumping sides.
          // First clearing pair wins; otherwise the gap loop continues.
          if (!splayed && gI === 0 && mOff >= 0) {
            var oEl2 = String(atoms[mOff].el || "");
            var oPar2 = heavyParOf(mOff);
            if ((oEl2 === "H" || oEl2 === "h") && oPar2 >= 0) {
              var aA0 = Math.atan2(atoms[mOff].y - atoms[oPar2].y, atoms[mOff].x - atoms[oPar2].x);
              var aB0 = gaps[0].a;
              var steps = [5, 10, 15, 20, 30, 45], sDone = false;
              for (var sI = 0; sI < steps.length && !sDone; sI++) {
                var rad = steps[sI] * Math.PI / 180;
                var pairs = [[1, -1], [-1, 1]];
                for (var pI = 0; pI < pairs.length && !sDone; pI++) {
                  var ax = atoms[oPar2].x + HLEN * Math.cos(aA0 + pairs[pI][0] * rad);
                  var ay = atoms[oPar2].y + HLEN * Math.sin(aA0 + pairs[pI][0] * rad);
                  var bx = atoms[h].x + HLEN * Math.cos(aB0 + pairs[pI][1] * rad);
                  var by = atoms[h].y + HLEN * Math.sin(aB0 + pairs[pI][1] * rad);
                  var cA = minClear(ax, ay, oPar2), cB = minClear(bx, by, h);
                  // A moved: exclude the candidate spot itself is unnecessary
                  // (B not placed yet); but A must also clear B's new spot.
                  var cAB = Math.hypot(ax - bx, ay - by);
                  var cMin = Math.min(cA, cB, cAB);
                  if (cMin > bestD) { bestD = cMin; bestX = bx; bestY = by; }
                  if (cMin >= SEPN) {
                    atoms[mOff].x = ax; atoms[mOff].y = ay;
                    bestX = bx; bestY = by; bestD = cMin;
                    sDone = true;
                  }
                }
              }
              splayed = true;
              if (sDone) break;
            }
          }
        }
        // Last resort: every gap placement collided. Scan the full circle in
        // 15° steps, avoiding angles already used by geminal H, and keep the
        // clearest spot (dense branched skeletons).
        if (bestD < SEPN) {
          var _usedAng = [];
          for (var _ui = 0; _ui < atoms.length; _ui++) {
            if (String(atoms[_ui].el) !== "H") continue;
            if (adj[_ui] && adj[_ui].indexOf(h) >= 0) {
              _usedAng.push(Math.atan2(atoms[_ui].y - atoms[h].y, atoms[_ui].x - atoms[h].x));
            }
          }
          for (var _fa = 0; _fa < 24; _fa++) {
            var _fang = (_fa * Math.PI) / 12;
            var _dup = false;
            for (var _uj = 0; _uj < _usedAng.length; _uj++) {
              var _dd = Math.abs(Math.atan2(Math.sin(_fang - _usedAng[_uj]), Math.cos(_fang - _usedAng[_uj])));
              if (_dd < 0.45) { _dup = true; break; }
            }
            if (_dup) continue;
            var _fcx = atoms[h].x + HLEN * Math.cos(_fang);
            var _fcy = atoms[h].y + HLEN * Math.sin(_fang);
            var _fmd = minClear(_fcx, _fcy, h);
            // Scan the whole circle: the first acceptable sector is often a
            // barely-clearing squeeze between two neighbours, while a much
            // clearer one exists further round.
            if (_fmd > bestD) { bestD = _fmd; bestX = _fcx; bestY = _fcy; }
          }
        }
        atoms.push({ x: bestX, y: bestY, el: "H", parentSourceIndex: h + 1 });
        var ni = atoms.length - 1;
        adj[h].push(ni); adj.push([h]);
        bonds.push([h + 1, ni + 1, 1, "  0", "  0  0"]);
      }
    }
    // Native fully explicit display removes SUP label records after the strict
    // transform guard. The data-preserving generator keeps membership by default.
    if (options && options.expandSuperatoms) {
      m.properties = [];
      m.mLines = fDropMolSGroups(m.mLines);
    }
    return fWriteMolV2000(m.head, atoms, bonds, m);
  } catch (e) { return null; }
}

// School-form condensed layout: main chain collinear (MOLGEN_CC_LEN spacing,
// the stored-condensed convention), branches orthogonal alternating sides, sp
// centers stay on the line like the stored files. H atoms are dropped
// (condensed = heavy only). Chain entries are 1-based numbers into the source
// MOL's atom list (engine mainChainAtomsList of the same drawing).
function fLinearizeMol(text, chain) {
  try {
    var m = fParseMolV2000(text);
    if (!fMolCanTransform2D(m, true)) return null;
    if (!Array.isArray(chain) || !chain.length) return null;
    var n = m.atoms.length;
    var map = {}, order = [];
    for (var i = 0; i < n; i++) {
      if (!fIsHeavyEl2D(m.atoms[i].el)) continue;
      map[i + 1] = order.length;
      order.push(i);
    }
    if (!order.length) return null;
    var ch = [];
    for (var c = 0; c < chain.length; c++) {
      var a0 = (chain[c] | 0) - 1;
      if (a0 >= 0 && a0 < n && map[a0 + 1] != null) ch.push(a0);
    }
    if (!ch.length) return null;
    var adj = [];
    for (var h0 = 0; h0 < n; h0++) adj[h0] = [];
    for (var b = 0; b < m.bonds.length; b++) {
      var bb = m.bonds[b];
      var x = bb[0] - 1, y = bb[1] - 1;
      if (x < 0 || y < 0 || x >= n || y >= n) continue;
      if (map[x + 1] == null || map[y + 1] == null) continue;
      adj[x].push(y); adj[y].push(x);
    }
    var DX = MOLGEN_CC_LEN, DY = MOLGEN_CC_LEN;
    var pos = {}, inChain = {};
    for (var k = 0; k < ch.length; k++) { inChain[ch[k]] = true; pos[ch[k]] = { x: k * DX, y: 0 }; }
    var visited = {};
    for (var kc = 0; kc < ch.length; kc++) visited[ch[kc]] = true;
    // Queue: {node, x, y, dx, dy} — first continuation keeps direction,
    // extra forks try +90/-90 first, then diagonal relief (depiction-only).
    // Terminal chain atoms lean their branches outward (±x): without this,
    // end-group branches sit exactly above the anchor and geometry-based
    // tests (e.g. HOOC-vs-COOH orientation) tie instead of deciding.
    // Ether links (R-O-R) go fully horizontal from terminal atoms so C-O-C
    // stays linear instead of kinking the R groups orthogonal.
    // Overlap guard: quantized occupancy of placed atoms. Two methyls of
    // the same tert-butyl centre used to receive the identical +90° rotation
    // (perfect overlap); adjacent bulky branches could also land on each
    // other. Candidates closer than LIN_MINSEP to a placed non-parent atom
    // fall through to the next fallback angle (orthogonal first, diagonal
    // relief next), so clean molecules keep byte-identical coords and only
    // colliding placements move.
    var LIN_MINSEP = 0.3 * DX;
    // Claimed = queued but not yet placed (siblings pushed in the same
    // batch are invisible to pos until popped — without this, two methyls of
    // one tert-butyl centre both pass the check and land identically).
    var _claimed = {};
    var _linHit = function (x, y, selfNode, parentNode) {
      try {
        for (var _k in pos) {
          if (!Object.prototype.hasOwnProperty.call(pos, _k)) continue;
          var _ni = parseInt(_k, 10);
          if (_ni === selfNode || _ni === parentNode) continue;
          var _p = pos[_k];
          var _ddx = _p.x - x, _ddy = _p.y - y;
          if ((_ddx * _ddx + _ddy * _ddy) < LIN_MINSEP * LIN_MINSEP) return true;
        }
        for (var _q in _claimed) {
          if (!Object.prototype.hasOwnProperty.call(_claimed, _q)) continue;
          var _qi = parseInt(_q, 10);
          if (_qi === selfNode || _qi === parentNode) continue;
          var _c = _claimed[_q];
          var _edx = _c.x - x, _edy = _c.y - y;
          if ((_edx * _edx + _edy * _edy) < LIN_MINSEP * LIN_MINSEP) return true;
        }
      } catch (eH) {}
      return false;
    };
    // Rotate a unit direction by degrees (length-preserving; diagonal
    // fallbacks use 0.7071 so every bond stays MOLGEN_CC_LEN).
    var _linRot = function (dx, dy, deg) {
      try {
        var r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
        return [dx * c - dy * s, dx * s + dy * c];
      } catch (eR) { return [dx, dy]; }
    };
    var queue = [];
    // Stagger: neighbouring chain atoms open opposite sides when both carry
    // non-ether branches, so adjacent tert-butyl centres never start on top
    // of each other. Isolated branches keep the historical -1 start.
    var _nextParity = 0;
    for (var ci = 0; ci < ch.length; ci++) {
      var c0 = ch[ci], sideCount = 0, etherDone = false, placedHere = 0;
      var lean = 0;
      if (ci === 0) lean = -0.5;
      else if (ci === ch.length - 1) lean = 0.5;
      var _startPar = _nextParity;
      for (var nb = 0; nb < adj[c0].length; nb++) {
        var br = adj[c0][nb];
        if (visited[br]) continue;
        // A terminal degree-two sp center continues the parent axis, even
        // when its triple-bonded neighbor (e.g. nitrile N) is off the carbon
        // parent. Orthogonal branch placement would bend C-C≡N by 90°.
        var terminalSp = ch.length > 1 && (ci === 0 || ci === ch.length - 1) &&
          adj[c0].length === 2 && m.bonds.some(function (bond) {
            return bond[2] === 3 && (bond[0] === c0 + 1 || bond[1] === c0 + 1);
          });
        if (terminalSp) {
          var outward = ci === 0 ? -1 : 1;
          queue.push({ node: br, x: (ci + outward) * DX, y: 0, dx: outward, dy: 0 });
          _claimed[br] = { x: (ci + outward) * DX, y: 0 };
          continue;
        }
        var isEtherLink = false;
        try {
          if ((ci === 0 || ci === ch.length - 1) && !etherDone &&
              String(m.atoms[br].el || '').toUpperCase() === 'O' && adj[br].length === 2) {
            var carbonNeighbors = 0;
            for (var oi = 0; oi < adj[br].length; oi++) {
              if (String(m.atoms[adj[br][oi]].el || '').toUpperCase() === 'C') carbonNeighbors++;
            }
            if (carbonNeighbors === 2) isEtherLink = true;
          }
        } catch (eEl) { isEtherLink = false; }
        if (isEtherLink) {
          var _dir = (ci === 0) ? -1 : 1;
          queue.push({ node: br, x: ci * DX + _dir * DX, y: 0, dx: _dir, dy: 0, p: c0 });
          try { _claimed[br] = { x: ci * DX + _dir * DX, y: 0 }; } catch (eCl2) {}
          etherDone = true;
          continue;
        }
        var side = (((sideCount + _startPar) % 2) === 0) ? -1 : 1;
        sideCount++;
        // Orthogonal first; on collision try the opposite side, then the two
        // diagonals (length-preserving). First non-colliding wins.
        // Bond-length-preserving branch offsets: every candidate is a unit
        // vector from the chain atom, so even the terminal "lean" keeps the
        // full heavy bond length (1.17) instead of 1.118×.
        var _unit = function (vx, vy) {
          var l = Math.sqrt(vx * vx + vy * vy) || 1;
          return [vx / l, vy / l];
        };
        var _u1 = _unit(lean, side);
        var _u2 = _unit(lean, -side);
        var _u3 = _unit(lean + 0.7071, side * 0.7071);
        var _u4 = _unit(lean - 0.7071, side * 0.7071);
        var _cands = [
          [ci * DX + _u1[0] * DX, _u1[1] * DY, 0, side],
          [ci * DX + _u2[0] * DX, _u2[1] * DY, 0, -side],
          [ci * DX + _u3[0] * DX, _u3[1] * DY, 0.7071, side * 0.7071],
          [ci * DX + _u4[0] * DX, _u4[1] * DY, -0.7071, side * 0.7071]
        ];
        var _pick = _cands[0];
        for (var _qi = 0; _qi < _cands.length; _qi++) {
          if (!_linHit(_cands[_qi][0], _cands[_qi][1], br, c0)) { _pick = _cands[_qi]; break; }
          _pick = _cands[_qi];
        }
        queue.push({ node: br, x: _pick[0], y: _pick[1], dx: _pick[2], dy: _pick[3], p: c0 });
        try { _claimed[br] = { x: _pick[0], y: _pick[1] }; } catch (eCl) {}
        placedHere++;
      }
      _nextParity = (placedHere > 0) ? (_startPar ^ 1) : 0;
    }
    while (queue.length) {
      var it = queue.shift();
      if (visited[it.node]) continue;
      try { delete _claimed[it.node]; } catch (eDc) {}
      // Pop-time recheck: a collider may have been placed after this item
      // was queued (e.g. the neighbour branch centre). Relocate through the
      // same fallback list before committing.
      if (typeof it.p !== "undefined" && _linHit(it.x, it.y, it.node, it.p)) {
        var _re = false;
        for (var _ri = 0; _ri < 8; _ri++) {
          var _rdeg = [0, 90, -90, 45, -45, 135, -135, 180][_ri];
          var _rrv = _linRot(it.dx, it.dy, _rdeg);
          var _rcx = pos[it.p].x + _rrv[0] * DX, _rcy = pos[it.p].y + _rrv[1] * DY;
          if (!_linHit(_rcx, _rcy, it.node, it.p)) {
            it.x = _rcx; it.y = _rcy; it.dx = _rrv[0]; it.dy = _rrv[1];
            _re = true;
            break;
          }
        }
        if (!_re) { /* keep queued coords: overlap beats dropping the atom */ }
      }
      visited[it.node] = true;
      pos[it.node] = { x: it.x, y: it.y };
      // Fan-out: first child continues straight; each extra fork prefers
      // +90°, -90°, then ±45° diagonals, +135/-135, 180°. Every extra scans
      // the same fallback list against occupancy, so the second tert-butyl
      // methyl no longer duplicates the first — it takes -90° (or diagonal
      // relief when both orthogonals are taken). Single/double-child nodes
      // keep their historical coords (straight / +90°) when uncollided.
      var _kids = [];
      for (var w = 0; w < adj[it.node].length; w++) {
        var cand = adj[it.node][w];
        if (visited[cand]) continue;
        _kids.push(cand);
      }
      for (var ki = 0; ki < _kids.length; ki++) {
        var _done = false;
        // First child: straight unless occupied; extras: alternate +90/-90
        // first (historical), diagonals on collision.
        var _order = (ki === 0) ? [0, 90, -90, 45, -45, 135, -135, 180] : [90, -90, 45, -45, 135, -135, 0, 180];
        // Avoid re-offering the exact angle an earlier sibling just took:
        // occupancy catches it anyway (dist 0), this just orders better.
        for (var fi = 0; fi < _order.length; fi++) {
          var _deg = _order[fi];
          var _rv = _linRot(it.dx, it.dy, _deg);
          var _cx = it.x + _rv[0] * DX, _cy = it.y + _rv[1] * DY;
          if (!_linHit(_cx, _cy, _kids[ki], it.node)) {
            queue.push({ node: _kids[ki], x: _cx, y: _cy, dx: _rv[0], dy: _rv[1], p: it.node });
            try { _claimed[_kids[ki]] = { x: _cx, y: _cy }; } catch (eCl3) {}
            _done = true;
            break;
          }
        }
        if (!_done) {
          var _rvf = _linRot(it.dx, it.dy, (ki === 0) ? 0 : 90);
          queue.push({ node: _kids[ki], x: it.x + _rvf[0] * DX, y: it.y + _rvf[1] * DY, dx: _rvf[0], dy: _rvf[1], p: it.node });
          try { _claimed[_kids[ki]] = { x: it.x + _rvf[0] * DX, y: it.y + _rvf[1] * DY }; } catch (eCl4) {}
        }
      }
    }
    var atoms = [], newIdx = {};
    for (var o = 0; o < order.length; o++) {
      var oi = order[o];
      var pp = pos[oi] || { x: m.atoms[oi].x, y: m.atoms[oi].y };
      newIdx[oi + 1] = atoms.length + 1;
      atoms.push(fCopyMolAtom2D(m.atoms[oi], pp.x, pp.y));
    }
    var bonds = [];
    for (var j = 0; j < m.bonds.length; j++) {
      var bj = m.bonds[j];
      if (newIdx[bj[0]] && newIdx[bj[1]]) bonds.push(fCopyMolBond2D(bj, newIdx[bj[0]], newIdx[bj[1]]));
    }
    return fWriteMolV2000(m.head, atoms, bonds, m);
  } catch (e) { return null; }
}

// Scientific zigzag layout (university skeletal form): chain walk with
// alternating ±30° segments at uniform bond lengths, triple bonds kept
// collinear like the stored files, branches bisecting the external angle.
// Heavy atoms only; chain entries are 1-based numbers into the source MOL.
// Deterministic fallback when JSME cannot lay out SMILES in this build.
function fZigzagMol(text, chain) {
  try {
    var m = fParseMolV2000(text);
    if (!fMolCanTransform2D(m, true)) return null;
    if (!Array.isArray(chain) || !chain.length) return null;
    var n = m.atoms.length;
    var map = {}, order = [];
    for (var i = 0; i < n; i++) {
      if (!fIsHeavyEl2D(m.atoms[i].el)) continue;
      map[i + 1] = order.length;
      order.push(i);
    }
    if (!order.length) return null;
    var ch = [];
    for (var c = 0; c < chain.length; c++) {
      var a0 = (chain[c] | 0) - 1;
      if (a0 >= 0 && a0 < n && map[a0 + 1] != null) ch.push(a0);
    }
    if (!ch.length) return null;
    var adj = [], ord = {};
    for (var h0 = 0; h0 < n; h0++) adj[h0] = [];
    for (var b = 0; b < m.bonds.length; b++) {
      var bb = m.bonds[b];
      var x = bb[0] - 1, y = bb[1] - 1;
      if (x < 0 || y < 0 || x >= n || y >= n) continue;
      if (map[x + 1] == null || map[y + 1] == null) continue;
      adj[x].push(y); adj[y].push(x);
      var k = (x < y) ? x + "-" + y : y + "-" + x;
      if (!ord[k] || ord[k] < bb[2]) ord[k] = bb[2];
    }
    var bo = function (a, c) {
      var kk = (a < c) ? a + "-" + c : c + "-" + a;
      return ord[kk] || 1;
    };
    // This tree layout cannot safely reconstruct ring closure or disconnected
    // fragments. Reject those inputs instead of stretching an unvisited edge.
    var reached = {}, todo = [ch[0]], heavyBonds = 0;
    while (todo.length) {
      var node = todo.pop(); if (reached[node]) continue;
      reached[node] = true;
      adj[node].forEach(function (v) { if (!reached[v]) todo.push(v); });
    }
    order.forEach(function (v) { heavyBonds += adj[v].length; });
    if (Object.keys(reached).length !== order.length || heavyBonds !== 2 * (order.length - 1) ||
        ch.length !== chain.length || new Set(ch).size !== ch.length ||
        ch.some(function (v, i) { return i && adj[ch[i - 1]].indexOf(v) < 0; })) return null;
    var L = MOLGEN_CC_LEN, CX = L * 0.8660254, CY = L * 0.5;
    var norm2 = function (vx, vy) {
      var l = Math.sqrt(vx * vx + vy * vy);
      if (!(l > 1e-9)) return null;
      return { x: vx / l, y: vy / l };
    };
    var pos = {}, visited = {}, segDir = {};
    pos[ch[0]] = { x: 0, y: 0 }; visited[ch[0]] = true;
    var sgn = -1, pdx = CX, pdy = CY, prevTriple = false;
    for (var k = 1; k < ch.length; k++) {
      var oPrev = bo(ch[k - 1], ch[k]);
      if (oPrev === 3 || prevTriple) { /* keep direction (sp collinear) */ }
      else { sgn = -sgn; pdx = CX; pdy = sgn * CY; }
      prevTriple = (oPrev === 3);
      pos[ch[k]] = { x: pos[ch[k - 1]].x + pdx, y: pos[ch[k - 1]].y + pdy };
      visited[ch[k]] = true;
      segDir[k] = { x: pdx, y: pdy };
    }
    // Branch directions from chain atoms (external-angle bisector).
    var queue = [];
    for (var ci = 0; ci < ch.length; ci++) {
      var c0 = ch[ci], usedC = 0;
      var dIn = (ci > 0) ? segDir[ci] : null;
      var dOut = (ci < ch.length - 1) ? segDir[ci + 1] : null;
      for (var nb = 0; nb < adj[c0].length; nb++) {
        var br = adj[c0][nb];
        if (visited[br]) continue;
        var bd;
        if (!dIn && !dOut) { bd = { x: 1, y: 0 }; }
        else if (!dIn) { bd = norm2(-dOut.x, -dOut.y) || { x: -1, y: 0 }; }
        else if (!dOut) { bd = norm2(dIn.x, dIn.y) || { x: 1, y: 0 }; }
        else {
          var fx = dIn.x - dOut.x, fy = dIn.y - dOut.y;
          bd = norm2(fx, fy);
          if (!bd) { bd = norm2(-dOut.y, dOut.x) || { x: 0, y: 1 }; }
        }
        if (usedC > 0) {
          var r2 = (usedC % 2 === 1) ? 1 : -1;
          bd = norm2(-bd.y * r2, bd.x * r2) || bd;
        }
        // Endpoint dIn carries a bond vector of length L, not a unit vector.
        // Normalize every branch direction before multiplying by L below.
        bd = norm2(bd.x, bd.y);
        if (!bd) return null;
        usedC++;
        queue.push({ node: br, fx: c0, dx: bd.x, dy: bd.y, rot: 0 });
      }
    }
    while (queue.length) {
      var it = queue.shift();
      if (visited[it.node]) continue;
      visited[it.node] = true;
      var Pp = pos[it.fx] || m.atoms[it.fx];
      pos[it.node] = { x: Pp.x + it.dx * L, y: Pp.y + it.dy * L };
      var kids = 0;
      for (var w = 0; w < adj[it.node].length; w++) {
        var cand = adj[it.node][w];
        if (visited[cand]) continue;
        var nd;
        if (kids === 0) { nd = { x: it.dx, y: it.dy }; }
        else {
          var rr = (kids % 2 === 1) ? 1 : -1;
          nd = norm2(-it.dy * rr, it.dx * rr) || { x: -it.dx, y: -it.dy };
        }
        kids++;
        queue.push({ node: cand, fx: it.node, dx: nd.x, dy: nd.y });
      }
    }
    // The first continuation of an off-parent subtree used to stay straight.
    // Correct only the affected degree-two pivot by rotating an entire side:
    // all generated bond lengths and every other local angle remain invariant.
    function turn(ids, pivot, angle) {
      var co = Math.cos(angle), si = Math.sin(angle);
      ids.forEach(function (v) {
        var x = pos[v].x - pivot.x, y = pos[v].y - pivot.y;
        pos[v] = { x: pivot.x + x * co - y * si, y: pivot.y + x * si + y * co };
      });
    }
    function cross(p, a, b, c) {
      return (p[b].x - p[a].x) * (p[c].y - p[a].y) - (p[b].y - p[a].y) * (p[c].x - p[a].x);
    }
    function crossing(p, a, b, c, d) {
      return cross(p, a, b, c) * cross(p, a, b, d) < -1e-10 &&
        cross(p, c, d, a) * cross(p, c, d, b) < -1e-10;
    }
    function atomBondDistance(p, i, a, b) {
      var dx = p[b].x - p[a].x, dy = p[b].y - p[a].y, length = dx * dx + dy * dy;
      var t = length ? Math.max(0, Math.min(1, ((p[i].x - p[a].x) * dx + (p[i].y - p[a].y) * dy) / length)) : 0;
      return Math.hypot(p[i].x - p[a].x - t * dx, p[i].y - p[a].y - t * dy);
    }
    var edges = m.bonds.filter(function (b) { return map[b[0]] != null && map[b[1]] != null; })
      .map(function (b) { return [b[0] - 1, b[1] - 1]; });
    function safe(previous) {
      for (var i = 0; i < order.length; i++) for (var j = 0; j < i; j++) {
        var a = order[i], b = order[j];
        if (adj[a].indexOf(b) >= 0) continue;
        var old = Math.hypot(previous[a].x - previous[b].x, previous[a].y - previous[b].y);
        var now = Math.hypot(pos[a].x - pos[b].x, pos[a].y - pos[b].y);
        if (now < L * 0.45 && now < old - 1e-6) return false;
      }
      for (var e = 0; e < edges.length; e++) {
        var a = edges[e][0], b = edges[e][1];
        for (var j = 0; j < order.length; j++) {
          var v = order[j]; if (v === a || v === b) continue;
          var old = atomBondDistance(previous, v, a, b), now = atomBondDistance(pos, v, a, b);
          if (now < L * 0.12 && now < old - 1e-6) return false;
        }
        for (var d = 0; d < e; d++) {
          var c = edges[d][0], q = edges[d][1];
          if (a === c || a === q || b === c || b === q) continue;
          if (crossing(pos, a, b, c, q) && !crossing(previous, a, b, c, q)) return false;
        }
      }
      return true;
    }
    for (var at = 0; at < order.length; at++) {
      var center = order[at], el = m.atoms[center].el;
      if (adj[center].length !== 2 || (el !== 'C' && el !== 'O')) continue;
      var ns = adj[center], orders = ns.map(function (v) { return bo(center, v); });
      if (el === 'O' && (m.atoms[center].charge || orders.some(function (v) { return v !== 1; }))) return null;
      if (el === 'C' && orders[0] + orders[1] > 4) return null;
      var sp = el === 'C' && (orders.indexOf(3) >= 0 || (orders[0] === 2 && orders[1] === 2));
      var target = sp ? Math.PI : 2 * Math.PI / 3;
      var sides = ns.map(function (start) {
        var seen = {}, ids = [], todo = [start]; seen[center] = true;
        while (todo.length) {
          var v = todo.pop(); if (seen[v]) continue;
          seen[v] = true; ids.push(v);
          adj[v].forEach(function (q) { if (!seen[q]) todo.push(q); });
        }
        return { start: start, ids: ids };
      });
      // Keep C1 and as much of the resolved parent as possible fixed.
      sides.sort(function (a, b) {
        return Number(a.ids.indexOf(ch[0]) >= 0) - Number(b.ids.indexOf(ch[0]) >= 0) ||
          a.ids.filter(function (v) { return ch.indexOf(v) >= 0; }).length -
          b.ids.filter(function (v) { return ch.indexOf(v) >= 0; }).length || a.ids.length - b.ids.length;
      });
      var moving = sides[0], fixed = ns[0] === moving.start ? ns[1] : ns[0], pivot = pos[center];
      if (moving.ids.indexOf(fixed) >= 0) return null;
      var from = Math.atan2(pos[moving.start].y - pivot.y, pos[moving.start].x - pivot.x);
      var base = Math.atan2(pos[fixed].y - pivot.y, pos[fixed].x - pivot.x);
      var choices = [target, -target].map(function (t) { return Math.atan2(Math.sin(base + t - from), Math.cos(base + t - from)); });
      choices.sort(function (a, b) { return Math.abs(a) - Math.abs(b); });
      if (Math.abs(choices[0]) < 1e-7) continue;
      var previous = {};
      order.forEach(function (v) { previous[v] = { x: pos[v].x, y: pos[v].y }; });
      var repaired = false;
      for (var trial = 0; trial < choices.length; trial++) {
        order.forEach(function (v) { pos[v] = { x: previous[v].x, y: previous[v].y }; });
        turn(moving.ids, pivot, choices[trial]);
        if (safe(previous)) { repaired = true; break; }
      }
      // An unsafe generated layout is not a successful deterministic rung.
      if (!repaired) return null;
    }
    var atoms = [], newIdx = {};
    for (var o = 0; o < order.length; o++) {
      var oi = order[o];
      var pp = pos[oi] || { x: m.atoms[oi].x, y: m.atoms[oi].y };
      newIdx[oi + 1] = atoms.length + 1;
      atoms.push(fCopyMolAtom2D(m.atoms[oi], pp.x, pp.y));
    }
    var bonds = [];
    for (var j = 0; j < m.bonds.length; j++) {
      var bj = m.bonds[j];
      if (newIdx[bj[0]] && newIdx[bj[1]]) bonds.push(fCopyMolBond2D(bj, newIdx[bj[0]], newIdx[bj[1]]));
    }
    return fWriteMolV2000(m.head, atoms, bonds, m);
  } catch (e) { return null; }
}

// ── fGuessName ────────────────────────────────────────────────────────────

// Τοπικό προσχέδιο v59.21: δύο ανεξάρτητες ανθρακικές πλευρές μονοεστέρα.
// Οι δείκτες στο δημόσιο αποτέλεσμα αριθμούνται από το 1, όπως στο MOL/SDF.
let unsaturatedEsterResult = null;

function fGetUnsaturatedEsterAnalysis() {
    return unsaturatedEsterResult && currentMolName === unsaturatedEsterResult.greek ? unsaturatedEsterResult : null;
}

const esterCandidateStems = {
    gr: ["", "μεθ", "αιθ", "προπ", "βουτ", "πεντ", "εξ", "επτ", "οκτ", "εννε", "δεκ"],
    en: ["", "meth", "eth", "prop", "but", "pent", "hex", "hept", "oct", "non", "dec"]
};

function fEsterCandidateGraph(molText) {
    const mol = fParseMolV2000(molText);
    if (!mol) fDeclineNaming("απαιτείται πλήρης εγγραφή MOL V2000 για έλεγχο ταυτότητας και φορτίων");
    const elements = [null, ...mol.atoms.map(a => a.el === "[C]" ? "C" : a.el)];
    const adjacent = elements.map(() => []);
    const edges = mol.bonds.map(([a,b,order], i) => {
        const edge = {id:i+1, atoms:[a,b], order};
        adjacent[a].push({to:b, edge});
        adjacent[b].push({to:a, edge});
        return edge;
    });
    return {mol, elements, adjacent, edges};
}

function fEsterCandidateGroups(graph) {
    const {elements, adjacent} = graph;
    const groups = [];
    for (let bridge = 1; bridge < elements.length; bridge++) {
        const ns = adjacent[bridge];
        if (elements[bridge] !== "O" || ns.length !== 2 ||
            !ns.every(n => elements[n.to] === "C" && n.edge.order === 1)) continue;
        for (const n of ns) {
            for (const x of adjacent[n.to]) {
                if (elements[x.to] === "O" && x.edge.order === 2) {
                    groups.push({carbonylC:n.to, carbonylO:x.to, bridgeO:bridge,
                        attachment:ns.find(other => other !== n).to});
                }
            }
        }
    }
    return groups;
}

function fEsterCandidateHasAtomConditions(graph) {
    return graph.mol.atoms.some(a => a.valence !== 0 || a.hydrogenCount !== 0 || Number(a.sourceLine.slice(51, 54)) !== 0);
}

function fEsterCandidateCheckAtomStates(graph, checkExtensions = fEsterCandidateHasAtomConditions(graph)) {
    const {mol, elements, edges, adjacent} = graph;
    if (mol.atoms.some(a => a.charge !== 0 || a.radical || a.isotope || a.massDifference))
        fDeclineNaming("φορτισμένος, ισοτοπικά χαρακτηρισμένος ή ριζικός εστέρας");
    const normalValence = {C:4, O:2, H:1};
    if (elements.slice(1).some(el => !Object.hasOwn(normalValence, el)) ||
        edges.some(edge => ![1, 2, 3].includes(edge.order)) ||
        Number(mol.countsLine.slice(6, 9)) !== 0 ||
        mol.mLines.some(line => /^M  (ALS|SUB|UNS|RBC)\b/.test(line)))
        fDeclineNaming("μη υποστηριζόμενο στοιχείο, δεσμός ή περιορισμός ερωτήματος MOL");
    // Ερμηνεύουμε τα πεδία H μόνο σε πλήρως προσδιορισμένο CTAB. Τα γνωστά M CHG/ISO/RAD
    // έχουν ήδη αναγνωσθεί. Τα πεδία δεδομένων SDF μετά το M END είναι ανεξάρτητα.
    if (checkExtensions && (mol.properties.length ||
        mol.atoms.some(a => [45, 63, 66].some(i => Number(a.sourceLine.slice(i, i + 3)) !== 0)) ||
        mol.bonds.some(b => [15, 18].some(i => Number(b.sourceLine.slice(i, i + 3)) !== 0))))
        fDeclineNaming("μη υποστηριζόμενη πρόσθετη συνθήκη στην εγγραφή MOL με ρητή δήλωση σθένους ή H");
    for (const atom of mol.atoms) {
        const id = atom.sourceIndex;
        const valence = normalValence[elements[id]];
        if ([42, 48, 51].some(i => !/^ *\d* *$/.test(atom.sourceLine.slice(i, i + 3))))
            fDeclineNaming("μη ακέραια μορφή κωδικού σθένους ή πλήθους H στο αρχείο MOL");
        if (atom.valence !== 0 && atom.valence !== valence)
            fDeclineNaming("μη κανονικό ρητό σθένος στο αρχείο MOL");
        const hCount = atom.hydrogenCount;
        const hZero = Number(atom.sourceLine.slice(51, 54));
        if (!Number.isInteger(hCount) || hCount < 0 || hCount > 5 || (hZero !== 0 && hZero !== 1))
            fDeclineNaming("άγνωστος κωδικός πλήθους H στην εγγραφή MOL");
        if (hCount === 0 && hZero === 0 && atom.valence === 0) continue;
        const neighbors = adjacent[id];
        const implicitH = valence - neighbors.reduce((sum, n) => sum + n.edge.order, 0);
        // V2000 hhh: H0 αποκλείει επιπλέον H. Hn απαιτεί τουλάχιστον n επιπλέον των σχεδιασμένων H.
        // V2000 HHH=1: η παλαιά σήμανση απαγορεύει H στο συγκεκριμένο άτομο.
        if (implicitH < 0 || (hCount === 1 && implicitH !== 0) ||
            (hCount >= 2 && implicitH < hCount - 1) ||
            (hZero === 1 && (implicitH !== 0 || neighbors.some(n => elements[n.to] === "H"))))
            fDeclineNaming("ασυμβατό σθένος ή πλήθος H στο άτομο " + id + " της εγγραφής MOL");
    }
}

function fEsterCandidateValidate(graph, groups, checkExtensions) {
    const {mol, elements, edges, adjacent} = graph;
    if (groups.length !== 1 || elements.filter(el => el === "O").length !== 2)
        fDeclineNaming("απαιτείται ακριβώς μία εστερική ομάδα χωρίς πρόσθετα ετεροάτομα");
    fEsterCandidateCheckAtomStates(graph, checkExtensions);
    for (let i = 1; i < elements.length; i++) {
        const valence = adjacent[i].reduce((total,n) => total + n.edge.order, 0);
        if (!["C","H","O"].includes(elements[i]) ||
            (elements[i] === "C" && (valence < 1 || valence > 4)) ||
            (elements[i] === "O" && valence !== 2) ||
            (elements[i] === "H" && (valence !== 1 || elements[adjacent[i][0].to] !== "C")))
            fDeclineNaming("στοιχείο ή σθένος εκτός πεδίου μονοεστέρα");
    }
    if (edges.some(e => ![1,2,3].includes(e.order)))
        fDeclineNaming("μη υποστηριζόμενη τάξη δεσμού");
    const seen = new Set(), stack = [groups[0].carbonylC];
    while (stack.length) {
        const current = stack.pop();
        if (seen.has(current)) continue;
        seen.add(current);
        for (const n of adjacent[current]) if (!seen.has(n.to)) stack.push(n.to);
    }
    if (seen.size !== mol.atoms.length || edges.length !== mol.atoms.length - 1)
        fDeclineNaming("ο εστέρας πρέπει να είναι συνεκτικός και άκυκλος");
}

// Σε επικυρωμένο άκυκλο μονοεστέρα το καρβονυλικό C ορίζει μοναδική ρίζα.
// Η ταξινομημένη περιγραφή του δέντρου κρατά στοιχεία και τάξεις δεσμών,
// ανεξάρτητα από τη σειρά αποθήκευσης και από τα ήδη σχεδιασμένα H.
function fEsterCandidateHeavyTree(graph, root) {
    function describe(id, previous) {
        const branches = graph.adjacent[id]
            .filter(n => n.to !== previous && graph.elements[n.to] !== "H")
            .map(n => n.edge.order + describe(n.to, id));
        return graph.elements[id] + "(" + branches.sort().join(",") + ")";
    }
    return describe(root, 0);
}

function fEsterCandidateSide(graph, anchor, acid) {
    const {elements, adjacent, edges} = graph;
    const carbonNeighbors = i => adjacent[i].filter(n => elements[n.to] === "C");
    const atoms = [];
    const collect = (i, parent) => {
        atoms.push(i);
        for (const n of carbonNeighbors(i)) if (n.to !== parent) collect(n.to, i);
    };
    collect(anchor, 0);
    if (atoms.length > 12) fDeclineNaming("πάνω από δώδεκα άτομα C στη μία πλευρά");
    const inSide = new Set(atoms);
    const local = edges.filter(e => e.atoms.every(id => inSide.has(id)));
    const multiple = local.filter(e => e.order > 1);
    const leaves = atoms.filter(i => carbonNeighbors(i).length <= 1);
    const candidates = [];
    function evaluate(path) {
        if (!path.includes(anchor) || (acid && path[0] !== anchor)) return;
        const position = id => path.indexOf(id) + 1;
        if (multiple.some(e => !e.atoms.every(position))) return;
        const branches = atoms.filter(i => !position(i));
        // Υποστηρίζονται απλές πλευρικές ομάδες μεθυλίου. Ένας μεγαλύτερος
        // ή μη κορεσμένος υποκαταστάτης δεν παραλείπεται από το όνομα.
        if (!branches.every(i => carbonNeighbors(i).length === 1 &&
            position(carbonNeighbors(i)[0].to) && carbonNeighbors(i)[0].edge.order === 1)) return;
        const methyl = branches.map(i => position(carbonNeighbors(i)[0].to)).sort((a,b) => a-b);
        const assigned = multiple.map(e => ({...e, locant:Math.min(...e.atoms.map(position))}))
            .sort((a,b) => a.locant-b.locant);
        const double = assigned.filter(e => e.order === 2).map(e => e.locant);
        const triple = assigned.filter(e => e.order === 3).map(e => e.locant);
        const score = [-path.length, position(anchor), ...assigned.map(e => e.locant), ...double, ...methyl];
        candidates.push({chain:path.slice(), branches, methyl, assigned, double, triple, score});
    }
    function walk(i, path) {
        const next = carbonNeighbors(i).filter(n => n.to !== path[path.length-2]);
        if (!next.length) evaluate(path);
        for (const n of next) walk(n.to, [...path,n.to]);
    }
    for (const start of (acid ? [anchor] : leaves)) walk(start, [start]);
    if (!candidates.length)
        fDeclineNaming("δεν βρέθηκε υποστηριζόμενη αλυσίδα που να περιλαμβάνει όλους τους πολλαπλούς δεσμούς και την πρόσδεση");
    function compare(a, b) {
        for (let i = 0; i < a.score.length; i++) {
            if (a.score[i] !== b.score[i]) return a.score[i] - b.score[i];
        }
        return 0;
    }
    candidates.sort(compare);
    const best = candidates[0];
    if (best.chain.length > 10 || best.methyl.length > 4 || best.double.length > 3 || best.triple.length > 3 ||
        (best.double.length && best.triple.length && best.double.length + best.triple.length > 2))
        fDeclineNaming("μήκος αλυσίδας ή συνδυασμός πολλαπλών δεσμών και υποκαταστατών εκτός πεδίου");
    const position = id => best.chain.indexOf(id) + 1;
    const bonds = local.map(e => ({...e, locant:e.atoms.every(position) ? Math.min(...e.atoms.map(position)) : null}));
    return {atoms, chain:best.chain, equivalentChains:candidates.filter(c => !compare(c,best)).map(c => c.chain),
        bonds, multipleBonds:bonds.filter(e => e.order > 1), double:best.double, triple:best.triple,
        methyl:best.methyl, branchAtoms:best.branches, attachment:anchor, attachmentLocant:position(anchor)};
}

function fEsterCandidateWords(side, acid) {
    const n = side.chain.length;
    const root = esterCandidateStems.gr[n], stem = esterCandidateStems.en[n];
    const doubles = side.double, triples = side.triple;
    const preGr = ["","","δι","τρι","τετρα"];
    const preEn = ["","","di","tri","tetra"];
    const substituent = side.methyl.length ? side.methyl.join(",")+"-" : "";
    const branchesGR = substituent ? substituent+preGr[side.methyl.length]+"μεθυλο" : "";
    const branchesEN = substituent ? substituent+preEn[side.methyl.length]+"methyl" : "";
    const loc = side.attachmentLocant;
    const d = doubles.length, t = triples.length;
    let eng = stem;
    if (d || t) {
        if (Math.max(d,t) > 1) eng += "a";
        if (d) eng += "-" + doubles.join(",") + "-" + preEn[d] + "en";
        if (t) eng += "-" + triples.join(",") + "-" + preEn[t] + "yn";
    } else eng += "an";
    if (acid) {
        const doubleInfix = d ? preGr[d]+"εν" : "";
        const tripleInfix = t ? preGr[t]+"ιν" : "";
        const many = Math.max(d,t) > 1;
        // Με έως τρία άτομα C και C1 το καρβονυλικό, μόνο ο δεσμός C2–C3
        // μπορεί να είναι πολλαπλός. Η διακλάδωση δεν αλλάζει αυτή τη θέση.
        const locantsNeeded = n > 3;
        const groupLoc = d ? doubles : triples;
        const locantPrefix = groupLoc.length && locantsNeeded ? groupLoc.join(",")+"-" : "";
        const firstInfix = doubleInfix || tripleInfix || "αν";
        const secondLoc = d && t ? "-"+triples.join(",")+"-" : "";
        const secondInfix = d && t ? tripleInfix : "";
        const parts = Array(12).fill(null);
        if (substituent) {
            parts[0] = substituent;
            parts[1] = preGr[side.methyl.length]+"μεθυλο";
        }
        if (locantPrefix) parts[4] = (substituent ? "-" : "")+locantPrefix;
        parts[5] = root+(many ? "α" : "");
        parts[6] = firstInfix;
        parts[7] = secondLoc || null;
        parts[8] = secondInfix || null;
        parts[9] = "ικός";
        const greek = parts.filter(Boolean).join("");
        const systematicEnglish = branchesEN+eng+"oate";
        const english = n === 2 && !side.methyl.length && !d && !t ? "acetate" : systematicEnglish;
        return {greek, english, systematicEnglish, parts};
    }
    const allyl = n === 3 && !side.methyl.length && loc === 1 && d === 1 && doubles[0] === 2 && !t;
    const vinyl = n === 2 && !side.methyl.length && loc === 1 && d === 1 && !t;
    let groupGR, groupEN, systemGroupEN;
    if (!d && !t && loc === 1 && !side.methyl.length) {
        groupGR = (n === 9 ? "εννεϋλ" : root+"υλ");
        groupEN = systemGroupEN = stem+"yl";
    } else if (d || t) {
        const unsatGR = root+(Math.max(d,t) > 1 ? "α" : "")+
            (d ? "-"+doubles.join(",")+"-"+preGr[d]+"εν" : "")+
            (t ? "-"+triples.join(",")+"-"+preGr[t]+"ιν" : "");
        groupGR = allyl ? "αλλυλ" : vinyl ? "βινυλ" : branchesGR+unsatGR+"-"+loc+"-υλ";
        systemGroupEN = n === 2 && !side.methyl.length ? (d ? "ethenyl" : "ethynyl") : branchesEN+eng+"-"+loc+"-yl";
        groupEN = allyl ? "allyl" : vinyl ? "vinyl" : systemGroupEN;
    } else {
        groupGR = branchesGR+root+"αν-"+loc+"-υλ";
        groupEN = systemGroupEN = branchesEN+eng+"-"+loc+"-yl";
    }
    return {greek:groupGR+"εστέρας", groupGR, english:groupEN, systematicEnglish:systemGroupEN};
}

function fAnalyseUnsaturatedEsterMol(molText) {
    const graph = fEsterCandidateGraph(molText);
    const groups = fEsterCandidateGroups(graph);
    if (!groups.length) return null;
    fEsterCandidateValidate(graph, groups);
    const hasMultiple = graph.edges.some(e => e.order > 1 && e.atoms.every(i => graph.elements[i] === "C"));
    if (!hasMultiple) return null;
    const group = groups[0];
    const acid = fEsterCandidateSide(graph, group.carbonylC, true);
    const alcohol = fEsterCandidateSide(graph, group.attachment, false);
    Object.assign(acid, fEsterCandidateWords(acid,true));
    Object.assign(alcohol, fEsterCandidateWords(alcohol,false));
    const parts = acid.parts.slice();
    parts[10] = alcohol.groupGR;
    parts[11] = "εστέρας";
    return {...group, sides:{acid,alcohol}, parts, greek:acid.greek+" "+alcohol.greek,
        english:alcohol.english+" "+acid.english, systematicEnglish:alcohol.systematicEnglish+" "+acid.systematicEnglish};
}

function fEsterCandidateCurrent() {
    const live = typeof jsmeNomeclatureApplet.molFile === "function" ? jsmeNomeclatureApplet.molFile() : "";
    const graph = fEsterCandidateGraph(live);
    // Η σχεδίαση/φόρτωση κρατά την πηγή πριν από την αναπαραγωγή της από το JSME.
    // Έτσι τυχόν εξομάλυνση του editor δεν αφαιρεί φορτίο από τον επιστημονικό έλεγχο.
    if (typeof myMol2D === "string" && myMol2D && myMol2D !== live) {
        const source = fEsterCandidateGraph(myMol2D);
        if (fEsterCandidateHasAtomConditions(source) || fEsterCandidateHasAtomConditions(graph)) {
            const sourceGroups = fEsterCandidateGroups(source), liveGroups = fEsterCandidateGroups(graph);
            fEsterCandidateValidate(source, sourceGroups, true);
            fEsterCandidateValidate(graph, liveGroups, true);
            if (fEsterCandidateHeavyTree(source, sourceGroups[0].carbonylC) !==
                fEsterCandidateHeavyTree(graph, liveGroups[0].carbonylC))
                fDeclineNaming("ασυμφωνία μοριακής συνδεσμολογίας αρχικής και τρέχουσας εγγραφής MOL");
        } else {
            fEsterCandidateCheckAtomStates(source);
        }
    } else if (fEsterCandidateHasAtomConditions(graph)) {
        // Ο παλαιός ταξινομητής μπορεί να υποθέσει εστέρα ακόμη και για αλλοιωμένο O.
        // Κράτησε την υποχρεωτική επικύρωση και όταν υπάρχει μόνο μία σημασμένη εγγραφή.
        fEsterCandidateValidate(graph, fEsterCandidateGroups(graph), true);
    }
    if (graph.elements.length !== allAtomsTypeList.length + 1 ||
        graph.elements.slice(1).some((el,i) => el !== allAtomsTypeList[i]) ||
        graph.edges.length !== bondList.length) fDeclineNaming("ασυμφωνία ατόμων ή δεσμών MOL και JSME");
    const key = (a,b) => Math.min(a,b)+":"+Math.max(a,b);
    const actual = new Map(bondList.map(([a,b,order],i) => [key(a,b), {id:i+1,order}]));
    for (const edge of graph.edges) {
        const match = actual.get(key(...edge.atoms));
        if (!match || edge.order !== match.order) fDeclineNaming("ασυμφωνία άκρων ή τάξης δεσμού MOL και JSME");
    }
    const result = fAnalyseUnsaturatedEsterMol(live);
    if (!result) return null;
    for (const side of Object.values(result.sides)) {
        for (const edge of side.bonds) edge.id = actual.get(key(...edge.atoms)).id;
    }
    return result;
}


function fGuessName(skipChainRecalc) {
    currentMolName = "";
    currentMolCommonName = "";
    nameComponentsList = [];
    unsaturatedEsterResult = null;
    // Order-independent naming tables: any path that reaches fGuessName
    // before teaching's $(document).ready ran (cold-boot jsmeOnLoad,
    // ?mol=/?scenario= deep links) would otherwise throw on the empty
    // nameMainCompObj3. Idempotent pure assignments — no-op when ready.
    try {
        if ((typeof nameMainCompObj3 === "undefined" || !nameMainCompObj3 || !nameMainCompObj3.hydrocarbon) &&
            typeof fInitNamingProps === "function") fInitNamingProps();
    } catch (eNp) { /* best-effort */ }
    // All single-function: comp0../theSuffix/guessNameObj are written+read only here
    // (other files use "compN" DOM-id strings and the nameComponentsList vector).
    let myXpositions, myFunctionalGroups, theXno, currXPos, currDouble, currTriple;
    let sortedMultiDBonds, sortedMultiTBonds, theHalogens, sortedHalogens, XOPrefix;
    let currXO, currXOhetero, currXOcount, bondPrefixDB, bondPrefixTB, bondPos, subPrefix;
    let comp0NumberList, comp0TextList, theCountPrefix, bondAtom1, bondAtom2;
    let comp0, comp0b, comp0Text, comp0bText, comp1, comp1No, comp2, comp2b, comp3, comp4;
    let compAlcoholEster, compEsterNoun, theSuffix, guessNameObj, sortedFunPositions;

    // ελεγχει αν ειναι υδρογονανθρακας
    functionalGroupsList = Object.keys(functionalGroupObj)
    if (functionalGroupsList.length == 0) {
        functionalGroupObj.hydrocarbon = allAtomsTypeList
        functionalGroupsList = Object.keys(functionalGroupObj)
    }

    // Fail-closed scope guards: unsupported elements/groups must never fall
    // through to a hydrocarbon-style name of the carbon skeleton.
    {
        const _badEl = Object.keys(atomTypeObj).filter(function (el) { return gNamableElements.indexOf(el) < 0 })
        if (_badEl.length) fDeclineNaming("unsupported element " + _badEl.join(","))
        if (functionalGroupsList.length === 1) {
            if (gNamableSingleGroups.indexOf(functionalGroupsList[0]) < 0) fDeclineNaming("unsupported group " + functionalGroupsList[0])
        } else {
            const _rank = function (g) { const i = gFunctionalGroupsOrder.indexOf(g); return i < 0 ? 99 : i }
            const _byRank = functionalGroupsList.slice().sort(function (a, b) { return _rank(a) - _rank(b) })
            if (gNamablePrincipalGroups.indexOf(_byRank[0]) < 0) fDeclineNaming("unsupported principal group " + _byRank[0])
            for (let _gi = 1; _gi < _byRank.length; _gi++) {
                if (gNamablePrefixGroups.indexOf(_byRank[_gi]) < 0) fDeclineNaming("unsupported substituent group " + _byRank[_gi])
            }
        }
    }

    ////// GUESS MOLECULE NAME ///////////
    switch (mode2D) {
        case 'condensed':
            theSuffix = '_Condensed'
            break;
        case 'expanded':
            theSuffix = '_Expanded'
            break;
        case 'skeletal':
            theSuffix = '_Skeletal'
            break;
    }
    // Compute and validate main chain (result overwritten below until integration is complete).
    // skipChainRecalc (v47 stepper): the stepper pre-swapped a pool chain into
    // mainChainAtomsList — skip the winner recompute so naming (and validation)
    // run on the stepped chain instead of rebuilding the pool and resetting it.
    if (skipChainRecalc !== true) fCalcMainChain()
    if (mainChainMode !== 'algorithmic') {
        const _dEntry = (typeof nameExamples !== 'undefined') ? nameExamples[selectedMol] : undefined
        const _dChain = _dEntry ? _dEntry['mainChain' + theSuffix] : undefined
        if (_dChain && _dChain.length) {
            const index = fHorizontalEquivalentIndex(mainChainPool, _dChain)
            mainChainAtomsList = index >= 0 ? mainChainPool[index].chain.slice() : _dChain
            if (index >= 0) mainChainPoolIdx = index
        }
        const _d3Chain = _dEntry ? _dEntry.mainChain3D : undefined
        if (_d3Chain && _d3Chain.length) mainChainAtoms3D = _d3Chain
        // fall through to algorithmic result when suffix-specific data is absent
    }

    if (functionalGroupObj.ester) {
        currentMolName = "";
        currentMolCommonName = "";
        nameComponentsList = [];
        const candidate = fEsterCandidateCurrent();
        if (candidate) {
            const acid = candidate.sides.acid;
            const wanted = mainChainAtomsList.join(",");
            const choice = acid.equivalentChains.findIndex(chain => chain.join(",") === wanted);
            mainChainPool = acid.equivalentChains.map(chain => ({chain:chain.slice(), len:chain.length,
                fg:null, fgCover:1, anchors:1, multi:acid.multipleBonds.length, dbl:acid.double.length}));
            mainChainPoolIdx = Math.max(0,choice);
            mainChainAtomsList = mainChainPool[mainChainPoolIdx].chain.slice();
            acid.chain = mainChainAtomsList.slice();
            const selectedPosition = id => acid.chain.indexOf(id) + 1;
            acid.branchAtoms = acid.atoms.filter(id => !selectedPosition(id));
            for (const bond of acid.bonds) {
                bond.locant = bond.atoms.every(selectedPosition) ? Math.min(...bond.atoms.map(selectedPosition)) : null;
            }
            fMatchNumberedMainChain3D();
            nameComponentsList = candidate.parts.slice();
            currentMolName = candidate.greek;
            unsaturatedEsterResult = candidate;
            return;
        }
    }
    fMatchNumberedMainChain3D()
    guessNameObj = {}
    currentMolCommonName = ""
    // Greek euphony rule: if a name component ends with a consonant and the next starts
    // with a consonant, insert connecting vowel 'ο' between them (e.g. αιθαν+νιτρίλιο → αιθανονιτρίλιο;
    // common ethers αιθυλ+μεθυλ → αιθυλομεθυλαιθέρας). Also used by the common-ether
    // fusion below, so it lives here at function top (const = TDZ otherwise).
    // Before δι-, stems ending π/τ/ξ take α (e.g. επταδιένιο, εξαδιένιο).
    const _gkVowels = new Set(['α','ε','η','ι','ο','υ','ω','ά','έ','ή','ί','ό','ύ','ώ']);
    const _isGkConsonant = ch => /[\u0370-\u03ff\u1f00-\u1fff]/u.test(ch) && !_gkVowels.has(ch);
    const _joinEuphony = (_list) => _list.reduce((acc, part) => {
        if (acc === '') return part;
        const lastCh = acc[acc.length - 1];
        const firstCh = part[0];
        if (_isGkConsonant(lastCh) && _isGkConsonant(firstCh)) {
            const connector = ((lastCh === 'π' || lastCh === 'τ' || lastCh === 'ξ') && firstCh === 'δ') ? 'α' : 'ο';
            return acc + connector + part;
        }
        return acc + part;
    }, '');
    compAlcoholEster = null // αλκυλο-τμήμα εστέρα (π.χ. μεθυλ)
    compEsterNoun = null // ουσιαστικό εστέρα (εστέρας)
    comp0 = null // αριθμητικό  υποκαταστατων μπροστά στο το όνομα
    comp0b = null // αριθμητικό 2ou  υποκαταστατη μπροστά στο το όνομα
    comp0Text = null // αλκυλαλογονίδια μπροστα στο το όνομα
    comp0bText = null // 2o αλκυλαλογονίδια μπροστα στο το όνομα
    comp3 = null // αριθμητικό συνθετικό υποκαταστατων της βαρυτερης ομαδας
    comp1 = nameMainCompList1[mainChainAtomsList.length - 1] // 1ο Κυριο συνθετικό: μεθ/αιθ/προπ..... 
    comp1No = null // αριθμός θέσης διπλου/τριπλου δεσμού όταν μπαινει πριν του 1ου κυριου συνθετικού μετα από υποκαταστάτη αλογονο
    ////// 
    comp2 = "" // 2ο Κυριο συνθετικό: αν/εν/ιν
    comp2b = "" // 2ο Κυριο συνθετικό: ιν (για περιπτωση διπλων και τριπλων δεσμων)
    bondPrefixDB = "" //Αρίθμηση διπλων δεσμών CC
    bondPrefixTB = "" //Αριθμιση τριπλών δεσμων CC
    if (multiBondListCC.length > 0) {
        // διπλοι δεσμοι
        sortedMultiDBonds = []
        for (let i = 0; i < multiBondsObj.CCd.length; i++) {
            currDouble = multiBondsObj.CCd[i]
            bondAtom1 = bondList[currDouble - 1][0]
            bondAtom2 = bondList[currDouble - 1][1]
            // Fail-closed: an off-chain C-C multi-bond has no main-chain locant
            // (indexOf()+1 would silently emit 0). Decline instead of guessing.
            { const _ia = mainChainAtomsList.indexOf(bondAtom1), _ib = mainChainAtomsList.indexOf(bondAtom2)
              if (_ia < 0 || _ib < 0) fDeclineNaming("C-C double bond off main chain")
              bondPos = Math.min(_ia, _ib) + 1 }
            sortedMultiDBonds.push(bondPos)
        }
        if (sortedMultiDBonds.length > 0) {
            sortedMultiDBonds.sort((a, b) => a - b)
        }
        for (let i = 0; i < sortedMultiDBonds.length; i++) {
            bondPrefixDB += sortedMultiDBonds[i]
            if (i < sortedMultiDBonds.length - 1) {
                bondPrefixDB += ","
            } else {
                bondPrefixDB += "-"
            }
            comp0 = bondPrefixDB
        }
        //Τριπλοι Δεσμοί
        sortedMultiTBonds = []
        for (let i = 0; i < multiBondsObj.CCt.length; i++) {
            currTriple = multiBondsObj.CCt[i]
            bondAtom1 = bondList[currTriple - 1][0]
            bondAtom2 = bondList[currTriple - 1][1]
            // Fail-closed (cf. double-bond guard above).
            { const _ia = mainChainAtomsList.indexOf(bondAtom1), _ib = mainChainAtomsList.indexOf(bondAtom2)
              if (_ia < 0 || _ib < 0) fDeclineNaming("C-C triple bond off main chain")
              bondPos = Math.min(_ia, _ib) + 1 }
            sortedMultiTBonds.push(bondPos)
        }
        if (sortedMultiTBonds.length > 0) {
            sortedMultiTBonds.sort((a, b) => a - b)
        }
        for (let i = 0; i < sortedMultiTBonds.length; i++) {
            bondPrefixTB += sortedMultiTBonds[i]
            if (i < sortedMultiTBonds.length - 1) {
                bondPrefixTB += ","
            } else {
                bondPrefixTB += "-"
            }
            comp0 = bondPrefixTB
        }
        if (mainChainAtomsList.length <= 3 && !(fIsAcyclicUnsaturatedAcidGraph(atomConnectivityList, allAtomsTypeList, bondList) && fGetHydrocarbonSubstituentInfo().length)) { // Αν η κυρια αλυσιδα είναι μέχρι 3 άτομα C, τότε χωρις αρίθμηση πολλαπλών δεσμων
            bondPrefixDB = ""
            bondPrefixTB = ""
            comp0 = null
        }

        if (sortedMultiDBonds.length > 0 && sortedMultiTBonds.length == 0) { //μονο διπλοι δεσμοι
            comp2 += nameMultiPrefix[sortedMultiDBonds.length - 1] + "εν"
        } else if (sortedMultiDBonds.length == 0 && sortedMultiTBonds.length > 0) { // μονο τριπλοι δεσμοι
            comp2 += nameMultiPrefix[sortedMultiTBonds.length - 1] + "ιν"
        } else if (sortedMultiDBonds.length > 0 && sortedMultiTBonds.length > 0) { // διπλοι και τριπλοι δεσμοι
            comp0 = bondPrefixDB
            comp2 += nameMultiPrefix[sortedMultiDBonds.length - 1] + "εν"
            comp3 = "-" + bondPrefixTB
            comp2b = "ιν"
        }
    } else {  // μόνο απλοι δεσμοι
        comp2 = "αν"
    }

    // Υδρογονάνθρακες, αλκυλαλογονίδια, νιτρο (-ιο): τόνος στο τελευταίο συνθετικό δεσμού (άν/έν/ίν)
    // Defensive: buckets without a naming entry (e.g. CCamine) fall back to
    // hydrocarbon instead of throwing on undefined (cf. nitro crash at :1710)
    // The principal group (not the first-inserted key) decides the accent rule.
    const _principalKey = functionalGroupsList.length < 2 ? functionalGroupsList[0]
        : (gFunctionalGroupsOrder.find(function (g) { return functionalGroupsList.indexOf(g) >= 0 }) || functionalGroupsList[0])
    const _principalEntry = nameMainCompObj3[_principalKey] || nameMainCompObj3.hydrocarbon
    const mixedUnsaturation = Boolean(sortedMultiDBonds?.length && sortedMultiTBonds?.length)
    if (mixedUnsaturation && functionalGroupsList.length === 1 && ['nitro','alcohol','ether'].includes(_principalKey) &&
        (sortedMultiDBonds.length !== 1 || sortedMultiTBonds.length !== 1)) {
        fDeclineNaming("μικτή ακορεστότητα με περισσότερους από έναν δεσμούς του ίδιου τύπου")
    }
    if (_principalEntry.suffix === "ιο") {
        if (comp2b !== "") { // μεικτή περίπτωση (διπλοί + τριπλοί): τόνος μόνο στο τελευταίο (comp2b)
            comp2b = "ίν"
        } else { // μόνο ένας τύπος δεσμού: τόνος στο τελικό συλλαβικό
            comp2 = comp2.replace(/αν$/, "άν").replace(/εν$/, "έν").replace(/ιν$/, "ίν")
        }
    }

    comp0NumberList = [] // αριθμοί θέσεων πολλων υποκαταστατών για το comp0
    comp0TextList = [] // ονόματα πολλων υποκαταστατών για το comp0Text
    subPrefix = "" // συνθετικό υποκαταστατων

    if (fSupportsAlkylBranchPrefixes()) {
        const sideBranches = fGetHydrocarbonSubstituentInfo()
        if (sideBranches.length > 0) {
            // Group identical alkyl substituents (e.g. two methyls): comma-joined
            // locants + δι-/τρι- count prefix, groups in Greek-alphabetical order
            // of substituent name (same convention as the halogen path below).
            // comp0/comp0b assignment happens in the fusion block below.
            const _branchGroups = {}
            for (let i = 0; i < sideBranches.length; i++) {
                const _b = sideBranches[i]
                if (!Object.prototype.hasOwnProperty.call(_branchGroups, _b.name)) {
                    _branchGroups[_b.name] = []
                }
                _branchGroups[_b.name].push(_b.locant)
            }
            const _sortedBranchNames = Object.keys(_branchGroups).sort(function (a, b) {
                return a < b ? -1 : (a > b ? 1 : 0);
            });
            for (let i = 0; i < _sortedBranchNames.length; i++) {
                const _bName = _sortedBranchNames[i]
                const _locants = _branchGroups[_bName].sort(function (a, b) { return a - b; });
                const _countPrefix = nameMultiPrefix[_locants.length - 1]
                comp0NumberList.push(_locants.join(","))
                comp0TextList.push(_countPrefix + _bName)
            }
            const _hasDouble = !!(sortedMultiDBonds && sortedMultiDBonds.length > 0)
            const _hasTriple = !!(sortedMultiTBonds && sortedMultiTBonds.length > 0)
            // v49: branch positions replace comp0, so keep the double-bond
            // positions here; in mixed en-ynes the triple positions already
            // occupy comp3. The local teaching convention retains the terminal
            // locant 1 too (e.g. 3-μεθυλο-1-βουτένιο); an empty prefix stays absent.
            if (_hasDouble && bondPrefixDB) {
                comp1No = "-" + bondPrefixDB
            } else if (!_hasDouble && _hasTriple && bondPrefixTB) {
                comp1No = "-" + bondPrefixTB
            }
        }
    }

    if (functionalGroupsList.length < 2) { // αν περιέχει 1 ΧΟ
        comp4 = _principalEntry.suffix // 3o Κυριο Συνθετικό - κατάληξη
        switch (functionalGroupsList[0]) { // ΟΜΟΛΟΓΕΣ ΣΕΙΡΕΣ
            case "halogen": //ΑΛΚΥΛΑΛΟΓΟΝΙΔΙΑ
                theHalogens = Object.keys(functionalGroupObj.halogen)
                // Present halogens in explicit Greek-alphabetical order of their
                // substitute names (βρωμο < ιωδο < φθορο < χλωρο); robust for
                // any number of halogen types (was: reverse key order + 2-type patch)
                sortedHalogens = theHalogens.filter(function (hx) {
                    return Object.prototype.hasOwnProperty.call(nameMainCompObj3.halogen.substitute, hx)
                }).sort(function (a, b) {
                    const _sa = nameMainCompObj3.halogen.substitute[a];
                    const _sb = nameMainCompObj3.halogen.substitute[b];
                    return _sa < _sb ? -1 : (_sa > _sb ? 1 : 0);
                });
                // Decorated (hetero-substituted alkyl) branches, v1: claim
                // off-chain heteros here; unclaimed off-chain hetero declines
                // below (fail-closed — never emit locant 0).
                const _decAll = fGetDecoratedBranchInfo()
                // Without the decorated merge, this legacy path names direct
                // halogens only. Decline carbon branches rather than omit them.
                if (!_decAll.length && fGetHydrocarbonSubstituentInfo().length) {
                    fDeclineNaming("unsupported alkyl/halogen branch combination")
                }
                const _decClaimed = {}
                for (let _di = 0; _di < _decAll.length; _di++) {
                    _decClaimed[_decAll[_di].heteroIdx] = true
                }
                // Direct (on-chain) halogen locants per type; decorated-branch
                // heteros are named as substituted-alkyl groups in the merge
                // below. Off-chain and unclaimed → decline (fail-closed:
                // indexOf()+1 would silently emit locant 0).
                const _directLocs = {}
                for (let i = 0; i < sortedHalogens.length; i++) { // τρεχει για κάθε διαφορετικό αλογόνο που υπάρχει
                    let currX = sortedHalogens[i]
                    const _direct = []
                    for (let j = 0; j < functionalGroupObj.halogen[currX].length; j++) { // τρέχει για όλα τα άτομα του συγκεκριμένου αλογονου
                        theXno = functionalGroupObj.halogen[currX][j]
                        if (_decClaimed[theXno]) continue
                        currXPos = fMainChainLocant(atomConnectivityList[theXno][0] + 1)
                        if (currXPos == null) fDeclineNaming("halogen off main chain")
                        _direct.push(currXPos)
                    }
                    _direct.sort(function (a, b) { return a - b; })
                    _directLocs[currX] = _direct
                }
                if (!_decAll.length) {
                    // Legacy path, byte-identical: one entry per halogen type
                    // in Greek-alphabetical type order.
                    for (let i = 0; i < sortedHalogens.length; i++) {
                        let currX = sortedHalogens[i]
                        const _direct = _directLocs[currX]
                        myXpositions = ""
                        for (let j = 0; j < _direct.length; j++) {
                            myXpositions += _direct[j]
                            if (j < _direct.length - 1) {
                                myXpositions += ","
                            }
                        }
                        theCountPrefix = nameMultiPrefix[_direct.length - 1] // Δι, τρι, τετρα....
                        subPrefix = theCountPrefix + nameMainCompObj3.halogen.substitute[currX]
                        comp0NumberList.push(myXpositions)
                        comp0TextList.push(subPrefix)
                    }
                } else {
                    // Merged path (new territory — no legacy output to preserve):
                    // direct halogen + plain alkyl + decorated groups, sorted
                    // Greek-alphabetically by substituent name. Parens iff
                    // multiplied AND the name carries a locant digit.
                    const _plain = fGetHydrocarbonSubstituentInfo()
                    const _decAtoms = {}
                    for (let _di = 0; _di < _decAll.length; _di++) {
                        for (let _ai = 0; _ai < _decAll[_di].atoms.length; _ai++) {
                            _decAtoms[_decAll[_di].atoms[_ai]] = true
                        }
                    }
                    const _groups = {}
                    for (let _hi = 0; _hi < sortedHalogens.length; _hi++) {
                        const _hx = sortedHalogens[_hi]
                        const _dl = _directLocs[_hx]
                        if (_dl && _dl.length) {
                            _groups[nameMainCompObj3.halogen.substitute[_hx]] = _dl.slice()
                        }
                    }
                    for (let i = 0; i < _plain.length; i++) {
                        const _b = _plain[i]
                        let _overlap = false
                        for (let _ai = 0; _ai < _b.atoms.length; _ai++) {
                            if (_decAtoms[_b.atoms[_ai]]) { _overlap = true; break }
                        }
                        if (_overlap) continue
                        if (!Object.prototype.hasOwnProperty.call(_groups, _b.name)) {
                            _groups[_b.name] = []
                        }
                        _groups[_b.name].push(_b.locant)
                    }
                    for (let _di = 0; _di < _decAll.length; _di++) {
                        const _d = _decAll[_di]
                        if (!Object.prototype.hasOwnProperty.call(_groups, _d.name)) {
                            _groups[_d.name] = []
                        }
                        _groups[_d.name].push(_d.locant)
                    }
                    const _mergedNames = Object.keys(_groups).sort(function (a, b) {
                        return a < b ? -1 : (a > b ? 1 : 0);
                    });
                    for (let i = 0; i < _mergedNames.length; i++) {
                        const _bName = _mergedNames[i]
                        const _locants = _groups[_bName].sort(function (a, b) { return a - b; });
                        let _label
                        if (_locants.length > 1 && /\d/.test(_bName)) {
                            _label = nameMultiPrefix[_locants.length - 1] + "(" + _bName + ")"
                        } else {
                            _label = nameMultiPrefix[_locants.length - 1] + _bName
                        }
                        comp0NumberList.push(_locants.join(","))
                        comp0TextList.push(_label)
                    }
                }
                // comp0/comp0b assignment for any number of types happens below
                // (comp0NumberList block): first alphabetical type -> comp0,
                // remaining types joined -> comp0b
                // Haloalkenes keep the double-bond locant even when it is 1
                // (e.g. bromo_4_butene_1 -> 4-βρωμο-1-βουτενιο); unlike the
                // hydrocarbon path, this naming convention does not elide it.
                if (bondPrefixDB !== "") {
                    comp1No = "-" + bondPrefixDB
                } else {
                    comp1No = ""
                }
                break; /// ΤΕΛΟΣ αλκυλαλογονίδια
            case "nitro":
                myFunctionalGroups = functionalGroupObj[functionalGroupsList[0]].N

                myXpositions = ""
                sortedFunPositions = []
                theCountPrefix = nameMultiPrefix[myFunctionalGroups.length - 1] // Δι, τρι, τετρα....
                // Decorated nitro branches claim their N here (v1); unclaimed
                // off-chain N declines (fail-closed — never emit locant 0).
                const _decNitro = fGetDecoratedBranchInfo()
                if (!_decNitro.length && fGetHydrocarbonSubstituentInfo().length) {
                    fDeclineNaming("unsupported alkyl/nitro branch combination")
                }
                const _decNitroClaimed = {}
                for (let _dni = 0; _dni < _decNitro.length; _dni++) {
                    _decNitroClaimed[_decNitro[_dni].heteroIdx] = true
                }
                const _directNitro = []
                for (let i = 0; i < myFunctionalGroups.length; i++) { // τρέχει για όλες τις εμφανίσεις της ΧΟ
                    theXno = myFunctionalGroups[i]
                    if (_decNitroClaimed[theXno]) continue
                    currXPos = fMainChainLocant(fAnchorCarbonOf(theXno, atomConnectivityList, allAtomsTypeList) + 1)
                    if (currXPos == null) fDeclineNaming("nitro off main chain")
                    _directNitro.push(currXPos)
                }
                if (!_decNitro.length) {
                    // Legacy path, byte-identical for a single group (the multiplier
                    // is empty then); polynitro now carries δι-/τρι-.
                    sortedFunPositions = _directNitro
                    sortedFunPositions.sort((a, b) => a - b)
                    for (let j = 0; j < sortedFunPositions.length; j++) {
                        myXpositions += sortedFunPositions[j]
                        if (j < sortedFunPositions.length - 1) {
                            myXpositions += ","
                        }
                    }
                    if (mainChainAtomsList.length < 3) {
                        if (mainChainAtomsList.length === 2 && sortedFunPositions.length > 1) fDeclineNaming("πολλαπλή νιτροϋποκατάσταση σε γονέα με δύο άτομα C")
                        myXpositions = ""
                    } else {
                        myXpositions += "-"
                    }

                    comp0 = myXpositions
                    // δι-/τρι- multiplier for polynitro (empty for a single group)
                    comp0Text = nameMultiPrefix[sortedFunPositions.length - 1] + nameMainCompObj3.nitro.substitute
                    const nitroUnsaturation = bondPrefixDB || bondPrefixTB
                    if (nitroUnsaturation) comp1No = "-" + nitroUnsaturation

                    break;
                }
                // Merged path (new territory): direct nitro + plain alkyl +
                // decorated groups via the prefix-slot machinery.
                {
                    const _plainN = fGetHydrocarbonSubstituentInfo()
                    const _decAtomsN = {}
                    for (let _dni = 0; _dni < _decNitro.length; _dni++) {
                        for (let _ai = 0; _ai < _decNitro[_dni].atoms.length; _ai++) {
                            _decAtomsN[_decNitro[_dni].atoms[_ai]] = true
                        }
                    }
                    const _groupsN = {}
                    if (_directNitro.length) {
                        _directNitro.sort(function (a, b) { return a - b; })
                        _groupsN[nameMainCompObj3.nitro.substitute] = _directNitro.slice()
                    }
                    for (let i = 0; i < _plainN.length; i++) {
                        const _b = _plainN[i]
                        let _overlap = false
                        for (let _ai = 0; _ai < _b.atoms.length; _ai++) {
                            if (_decAtomsN[_b.atoms[_ai]]) { _overlap = true; break }
                        }
                        if (_overlap) continue
                        if (!Object.prototype.hasOwnProperty.call(_groupsN, _b.name)) {
                            _groupsN[_b.name] = []
                        }
                        _groupsN[_b.name].push(_b.locant)
                    }
                    for (let _dni = 0; _dni < _decNitro.length; _dni++) {
                        const _d = _decNitro[_dni]
                        if (!Object.prototype.hasOwnProperty.call(_groupsN, _d.name)) {
                            _groupsN[_d.name] = []
                        }
                        _groupsN[_d.name].push(_d.locant)
                    }
                    const _mergedN = Object.keys(_groupsN).sort(function (a, b) {
                        return a < b ? -1 : (a > b ? 1 : 0);
                    });
                    for (let i = 0; i < _mergedN.length; i++) {
                        const _bName = _mergedN[i]
                        const _locants = _groupsN[_bName].sort(function (a, b) { return a - b; });
                        let _label
                        if (_locants.length > 1 && /\d/.test(_bName)) {
                            _label = nameMultiPrefix[_locants.length - 1] + "(" + _bName + ")"
                        } else {
                            _label = nameMultiPrefix[_locants.length - 1] + _bName
                        }
                        comp0NumberList.push(_locants.join(","))
                        comp0TextList.push(_label)
                    }
                }
                if (bondPrefixDB !== "" || bondPrefixTB !== "") {
                    // New territory with no legacy oracle: nitroalkene +
                    // decorated branches has no attested naming (legacy drops
                    // the DB locant even for plain nitroalkenes) — decline.
                    fDeclineNaming("decorated nitro with parent multi-bond")
                }
                break;
            case "ketone":  // Κετόνες και Αλκοολες
            case "alcohol":
                myFunctionalGroups = functionalGroupObj[functionalGroupsList[0]].O

                myXpositions = ""
                sortedFunPositions = []
                theCountPrefix = nameMultiPrefix[myFunctionalGroups.length - 1] // Δι, τρι, τετρα....
                for (let i = 0; i < myFunctionalGroups.length; i++) { // τρέχει για όλες τις εμφανίσεις της ΧΟ
                    theXno = myFunctionalGroups[i]
                    // Fail-closed: an off-chain O has no main-chain locant.
                    currXPos = fMainChainLocant(atomConnectivityList[theXno][0] + 1)
                    if (currXPos == null) fDeclineNaming(functionalGroupsList[0] + " O off main chain")
                    sortedFunPositions.push(currXPos)
                }
                sortedFunPositions.sort((a, b) => a - b)
                for (let j = 0; j < sortedFunPositions.length; j++) {
                    myXpositions += sortedFunPositions[j]
                    if (j < sortedFunPositions.length - 1) {
                        myXpositions += ","
                    }
                }

                if (functionalGroupsList[0] == "alcohol") {
                    if (mainChainAtomsList.length < 3) {
                        myXpositions = ""
                    } else {
                        myXpositions += "-"
                    }
                } else {
                    if (mainChainAtomsList.length < 5) {
                        myXpositions = ""
                    } else {
                        myXpositions += "-"
                    }
                }
                if (multiBondListCC.length == 0) {
                    comp0 = myXpositions
                    comp4 = theCountPrefix + comp4
                } else if (functionalGroupsList[0] === 'alcohol' && mixedUnsaturation) {
                    comp4 = "-" + myXpositions + theCountPrefix + comp4
                } else {
                    comp3 = "-" + myXpositions
                    comp4 = theCountPrefix + comp4
                }
                break;
            case "ether": // Αιθέρες R-O-R': αλκοξυ-πρόθεμα + γονικό αλκάνιο
                {
                    if (multiBondListCC.length) {
                        const e = fBindUnsaturatedEtherToParent()
                        comp0 = mainChainAtomsList.length < 3 ? "" : e.locant + "-"
                        comp0Text = e.alkoxyName
                        const etherUnsaturation = bondPrefixDB || bondPrefixTB
                        if (etherUnsaturation) comp1No = "-" + etherUnsaturation
                        break;
                    }
                    const _e = etherInfo
                    const _parentLen = mainChainAtomsList.length
                    const _alkLen = _e && _e.alkoxyLen ? _e.alkoxyLen : 1
                    const _loc = _e && _e.locant ? _e.locant : 1
                    comp0Text = fAlkylGroupName(_alkLen, _e && _e.alkoxyAttachC, "alkoxy", _e && _e.alkoxyFrag) || alkoxyNames[_alkLen] || ("αλκοξυ")
                    if (_parentLen < 3) {
                        comp0 = ""
                    } else {
                        comp0 = _loc + "-"
                    }
                    // comp4 already = "ιο" (suffix); single ether needs no multiplicative prefix
                    // Κοινή ονομασία: αλκυλ-αλκυλ-αιθέρας (αλφαβητικά), συμμετρικός: δι-αλκυλ-αιθέρας
                    const _stemFor = function (n, attachC, fragment) {
                        const _iso = fAlkylGroupName(n, attachC, "substituent", fragment)
                        const _full = _iso || ((typeof alkylSubstituentNames !== "undefined" && alkylSubstituentNames[n]) || (nameMainCompList1[n - 1] || ""))
                        return String(_full).replace(/ο$/, "")
                    }
                    if (_e && _e.symmetric) {
                        currentMolCommonName = nameMultiPrefix[1] + _stemFor(_alkLen, _e.alkoxyAttachC, _e.alkoxyFrag) + "αιθέρας"
                    } else {
                        const _sA = _stemFor(_e ? _e.parentLen : _parentLen, _e && _e.parentAttachC, _e && _e.parentFrag), _sB = _stemFor(_alkLen, _e && _e.alkoxyAttachC, _e && _e.alkoxyFrag)
                        const _pair = [_sA, _sB].sort((a,b) => fEtherNameSortKey(a) < fEtherNameSortKey(b) ? -1 : 1)
                        currentMolCommonName = _joinEuphony(fEtherCommonLabels(_pair).concat(["αιθέρας"]))
                    }
                }
                break;
            case "cyanide":
            case "aldehyde":
            case "carboxylicAcid":
                myFunctionalGroups = functionalGroupObj[functionalGroupsList[0]][Object.keys(functionalGroupObj[functionalGroupsList[0]])[0]]
                if (myFunctionalGroups.length < 3) {
                    theCountPrefix = nameMultiPrefix[myFunctionalGroups.length - 1] // τιποτα ή  Δι
                } else {
                    theCountPrefix = nameMultiPrefix[1] // Δι
                }
                comp4 = theCountPrefix + comp4
                break;
            case "ester": // Εστέρες R-C(=O)-O-R': οξύ-τμήμα + αλκυλ-τμήμα + εστέρας
                // Scope v41: saturated acyclic mono-esters, comp2 always "αν", no locants.
                // 5 boxes: comp1 (προπ) | comp2 (αν) | comp4 (ικός) | comp10 (μεθυλ) | comp11 (εστέρας)
                {
                    const _es = (typeof esterInfo !== "undefined") ? esterInfo : null
                    // VERIFY (headless 141-name re-check pending): the named acid
                    // length must come from the acid chain, not from whatever
                    // chain the ranker chose. Trust mainChainAtomsList only when
                    // it is rooted at the carbonyl C and contained in the acid
                    // fragment (0-based acidFrag vs 1-based JSME chain numbers);
                    // otherwise fall back to esterInfo.acidLen. Mirrors the
                    // containment check in fGetEsterAcidParentChain (molview).
                    const _esChainIsAcid = !!(_es && typeof _es.carbonylC !== "undefined" &&
                        Array.isArray(_es.acidFrag) && Array.isArray(mainChainAtomsList) &&
                        mainChainAtomsList.length > 0 && mainChainAtomsList[0] === _es.carbonylC + 1 &&
                        mainChainAtomsList.every(function (n) { return _es.acidFrag.indexOf(n - 1) >= 0 }))
                    const _acidLen = (_esChainIsAcid ? mainChainAtomsList.length
                        : ((_es && _es.acidLen) ? _es.acidLen : mainChainAtomsList.length))
                    const _alcLen = (_es && _es.alcoholLen) ? _es.alcoholLen : 1
                    comp1 = nameMainCompList1[_acidLen - 1]
                    comp2 = "αν"
                    comp4 = nameMainCompObj3.ester.suffix // "ικός"
                    const _esAlcAttach = (_es && typeof _es.alcoholAttachC !== "undefined") ? _es.alcoholAttachC : null
                    const _alcFull = fAlkylGroupName(_alcLen, _esAlcAttach, "substituent", _es && _es.alcoholFrag) || ((typeof alkylSubstituentNames !== "undefined" && alkylSubstituentNames[_alcLen]) || (nameMainCompList1[_alcLen - 1] || ""))
                    compAlcoholEster = String(_alcFull).replace(/ο$/, "") // μεθυλο -> μεθυλ
                    compEsterNoun = "εστέρας"
                }
                break;
        }

    } else { // αν περιέχει > 1 ΧΟ
        // console.log("multiple functional groups ", functionalGroupsList)
        // Local priority copy: the global stays pristine for the next molecule
        const fgOrder = ["carboxylicAcid", "ester", "cyanide", "aldehyde", "ketone", "alcohol", "amine", "nitro", "halogen", "ether"]

        ///////// PATCH για σωστή σειρά υποκαταστατών ////////////

        functionalGroupsList.sort(function (a, b) {
            return fgOrder.indexOf(b) - fgOrder.indexOf(a);
        });

        /////////////////////////////////////////

        // fgOrder pruned to the groups present in this molecule
        for (let i = fgOrder.length - 1; i >= 0; i--) {
            if (functionalGroupsList.indexOf(fgOrder[i]) < 0) {
                fgOrder.splice(i, 1)
            }
        }

        if (fgOrder[0] == "cyanide") {
            myFunctionalGroups = functionalGroupObj[fgOrder[0]].N
        } else {
            myFunctionalGroups = functionalGroupObj[fgOrder[0]].O
        }
        if (myFunctionalGroups.length < 3) {
            theCountPrefix = nameMultiPrefix[myFunctionalGroups.length - 1] // τιποτα ή Δι
        } else {
            theCountPrefix = nameMultiPrefix[1] // δι
        }

        comp4 = theCountPrefix + nameMainCompObj3[fgOrder[0]].suffix
        // A C-C multiple bond needs its own locant slot next to the group
        // locants; the multi-group layout has none, so decline instead of
        // dropping the bond locant (…-εν- would be ambiguous).
        if (multiBondListCC.length > 0) fDeclineNaming("multi-FG with C-C multiple bond")

        // One entry per substituent type, each with its own locants. (The old
        // loop shared one accumulator, so a second type repeated the first
        // type's locants and the merged list was attached to every name.)
        const _prefixGroups = []
        for (let i = 1; i < fgOrder.length; i++) {
            currXO = fgOrder[i] // η τρεχουσα ΧΟ υποκαταστατη
            if (currXO === "halogen") {
                // Halogens are prefixes: one group per halogen type, own locants.
                const _hxs = Object.keys(functionalGroupObj.halogen)
                for (let h = 0; h < _hxs.length; h++) {
                    const _sub = nameMainCompObj3.halogen.substitute[_hxs[h]]
                    if (!_sub) fDeclineNaming("unsupported halogen " + _hxs[h])
                    const _hl = functionalGroupObj.halogen[_hxs[h]].map(function (x) {
                        const _l = fMainChainLocant(fAnchorCarbonOf(x, atomConnectivityList, allAtomsTypeList) + 1)
                        if (_l == null) fDeclineNaming("multi-FG halogen off main chain")
                        return _l
                    }).sort(function (a, b) { return a - b })
                    _prefixGroups.push({ xo: "halogen", locs: _hl, substitute: _sub, label: nameMultiPrefix[_hl.length - 1] + _sub })
                }
                continue
            }
            currXOhetero = Object.keys(functionalGroupObj[currXO])[0] // το ετεροάτομο της ΧΟ
            currXOcount = functionalGroupObj[currXO][currXOhetero].length // ποσες φορες υπάρχει η ΧΟ
            const _locs = []
            for (let j = 0; j < currXOcount; j++) {
                theXno = functionalGroupObj[currXO][currXOhetero][j] // ο αριθμός του ετερορατομου της τρεχουσας ΧΟ
                // Fail-closed: multi-FG decorated naming is v2 — an off-chain
                // substituent hetero (e.g. Cl inside a branch) declines here.
                currXPos = fMainChainLocant(fAnchorCarbonOf(theXno, atomConnectivityList, allAtomsTypeList) + 1)
                if (currXPos == null) fDeclineNaming("multi-FG substituent off main chain")
                _locs.push(currXPos)
            }
            _locs.sort(function (a, b) { return a - b })
            _prefixGroups.push({
                xo: currXO, locs: _locs, substitute: nameMainCompObj3[currXO].substitute,
                label: nameMultiPrefix[currXOcount - 1] + nameMainCompObj3[currXO].substitute
            })
        }

        if (_prefixGroups.length === 1) {
            const _g = _prefixGroups[0]
            myXpositions = _g.locs.join(",") + "-"
            // Oxo-acid naming (carboxylic principal): keep the substituent
            // locant so both languages render it (2-οξο- / 2-oxo-). Other
            // principals keep the school convention (locant omitted).
            if (_g.xo == "aldehyde" && fgOrder[0] !== "carboxylicAcid") { myXpositions = "" }
            if (_g.xo == "ketone" && mainChainAtomsList.length < 5 && fgOrder[0] !== "carboxylicAcid") { myXpositions = "" }
            comp0 = myXpositions;
            comp0Text = _g.label;
        } else {
            // Several substituent types: alphabetical by substituent name (multiplier
            // ignored), every locant shown; the shared prefix-slot block below lays them out.
            _prefixGroups.sort(function (a, b) { return a.substitute < b.substitute ? -1 : (a.substitute > b.substitute ? 1 : 0) })
            for (let i = 0; i < _prefixGroups.length; i++) {
                comp0NumberList.push(_prefixGroups[i].locs.join(","))
                comp0TextList.push(_prefixGroups[i].label)
            }
        }

        // Principal alcohol/ketone locant (e.g. 5-υδροξυ-2-πεντανόνη), same
        // length thresholds as the single-group path; before this it was never emitted.
        if (fgOrder[0] === "alcohol" || fgOrder[0] === "ketone") {
            if (mainChainAtomsList.length >= (fgOrder[0] === "alcohol" ? 3 : 5)) {
                const _pl = functionalGroupObj[fgOrder[0]].O.map(function (o) {
                    const _l = fMainChainLocant(fAnchorCarbonOf(o, atomConnectivityList, allAtomsTypeList) + 1)
                    if (_l == null) fDeclineNaming(fgOrder[0] + " O off main chain")
                    return _l
                }).sort(function (a, b) { return a - b }).join(",")
                comp1No = "-" + _pl + "-"
            }
        }

    }
    // Preserve the functional-group locant for branched alcohols/ketones before
    // prefix slots replace comp0; the school convention places it before the stem.
    if (['alcohol','ketone'].includes(functionalGroupsList[0]) && comp0NumberList.length &&
        fSupportsAlkylBranchPrefixes()) comp1No = '-' + comp0

    // Alkyl-halide prefix slots: first alphabetical halogen type -> comp0,
    // any remaining types joined into comp0b (generalizes the old 2-type patch)
    if (comp0NumberList.length === 1) {
        comp0 = comp0NumberList[0] + "-"
        comp0Text = comp0TextList[0]
    } else if (comp0NumberList.length > 1) {
        comp0 = comp0NumberList[0] + "-"
        comp0Text = comp0TextList[0]
        comp0b = "-" + comp0NumberList[1] + "-"
        comp0bText = comp0TextList[1]
        // Fixed twelve-slot contract: the second label carries additional
        // locant/name pairs in their correct interleaved order.
        for (let i = 2; i < comp0NumberList.length; i++) {
            comp0bText += "-" + comp0NumberList[i] + "-" + comp0TextList[i]
        }
    }

    // Keep all locants for branched pure alcohols, including polyols/enynols.
    // The twelve-slot contract has two multiple-bond positions; mixed alcohols
    // carry the OH locant with the suffix rather than overwrite the triple locant.
    if (functionalGroupsList[0] === 'alcohol' && fSupportsAlkylBranchPrefixes() && comp0NumberList.length) {
        const oh = functionalGroupObj.alcohol.O.map(o => {
            const _l = fMainChainLocant(atomConnectivityList[o][0] + 1)
            if (_l == null) fDeclineNaming("alcohol O off main chain")
            return _l
        }).sort((a,b) => a-b).join(',')
        const suffix = nameMultiPrefix[functionalGroupObj.alcohol.O.length - 1] + 'όλη'
        const db = sortedMultiDBonds && sortedMultiDBonds.length, tb = sortedMultiTBonds && sortedMultiTBonds.length
        if (db && tb) {
            comp1No = '-' + bondPrefixDB
            comp3 = '-' + bondPrefixTB
            comp4 = '-' + oh + '-' + suffix
        } else if (db || tb) {
            comp1No = '-' + (db ? bondPrefixDB : bondPrefixTB)
            comp3 = '-' + oh + '-'
            comp2b = ''
            comp4 = suffix
        } else {
            comp1No = '-' + oh + '-'
            comp3 = null
            comp2b = ''
            comp4 = suffix
        }
    }

    // Separate C-C locants from carbonyl locants in the existing twelve slots.
    // Keep all pre-existing saturated monoketone names/components unchanged.
    if (functionalGroupsList.length === 1 && functionalGroupsList[0] === 'ketone' &&
        fIsAcyclicKetoneGraph(atomConnectivityList, allAtomsTypeList, bondList) &&
        !fIsAcyclicSaturatedMonoketoneGraph(atomConnectivityList, allAtomsTypeList, bondList)) {
        const os = functionalGroupObj.ketone.O
        const loc = os.map(o => {
            const _l = fMainChainLocant(atomConnectivityList[o][0]+1)
            if (_l == null) fDeclineNaming("ketone O off main chain")
            return _l
        }).sort((a,b)=>a-b).join(',')
        const suffix = nameMultiPrefix[os.length-1] + 'όνη'
        const db = sortedMultiDBonds && sortedMultiDBonds.length, tb = sortedMultiTBonds && sortedMultiTBonds.length
        const branched = comp0NumberList.length > 0
        if (db || tb) {
            if (branched) comp1No = '-' + (db ? bondPrefixDB : bondPrefixTB)
            else { comp0 = (db ? bondPrefixDB : bondPrefixTB); comp1No = null }
            if (db && tb) {
                comp3 = '-' + bondPrefixTB
                comp4 = '-' + loc + '-' + suffix
            } else {
                comp3 = '-' + loc + '-'; comp2b = ''; comp4 = suffix
            }
        } else {
            if (branched) comp1No = '-' + loc + '-'
            else { comp0 = loc + '-'; comp1No = null }
            comp3 = null; comp2b = ''; comp4 = suffix
        }
    }

    // console.log(comp0, comp0Text, comp0b, comp0bText, comp1No, comp1, comp2, comp3, comp2b, comp4)

    if (functionalGroupsList.length === 1 && functionalGroupsList[0] === 'ether') {
        const groups = fEtherPrefixGroups()
        if (groups.length) {
            comp0 = mainChainAtomsList.length < 3 && groups.length === 1 ? '' : groups[0].locants+'-'
            comp0Text = groups[0].label
            if (groups.length > 1) {
                comp0b = '-'+groups[1].locants+'-'; comp0bText = groups[1].label
                for (let i=2;i<groups.length;i++) comp0bText += '-'+groups[i].locants+'-'+groups[i].label
            }
        }
    }

    nameComponentsList = [comp0, comp0Text, comp0b, comp0bText, comp1No, comp1, comp2, comp3, comp2b, comp4, compAlcoholEster, compEsterNoun]
    const _parts = nameComponentsList.filter(c => c != null && c !== '');
    const _isEsterNaming = (functionalGroupsList.length === 1 && functionalGroupsList[0] === "ester")
    const _acidParts = nameComponentsList.slice(0, 10).filter(c => c != null && c !== '');
    const _tailParts = nameComponentsList.slice(10).filter(c => c != null && c !== '');
    // Esters: two-word name — acid part + fused tail (no space inside tail,
    // no connecting vowel across the word boundary: προπανικός μεθυλεστέρας).
    currentMolName = _isEsterNaming
        ? (_joinEuphony(_acidParts) + (_tailParts.length ? ' ' + _joinEuphony(_tailParts) : ''))
        : _joinEuphony(_parts);

}

// ── fParseSDF3D ───────────────────────────────────────────────────────────

function fParseSDF3D(text) {
    // Parse MDL V2000 SDF text and populate all *3D globals directly.
    // Mirrors fAnalyseStructure logic but operates on parsed SDF data only,
    // with no side effects on any 2D global.
    const lines = text.split(/\r?\n/)
    // counts line is line index 3 (after 3-line header)
    const countsLine = lines[3]
    const atomsCount3D = parseInt(countsLine.substring(0, 3).trim(), 10)
    const bondsCount3D = parseInt(countsLine.substring(3, 6).trim(), 10)

    // ---- Build atoms array (1-based: atoms[0] unused, atoms[i] = element) ----
    const atoms = ['']  // index 0 placeholder so atoms[i] is 1-based
    for (let i = 0; i < atomsCount3D; i++) {
        const line = lines[4 + i]
        const element = line.substring(31, 34).trim()
        atoms.push(element)
    }

    // ---- Build bonds array (1-based: bonds[0] unused) ----
    const bonds = ['']  // index 0 placeholder
    for (let i = 0; i < bondsCount3D; i++) {
        const line = lines[4 + atomsCount3D + i]
        const parts = line.trim().split(/\s+/)
        bonds.push({ atom1: parseInt(parts[0], 10), atom2: parseInt(parts[1], 10), order: parseInt(parts[2], 10) })
    }

    // ---- Atoms analysis (mirrors fAnalyseStructure atom loop) ----
    allAtomsTypeList3D = []
    atomTypeObj3D = {}
    atomTypes3D = []
    for (let i = 1; i <= atomsCount3D; i++) {
        const el = atoms[i]
        allAtomsTypeList3D[i - 1] = el
        if (!atomTypes3D.includes(el)) { atomTypes3D.push(el) }
        if (atomTypeObj3D.hasOwnProperty(el)) { atomTypeObj3D[el] += 1 } else { atomTypeObj3D[el] = 1 }
    }

    // ---- Connectivity and valence (mirrors fAnalyseStructure bond loop, skips H) ----
    atomConnectivityList3D = Array(atomsCount3D).fill(0)
    atomValenceList3D = Array(atomsCount3D).fill(0)
    for (let i = 1; i <= bondsCount3D; i++) {
        const b = bonds[i]
        const a1 = b.atom1, a2 = b.atom2, order = b.order
        if (allAtomsTypeList3D[a2 - 1] === 'H' || allAtomsTypeList3D[a1 - 1] === 'H') { continue }
        if (Array.isArray(atomConnectivityList3D[a1 - 1])) { atomConnectivityList3D[a1 - 1].push(a2 - 1) }
        else { atomConnectivityList3D[a1 - 1] = [a2 - 1] }
        if (Array.isArray(atomConnectivityList3D[a2 - 1])) { atomConnectivityList3D[a2 - 1].push(a1 - 1) }
        else { atomConnectivityList3D[a2 - 1] = [a1 - 1] }
        atomValenceList3D[a1 - 1] += order
        atomValenceList3D[a2 - 1] += order
    }

    // ---- Bond analysis (mirrors fAnalyseStructure bond analysis loop) ----
    bondList3D = Array(bondsCount3D)
    multiBondListCC3D = []
    multiBondsObj3D = { CCd: [], CCt: [], COd: [], CNt: [] }
    for (let i = 1; i <= bondsCount3D; i++) {
        const b = bonds[i]
        const a1 = b.atom1, a2 = b.atom2, order = b.order
        const type1 = atoms[a1], type2 = atoms[a2]
        bondList3D[i - 1] = [a1, a2, order]
        if (order > 1 && type1 === 'C' && type2 === 'C') { multiBondListCC3D.push(i) }
        switch (order) {
            case 2:
                if (type1 === 'C' && type2 === 'C') { multiBondsObj3D.CCd.push(i) }
                if ((type1 === 'O' && type2 === 'C') || (type1 === 'C' && type2 === 'O')) { multiBondsObj3D.COd.push(i) }
                break
            case 3:
                if (type1 === 'C' && type2 === 'C') { multiBondsObj3D.CCt.push(i) }
                if ((type1 === 'N' && type2 === 'C') || (type1 === 'C' && type2 === 'N')) { multiBondsObj3D.CNt.push(i) }
                break
        }
    }
    molAtomMapSource3D = String(text)
}

// ── fDetectMolType3D ──────────────────────────────────────────────────────

function fDetectMolType3D() {
    // Mirrors fDetectMolType exactly but reads/writes only *3D globals.
    // Does NOT touch molType, molTaxonomy or any 2D global.
    functionalGroupObj3D = {}
    const myAtomTypes3D = Object.keys(atomTypeObj3D)

    if (atomTypes3D.length === 1) {
        if (atomTypes3D.includes('C')) {
            functionalGroupObj3D.hydrocarbon = { C: [1] }
        }
        return
    }

    for (let t = 0; t < myAtomTypes3D.length; t++) {
        if (myAtomTypes3D[t] === 'C' || myAtomTypes3D[t] === 'H') { continue }
        const myHetero = myAtomTypes3D[t]
        const myX = ['Cl', 'Br', 'F', 'I'].includes(myHetero) ? 'X' : myHetero
        const myXcount = atomTypeObj3D[myHetero]
        let myStart = allAtomsTypeList3D.indexOf(myHetero)
        let myFunctionalGroup

        switch (myX) {
            case 'X':
                myFunctionalGroup = 'halogen'
                for (let i = 0; i < myXcount; i++) {
                    for (let j = myStart; j < allAtomsTypeList3D.length; j++) {
                        if (allAtomsTypeList3D[j] === myHetero) {
                            if (functionalGroupObj3D.hasOwnProperty(myFunctionalGroup)) {
                                if (functionalGroupObj3D[myFunctionalGroup].hasOwnProperty(myHetero)) {
                                    functionalGroupObj3D[myFunctionalGroup][myHetero][functionalGroupObj3D[myFunctionalGroup][myHetero].length] = j
                                } else { functionalGroupObj3D[myFunctionalGroup][myHetero] = [j] }
                            } else {
                                functionalGroupObj3D[myFunctionalGroup] = {}
                                functionalGroupObj3D[myFunctionalGroup][myHetero] = [j]
                            }
                            myStart = j + 1
                            break
                        }
                    }
                }
                break

            case 'N':
                for (let i = 0; i < myXcount; i++) {
                    for (let j = myStart; j < allAtomsTypeList3D.length; j++) {
                        if (allAtomsTypeList3D[j] === myHetero) {
                            if (!Array.isArray(atomConnectivityList3D[j])) { myStart = j + 1; break }
                            if (atomConnectivityList3D[j].length === 1) {
                                switch (atomValenceList3D[j]) {
                                    case 1: myFunctionalGroup = 'amine'; break
                                    case 2: myFunctionalGroup = 'imine'; break
                                    case 3: myFunctionalGroup = 'cyanide'; break
                                    default: myFunctionalGroup = 'amine'
                                }
                            } else {
                                // Non-terminal: classify by bond-order counts, not summed valence
                                // (mirrors fDetectMolType 2D: R3N is amine, R-NO2 is nitro)
                                let nSingleN3 = 0, nDoubleN3 = 0, nTripleN3 = 0, nDoubleON3 = 0, nDoubleCN3 = 0, nON3 = 0, nCN3 = 0;
                                if (Array.isArray(bondList3D)) {
                                    for (let b3 = 0; b3 < bondList3D.length; b3++) {
                                        const bb3 = bondList3D[b3];
                                        if (!Array.isArray(bb3)) { continue; }
                                        let nbN3 = -1;
                                        if (bb3[0] === j + 1) { nbN3 = bb3[1] - 1; }
                                        else if (bb3[1] === j + 1) { nbN3 = bb3[0] - 1; }
                                        else { continue; }
                                        const nbTypeN30 = allAtomsTypeList3D[nbN3];
                                        if (nbTypeN30 === 'O') { nON3++; }
                                        if (nbTypeN30 === 'C') { nCN3++; }
                                        if (bb3[2] === 1) { nSingleN3++; }
                                        else if (bb3[2] === 2) {
                                            nDoubleN3++;
                                            if (nbTypeN30 === 'O') { nDoubleON3++; }
                                            if (nbTypeN30 === 'C') { nDoubleCN3++; }
                                        }
                                        else if (bb3[2] === 3) { nTripleN3++; }
                                    }
                                }
                                if (nON3 === 2 && nCN3 === 1 && nSingleN3 >= 1 && nDoubleON3 >= 1) { myFunctionalGroup = 'nitro'; }
                                else if (nTripleN3 >= 1) { myFunctionalGroup = 'cyanide'; }
                                else if (nDoubleCN3 >= 1) { myFunctionalGroup = 'CCimine'; }
                                else { myFunctionalGroup = 'CCamine'; }
                            }
                            if (functionalGroupObj3D.hasOwnProperty(myFunctionalGroup)) {
                                functionalGroupObj3D[myFunctionalGroup][myHetero][functionalGroupObj3D[myFunctionalGroup][myHetero].length] = j
                            } else {
                                functionalGroupObj3D[myFunctionalGroup] = {}
                                functionalGroupObj3D[myFunctionalGroup][myHetero] = [j]
                            }
                            myStart = j + 1
                            break
                        }
                    }
                }
                break

            case 'O':
                for (let i = 0; i < myXcount; i++) {
                    for (let j = myStart; j < allAtomsTypeList3D.length; j++) {
                        if (allAtomsTypeList3D[j] === myHetero) {
                            if (!Array.isArray(atomConnectivityList3D[j])) { myStart = j + 1; break }
                            if (atomConnectivityList3D[j].length === 1) {
                                if (allAtomsTypeList3D[atomConnectivityList3D[j][0]] === 'N') {
                                    // mirrors 2D: O on N belongs to the nitro group or is unsupported
                                    myFunctionalGroup = fIsNitroNitrogen(atomConnectivityList3D[j][0], allAtomsTypeList3D, atomConnectivityList3D) ? null : 'unsupported'
                                } else switch (atomValenceList3D[j]) {
                                    case 1: myFunctionalGroup = 'alcohol'; break
                                    case 2:
                                        const theCarbon = atomConnectivityList3D[j][0]
                                        myFunctionalGroup = (atomValenceList3D[theCarbon] === 3 ||
                                            (atomValenceList3D[theCarbon] === 2 && atomConnectivityList3D[theCarbon].length === 1)) ? 'aldehyde' : 'ketone'
                                        break
                                    default: myFunctionalGroup = 'alcohol'
                                }
                            } else {
                                myFunctionalGroup = 'ether'
                            }
                            if (myFunctionalGroup === null) {
                                // nitro O: nothing to register
                            } else if (functionalGroupObj3D.hasOwnProperty(myFunctionalGroup)) {
                                functionalGroupObj3D[myFunctionalGroup][myHetero][functionalGroupObj3D[myFunctionalGroup][myHetero].length] = j
                            } else {
                                functionalGroupObj3D[myFunctionalGroup] = {}
                                functionalGroupObj3D[myFunctionalGroup][myHetero] = [j]
                            }
                            myStart = j + 1
                            break
                        }
                    }
                }
                // check if carboxylic acid: alcohol O and ketone O share same C
                if (functionalGroupObj3D.hasOwnProperty('alcohol') && functionalGroupObj3D.hasOwnProperty('ketone')) {
                    for (let a = functionalGroupObj3D.alcohol.O.length - 1; a >= 0; a--) {
                        const theAtom1 = atomConnectivityList3D[functionalGroupObj3D.alcohol.O[a]][0]
                        for (let k = functionalGroupObj3D.ketone.O.length - 1; k >= 0; k--) {
                            const theAtom2 = atomConnectivityList3D[functionalGroupObj3D.ketone.O[k]][0]
                            if (theAtom1 === theAtom2 && allAtomsTypeList3D[theAtom1] === 'C') {
                                if (functionalGroupObj3D.hasOwnProperty('carboxylicAcid')) {
                                    functionalGroupObj3D.carboxylicAcid.O[functionalGroupObj3D.carboxylicAcid.O.length] = [functionalGroupObj3D.alcohol.O[a], functionalGroupObj3D.ketone.O[k]]
                                } else {
                                    functionalGroupObj3D.carboxylicAcid = { O: [[functionalGroupObj3D.alcohol.O[a], functionalGroupObj3D.ketone.O[k]]] }
                                }
                                functionalGroupObj3D.alcohol.O.splice(a, 1)
                                functionalGroupObj3D.ketone.O.splice(k, 1)
                            } else if (theAtom1 === theAtom2 && allAtomsTypeList3D[theAtom1] === 'N') {
                                functionalGroupObj3D.alcohol.O.splice(a, 1)
                                functionalGroupObj3D.ketone.O.splice(k, 1)
                            }
                        }
                    }
                    if (functionalGroupObj3D.alcohol && functionalGroupObj3D.alcohol.O.length === 0) { delete functionalGroupObj3D.alcohol }
                    if (functionalGroupObj3D.ketone && functionalGroupObj3D.ketone.O.length === 0) { delete functionalGroupObj3D.ketone }
                }
                // check if carboxylic acid from alcohol+aldehyde (HCOOH: carbonyl C valence 3, mis-detected as aldehyde)
                if (functionalGroupObj3D.hasOwnProperty('alcohol') && functionalGroupObj3D.hasOwnProperty('aldehyde')) {
                    for (let a = functionalGroupObj3D.alcohol.O.length - 1; a >= 0; a--) {
                        const theAtom1 = atomConnectivityList3D[functionalGroupObj3D.alcohol.O[a]][0]
                        for (let k = functionalGroupObj3D.aldehyde.O.length - 1; k >= 0; k--) {
                            const theAtom2 = atomConnectivityList3D[functionalGroupObj3D.aldehyde.O[k]][0]
                            if (theAtom1 === theAtom2 && allAtomsTypeList3D[theAtom1] === 'C') {
                                if (functionalGroupObj3D.hasOwnProperty('carboxylicAcid')) {
                                    functionalGroupObj3D.carboxylicAcid.O[functionalGroupObj3D.carboxylicAcid.O.length] = [functionalGroupObj3D.alcohol.O[a], functionalGroupObj3D.aldehyde.O[k]]
                                } else {
                                    functionalGroupObj3D.carboxylicAcid = { O: [[functionalGroupObj3D.alcohol.O[a], functionalGroupObj3D.aldehyde.O[k]]] }
                                }
                                functionalGroupObj3D.alcohol.O.splice(a, 1)
                                functionalGroupObj3D.aldehyde.O.splice(k, 1)
                            }
                        }
                    }
                    if (functionalGroupObj3D.alcohol && functionalGroupObj3D.alcohol.O.length === 0) { delete functionalGroupObj3D.alcohol }
                    if (functionalGroupObj3D.aldehyde && functionalGroupObj3D.aldehyde.O.length === 0) { delete functionalGroupObj3D.aldehyde }
                }
                // check if ester: bridging O (ether) + double O (ketone) share same carbonyl C
                // Scope: saturated acyclic mono-esters R-C(=O)-O-R'. Mirrors 2D fix with *3D globals.
                if (functionalGroupObj3D.hasOwnProperty('ether') && functionalGroupObj3D.hasOwnProperty('ketone')) {
                    for (let e = functionalGroupObj3D.ether.O.length - 1; e >= 0; e--) {
                        const etherO = functionalGroupObj3D.ether.O[e]
                        const etherNeighbors = Array.isArray(atomConnectivityList3D[etherO]) ? atomConnectivityList3D[etherO] : []
                        let esterFound = false
                        for (let ni = 0; ni < etherNeighbors.length && !esterFound; ni++) {
                            const carbonylC = etherNeighbors[ni]
                            if (allAtomsTypeList3D[carbonylC] !== 'C') continue
                            if (atomValenceList3D[carbonylC] < 3) continue
                            const carbonylNeighbors = Array.isArray(atomConnectivityList3D[carbonylC]) ? atomConnectivityList3D[carbonylC] : []
                            for (let k = 0; k < carbonylNeighbors.length && !esterFound; k++) {
                                const nAtom = carbonylNeighbors[k]
                                if (allAtomsTypeList3D[nAtom] === 'O' && atomValenceList3D[nAtom] === 2 && functionalGroupObj3D.ketone.O.indexOf(nAtom) >= 0) {
                                    const ketoneO = nAtom
                                    const ketoneIdx = functionalGroupObj3D.ketone.O.indexOf(nAtom)
                                    if (functionalGroupObj3D.hasOwnProperty('ester')) {
                                        functionalGroupObj3D.ester.O[functionalGroupObj3D.ester.O.length] = [ketoneO, etherO]
                                    } else {
                                        functionalGroupObj3D.ester = { O: [[ketoneO, etherO]] }
                                    }
                                    functionalGroupObj3D.ether.O.splice(e, 1)
                                    functionalGroupObj3D.ketone.O.splice(ketoneIdx, 1)
                                    esterFound = true
                                }
                            }
                        }
                    }
                    if (functionalGroupObj3D.ether && functionalGroupObj3D.ether.O.length === 0) { delete functionalGroupObj3D.ether }
                    if (functionalGroupObj3D.ketone && functionalGroupObj3D.ketone.O.length === 0) { delete functionalGroupObj3D.ketone }
                }
                // check if formate ester from ether+aldehyde (HCOOR'). Mirrors the 2D fix with *3D globals.
                if (functionalGroupObj3D.hasOwnProperty('ether') && functionalGroupObj3D.hasOwnProperty('aldehyde')) {
                    for (let e = functionalGroupObj3D.ether.O.length - 1; e >= 0; e--) {
                        const etherO = functionalGroupObj3D.ether.O[e]
                        const etherNeighbors = Array.isArray(atomConnectivityList3D[etherO]) ? atomConnectivityList3D[etherO] : []
                        let esterFound = false
                        for (let ni = 0; ni < etherNeighbors.length && !esterFound; ni++) {
                            const carbonylC = etherNeighbors[ni]
                            if (allAtomsTypeList3D[carbonylC] !== 'C') continue
                            if (atomValenceList3D[carbonylC] < 3) continue
                            const carbonylNeighbors = Array.isArray(atomConnectivityList3D[carbonylC]) ? atomConnectivityList3D[carbonylC] : []
                            for (let k = 0; k < carbonylNeighbors.length && !esterFound; k++) {
                                const nAtom = carbonylNeighbors[k]
                                if (allAtomsTypeList3D[nAtom] === 'O' && atomValenceList3D[nAtom] === 2 && functionalGroupObj3D.aldehyde.O.indexOf(nAtom) >= 0) {
                                    const ketoneO = nAtom
                                    const ketoneIdx = functionalGroupObj3D.aldehyde.O.indexOf(nAtom)
                                    if (functionalGroupObj3D.hasOwnProperty('ester')) {
                                        functionalGroupObj3D.ester.O[functionalGroupObj3D.ester.O.length] = [ketoneO, etherO]
                                    } else {
                                        functionalGroupObj3D.ester = { O: [[ketoneO, etherO]] }
                                    }
                                    functionalGroupObj3D.ether.O.splice(e, 1)
                                    functionalGroupObj3D.aldehyde.O.splice(ketoneIdx, 1)
                                    esterFound = true
                                }
                            }
                        }
                    }
                    if (functionalGroupObj3D.ether && functionalGroupObj3D.ether.O.length === 0) { delete functionalGroupObj3D.ether }
                    if (functionalGroupObj3D.aldehyde && functionalGroupObj3D.aldehyde.O.length === 0) { delete functionalGroupObj3D.aldehyde }
                }
                break
        }
    }
    // if no heteroatom FG was found (only C+H after skipping), treat as hydrocarbon
    if (Object.keys(functionalGroupObj3D).length === 0) {
        functionalGroupObj3D.hydrocarbon = { C: [1] }
    }
}

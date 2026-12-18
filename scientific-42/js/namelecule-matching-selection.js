(function (global) {
  'use strict';
  // Επαληθευμένες ετικέτες από τη θεωρία των κορεσμένων μονοαιθέρων.
  // docs/MONOETHERS-SCENARIO-20261026.md. Μέθοδος ονοματολογίας κατηγορίας IUPAC P-63.2.4.
  const etherNames = new Map([
    ['dimethylether', ['μεθοξυμεθάνιο', 'διμεθυλαιθέρας']],
    ['ethyl_methyl_ether', ['μεθοξυαιθάνιο', 'αιθυλομεθυλαιθέρας']],
    ['diethyl_ether', ['αιθοξυαιθάνιο', 'διαιθυλαιθέρας']],
    ['methyl_propyl_ether', ['1-μεθοξυπροπάνιο', 'μεθυλοπροπυλαιθέρας']],
    ['isopropyl_methyl_ether', ['2-μεθοξυπροπάνιο', 'ισοπροπυλομεθυλαιθέρας']],
    ['ethyl_propyl_ether', ['1-αιθοξυπροπάνιο', 'αιθυλοπροπυλαιθέρας']],
    ['butyl_methyl_ether', ['1-μεθοξυβουτάνιο', 'βουτυλομεθυλαιθέρας']],
    ['ethyl_isopropyl_ether', ['2-αιθοξυπροπάνιο', 'αιθυλοϊσοπροπυλαιθέρας']],
    ['ethyl_sec_butyl_ether', ['2-αιθοξυβουτάνιο', 'αιθυλο-sec-βουτυλαιθέρας']],
    ['isobutyl_isopropyl_ether', ['1-ισοπροποξυ-2-μεθυλοπροπάνιο', 'ισοβουτυλοϊσοπροπυλαιθέρας']],
    ['tert_butyl_isopropyl_ether', ['2-ισοπροποξυ-2-μεθυλοπροπάνιο', 'tert-βουτυλοϊσοπροπυλαιθέρας']]
  ]);

  function commonName(id, canonical) {
    const names = etherNames.get(id);
    return names?.[0] === canonical?.trim().normalize('NFC') ? names?.[1] : undefined;
  }

  function distinctCommonNames(entries) {
    const buckets = new Map();
    for (const {id, name} of entries) {
      const label = commonName(id, name);
      if (!label) continue;
      const key = label.normalize('NFC').toLocaleLowerCase('el');
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(id);
    }
    return new Set([...buckets.values()].filter(ids => ids.length === 1).flat());
  }

  function levelsByMolecule() {
    const evidence = new Map();
    function add(id, level) {
      if (!evidence.has(id)) evidence.set(id, new Set());
      evidence.get(id).add(level);
    }
    const profiles = global.NameleculeCheckpointBanks.list().concat(
      ['monoalcohols','other-alcohols'].map(source => global.NameleculeGameProfiles.get(source)));
    for (const profile of profiles) {
      for (const level of [1,2,3]) for (const id of profile.levelBands[level] || []) add(id,level);
    }
    for (const assignment of global.NameleculeMatchingPractice.list()) {
      for (const id of assignment.added) add(id,assignment.level);
    }
    return evidence;
  }

  function index(entries) {
    const levels = levelsByMolecule();
    const counts = new Map();
    const commonIds = distinctCommonNames(entries);
    for (const {classification} of entries) {
      const key = classification.seriesKey;
      counts.set(key,(counts.get(key) || 0) + 1);
    }
    return {
      counts,
      candidates(families, level, nameMode) {
        return entries.filter(row => families.has(row.classification.seriesKey) &&
          (nameMode !== 'common' || commonIds.has(row.id)) && (!level ||
          (row.alkaneLevel ? row.alkaneLevel === level :
            levels.get(row.id)?.size === 1 && levels.get(row.id).has(level))));
      }
    };
  }
  global.NameleculeMatchingSelection = Object.freeze({index, commonName, distinctCommonNames});
})(globalThis);

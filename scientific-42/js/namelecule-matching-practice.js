/* Εγκεκριμένες προσθήκες στην προαιρετική εξάσκηση, ανά στάση και επίπεδο. */
(function (global) {
  'use strict';

  const assignments = [
    {bank: 'alkynes-completion-v1', stops: ['alkynes-foundations', 'alkynes-application'], level: 1,
      label: 'Αλκίνια', added: ['propyne']},
    {bank: 'monoether-completion-v1', stops: ['monoether-application'], level: 2,
      label: 'Αιθέρες', added: ['butyl_methyl_ether', 'ethyl_propyl_ether'],
      observe: 'Εντόπισε το O στα δύο ισομερή. Πόσα άτομα C βρίσκονται σε κάθε πλευρά του; Σύγκρινε την κατανομή πριν αντιστοιχίσεις τα ονόματα.',
      feedback: 'Στο 1-μεθοξυβουτάνιο η κατανομή είναι 1 και 4 άτομα C. Στο 1-αιθοξυπροπάνιο είναι 2 και 3. Το O συνδέει τα δύο μέρη.'},
    {bank: 'saturated-monoaldehyde-completion-v1', stops: ['saturated-monoaldehyde-foundations', 'saturated-monoaldehyde-application'], level: 1,
      label: 'Κορεσμένες μονοαλδεΰδες', added: ['methanal']},
    {bank: 'saturated-monocarboxylic-acid-completion-v1', stops: ['saturated-monocarboxylic-acid-foundations', 'saturated-monocarboxylic-acid-application'], level: 1,
      label: 'Κορεσμένα μονοκαρβοξυλικά οξέα', added: ['methanoicacid']},
    {bank: 'saturated-monocarboxylic-acid-completion-v1', stops: ['saturated-monocarboxylic-acid-application'], level: 3,
      label: 'Κορεσμένα μονοκαρβοξυλικά οξέα', added: ['ethyl_3_isopropyl_2_dimethyl_4_5_hexanoic_acid']},
    {bank: 'other-carboxylic-acid-completion-v1', stops: ['other-carboxylic-acid-application'], level: 2,
      label: 'Άλλα καρβοξυλικά οξέα', added: ['propanedioic_acid'],
      observe: 'Εντόπισε τα καρβοξύλια και μέτρησέ τα. Ποιο τμήμα της ονομασίας δηλώνει το πλήθος τους;',
      feedback: 'Στη δομή HOOC–CH₂–COOH υπάρχουν δύο καρβοξυλομάδες, μία σε κάθε άκρο της αλυσίδας.'}
  ].map(entry => Object.freeze({...entry, stops: Object.freeze(entry.stops), added: Object.freeze(entry.added)}));

  function forStop(setId) {
    return assignments.filter(entry => entry.stops.includes(setId));
  }

  function pool(entry) {
    const bank = global.NameleculeCheckpointBanks.get(entry.bank);
    const original = bank?.levelBands[entry.level];
    if (!original) throw new Error('Η εγκεκριμένη δεξαμενή δεν είναι διαθέσιμη.');
    return [...new Set([...original, ...entry.added])];
  }

  global.NameleculeMatchingPractice = Object.freeze({forStop, pool, list: () => assignments.slice()});
})(typeof window !== 'undefined' ? window : globalThis);

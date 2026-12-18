/* Presentation evidence from the verified molecular graph and numbered parent. */
(function (global) {
  'use strict';
  const families = Object.freeze({
    alkanes: 'Αλκάνια', alkenes: 'Αλκένια', alkadienes: 'Αλκαδιένια', alkynes: 'Αλκίνια', enynes: 'Αλκενίνια',
    halogen: 'Αλκυλαλογονίδια', alcohol: 'Αλκοόλες', ether: 'Αιθέρες', aldehyde: 'Αλδεΰδες', ketone: 'Κετόνες',
    carboxylicAcid: 'Καρβοξυλικά οξέα', ester: 'Εστέρες', nitro: 'Νιτροενώσεις', cyanide: 'Νιτρίλια',
    hydroxyNitriles: 'Υδροξυνιτρίλια', amine: 'Αμίνες', aminoAcids: 'Αμινοξέα',
    oxoCarboxylicAcids: 'Οξοκαρβοξυλικά οξέα', hydroxyAcids: 'Υδροξυοξέα'
  });
  const groups = {
    alcohol: ['αλκοολική ομάδα OH', 'αλκοολικές ομάδες OH', 'τις αλκοολικές ομάδες OH'],
    ether: ['αιθερικό O που συνδέει δύο άτομα άνθρακα', 'αιθερικά άτομα O που συνδέουν άτομα άνθρακα', 'τις συνδέσεις C–O–C'],
    aldehyde: ['αλδεϋδική ομάδα', 'αλδεϋδικές ομάδες', 'τις αλδεϋδικές ομάδες'],
    ketone: ['κετονική ομάδα', 'κετονικές ομάδες', 'τις κετονικές ομάδες'],
    carboxylicAcid: ['καρβοξυλομάδα', 'καρβοξυλομάδες', 'τις καρβοξυλομάδες'],
    ester: ['εστερική ομάδα', 'εστερικές ομάδες', 'τις εστερικές ομάδες'],
    nitro: ['νιτροομάδα', 'νιτροομάδες', 'τις νιτροομάδες'],
    cyanide: ['ομάδα C≡N', 'ομάδες C≡N', 'τις ομάδες C≡N'],
    amine: ['αμινομάδα', 'αμινομάδες', 'τις αμινομάδες'],
    F: ['άτομο F', 'άτομα F', 'τα άτομα F'], Cl: ['άτομο Cl', 'άτομα Cl', 'τα άτομα Cl'],
    Br: ['άτομο Br', 'άτομα Br', 'τα άτομα Br'], I: ['άτομο I', 'άτομα I', 'τα άτομα I']
  };
  const ascending = (a, b) => a - b;
  const alkylGroups = {
    methyl: ['μεθυλομάδα', 'μεθυλομάδες'],
    ethyl: ['αιθυλομάδα', 'αιθυλομάδες'],
    propyl: ['προπυλομάδα', 'προπυλομάδες'],
    isopropyl: ['ισοπροπυλομάδα', 'ισοπροπυλομάδες']
  };
  const alkylName = part => Object.hasOwn(alkylGroups, part?.alkyl) ? alkylGroups[part.alkyl] : null;

  function fromGraph(graph, parent, classification) {
    if (!graph?.atoms?.length || !Array.isArray(parent) || !parent.length || !families[classification?.seriesKey]) return null;
    const elements = [null, ...graph.atoms.map(atom => atom.el)];
    const neighbors = elements.map(() => []);
    for (const [a, b, order] of graph.bonds) {
      neighbors[a].push({id:b, element:elements[b], order});
      neighbors[b].push({id:a, element:elements[a], order});
    }
    const position = new Map(parent.map((id, index) => [id, index + 1]));
    if (new Set(parent).size !== parent.length || parent.some(id => elements[id] !== 'C') ||
        parent.slice(1).some((id, i) => !neighbors[id].some(edge => edge.id === parent[i]))) return null;
    const recognized = Object.fromEntries(Object.keys(groups).map(key => [key, []]));
    const pieces = {ether: [], ester: []};
    const etherSides = [];
    const carbonyl = id => neighbors[id].some(edge => edge.element === 'O' && edge.order === 2);
    function component(start, excluded) {
      const visited = new Set(excluded);
      const pending = [start];
      const members = [];
      while (pending.length) {
        const id = pending.pop();
        if (visited.has(id)) continue;
        visited.add(id);
        members.push(id);
        for (const edge of neighbors[id]) if (!visited.has(edge.id)) pending.push(edge.id);
      }
      return members;
    }
    const carbons = members => members.filter(id => elements[id] === 'C');
    const add = (kind, anchor) => recognized[kind].push(position.get(anchor) || null);
    const ordinaryAtom = id => {
      const {charge, chg, radical, isotope, massDifference, hydrogenCount, valence} = graph.atoms[id - 1];
      return !charge && !chg && !radical && !isotope && !massDifference && !hydrogenCount &&
        (!valence || valence === (elements[id] === 'C' ? 4 : elements[id] === 'H' ? 1 : 2));
    };

    function alkylIdentity(members, carbonIds, root, anchor) {
      if (!carbonIds.length || carbonIds.length > 3) return null;
      const inside = new Set(members);
      for (const id of members) {
        const links = neighbors[id];
        if (!ordinaryAtom(id) || new Set(links.map(link => link.id)).size !== links.length ||
            links.some(link => link.order !== 1)) return null;
        const outside = links.filter(link => !inside.has(link.id));
        if (id === root ? outside.length !== 1 || outside[0].id !== anchor : outside.length !== 0) return null;
        if (elements[id] === 'H' ? links.length !== 1 || links[0].element !== 'C' :
            elements[id] !== 'C' || links.length > 4) return null;
      }
      // These small, connected carbon trees have only one skeleton per size.
      // The attachment is at an end or the middle only for the three-carbon tree.
      const degrees = carbonIds.map(id => neighbors[id].filter(link => link.element === 'C' && inside.has(link.id)).length);
      if (degrees.reduce((sum, degree) => sum + degree, 0) !== 2 * (carbonIds.length - 1)) return null;
      if (carbonIds.length === 1) return 'methyl';
      if (carbonIds.length === 2) return 'ethyl';
      return degrees[carbonIds.indexOf(root)] === 2 ? 'isopropyl' : 'propyl';
    }

    for (let id = 1; id < elements.length; id++) {
      const adjacent = neighbors[id];
      const element = elements[id];
      const carbon = adjacent.filter(edge => edge.element === 'C');
      if (element === 'O' && carbon.length === 2 && carbon.every(edge => edge.order === 1)) {
        const acyl = carbon.find(edge => carbonyl(edge.id));
        const first = acyl ?? carbon[0];
        const second = carbon.find(edge => edge !== first);
        const kind = acyl ? 'ester' : 'ether';
        const canNameSides = kind === 'ether' && adjacent.length === 2 && ordinaryAtom(id);
        const sides = [first, second].map(edge => {
          const members = component(edge.id, [id]);
          const carbonIds = carbons(members);
          const side = {size:carbonIds.length, rootDegree:neighbors[edge.id].filter(link => link.element === 'C').length};
          const alkyl = canNameSides && alkylIdentity(members, carbonIds, edge.id, id);
          if (alkyl) side.alkyl = alkyl;
          return side;
        });
        const sizes = sides.map(side => side.size);
        pieces[kind].push(acyl ? sizes : sizes.sort(ascending));
        if (kind === 'ether') etherSides.push(sides.sort((a,b) => a.size - b.size || a.rootDegree - b.rootDegree));
        add(kind, acyl?.id ?? carbon.find(edge => position.has(edge.id))?.id);
      } else if (element === 'O' && carbon.length === 1 && carbon[0].order === 1 &&
          adjacent.every(edge => edge.element === 'C' || edge.element === 'H')) {
        add(carbonyl(carbon[0].id) ? 'carboxylicAcid' : 'alcohol', carbon[0].id);
      } else if (element === 'C' && carbonyl(id) && adjacent.every(edge => edge.element === 'C' ||
          edge.element === 'H' || (edge.element === 'O' && edge.order === 2))) {
        if (carbon.length <= 1) add('aldehyde', id);
        else if (carbon.length === 2) add('ketone', id);
      } else if (element === 'N' && carbon.length === 1) {
        if (carbon[0].order === 3) add('cyanide', carbon[0].id);
        else if (adjacent.filter(edge => edge.element === 'O').length === 2) add('nitro', carbon[0].id);
        else if (carbon[0].order === 1 && adjacent.every(edge => edge.element === 'C' || edge.element === 'H')) add('amine', carbon[0].id);
      } else if (['F', 'Cl', 'Br', 'I'].includes(element) && carbon.length === 1) {
        add(element, carbon[0].id);
      }
    }

    const multiple = {2: [], 3: []};
    for (const [a, b, order] of graph.bonds) {
      if (!multiple[order] || elements[a] !== 'C' || elements[b] !== 'C') continue;
      multiple[order].push(Math.abs(position.get(a) - position.get(b)) === 1 ? Math.min(position.get(a), position.get(b)) : null);
    }
    const branches = [];
    parent.forEach((id, index) => {
      for (const edge of neighbors[id]) {
        if (edge.element !== 'C' || edge.order !== 1 || position.has(edge.id)) continue;
        const members = component(edge.id, parent);
        if (!members.every(member => ['C','H'].includes(elements[member]) &&
            neighbors[member].every(link => link.order === 1))) continue;
        const carbonIds = carbons(members);
        const branch = {size:carbonIds.length, locant:index + 1,
          rootDegree:neighbors[edge.id].filter(link => link.element === 'C' && link.id !== id).length};
        const alkyl = alkylIdentity(members, carbonIds, edge.id, id);
        if (alkyl) branch.alkyl = alkyl;
        branches.push(branch);
      }
    });
    const neighborhoods = {};
    for (let id = 1; id < elements.length; id++) {
      if (elements[id] === 'H') continue;
      const pattern = [elements[id], ...neighbors[id].filter(edge => edge.element !== 'H')
        .map(edge => edge.order + edge.element).sort()].join('|');
      neighborhoods[pattern] = (neighborhoods[pattern] || 0) + 1;
    }
    for (const values of [...Object.values(recognized), ...Object.values(multiple)]) values.sort(ascending);
    for (const values of Object.values(pieces)) values.sort((a,b) => a[0]-b[0] || a[1]-b[1]);
    branches.sort((a,b) => a.locant-b.locant || a.size-b.size || a.rootDegree-b.rootDegree);
    return {family:classification.seriesKey, carbon:elements.filter(element => element === 'C').length,
      parent:parent.length, groups:recognized, multiple, pieces, etherSides, branches, neighborhoods};
  }

  function describeBranches(branches) {
    if (!branches.length) return 'δεν υπάρχει αλκυλομάδα';
    const generic = ({size, locant, rootDegree}) => 'εντοπίζεται διακλάδωση με ' +
      (size === 1 ? 'ένα άτομο C' : size + ' άτομα C') + ' στη θέση ' + locant +
      (size >= 3 ? ' (στο σημείο σύνδεσης έχει ' + rootDegree + ' γειτονικά άτομα C εντός της ομάδας)' : '');

    const byName = new Map();
    const descriptions = [];
    for (const branch of branches) {
      const name = alkylName(branch);
      if (!name) {
        descriptions.push({branch});
        continue;
      }
      if (!byName.has(name)) {
        const attachment = branch.size === 3
          ? branch.rootDegree === 2
            ? ' (σύνδεση μέσω του κεντρικού ατόμου C με δύο γειτονικά άτομα C της ομάδας)'
            : ' (σύνδεση μέσω τερματικού ατόμου C με ένα γειτονικό άτομο C της ομάδας)'
          : '';
        const group = {name, count:0, locants:new Map(), attachment};
        byName.set(name, group);
        descriptions.push(group);
      }
      const group = byName.get(name);
      group.count++;
      group.locants.set(branch.locant, (group.locants.get(branch.locant) || 0) + 1);
    }
    return descriptions.map(({branch, name, count, locants, attachment}) => {
      if (branch) return generic(branch);
      if (count === 1) return 'εντοπίζεται ' + name[0] + ' στη θέση ' + locants.keys().next().value + attachment;
      const prefix = 'εντοπίζονται ' + count + ' ' + name[1];
      if (locants.size === 1) return prefix + ' στη θέση ' + locants.keys().next().value + attachment;
      if (locants.size === count) {
        const positions = [...locants.keys()];
        const last = positions.pop();
        return prefix + ' στις θέσεις ' + positions.join(', ') + ' και ' + last + attachment;
      }
      return prefix + ' (' + [...locants].map(([locant, quantity]) => quantity + ' στη θέση ' + locant).join(', ') + ')' + attachment;
    }).join(' και ');
  }

  function differences(target, chosen, nameMode = 'iupac') {
    if (!target || !chosen) return [];
    const result = [];
    const record = (key, a, b, hint) => {
      result.push({key, text:'Στη δομή ' + a + '. Το όνομα που επέλεξες αντιστοιχεί σε ένωση όπου ' + b + '. ' + hint});
    };
    const add = (key, a, b, hint) => {
      if (a !== b) record(key, a, b, hint);
    };
    const number = count => count === 1 ? 'υπάρχει ένα άτομο άνθρακα' : 'υπάρχουν ' + count + ' άτομα άνθρακα';
    for (const [key, [singular, plural, clue]] of Object.entries(groups)) {
      const a = target.groups[key], b = chosen.groups[key];
      const describe = values => values.length === 0 ? 'δεν εντοπίζεται ' + singular :
        values.length === 1 ? 'εντοπίζεται ' + singular : 'εντοπίζονται ' + values.length + ' ' + plural;
      let hint = 'Σύγκρινε ' + clue + '.';
      if (key === 'alcohol' && (target.groups.carboxylicAcid.length || chosen.groups.carboxylicAcid.length)) {
        hint = 'Έλεγξε αν η OH αποτελεί μέρος καρβοξυλομάδας.';
      } else if (key === 'ether' && (target.groups.ester.length || chosen.groups.ester.length)) {
        hint = 'Έλεγξε αν ένα από τα άτομα άνθρακα που συνδέονται με το O ανήκει σε ομάδα C=O.';
      }
      add('group:' + key, describe(a), describe(b), hint);
    }
    for (const order of [2,3]) {
      const a = target.multiple[order], b = chosen.multiple[order];
      const bond = order === 2 ? ['διπλός','διπλοί'] : ['τριπλός','τριπλοί'];
      const describe = values => (values.length === 0 ? 'δεν υπάρχει ' + bond[0] + ' δεσμός' :
        values.length === 1 ? 'υπάρχει ' + bond[0] + ' δεσμός' : 'υπάρχουν ' + values.length + ' ' + bond[1] + ' δεσμοί') + ' μεταξύ ατόμων άνθρακα';
      add('bond:' + order, describe(a), describe(b), 'Σύγκρινε τους δεσμούς.');
    }
    add('carbon', number(target.carbon), number(chosen.carbon), 'Μέτρησε ξανά τα άτομα άνθρακα της δομής.');
    const parentSize = count => 'η κύρια αλυσίδα έχει ' + (count === 1 ? 'ένα άτομο άνθρακα' : count + ' άτομα άνθρακα');
    if (nameMode !== 'common') add('parent', parentSize(target.parent), parentSize(chosen.parent), 'Εντόπισε την κύρια αλυσίδα.');
    for (const kind of ['ether','ester']) {
      const a = target.pieces[kind], b = chosen.pieces[kind];
      if (a.length !== 1 || b.length !== 1) continue;
      if (a[0][0] === b[0][0] && a[0][1] === b[0][1]) continue;
      const quantity = count => count === 1 ? 'ένα άτομο άνθρακα' : count + ' άτομα άνθρακα';
      const describe = ([first, second], sides) => {
        if (kind === 'ester') return 'το όξινο σκέλος έχει ' + quantity(first) + ' και το αλκοολικό ' + quantity(second);
        if (sides?.some(alkylName)) {
          const names = sides.map(alkylName);
          const side = (name, index) => name ? 'μία ' + name[0] : 'μία ομάδα με ' +
            (sides[index].size === 1 ? 'ένα άτομο C' : sides[index].size + ' άτομα C');
          return 'το αιθερικό O συνδέεται με ' + (names[0] && names[0] === names[1] ?
            'δύο ' + names[0][1] : names.map(side).join(' και '));
        }
        if (first === 1 && second === 1) return 'οι δύο πλευρές του αιθερικού O έχουν από ένα άτομο άνθρακα';
        return 'οι δύο πλευρές του αιθερικού O έχουν ' + first + ' και ' + second + ' άτομα άνθρακα';
      };
      record('pieces:' + kind, describe(a[0], target.etherSides?.[0]), describe(b[0], chosen.etherSides?.[0]),
        'Έλεγξε τη συνδεσμολογία γύρω από το O.');
    }
    if (nameMode === 'common') {
      const [a] = target.etherSides || [], [b] = chosen.etherSides || [];
      if (a && b) {
        for (const [index, side] of a.entries()) {
          if (side.size !== b[index].size || side.rootDegree === b[index].rootDegree) continue;
          const degree = count => count === 0 ? 'κανένα γειτονικό άτομο άνθρακα' :
            count === 1 ? 'ένα γειτονικό άτομο άνθρακα' : count + ' γειτονικά άτομα άνθρακα';
          const describe = part => {
            const name = alkylName(part);
            if (!name) return 'το άτομο άνθρακα της ομάδας των ' + part.size +
              ' που συνδέεται με το O έχει ' + degree(part.rootDegree);
            const count = part.rootDegree === 1 ? 'ένα γειτονικό άτομο C' : part.rootDegree + ' γειτονικά άτομα C';
            return 'στην ' + name[0] + ', το άτομο C που συνδέεται με το O έχει ' + count + ' εντός της ομάδας';
          };
          record('ether-attachment', describe(side), describe(b[index]), 'Σύγκρινε τα σημεία σύνδεσης των ομάδων με το O.');
        }
      }
      return result;
    }
    const describePositions = values => values.length === 1 ? 'στη θέση ' + values[0] : 'στις θέσεις ' + values.join(', ');
    for (const [key, [singular, plural, clue]] of Object.entries(groups)) {
      const a = target.groups[key], b = chosen.groups[key];
      if (!a.length || a.length !== b.length || a.includes(null) || b.includes(null)) continue;
      if (key === 'ether') {
        const describe = values => values.length === 1
          ? 'το αιθερικό O συνδέεται με το άτομο άνθρακα στη θέση ' + values[0] + ' της κύριας αλυσίδας'
          : 'τα αιθερικά άτομα O συνδέονται με άτομα άνθρακα της κύριας αλυσίδας στις θέσεις ' + values.join(', ');
        add('locant:' + key, describe(a), describe(b), 'Έλεγξε σε ποιο άτομο άνθρακα συνδέεται το O.');
        continue;
      }
      const describe = values => (values.length === 1 ? 'εντοπίζεται ' + singular + ' ' : 'εντοπίζονται ' + plural + ' ') + describePositions(values);
      add('locant:' + key, describe(a), describe(b), 'Σύγκρινε ' + clue + ' στην αριθμημένη κύρια αλυσίδα.');
    }
    for (const order of [2,3]) {
      const a = target.multiple[order], b = chosen.multiple[order];
      if (!a.length || a.length !== b.length || a.includes(null) || b.includes(null)) continue;
      const bond = order === 2 ? ['διπλός','διπλοί'] : ['τριπλός','τριπλοί'];
      const describe = values => (values.length === 1 ? 'ο ' + bond[0] + ' δεσμός αρχίζει ' : 'οι ' + bond[1] + ' δεσμοί αρχίζουν ') +
        describePositions(values) + ' της κύριας αλυσίδας';
      add('bond-locant:' + order, describe(a), describe(b), 'Σύγκρινε τους αριθμούς θέσης στην κύρια αλυσίδα.');
    }
    if (target.branches.length !== chosen.branches.length || target.branches.some((branch, index) => {
      const other = chosen.branches[index];
      return branch.size !== other.size || branch.locant !== other.locant ||
        (branch.size >= 3 && branch.rootDegree !== other.rootDegree);
    })) {
      record('branches', describeBranches(target.branches), describeBranches(chosen.branches),
        'Σύγκρινε το μέγεθος και τη σύνδεση των διακλαδώσεων.');
    }
    if (!result.length && target.family !== chosen.family) {
      add('family', 'η οικογένεια είναι «' + families[target.family] + '»', 'η οικογένεια είναι «' + families[chosen.family] + '»',
        'Εντόπισε τους πολλαπλούς δεσμούς και τις χαρακτηριστικές ομάδες.');
    }
    if (!result.length) {
      for (const key of new Set([...Object.keys(target.neighborhoods), ...Object.keys(chosen.neighborhoods)])) {
        const [atom, ...adjacent] = key.split('|');
        if (!adjacent.length || (target.neighborhoods[key] || 0) === (chosen.neighborhoods[key] || 0)) continue;
        const type = {1:'απλό',2:'διπλό',3:'τριπλό'};
        if (adjacent.some(edge => !type[edge[0]])) continue;
        const pattern = 'άτομα ' + atom + ' με ' + adjacent.map(edge => type[edge[0]] + ' δεσμό προς ' + edge.slice(1)).join(' και ');
        add('neighbors', 'το πλήθος για το μοτίβο «' + pattern + '» είναι ' + (target.neighborhoods[key] || 0),
          'το αντίστοιχο πλήθος είναι ' + (chosen.neighborhoods[key] || 0), 'Σύγκρινε τα γειτονικά άτομα και τους δεσμούς τους.');
        break;
      }
    }
    return result;
  }

  function compare(target, chosen, nameMode) {
    const found = differences(target, chosen, nameMode);
    if (!found.length) return null;
    const first = found[0];
    const feedback = (primary, extra) => ({
      key:primary.key, text:primary.text, detail:extra.map(item => item.text).join(' '), sections:[primary, ...extra]
    });
    const etherAlkyne = (target.family === 'ether' && chosen.family === 'alkynes') ||
      (chosen.family === 'ether' && target.family === 'alkynes');
    if (etherAlkyne && target.groups.ether.length + chosen.groups.ether.length === 1 &&
        target.multiple[3].length + chosen.multiple[3].length === 1) {
      const traits = row => (row.carbon === 1 ? 'ένα άτομο άνθρακα' : row.carbon + ' άτομα άνθρακα') +
        (row.family === 'ether' ? ' και ένα O που συνδέεται με δύο άτομα άνθρακα' : ' και έναν τριπλό δεσμό μεταξύ ατόμων άνθρακα');
      const primary = {key:'ether-alkyne', text:'Η δομή έχει ' + traits(target) +
        '. Το όνομα που επέλεξες αντιστοιχεί σε ένωση που έχει ' + traits(chosen) + '.'};
      return feedback(primary, found.filter(item => item.key === 'parent'));
    }
    const optional = found.slice(1).filter(item => item.key !== 'parent' ||
      target.parent !== target.carbon || chosen.parent !== chosen.carbon);
    return feedback(first, optional.slice(0, 2));
  }
  global.NameleculeMatchingChemistry = Object.freeze({ families, fromGraph, differences, compare });
})(globalThis);

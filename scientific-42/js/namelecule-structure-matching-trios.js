(function (global) {
  'use strict';
  function eligible(library, level, pool = null) {
    const complete = library.filter(entry => typeof entry.name === 'string' && entry.name.trim() &&
      global.NameleculeUnifiedLibrary.review('matching', entry).accepted &&
      (!level || entry.alkaneLevel === level) && (!pool || pool.includes(entry.id)));
    const names = new Map();
    for (const entry of complete) {
      const key = entry.name.trim().normalize('NFC').toLocaleLowerCase('el');
      names.set(key, (names.get(key) || 0) + 1);
    }
    return complete.filter(entry => names.get(entry.name.trim().normalize('NFC').toLocaleLowerCase('el')) === 1);
  }

  function deck(ids, shuffle, random = Math.random, first = []) {
    if (ids.length < 3 || new Set(ids).size !== ids.length) throw new Error('Χρειάζονται τρία διαφορετικά μόρια.');
    if (first.length > 3 || !first.every(id => ids.includes(id))) throw new Error('Λείπει μόριο της πρώτης τριάδας.');
    const count = ids.length * (ids.length - 1) * (ids.length - 2) / 6;
    let cursor, increment, left = 0, order, last;
    function gcd(a, b) {
      while (b) [a, b] = [b, a % b];
      return a;
    }
    function at(rank) {
      let i = 0;
      let j = 1;
      for (; i < order.length - 2; i += 1) {
        const remaining = order.length - i - 1;
        const block = remaining * (remaining - 1) / 2;
        if (rank < block) break;
        rank -= block;
      }
      for (j = i + 1; rank >= order.length - j - 1; j += 1) rank -= order.length - j - 1;
      return [order[i], order[j], order[j + 1 + rank]];
    }
    function next() {
      if (!left) {
        order = shuffle(ids);
        cursor = Math.floor(random() * count);
        increment = Math.max(1, Math.floor(random() * count));
        while (gcd(increment, count) !== 1) increment -= 1;
        while (!last && !first.every(id => at(cursor).includes(id))) cursor = (cursor + increment) % count;
        if (count > 1 && last && at(cursor).every(id => last.includes(id))) cursor = (cursor + increment) % count;
        left = count;
      }
      last = at(cursor);
      cursor = (cursor + increment) % count;
      left -= 1;
      return shuffle(last);
    }
    return Object.freeze({ count, next });
  }
  global.NameleculeMatchingTrios = Object.freeze({ eligible, deck });
})(typeof window !== 'undefined' ? window : globalThis);

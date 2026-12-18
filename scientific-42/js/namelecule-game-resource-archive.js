/* Κοινή αποθήκη των αυτόνομων παιχνιδιών. Οι πόροι είναι αμετάβλητοι και αναφέρονται με SHA-256. */
(() => {
  'use strict';
  const database = 'namelecule-game-resource-archive-v1';
  const encoder = new TextEncoder();
  const modes = ['condensed', 'expanded', 'skeletal', '3d'];
  const maxBytes = 1024 * 1024;
  const hex = /^[0-9a-f]{64}$/;
  let connection;
  let writes = Promise.resolve();

  async function hash(text) {
    const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(text));
    return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
  }
  const attemptHash = (scope, id, body) => hash(JSON.stringify([scope, id, body]));
  const sessionKey = (scope, id) => 'namelecule-archive-pending:' + JSON.stringify([scope, id]);
  const mutable = new Set(['initialState', 'representation', 'outcome', 'feedback', 'pairs', 'checked', 'mode', 'nameMode']);
  function fixed(data) {
    return JSON.stringify(Object.keys(data).filter(key => !mutable.has(key)).sort().map(key => [key, data[key]]));
  }
  async function savedData(scope, id, record) {
    if (!record || typeof record.body !== 'string' || await attemptHash(scope, id, record.body) !== record.sha) return null;
    const original = JSON.parse(record.body);
    try {
      const shadow = JSON.parse(sessionStorage.getItem(sessionKey(scope, id)));
      if (shadow?.base === record.sha && shadow.updated >= record.updated && typeof shadow.body === 'string' &&
          await attemptHash(scope, id, shadow.body) === shadow.sha) {
        const pending = JSON.parse(shadow.body);
        if (fixed(original) === fixed(pending)) return {data:pending, updated:shadow.updated};
      }
    } catch (_) { /* Η έγκυρη μόνιμη εγγραφή παραμένει διαθέσιμη. */ }
    return {data:original, updated:record.updated};
  }
  function open() {
    if (!connection) connection = new Promise((resolve, reject) => {
      const request = indexedDB.open(database, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('resources');
        request.result.createObjectStore('attempts', {keyPath: ['scope', 'id']}).createIndex('scope', 'scope');
        request.result.createObjectStore('latest');
      };
      request.onsuccess = () => {
        request.result.onversionchange = () => { request.result.close(); connection = null; };
        resolve(request.result);
      };
      request.onblocked = () => reject(new Error('Η αποθήκη χρησιμοποιείται από άλλη έκδοση.'));
      request.onerror = () => reject(request.error);
    }).catch(error => { connection = null; throw error; });
    return connection;
  }
  function value(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  function finish(transaction) {
    return new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onabort = () => reject(transaction.error || new Error('Η αρχειοθέτηση ακυρώθηκε.'));
    });
  }
  async function prepare(snapshots) {
    const resources = new Map();
    const molecules = await Promise.all(snapshots.map(async snapshot => {
      const refs = {};
      await Promise.all(modes.map(async mode => {
        const text = snapshot.forms[mode];
        if (typeof text !== 'string' || !text.trim()) return;
        const bytes = encoder.encode(text).byteLength;
        if (bytes > maxBytes) throw new Error('Ο μοριακός πόρος υπερβαίνει το όριο μεγέθους.');
        const sha = await hash(text);
        resources.set(sha, {text, bytes});
        refs[mode] = sha;
      }));
      if (!refs.condensed) throw new Error('Λείπει ο αρχικός συνεπτυγμένος τύπος.');
      return {id: snapshot.id, name: snapshot.name, layout: snapshot.layout, refs};
    }));
    return {molecules, resources};
  }
  function save(scope, id, data, resources = new Map(), version, updated = Date.now()) {
    const body = JSON.stringify(data);
    const work = writes.then(async () => {
      const sha = await attemptHash(scope, id, body);
      const key = sessionKey(scope, id);
      const base = version?.version || null;
      const shadow = JSON.stringify({body, sha, updated, base});
      let temporary = false;
      let conflict = false;
      try { sessionStorage.setItem(key, shadow); temporary = !resources.size; } catch (_) {}
      try {
        const db = await open();
        const transaction = db.transaction(['resources', 'attempts', 'latest'], 'readwrite', {durability: 'strict'});
        const committed = finish(transaction);
        const store = transaction.objectStore('resources');
        let writeError;
        try {
          for (const [ref, record] of resources) {
            const check = store.get(ref);
            check.onsuccess = () => {
              if (!check.result || check.result.text !== record.text || check.result.bytes !== record.bytes) store.put(record, ref);
            };
          }
          const attempts = transaction.objectStore('attempts');
          const previous = attempts.get([scope, id]);
          previous.onsuccess = () => {
            if ((previous.result?.sha || null) !== base) {
              conflict = true;
              transaction.abort();
              return;
            }
            try {
              attempts.put({scope, id, body, sha, updated});
              transaction.objectStore('latest').put(id, scope);
            } catch (error) {
              writeError = error;
              transaction.abort();
            }
          };
        } catch (error) {
          transaction.abort();
          await committed.catch(() => {});
          throw error;
        }
        await committed.catch(error => { throw writeError || error; });
      } catch (error) {
        throw Object.assign(new Error('Η αρχειοθέτηση απέτυχε.', {cause: error}), {temporary: temporary && !conflict, conflict});
      }
      if (version) version.version = sha;
      try { if (sessionStorage.getItem(key) === shadow) sessionStorage.removeItem(key); } catch (_) {}
    });
    writes = work.catch(() => {});
    return work;
  }
  async function read(scope, id) {
    const explicit = Boolean(id);
    const db = await open();
    if (!id) id = await value(db.transaction('latest').objectStore('latest').get(scope));
    if (!id) return null;
    const record = await value(db.transaction('attempts').objectStore('attempts').get([scope, id]));
    if (!record && explicit) return null;
    const snapshot = await savedData(scope, id, record);
    const data = snapshot?.data;
    if (!data) return {id, invalid: true};
    if (!Array.isArray(data.molecules) || data.molecules.length < 1 || data.molecules.length > 3) return {id, invalid: true};
    const snapshots = await Promise.all(data.molecules.map(async molecule => {
      const forms = {};
      await Promise.all(modes.map(async mode => {
        const ref = molecule.refs?.[mode];
        if (typeof ref !== 'string' || !hex.test(ref)) return;
        const resource = await value(db.transaction('resources').objectStore('resources').get(ref));
        if (typeof resource?.text === 'string' && typeof resource.bytes === 'number' && resource.bytes <= maxBytes &&
            encoder.encode(resource.text).byteLength === resource.bytes && await hash(resource.text) === ref) forms[mode] = resource.text;
      }));
      return {id: molecule.id, name: molecule.name, layout: molecule.layout, forms};
    }));
    return {id, data, snapshots, version: record.sha, updated:snapshot.updated};
  }
  async function list(scope) {
    const db = await open();
    const rows = await value(db.transaction('attempts').objectStore('attempts').index('scope').getAll(scope));
    return Promise.all(rows.sort((a, b) => b.updated - a.updated).map(async row => {
      const data = (await savedData(scope, row.id, row))?.data;
      return {id: row.id, label: data?.molecules?.map(molecule => molecule.name).join(' / '), outcome: data?.outcome,
        round: data?.round, exercise: data?.exercise};
    }));
  }
  function history(scope, section, select, presentation = {}) {
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    const entries = document.createElement('ul');
    summary.textContent = presentation.title || 'Αποθηκευμένες προσπάθειες';
    details.append(summary, entries);
    section.append(details);
    details.addEventListener('toggle', async () => {
      if (!details.open) return;
      try {
        const rows = await list(scope);
        const items = rows.map(row => {
          const item = document.createElement('li');
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = presentation.label ? presentation.label(row) : (row.label || 'Μη επαληθεύσιμη εγγραφή') +
            (row.outcome === 'correct' ? ' — ολοκληρωμένη' : row.outcome === 'wrong' ? ' — με υποβολή' : '');
          button.addEventListener('click', () => { details.open = false; select(row.id); });
          item.append(button);
          return item;
        });
        if (!items.length) {
          const item = document.createElement('li'); item.textContent = 'Δεν βρέθηκαν αρχειοθετημένες προσπάθειες.'; items.push(item);
        }
        entries.replaceChildren(...items);
      } catch (_) { entries.textContent = 'Η αποθήκη ιστορικού δεν είναι διαθέσιμη.'; }
    });
  }
  window.NameleculeGameResourceArchive = Object.freeze({prepare, save, read, history});
})();

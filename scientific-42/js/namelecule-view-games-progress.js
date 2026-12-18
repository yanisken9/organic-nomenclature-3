(function (global) {
  'use strict';
  async function identity(entries) {
    const bytes = new TextEncoder().encode(JSON.stringify([
      '2a058391a692bee9692efa9c52231e5c3097383ba0c2cd69d72e1a00e73ea2b9',
      entries.map(entry => [entry.id, entry.name, entry.mol, entry.forms, entry.alkaneLevel])
    ]));
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  }
  function forGame(game) {
    const key = 'namelecule-unified-practice-v1:' + game;
    return Object.freeze({
      read(source) {
        try {
          const record = JSON.parse(sessionStorage.getItem(key + ':' + source) || sessionStorage.getItem(key));
          return record?.source === source ? record.attempt : null;
        } catch (_) { return null; }
      },
      write(source, attempt) {
        try { sessionStorage.setItem(key + ':' + source, JSON.stringify({source, attempt})); }
        catch (_) { /* Ο γύρος λειτουργεί όταν δεν επιτρέπεται η αποθήκευση. */ }
      },
      older(source) {
        try {
          return Object.keys(sessionStorage).filter(name => name === key || name.startsWith(key + ':'))
            .map(name => JSON.parse(sessionStorage.getItem(name)))
            .filter(record => record?.source !== source && record?.attempt).map(record => record.attempt);
        } catch (_) { return []; }
      }
    });
  }
  global.NameleculeViewGamesProgress = Object.freeze({identity, forGame});
})(window);

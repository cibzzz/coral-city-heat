// Coral City Heat — save/load. Plain script; attaches CCH.save.
// One localStorage slot: cash, health, armour, game clock, mission progress
// and where the player was standing. Autosaves on a timer and whenever the
// mission system calls save() after a completion. Storage failures (private
// windows, quota) are swallowed — the game simply runs session-only.
(function () {
  'use strict';
  var CCH = (window.CCH = window.CCH || {});

  var KEY = 'coral-city-heat.save.v1';
  var AUTOSAVE_EVERY = 20;    // seconds
  var sinceSave = 0;

  function P() {
    return CCH.player || (CCH.player = { x: 0, z: 0, heading: 0, speed: 0, onFoot: true, car: null, hp: 100, armour: 0, cash: 0, dangerousT: 0 });
  }

  function save() {
    try {
      var p = P();
      var data = {
        v: 1,
        cash: p.cash,
        hp: p.hp,
        armour: p.armour,
        x: p.x, z: p.z, heading: p.heading,
        timeMin: (CCH.game && typeof CCH.game.timeMin === 'number') ? CCH.game.timeMin : null,
        mission: (CCH.missions && CCH.missions.getProgress) ? CCH.missions.getProgress() : null,
        savedAt: Date.now()
      };
      window.localStorage.setItem(KEY, JSON.stringify(data));
      return true;
    } catch (e) { return false; }
  }

  function load() {
    try {
      var raw = window.localStorage.getItem(KEY);
      if (!raw) return false;
      var d = JSON.parse(raw);
      if (!d || d.v !== 1) return false;
      var p = P();
      if (typeof d.cash === 'number') p.cash = d.cash;
      if (typeof d.hp === 'number') p.hp = d.hp;
      if (typeof d.armour === 'number') p.armour = d.armour;
      if (typeof d.x === 'number') p.x = d.x;
      if (typeof d.z === 'number') p.z = d.z;
      if (typeof d.heading === 'number') p.heading = d.heading;
      if (CCH.game && typeof d.timeMin === 'number') CCH.game.timeMin = d.timeMin;
      if (CCH.missions && d.mission) CCH.missions.setProgress(d.mission);
      return true;
    } catch (e) { return false; }
  }

  function has() {
    try { return !!window.localStorage.getItem(KEY); } catch (e) { return false; }
  }

  function clear() {
    try { window.localStorage.removeItem(KEY); } catch (e) {}
  }

  function update(dt) {
    sinceSave += dt;
    if (sinceSave >= AUTOSAVE_EVERY) {
      sinceSave = 0;
      save();
    }
  }

  CCH.save = {
    save: save,
    load: load,
    has: has,
    clear: clear,
    update: update,
    KEY: KEY
  };
})();

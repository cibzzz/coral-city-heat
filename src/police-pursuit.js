// Coral City Heat — wanted & pursuit. Plain script; attaches CCH.police.
// Heat builds from reported crime: witnessed crime lands at once and in full,
// phoned-in crime arrives seconds later at half value. Heat maps to 1–5 stars,
// stars decide how many of the six named units roll and whether the helicopter
// joins. Units pursue with assigned tactics, pin the player to bust them, and
// only shoot at a suspect who is actively dangerous. Lose sight long enough
// and the heat bleeds away.
(function () {
  'use strict';
  var CCH = (window.CCH = window.CCH || {});

  var ROSTER = [
    { callsign: 'ADAM-1',    officer: 'Lt. Rae Calloway' },
    { callsign: 'BAKER-3',   officer: 'Sgt. Tomas Reyes' },
    { callsign: 'CHARLIE-2', officer: 'Ofc. Priya Nair' },
    { callsign: 'DELTA-4',   officer: 'Ofc. Marcus Bell' },
    { callsign: 'ECHO-7',    officer: 'Ofc. Sofia Lindqvist' },
    { callsign: 'FOXTROT-5', officer: 'Ofc. Darnell Cole' }
  ];
  var CRIME_HEAT = { gunshot: 30, assault: 35, carjack: 40, hitrun: 45, theft: 25, murder: 85, reckless: 15, trespass: 10 };
  var UNITS_BY_STARS = [0, 1, 2, 3, 4, 6];
  var UNIT_SPEED = 19;        // m/s — faster than traffic, not unbeatable
  var PIN_TIME = 2.1;         // seconds pinned before the bust lands
  var HOSPITAL_FEE = 200;

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function dist2(ax, az, bx, bz) { var dx = ax - bx, dz = az - bz; return dx * dx + dz * dz; }
  function angDiff(a, b) {
    var d = a - b;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }
  function P() {
    return CCH.player || (CCH.player = { x: 0, z: 0, heading: 0, speed: 0, onFoot: true, car: null, hp: 100, armour: 0, cash: 0, dangerousT: 0 });
  }
  function hook(name, a, b) {
    try { if (CCH.game && typeof CCH.game[name] === 'function') CCH.game[name](a, b); } catch (e) {}
  }
  function sfx(name) { try { if (CCH.sound) CCH.sound.sfx(name); } catch (e) {} }
  function spawnMesh(kind, color) {
    try { if (CCH.render && CCH.render.spawnMesh) return CCH.render.spawnMesh(kind, color); } catch (e) {}
    return null;
  }
  function place(mesh, x, z, heading, y) {
    if (!mesh) return;
    if (mesh.position) { mesh.position.x = x; mesh.position.z = z; if (y !== undefined) mesh.position.y = y; }
    if (mesh.rotation) mesh.rotation.y = heading;
  }
  function los(x1, z1, x2, z2) {
    try { if (CCH.world && CCH.world.los) return CCH.world.los(x1, z1, x2, z2); } catch (e) {}
    return true;
  }
  function collide(x, z, r) {
    try { if (CCH.world && CCH.world.collide) return CCH.world.collide(x, z, r); } catch (e) {}
    return null;
  }
  function blocks() {
    if (CCH.city && CCH.city.blocks && CCH.city.blocks.length) return CCH.city.blocks;
    var W = (CCH.city && CCH.city.width) || 2400, H = (CCH.city && CCH.city.height) || 1800;
    var out = [], i, j;
    for (i = 0; i < 8; i++) for (j = 0; j < 6; j++)
      out.push({ x: -W / 2 + 150 + i * 300, z: -H / 2 + 150 + j * 300, w: 210, d: 210 });
    return out;
  }

  // --- State ---
  var heat = 0;               // 0..500; stars derive from it
  var pending = [];           // phoned-in crime: {amount, at}
  var now = 0;                // internal clock, seconds
  var lastSeen = null;        // {x, z}
  var unseenFor = 0;
  var seen = false;
  var units = [];
  var heli = { active: false, x: 0, z: 0, heading: 0, mesh: null };
  var pinTimer = 0;
  var sirenLevel = 0;

  for (var ui = 0; ui < ROSTER.length; ui++) {
    units.push({
      callsign: ROSTER[ui].callsign,
      officer: ROSTER[ui].officer,
      active: false,
      x: 0, z: 0, heading: 0, speed: 0,
      tactic: 'CLOSING IN',
      hp: 100,
      fireT: 0,
      searchT: 0, searchX: 0, searchZ: 0,
      dist: 0,
      mesh: null
    });
  }

  function stars() {
    if (heat <= 0) return 0;
    return clamp(1 + Math.floor(heat / 60), 1, 5);
  }

  // --- Crime intake ---
  // opts.seen: true if a ped/unit can see it happen right now. Witnessed crime
  // lands fully and instantly; phoned-in crime lands later, at half value.
  function reportCrime(kind, x, z, opts) {
    var base = CRIME_HEAT[kind] || 20;
    var witnessed = !!(opts && opts.seen);
    if (!witnessed && CCH.peds && CCH.peds.list) {
      // A nearby pedestrian with line of sight turns it into a witnessed crime.
      var ps = CCH.peds.list;
      for (var i = 0; i < ps.length; i++) {
        if (ps[i].state !== 'dead' && dist2(ps[i].x, ps[i].z, x, z) < 900 && los(ps[i].x, ps[i].z, x, z)) { witnessed = true; break; }
      }
    }
    if (witnessed) addHeat(base);
    else pending.push({ amount: base * 0.5, at: now + 6 + Math.random() * 4 });
  }

  function addHeat(n) {
    var before = stars();
    heat = clamp(heat + n, 0, 500);
    if (stars() > before) hook('onStarsChanged', stars());
  }

  function setStars(n) {
    heat = n <= 0 ? 0 : clamp((n - 1) * 60 + 30, 1, 500);
    if (n <= 0) { lastSeen = null; unseenFor = 0; }
    hook('onStarsChanged', stars());
  }

  function reset() {
    heat = 0; pending.length = 0; lastSeen = null; unseenFor = 0; pinTimer = 0;
    for (var i = 0; i < units.length; i++) units[i].active = false;
    heli.active = false;
    hook('onStarsChanged', 0);
  }

  // --- Outcomes ---
  function bust() {
    var s = stars();
    var fine = Math.min(P().cash, 150 + 120 * s);
    P().cash -= fine;
    sfx('sting');
    hook('onBusted', fine);
    reset();
  }

  // Called by the glue when the player dies: hospital fee, heat cleared.
  function onPlayerDeath() {
    var fee = Math.min(P().cash, HOSPITAL_FEE);
    P().cash -= fee;
    hook('onHospitalFee', fee);
    reset();
  }

  // --- Unit management ---
  function spawnPointNear(px, pz, minD, maxD) {
    var bs = blocks(), best = null, bd = Infinity, i, b, cx, cz, d;
    for (i = 0; i < bs.length; i++) {
      b = bs[i];
      cx = b.x + (b.w / 2 + 10); cz = b.z;
      d = dist2(cx, cz, px, pz);
      if (d > minD * minD && d < maxD * maxD && d < bd) { bd = d; best = { x: cx, z: cz }; }
    }
    if (!best) best = { x: px + minD + 40, z: pz };
    return best;
  }

  function manageUnits(dt) {
    var p = P();
    var want = UNITS_BY_STARS[stars()];
    var activeCount = 0, i, u;
    for (i = 0; i < units.length; i++) if (units[i].active) activeCount++;
    for (i = 0; i < units.length && activeCount < want; i++) {
      u = units[i];
      if (u.active) continue;
      var sp = spawnPointNear(p.x, p.z, 130, 320);
      u.x = sp.x; u.z = sp.z; u.heading = Math.atan2(p.x - sp.x, p.z - sp.z);
      u.speed = 0; u.hp = 100; u.active = true;
      if (!u.mesh) u.mesh = spawnMesh('copCar', 0x1c2733);
      activeCount++;
    }
    // Stand-down: extra units peel off when the wanted level drops.
    for (i = units.length - 1; i >= 0 && activeCount > want; i--) {
      if (units[i].active) { units[i].active = false; activeCount--; }
    }
    // Helicopter joins at 4+ stars.
    var wantHeli = stars() >= 4;
    if (wantHeli && !heli.active) {
      heli.active = true; heli.x = p.x + 60; heli.z = p.z - 60;
      if (!heli.mesh) heli.mesh = spawnMesh('heli', 0x22262c);
    } else if (!wantHeli) heli.active = false;
  }

  function pickTactics() {
    var p = P(), s = stars(), i, u;
    var roadblockTaken = false;
    for (i = 0; i < units.length; i++) {
      u = units[i];
      if (!u.active) continue;
      if (!seen && unseenFor > 3) { u.tactic = 'SEARCHING'; continue; }
      if (heli.active && i === 0) { u.tactic = 'SPOTLIGHT'; continue; } // lead unit works the light
      if (s >= 3 && !roadblockTaken && i >= 2) { u.tactic = 'ROADBLOCK'; roadblockTaken = true; continue; }
      if (i % 3 === 1) { u.tactic = 'FLANKING'; continue; }
      if (u.dist < 26 && u.speed > (p.speed || 0)) { u.tactic = 'RAMMING'; continue; }
      u.tactic = 'CLOSING IN';
    }
  }

  function unitTarget(u, idx) {
    var p = P();
    var anchor = seen ? p : (lastSeen || p);
    switch (u.tactic) {
      case 'FLANKING': {
        var px = Math.cos(p.heading), pz = -Math.sin(p.heading);
        var side = idx % 2 === 0 ? 1 : -1;
        return { x: anchor.x + px * side * 22, z: anchor.z + pz * side * 22 };
      }
      case 'ROADBLOCK': {
        var fx = Math.sin(p.heading), fz = Math.cos(p.heading);
        return { x: p.x + fx * 55, z: p.z + fz * 55 };
      }
      case 'SEARCHING': {
        if (u.searchT <= 0) {
          u.searchT = 4;
          u.searchX = anchor.x + (Math.random() - 0.5) * 130;
          u.searchZ = anchor.z + (Math.random() - 0.5) * 130;
        }
        return { x: u.searchX, z: u.searchZ };
      }
      default: // CLOSING IN, RAMMING, SPOTLIGHT all drive at the suspect
        return { x: anchor.x, z: anchor.z };
    }
  }

  function updateUnit(u, idx, dt) {
    var p = P();
    u.dist = Math.sqrt(dist2(u.x, u.z, p.x, p.z));
    var t = unitTarget(u, idx);
    if (u.tactic === 'SEARCHING') u.searchT -= dt;
    var want = Math.atan2(t.x - u.x, t.z - u.z);
    var diff = angDiff(want, u.heading);
    u.heading += clamp(diff, -1.9 * dt, 1.9 * dt);

    var dTarget = Math.sqrt(dist2(u.x, u.z, t.x, t.z));
    var goal = UNIT_SPEED * (0.7 + 0.3 * (stars() / 5));
    if (u.tactic === 'ROADBLOCK' && dTarget < 6) goal = 0;             // set the block and hold
    if (u.tactic === 'SEARCHING') goal = 8;
    if (Math.abs(diff) > 0.8) goal = Math.min(goal, 7);
    if (u.hp <= 0) goal = 0;                                            // disabled unit
    // Don't rear-end a fellow unit.
    for (var i = 0; i < units.length; i++) {
      var o = units[i];
      if (o === u || !o.active) continue;
      var fx = Math.sin(u.heading), fz = Math.cos(u.heading);
      var dx = o.x - u.x, dz = o.z - u.z;
      if (dx * fx + dz * fz > 0 && dx * fx + dz * fz < 11 && Math.abs(dx * fz - dz * fx) < 3.4) goal = Math.min(goal, o.speed);
    }
    // Teleport-catchup: a unit hopelessly behind re-enters ahead of the player.
    if (u.dist > 300 && stars() > 0) {
      var sp = spawnPointNear(p.x, p.z, 120, 220);
      u.x = sp.x; u.z = sp.z;
    }
    if (u.speed < goal) u.speed = Math.min(goal, u.speed + 9 * dt);
    else u.speed = Math.max(goal, u.speed - 16 * dt);
    var nx = u.x + Math.sin(u.heading) * u.speed * dt;
    var nz = u.z + Math.cos(u.heading) * u.speed * dt;
    var fixed = collide(nx, nz, 2.2);
    if (fixed && typeof fixed.x === 'number') { nx = fixed.x; nz = fixed.z; }
    u.x = nx; u.z = nz;
    place(u.mesh, u.x, u.z, u.heading);

    // Gunfire: only at a dangerous suspect, only with a clear shot.
    u.fireT -= dt;
    if (p.dangerousT > 0 && stars() >= 2 && u.dist < 48 && u.fireT <= 0 && los(u.x, u.z, p.x, p.z)) {
      u.fireT = 0.9 + Math.random() * 0.7;
      sfx('gunshot');
      var hitChance = clamp(0.55 - u.dist / 120, 0.12, 0.5);
      if (Math.random() < hitChance) {
        var dmg = 6 + Math.random() * 6;
        if (typeof CCH.game.damagePlayer === 'function') hook('damagePlayer', dmg);
        else {
          if (p.armour > 0) { var absorbed = Math.min(p.armour, dmg); p.armour -= absorbed; dmg -= absorbed; }
          p.hp -= dmg;
        }
      }
    }
  }

  function update(dt) {
    now += dt;
    var p = P();
    if (p.dangerousT > 0) p.dangerousT = Math.max(0, p.dangerousT - dt);

    // Phoned-in crime lands.
    for (var i = pending.length - 1; i >= 0; i--) {
      if (pending[i].at <= now) { addHeat(pending[i].amount); pending.splice(i, 1); }
    }

    manageUnits(dt);

    // Who can see the player right now?
    seen = false;
    var j, u;
    for (j = 0; j < units.length; j++) {
      u = units[j];
      if (u.active && u.hp > 0 && dist2(u.x, u.z, p.x, p.z) < 8100 && los(u.x, u.z, p.x, p.z)) { seen = true; break; }
    }
    if (!seen && heli.active && dist2(heli.x, heli.z, p.x, p.z) < 14400 && los(heli.x, heli.z, p.x, p.z)) seen = true;
    if (seen) { lastSeen = { x: p.x, z: p.z }; unseenFor = 0; }
    else if (stars() > 0) {
      unseenFor += dt;
      if (unseenFor > 5) heat = Math.max(0, heat - 7 * dt);   // bleeding off while hidden
      if (heat <= 0) reset();
    }

    pickTactics();
    for (j = 0; j < units.length; j++) if (units[j].active) updateUnit(units[j], j, dt);

    // Helicopter shadows the player from above.
    if (heli.active) {
      var hx = p.x - Math.sin(now * 0.4) * 18, hz = p.z - Math.cos(now * 0.4) * 18;
      heli.x += (hx - heli.x) * Math.min(1, dt * 1.5);
      heli.z += (hz - heli.z) * Math.min(1, dt * 1.5);
      heli.heading = Math.atan2(p.x - heli.x, p.z - heli.z);
      place(heli.mesh, heli.x, heli.z, heli.heading, 42);
    }

    // Pin-and-bust: a unit holding close while the player is near-stopped.
    var pinned = false;
    if (stars() > 0 && (p.speed || 0) < 2.2) {
      for (j = 0; j < units.length; j++) {
        u = units[j];
        if (u.active && u.hp > 0 && dist2(u.x, u.z, p.x, p.z) < 64) { pinned = true; break; }
      }
    }
    if (pinned) {
      pinTimer += dt;
      if (pinTimer >= PIN_TIME) { pinTimer = 0; bust(); }
    } else pinTimer = Math.max(0, pinTimer - dt * 2);

    // Siren loudness follows the nearest active unit.
    var nearest = Infinity;
    for (j = 0; j < units.length; j++) if (units[j].active) nearest = Math.min(nearest, units[j].dist);
    var target = stars() > 0 && nearest < 130 ? clamp(1 - nearest / 150, 0.08, 0.8) : 0;
    sirenLevel += (target - sirenLevel) * Math.min(1, dt * 3);
    try { if (CCH.sound) CCH.sound.setSiren(sirenLevel > 0.02, sirenLevel); } catch (e) {}
  }

  // Combat wears a unit down; a wrecked unit stops pursuing and stops shooting.
  function damageUnit(unit, amt) {
    if (!unit || !unit.active) return;
    unit.hp -= amt;
    if (unit.hp <= 0) { unit.hp = 0; unit.tactic = 'DISABLED'; }
  }

  CCH.police = {
    get stars() { return stars(); },
    get heat() { return heat; },
    get seen() { return seen; },
    get pinProgress() { return clamp(pinTimer / PIN_TIME, 0, 1); },
    units: units,
    heli: heli,
    reportCrime: reportCrime,
    addHeat: addHeat,
    setStars: setStars,
    reset: reset,
    bust: bust,
    onPlayerDeath: onPlayerDeath,
    damageUnit: damageUnit,
    update: update
  };
})();

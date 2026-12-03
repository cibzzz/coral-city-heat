// Coral City Heat — on-foot combat. Plain script; attaches CCH.combat.
// A mouse-aimed pistol: 12-round magazine, R to reload, hitscan shots with a
// brief tracer. Shots are resolved against pedestrians, police units and cars,
// stop at the first solid thing, and every shot marks the player dangerous —
// which is what licenses the police to shoot back.
(function () {
  'use strict';
  var CCH = (window.CCH = window.CCH || {});

  var MAG = 12;
  var RANGE = 95;
  var FIRE_GAP = 0.16;        // seconds between shots
  var RELOAD_TIME = 1.1;
  var PED_DMG = 60;
  var COP_DMG = 34;
  var CAR_DMG = 9;

  var ammo = MAG;
  var reloading = 0;          // seconds left, 0 = not reloading
  var cooldown = 0;
  var tracers = [];           // {x1,z1,x2,z2,t,mesh}
  var now = 0;

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function P() {
    return CCH.player || (CCH.player = { x: 0, z: 0, heading: 0, speed: 0, onFoot: true, car: null, hp: 100, armour: 0, cash: 0, dangerousT: 0 });
  }
  function sfx(name) { try { if (CCH.sound) CCH.sound.sfx(name); } catch (e) {} }
  function spawnMesh(kind, color) {
    try { if (CCH.render && CCH.render.spawnMesh) return CCH.render.spawnMesh(kind, color); } catch (e) {}
    return null;
  }
  function los(x1, z1, x2, z2) {
    try { if (CCH.world && CCH.world.los) return CCH.world.los(x1, z1, x2, z2); } catch (e) {}
    return true;
  }
  function dropMesh(mesh) {
    try { if (CCH.render && CCH.render.dropMesh) CCH.render.dropMesh(mesh); else if (mesh && mesh.visible !== undefined) mesh.visible = false; } catch (e) {}
  }

  function reload() {
    if (reloading > 0 || ammo === MAG) return;
    reloading = RELOAD_TIME;
    sfx('reload');
  }

  // Circle-vs-ray test: distance along the ray where it passes (cx,cz), or -1.
  function rayHit(ox, oz, dx, dz, cx, cz, r) {
    var lx = cx - ox, lz = cz - oz;
    var t = lx * dx + lz * dz;
    if (t < 0 || t > RANGE) return -1;
    var px = ox + dx * t - cx, pz = oz + dz * t - cz;
    return (px * px + pz * pz) <= r * r ? t : -1;
  }

  // One shot from (ox,oz) along angle. Returns what was hit, for the caller's bookkeeping.
  function tryFire(ox, oz, angle) {
    if (reloading > 0 || cooldown > 0) return null;
    if (ammo <= 0) { sfx('click'); reload(); return null; }
    ammo--;
    cooldown = FIRE_GAP;
    var p = P();
    p.dangerousT = Math.max(p.dangerousT || 0, 6);
    sfx('gunshot');
    if (CCH.peds) CCH.peds.alarm(ox, oz, 26);
    if (CCH.police) CCH.police.reportCrime('gunshot', ox, oz, { seen: false });

    var dx = Math.sin(angle), dz = Math.cos(angle);
    var bestT = RANGE, hitKind = null, hitRef = null, i, t;

    if (CCH.peds) {
      var ps = CCH.peds.list;
      for (i = 0; i < ps.length; i++) {
        if (ps[i].state === 'dead') continue;
        t = rayHit(ox, oz, dx, dz, ps[i].x, ps[i].z, 0.9);
        if (t > 0 && t < bestT) { bestT = t; hitKind = 'ped'; hitRef = ps[i]; }
      }
    }
    if (CCH.police) {
      var us = CCH.police.units;
      for (i = 0; i < us.length; i++) {
        if (!us[i].active || us[i].hp <= 0) continue;
        t = rayHit(ox, oz, dx, dz, us[i].x, us[i].z, 2.1);
        if (t > 0 && t < bestT) { bestT = t; hitKind = 'cop'; hitRef = us[i]; }
      }
    }
    if (CCH.traffic) {
      var cs = CCH.traffic.cars;
      for (i = 0; i < cs.length; i++) {
        t = rayHit(ox, oz, dx, dz, cs[i].x, cs[i].z, 2.3);
        if (t > 0 && t < bestT) { bestT = t; hitKind = 'car'; hitRef = cs[i]; }
      }
    }
    // Buildings end the ray early: shorten to the first blocked sample.
    var ex = ox + dx * bestT, ez = oz + dz * bestT;
    if (!los(ox, oz, ex, ez)) {
      var lo = 0, hi = bestT, mid;
      for (i = 0; i < 10; i++) {
        mid = (lo + hi) / 2;
        if (los(ox, oz, ox + dx * mid, oz + dz * mid)) lo = mid; else hi = mid;
      }
      if (lo < bestT - 0.5) { bestT = lo; hitKind = null; hitRef = null; ex = ox + dx * bestT; ez = oz + dz * bestT; }
    }

    if (hitKind === 'ped') {
      CCH.peds.hit(hitRef, PED_DMG, ox, oz);
      if (CCH.police) CCH.police.reportCrime(hitRef.hp <= 0 ? 'murder' : 'assault', hitRef.x, hitRef.z, { seen: false });
      p.dangerousT = Math.max(p.dangerousT || 0, 9);
    } else if (hitKind === 'cop') {
      CCH.police.damageUnit(hitRef, COP_DMG);
      CCH.police.reportCrime('assault', hitRef.x, hitRef.z, { seen: true });
      p.dangerousT = Math.max(p.dangerousT || 0, 12);
    } else if (hitKind === 'car') {
      CCH.traffic.damage(hitRef, CAR_DMG);
      sfx('crash');
    }

    var mesh = spawnMesh('tracer', 0xffe9a8);
    if (mesh && mesh.position) { mesh.position.x = (ox + ex) / 2; mesh.position.z = (oz + ez) / 2; mesh.position.y = 1.4; }
    if (mesh && mesh.rotation) mesh.rotation.y = angle;
    tracers.push({ x1: ox, z1: oz, x2: ex, z2: ez, t: 0.07, mesh: mesh });
    if (ammo === 0) reload();
    return hitKind;
  }

  function update(dt) {
    now += dt;
    if (cooldown > 0) cooldown -= dt;
    if (reloading > 0) {
      reloading -= dt;
      if (reloading <= 0) { reloading = 0; ammo = MAG; }
    }
    for (var i = tracers.length - 1; i >= 0; i--) {
      tracers[i].t -= dt;
      if (tracers[i].t <= 0) { dropMesh(tracers[i].mesh); tracers.splice(i, 1); }
    }
    // Glue-free firing path: on foot + mouse held + pointer locked aims & fires.
    var p = P();
    var inp = CCH.input;
    if (inp && p.onFoot && inp.firing && inp.pointerLocked) {
      var ang = (typeof inp.aimAngle === 'number') ? inp.aimAngle : p.heading;
      tryFire(p.x, p.z, ang);
    }
    if (inp && typeof inp.reloadPressed === 'function' && inp.reloadPressed()) reload();
  }

  CCH.combat = {
    get ammo() { return ammo; },
    get magSize() { return MAG; },
    get reloading() { return reloading > 0; },
    tracers: tracers,
    tryFire: tryFire,
    reload: reload,
    update: update
  };
})();

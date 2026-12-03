// Coral City Heat — pedestrians. Plain script; attaches CCH.peds.
// Thirty walkers pace the sidewalk rings around city blocks. They flee gunfire,
// crashes and fast-approaching cars, and a hard enough hit knocks them down for
// a few seconds before they get up and run.
(function () {
  'use strict';
  var CCH = (window.CCH = window.CCH || {});

  var COUNT = 30;
  var WALK_SPEED = 1.7;
  var FLEE_SPEED = 4.6;
  var INSET = 3.2;            // sidewalk ring sits just off the block face
  var SHIRTS = [0xd94f3d, 0x3d7bd9, 0xe8e3d5, 0x59a96a, 0xd9b13d, 0x8a5fc0, 0x44484f, 0xe07ba0, 0x3dc0c8, 0xf2f2f2];

  function RNG(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var rand = RNG(4242);

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function dist2(ax, az, bx, bz) { var dx = ax - bx, dz = az - bz; return dx * dx + dz * dz; }
  function angDiff(a, b) {
    var d = a - b;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }
  function blocks() {
    if (CCH.city && CCH.city.blocks && CCH.city.blocks.length) return CCH.city.blocks;
    var W = (CCH.city && CCH.city.width) || 2400, H = (CCH.city && CCH.city.height) || 1800;
    var out = [], i, j;
    for (i = 0; i < 8; i++) for (j = 0; j < 6; j++)
      out.push({ x: -W / 2 + 150 + i * 300, z: -H / 2 + 150 + j * 300, w: 210, d: 210 });
    return out;
  }
  function spawnMesh(kind, color) {
    try { if (CCH.render && CCH.render.spawnMesh) return CCH.render.spawnMesh(kind, color); } catch (e) {}
    return null;
  }
  function place(mesh, x, z, heading, down) {
    if (!mesh) return;
    if (mesh.position) { mesh.position.x = x; mesh.position.z = z; mesh.position.y = down ? 0.25 : 0; }
    if (mesh.rotation) { mesh.rotation.y = heading; mesh.rotation.z = down ? Math.PI / 2 : 0; }
  }
  function collide(x, z, r) {
    try { if (CCH.world && CCH.world.collide) return CCH.world.collide(x, z, r); } catch (e) {}
    return null;
  }

  function ringPoints(b) {
    var hw = b.w / 2 + INSET, hd = b.d / 2 + INSET;
    return [
      { x: b.x - hw, z: b.z - hd },
      { x: b.x + hw, z: b.z - hd },
      { x: b.x + hw, z: b.z + hd },
      { x: b.x - hw, z: b.z + hd }
    ];
  }

  var list = [];
  var initialised = false;

  function makePed(i) {
    var bs = blocks();
    var b = bs[Math.floor(rand() * bs.length)];
    var pts = ringPoints(b);
    var corner = Math.floor(rand() * 4);
    var s = pts[corner], n = pts[(corner + 1) % 4], t = rand();
    var color = SHIRTS[i % SHIRTS.length];
    var ped = {
      id: i,
      x: s.x + (n.x - s.x) * t, z: s.z + (n.z - s.z) * t,
      heading: Math.atan2(n.x - s.x, n.z - s.z),
      speed: WALK_SPEED * (0.8 + rand() * 0.5),
      pts: pts, corner: (corner + 1) % 4,
      state: 'walk',            // walk | flee | down | dead
      stateT: 0,
      fleeX: 0, fleeZ: 0,
      hp: 100,
      color: color,
      mesh: spawnMesh('ped', color)
    };
    place(ped.mesh, ped.x, ped.z, ped.heading, false);
    return ped;
  }

  function init() {
    if (initialised) return;
    initialised = true;
    for (var i = 0; i < COUNT; i++) list.push(makePed(i));
  }

  // Something scary happened at (x,z): everyone inside r runs from it.
  function alarm(x, z, r) {
    var r2 = r * r, i, p;
    for (i = 0; i < list.length; i++) {
      p = list[i];
      if (p.state === 'down' || p.state === 'dead') continue;
      if (dist2(p.x, p.z, x, z) < r2) {
        p.state = 'flee';
        p.stateT = 2.5 + rand() * 2;
        p.fleeX = x; p.fleeZ = z;
      }
    }
  }

  // Combat / traffic hit. srcX/srcZ = where the hit came from.
  function hit(ped, dmg, srcX, srcZ) {
    if (!ped || ped.state === 'dead') return;
    ped.hp -= dmg;
    if (ped.hp <= 0 || dmg >= 55) {
      ped.state = ped.hp <= 0 ? 'dead' : 'down';
      ped.stateT = ped.hp <= 0 ? 9999 : 5 + rand() * 2;
    } else {
      ped.state = 'flee';
      ped.stateT = 3.5;
      ped.fleeX = srcX; ped.fleeZ = srcZ;
    }
    alarm(ped.x, ped.z, 16);
  }

  function moveToward(ped, tx, tz, speed, dt) {
    var want = Math.atan2(tx - ped.x, tz - ped.z);
    var diff = angDiff(want, ped.heading);
    ped.heading += clamp(diff, -4 * dt, 4 * dt);
    var nx = ped.x + Math.sin(ped.heading) * speed * dt;
    var nz = ped.z + Math.cos(ped.heading) * speed * dt;
    var fixed = collide(nx, nz, 0.6);
    if (fixed && typeof fixed.x === 'number') { nx = fixed.x; nz = fixed.z; }
    ped.x = nx; ped.z = nz;
  }

  function updatePed(ped, dt) {
    if (ped.state === 'dead') { place(ped.mesh, ped.x, ped.z, ped.heading, true); return; }
    if (ped.state === 'down') {
      ped.stateT -= dt;
      if (ped.stateT <= 0) { ped.state = 'flee'; ped.stateT = 3; ped.hp = Math.max(ped.hp, 40); }
      place(ped.mesh, ped.x, ped.z, ped.heading, true);
      return;
    }
    if (ped.state === 'flee') {
      ped.stateT -= dt;
      // Run directly away from the scare, re-aimed each frame.
      moveToward(ped, ped.x + (ped.x - ped.fleeX), ped.z + (ped.z - ped.fleeZ), FLEE_SPEED, dt);
      if (ped.stateT <= 0) {
        ped.state = 'walk';
        // Rejoin the nearest corner of the home ring.
        var bi = 0, bd = Infinity, i, d;
        for (i = 0; i < 4; i++) { d = dist2(ped.x, ped.z, ped.pts[i].x, ped.pts[i].z); if (d < bd) { bd = d; bi = i; } }
        ped.corner = bi;
      }
      place(ped.mesh, ped.x, ped.z, ped.heading, false);
      return;
    }
    // Walk: also shy away from fast cars about to reach them.
    if (CCH.traffic && CCH.traffic.cars) {
      var cars = CCH.traffic.cars, c, i2;
      for (i2 = 0; i2 < cars.length; i2++) {
        c = cars[i2];
        if (c.speed > 8 && dist2(ped.x, ped.z, c.x, c.z) < 64) {
          ped.state = 'flee'; ped.stateT = 1.6; ped.fleeX = c.x; ped.fleeZ = c.z;
          return;
        }
      }
    }
    var target = ped.pts[ped.corner];
    moveToward(ped, target.x, target.z, ped.speed, dt);
    if (dist2(ped.x, ped.z, target.x, target.z) < 1.2) ped.corner = (ped.corner + 1) % 4;
    place(ped.mesh, ped.x, ped.z, ped.heading, false);
  }

  function update(dt) {
    init();
    for (var i = 0; i < list.length; i++) updatePed(list[i], dt);
  }

  CCH.peds = {
    list: list,
    init: init,
    update: update,
    hit: hit,
    alarm: alarm
  };
})();

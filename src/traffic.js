// Coral City Heat — civilian traffic AI. Plain script; attaches CCH.traffic.
// Cars loop the perimeter of city blocks on a right-hand lane offset, brake for
// anything ahead, and nudge themselves free when gridlocked. The pool is fixed
// and every car carries a damage/condition value the combat system can wear down.
(function () {
  'use strict';
  var CCH = (window.CCH = window.CCH || {});

  var MAX_CARS = 14;
  var LANE = 7;               // lane offset from the block edge, metres
  var TOP_SPEED = 13;         // m/s, city pace
  var ACCEL = 6;
  var BRAKE = 14;
  var TURN_RATE = 1.6;        // rad/s
  var COLORS = [0xc0c4cc, 0x8a2f2b, 0x2b4d8a, 0xd8d3c3, 0x3f3f46, 0x7a4a21, 0x51707a, 0xb8b0a0, 0x24382e, 0x6e2434];

  // Small deterministic RNG (mulberry32) so traffic layout is reproducible.
  function RNG(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var rand = RNG(1337);

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function dist2(ax, az, bx, bz) { var dx = ax - bx, dz = az - bz; return dx * dx + dz * dz; }
  function angDiff(a, b) {
    var d = a - b;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  // --- External helpers (all defensive; glue reconciles exact signatures) ---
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
  function place(mesh, x, z, heading) {
    if (!mesh) return;
    if (mesh.position) { mesh.position.x = x; mesh.position.z = z; }
    if (mesh.rotation) mesh.rotation.y = heading;
  }
  function collide(x, z, r) {
    try { if (CCH.world && CCH.world.collide) return CCH.world.collide(x, z, r); } catch (e) {}
    return null;
  }

  // Waypoints: the four corners of a block, expanded by the lane offset, in
  // counter-clockwise order so cars keep to the right of the road around it.
  function loopPoints(b) {
    var hw = b.w / 2 + LANE, hd = b.d / 2 + LANE;
    return [
      { x: b.x - hw, z: b.z - hd },
      { x: b.x + hw, z: b.z - hd },
      { x: b.x + hw, z: b.z + hd },
      { x: b.x - hw, z: b.z + hd }
    ];
  }

  var cars = [];
  var initialised = false;

  function makeCar(i) {
    var bs = blocks();
    var b = bs[Math.floor(rand() * bs.length)];
    var pts = loopPoints(b);
    var corner = Math.floor(rand() * 4);
    var start = pts[corner];
    var color = COLORS[i % COLORS.length];
    var car = {
      id: i,
      x: start.x, z: start.z,
      heading: Math.atan2(pts[(corner + 1) % 4].x - start.x, pts[(corner + 1) % 4].z - start.z),
      speed: 0,
      block: b, pts: pts, corner: (corner + 1) % 4,
      condition: 100,               // 100 pristine, 0 wrecked
      color: color,
      police: false,
      stuckFor: 0,
      nudge: 0, nudgeSide: 1,
      mesh: spawnMesh('car', color)
    };
    place(car.mesh, car.x, car.z, car.heading);
    return car;
  }

  function init() {
    if (initialised) return;
    initialised = true;
    for (var i = 0; i < MAX_CARS; i++) cars.push(makeCar(i));
  }

  // Is there something worth braking for in the lane ahead of this car?
  function blockedAhead(car) {
    var fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    var i, o, dx, dz, ahead, side;
    for (i = 0; i < cars.length; i++) {
      o = cars[i];
      if (o === car) continue;
      dx = o.x - car.x; dz = o.z - car.z;
      ahead = dx * fx + dz * fz;
      side = Math.abs(dx * fz - dz * fx);
      if (ahead > 0 && ahead < 13 && side < 3.4) return true;
    }
    // The player's car (or the player on foot) counts as an obstacle too.
    var P = CCH.player;
    if (P) {
      dx = P.x - car.x; dz = P.z - car.z;
      ahead = dx * fx + dz * fz;
      side = Math.abs(dx * fz - dz * fx);
      if (ahead > 0 && ahead < 12 && side < 3.2) return true;
    }
    // Police units in the road.
    if (CCH.police && CCH.police.units) {
      var us = CCH.police.units;
      for (i = 0; i < us.length; i++) {
        o = us[i];
        if (!o.active) continue;
        dx = o.x - car.x; dz = o.z - car.z;
        ahead = dx * fx + dz * fz;
        side = Math.abs(dx * fz - dz * fx);
        if (ahead > 0 && ahead < 13 && side < 3.4) return true;
      }
    }
    return false;
  }

  function updateCar(car, dt) {
    var target = car.pts[car.corner];
    // Gridlock nudge: aim at a point swung sideways off the true corner.
    var tx = target.x, tz = target.z;
    if (car.nudge > 0) {
      var px = Math.cos(car.heading), pz = -Math.sin(car.heading);
      tx += px * car.nudgeSide * 5;
      tz += pz * car.nudgeSide * 5;
      car.nudge -= dt;
    }
    var want = Math.atan2(tx - car.x, tz - car.z);
    var diff = angDiff(want, car.heading);
    car.heading += clamp(diff, -TURN_RATE * dt, TURN_RATE * dt);

    var wrecked = car.condition <= 0;
    var top = wrecked ? 0 : TOP_SPEED * (0.55 + 0.45 * (car.condition / 100));
    var goal = blockedAhead(car) ? 0 : top;
    // Slow for sharp corners.
    if (Math.abs(diff) > 0.7) goal = Math.min(goal, 5);
    if (car.speed < goal) car.speed = Math.min(goal, car.speed + ACCEL * dt);
    else car.speed = Math.max(goal, car.speed - BRAKE * dt);

    var nx = car.x + Math.sin(car.heading) * car.speed * dt;
    var nz = car.z + Math.cos(car.heading) * car.speed * dt;
    var fixed = collide(nx, nz, 2.2);
    if (fixed && typeof fixed.x === 'number') { nx = fixed.x; nz = fixed.z; }
    car.x = nx; car.z = nz;

    if (dist2(car.x, car.z, target.x, target.z) < 36) {
      car.corner = (car.corner + 1) % 4;
      car.stuckFor = 0;
    }

    // Gridlock bookkeeping: barely moving while trying to go = stuck.
    if (goal > 2 && car.speed < 0.6) {
      car.stuckFor += dt;
      if (car.stuckFor > 3.5) {
        car.stuckFor = 0;
        car.nudge = 1.6;
        car.nudgeSide = rand() < 0.5 ? -1 : 1;
        car.corner = (car.corner + 1) % 4; // and try the next corner outright
      }
    } else car.stuckFor = Math.max(0, car.stuckFor - dt * 2);

    place(car.mesh, car.x, car.z, car.heading);
  }

  function update(dt) {
    init();
    for (var i = 0; i < cars.length; i++) updateCar(cars[i], dt);
  }

  // Wear a car down. At 0 it stops for good (until repaired by respawn logic elsewhere).
  function damage(car, amt) {
    if (!car) return;
    var before = car.condition;
    car.condition = clamp(car.condition - amt, 0, 100);
    if (before > 0 && car.condition <= 0 && CCH.sound) {
      try { CCH.sound.sfx('crash'); } catch (e) {}
    }
  }

  function nearestCar(x, z, maxD) {
    var best = null, bd = maxD * maxD, i, d;
    for (i = 0; i < cars.length; i++) {
      d = dist2(x, z, cars[i].x, cars[i].z);
      if (d < bd) { bd = d; best = cars[i]; }
    }
    return best;
  }

  CCH.traffic = {
    cars: cars,
    init: init,
    update: update,
    damage: damage,
    nearestCar: nearestCar
  };
})();

// Coral City Heat — the glue. Classic script; owns the player, the game state
// machine (title / play / pause / wasted / busted), driving and on-foot movement,
// the CCH.game hooks the systems call (banner, dialogue, bust, hospital, damage),
// the main loop that ticks every system, and the small adapters that reconcile
// builder A's world/render interfaces with the names builder B's systems use.
'use strict';

(function () {
  var W = CCH.WORLD;
  var CAR = CCH.CAR;
  var PL = CCH.PLAYER;

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function dist2(ax, az, bx, bz) { var dx = ax - bx, dz = az - bz; return dx * dx + dz * dz; }

  // ------------------------------------------------------------ adapters
  // A's blocks carry min/max bounds but no w/d; B's loops measure blocks by w/d.
  if (CCH.city && CCH.city.blocks) {
    for (var bi = 0; bi < CCH.city.blocks.length; bi += 1) {
      var blk = CCH.city.blocks[bi];
      if (typeof blk.w !== 'number') blk.w = blk.maxX - blk.minX;
      if (typeof blk.d !== 'number') blk.d = blk.maxZ - blk.minZ;
    }
  }
  // B calls world.collide / world.los; A named them collideCircle / losClear.
  if (CCH.world) {
    CCH.world.collide = function (x, z, r) { return CCH.world.collideCircle(x, z, r); };
    CCH.world.los = function (x1, z1, x2, z2) { return CCH.world.losClear(x1, z1, x2, z2); };
  }
  // Named points for the mission scripts, resolved against A's mission anchors.
  var COMET_SPOT = { x: 1010, z: 1478 };
  if (CCH.city) {
    CCH.city.points = {
      cafeMarisol: CCH.city.missions.cafe,
      marina: CCH.city.missions.marina,
      chopShop: CCH.city.missions.chopShop,
      safehouse: CCH.city.missions.safehouse,
      cometSpawn: COMET_SPOT,
    };
    CCH.city.point = function (name) { return CCH.city.points[name] || null; };
  }
  // spawnMesh kinds B asks for that A did not build: 'copCar' is A's 'cop';
  // 'tracer' and 'marker' are made here from raw THREE primitives.
  var baseSpawn = CCH.render.spawnMesh;
  CCH.render.spawnMesh = function (kind, color) {
    if (kind === 'copCar') return baseSpawn('cop', color);
    if (kind === 'tracer') {
      var tg = new THREE.Group();
      var tm = new THREE.Mesh(
        new THREE.BoxGeometry(0.07, 0.07, 1),
        new THREE.MeshBasicMaterial({ color: color == null ? 0xffe9a8 : color, transparent: true, opacity: 0.9 })
      );
      tg.add(tm);
      tg.userData.kind = 'tracer';
      if (CCH.render.scene) CCH.render.scene.add(tg);
      return tg;
    }
    if (kind === 'marker') {
      var mg = new THREE.Group();
      var beam = new THREE.Mesh(
        new THREE.CylinderGeometry(1.15, 1.15, 13, 12, 1, true),
        new THREE.MeshBasicMaterial({
          color: color == null ? 0xffd24a : color, transparent: true, opacity: 0.4,
          side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false,
        })
      );
      beam.position.y = 0.5;
      mg.add(beam);
      var ring = new THREE.Mesh(
        new THREE.TorusGeometry(2.6, 0.16, 8, 28),
        new THREE.MeshBasicMaterial({ color: 0xffd24a })
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = -5.4;
      mg.add(ring);
      mg.userData.kind = 'marker';
      if (CCH.render.scene) CCH.render.scene.add(mg);
      return mg;
    }
    return baseSpawn(kind, color);
  };

  // ------------------------------------------------------------ player
  var spawn = (CCH.city && CCH.city.spawns && CCH.city.spawns.player) || { x: 450, z: 1522, heading: Math.PI };
  var player = {
    x: spawn.x, z: spawn.z, heading: spawn.heading || 0,
    speed: 0, onFoot: true, car: null,
    hp: PL.health, armour: PL.armour, cash: 0, dangerousT: 0,
  };
  CCH.player = player;
  var playerMesh = null;

  // The vermilion Comet GT: a parked, stealable car of our own (traffic's pool
  // is AI-driven; this one waits at the kerb for mission 2 — and for anyone).
  var comet = {
    id: 'comet', name: 'Comet GT', x: COMET_SPOT.x, z: COMET_SPOT.z,
    heading: Math.PI / 2, speed: 0, condition: 100, color: 0xc22e22,
    police: false, mesh: null, isComet: true,
  };

  // ------------------------------------------------------------ game state
  var state = 'title'; // title | play | pause | wasted | busted
  var overlays = {};
  var endTimer = 0;
  var crashCooldown = 0;
  var shotName = null;
  var framesRendered = 0;

  var game = {
    timeMin: CCH.TIME.startHour * 60,
    bannerText: null,
    bannerT: 0,
    dialogueNow: null,
  };
  CCH.game = game;

  var dialogueQueue = [];
  var dialogueT = 0;
  game.dialogue = function (name, text) {
    dialogueQueue.push({ name: name, text: text });
  };
  game.banner = function (text) {
    game.bannerText = text;
    game.bannerT = 3.4;
  };
  game.onCashChanged = function () {};
  game.onStarsChanged = function () {};
  game.onMissionComplete = function () {};
  game.damagePlayer = function (dmg) {
    if (state !== 'play') return;
    var rest = dmg;
    if (player.armour > 0) {
      var absorbed = Math.min(player.armour, rest);
      player.armour -= absorbed;
      rest -= absorbed;
    }
    player.hp -= rest;
    if (player.hp <= 0) {
      player.hp = 0;
      beginWasted();
    }
  };
  game.onBusted = function (fine) {
    if (state !== 'play') return;
    state = 'busted';
    endTimer = 2.8;
    setNote('busted-note', 'CCPD takes its cut — a $' + fine + ' fine. You walk, lighter.');
    showOverlay('busted');
    if (CCH.sound) CCH.sound.setEngine(false, 0);
  };
  game.onHospitalFee = function () {};

  function el(id) { return document.getElementById(id); }
  function showOverlay(which) {
    var names = ['title', 'pause', 'wasted', 'busted'];
    for (var i = 0; i < names.length; i += 1) {
      var o = overlays[names[i]];
      if (o) o.style.display = names[i] === which ? 'flex' : 'none';
    }
  }
  function setNote(id, text) { var n = el(id); if (n) n.textContent = text; }

  function beginWasted() {
    state = 'wasted';
    endTimer = 2.8;
    setNote('wasted-note', 'The city collects its fee — $200 at Coral City General.');
    showOverlay('wasted');
    if (CCH.sound) { CCH.sound.setEngine(false, 0); CCH.sound.sfx('sting'); }
  }

  function respawn() {
    if (player.car) exitCar(true);
    player.x = spawn.x;
    player.z = spawn.z;
    player.heading = spawn.heading || 0;
    player.speed = 0;
    player.hp = PL.health;
    showOverlay(null);
    state = 'play';
  }

  // ------------------------------------------------------------ cars
  function enterCar(car) {
    var ti = CCH.traffic.cars.indexOf(car);
    if (ti >= 0) CCH.traffic.cars.splice(ti, 1); // traffic AI hands it over
    player.car = car;
    player.onFoot = false;
    player.x = car.x;
    player.z = car.z;
    player.heading = car.heading;
    player.speed = car.speed || 0;
    if (playerMesh) playerMesh.visible = false;
    if (CCH.sound) CCH.sound.sfx('door');
    if (!car.isComet && CCH.police) CCH.police.reportCrime('carjack', car.x, car.z, { seen: false });
  }

  function exitCar(silent) {
    var car = player.car;
    if (!car) return;
    car.speed = 0;
    if (!car.isComet) CCH.traffic.cars.push(car); // traffic AI takes it back
    var px = Math.cos(player.heading), pz = -Math.sin(player.heading);
    var side = CCH.world.collideCircle(car.x + px * 2.6, car.z + pz * 2.6, PL.radius);
    player.x = side.x;
    player.z = side.z;
    player.car = null;
    player.onFoot = true;
    player.speed = 0;
    if (playerMesh) playerMesh.visible = true;
    if (!silent && CCH.sound) CCH.sound.sfx('door');
  }

  function nearestEnterable() {
    var best = CCH.traffic.nearestCar(player.x, player.z, 4.6);
    var bd = best ? dist2(player.x, player.z, best.x, best.z) : 4.6 * 4.6;
    if (player.car !== comet && dist2(player.x, player.z, comet.x, comet.z) < bd) best = comet;
    return best;
  }

  // ------------------------------------------------------------ movement
  function updateOnFoot(dt) {
    var inp = CCH.input;
    var look = inp.takeLook();
    var aiming = (inp.aiming || inp.firing) && inp.pointerLocked;
    if (inp.pointerLocked && (aiming || inp.firing)) {
      player.heading -= look.dx * 0.0026;
    }
    var ax = inp.axisX();
    var az = inp.axisZ();
    var mx = 0, mz = 0;
    if (ax !== 0 || az !== 0) {
      if (aiming) {
        var fx = Math.sin(player.heading), fz = Math.cos(player.heading);
        var rx = Math.cos(player.heading), rz = -Math.sin(player.heading);
        mx = fx * az + rx * ax;
        mz = fz * az + rz * ax;
      } else {
        // Free movement: the keys steer relative to the way the player faces,
        // and the player turns to face the way they are walking.
        var fx2 = Math.sin(player.heading), fz2 = Math.cos(player.heading);
        var rx2 = Math.cos(player.heading), rz2 = -Math.sin(player.heading);
        mx = fx2 * az + rx2 * ax;
        mz = fz2 * az + rz2 * ax;
        player.heading = Math.atan2(mx, mz);
      }
      var len = Math.sqrt(mx * mx + mz * mz) || 1;
      mx /= len; mz /= len;
      var surf = CCH.world.surfaceAt(player.x, player.z);
      var sp = (inp.sprint ? PL.runSpeed : PL.walkSpeed) * (surf === 'water' ? 0.42 : surf === 'sand' ? 0.8 : 1);
      player.speed = sp;
      var fixed = CCH.world.collideCircle(player.x + mx * sp * dt, player.z + mz * sp * dt, PL.radius);
      player.x = fixed.x;
      player.z = fixed.z;
    } else {
      player.speed = 0;
    }
    inp.aimAngle = player.heading;
  }

  function updateDriving(dt) {
    var inp = CCH.input;
    var car = player.car;
    var surf = CCH.world.surfaceAt(car.x, car.z);
    var grip = surf === 'sand' ? CAR.gripSand : surf === 'pier' ? CAR.gripPier : surf === 'water' ? 0.22 : CAR.gripAsphalt;
    var az = inp.axisZ();
    if (az > 0) car.speed += CAR.accel * grip * dt;
    else if (az < 0) car.speed -= (car.speed > 1 ? CAR.brake : CAR.accel * 0.55) * grip * dt;
    car.speed -= car.speed * CAR.drag * (surf === 'water' ? 2.6 : 1) * dt;
    var topSpeed = CAR.maxSpeed * (0.35 + 0.65 * grip) * (0.45 + 0.55 * (car.condition / 100));
    car.speed = clamp(car.speed, -CAR.reverseMax, Math.max(topSpeed, 6));
    var steer = inp.axisX();
    if (steer !== 0 && Math.abs(car.speed) > 0.4) {
      var dir = car.speed < 0 ? -1 : 1;
      var fade = 1 - Math.min(Math.abs(car.speed) / CAR.maxSpeed, 0.7);
      car.heading -= steer * CAR.turnRate * fade * dir * clamp(Math.abs(car.speed) / 9, 0, 1) * dt;
    }
    var nx = car.x + Math.sin(car.heading) * car.speed * dt;
    var nz = car.z + Math.cos(car.heading) * car.speed * dt;
    var fixed = CCH.world.collideCircle(nx, nz, CAR.radius);
    if (fixed.hit && Math.abs(car.speed) > 11 && crashCooldown <= 0) {
      crashCooldown = 0.45;
      CCH.traffic.damage(car, (Math.abs(car.speed) - 8) * 1.1);
      game.damagePlayer((Math.abs(car.speed) - 10) * 0.5);
      if (CCH.sound) CCH.sound.sfx('crash');
      car.speed *= -0.25;
    } else if (fixed.hit) {
      car.speed *= 0.55;
    }
    car.x = fixed.x;
    car.z = fixed.z;
    player.x = car.x;
    player.z = car.z;
    player.heading = car.heading;
    player.speed = car.speed;
    if (car.mesh) {
      car.mesh.position.x = car.x;
      car.mesh.position.z = car.z;
      car.mesh.rotation.y = car.heading;
    }
    // Running someone down is a crime, and it hurts.
    if (Math.abs(car.speed) > 4 && CCH.peds) {
      var list = CCH.peds.list;
      for (var i = 0; i < list.length; i += 1) {
        var ped = list[i];
        if (ped.state === 'down' || ped.state === 'dead') continue;
        if (dist2(player.x, player.z, ped.x, ped.z) < 5.8) {
          CCH.peds.hit(ped, Math.abs(car.speed) > 13 ? 70 : 40, player.x, player.z);
          if (CCH.police) CCH.police.reportCrime('hitrun', ped.x, ped.z, { seen: false });
          CCH.traffic.damage(car, 4);
        }
      }
    }
    if (CCH.sound) CCH.sound.setEngine(true, Math.abs(car.speed) / CAR.maxSpeed);
  }

  // ------------------------------------------------------------ boot + loop
  game.init = function () {
    overlays = {
      title: el('overlay-title'), pause: el('overlay-pause'),
      wasted: el('overlay-wasted'), busted: el('overlay-busted'),
    };
    playerMesh = CCH.render.spawnMesh('player', 0xd9542b);
    comet.mesh = CCH.render.spawnMesh('car', comet.color);
    comet.mesh.position.set(comet.x, 0, comet.z);
    comet.mesh.rotation.y = comet.heading;
    showOverlay('title');
    var st = el('status');
    if (st) st.textContent = 'Coral City Heat. Press Enter to start.';
  };

  game.startPlay = function () {
    if (state === 'play') return;
    state = 'play';
    showOverlay(null);
    if (CCH.sound) { CCH.sound.unlock(); CCH.sound.startPad(); }
    if (CCH.render.renderer) CCH.input.requestLock(CCH.render.renderer.domElement);
    var st = el('status');
    if (st) st.textContent = 'Playing.';
  };

  game.beginShot = function (name) {
    shotName = name;
    state = 'play';
    showOverlay(null);
    if (CCH.shots && CCH.shots.stage) CCH.shots.stage(name);
  };

  var last = 0;
  game.frame = function (now) {
    requestAnimationFrame(game.frame);
    if (!last) last = now;
    var dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    step(dt);
    // The camera focus: the player, or the car they are driving.
    var focus = {
      x: player.x, z: player.z, y: player.onFoot ? 0 : 0.4,
      heading: player.heading, speed: player.speed,
      aiming: state === 'play' && player.onFoot && CCH.input.pointerLocked && (CCH.input.aiming || CCH.input.firing),
      clockHours: (game.timeMin / 60) % 24,
    };
    CCH.render.update(dt, focus);
    if (playerMesh) {
      playerMesh.visible = player.onFoot;
      if (player.onFoot) {
        playerMesh.position.x = player.x;
        playerMesh.position.z = player.z;
        playerMesh.rotation.y = player.heading;
      }
    }
    framesRendered += 1;
    if (framesRendered === 2) window.__cchReady = true;
  };

  function step(dt) {
    if (game.bannerT > 0) game.bannerT -= dt;
    // Dialogue queue: each line holds for a few seconds.
    if (game.dialogueNow) {
      dialogueT -= dt;
      if (dialogueT <= 0) game.dialogueNow = null;
    }
    if (!game.dialogueNow && dialogueQueue.length > 0) {
      game.dialogueNow = dialogueQueue.shift();
      dialogueT = 4.6;
    }

    if (state === 'title') {
      CCH.traffic.update(dt);
      CCH.peds.update(dt);
      if (CCH.hud) CCH.hud.update(0);
      return;
    }
    if (state === 'pause') {
      if (CCH.input.pausePressed() || CCH.input.pressed('Enter')) {
        state = 'play';
        showOverlay(null);
      }
      return;
    }
    if (state === 'wasted' || state === 'busted') {
      endTimer -= dt;
      if (endTimer <= 0) {
        if (state === 'wasted' && CCH.police) CCH.police.onPlayerDeath();
        respawn();
      }
      return;
    }

    // state === 'play'
    game.timeMin = (game.timeMin + dt * (1440 / CCH.TIME.dayLength)) % 1440;
    if (crashCooldown > 0) crashCooldown -= dt;

    if (CCH.input.pausePressed()) {
      state = 'pause';
      showOverlay('pause');
      return;
    }
    if (CCH.input.interactPressed()) {
      if (player.onFoot) {
        var car = nearestEnterable();
        if (car) enterCar(car);
      } else {
        exitCar(false);
      }
    }

    if (player.onFoot) updateOnFoot(dt);
    else updateDriving(dt);

    // Shot staging runs after movement: its cruise/walk settings are the
    // last word the systems below read this frame.
    if (shotName && CCH.shots && CCH.shots.tick) CCH.shots.tick(dt);

    CCH.traffic.update(dt);
    CCH.peds.update(dt);
    CCH.police.update(dt);
    CCH.combat.update(dt);
    CCH.missions.update(dt);
    CCH.save.update(dt);
    if (CCH.hud) CCH.hud.update(dt);

    // Tracer meshes: stretch the unit box to the shot's true length.
    var trs = CCH.combat.tracers;
    for (var i = 0; i < trs.length; i += 1) {
      var tr = trs[i];
      if (tr.mesh) {
        var dx = tr.x2 - tr.x1, dz = tr.z2 - tr.z1;
        tr.mesh.scale.set(1, 1, Math.max(1, Math.sqrt(dx * dx + dz * dz)));
      }
    }
    // The helicopter works its spotlight only while it has eyes on the player.
    var heli = CCH.police.heli;
    if (heli && heli.mesh && heli.mesh.userData && heli.mesh.userData.setSpot) {
      heli.mesh.userData.setSpot(heli.active && CCH.police.seen);
    }
    // Keep the Comet's mesh parked where the car record says it is.
    if (player.car !== comet && comet.mesh) {
      comet.mesh.position.x = comet.x;
      comet.mesh.position.z = comet.z;
      comet.mesh.rotation.y = comet.heading;
    }
  }

  game.getState = function () { return state; };
  game.setState = function (s) { state = s; };
  game.comet = comet;
})();

// Coral City Heat — the three.js renderer. Builds the static city from CCH.city
// (painted ground, 99 buildings with generated lit-window facades, landmark signs,
// palms, lamps, the animated sea, pier decks and marina boats), runs the day/dusk/
// night lighting cycle off the game clock, drives the chase and over-shoulder aim
// cameras, and manufactures the dynamic meshes (cars, cops, peds, the player, the
// helicopter) for the gameplay scripts.
//
// Interface (CCH.render):
//   init(container?)            build everything; container defaults to document.body
//   update(dt, focus)           advance animation + camera and draw one frame.
//                               focus = { x, z, y?, heading, speed?, aiming?, clockHours? }
//   spawnMesh(kind, color)      kind: 'car' | 'cop' | 'ped' | 'player' | 'heli';
//                               returns a THREE.Group already added to the scene.
//   setCameraMode('chase'|'aim'), setClock(hours), scene, camera, renderer.
'use strict';

(function () {
  var W = CCH.WORLD;
  var CAM = CCH.CAMERA;

  var renderer = null;
  var scene = null;
  var camera = null;
  var sun = null;
  var hemi = null;
  var clockHours = CCH.TIME.startHour;
  var cameraMode = 'chase';
  var elapsed = 0;
  var camPos = null;
  var camInit = false;

  var seaTex = null;
  var foamMats = [];
  var boats = [];
  var helis = [];
  var lightbars = [];
  var facadeMats = [];
  var lampHeadMat = null;
  var lampGlowMat = null;
  var beaconGlowMat = null;
  var lastDark = -1;

  // [hour, sky, fog, sunColour, sunIntensity, hemiIntensity, darkness]
  var SKY_KEYS = [
    [0.0, 0x0b1026, 0x0b1026, 0x8fb4ff, 0.12, 0.22, 1.0],
    [5.0, 0x0d1230, 0x0d1230, 0x8fb4ff, 0.12, 0.22, 1.0],
    [6.5, 0x7a5f8e, 0x8a6a86, 0xffb37a, 0.55, 0.40, 0.60],
    [9.0, 0x7fb2d9, 0xa8c4d4, 0xfff1d6, 1.05, 0.62, 0.05],
    [15.0, 0x74aed6, 0xa8c4d4, 0xffffff, 1.15, 0.68, 0.0],
    [17.5, 0xe0a266, 0xd9a37c, 0xffb066, 1.00, 0.55, 0.12],
    [19.0, 0xc65a54, 0xb06a72, 0xff7a4d, 0.60, 0.42, 0.55],
    [20.0, 0x3d3560, 0x3a3358, 0xff9a6a, 0.22, 0.30, 0.90],
    [21.5, 0x0b1026, 0x0b1026, 0x8fb4ff, 0.12, 0.22, 1.0],
    [24.0, 0x0b1026, 0x0b1026, 0x8fb4ff, 0.12, 0.22, 1.0],
  ];

  function lerp(a, b, t) { return a + (b - a) * t; }
  function lerpColor(ca, cb, t, out) { return out.copy(ca).lerp(cb, t); }

  var _ca = null;
  var _cb = null;
  function applyClock(hours) {
    var i = 0;
    while (i < SKY_KEYS.length - 2 && hours > SKY_KEYS[i + 1][0]) i += 1;
    var a = SKY_KEYS[i];
    var b = SKY_KEYS[i + 1];
    var t = Math.min(1, Math.max(0, (hours - a[0]) / (b[0] - a[0])));
    if (!_ca) { _ca = new THREE.Color(); _cb = new THREE.Color(); }
    scene.background = lerpColor(_ca.setHex(a[1]), _cb.setHex(b[1]), t, new THREE.Color());
    scene.fog.color.copy(scene.background);
    sun.color.copy(lerpColor(_ca.setHex(a[3]), _cb.setHex(b[3]), t, new THREE.Color()));
    sun.intensity = lerp(a[4], b[4], t);
    hemi.intensity = lerp(a[5], b[5], t);
    var dark = lerp(a[6], b[6], t);

    // Sun path: rises in the east (+x), sets in the west; a cool moon stands in at night.
    if (hours > 5.8 && hours < 19.6) {
      var f = (hours - 6) / 12.6;
      sun.position.set(Math.cos(f * Math.PI) * 900, Math.max(0.08, Math.sin(f * Math.PI)) * 900, 320);
    } else {
      sun.position.set(-380, 620, -300);
    }

    if (Math.abs(dark - lastDark) > 0.02) {
      lastDark = dark;
      for (var m = 0; m < facadeMats.length; m += 1) facadeMats[m].emissiveIntensity = dark * 0.95;
      if (lampGlowMat) lampGlowMat.opacity = dark * 0.8;
      if (beaconGlowMat) beaconGlowMat.opacity = dark * 0.9;
      if (lampHeadMat) lampHeadMat.color.setHex(0x554a38).lerp(new THREE.Color(0xffd9a0), dark);
    }
  }

  // ---------------------------------------------------------------- ground
  function groundTexture() {
    var S = 0.5; // canvas pixels per metre
    var cv = document.createElement('canvas');
    cv.width = W.width * S;
    cv.height = W.depth * S;
    var g = cv.getContext('2d');
    function rect(x, z, w, d, fill) {
      g.fillStyle = fill;
      g.fillRect(x * S, z * S, w * S, d * S);
    }
    rect(0, 0, W.width, W.depth, '#1d4e5e');                       // sea base
    rect(0, 0, W.width, W.landDepth, '#43484f');                    // city base
    var city = CCH.city;
    for (var i = 0; i < city.blocks.length; i += 1) {
      var bl = city.blocks[i];
      rect(bl.minX, bl.minZ, bl.maxX - bl.minX, bl.maxZ - bl.minZ, '#565c64');
      rect(bl.minX + 10, bl.minZ + 10, bl.maxX - bl.minX - 20, bl.maxZ - bl.minZ - 20, '#4b5057');
    }
    g.fillStyle = '#2f3338';                                       // roads
    for (var v = 0; v < city.roads.vertical.length; v += 1) {
      g.fillRect((city.roads.vertical[v] - W.roadHalfX) * S, 0, W.roadHalfX * 2 * S, (W.landDepth + W.roadHalfZ) * S);
    }
    for (var h = 0; h < city.roads.horizontal.length; h += 1) {
      g.fillRect(0, (city.roads.horizontal[h] - W.roadHalfZ) * S, W.width * S, W.roadHalfZ * 2 * S);
    }
    g.fillStyle = 'rgba(216,179,74,0.75)';                          // centre dashes
    for (var v2 = 0; v2 < city.roads.vertical.length; v2 += 1) {
      for (var z = 12; z < W.landDepth - 10; z += 36) g.fillRect((city.roads.vertical[v2] - 1) * S, z * S, 2 * S, 16 * S);
    }
    for (var h2 = 0; h2 < city.roads.horizontal.length; h2 += 1) {
      for (var x = 12; x < W.width - 10; x += 36) g.fillRect(x * S, (city.roads.horizontal[h2] - 1) * S, 16 * S, 2 * S);
    }
    rect(0, W.avenueZ + W.roadHalfZ, W.width, W.seaStart - W.avenueZ - W.roadHalfZ, '#dcb87f');  // sand
    rect(0, W.seaStart - 22, W.width, 22, '#cda96f');                                            // wet band
    rect(city.pier.minX, city.pier.minZ, city.pier.maxX - city.pier.minX, city.pier.maxZ - city.pier.minZ, '#8a7355');
    for (var d = 0; d < city.docks.length; d += 1) {
      rect(city.docks[d].minX, city.docks[d].minZ, city.docks[d].maxX - city.docks[d].minX, city.docks[d].maxZ - city.docks[d].minZ, '#8a7355');
    }
    var tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  // ---------------------------------------------------------------- facades
  function facadeMaterial(b, rng) {
    var cols = Math.max(3, Math.min(12, Math.round(b.w / 7)));
    var rows = Math.max(3, Math.min(22, Math.round(b.h / 6)));
    var day = document.createElement('canvas');
    day.width = 128; day.height = 192;
    var lit = document.createElement('canvas');
    lit.width = 128; lit.height = 192;
    var dg = day.getContext('2d');
    var lg = lit.getContext('2d');
    var base = new THREE.Color(b.color);
    base.offsetHSL(0, 0, (rng() - 0.5) * 0.05);
    dg.fillStyle = '#' + base.getHexString();
    dg.fillRect(0, 0, 128, 192);
    lg.fillStyle = '#04060a';
    lg.fillRect(0, 0, 128, 192);
    var ww = 128 / cols;
    var wh = 192 / rows;
    for (var r = 0; r < rows; r += 1) {
      for (var c = 0; c < cols; c += 1) {
        var wx = c * ww + ww * 0.22;
        var wy = r * wh + wh * 0.22;
        var wwid = ww * 0.56;
        var whei = wh * 0.56;
        var roll = rng();
        dg.fillStyle = roll < 0.3 ? '#6f87a0' : roll < 0.65 ? '#39434f' : '#232a33';
        dg.fillRect(wx, wy, wwid, whei);
        if (rng() < 0.5) {
          var warm = ['#ffd9a0', '#ffb46b', '#fff3d0', '#ffc98a'][Math.floor(rng() * 4)];
          lg.fillStyle = warm;
          lg.fillRect(wx, wy, wwid, whei);
        }
      }
    }
    var map = new THREE.CanvasTexture(day);
    map.colorSpace = THREE.SRGBColorSpace;
    var emissiveMap = new THREE.CanvasTexture(lit);
    emissiveMap.colorSpace = THREE.SRGBColorSpace;
    var mat = new THREE.MeshLambertMaterial({
      map: map, emissiveMap: emissiveMap, emissive: new THREE.Color(0xffc98a), emissiveIntensity: 0,
    });
    facadeMats.push(mat);
    return mat;
  }

  function signMesh(b) {
    var cv = document.createElement('canvas');
    cv.width = 512; cv.height = 64;
    var g = cv.getContext('2d');
    g.fillStyle = '#14100c';
    g.fillRect(0, 0, 512, 64);
    g.font = 'bold 40px Georgia, serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = '#ffb46b';
    g.shadowBlur = 14;
    g.fillStyle = '#ffd9a0';
    g.fillText(b.landmark.toUpperCase(), 256, 34);
    var tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    var wdt = Math.max(12, Math.min(48, b.w * 0.92));
    var mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(wdt, wdt / 8),
      new THREE.MeshBasicMaterial({ map: tex })
    );
    if (b.shape === 'cylinder') {
      mesh.position.set(b.x, 7, b.z - b.d / 2 - 3.4);
      mesh.rotation.y = Math.PI;
    } else {
      mesh.position.set(b.x, b.h + wdt / 16 + 0.4, b.z + b.d / 2 + 0.4);
    }
    return mesh;
  }

  function glowTexture() {
    var cv = document.createElement('canvas');
    cv.width = 64; cv.height = 64;
    var g = cv.getContext('2d');
    var grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.35)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(cv);
  }

  // ---------------------------------------------------------------- static city
  function buildCity() {
    var city = CCH.city;
    var rng = CCH.createRandom(CCH.SEED ^ 0xFACE);

    var ground = new THREE.Mesh(
      new THREE.PlaneGeometry(W.width, W.depth),
      new THREE.MeshLambertMaterial({ map: groundTexture() })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(W.width / 2, 0, W.depth / 2);
    scene.add(ground);

    // Sea: a translucent sheet over the painted deep water, drifting slowly.
    var seaCv = document.createElement('canvas');
    seaCv.width = 256; seaCv.height = 256;
    var sg = seaCv.getContext('2d');
    sg.fillStyle = '#2a7d96';
    sg.fillRect(0, 0, 256, 256);
    sg.fillStyle = 'rgba(190,230,240,0.20)';
    for (var s = 0; s < 260; s += 1) {
      sg.fillRect(rng() * 256, rng() * 256, 6 + rng() * 22, 1.6);
    }
    seaTex = new THREE.CanvasTexture(seaCv);
    seaTex.wrapS = THREE.RepeatWrapping;
    seaTex.wrapT = THREE.RepeatWrapping;
    seaTex.repeat.set(12, 1);
    var sea = new THREE.Mesh(
      new THREE.PlaneGeometry(W.width, 220),
      new THREE.MeshLambertMaterial({ map: seaTex, transparent: true, opacity: 0.88 })
    );
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(W.width / 2, 0.15, W.seaStart + 100);
    scene.add(sea);

    for (var f = 0; f < 2; f += 1) {
      var foamMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.2 });
      var foam = new THREE.Mesh(new THREE.PlaneGeometry(W.width, 6), foamMat);
      foam.rotation.x = -Math.PI / 2;
      foam.position.set(W.width / 2, 0.12, W.seaStart - 2 + f * 13);
      scene.add(foam);
      foamMats.push(foamMat);
    }

    // Pier + dock decks, raised over the water.
    var deckMat = new THREE.MeshLambertMaterial({ color: CCH.PALETTE.pierWood });
    function deck(r) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(r.maxX - r.minX, 0.7, r.maxZ - r.minZ), deckMat);
      m.position.set((r.minX + r.maxX) / 2, 0.35, (r.minZ + r.maxZ) / 2);
      scene.add(m);
    }
    deck(city.pier);
    for (var dk = 0; dk < city.docks.length; dk += 1) deck(city.docks[dk]);

    // Buildings.
    var boxGeo = new THREE.BoxGeometry(1, 1, 1);
    boxGeo.translate(0, 0.5, 0);
    var roofMat = new THREE.MeshLambertMaterial({ color: 0x3c4148 });
    for (var i = 0; i < city.buildings.length; i += 1) {
      var b = city.buildings[i];
      if (b.shape === 'cylinder') {
        var stripeCv = document.createElement('canvas');
        stripeCv.width = 32; stripeCv.height = 128;
        var stg = stripeCv.getContext('2d');
        for (var band = 0; band < 6; band += 1) {
          stg.fillStyle = band % 2 ? '#c33f31' : '#e8e2d2';
          stg.fillRect(0, band * 22, 32, 22);
        }
        var stripeTex = new THREE.CanvasTexture(stripeCv);
        stripeTex.colorSpace = THREE.SRGBColorSpace;
        var tower = new THREE.Mesh(
          new THREE.CylinderGeometry(3.4, 4.6, b.h, 12),
          new THREE.MeshLambertMaterial({ map: stripeTex })
        );
        tower.position.set(b.x, b.h / 2, b.z);
        scene.add(tower);
        var lampBall = new THREE.Mesh(
          new THREE.SphereGeometry(1.1, 10, 8),
          new THREE.MeshBasicMaterial({ color: 0xffe6b0 })
        );
        lampBall.position.set(b.x, b.h + 1.4, b.z);
        scene.add(lampBall);
        beaconGlowMat = new THREE.SpriteMaterial({
          map: glowTexture(), color: 0xffc27a, transparent: true, opacity: 0,
          blending: THREE.AdditiveBlending, depthWrite: false,
        });
        var beacon = new THREE.Sprite(beaconGlowMat);
        beacon.scale.set(17, 17, 1);
        beacon.position.set(b.x, b.h + 1.4, b.z);
        scene.add(beacon);
      } else {
        var face = facadeMaterial(b, rng);
        var mesh = new THREE.Mesh(boxGeo, [face, face, roofMat, roofMat, face, face]);
        mesh.scale.set(b.w, b.h, b.d);
        mesh.position.set(b.x, 0, b.z);
        scene.add(mesh);
      }
      if (b.landmark) scene.add(signMesh(b));
    }

    // Palms: shared geometry, tilted trunks with a six-frond crown.
    var trunkGeo = new THREE.CylinderGeometry(0.16, 0.3, 5.2, 5);
    var trunkMat = new THREE.MeshLambertMaterial({ color: CCH.PALETTE.palmTrunk });
    var frondGeo = new THREE.PlaneGeometry(3.6, 0.85);
    frondGeo.translate(1.8, 0, 0);
    var frondMat = new THREE.MeshLambertMaterial({ color: CCH.PALETTE.palmLeaf, side: THREE.DoubleSide });
    function palm(x, z) {
      var grp = new THREE.Group();
      var tilt = (rng() - 0.5) * 0.16;
      var trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = 2.6;
      trunk.rotation.z = tilt;
      grp.add(trunk);
      var crown = new THREE.Group();
      crown.position.set(Math.sin(tilt) * -2.6 + tilt * 5 * 0.4, 5.15, 0);
      for (var k = 0; k < 6; k += 1) {
        var holder = new THREE.Group();
        holder.rotation.y = (k / 6) * Math.PI * 2 + rng() * 0.4;
        var frond = new THREE.Mesh(frondGeo, frondMat);
        frond.rotation.z = -0.42 - rng() * 0.2;
        frond.rotation.x = 0.15;
        holder.add(frond);
        crown.add(holder);
      }
      grp.add(crown);
      grp.position.set(x, 0, z);
      grp.rotation.y = rng() * Math.PI * 2;
      scene.add(grp);
    }
    var px;
    for (px = 60; px < W.width; px += 108) palm(px + (rng() - 0.5) * 30, 1554 + (rng() - 0.5) * 8);
    for (px = 90; px < W.width; px += 132) palm(px + (rng() - 0.5) * 30, 1452 + (rng() - 0.5) * 6);
    for (var ps = 0; ps < 10; ps += 1) palm(120 + rng() * 2160, 1570 + rng() * 55);

    // Street lamps along the horizontal roads.
    var poleGeo = new THREE.CylinderGeometry(0.09, 0.09, 5.6, 5);
    var poleMat = new THREE.MeshLambertMaterial({ color: 0x2c2f33 });
    lampHeadMat = new THREE.MeshBasicMaterial({ color: 0x554a38 });
    var headGeo = new THREE.SphereGeometry(0.24, 8, 6);
    lampGlowMat = new THREE.SpriteMaterial({
      map: glowTexture(), color: CCH.PALETTE.lampGlow, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    var lampZ = [250, 500, 750, 1000, 1250, 1500];
    for (var lz = 0; lz < lampZ.length; lz += 1) {
      for (var lx = 120; lx < W.width; lx += 260) {
        var side = (lx / 260) % 2 ? 1 : -1;
        var pole = new THREE.Mesh(poleGeo, poleMat);
        pole.position.set(lx, 2.8, lampZ[lz] + side * (W.roadHalfZ + 1.5));
        scene.add(pole);
        var head = new THREE.Mesh(headGeo, lampHeadMat);
        head.position.set(lx, 5.7, lampZ[lz] + side * (W.roadHalfZ + 1.5));
        scene.add(head);
        var glow = new THREE.Sprite(lampGlowMat);
        glow.scale.set(6.5, 6.5, 1);
        glow.position.copy(head.position);
        scene.add(glow);
      }
    }

    // Marina boats, bobbing at their moorings.
    var hullMat = new THREE.MeshLambertMaterial({ color: 0xf0f2f0 });
    var cabinMat = new THREE.MeshLambertMaterial({ color: 0x3d6b8a });
    var boatSpots = [[86, 1640], [104, 1680], [196, 1652], [300, 1666], [330, 1628], [70, 1720]];
    for (var bt = 0; bt < boatSpots.length; bt += 1) {
      var boat = new THREE.Group();
      var hull = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.1, 8.4), hullMat);
      hull.position.y = 0.4;
      boat.add(hull);
      var cabin = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.95, 3.1), cabinMat);
      cabin.position.set(0, 1.3, -0.5);
      boat.add(cabin);
      boat.position.set(boatSpots[bt][0], 0.15, boatSpots[bt][1]);
      boat.rotation.y = (rng() - 0.5) * 0.5;
      scene.add(boat);
      boats.push({ grp: boat, phase: rng() * Math.PI * 2 });
    }
  }

  // ---------------------------------------------------------------- dynamic meshes
  function lam(color) { return new THREE.MeshLambertMaterial({ color: color }); }
  function bas(color) { return new THREE.MeshBasicMaterial({ color: color }); }
  function box(w, h, d, mat, x, y, z) {
    var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x || 0, y || 0, z || 0);
    return m;
  }

  function buildCar(color, cop) {
    var grp = new THREE.Group();
    var bodyMat = lam(cop ? 0xf2f2f2 : color);
    grp.add(box(2.0, 0.55, 4.4, bodyMat, 0, 0.58, 0));
    grp.add(box(1.82, 0.5, 2.1, cop ? lam(0x22262c) : lam(0x1d2733), 0, 1.08, -0.25));
    if (cop) {
      grp.add(box(2.02, 0.4, 1.1, lam(0x22262c), 0, 0.58, 0.2));   // black door band
      grp.add(box(2.1, 0.3, 0.25, lam(0x3a3f45), 0, 0.45, 2.28)); // push bar
    }
    var wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.3, 10);
    var wheelMat = lam(0x14161a);
    var wx = [-0.98, 0.98];
    var wz = [-1.45, 1.45];
    for (var i = 0; i < 2; i += 1) {
      for (var j = 0; j < 2; j += 1) {
        var wheel = new THREE.Mesh(wheelGeo, wheelMat);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(wx[i], 0.42, wz[j]);
        grp.add(wheel);
      }
    }
    var hl = bas(0xfff6d8);
    var tl = bas(0xd92b1f);
    grp.add(box(0.36, 0.16, 0.08, hl, -0.62, 0.66, 2.21));
    grp.add(box(0.36, 0.16, 0.08, hl, 0.62, 0.66, 2.21));
    grp.add(box(0.36, 0.14, 0.08, tl, -0.62, 0.68, -2.21));
    grp.add(box(0.36, 0.14, 0.08, tl, 0.62, 0.68, -2.21));
    if (cop) {
      var bar = new THREE.Group();
      bar.position.set(0, 1.42, -0.25);
      bar.add(box(1.6, 0.16, 0.46, lam(0x22262c), 0, 0, 0));
      var redMat = bas(0xff2a22);
      var blueMat = bas(0x2a6bff);
      var red = box(0.72, 0.2, 0.4, redMat, -0.4, 0.05, 0);
      var blue = box(0.72, 0.2, 0.4, blueMat, 0.4, 0.05, 0);
      bar.add(red);
      bar.add(blue);
      grp.add(bar);
      lightbars.push({ red: redMat, blue: blueMat, offset: CCH.rng() * 2 });
      grp.userData.lightbar = { red: redMat, blue: blueMat };
    }
    grp.userData.kind = cop ? 'cop' : 'car';
    return grp;
  }

  function buildPed(color, player) {
    var grp = new THREE.Group();
    var skin = lam(0xc9976f);
    grp.add(box(0.55, 0.78, 0.3, lam(0x2e3440), 0, 0.39, 0));            // legs
    grp.add(box(0.64, 0.72, 0.36, lam(color), 0, 1.14, 0));             // torso
    grp.add(box(0.16, 0.62, 0.16, lam(color), -0.42, 1.12, 0));         // arms
    grp.add(box(0.16, 0.62, 0.16, lam(color), 0.42, 1.12, 0));
    grp.add(box(0.36, 0.38, 0.36, skin, 0, 1.7, 0));                    // head
    if (player) grp.add(box(0.42, 0.12, 0.42, lam(0x22262c), 0, 1.93, 0)); // cap
    grp.userData.kind = player ? 'player' : 'ped';
    return grp;
  }

  function buildHeli(color) {
    var grp = new THREE.Group();
    var bodyMat = lam(color);
    grp.add(box(2.4, 1.9, 4.8, bodyMat, 0, 0, 0));
    grp.add(box(2.0, 1.25, 1.7, lam(0x1d2733), 0, 0.12, 2.7));          // cockpit glass
    grp.add(box(0.45, 0.45, 4.6, bodyMat, 0, 0.25, -4.4));              // tail boom
    grp.add(box(0.16, 1.15, 0.85, bodyMat, 0, 0.75, -6.6));             // fin
    grp.add(box(0.12, 0.12, 3.6, lam(0x22262c), -1.0, -1.3, 0));        // skids
    grp.add(box(0.12, 0.12, 3.6, lam(0x22262c), 1.0, -1.3, 0));
    var rotor = new THREE.Group();
    rotor.position.set(0, 1.32, 0);
    rotor.add(box(10.6, 0.07, 0.55, lam(0x22262c), 0, 0, 0));
    rotor.add(box(0.55, 0.07, 10.6, lam(0x22262c), 0, 0, 0));
    grp.add(rotor);
    var tailRotor = box(0.09, 1.6, 0.32, lam(0x22262c), 0.16, 0.75, -6.6);
    grp.add(tailRotor);
    var spot = new THREE.SpotLight(0xfff2cc, 0, 190, 0.34, 0.55, 0.6);
    spot.position.set(0, -0.9, 1.2);
    grp.add(spot);
    grp.add(spot.target);
    spot.target.position.set(0, -30, 9);
    var coneGeo = new THREE.ConeGeometry(10.5, 36, 20, 1, true);
    coneGeo.translate(0, -18, 0);
    var coneMat = new THREE.MeshBasicMaterial({
      color: 0xfff2cc, transparent: true, opacity: 0, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    var cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.set(0, -0.9, 1.2);
    cone.rotation.x = -0.28;
    grp.add(cone);
    grp.userData.kind = 'heli';
    grp.userData.rotor = rotor;
    grp.userData.tailRotor = tailRotor;
    grp.userData.spotlight = spot;
    grp.userData.cone = cone;
    grp.userData.setSpot = function (on) {
      spot.intensity = on ? 2.6 : 0;
      coneMat.opacity = on ? 0.13 : 0;
    };
    helis.push(grp);
    return grp;
  }

  function spawnMesh(kind, color) {
    var grp;
    if (kind === 'car') grp = buildCar(color == null ? 0xb03a30 : color, false);
    else if (kind === 'cop') grp = buildCar(0xf2f2f2, true);
    else if (kind === 'ped') grp = buildPed(color == null ? 0x7a8a99 : color, false);
    else if (kind === 'player') grp = buildPed(color == null ? 0xd9542b : color, true);
    else if (kind === 'heli') grp = buildHeli(color == null ? 0x2c3540 : color);
    else grp = new THREE.Group();
    if (scene) scene.add(grp);
    return grp;
  }

  // ---------------------------------------------------------------- frame
  function init(container) {
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    (container || document.body).appendChild(renderer.domElement);
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0xe0a266);
    scene.fog = new THREE.Fog(0xd9a37c, 500, 1900);
    camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 4200);
    camera.position.set(450, 60, 1620);
    sun = new THREE.DirectionalLight(0xffb066, 1.0);
    scene.add(sun);
    scene.add(sun.target);
    hemi = new THREE.HemisphereLight(0xbcd6e8, 0x54503e, 0.55);
    scene.add(hemi);
    scene.add(new THREE.AmbientLight(0xffffff, 0.12));
    buildCity();
    applyClock(clockHours);
    window.addEventListener('resize', function () {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });
    camPos = camera.position.clone();
  }

  function update(dt, focus) {
    if (!renderer) return;
    elapsed += dt;
    if (seaTex) seaTex.offset.x = elapsed * 0.008;
    for (var f = 0; f < foamMats.length; f += 1) {
      foamMats[f].opacity = 0.16 + 0.11 * (0.5 + 0.5 * Math.sin(elapsed * 0.7 + f * 1.7));
    }
    for (var bt = 0; bt < boats.length; bt += 1) {
      boats[bt].grp.position.y = 0.15 + Math.sin(elapsed * 0.9 + boats[bt].phase) * 0.09;
      boats[bt].grp.rotation.z = Math.sin(elapsed * 0.7 + boats[bt].phase) * 0.02;
    }
    for (var h = 0; h < helis.length; h += 1) {
      if (helis[h].userData.rotor) helis[h].userData.rotor.rotation.y += dt * 28;
      if (helis[h].userData.tailRotor) helis[h].userData.tailRotor.rotation.x += dt * 34;
    }
    for (var lb = 0; lb < lightbars.length; lb += 1) {
      var phase = (elapsed * 2.2 + lightbars[lb].offset) % 1;
      lightbars[lb].red.color.setHex(phase < 0.5 ? 0xff2a22 : 0x40100d);
      lightbars[lb].blue.color.setHex(phase < 0.5 ? 0x0d1440 : 0x2a6bff);
    }

    if (focus && focus.clockHours != null) clockHours = focus.clockHours;
    applyClock(clockHours);

    var fx = focus ? focus.x : 1200;
    var fz = focus ? focus.z : 900;
    var fy = focus && focus.y ? focus.y : 0;
    var hd = focus && focus.heading ? focus.heading : 0;
    var sp = focus && focus.speed ? Math.abs(focus.speed) : 0;
    var fwx = Math.sin(hd);
    var fwz = Math.cos(hd);
    var aiming = cameraMode === 'aim' || (focus && focus.aiming);
    var desired = new THREE.Vector3();
    var look = new THREE.Vector3();
    var rate;
    if (aiming) {
      var rx = -fwz;
      var rz = fwx;
      desired.set(
        fx - fwx * CAM.aimDist + rx * CAM.aimShoulder,
        fy + CAM.aimHeight,
        fz - fwz * CAM.aimDist + rz * CAM.aimShoulder
      );
      look.set(fx + fwx * 30, fy + 1.5, fz + fwz * 30);
      rate = 1 - Math.exp(-dt * 14);
    } else {
      var dist = CAM.chaseDist + sp * 0.16;
      desired.set(fx - fwx * dist, fy + CAM.chaseHeight + sp * 0.03, fz - fwz * dist);
      look.set(fx + fwx * CAM.chaseLookAhead, fy + 1.7, fz + fwz * CAM.chaseLookAhead);
      rate = 1 - Math.exp(-dt * 3.6);
    }
    if (!camInit || camPos.distanceTo(new THREE.Vector3(fx, fy, fz)) > 320) {
      camPos.copy(desired);
      camInit = true;
    } else {
      camPos.lerp(desired, rate);
    }
    camera.position.copy(camPos);
    camera.lookAt(look);
    renderer.render(scene, camera);
  }

  CCH.render = {
    init: init,
    update: update,
    spawnMesh: spawnMesh,
    setCameraMode: function (mode) { cameraMode = mode; },
    setClock: function (hours) { clockHours = ((hours % 24) + 24) % 24; },
    getClock: function () { return clockHours; },
  };
  Object.defineProperties(CCH.render, {
    scene: { get: function () { return scene; } },
    camera: { get: function () { return camera; } },
    renderer: { get: function () { return renderer; } },
  });
})();

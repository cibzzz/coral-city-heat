// Coral City Heat — screenshot staging behind ?shot=chase|foot|mission|night.
// Classic script; attaches CCH.shots. stage() sets the clock, the player's
// place and ride, the wanted level and the mission state so each scene is the
// same on every load; tick(dt) — called by the game loop while a shot is
// staged — holds the scene together while the screenshot is taken (the chase
// car keeps its speed up, the courier stays mid-run, the night walker keeps
// moving so no pin-and-bust can land mid-frame).
'use strict';

(function () {
  var staged = null;
  var t = 0;

  function setClock(hours) {
    CCH.game.timeMin = ((hours * 60) % 1440 + 1440) % 1440;
    if (CCH.render.setClock) CCH.render.setClock(hours);
  }
  function teleport(x, z, heading) {
    var p = CCH.player;
    p.x = x; p.z = z; p.heading = heading;
  }
  function putInComet(x, z, heading, speed) {
    var p = CCH.player;
    var comet = CCH.game.comet;
    comet.x = x; comet.z = z; comet.heading = heading; comet.speed = speed;
    p.car = comet;
    p.onFoot = false;
    p.x = x; p.z = z; p.heading = heading; p.speed = speed;
  }

  var SCENES = {
    // Dusk on the Strand: the vermilion Comet at speed, four stars, the
    // helicopter working its light, dispatch full.
    chase: function () {
      setClock(18.7);
      putInComet(700, 1500, Math.PI / 2, 14.5);
      CCH.police.setStars(4);
    },
    // Morning downtown, on foot on the block's south sidewalk: towers ahead
    // and pedestrians working their ring right past the camera.
    foot: function () {
      setClock(10.37);
      teleport(1010, 731, Math.PI);
      var b = CCH.city.blocks[2 * 8 + 3]; // downtown block, centre (1050, 625)
      var hw = b.w / 2 + 3.2;
      var hd = b.d / 2 + 3.2;
      var ring = [
        { x: b.x - hw, z: b.z - hd }, { x: b.x + hw, z: b.z - hd },
        { x: b.x + hw, z: b.z + hd }, { x: b.x - hw, z: b.z + hd },
      ];
      var spots = [1032, 986, 1078];
      for (var i = 0; i < spots.length && i < CCH.peds.list.length; i += 1) {
        var ped = CCH.peds.list[i];
        ped.pts = ring;
        ped.corner = 3; // walk west along the south edge
        ped.x = spots[i];
        ped.z = ring[2].z;
        ped.heading = Math.atan2(ring[3].x - ped.x, ring[3].z - ped.z);
        ped.state = 'walk';
      }
    },
    // THE DROP mid-run: the café pickup is done, the 80-second clock is
    // running, and Jules is on the avenue in a borrowed car, one star up.
    mission: function () {
      setClock(16.9);
      CCH.missions.setProgress({ missionIndex: 2, stageIndex: 0, completedAll: false });
      var cafe = CCH.city.missions.cafe;
      teleport(cafe.x, cafe.z, 0); // standing on the pickup starts M3 by itself
    },
    // Night on the beachfront: lit hotel, lamps, a patrol working the avenue.
    night: function () {
      setClock(21.17);
      teleport(1180, 1468, Math.PI / 2);
      CCH.police.setStars(1);
    },
  };

  var missionPhase = 0;
  var placedChase = false;
  var placedNight = false;

  CCH.shots = {
    stage: function (name) {
      staged = SCENES[name] ? name : 'foot';
      t = 0;
      missionPhase = 0;
      placedChase = false;
      placedNight = false;
      SCENES[staged]();
    },
    tick: function (dt) {
      if (!staged) return;
      t += dt;
      var p = CCH.player;
      if (staged === 'chase') {
        // Cruise control: hold speed and a straight line down the avenue so
        // the pursuit develops instead of ending in a pin.
        var comet = CCH.game.comet;
        if (p.car === comet) {
          comet.speed += (14.5 - comet.speed) * Math.min(1, dt * 2);
          comet.heading += (Math.PI / 2 - comet.heading) * Math.min(1, dt * 2);
          if (comet.x > 1900) { comet.x = 500; comet.z = 1500; }
        }
        if (CCH.police.stars < 4) CCH.police.setStars(4);
        // Once the units exist, bring the roadblock and one pursuer into the
        // frame: units spawn minutes away and the screenshot cannot wait.
        if (!placedChase) {
          var us = CCH.police.units;
          var active = 0;
          for (var i = 0; i < us.length; i += 1) if (us[i].active) active += 1;
          if (active >= 3) {
            placedChase = true;
            us[2].x = p.x + 78; us[2].z = 1500; us[2].heading = Math.PI / 2; us[2].speed = 13;
            us[1].x = p.x - 26; us[1].z = 1492; us[1].heading = Math.PI / 2; us[1].speed = 14;
            var heli = CCH.police.heli;
            if (heli && heli.active) { heli.x = p.x + 34; heli.z = p.z - 26; }
          }
        }
      } else if (staged === 'mission') {
        if (missionPhase === 0 && CCH.missions.active) {
          missionPhase = 1; // the café dwell started the mission
        } else if (missionPhase === 1 && CCH.missions.objective().stage === 2) {
          // Timed stage live: put Jules in a car on the avenue, mid-run.
          var car = CCH.traffic.nearestCar(p.x, p.z, 60) || CCH.game.comet;
          car.x = 320; car.z = 1500; car.heading = Math.PI / 2; car.speed = 17;
          var ti = CCH.traffic.cars.indexOf(car);
          if (ti >= 0) CCH.traffic.cars.splice(ti, 1);
          p.car = car; p.onFoot = false;
          p.x = car.x; p.z = car.z; p.heading = car.heading; p.speed = car.speed;
          CCH.police.setStars(1);
          missionPhase = 2;
        } else if (missionPhase === 2 && p.car) {
          p.car.speed += (17 - p.car.speed) * Math.min(1, dt * 2);
          p.car.heading += (Math.PI / 2 - p.car.heading) * Math.min(1, dt * 2);
        }
      } else if (staged === 'night') {
        // A slow walk east along the avenue: patrol in frame, no pin.
        p.x += 2.4 * dt;
        p.speed = 2.4;
        p.heading = Math.PI / 2;
        if (p.x > 1900) p.x = 900;
        if (CCH.police.stars < 1) CCH.police.setStars(1);
        // Set the patrol on the avenue ahead, headlights toward the camera —
        // far enough out that it closes to a mid-distance silhouette, never
        // all the way into the player's lap.
        if (!placedNight) {
          var u0 = CCH.police.units[0];
          if (u0 && u0.active) {
            placedNight = true;
            u0.x = p.x + 110; u0.z = 1470; u0.heading = -Math.PI / 2; u0.speed = 3;
          }
        }
      }
    },
  };
})();

// Coral City Heat — story missions & courier jobs. Plain script; attaches CCH.missions.
// Jules Marlowe runs errands for Marisol Vega (Café Marisol) and Deac Pryce
// (Pryce Auto Salvage) while Lt. Calloway's CCPD closes in. Four story missions
// as a stage machine, plus repeatable $90 courier jobs on J. The current
// objective — text, gold marker, stage pips, timer — is exposed for the HUD.
(function () {
  'use strict';
  var CCH = (window.CCH = window.CCH || {});

  var SIDE_REWARD = 90;
  var M3_LIMIT = 80;          // seconds, the timed delivery

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function dist2(ax, az, bx, bz) { var dx = ax - bx, dz = az - bz; return dx * dx + dz * dz; }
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
  // Named city points with sane fallbacks if builder A's names differ slightly.
  function point(name, fx, fz) {
    if (CCH.city) {
      if (typeof CCH.city.point === 'function') { var p = CCH.city.point(name); if (p) return p; }
      if (CCH.city.points && CCH.city.points[name]) return CCH.city.points[name];
      if (CCH.city[name] && typeof CCH.city[name].x === 'number') return CCH.city[name];
    }
    return { x: fx, z: fz };
  }
  function cafe() { return point('cafeMarisol', -420, -260); }
  function marina() { return point('marina', 700, 620); }
  function chop() { return point('chopShop', 520, -480); }
  function safehouse() { return point('safehouse', -760, 420); }
  function cometSpot() { return point('cometSpawn', 180, 120); }

  // --- Mission scripts -----------------------------------------------------
  // Stage kinds: 'go' reach the point; 'drive' reach it in a car; 'escape'
  // reach it, then the heat clears. onEnter/onArrive carry the side effects.
  var MISSIONS = [
    {
      id: 'm1', title: 'FIRST FAVOUR', chapter: 'Chapter 1 — Marisol',
      giver: 'Marisol Vega', reward: 250,
      intro: 'Marisol Vega needs a package moved off a boat before the harbour master counts it.',
      stages: [
        { kind: 'go', at: cafe, text: 'Meet Marisol Vega at Café Marisol',
          dialogue: ['Marisol Vega', 'Jules. A crate came in on the morning boat. Bring it to me — quietly.'] },
        { kind: 'go', at: marina, text: 'Pick up the crate at the marina',
          dialogue: ['Jules Marlowe', 'Got it. Heavy for "linens", Marisol.'] },
        { kind: 'go', at: cafe, text: 'Deliver the crate to Café Marisol',
          dialogue: ['Marisol Vega', 'Clean work. Calloway\'s people were asking about that boat.'] }
      ]
    },
    {
      id: 'm2', title: 'VERMILION', chapter: 'Chapter 2 — Deac',
      giver: 'Deac Pryce', reward: 400,
      intro: 'Deac Pryce wants the vermilion Comet GT that parks off the Strand. Whole, not in pieces.',
      stages: [
        { kind: 'go', at: chop, text: 'Meet Deac Pryce at Pryce Auto Salvage',
          dialogue: ['Deac Pryce', 'Vermilion Comet GT, Strand side. Owner\'s at lunch till two. Bring her home.'] },
        { kind: 'drive', at: cometSpot, text: 'Steal the vermilion Comet GT',
          dialogue: ['Jules Marlowe', 'Sorry, friend. Deac pays better than your insurance.'],
          onArrive: function () { if (CCH.police) CCH.police.reportCrime('carjack', P().x, P().z, { seen: false }); } },
        { kind: 'drive', at: chop, text: 'Deliver the Comet GT to the chop shop',
          dialogue: ['Deac Pryce', 'Not a scratch worth mentioning. You\'re wasted on deliveries, Jules.'] }
      ]
    },
    {
      id: 'm3', title: 'THE DROP', chapter: 'Chapter 3 — Marisol',
      giver: 'Marisol Vega', reward: 500,
      intro: 'A buyer at the marina warehouse pays on the minute. Eighty seconds, no sightseeing.',
      stages: [
        { kind: 'go', at: cafe, text: 'Collect the package from Café Marisol',
          dialogue: ['Marisol Vega', 'Warehouse by the marina. He leaves in eighty seconds. Go.'] },
        { kind: 'go', at: marina, text: 'Reach the marina warehouse — 80 seconds', timed: M3_LIMIT,
          dialogue: ['Buyer', 'On the wire, on time. Marisol keeps her word.'] }
      ]
    },
    {
      id: 'm4', title: 'HEAT RUN', chapter: 'Chapter 4 — Calloway',
      giver: 'Deac Pryce', reward: 750,
      intro: 'The last job was a set-up. Calloway is already rolling — lose her and make the safehouse.',
      stages: [
        { kind: 'go', at: chop, text: 'Meet Deac at Pryce Auto Salvage',
          dialogue: ['Deac Pryce', 'It was Calloway\'s sting, kid. She\'s coming — RUN. Palm Heights. Don\'t stop.'],
          onArrive: function () { if (CCH.police) CCH.police.setStars(3); } },
        { kind: 'escape', at: safehouse, text: 'Escape to the Palm Heights safehouse',
          dialogue: ['Jules Marlowe', 'Made it. Tell Calloway Coral City keeps its own.'] }
      ]
    }
  ];

  // --- State ---
  var missionIndex = 0;       // next/current story mission
  var stageIndex = 0;
  var active = false;         // a story mission is under way
  var completedAll = false;
  var dwell = 0;              // time spent inside the current marker
  var timer = -1;             // seconds left on a timed stage, -1 = untimed
  var markerMesh = null;
  var markerPt = null;
  var side = null;            // {phase:'pickup'|'dropoff', x, z, tx, tz}
  var rngState = 987654321;
  function rnd() {
    rngState |= 0; rngState = (rngState + 0x6D2B79F5) | 0;
    var t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function currentStage() {
    if (!active) return null;
    return MISSIONS[missionIndex].stages[stageIndex];
  }

  function pay(n) {
    P().cash += n;
    sfx('cash');
    hook('onCashChanged', P().cash);
  }

  function startMission() {
    var m = MISSIONS[missionIndex];
    active = true; stageIndex = 0; dwell = 0;
    setupStage();
    hook('banner', m.chapter + ' — ' + m.title);
    hook('dialogue', m.giver, m.intro);
  }

  function setupStage() {
    var st = currentStage();
    if (!st) return;
    timer = st.timed ? st.timed : -1;
    markerPt = st.at();
    if (st.dialogue) hook('dialogue', st.dialogue[0], st.dialogue[1]);
  }

  function completeStage() {
    var m = MISSIONS[missionIndex];
    var st = currentStage();
    if (st && st.onArrive) st.onArrive();
    stageIndex++;
    dwell = 0;
    if (stageIndex >= m.stages.length) {
      pay(m.reward);
      hook('banner', m.title + ' — COMPLETE  +$' + m.reward);
      hook('onMissionComplete', m.id, m.reward);
      if (CCH.save) { try { CCH.save.save(); } catch (e) {} }
      missionIndex++;
      active = false;
      if (missionIndex >= MISSIONS.length) { completedAll = true; hook('banner', 'CORAL CITY HEAT — STORY COMPLETE'); }
    } else setupStage();
  }

  function failTimedStage() {
    hook('banner', 'TOO LATE — the buyer left');
    hook('dialogue', 'Marisol Vega', 'He\'s gone, Jules. We do it again, and this time — faster.');
    stageIndex = 0;
    dwell = 0;
    setupStage();
  }

  // --- Courier side jobs ---
  function randomPoint() {
    if (CCH.city && CCH.city.blocks && CCH.city.blocks.length) {
      var bs = CCH.city.blocks, b = bs[Math.floor(rnd() * bs.length)];
      return { x: b.x + b.w / 2 + 12, z: b.z };
    }
    var spots = [cafe(), marina(), chop(), safehouse()];
    return spots[Math.floor(rnd() * spots.length)];
  }
  function startSideJob() {
    var a = randomPoint(), b = randomPoint();
    if (Math.abs(a.x - b.x) + Math.abs(a.z - b.z) < 200) b = marina();
    side = { phase: 'pickup', x: a.x, z: a.z, tx: b.x, tz: b.z };
    hook('dialogue', 'Dispatcher', 'Courier run posted: pickup, then drop. $' + SIDE_REWARD + ' on delivery.');
  }

  function updateSide(dt) {
    var inp = CCH.input;
    if (!side && inp && typeof inp.jobPressed === 'function' && inp.jobPressed()) startSideJob();
    if (!side) return;
    var p = P();
    var gx = side.phase === 'pickup' ? side.x : side.tx;
    var gz = side.phase === 'pickup' ? side.z : side.tz;
    if (dist2(p.x, p.z, gx, gz) < 49) {
      if (side.phase === 'pickup') {
        side.phase = 'dropoff';
        hook('dialogue', 'Dispatcher', 'Package aboard. Drop it at the gold marker.');
      } else {
        side = null;
        pay(SIDE_REWARD);
        hook('banner', 'COURIER JOB — +$' + SIDE_REWARD);
      }
    }
  }

  // --- Main update ---
  function update(dt) {
    updateSide(dt);
    var p = P();
    if (!active && !completedAll && missionIndex < MISSIONS.length) {
      // Offer the next mission at its first stage's location.
      var first = MISSIONS[missionIndex].stages[0];
      markerPt = first.at();
      if (dist2(p.x, p.z, markerPt.x, markerPt.z) < 64) {
        dwell += dt;
        if (dwell > 0.6) { dwell = 0; startMission(); }
      } else dwell = 0;
    }
    if (active) {
      var st = currentStage();
      if (st) {
        markerPt = st.at();
        if (timer > 0) {
          timer -= dt;
          if (timer <= 0) { failTimedStage(); }
        }
        var inCarOk = st.kind === 'go' || !p.onFoot;
        if (dist2(p.x, p.z, markerPt.x, markerPt.z) < 64 && inCarOk) {
          dwell += dt;
          if (dwell > 0.5) {
            if (st.kind === 'escape' && CCH.police) CCH.police.reset();
            completeStage();
          }
        } else dwell = 0;
      }
    }
    // Gold marker mesh follows the live objective (story first, else side job).
    var goal = markerPt;
    if (!active && side) goal = side.phase === 'pickup' ? { x: side.x, z: side.z } : { x: side.tx, z: side.tz };
    if (goal) {
      if (!markerMesh) markerMesh = spawnMesh('marker', 0xffd24a);
      if (markerMesh && markerMesh.position) {
        markerMesh.position.x = goal.x;
        markerMesh.position.z = goal.z;
        markerMesh.position.y = 6 + Math.sin(performance.now() / 300) * 0.8;
      }
      if (markerMesh) markerMesh.visible = true;
    } else if (markerMesh) markerMesh.visible = false;
  }

  // --- HUD-facing snapshot ---
  function objective() {
    var p = P();
    if (active) {
      var m = MISSIONS[missionIndex], st = currentStage();
      var pt = st.at();
      return {
        kind: 'story',
        title: m.title, chapter: m.chapter,
        stage: stageIndex + 1, stageCount: m.stages.length,
        pips: m.stages.map(function (_, i) { return i < stageIndex ? 'done' : i === stageIndex ? 'now' : 'todo'; }),
        text: st.text,
        marker: pt,
        dist: Math.round(Math.sqrt(dist2(p.x, p.z, pt.x, pt.z))),
        timer: timer > 0 ? Math.ceil(timer) : null,
        reward: m.reward
      };
    }
    if (side) {
      var gx = side.phase === 'pickup' ? side.x : side.tx;
      var gz = side.phase === 'pickup' ? side.z : side.tz;
      return {
        kind: 'side', title: 'COURIER JOB', chapter: '', stage: side.phase === 'pickup' ? 1 : 2, stageCount: 2,
        pips: side.phase === 'pickup' ? ['now', 'todo'] : ['done', 'now'],
        text: side.phase === 'pickup' ? 'Pick up the package' : 'Deliver the package',
        marker: { x: gx, z: gz },
        dist: Math.round(Math.sqrt(dist2(p.x, p.z, gx, gz))),
        timer: null, reward: SIDE_REWARD
      };
    }
    if (!completedAll && missionIndex < MISSIONS.length) {
      var nm = MISSIONS[missionIndex], fp = nm.stages[0].at();
      return {
        kind: 'offer', title: nm.title, chapter: nm.chapter, stage: 0, stageCount: nm.stages.length,
        pips: nm.stages.map(function () { return 'todo'; }),
        text: 'Go to the gold marker — ' + nm.title,
        marker: fp,
        dist: Math.round(Math.sqrt(dist2(p.x, p.z, fp.x, fp.z))),
        timer: null, reward: nm.reward
      };
    }
    return { kind: 'free', title: '', chapter: '', stage: 0, stageCount: 0, pips: [], text: 'Free roam — press J for courier work', marker: null, dist: 0, timer: null, reward: 0 };
  }

  CCH.missions = {
    list: MISSIONS,
    update: update,
    objective: objective,
    startSideJob: startSideJob,
    getProgress: function () { return { missionIndex: missionIndex, stageIndex: active ? stageIndex : 0, completedAll: completedAll }; },
    setProgress: function (pr) {
      if (!pr) return;
      missionIndex = clamp(pr.missionIndex || 0, 0, MISSIONS.length);
      completedAll = !!pr.completedAll || missionIndex >= MISSIONS.length;
      active = false; stageIndex = 0; side = null;
    },
    get active() { return active; },
    get sideJob() { return side; }
  };
})();

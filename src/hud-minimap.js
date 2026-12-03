// Coral City Heat — the HUD and minimap. Classic script; attaches CCH.hud.
// Every frame it fills builder A's HUD elements from the live game state: cash,
// stars, health/armour, clock and district up top; the mission tracker (title,
// objective, stage pips, distance, timer) under the crew faces; the CCPD
// dispatch board with each unit's tactic and range; the dialogue box; the
// Coral FM radio strip; speed, vehicle and weapon readouts; and the minimap —
// the whole city on one canvas: sea, sand, blocks, roads, police blips, the
// helicopter, the gold objective and the player's arrow. It also owns the
// centre-screen banner element the mission system calls for.
'use strict';

(function () {
  function el(id) { return document.getElementById(id); }
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  var els = {};
  var bannerEl = null;
  var crewFaces = {};
  var radioLines = [
    'sunset over the Strand, traffic light on the avenue',
    'CCPD reminds boaters: the marina closes at midnight',
    'Comet GT prices up again at Pryce Auto Salvage',
    'heat wave holds — Coral City sweats through Friday',
    'Marisol Vega\'s café celebrates ten years on the beachfront',
    'lighthouse tours run hourly from the pier',
  ];
  var radioIdx = 0;
  var radioT = 0;
  var CREW = [
    { key: 'Jules Marlowe', initial: 'J', color: '#d9542b' },
    { key: 'Marisol Vega', initial: 'M', color: '#3d7bd9' },
    { key: 'Deac Pryce', initial: 'D', color: '#59a96a' },
    { key: 'Lt. Rae Calloway', initial: 'C', color: '#8fb4ff' },
  ];

  function init() {
    els = {
      cash: el('hud-cash'), stars: el('hud-stars'), clock: el('hud-clock'),
      district: el('hud-district'), healthBar: el('hud-health-bar'),
      armourBar: el('hud-armour-bar'), healthText: el('hud-health'),
      missionTitle: el('mission-title'), missionObjective: el('mission-objective'),
      missionDistance: el('mission-distance'), missionTimer: el('mission-timer'),
      missionPips: el('mission-pips'), dispatch: el('dispatch-list'),
      radio: el('hud-radio'), speed: el('hud-speed'), vehicle: el('hud-vehicle'),
      weapon: el('hud-weapon'), dialogueBox: el('dialogue-box'),
      dialoguePortrait: el('dialogue-portrait'), dialogueName: el('dialogue-name'),
      dialogueText: el('dialogue-text'), minimap: el('minimap'),
    };
    var crew = el('crew-panel');
    if (crew) {
      for (var i = 0; i < CREW.length; i += 1) {
        var d = document.createElement('div');
        d.className = 'crew-face';
        d.textContent = CREW[i].initial;
        d.title = CREW[i].key;
        d.style.borderColor = CREW[i].color;
        crew.appendChild(d);
        crewFaces[CREW[i].key] = d;
      }
    }
    bannerEl = document.createElement('div');
    bannerEl.style.cssText = 'position:fixed;top:17%;left:50%;transform:translateX(-50%);z-index:8;' +
      'pointer-events:none;text-align:center;font-size:30px;font-weight:700;letter-spacing:0.22em;' +
      'text-transform:uppercase;color:#ffd9a0;text-shadow:0 2px 14px rgba(0,0,0,0.85);display:none;' +
      'font-family:"Arial Narrow","Helvetica Neue",Arial,sans-serif;';
    document.body.appendChild(bannerEl);
  }

  function money(n) {
    return '$' + Math.max(0, Math.round(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function clockText() {
    var t = ((CCH.game.timeMin % 1440) + 1440) % 1440;
    var h = Math.floor(t / 60);
    var m = Math.floor(t % 60);
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }
  function districtName(x, z) {
    var d = CCH.city.districtAt(x, z);
    if (d === 'sea') return 'Open Water';
    if (d === 'beach') return 'The Beach';
    if (d === 'road') return 'The Avenue';
    return d.charAt(0).toUpperCase() + d.slice(1);
  }

  function updateTop() {
    var p = CCH.player;
    var pol = CCH.police;
    els.cash.textContent = money(p.cash);
    var stars = pol.stars;
    var starText = '';
    for (var i = 0; i < 5; i += 1) starText += i < stars ? '★' : '☆';
    if (pol.pinProgress > 0.02) starText += '  PINNED ' + Math.round(pol.pinProgress * 100) + '%';
    els.stars.textContent = starText;
    els.healthBar.style.width = clamp(p.hp, 0, 100) + '%';
    els.armourBar.style.width = clamp(p.armour, 0, 100) + '%';
    els.healthText.textContent = 'HP ' + Math.max(0, Math.ceil(p.hp)) + ' · ARM ' + Math.max(0, Math.ceil(p.armour));
    els.clock.textContent = clockText();
    els.district.textContent = districtName(p.x, p.z);
  }

  function updateMission() {
    var o = CCH.missions.objective();
    els.missionTitle.textContent = o.title || 'Free Roam';
    var label = o.kind === 'offer' ? 'NEXT — ' : '';
    els.missionObjective.textContent = label + o.text;
    els.missionDistance.textContent = o.marker ? o.dist + ' m' : '';
    if (o.timer != null) {
      var s = Math.max(0, o.timer);
      els.missionTimer.textContent = '⏱ ' + Math.floor(s / 60) + ':' + (s % 60 < 10 ? '0' : '') + (s % 60);
      els.missionTimer.style.color = s <= 15 ? '#ff6a55' : '#ffd94a';
    } else {
      els.missionTimer.textContent = o.reward ? '+$' + o.reward : '';
      els.missionTimer.style.color = '#8fe388';
    }
    var pips = '';
    for (var i = 0; i < o.pips.length; i += 1) {
      pips += o.pips[i] === 'done' ? '●' : o.pips[i] === 'now' ? '◉' : '○';
    }
    els.missionPips.textContent = pips;
  }

  function updateDispatch(dt) {
    var pol = CCH.police;
    var p = CCH.player;
    var lines = [];
    if (pol.stars > 0) {
      lines.push(pol.seen ? '◉ IN SIGHT — units have eyes on you' : '○ OUT OF SIGHT — heat cooling');
    }
    var any = false;
    for (var i = 0; i < pol.units.length; i += 1) {
      var u = pol.units[i];
      if (!u.active) continue;
      any = true;
      lines.push(u.callsign + ' · ' + u.officer + ' — ' + u.tactic + ' · ' + Math.round(u.dist) + ' m');
    }
    if (pol.heli && pol.heli.active) {
      var hd = Math.round(Math.sqrt((pol.heli.x - p.x) * (pol.heli.x - p.x) + (pol.heli.z - p.z) * (pol.heli.z - p.z)));
      lines.push('AIR UNIT · CCPD helicopter — SPOTLIGHT · ' + hd + ' m');
      any = true;
    }
    els.dispatch.textContent = any || pol.stars > 0 ? lines.join('\n') : 'All quiet.';
    els.dispatch.style.whiteSpace = 'pre-line';
    radioT -= dt;
    if (radioT <= 0) {
      radioT = 9;
      radioIdx = (radioIdx + 1) % radioLines.length;
    }
    els.radio.textContent = '♪ Coral FM 98.4 — ' + radioLines[radioIdx];
  }

  function updateBottom() {
    var p = CCH.player;
    var kmh = Math.round(Math.abs(p.speed) * 3.6);
    els.speed.innerHTML = kmh + ' <small>km/h</small>';
    if (p.onFoot) {
      els.vehicle.textContent = 'On foot';
      var c = CCH.combat;
      els.weapon.textContent = c.reloading ? 'PISTOL — RELOADING…' : 'PISTOL · ' + c.ammo + ' / ' + c.magSize;
    } else if (p.car) {
      els.vehicle.textContent = (p.car.name || 'Traffic car') + ' · condition ' + Math.round(p.car.condition) + '%';
      els.weapon.textContent = 'Unarmed (driving)';
    }
  }

  function updateDialogue() {
    var d = CCH.game.dialogueNow;
    for (var key in crewFaces) {
      crewFaces[key].style.boxShadow = d && d.name === key ? '0 0 0 2px #ffd9a0' : 'none';
    }
    if (!d) {
      els.dialogueBox.style.display = 'none';
      return;
    }
    els.dialogueBox.style.display = 'block';
    els.dialogueName.textContent = d.name;
    els.dialogueText.textContent = d.text;
    var face = crewFaces[d.name];
    els.dialoguePortrait.textContent = d.name.charAt(0);
    els.dialoguePortrait.style.background = face ? face.style.borderColor : '#3d6b8a';
  }

  function updateBanner() {
    if (CCH.game.bannerT > 0 && CCH.game.bannerText) {
      bannerEl.style.display = 'block';
      bannerEl.style.opacity = String(clamp(CCH.game.bannerT, 0, 1));
      bannerEl.textContent = CCH.game.bannerText;
    } else {
      bannerEl.style.display = 'none';
    }
  }

  // ------------------------------------------------------------ minimap
  function drawMinimap() {
    var cv = els.minimap;
    if (!cv) return;
    var g = cv.getContext('2d');
    var W = CCH.WORLD;
    var sx = cv.width / W.width;
    var sz = cv.height / W.depth;
    g.fillStyle = '#1d4e5e';
    g.fillRect(0, 0, cv.width, cv.height);
    g.fillStyle = '#3a3f45';
    g.fillRect(0, 0, cv.width, W.landDepth * sz);
    g.fillStyle = '#dcb87f';
    g.fillRect(0, W.beachStart * sz, cv.width, (W.seaStart - W.beachStart) * sz);
    var city = CCH.city;
    g.fillStyle = '#596068';
    var i, b;
    for (i = 0; i < city.blocks.length; i += 1) {
      b = city.blocks[i];
      g.fillRect(b.minX * sx, b.minZ * sz, (b.maxX - b.minX) * sx, (b.maxZ - b.minZ) * sz);
    }
    g.fillStyle = '#78828c';
    for (i = 0; i < city.buildings.length; i += 1) {
      b = city.buildings[i];
      g.fillRect((b.x - b.w / 2) * sx, (b.z - b.d / 2) * sz, Math.max(1.4, b.w * sx), Math.max(1.4, b.d * sz));
    }
    g.strokeStyle = 'rgba(20,22,26,0.85)';
    g.lineWidth = 2;
    for (i = 0; i < city.roads.vertical.length; i += 1) {
      g.beginPath(); g.moveTo(city.roads.vertical[i] * sx, 0); g.lineTo(city.roads.vertical[i] * sx, W.landDepth * sz); g.stroke();
    }
    for (i = 0; i < city.roads.horizontal.length; i += 1) {
      g.beginPath(); g.moveTo(0, city.roads.horizontal[i] * sz); g.lineTo(cv.width, city.roads.horizontal[i] * sz); g.stroke();
    }
    var p = CCH.player;
    var pol = CCH.police;
    // Police blips, flashing red/blue.
    var flash = (performance.now() % 600) < 300;
    for (i = 0; i < pol.units.length; i += 1) {
      var u = pol.units[i];
      if (!u.active) continue;
      g.fillStyle = flash ? '#ff4a3d' : '#3d7bd9';
      g.beginPath();
      g.arc(u.x * sx, u.z * sz, 2.6, 0, Math.PI * 2);
      g.fill();
    }
    if (pol.heli && pol.heli.active) {
      g.strokeStyle = '#f2ead8';
      g.lineWidth = 1.4;
      g.beginPath();
      g.arc(pol.heli.x * sx, pol.heli.z * sz, 3.6, 0, Math.PI * 2);
      g.stroke();
    }
    // The gold objective.
    var o = CCH.missions.objective();
    if (o.marker) {
      g.fillStyle = '#ffd24a';
      var mx = o.marker.x * sx, mz = o.marker.z * sz;
      g.beginPath();
      g.moveTo(mx, mz - 4.4);
      g.lineTo(mx + 3.4, mz);
      g.lineTo(mx, mz + 4.4);
      g.lineTo(mx - 3.4, mz);
      g.closePath();
      g.fill();
    }
    // The player: a white arrow on their heading.
    g.save();
    g.translate(p.x * sx, p.z * sz);
    g.rotate(Math.PI - p.heading);
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.moveTo(0, -5);
    g.lineTo(3.4, 4);
    g.lineTo(0, 2);
    g.lineTo(-3.4, 4);
    g.closePath();
    g.fill();
    g.restore();
  }

  var ready = false;
  CCH.hud = {
    init: function () { init(); ready = true; },
    update: function (dt) {
      if (!ready) init();
      updateTop();
      updateMission();
      updateDispatch(dt || 0);
      updateBottom();
      updateDialogue();
      updateBanner();
      drawMinimap();
    },
  };
})();

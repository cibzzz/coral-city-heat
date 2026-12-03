// Coral City Heat — global configuration: world dimensions, the sunset palette and every
// tuning constant, in one place. Classic script: everything hangs off the single global
// object `CCH`, created here (this file loads first).
//
// Coordinates: metres. x runs 0..2400 west→east, z runs 0..1800 north→south. The sea is
// the south strip. A heading is radians; the forward vector on the ground plane is
// (sin(heading), cos(heading)), so heading 0 faces south (toward the sea) and heading
// Math.PI faces north. That matches three.js: an object with rotation.y = heading has
// its local +z axis pointing along that same forward vector.
'use strict';

var CCH = window.CCH || {};
window.CCH = CCH;

/** Fixed world seed: the same seed builds the same city, every visit. */
CCH.SEED = 20261124;

/**
 * mulberry32 seeded RNG: `CCH.createRandom(seed)` returns a function giving the next
 * float in [0, 1). Deterministic — used for all world building so screenshot scenes
 * and the city layout repeat exactly. (The kit starter's src/random.js is an ES module
 * and cannot run under this game's classic-script loading, so the generator lives here;
 * the starter file itself is left untouched.)
 */
CCH.createRandom = function (seed) {
  var a = seed | 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** The shared world RNG stream (city building only — gameplay uses its own streams). */
CCH.rng = CCH.createRandom(CCH.SEED);

CCH.WORLD = {
  width: 2400,          // x extent
  depth: 1800,          // z extent
  landDepth: 1500,      // city grid occupies z 0..1500
  beachStart: 1500,     // sand from here…
  seaStart: 1640,       // …to here; open water beyond
  blockCols: 8,
  blockRows: 6,
  pitchX: 300,          // one block column every 300 m
  pitchZ: 250,          // one block row every 250 m
  roadHalfX: 32,        // vertical roads are 64 m wide
  roadHalfZ: 25,        // horizontal roads are 50 m wide
  avenueZ: 1500,        // the beachfront avenue runs along z = 1500
};

CCH.PALETTE = {
  // Sky keyframes are in render.js; these are the fixed surface colours.
  asphalt: 0x2f3338,
  sidewalk: 0x555b63,
  sand: 0xdcb87f,
  sandWet: 0xcda96f,
  sea: 0x2a7d96,
  seaDeep: 0x1d4e5e,
  pierWood: 0x8a7355,
  palmTrunk: 0x7a5c3e,
  palmLeaf: 0x3e7d44,
  lampGlow: 0xffc27a,
  // Facade base colours per district (a building picks one by seeded RNG).
  facades: {
    downtown: [0x8fa3b8, 0x6f87a0, 0xa8b6c2, 0x7d8ea3, 0x93a7bd],
    midtown: [0xb8a58e, 0xa39a8b, 0xc2b49c, 0x9c8f83, 0xbfae94],
    suburbs: [0xd9c6a5, 0xcfe0d8, 0xe3d3b8, 0xd8bfae, 0xc9d6e8],
    industrial: [0x9a8a76, 0x8b8f94, 0xa08b74, 0x7f7a72, 0x96826a],
    beachfront: [0xf2ead8, 0xf5d9c0, 0xd8ecec, 0xf7e3ee, 0xf2e3c2],
    docks: [0x8f867a, 0x7d7468, 0x998b74],
    marina: [0xe8e2d2],
    landmark: [0xd9d9d9],
  },
};

CCH.TIME = {
  /** Real seconds for one full in-game day. */
  dayLength: 600,
  /** The clock (hours) when a fresh game starts: late golden afternoon. */
  startHour: 17.4,
};

CCH.PLAYER = {
  radius: 0.9,
  walkSpeed: 5.5,
  runSpeed: 9.5,
  health: 100,
  armour: 100,
};

CCH.CAR = {
  accel: 24,
  brake: 42,
  drag: 0.6,
  maxSpeed: 40,         // ≈ 144 km/h on the speedo
  reverseMax: 11,
  turnRate: 1.9,        // rad/s at low speed, scaled down as speed rises
  radius: 2.3,
  gripAsphalt: 1.0,
  gripSand: 0.55,
  gripPier: 0.8,
};

CCH.POLICE = {
  maxUnits: 6,
  pinTime: 2.1,         // seconds pinned before a bust
  heatDecay: 0.055,     // heat per second while out of sight
  gunRange: 42,
};

CCH.CAMERA = {
  chaseDist: 10.5,
  chaseHeight: 4.4,
  chaseLookAhead: 11,
  aimDist: 3.4,
  aimHeight: 2.05,
  aimShoulder: 1.15,
};

CCH.SAVE_KEY = 'coral-city-heat.save';

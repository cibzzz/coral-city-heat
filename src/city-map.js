// Coral City Heat — the deterministic city layout. Pure data, no three.js, no browser:
// the block grid, 99 buildings with districts and heights, roads, the beach and sea
// strip, the marina pier and docks, 16 named landmarks, spawn points and the four
// mission locations. Built once at load from a seeded RNG, so every visit — and every
// screenshot scene — gets the identical city.
//
// A building is { x, z, w, d, h, district, color, landmark, shape } with x/z the centre
// on the ground plane, w/d the footprint, h the height, `landmark` a name or null, and
// `shape` 'box' (or 'cylinder' for the lighthouse).
'use strict';

(function () {
  var W = CCH.WORLD;
  var rng = CCH.createRandom(CCH.SEED ^ 0xC17A);

  function pick(arr) { return arr[Math.floor(rng() * arr.length)]; }
  function range(min, max) { return min + rng() * (max - min); }

  function districtFor(col, row) {
    if (row === 5) {
      if (col === 0) return 'marina';
      if (col === 7) return 'docks';
      return 'beachfront';
    }
    if (col >= 6 && row >= 3) return 'industrial';
    if (col <= 1) return 'suburbs';
    if (row === 0) return col >= 2 && col <= 5 ? 'midtown' : 'suburbs';
    if (col >= 3 && col <= 5 && row >= 1 && row <= 3) return 'downtown';
    return 'midtown';
  }

  // Building slots inside a block interior, as fractions of the interior's size.
  var SLOTS = {
    downtown: [[0.28, 0.30], [0.72, 0.30], [0.50, 0.74]],
    midtown: [[0.30, 0.34], [0.71, 0.66]],
    suburbs: [[0.30, 0.32], [0.72, 0.68]],
    industrial: [[0.30, 0.50], [0.72, 0.50]],
    docks: [[0.30, 0.50], [0.72, 0.50]],
    beachfront: [[0.28, 0.34], [0.73, 0.34]],
    marina: [[0.50, 0.40]],
  };
  var PER_BLOCK = { downtown: 3, midtown: 2, suburbs: 2, industrial: 2, docks: 2, beachfront: 2, marina: 1 };
  var FOOTPRINT = {
    downtown: [54, 84, 54, 84], midtown: [44, 70, 44, 70], suburbs: [30, 40, 24, 32],
    industrial: [92, 118, 64, 88], docks: [92, 118, 64, 88], beachfront: [72, 104, 44, 62],
    marina: [40, 40, 30, 30],
  };
  var HEIGHTS = {
    downtown: [55, 125], midtown: [22, 55], suburbs: [7, 12], industrial: [12, 22],
    docks: [12, 20], beachfront: [26, 48], marina: [8, 8],
  };

  var blocks = [];
  var buildings = [];

  for (var row = 0; row < W.blockRows; row += 1) {
    for (var col = 0; col < W.blockCols; col += 1) {
      var district = districtFor(col, row);
      var ix = col * W.pitchX + W.roadHalfX;          // interior min x
      var iz = row * W.pitchZ + W.roadHalfZ;          // interior min z
      var iw = W.pitchX - W.roadHalfX * 2;            // interior width  (236)
      var idp = W.pitchZ - W.roadHalfZ * 2;           // interior depth  (200)
      var block = {
        col: col, row: row, district: district,
        x: col * W.pitchX + W.pitchX / 2, z: row * W.pitchZ + W.pitchZ / 2,
        minX: ix, minZ: iz, maxX: ix + iw, maxZ: iz + idp, buildings: [],
      };
      var slots = SLOTS[district].slice();
      // Seeded shuffle so the occupied slots vary block to block.
      for (var s = slots.length - 1; s > 0; s -= 1) {
        var j = Math.floor(rng() * (s + 1));
        var tmp = slots[s]; slots[s] = slots[j]; slots[j] = tmp;
      }
      var fp = FOOTPRINT[district];
      var ht = HEIGHTS[district];
      var count = Math.min(PER_BLOCK[district], slots.length);
      for (var n = 0; n < count; n += 1) {
        var b = {
          x: ix + slots[n][0] * iw + range(-6, 6),
          z: iz + slots[n][1] * idp + range(-6, 6),
          w: range(fp[0], fp[1]),
          d: range(fp[2], fp[3]),
          h: range(ht[0], ht[1]),
          district: district,
          color: pick(CCH.PALETTE.facades[district]),
          landmark: null,
          shape: 'box',
          block: block,
        };
        block.buildings.push(b);
        buildings.push(b);
      }
      blocks.push(block);
    }
  }

  function blockAt(col, row) { return blocks[row * W.blockCols + col]; }

  function nearestBuilding(x, z, district) {
    var best = null;
    var bestD = Infinity;
    for (var i = 0; i < buildings.length; i += 1) {
      var b = buildings[i];
      if (b.landmark) continue; // never steal a building that already carries a name
      if (district && b.district !== district) continue;
      var dx = b.x - x;
      var dz = b.z - z;
      var d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = b; }
    }
    return best;
  }

  function nameBuilding(b, name) { if (b) b.landmark = name; return b; }

  // --- The 16 landmarks, pinned to generated buildings by district and place. ---
  var tallest = null;
  for (var t = 0; t < buildings.length; t += 1) {
    if (buildings[t].district === 'downtown' && (!tallest || buildings[t].h > tallest.h)) tallest = buildings[t];
  }
  nameBuilding(tallest, 'Meridian Tower');
  if (tallest) tallest.h = 132;
  nameBuilding(nearestBuilding(1200, 620, 'downtown'), 'Coral City Bank');
  nameBuilding(nearestBuilding(950, 380, 'downtown'), 'Gazette Building');
  nameBuilding(nearestBuilding(1350, 1125, 'midtown'), 'Palm Heights');
  nameBuilding(nearestBuilding(2000, 620, 'midtown'), 'The Vermilion Club');

  var cafe = blockAt(1, 5).buildings[0];
  nameBuilding(cafe, 'Café Marisol');
  if (cafe) { cafe.w = 54; cafe.d = 34; cafe.h = 9; cafe.color = 0xf5d9a8; }
  nameBuilding(blockAt(2, 5).buildings[0], 'Hotel Del Sol');
  var cinema = blockAt(3, 5).buildings[0];
  nameBuilding(cinema, 'Strand Cinema');
  if (cinema) cinema.h = 14;
  var halcyon = blockAt(4, 5).buildings[0];
  nameBuilding(halcyon, 'Halcyon Hotel');
  if (halcyon) halcyon.h = 52;
  nameBuilding(blockAt(5, 5).buildings[0], 'Oceanview Condos');
  nameBuilding(blockAt(6, 4).buildings[0], 'Pryce Auto Salvage');
  nameBuilding(blockAt(7, 3).buildings[0], 'Kessler Freight Depot');
  nameBuilding(blockAt(7, 5).buildings[0], "Fisherman's Wharf Market");
  nameBuilding(blockAt(0, 5).buildings[0], 'Harborlight Marina');
  nameBuilding(nearestBuilding(450, 625, 'suburbs'), 'Blue Palms Motel');

  // The lighthouse stands on the pier itself, over the water.
  var pier = { minX: 138, maxX: 162, minZ: 1552, maxZ: 1764 };
  var lighthouse = {
    x: 150, z: 1748, w: 11, d: 11, h: 27, district: 'landmark', color: 0xe8e2d2,
    landmark: 'Lighthouse Point', shape: 'cylinder', block: null,
  };
  buildings.push(lighthouse);

  // Trim filler (never landmarks, never the marina/docks anchors) to exactly 99.
  var removableDistricts = { suburbs: true, midtown: true };
  for (var k = buildings.length - 1; k >= 0 && buildings.length > 99; k -= 1) {
    var cand = buildings[k];
    if (!cand.landmark && removableDistricts[cand.district]) {
      buildings.splice(k, 1);
      var bi = cand.block.buildings.indexOf(cand);
      if (bi >= 0) cand.block.buildings.splice(bi, 1);
    }
  }

  var landmarks = [];
  for (var m = 0; m < buildings.length; m += 1) {
    if (buildings[m].landmark) {
      landmarks.push({ name: buildings[m].landmark, x: buildings[m].x, z: buildings[m].z, top: buildings[m].h, building: buildings[m] });
    }
  }

  function doorOf(b) { return { x: b.x, z: b.z + b.d / 2 + 5 }; }
  var pryce = null;
  var palmHeights = null;
  for (var p = 0; p < buildings.length; p += 1) {
    if (buildings[p].landmark === 'Pryce Auto Salvage') pryce = buildings[p];
    if (buildings[p].landmark === 'Palm Heights') palmHeights = buildings[p];
  }

  var verticalRoads = [];
  for (var v = 0; v <= W.blockCols; v += 1) verticalRoads.push(v * W.pitchX);
  var horizontalRoads = [];
  for (var hIdx = 0; hIdx <= W.blockRows; hIdx += 1) horizontalRoads.push(hIdx * W.pitchZ);

  CCH.city = {
    width: W.width,
    depth: W.depth,
    blocks: blocks,
    buildings: buildings,
    landmarks: landmarks,
    roads: { vertical: verticalRoads, horizontal: horizontalRoads, laneOffset: 8 },
    beach: { minZ: W.beachStart, maxZ: W.seaStart },
    sea: { minZ: W.seaStart, maxZ: W.depth },
    pier: pier,
    docks: [
      { minX: 36, maxX: 60, minZ: 1588, maxZ: 1708 },
      { minX: 252, maxX: 276, minZ: 1588, maxZ: 1708 },
    ],
    spawns: {
      player: { x: 450, z: 1522, heading: Math.PI },
      cars: [
        { x: 308, z: 400, heading: 0 }, { x: 892, z: 760, heading: Math.PI },
        { x: 1508, z: 240, heading: 0 }, { x: 2092, z: 980, heading: Math.PI / 2 },
        { x: 640, z: 1242, heading: -Math.PI / 2 }, { x: 1800, z: 508, heading: Math.PI },
      ],
      police: [
        { x: 40, z: 40, heading: 0 }, { x: 2360, z: 40, heading: Math.PI },
        { x: 40, z: 1460, heading: 0 }, { x: 2360, z: 1460, heading: Math.PI },
      ],
      heli: { x: 1200, z: 500, y: 130 },
    },
    missions: {
      cafe: cafe ? doorOf(cafe) : { x: 450, z: 1450 },
      marina: { x: 150, z: 1700 },
      chopShop: pryce ? doorOf(pryce) : { x: 1950, z: 1200 },
      safehouse: palmHeights ? doorOf(palmHeights) : { x: 1350, z: 1200 },
    },
    /** The block under a point: { col, row, district, … } or null off-grid. */
    blockAtPoint: function (x, z) {
      var col = Math.floor(x / W.pitchX);
      var row = Math.floor(z / W.pitchZ);
      if (col < 0 || row < 0 || col >= W.blockCols || row >= W.blockRows) return null;
      return blocks[row * W.blockCols + col];
    },
    districtAt: function (x, z) {
      var b = this.blockAtPoint(x, z);
      if (b) return b.district;
      if (z >= W.seaStart) return 'sea';
      if (z >= W.beachStart) return 'beach';
      return 'road';
    },
  };
})();

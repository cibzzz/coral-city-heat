// Coral City Heat — world queries over the city layout: collision AABBs from the
// buildings, the surface under a point (asphalt / sand / pier / water) which drives
// car grip and whether the player is wading, and line-of-sight sampling for police
// vision. Pure geometry over CCH.city — no three.js, no browser state.
'use strict';

(function () {
  var W = CCH.WORLD;
  var city = CCH.city;

  var colliders = [];
  for (var i = 0; i < city.buildings.length; i += 1) {
    var b = city.buildings[i];
    colliders.push({
      minX: b.x - b.w / 2, maxX: b.x + b.w / 2,
      minZ: b.z - b.d / 2, maxZ: b.z + b.d / 2,
      h: b.h, building: b,
    });
  }

  function inRect(x, z, r) { return x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ; }

  /** 'water' | 'pier' | 'sand' | 'asphalt' — pier and dock decks beat the sea below them. */
  function surfaceAt(x, z) {
    if (inRect(x, z, city.pier)) return 'pier';
    for (var d = 0; d < city.docks.length; d += 1) if (inRect(x, z, city.docks[d])) return 'pier';
    if (z >= W.seaStart) return 'water';
    if (z >= W.beachStart) {
      // The beachfront avenue (a road) cuts through the sand band.
      if (Math.abs(z - W.avenueZ) <= W.roadHalfZ) return 'asphalt';
      return 'sand';
    }
    return 'asphalt';
  }

  function onRoad(x, z) {
    var vx = Math.abs(((x % W.pitchX) + W.pitchX) % W.pitchX);
    if (vx <= W.roadHalfX || vx >= W.pitchX - W.roadHalfX) return true;
    if (z <= W.landDepth) {
      var vz = Math.abs(((z % W.pitchZ) + W.pitchZ) % W.pitchZ);
      if (vz <= W.roadHalfZ || vz >= W.pitchZ - W.roadHalfZ) return true;
    }
    return Math.abs(z - W.avenueZ) <= W.roadHalfZ;
  }

  /** True when the point (optionally padded) sits inside any building footprint. */
  function isBlocked(x, z, pad) {
    var p = pad || 0;
    for (var i = 0; i < colliders.length; i += 1) {
      var c = colliders[i];
      if (x >= c.minX - p && x <= c.maxX + p && z >= c.minZ - p && z <= c.maxZ + p) return true;
    }
    return false;
  }

  /**
   * Push a circle (centre x/z, radius r) out of every building it overlaps and clamp
   * it to the world. Returns { x, z, hit } — hit is true when anything was touched.
   * Entities call this after integrating their movement.
   */
  function collideCircle(x, z, r) {
    var hit = false;
    for (var i = 0; i < colliders.length; i += 1) {
      var c = colliders[i];
      if (x < c.minX - r || x > c.maxX + r || z < c.minZ - r || z > c.maxZ + r) continue;
      var pushLeft = x - (c.minX - r);
      var pushRight = (c.maxX + r) - x;
      var pushUp = z - (c.minZ - r);
      var pushDown = (c.maxZ + r) - z;
      var min = Math.min(pushLeft, pushRight, pushUp, pushDown);
      if (min === pushLeft) x = c.minX - r;
      else if (min === pushRight) x = c.maxX + r;
      else if (min === pushUp) z = c.minZ - r;
      else z = c.maxZ + r;
      hit = true;
    }
    if (x < r) { x = r; hit = true; }
    if (z < r) { z = r; hit = true; }
    if (x > W.width - r) { x = W.width - r; hit = true; }
    if (z > W.depth - r) { z = W.depth - r; hit = true; }
    return { x: x, z: z, hit: hit };
  }

  /**
   * Line of sight on the ground plane: samples every ~4 m and reports false when a
   * building taller than `minH` (default 3 m — fences and the café don't block a
   * view, buildings do) crosses the line.
   */
  function losClear(x1, z1, x2, z2, minH) {
    var h = minH == null ? 3 : minH;
    var dx = x2 - x1;
    var dz = z2 - z1;
    var dist = Math.sqrt(dx * dx + dz * dz);
    var steps = Math.max(1, Math.ceil(dist / 4));
    for (var s = 1; s < steps; s += 1) {
      var t = s / steps;
      var x = x1 + dx * t;
      var z = z1 + dz * t;
      for (var i = 0; i < colliders.length; i += 1) {
        var c = colliders[i];
        if (c.h > h && x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ) return false;
      }
    }
    return true;
  }

  CCH.world = {
    colliders: colliders,
    surfaceAt: surfaceAt,
    onRoad: onRoad,
    isBlocked: isBlocked,
    collideCircle: collideCircle,
    losClear: losClear,
    clamp: function (x, z, pad) {
      var p = pad || 0;
      return {
        x: Math.min(W.width - p, Math.max(p, x)),
        z: Math.min(W.depth - p, Math.max(p, z)),
      };
    },
  };
})();

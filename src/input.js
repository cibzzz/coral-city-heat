// Coral City Heat — input. Plain script; attaches CCH.input.
// Keyboard state with edge detection, movement axes, mouse buttons, pointer
// lock for mouse aim. Edge queries consume the press, so a tap registers once
// no matter how many systems ask. Losing pointer lock (the browser eats Esc)
// is surfaced as a pause press, since the Esc keydown itself may never arrive.
(function () {
  'use strict';
  var CCH = (window.CCH = window.CCH || {});

  var down = {};              // code -> true while held
  var edges = {};             // code -> true until consumed by pressed()
  var mouse = { x: 0, y: 0, dx: 0, dy: 0, left: false, right: false };
  var pointerLocked = false;
  var lockLostAt = 0;         // timestamp of an unexpected lock loss
  var wasLocked = false;

  function unlockAudio() {
    try { if (CCH.sound) CCH.sound.unlock(); } catch (e) {}
  }
  function onKeyDown(e) {
    if (e.repeat) return;
    down[e.code] = true;
    edges[e.code] = true;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].indexOf(e.code) >= 0) e.preventDefault();
    unlockAudio();
  }
  function onKeyUp(e) { down[e.code] = false; }
  function onBlur() { down = {}; mouse.left = false; mouse.right = false; }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  window.addEventListener('mousemove', function (e) {
    if (pointerLocked) {
      mouse.dx += e.movementX || 0;
      mouse.dy += e.movementY || 0;
    }
    mouse.x = e.clientX; mouse.y = e.clientY;
  });
  window.addEventListener('mousedown', function (e) {
    unlockAudio();
    if (e.button === 0) mouse.left = true;
    if (e.button === 2) mouse.right = true;
  });
  window.addEventListener('mouseup', function (e) {
    if (e.button === 0) mouse.left = false;
    if (e.button === 2) mouse.right = false;
  });
  window.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  document.addEventListener('pointerlockchange', function () {
    pointerLocked = document.pointerLockElement != null;
    if (wasLocked && !pointerLocked) lockLostAt = performance.now();
    wasLocked = pointerLocked;
  });

  function isDown(code) { return !!down[code]; }
  function pressed(code) {
    if (edges[code]) { edges[code] = false; return true; }
    return false;
  }

  // Movement axes from WASD or arrows: x = strafe right, z = forward.
  function axisX() {
    return (isDown('KeyD') || isDown('ArrowRight') ? 1 : 0) - (isDown('KeyA') || isDown('ArrowLeft') ? 1 : 0);
  }
  function axisZ() {
    return (isDown('KeyW') || isDown('ArrowUp') ? 1 : 0) - (isDown('KeyS') || isDown('ArrowDown') ? 1 : 0);
  }

  function pausePressed() {
    if (pressed('Escape') || pressed('KeyP')) return true;
    // Esc while pointer-locked exits the lock instead of reaching keydown:
    // treat a fresh lock loss as the pause press.
    if (lockLostAt && performance.now() - lockLostAt < 250) { lockLostAt = 0; return true; }
    return false;
  }

  function requestLock(el) {
    try {
      var target = el || document.body;
      if (target && target.requestPointerLock) target.requestPointerLock();
    } catch (e) {}
  }

  // Look deltas accumulate between frames; the glue reads and drains them.
  function takeLook() {
    var d = { dx: mouse.dx, dy: mouse.dy };
    mouse.dx = 0; mouse.dy = 0;
    return d;
  }

  CCH.input = {
    down: isDown,
    pressed: pressed,
    axisX: axisX,
    axisZ: axisZ,
    get sprint() { return isDown('ShiftLeft') || isDown('ShiftRight'); },
    get firing() { return mouse.left; },
    get aiming() { return mouse.right; },
    mouse: mouse,
    get pointerLocked() { return pointerLocked; },
    // Aim angle in world space (radians, atan2(x,z) convention). The glue /
    // renderer sets this from the camera each frame; combat reads it.
    aimAngle: 0,
    interactPressed: function () { return pressed('KeyE'); },
    jobPressed: function () { return pressed('KeyJ'); },
    reloadPressed: function () { return pressed('KeyR'); },
    pausePressed: pausePressed,
    requestLock: requestLock,
    takeLook: takeLook
  };
})();

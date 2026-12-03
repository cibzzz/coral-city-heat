// Coral City Heat — boot. Classic script, loaded last: build the renderer,
// reconcile and initialise every system, load the saved game (unless a
// screenshot is being staged), then start the one requestAnimationFrame loop
// in game.js. ?shot=chase|foot|mission|night stages a deterministic scene
// instead of the title screen, for the entry's screenshots.
'use strict';

(function () {
  var params = new URLSearchParams(window.location.search);
  var shot = params.get('shot');

  var container = document.getElementById('game-container');
  CCH.render.init(container);
  CCH.game.init();
  CCH.traffic.init();
  CCH.peds.init();
  CCH.hud.init();

  if (shot) {
    CCH.game.beginShot(shot);
  } else {
    CCH.save.load(); // restores cash, vitals, position, clock, mission progress
  }

  // Enter starts from the title; a click asks for pointer lock so the mouse
  // can aim, and also starts the game from the title.
  window.addEventListener('keydown', function (e) {
    if (e.code === 'Enter' && CCH.game.getState() === 'title') CCH.game.startPlay();
  });
  if (CCH.render.renderer && CCH.render.renderer.domElement) {
    CCH.render.renderer.domElement.addEventListener('mousedown', function () {
      if (CCH.game.getState() === 'title') CCH.game.startPlay();
      else if (CCH.game.getState() === 'play') CCH.input.requestLock(CCH.render.renderer.domElement);
    });
  }

  requestAnimationFrame(CCH.game.frame);
})();

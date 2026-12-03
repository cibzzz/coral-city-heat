// Coral City Heat — synthesized sound. Plain script; attaches CCH.sound.
// Everything is WebAudio oscillators and filtered noise: no audio assets.
// The context stays locked until the first user gesture calls unlock().
// Engine and siren are continuous voices steered per-frame; the rest are
// one-shot effects fired by name through sfx().
(function () {
  'use strict';
  var CCH = (window.CCH = window.CCH || {});

  var ctx = null, master = null;
  var engineOsc = null, engineSub = null, engineGain = null, engineFilter = null;
  var sirenOsc = null, sirenLfo = null, sirenGain = null;
  var padNodes = null, padTimer = null;

  function ensure() {
    if (ctx) return true;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
      return true;
    } catch (e) { return false; }
  }

  function unlock() {
    if (!ensure()) return;
    try { if (ctx.state === 'suspended') ctx.resume(); } catch (e) {}
  }

  function noiseBuffer(seconds) {
    var len = Math.floor(ctx.sampleRate * seconds);
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  function burst(dur, filterFreq, gainVal, type) {
    if (!ensure()) return;
    var t = ctx.currentTime;
    var src = ctx.createBufferSource();
    src.buffer = noiseBuffer(dur);
    var f = ctx.createBiquadFilter();
    f.type = type || 'lowpass'; f.frequency.value = filterFreq;
    var g = ctx.createGain();
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t); src.stop(t + dur);
  }

  function blip(freq, t0, dur, gainVal, type) {
    var o = ctx.createOscillator();
    o.type = type || 'sine';
    o.frequency.value = freq;
    var g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gainVal, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g); g.connect(master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  var SFX = {
    gunshot: function () { burst(0.14, 3200, 0.5, 'lowpass'); burst(0.05, 6000, 0.3, 'highpass'); },
    click: function () { if (ensure()) blip(1400, ctx.currentTime, 0.05, 0.12, 'square'); },
    reload: function () {
      if (!ensure()) return;
      blip(300, ctx.currentTime, 0.05, 0.15, 'square');
      blip(520, ctx.currentTime + 0.14, 0.05, 0.15, 'square');
    },
    crash: function () { burst(0.35, 500, 0.6); if (ensure()) blip(70, ctx.currentTime, 0.3, 0.4, 'sine'); },
    cash: function () {
      if (!ensure()) return;
      var t = ctx.currentTime;
      blip(1318, t, 0.12, 0.18); blip(1760, t + 0.09, 0.2, 0.18);
    },
    sting: function () {
      if (!ensure()) return;
      var t = ctx.currentTime;
      [110, 130.8, 164.8].forEach(function (f) { blip(f, t, 0.7, 0.16, 'sawtooth'); });
      burst(0.4, 900, 0.12);
    },
    pickup: function () { if (ensure()) blip(880, ctx.currentTime, 0.12, 0.15, 'triangle'); },
    door: function () { burst(0.08, 1200, 0.15); }
  };

  function sfx(name) {
    if (!ctx) return;               // silent until unlocked; effects never force-create
    try { if (SFX[name]) SFX[name](); } catch (e) {}
  }

  // --- Continuous voices ---
  function setEngine(on, rpm01) {
    if (!ensure()) return;
    try {
      if (on && !engineOsc) {
        engineOsc = ctx.createOscillator(); engineOsc.type = 'sawtooth';
        engineSub = ctx.createOscillator(); engineSub.type = 'square';
        engineFilter = ctx.createBiquadFilter(); engineFilter.type = 'lowpass'; engineFilter.frequency.value = 700;
        engineGain = ctx.createGain(); engineGain.gain.value = 0;
        engineOsc.connect(engineFilter); engineSub.connect(engineFilter);
        engineFilter.connect(engineGain); engineGain.connect(master);
        engineOsc.start(); engineSub.start();
      }
      if (!engineOsc) return;
      var t = ctx.currentTime;
      if (on) {
        var f = 55 + (rpm01 || 0) * 165;
        engineOsc.frequency.setTargetAtTime(f, t, 0.08);
        engineSub.frequency.setTargetAtTime(f / 2, t, 0.08);
        engineFilter.frequency.setTargetAtTime(500 + (rpm01 || 0) * 1600, t, 0.1);
        engineGain.gain.setTargetAtTime(0.07 + (rpm01 || 0) * 0.08, t, 0.1);
      } else {
        engineGain.gain.setTargetAtTime(0, t, 0.1);
      }
    } catch (e) {}
  }

  function setSiren(on, level) {
    if (!ensure()) return;
    try {
      if (on && !sirenOsc) {
        sirenOsc = ctx.createOscillator(); sirenOsc.type = 'triangle'; sirenOsc.frequency.value = 750;
        sirenLfo = ctx.createOscillator(); sirenLfo.type = 'square'; sirenLfo.frequency.value = 0.55;
        var lfoGain = ctx.createGain(); lfoGain.gain.value = 130;
        sirenLfo.connect(lfoGain); lfoGain.connect(sirenOsc.frequency);
        sirenGain = ctx.createGain(); sirenGain.gain.value = 0;
        sirenOsc.connect(sirenGain); sirenGain.connect(master);
        sirenOsc.start(); sirenLfo.start();
      }
      if (sirenGain) sirenGain.gain.setTargetAtTime(on ? (level || 0.2) * 0.14 : 0, ctx.currentTime, 0.15);
    } catch (e) {}
  }

  // Ambient pad: a slow Am–F wash, re-triggered on a timer while enabled.
  var PAD_CHORDS = [[110, 164.8, 261.6], [87.3, 130.8, 220], [98, 146.8, 246.9], [110, 164.8, 261.6]];
  var padStep = 0;
  function padHit() {
    if (!ctx || !padNodes) return;
    var t = ctx.currentTime;
    PAD_CHORDS[padStep % PAD_CHORDS.length].forEach(function (f) { blip(f, t, 3.6, 0.035, 'triangle'); });
    padStep++;
  }
  function startPad() {
    if (!ensure() || padNodes) return;
    padNodes = { on: true };
    padHit();
    padTimer = setInterval(padHit, 3400);
  }
  function stopPad() {
    if (padTimer) clearInterval(padTimer);
    padTimer = null; padNodes = null;
  }

  CCH.sound = {
    unlock: unlock,
    sfx: sfx,
    setEngine: setEngine,
    setSiren: setSiren,
    startPad: startPad,
    stopPad: stopPad,
    get ready() { return !!ctx; }
  };
})();

/* Procedural, self-contained Web Audio effects for a classic script tag. */
(function () {
  'use strict';

  let context = null;
  let master = null;
  let noiseBuffer = null;
  let reverbIn = null;      // 공간 울림(리버브 + 메아리)으로 보내는 입구
  let wetGain = null, echoGain = null;
  let space = 'open';
  let muted = false;
  let volume = 0.5;
  const active = Object.create(null);
  const lastStart = Object.create(null);
  const MAX_VOICES = 6;
  const MIN_GAP_MS = 25;
  const silentHandle = { stop: function () {}, setProgress: function () {}, set: function () {} };
  const SPACES = { open: [0.8, 0.2], cave: [1.5, 0.34] };   // [리버브, 메아리] 세기
  // 총성은 실제 총기 녹음을 쓴다 (js/gunsamples.js). [세기, 울림으로 보내는 양, 동시에 울리는 발 수]
  const GUN_MIX = { pistol: [0.8, 0.14, 3], rifle: [0.84, 0.16, 4], mg: [0.72, 0.10, 4], sniper: [1.0, 0.26, 2], shotgun: [1.0, 0.2, 2] };
  const gunBuffers = Object.create(null);    // 이름 → [{ buffer, offset }]
  const gunVoices = Object.create(null);     // 이름 → 지금 울리고 있는 발 (오래된 것부터)
  const gunLast = Object.create(null);

  const oneShots = new Set([
    'explosion', 'explosion_small', 'bazooka', 'mlrs', 'throw', 'shotgun',
    'bounce', 'dynamite_place', 'rope_shoot', 'rope_attach', 'rope_release',
    'jump', 'land', 'hurt', 'enemy_hurt', 'death', 'splash', 'pickup',
    'powerup', 'radio', 'airstrike_incoming', 'bomb_whistle', 'alert',
    'click', 'empty', 'checkpoint', 'victory', 'gameover', 'heal',
    'pistol', 'rifle', 'mg', 'sniper', 'homing', 'lockon', 'ricochet', 'gust', 'crumble'
  ]);
  const loops = new Set(['fuse', 'plane', 'charge']);

  function clamp(value, low, high, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(high, Math.max(low, number)) : fallback;
  }

  let held = false;
  function syncMaster() {
    if (context && master) {
      master.gain.setTargetAtTime(muted || held ? 0 : volume, context.currentTime, 0.01);
    }
  }

  function init() {
    if (context) {
      if (context.state === 'suspended' && context.resume) {
        try { context.resume().catch(function () {}); } catch (_) { /* unavailable */ }
      }
      return;
    }
    const AudioContextType = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextType) return;
    try {
      const audio = new AudioContextType();
      const output = audio.createGain();
      const limiter = audio.createDynamicsCompressor();
      output.gain.value = muted ? 0 : volume;
      limiter.threshold.value = -16;
      limiter.knee.value = 12;
      limiter.ratio.value = 8;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.18;
      output.connect(limiter);
      limiter.connect(audio.destination);

      // One second of noise is enough for all effects because sources loop it.
      const buffer = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      // 공간 울림: 직접 만든 임펄스(점점 어두워지며 사그라드는 잡음) + 먼 곳에서 한 번 되돌아오는 메아리.
      // 총성 · 폭발의 '꼬리'는 대부분 여기서 나온다 (짧고 마른 소리만으로는 총소리처럼 들리지 않는다)
      const send = audio.createGain();
      if (audio.createConvolver) {
        const rate = audio.sampleRate, len = Math.floor(rate * 1.7);
        const impulse = audio.createBuffer(2, len, rate);
        for (let ch = 0; ch < 2; ch++) {
          const d = impulse.getChannelData(ch);
          let lp = 0;
          for (let i = 0; i < len; i++) {
            const t = i / len;
            lp += ((Math.random() * 2 - 1) - lp) * (0.78 - 0.56 * Math.min(1, t * 2.4));
            d[i] = lp * Math.pow(1 - t, 2.6) * Math.min(1, i / (rate * 0.01));
          }
        }
        const conv = audio.createConvolver(), tone = audio.createBiquadFilter(), thin = audio.createBiquadFilter(), wet = audio.createGain();
        const delay = audio.createDelay(0.5), echoTone = audio.createBiquadFilter(), echo = audio.createGain();
        conv.buffer = impulse;
        tone.type = 'lowpass'; tone.frequency.value = 4200;
        thin.type = 'highpass'; thin.frequency.value = 230;      // 울림이 웅웅거리지 않게 저음은 덜어 낸다
        delay.delayTime.value = 0.21;
        echoTone.type = 'lowpass'; echoTone.frequency.value = 1500;
        wet.gain.value = SPACES[space][0]; echo.gain.value = SPACES[space][1];
        send.connect(conv); conv.connect(thin); thin.connect(tone); tone.connect(wet); wet.connect(output);
        send.connect(delay); delay.connect(echoTone); echoTone.connect(echo); echo.connect(output); echo.connect(conv);
        wetGain = wet; echoGain = echo;
      }
      context = audio;
      master = output;
      noiseBuffer = buffer;
      reverbIn = send;
      loadGunSamples(audio);
      if (audio.state === 'suspended' && audio.resume) {
        try { audio.resume().catch(function () {}); } catch (_) { /* unavailable */ }
      }
    } catch (_) {
      context = null;
      master = null;
      noiseBuffer = null;
      reverbIn = null;
    }
  }

  // 녹음을 풀어 둔다. 다 풀리기 전이나 풀지 못한 총은 합성음이 대신 난다
  function loadGunSamples(audio) {
    const all = window.GUN_SAMPLES;
    if (!all || !audio.decodeAudioData || typeof atob !== 'function') return;
    Object.keys(all).forEach(function (name) {
      if (!GUN_MIX[name]) return;
      all[name].forEach(function (text) {
        try {
          const bin = atob(text), bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const done = function (buffer) {
            // MP3 앞머리의 빈 구간을 건너뛰어, 쏘는 순간 바로 소리가 나게 한다
            const data = buffer.getChannelData(0);
            let first = 0;
            while (first < data.length && Math.abs(data[first]) < 0.02) first++;
            if (first >= data.length) return;
            (gunBuffers[name] || (gunBuffers[name] = [])).push({ buffer: buffer, offset: Math.max(0, first / buffer.sampleRate - 0.0015) });
          };
          const pending = audio.decodeAudioData(bytes.buffer, done, function () {});
          if (pending && pending.catch) pending.catch(function () {});
        } catch (_) { /* 이 녹음은 건너뛴다 */ }
      });
    });
  }

  function options(opts) {
    opts = opts || {};
    return {
      vol: clamp(opts.vol, 0, 1, 1),
      pan: clamp(opts.pan, -1, 1, 0),
      pitch: clamp(opts.pitch, 0.25, 4, 1),
      size: clamp(opts.size, 0, 2, 1)
    };
  }

  function voice(name, opts) {
    if (!context || !master || !noiseBuffer) return null;
    const nowMs = Date.now();
    if ((active[name] || 0) >= MAX_VOICES || nowMs - (lastStart[name] || -Infinity) < MIN_GAP_MS) return null;

    const bus = context.createGain();
    const pan = context.createStereoPanner ? context.createStereoPanner() : null;
    bus.gain.value = opts.vol;
    if (pan) {
      pan.pan.value = opts.pan;
      bus.connect(pan);
      pan.connect(master);
    } else {
      bus.connect(master);
    }
    active[name] = (active[name] || 0) + 1;
    lastStart[name] = nowMs;
    const v = {
      bus: bus, pan: pan, now: context.currentTime, speed: opts.pitch,
      sources: [], remaining: 0, finished: false
    };
    // 이 소리를 공간 울림으로 얼마나 보낼지 (0 = 마른 소리)
    v.reverb = function (amount) {
      if (!reverbIn || v.send || !(amount > 0)) return;
      v.send = context.createGain();
      v.send.gain.value = amount;
      (pan || bus).connect(v.send);
      v.send.connect(reverbIn);
    };
    v.cleanup = function () {
      if (v.finished) return;
      v.finished = true;
      bus.disconnect();
      if (pan) pan.disconnect();
      if (v.send) v.send.disconnect();
      active[name] = Math.max(0, (active[name] || 1) - 1);
    };
    v.track = function (source, nodes, delay, duration) {
      v.remaining++;
      v.sources.push(source);
      source.onended = function () {
        source.disconnect();
        nodes.forEach(function (node) { node.disconnect(); });
        if (--v.remaining === 0) v.cleanup();
      };
      source.start(v.now + delay / v.speed);
      if (duration != null) source.stop(v.now + (delay + duration) / v.speed);
    };
    v.abort = function () {
      v.sources.forEach(function (source) { try { source.stop(); } catch (_) { /* already stopped */ } });
      v.cleanup();
    };
    return v;
  }

  // Each tone/noise source owns its envelope; onended disconnects its whole chain.
  function tone(v, frequency, endFrequency, duration, gain, wave, delay, attack) {
    delay = delay || 0;
    attack = attack || 0.004;
    const start = v.now + delay / v.speed;
    const end = start + duration / v.speed;
    const osc = context.createOscillator();
    const envelope = context.createGain();
    osc.type = wave || 'sine';
    osc.frequency.setValueAtTime(Math.max(1, frequency * v.speed), start);
    if (endFrequency != null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(1, endFrequency * v.speed), end);
    }
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.linearRampToValueAtTime(Math.max(0.0001, gain), Math.min(end, start + attack / v.speed));
    envelope.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(envelope);
    envelope.connect(v.bus);
    v.track(osc, [envelope], delay, duration);
    return osc;
  }

  function noise(v, duration, gain, filterType, cutoff, delay, attack, endCutoff) {
    delay = delay || 0;
    attack = attack || 0.003;
    const start = v.now + delay / v.speed;
    const end = start + duration / v.speed;
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const envelope = context.createGain();
    source.buffer = noiseBuffer;
    source.loop = true;
    source.playbackRate.value = v.speed;
    filter.type = filterType || 'lowpass';
    filter.frequency.setValueAtTime(cutoff || 1800, start);
    if (endCutoff) filter.frequency.exponentialRampToValueAtTime(endCutoff, end);
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.linearRampToValueAtTime(Math.max(0.0001, gain), Math.min(end, start + attack / v.speed));
    envelope.gain.exponentialRampToValueAtTime(0.0001, end);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(v.bus);
    v.track(source, [filter, envelope], delay, duration);
  }

  function notes(v, pitches, step, length, gain, wave) {
    pitches.forEach(function (pitch, index) {
      tone(v, pitch, pitch, length, gain, wave || 'square', index * step, 0.006);
    });
  }

  function explosion(v, size) {
    const scale = 0.65 + size * 0.55;
    v.bus.gain.value *= Math.min(1.6, scale);
    noise(v, 0.014, 0.85, 'highpass', 1600, 0, 0.0005);                                   // 충격파
    noise(v, 0.40 * scale, 0.78, 'lowpass', 3200 / scale, 0, 0.002, 170 / scale);       // 몸통
    noise(v, 0.14 * scale, 0.26, 'highpass', 2400, 0, 0.001);
    noise(v, 0.95 * scale, 0.24, 'lowpass', 620 / scale, 0.03, 0.03, 110);              // 길게 깔리는 우르릉
    tone(v, 125 / scale, 30 / scale, 0.42 * scale, 0.72, 'sine', 0, 0.002);             // 저음 쿵
    tone(v, 58 / scale, 27 / scale, 0.62 * scale, 0.30, 'triangle', 0.02, 0.01);
    for (let i = 0; i < 3; i++) {                                                         // 흩어지는 파편
      noise(v, 0.05, 0.07, 'bandpass', 1500 + Math.random() * 2600, 0.14 + Math.random() * 0.38 * scale, 0.002);
    }
    v.reverb(0.55);
  }

  // 총성 = 파열음(아주 짧은 고음) + 몸통(빠르게 어두워지는 잡음) + 중역의 '탕' + 저음 쿵 + 짧은 꼬리.
  // 긴 꼬리는 공간 울림이 만들어 준다 (연사해도 목소리 수가 모자라지 않게 한 발은 짧게 끝낸다)
  function gunshot(v, o) {
    v.speed *= 0.96 + Math.random() * 0.08;              // 한 발마다 조금씩 다르게
    noise(v, o.crackDur || 0.008, o.crack, 'highpass', o.crackHz || 3000, 0, 0.0005);
    noise(v, o.body[0], o.body[1], 'lowpass', o.body[2], 0, 0.001, o.body[3]);
    noise(v, o.bark[0], o.bark[1], 'bandpass', o.bark[2], 0, 0.001);
    tone(v, o.thump[0], o.thump[1], o.thump[2], o.thump[3], 'sine', 0, 0.001);
    noise(v, o.tail[0], o.tail[1], 'lowpass', o.tail[2], 0.012, 0.01, o.tail[3]);
    v.reverb(o.send);
  }
  // 실제 녹음 한 발. 같은 녹음이 연달아 나오지 않게 고르고, 발마다 높이를 아주 조금 바꾼다.
  // 풀어 둔 녹음이 없으면 false (합성음으로 대신한다)
  function sampleShot(v, name) {
    const takes = gunBuffers[name];
    if (!takes || !takes.length) return false;
    let pick = Math.floor(Math.random() * takes.length);
    if (takes.length > 1 && pick === gunLast[name]) pick = (pick + 1) % takes.length;
    gunLast[name] = pick;
    const take = takes[pick], mix = GUN_MIX[name];
    const source = context.createBufferSource();
    const level = context.createGain();
    source.buffer = take.buffer;
    source.playbackRate.value = v.speed * (0.97 + Math.random() * 0.06);
    level.gain.value = mix[0];
    source.connect(level);
    level.connect(v.bus);
    v.remaining++;
    v.sources.push(source);
    const list = gunVoices[name] || (gunVoices[name] = []);
    list.push(v);
    source.onended = function () {
      source.disconnect();
      level.disconnect();
      const at = list.indexOf(v);
      if (at >= 0) list.splice(at, 1);
      if (--v.remaining === 0) v.cleanup();
    };
    source.start(v.now, take.offset);
    v.reverb(mix[1]);
    return true;
  }
  // 연사할 때 꼬리가 끝없이 쌓이지 않게, 가장 오래된 발부터 짧게 줄여 끈다
  function trimGun(name) {
    const list = gunVoices[name], mix = GUN_MIX[name];
    if (!list || !mix) return;
    while (list.length >= mix[2]) {
      const old = list.shift(), now = context.currentTime;
      old.bus.gain.cancelScheduledValues(now);
      old.bus.gain.setValueAtTime(old.bus.gain.value, now);
      old.bus.gain.linearRampToValueAtTime(0, now + 0.07);
      old.sources.forEach(function (source) { try { source.stop(now + 0.075); } catch (_) { /* already stopped */ } });
    }
  }

  // 노리쇠 · 펌프 같은 쇠붙이 소리
  function clack(v, delay, gain, hz) {
    noise(v, 0.028, gain, 'bandpass', hz, delay, 0.001);
    tone(v, hz * 0.9, hz * 0.45, 0.02, gain * 0.35, 'square', delay, 0.001);
  }

  function buildShot(name, v, opts) {
    switch (name) {
      case 'explosion': explosion(v, opts.size); break;
      case 'explosion_small': explosion(v, 0.35); break;
      case 'bazooka':       // 발사관: 퉁 하는 저음 + 뒤로 뿜는 바람
        noise(v, 0.012, 0.45, 'highpass', 1500, 0, 0.0005);
        noise(v, 0.42, 0.46, 'bandpass', 1500, 0, 0.015, 280);
        noise(v, 0.20, 0.34, 'lowpass', 900, 0, 0.004, 200);
        tone(v, 170, 46, 0.22, 0.58, 'sine', 0, 0.002);
        v.reverb(0.35); break;
      case 'mlrs':
        noise(v, 0.22, 0.34, 'bandpass', 2300, 0, 0.006, 500);
        noise(v, 0.09, 0.22, 'lowpass', 1000, 0, 0.003, 260);
        tone(v, 240, 80, 0.12, 0.34, 'sine', 0, 0.002);
        v.reverb(0.25); break;
      case 'throw':
        noise(v, 0.13, 0.14, 'bandpass', 2500, 0, 0.012, 900);
        tone(v, 350, 180, 0.12, 0.13, 'sine'); break;
      case 'pistol':        // 짧고 날카로운 '탕'
        if (sampleShot(v, 'pistol')) break;
        gunshot(v, { crack: 0.9, crackHz: 2600, body: [0.11, 0.72, 5600, 800], bark: [0.08, 0.80, 1150],
          thump: [190, 62, 0.075, 0.32], tail: [0.26, 0.10, 1800, 420], send: 0.35 });
        clack(v, 0.085, 0.05, 3400); break;
      case 'rifle':         // 더 크고 묵직한 '타앙'
        if (sampleShot(v, 'rifle')) break;
        gunshot(v, { crack: 1.0, crackHz: 3400, body: [0.15, 0.80, 7200, 620], bark: [0.11, 0.85, 760],
          thump: [150, 46, 0.10, 0.42], tail: [0.30, 0.13, 1400, 320], send: 0.5 }); break;
      case 'mg':            // 연사: 한 발은 짧고 단단하게
        if (sampleShot(v, 'mg')) break;
        gunshot(v, { crack: 0.85, crackHz: 2800, body: [0.085, 0.72, 5200, 700], bark: [0.07, 0.80, 900],
          thump: [128, 50, 0.07, 0.40], tail: [0.2, 0.08, 1300, 360], send: 0.3 }); break;
      case 'sniper':        // 대구경: 귀를 때리는 파열음 + 길게 구르는 울림 + 노리쇠
        if (sampleShot(v, 'sniper')) break;
        gunshot(v, { crack: 1.0, crackHz: 2000, crackDur: 0.012, body: [0.34, 0.92, 9000, 380], bark: [0.2, 0.85, 560],
          thump: [108, 32, 0.28, 0.58], tail: [1.15, 0.2, 1000, 180], send: 0.85 });
        clack(v, 0.5, 0.07, 2600); clack(v, 0.68, 0.06, 3200); break;
      case 'homing':
        noise(v, 0.32, 0.40, 'bandpass', 2200, 0, 0.01, 500);
        tone(v, 300, 900, 0.22, 0.20, 'sawtooth'); break;
      case 'lockon': notes(v, [1320, 1760], 0.05, 0.06, 0.12, 'square'); break;
      case 'ricochet':      // 튕겨 나가며 멀어지는 '피융'
        tone(v, 3400 + Math.random() * 900, 1100, 0.2, 0.07, 'sine', 0, 0.002);
        noise(v, 0.03, 0.10, 'highpass', 4500, 0, 0.0005);
        v.reverb(0.3); break;
      case 'shotgun':       // 넓게 퍼지는 '쾅' + 펌프
        if (sampleShot(v, 'shotgun')) break;
        gunshot(v, { crack: 0.8, crackHz: 2200, crackDur: 0.012, body: [0.28, 0.92, 5200, 330], bark: [0.2, 0.9, 480],
          thump: [122, 38, 0.2, 0.52], tail: [0.7, 0.16, 1100, 220], send: 0.6 });
        clack(v, 0.36, 0.09, 1700); clack(v, 0.5, 0.08, 1250); break;
      case 'bounce':
        tone(v, 610, 220, 0.09, 0.22, 'triangle');
        noise(v, 0.035, 0.10, 'highpass', 2600); break;
      case 'dynamite_place':
        tone(v, 280, 140, 0.10, 0.27, 'square');
        noise(v, 0.045, 0.13, 'lowpass', 1200); break;
      case 'rope_shoot':
        noise(v, 0.16, 0.20, 'bandpass', 3200, 0, 0.004, 1100);
        tone(v, 850, 240, 0.14, 0.27, 'sawtooth'); break;
      case 'rope_attach':
        tone(v, 1100, 730, 0.09, 0.27, 'square');
        tone(v, 1660, 1150, 0.07, 0.12, 'sine'); break;
      case 'rope_release': tone(v, 420, 150, 0.12, 0.18, 'triangle'); break;
      case 'jump': tone(v, 250, 620, 0.16, 0.24, 'square'); break;
      case 'land':
        noise(v, 0.09, 0.23, 'lowpass', 900);
        tone(v, 115, 65, 0.11, 0.20, 'sine'); break;
      case 'crumble': {     // 소품이 부러져 무너진다: 나무 꺾이는 '딱' + 우수수 쏟아지는 잔해
        const k = opts.size || 0.5;
        noise(v, 0.03, 0.22, 'bandpass', 1900 - 700 * k, 0, 0.001);
        tone(v, 300 - 110 * k, 90, 0.07, 0.16, 'square');
        noise(v, 0.16 + 0.2 * k, 0.12 + 0.1 * k, 'lowpass', 1500 - 500 * k, 0.03, 0.01, 500);
        break;
      }
      case 'hurt':
      case 'enemy_hurt': {
        const f = name === 'hurt' ? 570 : 440;
        tone(v, f, f * 1.27, 0.11, 0.24, 'square');
        tone(v, f * 1.27, f * 0.70, 0.19, 0.25, 'square', 0.10); break;
      }
      case 'death':
        tone(v, 490, 170, 0.56, 0.31, 'sawtooth');
        noise(v, 0.23, 0.12, 'lowpass', 1000, 0.26); break;
      case 'splash':
        noise(v, 0.37, 0.42, 'bandpass', 950, 0, 0.004, 220);
        tone(v, 300, 85, 0.25, 0.15, 'sine'); break;
      case 'pickup': notes(v, [590, 790], 0.08, 0.13, 0.20); break;
      case 'powerup': notes(v, [392, 523, 659, 784, 1047], 0.09, 0.18, 0.19); break;
      case 'radio':
        noise(v, 0.18, 0.20, 'bandpass', 3000);
        tone(v, 930, 930, 0.11, 0.20, 'square', 0.17); break;
      case 'airstrike_incoming':
        tone(v, 530, 790, 0.23, 0.18, 'sawtooth');
        tone(v, 790, 490, 0.25, 0.18, 'sawtooth', 0.23); break;
      case 'bomb_whistle':
        tone(v, 1400, 130, 0.80, 0.27, 'sine', 0, 0.03);
        noise(v, 0.75, 0.055, 'bandpass', 2500, 0, 0.08, 500); break;
      case 'alert': notes(v, [660, 880], 0.13, 0.16, 0.21, 'square'); break;
      case 'gust':     // 눈보라 돌풍: 휘몰아치는 바람 소리
        noise(v, 1.6, 0.30, 'bandpass', 420, 0, 0.5, 1500);
        noise(v, 1.1, 0.14, 'highpass', 2600, 0.5, 0.4);
        tone(v, 300, 520, 1.3, 0.05, 'sine', 0.1, 0.4); break;
      case 'click':
        tone(v, 1100, 650, 0.035, 0.14, 'square');
        noise(v, 0.025, 0.075, 'highpass', 4200); break;
      case 'empty': notes(v, [250, 190], 0.08, 0.07, 0.14, 'square'); break;
      case 'checkpoint': notes(v, [523, 659, 784], 0.13, 0.22, 0.18); break;
      case 'victory':
        notes(v, [523, 659, 784, 1047, 784, 1047], 0.20, 0.28, 0.19);
        tone(v, 1047, 1047, 0.45, 0.23, 'triangle', 1.03); break;
      case 'gameover':
        notes(v, [523, 440, 349, 262], 0.29, 0.38, 0.18, 'triangle');
        tone(v, 262, 196, 0.45, 0.22, 'sawtooth', 1.03); break;
      case 'heal':
        notes(v, [523, 659, 784, 1047], 0.09, 0.17, 0.15, 'sine');
        noise(v, 0.31, 0.045, 'highpass', 4000); break;
    }
  }

  function play(name, opts) {
    if (!oneShots.has(name) || !context) return;
    let v;
    try {
      const settings = options(opts);
      if (gunVoices[name]) trimGun(name);
      v = voice(name, settings);
      if (v) buildShot(name, v, settings);
    } catch (_) { if (v) v.abort(); }
  }

  // Continuous sources use the same voice accounting and end only on stop().
  function loopSource(v, kind, frequency, gain, filterFrequency, filterType) {
    const source = kind === 'noise' ? context.createBufferSource() : context.createOscillator();
    const filter = filterFrequency ? context.createBiquadFilter() : null;
    const level = context.createGain();
    if (kind === 'noise') {
      source.buffer = noiseBuffer;
      source.loop = true;
    } else {
      source.type = kind;
      source.frequency.value = frequency * v.speed;
    }
    level.gain.value = gain;
    if (filter) {
      filter.type = filterType || 'bandpass';
      filter.frequency.value = filterFrequency;
      source.connect(filter);
      filter.connect(level);
    } else source.connect(level);
    level.connect(v.bus);
    v.track(source, filter ? [filter, level] : [level], 0, null);
    return { source: source, level: level, f: frequency };
  }
  // 여러 음원의 크기를 같은 박자로 흔든다 (프로펠러 깃이 지나가는 떨림)
  function tremolo(v, parts, hz, depth) {
    const lfo = context.createOscillator(), nodes = [];
    lfo.type = 'sine'; lfo.frequency.value = hz * v.speed;
    parts.forEach(function (part) {
      const g = context.createGain();
      g.gain.value = part.level.gain.value * depth;
      lfo.connect(g); g.connect(part.level.gain);
      nodes.push(g);
    });
    v.track(lfo, nodes, 0, null);
  }

  function loop(name, opts) {
    if (!loops.has(name) || !context) return silentHandle;
    let v;
    try {
      const settings = options(opts);
      v = voice(name, settings);
      if (!v) return silentHandle;
      let control = null, pitched = [];
      if (name === 'fuse') {
        loopSource(v, 'noise', 0, 0.13, 4200);
        loopSource(v, 'triangle', 95, 0.035, 0);
      } else if (name === 'plane') {
        // 프로펠러기: 낮게 웅웅대는 엔진 두 대(살짝 어긋난 음) + 깃이 가르는 바람
        const e1 = loopSource(v, 'sawtooth', 62, 0.115, 520, 'lowpass');
        const e2 = loopSource(v, 'sawtooth', 64.5, 0.085, 520, 'lowpass');
        const e3 = loopSource(v, 'square', 124, 0.022, 900, 'lowpass');
        const air = loopSource(v, 'noise', 0, 0.07, 340);
        tremolo(v, [e1, e2, air], 23, 0.45);
        pitched = [e1, e2, e3];
      } else {
        control = loopSource(v, 'sawtooth', 180, 0.12, 0);
        loopSource(v, 'sine', 360, 0.055, 0);
      }
      let stopped = false;
      return {
        stop: function () {
          if (stopped) return;
          stopped = true;
          const now = context.currentTime;
          v.bus.gain.cancelScheduledValues(now);
          v.bus.gain.setValueAtTime(v.bus.gain.value, now);
          v.bus.gain.linearRampToValueAtTime(0, now + 0.05);
          v.sources.forEach(function (source) {
            try { source.stop(now + 0.055); } catch (_) { /* already stopped */ }
          });
        },
        // 날아가는 동안 위치에 맞춰 크기 · 좌우 · 음높이(도플러)를 바꾼다
        set: function (o) {
          if (stopped || !o) return;
          const now = context.currentTime;
          if (o.vol != null) v.bus.gain.setTargetAtTime(clamp(o.vol, 0, 1, 1), now, 0.06);
          if (o.pan != null && v.pan) v.pan.pan.setTargetAtTime(clamp(o.pan, -1, 1, 0), now, 0.06);
          if (o.pitch != null) {
            const k = clamp(o.pitch, 0.25, 4, 1);
            pitched.forEach(function (part) { part.source.frequency.setTargetAtTime(part.f * v.speed * k, now, 0.06); });
          }
        },
        setProgress: function (progress) {
          if (stopped || name !== 'charge' || !control) return;
          const p = clamp(progress, 0, 1, 0);
          const now = context.currentTime;
          control.source.frequency.setTargetAtTime((180 + 780 * p) * v.speed, now, 0.025);
          control.level.gain.setTargetAtTime(0.08 + 0.20 * p, now, 0.025);
        }
      };
    } catch (_) {
      if (v) v.abort();
      return silentHandle;
    }
  }

  const api = {
    init: init,
    play: play,
    loop: loop,
    setMuted: function (value) { muted = !!value; syncMaster(); },
    setHeld: function (value) { held = !!value; syncMaster(); },   // 일시정지 동안 루프음까지 조용히
    toggleMute: function () { muted = !muted; syncMaster(); return muted; },
    setVolume: function (value) { volume = clamp(value, 0, 1, volume); syncMaster(); },
    // 스테이지의 울림: 'open'(야외) · 'cave'(동굴 — 울림이 크고 길다)
    setSpace: function (name) {
      space = SPACES[name] ? name : 'open';
      if (context && wetGain) {
        wetGain.gain.setTargetAtTime(SPACES[space][0], context.currentTime, 0.05);
        echoGain.gain.setTargetAtTime(SPACES[space][1], context.currentTime, 0.05);
      }
    }
  };
  Object.defineProperty(api, 'muted', {
    get: function () { return muted; },
    set: function (value) { muted = !!value; syncMaster(); },
    enumerable: true
  });
  window.SFX = api;
})();

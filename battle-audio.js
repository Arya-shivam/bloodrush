import { players } from './arena.js';

// Patrol, contact, planted charge, final seconds. Keep the same pulse grid
// across transitions so taking a hit doesn't restart a musical phrase.
const tempo = [0, 68, 86, 106, 132];
const tau = 2 * Math.PI;
const pitch = midi => 440 * 2 ** ((midi - 69) / 12);
const decay = (t, rate) => Math.exp(-t * rate);
// Integrated falling pitch: the transient settles into a stable resonance.
const ring = (t, hz, bend, rate) => Math.sin(tau * (hz * t + bend * (1 - decay(t, rate))));

// Recorded clips, all CC0: The Free Firearm Sound Library (Jaszczak, Nelson,
// Heras, Nanney), wet impacts by independent.nu, impacts and punch by qubodup,
// squishes and shotgun handling from OpenGameArt, explosion by Kenney.
const names = ['rifle-a', 'rifle-b', 'smg-a', 'smg-b', 'shotgun-a', 'shotgun-b', 'sniper-a', 'sniper-b',
  'heavy-a', 'heavy-b', 'enemy-a', 'enemy-b', 'launcher', 'slash', 'flesh-a', 'flesh-b', 'flesh-c',
  'head-a', 'head-b', 'burst-a', 'burst-b', 'armor', 'tissue-a', 'tissue-b', 'thump', 'pump', 'latch', 'blast'];
export async function loadSounds() {
  return Promise.all(names.map(async name => {
    const response = await fetch(`sfx-${name}.ogg`);
    if (!response.ok) throw Error(`Cannot load sound ${name}`);
    return [name, await response.arrayBuffer()];
  }));
}

// Recording variants, level and extra low end for the listener holding it.
const enemyGun = [['enemy-a', 'enemy-b'], .62, 0];
const guns = [
  [['rifle-a', 'rifle-b'], 1.5, .55], [['smg-a', 'smg-b'], 1.25, .35], [['shotgun-a', 'shotgun-b'], 2.1, 1.1],
  [['sniper-a', 'sniper-b'], 2.1, 1.1], [['launcher'], 1.3, .8], [['slash'], .7, 0], [['heavy-a', 'heavy-b'], 1.1, .35]
];
const pick = list => list[Math.floor(Math.random() * list.length)];

export function createBattleAudio(ctx, sounds) {
  const clips = {};
  const decoded = Promise.all(sounds.map(async ([name, data]) => {
    // Decoding detaches its input; keep the original for a later context.
    clips[name] = await ctx.decodeAudioData(data.slice(0));
  }));
  function bus(destination, level = 1) {
    const node = ctx.createGain();
    node.gain.value = level;
    node.connect(destination);
    return node;
  }
  const output = bus(ctx.destination, .7);
  const master = ctx.createDynamicsCompressor();
  master.threshold.value = -8;
  master.knee.value = 6;
  master.ratio.value = 8;
  master.attack.value = .002;
  master.release.value = .12;
  master.connect(output);
  // Badly hurt, the world closes in: everything passes through this filter.
  const muffle = ctx.createBiquadFilter();
  muffle.frequency.value = 20000;
  muffle.connect(master);

  // Tissue swallows the top end of distant fire.
  function direction(out) {
    const filter = ctx.createBiquadFilter(), pan = ctx.createStereoPanner();
    filter.connect(pan).connect(out);
    return { filter, pan };
  }
  function spatial(out, position) {
    const node = ctx.createStereoPanner();
    node.pan.value = position;
    node.connect(out);
    return node;
  }

  // Retire the entire route, including lookahead notes and queued reloads.
  // A quick resume gets a fresh route, never the tail of an old sound.
  function fadeOut(node, now, seconds) {
    node.gain.setValueAtTime(node.gain.value, now);
    node.gain.linearRampToValueAtTime(0, now + seconds);
  }

  // Render the short, layered transients just once. Even automatic fire only
  // needs one buffer source per shot; playback rate varies the entire mechanism.
  function sample(seconds, render) {
    const rate = 32000, buffer = ctx.createBuffer(1, Math.ceil(seconds * rate), rate);
    const data = buffer.getChannelData(0);
    let low = 0, previous = 0;
    for (let i = 0; i < data.length; i++) {
      const white = 2 * Math.random() - 1;
      low += .16 * (white - low);
      data[i] = render(i / rate, low, white - previous) * Math.min(1, (data.length - i) / 128);
      previous = white;
    }
    return buffer;
  }
  const kick = sample(.34, (t, low, air) =>
    ring(t, 49, 2.35, 84) * decay(t, 14) + .24 * air * decay(t, 320));
  // Blunt valve closures under a skin drum with inharmonic membrane modes.
  const heart = sample(.23, (t, low) =>
    (1 - decay(t, 225)) * (ring(t, 61, 1.35, 52) + .37 * ring(t, 112, .7, 37)
    + .48 * low * decay(t, 48)) * decay(t, 23));
  const drum = sample(.93, (t, low, air) =>
    .78 * ring(t, 55, 1.46, 44) * decay(t, 5.8)
    + .46 * ring(t, 87.6, 1.15, 51) * decay(t, 8.2)
    + .29 * ring(t, 118, .8, 33) * decay(t, 12)
    + .16 * ring(t, 162, .83, 24) * decay(t, 17)
    + 1.4 * low * decay(t, 32) + .18 * air * decay(t, 112));
  const wind = sample(.95, (t, low, air) => low + .42 * air);
  const slide = sample(.21, (t, low, air) =>
    (.42 * air + low) * Math.sin(t * 15) * (.6 + .35 * Math.sin(t * 411)));

  function play(out, buffer, t, volume, speed = 1) {
    if (!buffer) return; // still decoding
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = speed;
    source.connect(bus(out, volume));
    source.start(t);
  }

  function envelope(out, t, length, level, attack) {
    const gain = bus(out, 0);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(level, t + attack);
    gain.gain.exponentialRampToValueAtTime(level * .38, t + length * .68);
    gain.gain.linearRampToValueAtTime(0, t + length);
    return gain;
  }

  function rush(out, t, length, from, to, level, attack) {
    const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter();
    source.buffer = wind;
    filter.type = 'bandpass';
    filter.Q.value = 1.45;
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(to, t + length);
    source.connect(filter).connect(envelope(out, t, length, level, attack));
    source.loop = length > wind.duration;
    source.start(t, Math.random() * (source.loop ? wind.duration : wind.duration - length), length);
  }

  function wave(partials) {
    return ctx.createPeriodicWave(new Float32Array(partials.length), new Float32Array(partials));
  }
  const bass = wave([0, 1, .64, .46, .2, .28, .16, .12, .14, .1, .08, .08]);
  const brass = wave([0, 1, .35, .6, .12, .21, .08, .13, .035, .09, .02, .065]);
  const strings = wave([0, 1, .5, .33, .25, .2, .16, .14, .125]);

  function voice(out, shape, t, hz, length, level, attack = .004, endHz = hz) {
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(shape);
    osc.frequency.setValueAtTime(hz, t);
    if (endHz !== hz) osc.frequency.exponentialRampToValueAtTime(endHz, t + length);
    osc.connect(envelope(out, t, length, level, attack));
    osc.start(t);
    osc.stop(t + length);
  }

  // Low strings: a hollow body resonance, slow independent tuning drift,
  // and a filtered scrape that grows with bow pressure.
  const cello = wave([0, .9, .67, .24, .41, .18, .12, .22, .08, .11, .09, .04, .07, .03, .05]);
  function bow(out, t, note, length, level, rise = 0) {
    const tone = ctx.createOscillator(), body = ctx.createBiquadFilter();
    const hz = pitch(note), peak = t + length * .58;
    tone.setPeriodicWave(cello);
    tone.frequency.value = hz;
    const drift = Math.random() * 14 - 7;
    tone.detune.setValueAtTime(drift - 12, t);
    tone.detune.linearRampToValueAtTime(drift, t + .075);
    tone.detune.linearRampToValueAtTime(-drift + rise * .32, peak);
    tone.detune.linearRampToValueAtTime(drift + rise, t + length);
    body.frequency.setValueAtTime(3.2 * hz, t);
    body.frequency.exponentialRampToValueAtTime(9 * hz, peak);
    body.frequency.exponentialRampToValueAtTime(2.6 * hz, t + length);
    const swell = bus(out, 0);
    swell.gain.setValueAtTime(0, t);
    swell.gain.linearRampToValueAtTime(level * .68, t + length * .12);
    swell.gain.linearRampToValueAtTime(level, peak);
    swell.gain.linearRampToValueAtTime(0, t + length);
    tone.connect(body).connect(swell);
    tone.start(t);
    tone.stop(t + length);
    rush(out, t, length, 670, 1550, level * .44, length * .28);
  }

  let score, left, right;
  function sequence(t, step, tick, intensity) {
    const beat = step % 16, bar = Math.floor(step / 16);
    const combat = intensity >= 2, charge = intensity >= 3, urgent = intensity === 4;
    const near = bar % 2 ? left : right, far = bar % 2 ? right : left;
    if (beat % 4 === 0) {
      const weight = beat === 0 ? .36 : .27;
      play(score, heart, t, weight, .98 + Math.random() * .04);
      play(score, heart, t + tick * .89, weight * .68, 1.23);
    }

    // D pedal in staggered sections; the open fifth closes to a minor
    // second under pressure. Each bow crosses the next change of direction.
    if (beat % 8 === 0) {
      const length = tick * (10 + Math.random() * 2);
      bow(beat ? far : near, t, 38, length, .19);
      bow(beat ? near : far, t + .046, 38, length * .92, .13);
      if (charge) bow(far, t, 50, tick * 9, .09, urgent ? 95 : 32);
    }
    if (beat === 0) {
      bow(far, t + .08, charge ? 39 : bar % 3 === 2 ? 41 : 45, tick * 17, .105);
      rush(near, t, tick * 15, 155, charge ? 1700 : 580, .23, tick * 8);
    }
    if (beat === 0 || (combat && beat === 10) || (charge && beat === 6)) {
      const strong = beat === 0;
      play(score, drum, t, strong ? .42 : .29, strong ? .84 : 1.07);
      play(far, drum, t + .031, .19, 1.38 + Math.random() * .08);
    }
    // Uneven stick answers and a closing roll, not a continuous backbeat.
    if (combat && (beat === 7 || beat === 12 || (bar % 2 && beat === 14))) {
      play(near, drum, t, .19, 1.67 + Math.random() * .12);
    }
    if (charge && beat >= (urgent ? 8 : 13)) {
      play(beat % 2 ? near : far, drum, t, .09 + (beat - 8) * .021, beat % 2 ? 1.8 : 1.44);
      if (urgent && beat >= 13) play(near, drum, t + tick * .48, .12, 1.96);
    }
  }

  // One position per fighter and a shared one for the charge and turret.
  let mix, directions;
  function enableEffects() {
    mix = bus(muffle);
    directions = Array.from({ length: players + 1 }, () => direction(mix));
  }
  enableEffects();

  let next = 0, step = 0, previous = 0;
  function update(stage, enraged, active, music = true, effects = true) {
    const now = ctx.currentTime;
    if (active && effects) {
      if (!mix) enableEffects();
    } else if (mix) {
      fadeOut(mix, now, .012);
      mix = directions = null;
    }
    if (!active || !music || !stage) {
      if (score) {
        fadeOut(score, now, active && music ? .16 : .012);
        score = left = right = null;
      }
      return;
    }
    const intensity = stage === 3 && enraged ? 4 : stage;
    const tick = 15 / tempo[intensity];
    if (!score) {
      score = bus(muffle, .5);
      left = spatial(score, -.56);
      right = spatial(score, .56);
      next = now + .016;
      step = 0;
      previous = 0;
    }
    if (intensity >= 3 && intensity > previous) {
      const length = tick * 16;
      bow(right, now, 57, length, .085, intensity === 4 ? 190 : 85);
      rush(left, now, length, 190, 2700, .36, length * .61);
    }
    previous = intensity;

    // The context clock also works before OfflineAudioContext.startRendering().
    // A late frame skips missed steps rather than firing them all at once.
    if (next < now) {
      const skipped = Math.ceil((now - next) / tick);
      next += skipped * tick;
      step += skipped;
    }
    while (next < now + .15) {
      sequence(next, step++, tick, intensity);
      next += tick;
    }
  }

  function at(id, pan, distance) {
    const { filter, pan: node } = directions[id];
    filter.frequency.value = 20000 / (1 + .16 * distance);
    node.pan.value = pan;
    return filter;
  }
  function shot(id, pan, distance, weapon = 0, own = false) {
    if (!mix) return;
    const t = ctx.currentTime, [takes, level, weight] = own ? guns[weapon] : enemyGun;
    const out = at(id, pan, own ? 0 : distance);
    play(out, clips[pick(takes)], t, level / (1 + .075 * (own ? 0 : distance)), .95 + Math.random() * .1);
    if (!own) return;
    if (weight) play(mix, kick, t, weight, 1.1);
    if (weapon === 2) play(mix, clips.pump, t + .24, .42, 1.12);
    if (weapon === 3) play(mix, clips.pump, t + .4, .34, .86);
  }
  // Someone else's body being hit, or the player's own round connecting.
  function flesh(head, armored, pan, distance, own) {
    if (!mix) return;
    const t = ctx.currentTime, near = 1 / (1 + .06 * distance);
    const out = at(players, pan, distance * .5);
    play(out, clips[head ? pick(['head-a', 'head-b']) : pick(['flesh-a', 'flesh-b', 'flesh-c'])], t,
      (own ? .5 : .26) * near, (head ? .82 : 1) + Math.random() * .2);
    if (armored) play(out, clips.armor, t, (own ? .5 : .2) * near, .9 + Math.random() * .25);
    if (!own) return;
    // A dry tick stays readable under automatic fire.
    play(mix, clips.latch, t, head ? .34 : .17, head ? 2.7 : 2.1);
    if (head) voice(mix, strings, t, 2350, .09, .12, .002, 1900);
  }
  function kill(head, scale, pan, distance, own) {
    if (!mix) return;
    const t = ctx.currentTime, near = 1 / (1 + .05 * distance), out = at(players, pan, distance * .4);
    play(out, clips[pick(['burst-a', 'burst-b'])], t, (own ? .95 : .4) * near, (scale > 1 ? .55 : .86) + Math.random() * .16);
    if (!own) return;
    play(mix, clips.thump, t, scale > 1 ? .8 : .5, scale > 1 ? .5 : .78);
    play(mix, kick, t + .01, .62, .72);
    play(mix, clips.latch, t + .045, .26, 1.5);
    if (head) play(mix, clips['head-b'], t + .02, .55, .66);
  }
  function tissue(pan, distance) {
    if (!mix) return;
    play(at(players, pan, distance), clips[pick(['tissue-a', 'tissue-b'])], ctx.currentTime,
      .55 / (1 + .12 * distance), .85 + Math.random() * .35);
  }
  // Supersonic crack of a round that only just missed.
  function crack(pan) {
    if (!mix) return;
    const t = ctx.currentTime, out = spatial(mix, pan);
    rush(out, t, .13, 6800, 1150, 1.4, .003);
    play(out, clips['smg-a'], t, .34, 2.6);
  }
  function tink(pan, distance, force) {
    if (!mix) return;
    const t = ctx.currentTime, out = spatial(mix, pan), hz = 3900 + Math.random() * 1500;
    voice(out, strings, t, hz, .07, Math.min(.05, .012 * force) / (1 + .2 * distance), .002, hz * .985);
  }
  // War beyond the walls: a dull blast rolling in, or a burst of far gunfire.
  function distant(blast, pan, near = 0) {
    if (!mix) return;
    const t = ctx.currentTime, filter = ctx.createBiquadFilter();
    filter.frequency.value = blast ? 230 + 420 * near : 900;
    filter.connect(spatial(mix, pan * .85));
    if (blast) {
      play(filter, clips.blast, t + .12, 1.1 + .8 * near, .62 + Math.random() * .16);
      play(filter, clips['shotgun-b'], t + .5, .5, .3);
      return;
    }
    const rounds = 3 + Math.floor(Math.random() * 6), gap = .085 + Math.random() * .06;
    for (let k = 0; k < rounds; k++) play(filter, clips['enemy-a'], t + k * gap, .24, .84 + Math.random() * .08);
  }
  // Ears close and ring after a blast at close range.
  let deaf = 0;
  function ringing(force) {
    const t = ctx.currentTime;
    if (!mix || force <= 0) return;
    deaf = t + 1.5 * force;
    // Inside the ear, so it skips the filter that dulls everything else.
    voice(master, strings, t + .05, 4100, 1.9 * force, .05 * force, .04, 4060);
    muffle.frequency.setTargetAtTime(520, t, .02);
  }
  let beat = 0;
  function health(fraction) {
    const t = ctx.currentTime, low = fraction > 0 ? Math.max(0, 1 - fraction / .4) : 0;
    if (t > deaf) muffle.frequency.setTargetAtTime(20000 * .045 ** low, t, deaf && t < deaf + 1.5 ? .5 : .09);
    if (!mix || !low || t < beat) return;
    beat = t + .52 + fraction;
    play(mix, heart, t, .5 + .4 * low, .92);
    play(mix, heart, t + .15, .34 + .3 * low, 1.1);
  }
  function reload(part, weapon = 0) {
    if (!mix) return;
    const t = ctx.currentTime;
    if (part === 0) {
      play(mix, clips.latch, t, .4, 1.15);
      play(mix, slide, t + .03, .42, .79);
    } else if (part === 1) {
      play(mix, clips.thump, t, .16, 1.7);
      play(mix, clips.latch, t + .024, .52, .92);
    } else {
      play(mix, clips.pump, t, .55, weapon === 1 ? 1.35 : 1.05);
    }
  }
  function ready() {
    if (!mix) return;
    const t = ctx.currentTime;
    voice(mix, strings, t, 660, .15, .13);
    voice(mix, strings, t + .11, 990, .18, .14);
  }
  // One voice per skill: scan, blood cells, shield, overdrive, turret,
  // airstrike, juggernaut.
  function power(id) {
    if (!mix) return;
    const t = ctx.currentTime;
    if (id === 0) {
      // Sonar: a sweep, then a ping and its echo.
      rush(mix, t, .63, 360, 5600, .46, .08);
      for (const [wait, level] of [[0, .22], [.34, .1]]) voice(mix, strings, t + wait, 1090, .5, level, .008, 1040);
    } else if (id === 1) {
      // Two wet bodies dropping in.
      for (let k = 0; k < 2; k++) {
        play(mix, clips[k ? 'burst-b' : 'burst-a'], t + k * .15, .5, 1.45 - k * .2);
        voice(mix, bass, t + k * .15, 95, .24, .3, .01, 260 + 90 * k);
      }
    } else if (id === 2) {
      // Plates lock, then the field hums up a fifth.
      play(mix, clips.armor, t, .75, .7);
      play(mix, clips.latch, t + .1, .5, .8);
      voice(mix, brass, t + .06, 147, .75, .2, .16, 220);
      voice(mix, strings, t + .1, 440, .8, .13, .2, 660);
    } else if (id === 3) {
      // Three quickening heartbeats under a rising engine.
      for (const wait of [0, .15, .26]) play(mix, heart, t + wait, .7, 1.25 + wait);
      voice(mix, bass, t, 82, .62, .26, .05, 330);
      rush(mix, t, .6, 500, 7400, .5, .4);
    } else if (id === 4) {
      // Legs down, lid closed, two beeps.
      play(mix, clips.thump, t, .7, 1.1);
      play(mix, clips.pump, t + .13, .6, .8);
      for (const wait of [.36, .47]) voice(mix, strings, t + wait, 1320, .07, .15);
    } else if (id === 5) {
      // Radio beeps and something falling.
      for (const wait of [0, .1]) voice(mix, brass, t + wait, 740, .07, .16);
      voice(mix, strings, t + .22, 1900, 1.2, .15, .1, 420);
      rush(mix, t + .22, 1.2, 4200, 420, .4, .7);
    } else {
      // Heavy plates, then a low roar.
      for (let k = 0; k < 3; k++) play(mix, clips.armor, t + k * .13, .7, .75 - k * .1);
      play(mix, kick, t + .4, .8, .62);
      voice(mix, brass, t + .4, 73, .8, .32, .05, 98);
    }
  }
  // A skill running out. The shield shatters; the airstrike speaks for itself.
  function spent(id) {
    if (!mix || id === 5) return;
    const t = ctx.currentTime;
    if (id === 2) {
      play(mix, clips.armor, t, .8, 1.5);
      play(mix, clips['tissue-a'], t, .6, 1.9);
      rush(mix, t, .34, 7000, 700, .6, .004);
      voice(mix, strings, t, 660, .35, .16, .004, 196);
      return;
    }
    voice(mix, strings, t, 520, .3, .1, .01, 260);
    if (id > 2) play(mix, clips.latch, t + .06, .3, .7);
  }
  function tap() {
    if (mix) play(mix, clips.latch, ctx.currentTime, .3, 1.8);
  }
  // Not ready: a dull double click.
  function denied() {
    if (!mix) return;
    const t = ctx.currentTime;
    play(mix, clips.latch, t, .32, .62);
    voice(mix, bass, t, 130, .1, .2, .003, 98);
  }
  function loaded() {
    if (!mix) return;
    const t = ctx.currentTime;
    play(mix, clips.latch, t, .5, 1.45);
    voice(mix, strings, t + .02, 1480, .09, .09, .003);
  }
  function slid() {
    if (mix) rush(mix, ctx.currentTime, .5, 1900, 260, .5, .03);
  }
  // Health coming back: a slow breath in, then a soft fifth once full.
  function mend(done) {
    if (!mix) return;
    const t = ctx.currentTime;
    if (done) {
      voice(mix, strings, t, 523, .3, .1, .02);
      voice(mix, strings, t + .1, 784, .42, .1, .02);
    } else {
      rush(mix, t, 1.1, 300, 1500, .3, .6);
      voice(mix, strings, t, 262, 1.1, .1, .45, 392);
    }
  }
  function deploy() {
    if (!mix) return;
    const t = ctx.currentTime;
    play(mix, kick, t, .57, .8);
    rush(mix, t, .52, 280, 5800, .68, .11);
    voice(mix, brass, t, 77, .38, .22, .04, 312);
    voice(mix, strings, t + .075, 116, .4, .14, .055, 467);
  }
  function charge(pan, distance, exploded) {
    if (!mix) return;
    const out = at(players, pan, exploded ? distance * .3 : 0), t = ctx.currentTime;
    const level = 1 / (1 + .06 * distance);
    if (exploded) {
      play(mix, clips.blast, t, 1.1 * level, .9);
      play(mix, clips['shotgun-a'], t, .7 * level, .5);
      rush(out, t, .91, 4300, 60, level, .015);
      voice(mix, bass, t, 133, 1.2, .68, .009, 28);
    } else {
      voice(out, strings, t, 1030, .075, level * .18);
    }
  }
  function hurt() {
    if (!mix) return;
    const t = ctx.currentTime;
    play(mix, clips[pick(['flesh-a', 'flesh-b'])], t, .5, .72);
    play(mix, clips.thump, t, .75, .62 + Math.random() * .12);
  }
  function victory() {
    if (!mix) return;
    const t = ctx.currentTime;
    play(mix, drum, t, .56, .88);
    play(mix, drum, t + .16, .3, 1.32);
    bow(mix, t, 38, 1.12, .28);
    bow(mix, t + .1, 45, .96, .23);
    bow(mix, t + .16, 50, .82, .17);
  }
  return { update, distant, ringing, shot, flesh, kill, tissue, crack, tink, health, reload, ready, power, spent, tap, denied, loaded, slid, mend, deploy, charge, hurt, victory, decoded };
}

/* Beat timing & onset tracker — pure functions (no DOM / Web Audio),
   tested under node in tests/timing.test.js.

   Pairs with Blink's silent flash metronome: beats are recorded from the
   audio scheduler's exact AudioContext timestamps, and mic onsets are scored
   in milliseconds early (-) or late (+), including drift during Gap Trainer
   muted bars. */

export function formatOffsetMs(ms){
  const n = Math.round(ms);
  if(Math.abs(n) <= 2) return '0 ms';
  return (n > 0 ? '+' : '') + n + ' ms';
}

export function createTimingTracker(opts){
  const o = opts || {};
  let latencySec = ((o.latencyMs === undefined ? 25 : o.latencyMs) || 0) / 1000;
  const tightMs = o.tightMs === undefined ? 28 : o.tightMs;
  const goodMs  = o.goodMs === undefined ? 60 : o.goodMs;
  const maxWinMs = o.maxWindowMs === undefined ? 260 : o.maxWindowMs;
  const histCap = o.historySize === undefined ? 24 : o.historySize;

  let beats = [];
  let recent = [];
  let hits = 0, tightCount = 0, sumDelta = 0, sumAbs = 0;
  let mutedHits = 0, mutedSumDelta = 0, mutedSumAbs = 0;

  function reset(){
    beats = [];
    recent = [];
    hits = 0; tightCount = 0; sumDelta = 0; sumAbs = 0;
    mutedHits = 0; mutedSumDelta = 0; mutedSumAbs = 0;
  }

  function setLatency(ms){
    latencySec = Math.max(0, Math.min(200, Number(ms) || 0)) / 1000;
  }

  function recordBeat(b){
    if(!b || !Number.isFinite(b.t) || b.countingIn) return;
    beats.push({ t: b.t, beat: b.beat || 0, bar: b.bar || 0, muted: !!b.muted });
    if(beats.length > 48) beats.splice(0, beats.length - 48);
  }

  function stats(){
    return {
      hits,
      avgMs: hits ? Math.round(sumDelta / hits) : 0,
      avgAbsMs: hits ? Math.round(sumAbs / hits) : 0,
      tightPct: hits ? Math.round((tightCount / hits) * 100) : 0,
      mutedHits,
      mutedAvgMs: mutedHits ? Math.round(mutedSumDelta / mutedHits) : 0,
      mutedAvgAbsMs: mutedHits ? Math.round(mutedSumAbs / mutedHits) : 0,
      recent: recent.slice()
    };
  }

  function recordHit(audioTimeSec){
    if(!beats.length || !Number.isFinite(audioTimeSec)) return null;
    const onset = audioTimeSec - latencySec;
    let best = null, bestAbs = Infinity;
    for(let i = beats.length - 1; i >= 0; i--){
      const d = Math.abs(onset - beats[i].t);
      if(d < bestAbs){ bestAbs = d; best = beats[i]; }
      // beats are chronological; once we're far earlier than onset, stop scanning
      if(beats[i].t < onset - maxWinMs / 1000 - 0.5) break;
    }
    if(!best || bestAbs * 1000 > maxWinMs) return null;

    const deltaMs = Math.round((onset - best.t) * 1000);
    const absMs = Math.abs(deltaMs);
    const grade = absMs <= tightMs ? 'tight'
                : absMs <= goodMs ? 'good'
                : (deltaMs < 0 ? 'early' : 'late');

    hits++;
    if(grade === 'tight') tightCount++;
    sumDelta += deltaMs;
    sumAbs += absMs;
    if(best.muted){
      mutedHits++;
      mutedSumDelta += deltaMs;
      mutedSumAbs += absMs;
    }
    recent.push({ deltaMs, grade, muted: best.muted });
    if(recent.length > histCap) recent.shift();

    return { deltaMs, absMs, grade, muted: best.muted, beat: best.beat, bar: best.bar, stats: stats() };
  }

  return { recordBeat, recordHit, stats, reset, setLatency };
}

/* Lightweight RMS onset detector for rhythmic taps, claps, picks and strums. */
export function createOnsetDetector(opts){
  const o = opts || {};
  let gate = o.gate === undefined ? 0.014 : o.gate;
  const cooldownMs = o.cooldownMs === undefined ? 150 : o.cooldownMs;

  let env = 0, prevRms = 0, minEnv = 0;
  let armed = true, quiet = 0, lastHitMs = -1e9;

  function setGate(g){ if(g > 0) gate = g; }
  function reset(){ env = 0; prevRms = 0; minEnv = 0; armed = true; quiet = 0; lastHitMs = -1e9; }

  function step(rms, nowMs){
    env = rms > env ? env * 0.25 + rms * 0.75 : env * 0.85 + rms * 0.15;
    if(rms < gate){
      if(!armed) minEnv = Math.min(minEnv, rms);
      if(++quiet >= 3 && env < gate * 1.2){ armed = true; minEnv = 0; }
    }else{
      quiet = 0;
      if(!armed) minEnv = Math.min(minEnv, rms);
    }

    const restrike = !armed && rms >= gate * 1.7 && rms > prevRms * 1.35 && rms > minEnv * 1.85;
    const hit = (nowMs - lastHitMs >= cooldownMs) && ((armed && rms >= gate * 1.6) || restrike);
    prevRms = rms;
    if(hit){
      lastHitMs = nowMs;
      armed = false;
      minEnv = rms;
      return true;
    }
    return false;
  }

  return { step, setGate, reset };
}

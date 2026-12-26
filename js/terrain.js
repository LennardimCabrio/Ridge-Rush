/**
 * Ridge Rush — Deterministic Seed Terrain, Chunk Manager & Collectibles
 *
 * Uses a Mulberry32 PRNG keyed by a numeric seed so every run on the same seed
 * produces identical hills, coins, fuel canisters, signs, and decorative props.
 */

import { CONFIG } from './config.js';

export function createRng(seed) {
  let state = (Math.floor(seed) >>> 0) || 1;
  return function next() {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateRandomSeed() {
  return Math.floor(100000 + Math.random() * 900000);
}

function hashSeed(baseSeed, index, salt = 0) {
  let h = (Math.floor(baseSeed) >>> 0) ^ Math.imul(index + 37, 0x9e3779b1) ^ Math.imul(salt + 13, 0x85ebca6b);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export class TerrainManager {
  constructor(seed, terrainConfig = CONFIG.terrain, fuelConfig = CONFIG.fuel, rewardConfig = CONFIG.rewards) {
    this.seed = Math.floor(Math.abs(seed)) || 123456;
    this.cfg = terrainConfig;
    this.fuelCfg = fuelConfig;
    this.rewardCfg = rewardConfig;

    this.chunks = new Map();
    this.nextFuelX = this.fuelCfg.firstCanisterX;
    this._fuelCount = 0;

    // Seed-derived continuous multi-octave wave parameters (zero seams between chunks)
    const rng = createRng(this.seed);
    this.waves = [
      { freq: 0.044 + rng() * 0.012, phase: rng() * Math.PI * 2, amp: 1.0 },
      { freq: 0.095 + rng() * 0.025, phase: rng() * Math.PI * 2, amp: 0.42 },
      { freq: 0.195 + rng() * 0.045, phase: rng() * Math.PI * 2, amp: 0.16 },
      { freq: 0.340 + rng() * 0.060, phase: rng() * Math.PI * 2, amp: 0.06 },
    ];
    this.macroFreq = 0.012 + rng() * 0.005;
    this.macroPhase = rng() * Math.PI * 2;
  }

  /**
   * Continuous terrain height in physics world meters (Y up).
   */
  getHeightAt(x) {
    const flatEnd = this.cfg.flatStartMeters;
    const rampEnd = this.cfg.rampEndMeters;
    const backStart = this.cfg.leftWallStart;

    // Gentle rising hill behind the start area so player can't reverse off-world
    if (x < backStart) {
      const dx = backStart - x;
      return Math.min(26, 0.16 * dx * dx + 0.35 * dx);
    }

    // Flat starting strip
    if (x <= flatEnd) {
      return 0;
    }

    const dist = x - flatEnd;
    const ramp = smoothstep(flatEnd, rampEnd, x);
    // Difficulty grows smoothly with distance, capped to keep hills fun & drivable
    const progress = Math.min(1, dist / 1200);
    const baseAmp = 2.0 + progress * 4.0;

    // Slow macro elevation wave (alpine ridge ups & downs)
    const macro =
      Math.sin(dist * this.macroFreq + this.macroPhase) * (1.2 + progress * 4.5) +
      Math.sin(dist * this.macroFreq * 0.52 + 1.1) * (0.8 + progress * 2.2);

    // Multi-octave rolling hills
    let hills = 0;
    for (let i = 0; i < this.waves.length; i++) {
      const w = this.waves[i];
      const freqBoost = i === 0 ? 1 + progress * 0.25 : 1 + progress * 0.35;
      hills += Math.sin(dist * w.freq * freqBoost + w.phase) * (w.amp * baseAmp);
    }

    // Slight baseline climb over long runs for authentic hill-climb mood
    const gentleClimb = Math.min(35, dist * 0.022);

    return (macro + hills + gentleClimb) * ramp;
  }

  getSlopeAt(x) {
    const eps = 0.25;
    return (this.getHeightAt(x + eps) - this.getHeightAt(x - eps)) / (2 * eps);
  }

  /**
   * Ensures chunks around vehicleX exist in the physics world and unloads old ones.
   * Must be called OUTSIDE world.step().
   */
  updateChunks(world, vehicleX) {
    const cw = this.cfg.chunkWidth;
    const currentChunk = Math.floor(vehicleX / cw);
    const minChunk = Math.max(-1, currentChunk - this.cfg.chunksBehind);
    const maxChunk = currentChunk + this.cfg.chunksAhead;

    // Unload old chunks behind the vehicle
    for (const [idx, chunk] of this.chunks.entries()) {
      if (idx < minChunk) {
        if (chunk.body && world) {
          world.destroyBody(chunk.body);
        }
        this.chunks.delete(idx);
      }
    }

    // Generate needed chunks ahead
    for (let idx = minChunk; idx <= maxChunk; idx++) {
      if (!this.chunks.has(idx)) {
        const chunk = this._buildChunk(world, idx);
        this.chunks.set(idx, chunk);
      }
    }
  }

  _buildChunk(world, chunkIndex) {
    const pl = window.planck;
    const cw = this.cfg.chunkWidth;
    const step = this.cfg.segmentStep;
    const startX = chunkIndex * cw;
    const segments = Math.max(8, Math.round(cw / step));

    const points = [];
    const vecs = [];
    for (let i = 0; i <= segments; i++) {
      const x = startX + (i / segments) * cw;
      const y = this.getHeightAt(x);
      points.push({ x, y });
      vecs.push(pl.Vec2(x, y));
    }

    // Static chain fixture spanning exact chunk boundaries (zero gap/step)
    const body = world.createBody({ type: 'static' });
    body.createFixture(pl.Chain(vecs, false), {
      friction: this.cfg.friction,
      restitution: 0.0,
      userData: { kind: 'terrain', chunkIndex },
    });

    const endX = startX + cw;
    const rng = createRng(hashSeed(this.seed, chunkIndex, 101));

    // Decorative props (grass tufts, pebbles, signs)
    const grassTufts = [];
    const pebbles = [];
    const signs = [];

    if (chunkIndex === 0) {
      signs.push({ kind: 'start', x: 0, y: this.getHeightAt(0), label: 'START' });
    }

    const tuftCount = 12 + Math.floor(rng() * 7);
    for (let i = 0; i < tuftCount; i++) {
      const tx = startX + rng() * cw;
      grassTufts.push({
        x: tx,
        y: this.getHeightAt(tx),
        slope: this.getSlopeAt(tx),
        scale: 0.75 + rng() * 0.55,
        blades: 2 + (rng() > 0.45 ? 1 : 0),
      });
    }

    const pebbleCount = 7 + Math.floor(rng() * 6);
    for (let i = 0; i < pebbleCount; i++) {
      const px = startX + rng() * cw;
      pebbles.push({
        x: px,
        y: this.getHeightAt(px) - (0.9 + rng() * 5.2),
        rx: 0.16 + rng() * 0.24,
        ry: 0.11 + rng() * 0.16,
        rot: (rng() - 0.5) * 0.7,
        light: rng() > 0.4,
      });
    }

    // Wooden distance signs every 100 m
    const interval = this.cfg.signIntervalMeters;
    const firstSign = Math.max(interval, Math.ceil((startX + 0.01) / interval) * interval);
    for (let sx = firstSign; sx <= endX + 0.01; sx += interval) {
      signs.push({
        kind: 'distance',
        x: sx,
        y: this.getHeightAt(sx),
        label: `${Math.round(sx)} m`,
      });
    }

    // Collectibles: Coin arcs & Fuel canisters
    const coins = [];
    const fuels = [];

    if (chunkIndex >= 0) {
      const arcRng = createRng(hashSeed(this.seed, chunkIndex, 202));
      const arcCount = chunkIndex === 0 ? 1 : 1 + (arcRng() > 0.28 ? 1 : 0);

      for (let a = 0; a < arcCount; a++) {
        const slotStart = chunkIndex === 0 ? 14 : startX + 3 + (a * (cw - 6)) / arcCount;
        const slotWidth = chunkIndex === 0 ? 16 : (cw - 8) / arcCount;
        const centerX = slotStart + slotWidth * (0.35 + arcRng() * 0.3);
        const count = 4 + Math.floor(arcRng() * 3); // 4..6 coins
        const spacing = 1.75;
        const totalW = (count - 1) * spacing;
        const airArc = chunkIndex > 0 && arcRng() > 0.52;

        // Tier selection: mostly 5, some 25, rarer 100 on higher/air arcs
        const tierRoll = arcRng();
        const baseValue = tierRoll > 0.87 ? 100 : tierRoll > 0.52 ? 25 : 5;

        for (let c = 0; c < count; c++) {
          const cx = centerX - totalW * 0.5 + c * spacing;
          if (cx < 8 || cx < startX + 0.6 || cx > endX - 0.6) continue;
          const norm = count > 1 ? c / (count - 1) : 0.5;
          const arch = Math.sin(norm * Math.PI);
          const groundY = this.getHeightAt(cx);
          const cy = groundY + (airArc ? 1.45 + arch * 1.9 : 1.05 + arch * 0.35);
          const isCrown = c === Math.floor(count / 2) && baseValue >= 25 && arcRng() > 0.6;
          coins.push({
            id: `${chunkIndex}-${a}-${c}`,
            x: cx,
            y: cy,
            value: isCrown ? 100 : baseValue,
            phase: c * 0.55 + cx * 0.2,
            collected: false,
          });
        }
      }

      // Dynamic fuel canister placement via monotonic cursor
      while (this.nextFuelX >= startX && this.nextFuelX < endX) {
        const fx = this.nextFuelX;
        const fy = this.getHeightAt(fx) + 1.15;
        fuels.push({
          id: `fuel-${this._fuelCount}`,
          x: fx,
          y: fy,
          collected: false,
        });

        const fRng = createRng(hashSeed(this.seed, this._fuelCount, 303));
        const km = fx / 1000;
        const growth = km * this.fuelCfg.spacingGrowthPerKm;
        const minSp = this.fuelCfg.baseSpacingMin + growth;
        const maxSp = Math.min(this.fuelCfg.maxSpacing, this.fuelCfg.baseSpacingMax + growth);
        const clampedMin = Math.min(minSp, maxSp - 4);
        this.nextFuelX = fx + clampedMin + fRng() * Math.max(4, maxSp - clampedMin);
        this._fuelCount += 1;
      }
    }

    return {
      index: chunkIndex,
      startX,
      endX,
      points,
      body,
      grassTufts,
      pebbles,
      signs,
      coins,
      fuels,
    };
  }

  getActiveChunks() {
    return Array.from(this.chunks.values()).sort((a, b) => a.index - b.index);
  }

  /**
   * Checks coin & fuel pickups against vehicle contact points.
   * Safe to run every physics tick without Box2D contact lock concerns.
   */
  checkCollectibles(pickupPoints, { onCoin, onFuel } = {}) {
    const coinR = this.rewardCfg.coinPickupRadius;
    const fuelR = this.fuelCfg.pickupRadius;
    const coinRSq = coinR * coinR;
    const fuelRSq = fuelR * fuelR;

    for (const chunk of this.chunks.values()) {
      for (let i = 0; i < chunk.coins.length; i++) {
        const coin = chunk.coins[i];
        if (coin.collected) continue;
        for (let p = 0; p < pickupPoints.length; p++) {
          const pt = pickupPoints[p];
          const dx = pt.x - coin.x;
          const dy = pt.y - coin.y;
          if (dx * dx + dy * dy <= coinRSq) {
            coin.collected = true;
            if (onCoin) onCoin(coin);
            break;
          }
        }
      }

      for (let i = 0; i < chunk.fuels.length; i++) {
        const fuel = chunk.fuels[i];
        if (fuel.collected) continue;
        for (let p = 0; p < pickupPoints.length; p++) {
          const pt = pickupPoints[p];
          const dx = pt.x - fuel.x;
          const dy = pt.y - fuel.y;
          if (dx * dx + dy * dy <= fuelRSq) {
            fuel.collected = true;
            if (onFuel) onFuel(fuel);
            break;
          }
        }
      }
    }
  }

  destroyAll(world) {
    if (world) {
      for (const chunk of this.chunks.values()) {
        if (chunk.body) world.destroyBody(chunk.body);
      }
    }
    this.chunks.clear();
  }
}

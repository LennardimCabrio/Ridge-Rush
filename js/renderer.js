/**
 * Ridge Rush — Modern Comic-Vector Canvas2D Renderer (HiDPI)
 *
 * Renders the Alpine biome with 3 parallax layers, stratified terrain, props,
 * Trail-Jeep with live coil suspension & wobbling driver, capped particle pool,
 * dynamic look-ahead camera with zoom & shake, and floating world popups.
 */

import { CONFIG, getActiveBiome } from './config.js';

function mod(n, m) {
  return ((n % m) + m) % m;
}

export class GameRenderer {
  constructor(canvas, biomeId = CONFIG.defaultBiome) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.biome = getActiveBiome(biomeId);

    this.width = 0;
    this.height = 0;
    this.dpr = 1;

    // Camera state in physics world coordinates (Y up)
    this.camX = 6;
    this.camY = 2.6;
    this.zoom = 1;
    this.pixelsPerMeter = 36;
    this.shakeAmount = 0;

    // Animation timers
    this.time = 0;
    this.exhaustTimer = 0;
    this.dirtTimer = 0;

    // Bounded particle pool & floating world popups
    this.particles = [];
    this.popups = [];

    this.resize();
  }

  resize() {
    if (!this.canvas) return false;
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.floor(rect.width || window.innerWidth || 0);
    const h = Math.floor(rect.height || window.innerHeight || 0);

    // Guard against 0x0 canvas during phone rotation or background tabs
    if (w < 2 || h < 2) {
      return false;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, CONFIG.render.maxDpr);
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);

    if (this.canvas.width !== targetW || this.canvas.height !== targetH || this.dpr !== dpr) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
      this.width = w;
      this.height = h;
      this.dpr = dpr;
    }
    return true;
  }

  resetCamera(snapshot) {
    if (!snapshot) return;
    this.camX = snapshot.chassis.x + 3.4;
    this.camY = snapshot.chassis.y + 1.1;
    this.zoom = 1;
    this.shakeAmount = 0;
    this.particles = [];
    this.popups = [];
  }

  addShake(amount) {
    this.shakeAmount = Math.min(CONFIG.physics.maxShake, Math.max(this.shakeAmount, amount));
  }

  spawnCoinBurst(x, y, value = 5) {
    const label = `+${value}`;
    const color =
      value >= 100 ? '#ff9f43' : value >= 25 ? '#eef5fb' : '#ffd84d';
    this.popups.push({ x, y: y + 0.55, text: label, color, life: 0.72, maxLife: 0.72 });

    const count = value >= 100 ? 12 : value >= 25 ? 9 : 6;
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const spd = 2.5 + Math.random() * 4.5;
      this._addParticle({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd + 1.5,
        radius: 0.08 + Math.random() * 0.08,
        color,
        outline: true,
        life: 0.35 + Math.random() * 0.25,
        gravity: 9.5,
        grow: -0.06,
      });
    }
  }

  spawnFuelBurst(x, y) {
    this.popups.push({
      x,
      y: y + 0.85,
      text: 'TANK VOLL!',
      color: '#63e67c',
      life: 1.0,
      maxLife: 1.0,
    });
    for (let i = 0; i < 14; i++) {
      const angle = (Math.PI * 2 * i) / 14;
      const spd = 3.0 + Math.random() * 4.2;
      this._addParticle({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd + 1.2,
        radius: 0.1 + Math.random() * 0.09,
        color: i % 2 === 0 ? '#63e67c' : '#ffe066',
        outline: true,
        life: 0.45 + Math.random() * 0.2,
        gravity: 6.5,
        grow: -0.05,
      });
    }
  }

  spawnLandingDust(x, y, intensity = 0.6) {
    const count = Math.round(5 + intensity * 8);
    for (let i = 0; i < count; i++) {
      const dir = Math.random() > 0.5 ? 1 : -1;
      this._addParticle({
        x: x + (Math.random() - 0.5) * 0.9,
        y: y + 0.08,
        vx: dir * (1.2 + Math.random() * 3.8 * intensity),
        vy: 1.4 + Math.random() * 3.2 * intensity,
        radius: 0.1 + Math.random() * 0.12,
        color: Math.random() > 0.35 ? this.biome.soilMain : this.biome.grassTop,
        outline: true,
        life: 0.35 + Math.random() * 0.28,
        gravity: 13,
        grow: -0.06,
      });
    }
  }

  _addParticle(p) {
    if (this.particles.length >= CONFIG.render.maxParticles) {
      this.particles.shift();
    }
    this.particles.push({ ...p, maxLife: p.life });
  }

  updateEffects(dt, snapshot, { playing = false } = {}) {
    this.time += dt;
    if (this.shakeAmount > 0) {
      this.shakeAmount = Math.max(0, this.shakeAmount - dt * 1.45);
    }

    if (snapshot && playing && !snapshot.crashed) {
      // Exhaust puffs
      this.exhaustTimer -= dt;
      const interval = snapshot.throttle ? 0.065 : 0.24;
      if (this.exhaustTimer <= 0) {
        this.exhaustTimer = interval;
        this._addParticle({
          x: snapshot.exhaust.x,
          y: snapshot.exhaust.y,
          vx: snapshot.chassis.vx * 0.2 - (1.2 + Math.random() * 1.4),
          vy: 0.8 + Math.random() * 1.1,
          radius: snapshot.throttle ? 0.14 : 0.09,
          color: snapshot.throttle ? '#e7e9ed' : '#f2f4f7',
          outline: true,
          life: 0.42 + Math.random() * 0.18,
          gravity: -1.8,
          grow: 0.24,
        });
      }

      // Dirt & grass sprays under spinning grounded wheels
      this.dirtTimer -= dt;
      if (this.dirtTimer <= 0 && (snapshot.throttle || snapshot.chassis.speed > 4.5)) {
        this.dirtTimer = 0.045;
        const r = snapshot.vehicle.wheelRadius;
        for (const wheel of [snapshot.rearWheel, snapshot.frontWheel]) {
          if (!wheel.grounded) continue;
          const kickDir = wheel.angVel <= 0 ? -1 : 1;
          if (Math.random() > 0.72) continue;
          this._addParticle({
            x: wheel.x + kickDir * 0.18,
            y: wheel.y - r + 0.06,
            vx: kickDir * (1.8 + Math.random() * 3.0) + snapshot.chassis.vx * 0.15,
            vy: 1.5 + Math.random() * 2.5,
            radius: 0.07 + Math.random() * 0.08,
            color: Math.random() > 0.4 ? this.biome.soilMain : this.biome.grassTop,
            outline: true,
            life: 0.32 + Math.random() * 0.18,
            gravity: 13.5,
            grow: -0.05,
          });
        }
      }
    }

    // Update particle pool
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= (p.gravity || 0) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.grow) {
        p.radius = Math.max(0.02, p.radius + p.grow * dt);
      }
    }

    // Update floating world popups
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.life -= dt;
      if (pop.life <= 0) {
        this.popups.splice(i, 1);
        continue;
      }
      pop.y += dt * 1.65;
    }
  }

  updateCamera(dt, snapshot, terrain) {
    if (!snapshot) return;
    const { x, y, vx, speed } = snapshot.chassis;
    const groundY = terrain.getHeightAt(x);
    const airHeight = Math.max(0, y - groundY - 1.2);

    // Lead slightly ahead to the right, scaling with forward velocity
    const lookAheadX = Math.max(2.0, Math.min(6.4, 3.0 + vx * 0.24));
    const targetX = x + lookAheadX;
    const targetY = y + 1.05 + Math.min(1.8, airHeight * 0.22);

    // Gentle zoom-out based on speed & height so landings stay clearly visible
    const speedZoom = Math.min(0.18, speed * 0.0085);
    const heightZoom = Math.min(0.18, airHeight * 0.032);
    const targetZoom = Math.max(
      CONFIG.render.minZoomFactor,
      Math.min(CONFIG.render.maxZoomFactor, 1.0 - speedZoom - heightZoom)
    );

    const smoothX = Math.min(1, dt * 6.5);
    const smoothY = Math.min(1, dt * 5.0);
    const smoothZ = Math.min(1, dt * 3.0);

    this.camX += (targetX - this.camX) * smoothX;
    this.camY += (targetY - this.camY) * smoothY;
    this.zoom += (targetZoom - this.zoom) * smoothZ;
  }

  render({ snapshot, terrain, fuelRatio = 1, state = 'start' }) {
    if (this.width < 2 || this.height < 2) {
      if (!this.resize()) return;
    }
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Compute world-to-screen scale (adapts gracefully to phones & tablets)
    const basePpm = Math.max(22, Math.min(54, Math.min(w / CONFIG.render.targetWorldSpanX, h / 11.2)));
    this.pixelsPerMeter = basePpm * this.zoom;

    // Screen shake offset
    const shakeX = this.shakeAmount > 0 ? (Math.random() - 0.5) * 2 * this.shakeAmount : 0;
    const shakeY = this.shakeAmount > 0 ? (Math.random() - 0.5) * 2 * this.shakeAmount : 0;
    const activeCamX = this.camX + shakeX;
    const activeCamY = this.camY + shakeY;

    // World anchor sits slightly left-of-center & lower-mid for great forward sightline
    const screenAnchorX = w * 0.44;
    const screenAnchorY = h * 0.58;
    const worldToScreenX = (wx) => screenAnchorX + (wx - activeCamX) * this.pixelsPerMeter;
    const worldToScreenY = (wy) => screenAnchorY - (wy - activeCamY) * this.pixelsPerMeter;

    // 1. Sky gradient & Sun
    this._drawSky(ctx, w, h);

    // 2. Drifting comic clouds (very slow parallax)
    this._drawClouds(ctx, w, h, activeCamX);

    // 3. Three Alpine Parallax Layers
    this._drawFarPeaks(ctx, w, h, activeCamX, activeCamY);
    this._drawMidFoothills(ctx, w, h, activeCamX, activeCamY);
    this._drawNearMeadows(ctx, w, h, activeCamX, activeCamY);

    // 4. World-space layers (terrain, signs, collectibles, vehicle, particles)
    const chunks = terrain.getActiveChunks();
    this._drawTerrain(ctx, w, h, chunks, worldToScreenX, worldToScreenY);
    this._drawSigns(ctx, chunks, worldToScreenX, worldToScreenY);
    this._drawCollectibles(ctx, chunks, worldToScreenX, worldToScreenY);

    if (snapshot) {
      this._drawVehicle(ctx, snapshot, worldToScreenX, worldToScreenY, state);
    }

    this._drawParticles(ctx, worldToScreenX, worldToScreenY);
    this._drawPopups(ctx, worldToScreenX, worldToScreenY);

    // 5. Low-fuel subtle red edge vignette pulse
    if (state === 'playing' && fuelRatio < CONFIG.fuel.lowThreshold / CONFIG.fuel.maxFuel) {
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 8.5);
      const alpha = (0.12 + pulse * 0.22) * (1 - fuelRatio * 2.2);
      if (alpha > 0.01) {
        const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.28, w * 0.5, h * 0.5, Math.max(w, h) * 0.68);
        vig.addColorStop(0, 'rgba(230, 57, 70, 0)');
        vig.addColorStop(1, `rgba(230, 57, 70, ${Math.min(0.45, alpha).toFixed(3)})`);
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, w, h);
      }
    }

    ctx.restore();
  }

  _drawSky(ctx, w, h) {
    const b = this.biome;
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, b.skyTop);
    grad.addColorStop(0.58, b.skyMid);
    grad.addColorStop(1, b.skyBottom);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Sun with layered comic halo
    const sx = w * 0.78;
    const sy = h * 0.22;
    const sr = Math.max(22, Math.min(44, h * 0.085));

    ctx.beginPath();
    ctx.arc(sx, sy, sr * 1.95, 0, Math.PI * 2);
    ctx.fillStyle = b.sunHalo;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(sx, sy, sr * 1.38, 0, Math.PI * 2);
    ctx.fillStyle = b.sunOuter;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fillStyle = b.sunInner;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = b.outline;
    ctx.stroke();
  }

  _drawClouds(ctx, w, h, camX) {
    const b = this.biome;
    const period = 420;
    const scroll = camX * 7 + this.time * 9;
    const count = Math.ceil(w / period) + 3;

    for (let i = -1; i < count; i++) {
      const worldSlot = i * period - mod(scroll, period);
      const idx = Math.floor((scroll + worldSlot) / period);
      const scale = 0.65 + (Math.abs(Math.sin(idx * 2.13)) * 0.55);
      const cy = h * (0.14 + Math.abs(Math.cos(idx * 1.7)) * 0.2);

      const cx = worldSlot;
      const puffs = [
        [-38 * scale, 6 * scale, 22 * scale],
        [-14 * scale, -10 * scale, 30 * scale],
        [18 * scale, -4 * scale, 26 * scale],
        [40 * scale, 7 * scale, 20 * scale],
      ];

      ctx.save();
      ctx.translate(cx, cy);

      // Outline halo
      ctx.fillStyle = b.outline;
      for (const [px, py, pr] of puffs) {
        ctx.beginPath();
        ctx.arc(px, py, pr + 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillRect(-38 * scale, 4 * scale, 78 * scale, 24 * scale + 2.5);

      // Lower shadow
      ctx.fillStyle = b.cloudShadow;
      for (const [px, py, pr] of puffs) {
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillRect(-38 * scale, 4 * scale, 78 * scale, 24 * scale);

      // Bright top highlight
      ctx.fillStyle = b.cloudTop;
      for (const [px, py, pr] of puffs) {
        ctx.beginPath();
        ctx.arc(px, py - 3.5 * scale, pr * 0.86, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillRect(-32 * scale, -1 * scale, 64 * scale, 18 * scale);

      ctx.restore();
    }
  }

  _drawFarPeaks(ctx, w, h, camX, camY) {
    const b = this.biome;
    const span = 260;
    const parallaxX = camX * 4.5;
    const baseY = h * 0.72 + Math.max(-28, Math.min(44, camY * 1.6));
    const startIdx = Math.floor(parallaxX / span) - 1;
    const endIdx = startIdx + Math.ceil(w / span) + 3;

    for (let i = startIdx; i <= endIdx; i++) {
      const peakX = i * span - parallaxX + span * 0.5;
      const peakH = h * (0.28 + Math.abs(Math.sin(i * 1.9 + 0.4)) * 0.16);
      const halfW = span * (0.68 + Math.abs(Math.cos(i * 1.3)) * 0.24);
      const peakY = baseY - peakH;

      // Mountain body
      ctx.beginPath();
      ctx.moveTo(peakX - halfW, h + 10);
      ctx.lineTo(peakX - halfW, baseY);
      ctx.lineTo(peakX, peakY);
      ctx.lineTo(peakX + halfW, baseY);
      ctx.lineTo(peakX + halfW, h + 10);
      ctx.closePath();
      ctx.fillStyle = b.farPeak;
      ctx.fill();

      // Right-hand shadow facet
      ctx.beginPath();
      ctx.moveTo(peakX, peakY);
      ctx.lineTo(peakX + halfW, baseY);
      ctx.lineTo(peakX + 16, baseY + 60);
      ctx.closePath();
      ctx.fillStyle = b.farPeakShadow;
      ctx.fill();

      // Snow cap
      const sf = 0.36;
      const lx = peakX - halfW * sf;
      const ly = peakY + peakH * sf;
      const rx = peakX + halfW * sf;
      const ry = peakY + peakH * sf;
      const mx = (lx + rx) * 0.5;

      ctx.beginPath();
      ctx.moveTo(peakX, peakY);
      ctx.lineTo(rx, ry);
      ctx.lineTo(mx + (rx - mx) * 0.45, ry - 10);
      ctx.lineTo(mx, ry + 10);
      ctx.lineTo(mx - (mx - lx) * 0.45, ry - 8);
      ctx.lineTo(lx, ly);
      ctx.closePath();
      ctx.fillStyle = b.snowCap;
      ctx.fill();

      // Snow cap shadow facet
      ctx.beginPath();
      ctx.moveTo(peakX, peakY);
      ctx.lineTo(rx, ry);
      ctx.lineTo(mx + (rx - mx) * 0.45, ry - 10);
      ctx.lineTo(mx, ry + 10);
      ctx.closePath();
      ctx.fillStyle = b.snowCapShadow;
      ctx.fill();

      // Crisp mountain outline
      ctx.beginPath();
      ctx.moveTo(peakX - halfW, baseY);
      ctx.lineTo(peakX, peakY);
      ctx.lineTo(peakX + halfW, baseY);
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = b.outline;
      ctx.stroke();
    }
  }

  _drawMidFoothills(ctx, w, h, camX, camY) {
    const b = this.biome;
    const parallaxX = camX * 11;
    const baseY = h * 0.74 + Math.max(-35, Math.min(55, camY * 2.8));
    const step = 22;

    const getY = (sx) => {
      const u = (sx + parallaxX) * 0.0046;
      return baseY - Math.sin(u) * 34 - Math.sin(u * 2.3 + 1.2) * 16;
    };

    ctx.beginPath();
    ctx.moveTo(-10, h + 10);
    for (let sx = -10; sx <= w + step; sx += step) {
      ctx.lineTo(sx, getY(sx));
    }
    ctx.lineTo(w + step, h + 10);
    ctx.closePath();
    ctx.fillStyle = b.midHill;
    ctx.fill();

    // Subtle ridge highlight line
    ctx.beginPath();
    for (let sx = -10; sx <= w + step; sx += step) {
      const y = getY(sx);
      if (sx === -10) ctx.moveTo(sx, y);
      else ctx.lineTo(sx, y);
    }
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = b.outline;
    ctx.stroke();

    // Silhouetted fir trees along the ridge
    const treeSpan = 68;
    const startIdx = Math.floor(parallaxX / treeSpan) - 1;
    const endIdx = startIdx + Math.ceil(w / treeSpan) + 3;
    for (let i = startIdx; i <= endIdx; i++) {
      if (Math.sin(i * 3.7) < -0.15) continue;
      const sx = i * treeSpan - parallaxX;
      const ty = getY(sx) + 4;
      const th = 22 + Math.abs(Math.cos(i * 2.1)) * 18;
      this._drawPineTree(ctx, sx, ty, th, b.midTree, b.midTree, null, 1.5);
    }
  }

  _drawNearMeadows(ctx, w, h, camX, camY) {
    const b = this.biome;
    const parallaxX = camX * 19;
    const baseY = h * 0.81 + Math.max(-42, Math.min(68, camY * 4.2));
    const step = 18;

    const getY = (sx) => {
      const u = (sx + parallaxX) * 0.0052;
      return baseY - Math.sin(u + 0.9) * 28 - Math.cos(u * 1.9) * 14;
    };

    ctx.beginPath();
    ctx.moveTo(-10, h + 10);
    for (let sx = -10; sx <= w + step; sx += step) {
      ctx.lineTo(sx, getY(sx));
    }
    ctx.lineTo(w + step, h + 10);
    ctx.closePath();
    ctx.fillStyle = b.nearHill;
    ctx.fill();

    // Outline
    ctx.beginPath();
    for (let sx = -10; sx <= w + step; sx += step) {
      const y = getY(sx);
      if (sx === -10) ctx.moveTo(sx, y);
      else ctx.lineTo(sx, y);
    }
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = b.outline;
    ctx.stroke();

    // Occasional tiered pine trees & alpine barns
    const slotSpan = 128;
    const startIdx = Math.floor(parallaxX / slotSpan) - 1;
    const endIdx = startIdx + Math.ceil(w / slotSpan) + 3;
    for (let i = startIdx; i <= endIdx; i++) {
      const sx = i * slotSpan - parallaxX + 32;
      const ty = getY(sx) + 6;
      const hash = Math.abs(Math.sin(i * 5.31 + 0.8));

      if (hash > 0.86) {
        // Cute tiny alpine barn
        this._drawAlpineBarn(ctx, sx, ty - 2, 0.78 + (hash - 0.86) * 1.2);
      } else if (hash > 0.28) {
        const th = 30 + (hash * 22);
        this._drawPineTree(ctx, sx, ty, th, b.nearTree, b.nearTreeLight, b.trunk, 2.0);
      }
    }
  }

  _drawPineTree(ctx, x, baseY, height, darkCol, lightCol, trunkCol, outlineW) {
    const b = this.biome;
    if (trunkCol) {
      const tw = Math.max(4, height * 0.14);
      const th = height * 0.22;
      ctx.fillStyle = trunkCol;
      ctx.strokeStyle = b.outline;
      ctx.lineWidth = outlineW;
      ctx.fillRect(x - tw * 0.5, baseY - th * 0.4, tw, th);
      ctx.strokeRect(x - tw * 0.5, baseY - th * 0.4, tw, th);
    }

    for (let t = 0; t < 3; t++) {
      const w = (height * 0.46) * (1 - t * 0.21);
      const y0 = baseY - t * height * 0.25;
      const y1 = y0 - height * 0.44;
      ctx.beginPath();
      ctx.moveTo(x - w, y0);
      ctx.lineTo(x, y1);
      ctx.lineTo(x + w, y0);
      ctx.closePath();
      ctx.fillStyle = darkCol;
      ctx.fill();

      // Sunlit left facet
      ctx.beginPath();
      ctx.moveTo(x - w, y0);
      ctx.lineTo(x, y1);
      ctx.lineTo(x, y0);
      ctx.closePath();
      ctx.fillStyle = lightCol;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(x - w, y0);
      ctx.lineTo(x, y1);
      ctx.lineTo(x + w, y0);
      ctx.closePath();
      ctx.lineWidth = outlineW;
      ctx.strokeStyle = b.outline;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
  }

  _drawAlpineBarn(ctx, x, baseY, s) {
    const b = this.biome;
    const bw = 34 * s;
    const bh = 20 * s;
    ctx.save();
    ctx.translate(x, baseY);

    ctx.fillStyle = b.barnWall;
    ctx.strokeStyle = b.outline;
    ctx.lineWidth = 2;
    ctx.fillRect(-bw * 0.5, -bh, bw, bh);
    ctx.strokeRect(-bw * 0.5, -bh, bw, bh);

    // Pitched roof
    ctx.beginPath();
    ctx.moveTo(-bw * 0.62, -bh + 2);
    ctx.lineTo(0, -bh - 14 * s);
    ctx.lineTo(bw * 0.62, -bh + 2);
    ctx.closePath();
    ctx.fillStyle = b.barnRoof;
    ctx.fill();
    ctx.stroke();

    // Door
    ctx.fillStyle = '#fff5e4';
    ctx.fillRect(-5 * s, -11 * s, 10 * s, 11 * s);
    ctx.strokeRect(-5 * s, -11 * s, 10 * s, 11 * s);

    ctx.restore();
  }

  _drawTerrain(ctx, w, h, chunks, toX, toY) {
    if (!chunks.length) return;
    const b = this.biome;
    const ppm = this.pixelsPerMeter;

    // Stitch all visible chunk points cleanly (avoiding duplicate seam vertices)
    const pts = [];
    for (let c = 0; c < chunks.length; c++) {
      const cp = chunks[c].points;
      const startI = c === 0 ? 0 : 1;
      for (let i = startI; i < cp.length; i++) {
        const sx = toX(cp[i].x);
        if (sx < -120 || sx > w + 120) continue;
        pts.push({ wx: cp[i].x, wy: cp[i].y, sx, sy: toY(cp[i].y) });
      }
    }
    if (pts.length < 2) return;

    // 1. Main soil fill
    ctx.beginPath();
    ctx.moveTo(pts[0].sx, h + 20);
    for (let i = 0; i < pts.length; i++) ctx.lineTo(pts[i].sx, pts[i].sy);
    ctx.lineTo(pts[pts.length - 1].sx, h + 20);
    ctx.closePath();
    ctx.fillStyle = b.soilMain;
    ctx.fill();

    // 2. Deep subsoil layer
    const deepOffset = 1.9 * ppm;
    ctx.beginPath();
    ctx.moveTo(pts[0].sx, h + 20);
    for (let i = 0; i < pts.length; i++) {
      const wave = Math.sin(pts[i].wx * 0.45) * 0.25 * ppm;
      ctx.lineTo(pts[i].sx, pts[i].sy + deepOffset + wave);
    }
    ctx.lineTo(pts[pts.length - 1].sx, h + 20);
    ctx.closePath();
    ctx.fillStyle = b.soilDeep;
    ctx.fill();

    // 3. Embedded pebbles
    ctx.lineWidth = Math.max(1.5, ppm * 0.045);
    ctx.strokeStyle = b.outline;
    for (const chunk of chunks) {
      for (const pb of chunk.pebbles) {
        const sx = toX(pb.x);
        const sy = toY(pb.y);
        if (sx < -40 || sx > w + 40 || sy > h + 40) continue;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(-pb.rot);
        ctx.beginPath();
        ctx.ellipse(0, 0, pb.rx * ppm, pb.ry * ppm, 0, 0, Math.PI * 2);
        ctx.fillStyle = pb.light ? b.pebbleLight : b.pebbleDark;
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // 4. Grass edge band with scalloped underside
    const grassDepth = 0.52 * ppm;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      if (i === 0) ctx.moveTo(pts[i].sx, pts[i].sy);
      else ctx.lineTo(pts[i].sx, pts[i].sy);
    }
    for (let i = pts.length - 1; i >= 0; i--) {
      const scallop = Math.sin(pts[i].wx * 1.4) * 0.11 * ppm;
      ctx.lineTo(pts[i].sx, pts[i].sy + grassDepth + scallop);
    }
    ctx.closePath();
    ctx.fillStyle = b.grassTop;
    ctx.fill();

    // Grass shadow rim along bottom of grass strip
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const scallop = Math.sin(pts[i].wx * 1.4) * 0.11 * ppm;
      const y = pts[i].sy + grassDepth + scallop;
      if (i === 0) ctx.moveTo(pts[i].sx, y);
      else ctx.lineTo(pts[i].sx, y);
    }
    ctx.lineWidth = Math.max(2.5, ppm * 0.08);
    ctx.strokeStyle = b.grassShadow;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Grass bright top highlight
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const y = pts[i].sy + Math.max(2, ppm * 0.1);
      if (i === 0) ctx.moveTo(pts[i].sx, y);
      else ctx.lineTo(pts[i].sx, y);
    }
    ctx.lineWidth = Math.max(3, ppm * 0.13);
    ctx.strokeStyle = b.grassHighlight;
    ctx.stroke();

    // 5. Little grass tufts along the ridge
    ctx.strokeStyle = b.outline;
    ctx.lineWidth = Math.max(1.6, ppm * 0.045);
    ctx.fillStyle = b.grassTop;
    for (const chunk of chunks) {
      for (const tf of chunk.grassTufts) {
        const sx = toX(tf.x);
        const sy = toY(tf.y);
        if (sx < -30 || sx > w + 30) continue;
        const s = tf.scale * ppm * 0.22;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(-Math.atan(tf.slope));
        for (let j = 0; j < tf.blades; j++) {
          const ox = (j - (tf.blades - 1) * 0.5) * s * 0.7;
          ctx.beginPath();
          ctx.moveTo(ox - s * 0.26, 2);
          ctx.lineTo(ox + (j === 1 ? s * 0.12 : -s * 0.18), -s * (j === 1 ? 1.55 : 1.15));
          ctx.lineTo(ox + s * 0.26, 2);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // 6. Crisp comic outline along surface crest
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      if (i === 0) ctx.moveTo(pts[i].sx, pts[i].sy);
      else ctx.lineTo(pts[i].sx, pts[i].sy);
    }
    ctx.lineWidth = Math.max(3, ppm * 0.095);
    ctx.strokeStyle = b.outline;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  _drawSigns(ctx, chunks, toX, toY) {
    const b = this.biome;
    const ppm = this.pixelsPerMeter;

    for (const chunk of chunks) {
      for (const sign of chunk.signs) {
        const sx = toX(sign.x);
        const sy = toY(sign.y);
        if (sx < -120 || sx > this.width + 120) continue;

        ctx.save();
        ctx.translate(sx, sy);
        ctx.strokeStyle = b.outline;
        ctx.lineWidth = Math.max(2, ppm * 0.06);
        ctx.lineJoin = 'round';

        if (sign.kind === 'start') {
          // Festive START banner post
          const postH = 2.8 * ppm;
          const postW = 0.2 * ppm;
          ctx.fillStyle = b.signWood;
          ctx.fillRect(-postW * 0.5, -postH, postW, postH + 4);
          ctx.strokeRect(-postW * 0.5, -postH, postW, postH + 4);

          const bw = 1.65 * ppm;
          const bh = 0.62 * ppm;
          ctx.fillStyle = b.gateBanner;
          ctx.beginPath();
          ctx.roundRect(-bw * 0.5, -postH - bh * 0.2, bw, bh, 6);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#fffdf7';
          ctx.font = `900 ${Math.max(10, Math.round(ppm * 0.34))}px system-ui, -apple-system, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('START', 0, -postH + bh * 0.3);
        } else {
          // Wooden distance marker sign (100 m, 200 m, ...)
          const postH = 2.0 * ppm;
          const postW = 0.16 * ppm;
          ctx.fillStyle = b.signWoodDark;
          ctx.fillRect(-postW * 0.5, -postH, postW, postH + 3);
          ctx.strokeRect(-postW * 0.5, -postH, postW, postH + 3);

          const bw = 1.75 * ppm;
          const bh = 0.68 * ppm;
          ctx.fillStyle = b.signWood;
          ctx.beginPath();
          ctx.roundRect(-bw * 0.5, -postH - bh * 0.25, bw, bh, 5);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = b.signText;
          ctx.font = `900 ${Math.max(10, Math.round(ppm * 0.34))}px system-ui, -apple-system, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(sign.label, 0, -postH + bh * 0.09);
        }

        ctx.restore();
      }
    }
  }

  _drawCollectibles(ctx, chunks, toX, toY) {
    const b = this.biome;
    const ppm = this.pixelsPerMeter;

    for (const chunk of chunks) {
      // Coins
      for (const coin of chunk.coins) {
        if (coin.collected) continue;
        const bob = Math.sin(this.time * 4.2 + coin.phase) * 0.12;
        const sx = toX(coin.x);
        const sy = toY(coin.y + bob);
        if (sx < -60 || sx > this.width + 60) continue;

        const r = (coin.value >= 100 ? 0.44 : coin.value >= 25 ? 0.40 : 0.36) * ppm;
        const spin = 0.72 + 0.28 * Math.abs(Math.cos(this.time * 2.8 + coin.phase));
        const palette = coin.value >= 100 ? b.coin100 : coin.value >= 25 ? b.coin25 : b.coin5;

        ctx.save();
        ctx.translate(sx, sy);
        ctx.scale(spin, 1);

        // Outer rim
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fillStyle = palette.fill;
        ctx.fill();
        ctx.lineWidth = Math.max(2, ppm * 0.065);
        ctx.strokeStyle = b.outline;
        ctx.stroke();

        // Inner bevel
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
        ctx.fillStyle = palette.inner;
        ctx.fill();
        ctx.lineWidth = Math.max(1.2, ppm * 0.035);
        ctx.strokeStyle = palette.rim;
        ctx.stroke();

        // Numeric value
        ctx.fillStyle = palette.text;
        ctx.font = `900 ${Math.max(8, Math.round(r * (coin.value >= 100 ? 0.72 : 0.88)))}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(coin.value), 0, 1);

        ctx.restore();
      }

      // Fuel canisters (bold red Jerrycan with warm pulsing aura)
      for (const fuel of chunk.fuels) {
        if (fuel.collected) continue;
        const bob = Math.sin(this.time * 3.5 + fuel.x * 0.3) * 0.14;
        const sx = toX(fuel.x);
        const sy = toY(fuel.y + bob);
        if (sx < -80 || sx > this.width + 80) continue;

        const w = 0.82 * ppm;
        const h = 0.96 * ppm;
        const pulse = 1 + 0.12 * Math.sin(this.time * 5.2);

        ctx.save();
        ctx.translate(sx, sy);

        // Soft glowing aura so player spots fuel from afar
        ctx.beginPath();
        ctx.arc(0, 0, w * 0.95 * pulse, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 214, 102, 0.28)';
        ctx.fill();

        ctx.lineWidth = Math.max(2.2, ppm * 0.07);
        ctx.strokeStyle = b.outline;
        ctx.lineJoin = 'round';

        // Nozzle cap
        ctx.fillStyle = b.fuelCap;
        ctx.beginPath();
        ctx.roundRect(w * 0.12, -h * 0.62, w * 0.24, h * 0.2, 3);
        ctx.fill();
        ctx.stroke();

        // Main Jerrycan body
        ctx.fillStyle = b.fuelRed;
        ctx.beginPath();
        ctx.roundRect(-w * 0.5, -h * 0.45, w, h * 0.92, Math.max(4, ppm * 0.12));
        ctx.fill();
        ctx.stroke();

        // Top handle cutout bar
        ctx.fillStyle = b.fuelHighlight;
        ctx.beginPath();
        ctx.roundRect(-w * 0.36, -h * 0.35, w * 0.42, h * 0.14, 3);
        ctx.fill();
        ctx.stroke();

        // Crisp embossed X / drop badge
        ctx.fillStyle = b.fuelCross;
        ctx.beginPath();
        ctx.moveTo(0, -h * 0.04);
        ctx.bezierCurveTo(w * 0.22, h * 0.14, w * 0.16, h * 0.34, 0, h * 0.34);
        ctx.bezierCurveTo(-w * 0.16, h * 0.34, -w * 0.22, h * 0.14, 0, -h * 0.04);
        ctx.fill();
        ctx.stroke();

        ctx.restore();
      }
    }
  }

  _drawCoilSpring(ctx, x1, y1, x2, y2, width, coils) {
    const b = this.biome;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 2) return;
    const nx = -dy / len;
    const ny = dx / len;

    ctx.beginPath();
    ctx.moveTo(x1, y1);
    for (let i = 1; i <= coils; i++) {
      const t = i / (coils + 1);
      const side = i % 2 === 0 ? 1 : -1;
      ctx.lineTo(x1 + dx * t + nx * width * side, y1 + dy * t + ny * width * side);
    }
    ctx.lineTo(x2, y2);

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(5.5, width * 1.15);
    ctx.strokeStyle = b.outline;
    ctx.stroke();

    ctx.lineWidth = Math.max(2.6, width * 0.55);
    ctx.strokeStyle = '#ffd166';
    ctx.stroke();
  }

  _drawVehicle(ctx, snap, toX, toY, state) {
    const b = this.biome;
    const v = snap.vehicle;
    const ppm = this.pixelsPerMeter;
    const outlineW = Math.max(2.4, ppm * 0.075);

    const cx = toX(snap.chassis.x);
    const cy = toY(snap.chassis.y);
    const rwx = toX(snap.rearWheel.x);
    const rwy = toY(snap.rearWheel.y);
    const fwx = toX(snap.frontWheel.x);
    const fwy = toY(snap.frontWheel.y);

    // 1. Live coil suspension springs behind wheels & chassis
    this._drawCoilSpring(
      ctx,
      toX(snap.rearWheel.mountX),
      toY(snap.rearWheel.mountY),
      rwx,
      rwy,
      ppm * 0.14,
      5
    );
    this._drawCoilSpring(
      ctx,
      toX(snap.frontWheel.mountX),
      toY(snap.frontWheel.mountY),
      fwx,
      fwy,
      ppm * 0.14,
      5
    );

    // 2. Chassis + Rollbar + Driver torso (in chassis local frame, note Canvas Y is flipped so rotate by -angle)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-snap.chassis.angle);
    ctx.strokeStyle = b.outline;
    ctx.lineWidth = outlineW;
    ctx.lineJoin = 'round';

    const hw = v.halfWidth * ppm;
    const hh = v.halfHeight * ppm;

    // Dark wheel-well arches
    ctx.fillStyle = '#20262e';
    for (const wxLocal of [v.rearWheelX * ppm, v.frontWheelX * ppm]) {
      ctx.beginPath();
      ctx.arc(wxLocal, hh * 0.72, v.wheelRadius * ppm * 1.12, Math.PI, 0);
      ctx.fill();
    }

    // Exhaust pipe sticking out behind
    ctx.fillStyle = '#73808f';
    ctx.beginPath();
    ctx.roundRect(-hw - ppm * 0.22, -ppm * 0.04, ppm * 0.34, ppm * 0.16, 3);
    ctx.fill();
    ctx.stroke();

    // Driver scarf trailing dynamically with speed
    const flutter = Math.sin(this.time * 16) * (0.04 + Math.min(0.14, snap.chassis.speed * 0.008));
    const scarfLen = ppm * (0.45 + Math.min(0.32, snap.chassis.speed * 0.015));
    ctx.fillStyle = b.driverScarf;
    ctx.beginPath();
    ctx.moveTo(-ppm * 0.32, -hh - ppm * 0.36);
    ctx.lineTo(-ppm * 0.32 - scarfLen, -hh - ppm * (0.42 + flutter));
    ctx.lineTo(-ppm * 0.32 - scarfLen * 0.88, -hh - ppm * (0.24 - flutter));
    ctx.lineTo(-ppm * 0.32, -hh - ppm * 0.18);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Roll bar behind cockpit
    ctx.beginPath();
    ctx.moveTo(-hw * 0.82, -hh + 2);
    ctx.lineTo(-hw * 0.65, -hh - ppm * 0.82);
    ctx.lineTo(-hw * 0.18, -hh - ppm * 0.82);
    ctx.lineWidth = Math.max(8, ppm * 0.24);
    ctx.strokeStyle = b.outline;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.lineWidth = Math.max(3.5, ppm * 0.11);
    ctx.strokeStyle = b.jeepRollbar;
    ctx.stroke();

    // Driver torso inside open cockpit
    ctx.lineWidth = outlineW;
    ctx.strokeStyle = b.outline;
    ctx.fillStyle = b.driverSuit;
    ctx.beginPath();
    ctx.roundRect(-ppm * 0.42, -hh - ppm * 0.48, ppm * 0.42, ppm * 0.56, 6);
    ctx.fill();
    ctx.stroke();

    // Steering wheel column & arm
    ctx.beginPath();
    ctx.moveTo(ppm * 0.32, -hh + 2);
    ctx.lineTo(ppm * 0.18, -hh - ppm * 0.32);
    ctx.lineWidth = Math.max(4, ppm * 0.1);
    ctx.strokeStyle = b.outline;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(-ppm * 0.1, -hh - ppm * 0.28);
    ctx.lineTo(ppm * 0.16, -hh - ppm * 0.3);
    ctx.lineWidth = Math.max(5, ppm * 0.14);
    ctx.strokeStyle = b.driverSuit;
    ctx.stroke();

    // Slanted windshield
    ctx.beginPath();
    ctx.moveTo(hw * 0.32, -hh + 2);
    ctx.lineTo(hw * 0.12, -hh - ppm * 0.64);
    ctx.lineWidth = Math.max(7.5, ppm * 0.22);
    ctx.strokeStyle = b.outline;
    ctx.stroke();
    ctx.lineWidth = Math.max(3.2, ppm * 0.095);
    ctx.strokeStyle = b.jeepGlass;
    ctx.stroke();

    // Main Jeep Body Polygon (bold comic red)
    ctx.lineWidth = outlineW;
    ctx.strokeStyle = b.outline;
    const drawBodyPath = () => {
      ctx.beginPath();
      ctx.moveTo(-hw, hh * 0.85);
      ctx.lineTo(-hw, -hh * 0.92);
      ctx.lineTo(-hw * 0.78, -hh * 1.12);
      ctx.lineTo(-hw * 0.35, -hh * 0.92);
      ctx.lineTo(hw * 0.28, -hh * 0.98);
      ctx.lineTo(hw * 0.88, -hh * 0.85);
      ctx.lineTo(hw * 1.03, -hh * 0.22);
      ctx.lineTo(hw, hh * 0.88);
      ctx.closePath();
    };

    drawBodyPath();
    ctx.fillStyle = b.jeepBody;
    ctx.fill();

    // Golden racing stripe clipped inside chassis
    ctx.save();
    drawBodyPath();
    ctx.clip();
    ctx.fillStyle = b.jeepStripe;
    ctx.fillRect(-hw, -hh * 0.06, hw * 2.1, hh * 0.48);
    // Hood highlight
    ctx.fillStyle = b.jeepHighlight;
    ctx.fillRect(hw * 0.28, -hh * 0.96, hw * 0.66, hh * 0.34);
    ctx.restore();

    // Re-stroke outer chassis border crisply
    drawBodyPath();
    ctx.stroke();

    // Front headlight
    ctx.fillStyle = '#fff3a0';
    ctx.beginPath();
    ctx.arc(hw * 0.95, -hh * 0.38, ppm * 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Small rear brake/tail light
    ctx.fillStyle = '#ff9a9e';
    ctx.fillRect(-hw - 2, -hh * 0.56, ppm * 0.1, ppm * 0.2);
    ctx.strokeRect(-hw - 2, -hh * 0.56, ppm * 0.1, ppm * 0.2);

    ctx.restore();

    // 3. Wobbling Driver Helmet rendered at exact physics driverHead body transform
    const hx = toX(snap.head.x);
    const hy = toY(snap.head.y);
    const hr = v.headRadius * ppm;

    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(-snap.head.angle);
    ctx.strokeStyle = b.outline;
    ctx.lineWidth = outlineW;

    // Helmet shell
    ctx.beginPath();
    ctx.arc(0, 0, hr, 0, Math.PI * 2);
    ctx.fillStyle = b.driverHelmet;
    ctx.fill();
    ctx.stroke();

    // Red top helmet stripe
    ctx.beginPath();
    ctx.arc(0, 0, hr * 0.96, -Math.PI * 0.85, -Math.PI * 0.2);
    ctx.lineTo(hr * 0.18, -hr * 0.22);
    ctx.lineTo(-hr * 0.55, -hr * 0.12);
    ctx.closePath();
    ctx.fillStyle = b.jeepBody;
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, outlineW * 0.65);
    ctx.stroke();

    // Visor (turns into X-eyes on neck-break!)
    if (snap.crashed && state === 'gameover') {
      ctx.strokeStyle = b.jeepBody;
      ctx.lineWidth = Math.max(2, ppm * 0.07);
      const ex = hr * 0.34;
      const ey = -hr * 0.05;
      const es = hr * 0.19;
      ctx.beginPath();
      ctx.moveTo(ex - es, ey - es);
      ctx.lineTo(ex + es, ey + es);
      ctx.moveTo(ex + es, ey - es);
      ctx.lineTo(ex - es, ey + es);
      ctx.stroke();
    } else {
      ctx.fillStyle = b.driverVisor;
      ctx.beginPath();
      ctx.roundRect(hr * 0.06, -hr * 0.28, hr * 0.72, hr * 0.44, 4);
      ctx.fill();
      ctx.lineWidth = Math.max(1.5, outlineW * 0.65);
      ctx.strokeStyle = b.outline;
      ctx.stroke();
      // Visor specular glint
      ctx.fillStyle = '#9be0ff';
      ctx.fillRect(hr * 0.18, -hr * 0.18, hr * 0.3, hr * 0.12);
    }

    ctx.restore();

    // Circling comic stars if crashed by neck-break
    if (snap.crashed && state === 'gameover') {
      for (let i = 0; i < 3; i++) {
        const a = this.time * 5 + (i * Math.PI * 2) / 3;
        const sx = hx + Math.cos(a) * hr * 1.45;
        const sy = hy - hr * 1.1 + Math.sin(a) * hr * 0.38;
        ctx.fillStyle = '#ffd166';
        ctx.strokeStyle = b.outline;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(sx, sy, Math.max(3, ppm * 0.11), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 4. Knobby Off-Road Wheels (subtle tire-pressure squish when grounded)
    this._drawWheel(ctx, rwx, rwy, v.wheelRadius * ppm, snap.rearWheel.angle, snap.rearWheel.grounded, snap.chassis.angle);
    this._drawWheel(ctx, fwx, fwy, v.wheelRadius * ppm, snap.frontWheel.angle, snap.frontWheel.grounded, snap.chassis.angle);
  }

  _drawWheel(ctx, sx, sy, radius, wheelAngle, grounded, chassisAngle) {
    const b = this.biome;
    const outlineW = Math.max(2.2, radius * 0.14);

    ctx.save();
    ctx.translate(sx, sy);

    // Subtle tire-pressure squish when grounded
    if (grounded) {
      ctx.rotate(-chassisAngle);
      ctx.scale(1.045, 0.94);
      ctx.rotate(chassisAngle);
    }

    ctx.rotate(-wheelAngle);
    ctx.strokeStyle = b.outline;
    ctx.lineWidth = Math.max(1.5, outlineW * 0.7);

    // Outer tread knobs
    const knobs = 10;
    for (let i = 0; i < knobs; i++) {
      const a = (i / knobs) * Math.PI * 2;
      const kx = Math.cos(a) * (radius * 0.96);
      const ky = Math.sin(a) * (radius * 0.96);
      ctx.beginPath();
      ctx.arc(kx, ky, radius * 0.19, 0, Math.PI * 2);
      ctx.fillStyle = b.jeepTire;
      ctx.fill();
      ctx.stroke();
    }

    // Rubber tire body
    ctx.lineWidth = outlineW;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.92, 0, Math.PI * 2);
    ctx.fillStyle = b.jeepTire;
    ctx.fill();
    ctx.stroke();

    // Sidewall highlight ring
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.68, 0, Math.PI * 2);
    ctx.fillStyle = b.jeepTireLight;
    ctx.fill();

    // Alloy rim
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.50, 0, Math.PI * 2);
    ctx.fillStyle = b.jeepRim;
    ctx.fill();
    ctx.stroke();

    // 5 spokes
    ctx.lineWidth = Math.max(2, radius * 0.12);
    ctx.strokeStyle = '#6c7c8e';
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * radius * 0.44, Math.sin(a) * radius * 0.44);
      ctx.stroke();
    }

    // Center red hub cap
    ctx.lineWidth = Math.max(1.5, outlineW * 0.65);
    ctx.strokeStyle = b.outline;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.19, 0, Math.PI * 2);
    ctx.fillStyle = b.jeepHub;
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  _drawParticles(ctx, toX, toY) {
    const b = this.biome;
    const ppm = this.pixelsPerMeter;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      const alpha = Math.max(0, Math.min(1, p.life / p.maxLife));
      const sx = toX(p.x);
      const sy = toY(p.y);
      const r = Math.max(1.5, p.radius * ppm);

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = p.color;
      ctx.fill();
      if (p.outline) {
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = b.outline;
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawPopups(ctx, toX, toY) {
    const b = this.biome;
    const ppm = this.pixelsPerMeter;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < this.popups.length; i++) {
      const pop = this.popups[i];
      const alpha = Math.max(0, Math.min(1, pop.life / pop.maxLife));
      const sx = toX(pop.x);
      const sy = toY(pop.y);
      const fontSize = Math.max(14, Math.round(ppm * 0.48));
      ctx.globalAlpha = alpha;
      ctx.font = `900 ${fontSize}px system-ui, -apple-system, sans-serif`;
      ctx.lineWidth = 4;
      ctx.strokeStyle = b.outline;
      ctx.strokeText(pop.text, sx, sy);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, sx, sy);
    }
    ctx.restore();
  }
}

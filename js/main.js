/**
 * Ridge Rush — Main Fixed-Timestep Game Loop, States & HUD Orchestration
 */

import { CONFIG } from './config.js';
import {
  loadProgress,
  addBankCoins,
  recordBestDistance,
  incrementTotalFlips,
  setMutedPreference,
} from './storage.js';
import { SoundEngine } from './audio.js';
import { InputController } from './input.js';
import { TerrainManager, generateRandomSeed } from './terrain.js';
import { PhysicsWorld } from './physics.js';
import { GameRenderer } from './renderer.js';

function reportFatalError(title, err) {
  const details = err && err.stack ? `${err.message}\n\n${err.stack}` : String(err);
  if (typeof window.__showRidgeRushError === 'function') {
    window.__showRidgeRushError(title, details);
  }
}

function getInitialSeed() {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('seed');
    if (raw) {
      const parsed = Math.abs(parseInt(raw, 10));
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  } catch {
    // Ignore URL parsing issues
  }
  return generateRandomSeed();
}

function pickRandom(list) {
  if (!Array.isArray(list) || !list.length) return '';
  return list[Math.floor(Math.random() * list.length)];
}

class RidgeRushApp {
  constructor() {
    if (!window.planck) {
      reportFatalError(
        'Planck.js fehlt',
        'window.planck wurde nicht gefunden. Stelle sicher, dass ./lib/planck.min.js geladen wird.\n\nDownload: https://github.com/piqnt/planck.js (dist/planck.min.js -> ./lib/planck.min.js)'
      );
      return;
    }

    // Grab DOM references
    this.canvas = document.getElementById('game-canvas');
    this.hud = document.getElementById('hud');
    this.overlayStart = document.getElementById('overlay-start');
    this.overlayPause = document.getElementById('overlay-pause');
    this.overlayGameOver = document.getElementById('overlay-gameover');
    this.toastContainer = document.getElementById('toast-container');

    this.elFuelWidget = document.getElementById('fuel-widget');
    this.elFuelFill = document.getElementById('fuel-fill');
    this.elFuelPct = document.getElementById('fuel-pct');
    this.elCoins = document.getElementById('hud-coins');
    this.elDistance = document.getElementById('hud-distance');
    this.elBest = document.getElementById('hud-best');
    this.elSeed = document.getElementById('hud-seed');
    this.elSpeed = document.getElementById('hud-speed');
    this.elTachoArc = document.getElementById('tacho-arc');
    this.elTachoNeedle = document.getElementById('tacho-needle');

    this.elStartBest = document.getElementById('start-best');
    this.elStartCoins = document.getElementById('start-coins');
    this.elStartSeed = document.getElementById('start-seed');
    this.elPauseSeed = document.getElementById('pause-seed');

    this.elGoRecord = document.getElementById('gameover-record');
    this.elGoReason = document.getElementById('gameover-reason');
    this.elGoQuote = document.getElementById('gameover-quote');
    this.elGoDistance = document.getElementById('go-distance');
    this.elGoBest = document.getElementById('go-best');
    this.elGoRunCoins = document.getElementById('go-run-coins');
    this.elGoTotalCoins = document.getElementById('go-total-coins');
    this.elGoFlips = document.getElementById('go-flips');
    this.elGoSeed = document.getElementById('go-seed');

    this.btnMute = document.getElementById('btn-mute');
    this.btnStartMute = document.getElementById('btn-start-mute');
    this.btnPauseMute = document.getElementById('btn-pause-mute');
    this.btnPause = document.getElementById('btn-pause');

    // Persistent player progress
    this.progress = loadProgress();

    // Core subsystems
    this.sound = new SoundEngine(this.progress.muted);
    this.renderer = new GameRenderer(this.canvas, CONFIG.defaultBiome);
    this.input = new InputController({
      brakeEl: document.getElementById('pedal-brake'),
      gasEl: document.getElementById('pedal-gas'),
      onAction: (action) => this._handleAction(action),
      onFirstInteraction: () => this.sound.unlock(),
    });

    // Game state
    this.state = 'start'; // 'start' | 'playing' | 'paused' | 'gameover'
    this.seed = getInitialSeed();
    this.physics = null;
    this.terrain = null;
    this.snapshot = null;

    this.fuel = CONFIG.fuel.maxFuel;
    this.runCoins = 0;
    this.maxDistance = 0;
    this.runFlips = 0;
    this.isNewRecord = false;
    this.lowFuelBeepTimer = 0;
    this.outOfFuelStopTimer = 0;
    this.recordToastShown = false;

    // Fixed-timestep loop state
    this.rafId = 0;
    this.lastFrameTime = 0;
    this.accumulator = 0;
    this.hudTimer = 0;

    this._bindUI();
    this._setupWorld(this.seed);
    this._syncMuteButtons();
    this._syncStartOverlay();
    this._setState('start');
    this._registerServiceWorker();

    // Start loop
    this.lastFrameTime = performance.now();
    this.rafId = requestAnimationFrame((now) => this._loop(now));
  }

  _bindUI() {
    const click = (id, fn) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('click', () => {
        this.sound.unlock();
        this.sound.playClick();
        fn();
      });
    };

    click('btn-start', () => this.startGame());
    click('btn-seed-reroll', () => this.rerollSeed(false));
    click('btn-start-mute', () => this.toggleMute());

    click('btn-mute', () => this.toggleMute());
    click('btn-pause', () => this.togglePause());

    click('btn-resume', () => this.resumeGame());
    click('btn-pause-restart', () => this.restartGame(false));
    click('btn-pause-new-seed', () => this.restartGame(true));
    click('btn-pause-mute', () => this.toggleMute());

    click('btn-restart', () => this.restartGame(false));
    click('btn-go-new-seed', () => this.restartGame(true));

    // Safe resize handling (no resize loops)
    window.addEventListener('resize', () => {
      this.renderer.resize();
    });

    // Auto-pause when rotating to portrait or hiding the tab
    if (window.matchMedia) {
      const mq = window.matchMedia('(orientation: portrait)');
      const onOrientChange = (e) => {
        if (e.matches && this.state === 'playing') {
          this.pauseGame();
        }
        setTimeout(() => this.renderer.resize(), 80);
      };
      if (mq.addEventListener) {
        mq.addEventListener('change', onOrientChange);
      } else if (mq.addListener) {
        mq.addListener(onOrientChange);
      }
    }

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.input.reset();
        if (this.state === 'playing') {
          this.pauseGame();
        }
        this.sound.updateEngine({ active: false });
      } else {
        this.lastFrameTime = performance.now();
        this.renderer.resize();
      }
    });
  }

  _handleAction(action) {
    if (action === 'mute') {
      this.toggleMute();
      return;
    }
    if (action === 'pause') {
      if (this.state === 'playing' || this.state === 'paused') {
        this.togglePause();
      }
      return;
    }
    if (action === 'restart') {
      if (this.state === 'playing' || this.state === 'paused' || this.state === 'gameover') {
        this.restartGame(false);
      } else if (this.state === 'start') {
        this.startGame();
      }
      return;
    }
    if (action === 'confirm') {
      if (this.state === 'start') {
        this.startGame();
      } else if (this.state === 'gameover') {
        this.restartGame(false);
      } else if (this.state === 'paused') {
        this.resumeGame();
      }
    }
  }

  _setupWorld(seed) {
    this.seed = seed;
    if (this.terrain && this.physics) {
      this.terrain.destroyAll(this.physics.world);
    }

    this.physics = new PhysicsWorld(CONFIG.defaultVehicle);
    this.terrain = new TerrainManager(seed, CONFIG.terrain, CONFIG.fuel, CONFIG.rewards);
    this.terrain.updateChunks(this.physics.world, this.physics.vehicle.startX);

    // Reset per-run counters
    this.fuel = CONFIG.fuel.maxFuel;
    this.runCoins = 0;
    this.maxDistance = 0;
    this.runFlips = 0;
    this.isNewRecord = false;
    this.lowFuelBeepTimer = 0;
    this.outOfFuelStopTimer = 0;
    this.recordToastShown = false;
    this.accumulator = 0;
    this.input.reset();

    if (this.toastContainer) this.toastContainer.innerHTML = '';

    // Settle initial resting frame cleanly
    this.physics.step(CONFIG.fixedDt, { gas: false, brake: false }, { outOfFuel: false, active: false });
    this.snapshot = this.physics.getSnapshot();
    this.renderer.resetCamera(this.snapshot);
    this._updateHud();
  }

  _setState(next) {
    this.state = next;
    this.overlayStart.hidden = next !== 'start';
    this.overlayPause.hidden = next !== 'paused';
    this.overlayGameOver.hidden = next !== 'gameover';
    this.hud.hidden = next === 'start';

    if (next !== 'playing') {
      this.input.reset();
      this.sound.updateEngine({ active: false });
    }
  }

  startGame() {
    this.sound.unlock();
    this._setupWorld(this.seed);
    this._setState('playing');
    this.lastFrameTime = performance.now();
  }

  restartGame(newSeed = false) {
    this.sound.unlock();
    const targetSeed = newSeed ? generateRandomSeed() : this.seed;
    this._setupWorld(targetSeed);
    this._syncStartOverlay();
    this._setState('playing');
    this.lastFrameTime = performance.now();
  }

  rerollSeed(keepPlaying = false) {
    const nextSeed = generateRandomSeed();
    this._setupWorld(nextSeed);
    this._syncStartOverlay();
    if (keepPlaying) {
      this._setState('playing');
    }
  }

  pauseGame() {
    if (this.state !== 'playing') return;
    if (this.elPauseSeed) this.elPauseSeed.textContent = String(this.seed);
    this._setState('paused');
  }

  resumeGame() {
    if (this.state !== 'paused') return;
    this._setState('playing');
    this.lastFrameTime = performance.now();
  }

  togglePause() {
    if (this.state === 'playing') this.pauseGame();
    else if (this.state === 'paused') this.resumeGame();
  }

  toggleMute() {
    const next = !this.sound.isMuted();
    this.sound.setMuted(next);
    setMutedPreference(next);
    this.progress.muted = next;
    this._syncMuteButtons();
  }

  _syncMuteButtons() {
    const muted = this.sound.isMuted();
    if (this.btnMute) {
      this.btnMute.classList.toggle('is-muted', muted);
      this.btnMute.setAttribute('aria-label', muted ? 'Ton einschalten' : 'Ton stummschalten');
    }
    const label = muted ? 'Ton: AUS' : 'Ton: AN';
    if (this.btnStartMute) this.btnStartMute.textContent = label;
    if (this.btnPauseMute) this.btnPauseMute.textContent = label;
  }

  _syncStartOverlay() {
    this.progress = loadProgress();
    if (this.elStartBest) this.elStartBest.textContent = `${this.progress.bestDistance} m`;
    if (this.elStartCoins) this.elStartCoins.textContent = String(this.progress.coins);
    if (this.elStartSeed) this.elStartSeed.textContent = String(this.seed);
    if (this.elPauseSeed) this.elPauseSeed.textContent = String(this.seed);
    if (this.elSeed) this.elSeed.textContent = String(this.seed);
  }

  _showToast(text, kind = '') {
    if (!this.toastContainer) return;
    // Keep at most 2 stacked toasts for crisp phone readability
    while (this.toastContainer.children.length >= 2) {
      this.toastContainer.removeChild(this.toastContainer.firstChild);
    }
    const el = document.createElement('div');
    el.className = kind ? `toast toast-${kind}` : 'toast';
    el.textContent = text;
    this.toastContainer.appendChild(el);
    setTimeout(() => {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 1400);
  }

  _triggerGameOver(reason) {
    if (this.state === 'gameover') return;
    this.sound.updateEngine({ active: false });

    const finalDist = Math.floor(this.maxDistance);
    const { bestDistance, isNewBest } = recordBestDistance(finalDist);
    this.progress = loadProgress();
    this.isNewRecord = this.isNewRecord || isNewBest;

    if (reason === 'neck') {
      this.sound.playCrash();
      this.renderer.addShake(CONFIG.physics.maxShake);
      this.elGoReason.textContent = 'GENICKBRUCH!';
      this.elGoQuote.textContent = pickRandom(CONFIG.messages.neck);
    } else {
      this.elGoReason.textContent = 'TANK LEER!';
      this.elGoQuote.textContent = pickRandom(CONFIG.messages.fuel);
    }

    this.elGoRecord.hidden = !this.isNewRecord;
    this.elGoDistance.textContent = `${finalDist} m`;
    this.elGoBest.textContent = `${bestDistance} m`;
    this.elGoRunCoins.textContent = String(this.runCoins);
    this.elGoTotalCoins.textContent = String(this.progress.coins);
    this.elGoFlips.textContent = String(this.runFlips);
    this.elGoSeed.textContent = String(this.seed);

    this._setState('gameover');
  }

  _stepSimulation(dt) {
    const controls = this.input.getState();
    const outOfFuel = this.fuel <= 0;

    // 1. Update terrain chunks safely outside world.step()
    if (this.snapshot) {
      this.terrain.updateChunks(this.physics.world, this.snapshot.chassis.x);
    }

    // 2. Step physics
    const events = this.physics.step(dt, controls, {
      outOfFuel,
      active: this.state === 'playing',
    });
    this.snapshot = this.physics.getSnapshot();

    // 3. Process physics events
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type === 'flip') {
        this.runFlips += 1;
        this.runCoins += ev.bonus;
        this.progress.coins = addBankCoins(ev.bonus);
        incrementTotalFlips(1);
        this.sound.playFlip();
        this.renderer.spawnCoinBurst(this.snapshot.chassis.x, this.snapshot.chassis.y + 1.0, ev.bonus);
        const label = ev.direction === 'back' ? `BACKFLIP! +${ev.bonus}` : `FRONTFLIP! +${ev.bonus}`;
        this._showToast(label, 'flip');
      } else if (ev.type === 'landing') {
        const intensity = Math.min(1, ev.impactImpulse / (CONFIG.physics.landingShakeImpulse * 2.1));
        if (intensity > 0.25) {
          this.sound.playLanding(intensity);
          this.renderer.spawnLandingDust(this.snapshot.chassis.x, this.snapshot.chassis.y - 0.85, intensity);
        }
        if (ev.impactImpulse > CONFIG.physics.landingShakeImpulse) {
          const shake = Math.min(CONFIG.physics.maxShake * 0.72, (ev.impactImpulse / CONFIG.physics.landingShakeImpulse) * 0.16);
          this.renderer.addShake(shake);
        }
        if (ev.airTime >= CONFIG.rewards.minAirTimeBonusSec) {
          const airBonus = Math.round(ev.airTime * CONFIG.rewards.airTimeBonusPerSec);
          this.runCoins += airBonus;
          this.progress.coins = addBankCoins(airBonus);
          this._showToast(`AIR TIME ${ev.airTime.toFixed(1)}s +${airBonus}`, 'air');
        }
      } else if (ev.type === 'neckBreak') {
        this._triggerGameOver('neck');
        return;
      }
    }

    // 4. Collect coins & fuel canisters
    this.terrain.checkCollectibles(this.snapshot.pickupPoints, {
      onCoin: (coin) => {
        this.runCoins += coin.value;
        this.progress.coins = addBankCoins(coin.value);
        this.sound.playCoin(coin.value);
        this.renderer.spawnCoinBurst(coin.x, coin.y, coin.value);
      },
      onFuel: (fuel) => {
        this.fuel = CONFIG.fuel.maxFuel;
        this.outOfFuelStopTimer = 0;
        this.sound.playFuel();
        this.renderer.spawnFuelBurst(fuel.x, fuel.y);
        this._showToast('TANK AUFGEFÜLLT!', 'fuel');
      },
    });

    // 5. Distance & Best record tracking
    const dist = Math.max(0, this.snapshot.chassis.x - this.physics.vehicle.startX);
    if (dist > this.maxDistance) {
      this.maxDistance = dist;
      const floored = Math.floor(dist);
      if (floored > this.progress.bestDistance && this.progress.bestDistance > 0 && !this.recordToastShown) {
        this.recordToastShown = true;
        this.isNewRecord = true;
        this._showToast('NEUER REKORD!', 'record');
      }
    }

    // 6. Fuel consumption & low-fuel warning
    const throttling = (controls.gas || controls.brake) && this.fuel > 0;
    const drainScale = 1 + this.maxDistance * CONFIG.fuel.distanceDrainScale;
    const drainRate =
      (CONFIG.fuel.baseDrainPerSec + (throttling ? CONFIG.fuel.throttleDrainPerSec : 0)) * drainScale;
    this.fuel = Math.max(0, this.fuel - drainRate * dt);

    if (this.fuel > 0 && this.fuel < CONFIG.fuel.lowThreshold) {
      this.lowFuelBeepTimer -= dt;
      if (this.lowFuelBeepTimer <= 0) {
        this.lowFuelBeepTimer = 1.05;
        this.sound.playLowFuelBeep();
      }
    }

    // 7. Out-of-fuel coasting check
    if (this.fuel <= 0) {
      if (this.snapshot.chassis.speed < CONFIG.physics.outOfFuelStopSpeed) {
        this.outOfFuelStopTimer += dt;
        if (this.outOfFuelStopTimer >= CONFIG.physics.outOfFuelStopGrace) {
          this._triggerGameOver('fuel');
          return;
        }
      } else {
        this.outOfFuelStopTimer = Math.max(0, this.outOfFuelStopTimer - dt * 1.5);
      }
    }

    // 8. Update engine synth
    this.sound.updateEngine({
      rpm: this.snapshot.rpm,
      throttle: throttling,
      active: true,
      outOfFuel: this.fuel <= 0,
    });
  }

  _updateHud() {
    if (!this.snapshot) return;

    const fuelPct = Math.round((this.fuel / CONFIG.fuel.maxFuel) * 100);
    const clampedPct = Math.max(0, Math.min(100, fuelPct));
    this.elFuelFill.style.width = `${clampedPct}%`;
    this.elFuelPct.textContent = `${clampedPct}%`;

    const isLow = this.fuel < CONFIG.fuel.lowThreshold;
    const isMid = !isLow && this.fuel < 55;
    this.elFuelWidget.classList.toggle('is-low', isLow);
    this.elFuelFill.classList.toggle('is-low', isLow);
    this.elFuelFill.classList.toggle('is-mid', isMid);

    this.elCoins.textContent = String(this.progress.coins);
    const distInt = Math.floor(this.maxDistance);
    this.elDistance.textContent = `${distInt} m`;
    this.elBest.textContent = `Best: ${Math.max(this.progress.bestDistance, distInt)} m`;
    this.elSeed.textContent = String(this.seed);

    // Compact RPM / Speed gauge
    const kmh = Math.min(180, Math.round(this.snapshot.chassis.speed * 3.6));
    this.elSpeed.textContent = String(kmh);
    const rpm = Math.max(0, Math.min(1, this.snapshot.rpm));
    const arcLen = 138.2;
    this.elTachoArc.setAttribute('stroke-dashoffset', (arcLen * (1 - rpm)).toFixed(1));
    this.elTachoArc.setAttribute('stroke', rpm > 0.82 ? '#e63946' : rpm > 0.58 ? '#ffbe3b' : '#56be44');
    const needleDeg = -90 + rpm * 180;
    this.elTachoNeedle.setAttribute('transform', `rotate(${needleDeg.toFixed(1)} 60 62)`);
  }

  _loop(now) {
    const rawDt = (now - this.lastFrameTime) / 1000;
    this.lastFrameTime = now;
    const frameDt = Math.max(0, Math.min(CONFIG.maxFrameDt, rawDt));

    if (this.state === 'playing') {
      this.accumulator += frameDt;
      const fixedDt = CONFIG.fixedDt;
      while (this.accumulator >= fixedDt) {
        this._stepSimulation(fixedDt);
        this.accumulator -= fixedDt;
        if (this.state !== 'playing') {
          this.accumulator = 0;
          break;
        }
      }
      this.renderer.updateEffects(frameDt, this.snapshot, { playing: true });
      this.renderer.updateCamera(frameDt, this.snapshot, this.terrain);

      this.hudTimer += frameDt;
      if (this.hudTimer >= 0.05) {
        this.hudTimer = 0;
        this._updateHud();
      }
    } else if (this.state === 'start') {
      // Gentle living Alpine scene on Start screen
      this.renderer.updateEffects(frameDt, this.snapshot, { playing: false });
      this.renderer.updateCamera(frameDt, this.snapshot, this.terrain);
    } else if (this.state === 'gameover') {
      this.renderer.updateEffects(frameDt, this.snapshot, { playing: false });
    }

    this.renderer.render({
      snapshot: this.snapshot,
      terrain: this.terrain,
      fuelRatio: this.fuel / CONFIG.fuel.maxFuel,
      state: this.state,
    });

    this.rafId = requestAnimationFrame((t) => this._loop(t));
  }

  _registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch((err) => {
        console.warn('Service Worker Registrierung übersprungen:', err);
      });
    });
  }
}

try {
  window.__ridgeRushApp = new RidgeRushApp();
} catch (err) {
  reportFatalError('Initialisierungsfehler', err);
}

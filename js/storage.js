/**
 * Ridge Rush — Persistent Storage Wrapper
 *
 * Safely persists coins, best distance, and audio mute state in localStorage
 * with try/catch guards and an in-memory fallback (e.g. Safari Private Mode).
 */

const STORAGE_KEY = 'ridge_rush_v1';

const DEFAULT_DATA = {
  coins: 0,
  bestDistance: 0,
  muted: false,
  totalFlips: 0,
};

let memoryFallback = { ...DEFAULT_DATA };
let cached = null;

function sanitize(raw) {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_DATA };
  }
  return {
    coins: Number.isFinite(raw.coins) && raw.coins >= 0 ? Math.floor(raw.coins) : 0,
    bestDistance:
      Number.isFinite(raw.bestDistance) && raw.bestDistance >= 0
        ? Math.floor(raw.bestDistance)
        : 0,
    muted: Boolean(raw.muted),
    totalFlips:
      Number.isFinite(raw.totalFlips) && raw.totalFlips >= 0
        ? Math.floor(raw.totalFlips)
        : 0,
  };
}

function readRaw() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return memoryFallback;
    }
    const text = window.localStorage.getItem(STORAGE_KEY);
    if (!text) return { ...DEFAULT_DATA };
    return sanitize(JSON.parse(text));
  } catch {
    return { ...memoryFallback };
  }
}

function writeRaw(data) {
  const clean = sanitize(data);
  memoryFallback = { ...clean };
  cached = { ...clean };
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
    }
  } catch {
    // Storage quota exceeded or blocked — keep running smoothly from memoryFallback
  }
  return { ...clean };
}

export function loadProgress() {
  if (!cached) {
    cached = readRaw();
  }
  return { ...cached };
}

export function saveProgress(patch) {
  const current = loadProgress();
  return writeRaw({ ...current, ...patch });
}

export function addBankCoins(delta) {
  if (!Number.isFinite(delta) || delta === 0) return loadProgress().coins;
  const current = loadProgress();
  const next = Math.max(0, Math.floor(current.coins + delta));
  writeRaw({ ...current, coins: next });
  return next;
}

export function recordBestDistance(meters) {
  const value = Math.max(0, Math.floor(meters));
  const current = loadProgress();
  if (value > current.bestDistance) {
    writeRaw({ ...current, bestDistance: value });
    return { bestDistance: value, isNewBest: true };
  }
  return { bestDistance: current.bestDistance, isNewBest: false };
}

export function incrementTotalFlips(count = 1) {
  const current = loadProgress();
  const next = current.totalFlips + Math.max(0, Math.floor(count));
  writeRaw({ ...current, totalFlips: next });
  return next;
}

export function setMutedPreference(muted) {
  const current = loadProgress();
  writeRaw({ ...current, muted: Boolean(muted) });
  return Boolean(muted);
}

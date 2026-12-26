/**
 * Ridge Rush — Keyboard & Multi-Touch Pointer Input Controller
 *
 * Uses per-pedal Sets of active pointerIds so simultaneous multi-touch
 * (pressing brake + gas or sliding off) never gets stuck.
 */

export class InputController {
  constructor({
    brakeEl = null,
    gasEl = null,
    onAction = null,
    onFirstInteraction = null,
  } = {}) {
    this.brakeEl = brakeEl;
    this.gasEl = gasEl;
    this.onAction = onAction;
    this.onFirstInteraction = onFirstInteraction;

    this.keys = new Set();
    this.brakePointers = new Set();
    this.gasPointers = new Set();
    this.hasInteracted = false;

    this._handlers = [];
    this._bindEvents();
    this._syncPedalClasses();
  }

  _notifyInteraction() {
    if (!this.hasInteracted) {
      this.hasInteracted = true;
      if (this.onFirstInteraction) this.onFirstInteraction();
    }
  }

  _listen(target, event, handler, options) {
    if (!target) return;
    target.addEventListener(event, handler, options);
    this._handlers.push([target, event, handler, options]);
  }

  _bindEvents() {
    // Keyboard controls
    this._listen(window, 'keydown', (e) => {
      this._notifyInteraction();
      const code = e.code;

      if (
        code === 'ArrowRight' ||
        code === 'ArrowLeft' ||
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'Space'
      ) {
        e.preventDefault();
      }

      if (!e.repeat) {
        if (code === 'KeyR' && this.onAction) {
          this.onAction('restart');
          return;
        }
        if ((code === 'KeyP' || code === 'Escape') && this.onAction) {
          this.onAction('pause');
          return;
        }
        if (code === 'KeyM' && this.onAction) {
          this.onAction('mute');
          return;
        }
        if ((code === 'Space' || code === 'Enter') && this.onAction) {
          this.onAction('confirm');
        }
      }

      this.keys.add(code);
      this._syncPedalClasses();
    });

    this._listen(window, 'keyup', (e) => {
      this.keys.delete(e.code);
      this._syncPedalClasses();
    });

    // Multi-touch pedal bindings via Pointer Events
    const bindPedal = (el, pointerSet) => {
      if (!el) return;
      this._listen(el, 'pointerdown', (e) => {
        e.preventDefault();
        this._notifyInteraction();
        pointerSet.add(e.pointerId);
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if capture is unsupported or already lost
        }
        this._syncPedalClasses();
      });

      const release = (e) => {
        if (pointerSet.delete(e.pointerId)) {
          this._syncPedalClasses();
        }
      };

      this._listen(el, 'pointerup', release);
      this._listen(el, 'pointercancel', release);
      this._listen(el, 'pointerleave', release);
      this._listen(el, 'lostpointercapture', release);
      this._listen(el, 'contextmenu', (e) => e.preventDefault());
    };

    bindPedal(this.brakeEl, this.brakePointers);
    bindPedal(this.gasEl, this.gasPointers);

    // Safety release on window pointerup/cancel, blur, and visibilitychange
    const releasePointerGlobal = (e) => {
      const changedBrake = this.brakePointers.delete(e.pointerId);
      const changedGas = this.gasPointers.delete(e.pointerId);
      if (changedBrake || changedGas) {
        this._syncPedalClasses();
      }
    };
    this._listen(window, 'pointerup', releasePointerGlobal);
    this._listen(window, 'pointercancel', releasePointerGlobal);
    this._listen(window, 'blur', () => this.reset());
    this._listen(document, 'visibilitychange', () => {
      if (document.hidden) this.reset();
    });
  }

  _syncPedalClasses() {
    const state = this.getState();
    if (this.brakeEl) {
      this.brakeEl.classList.toggle('is-pressed', state.brake);
    }
    if (this.gasEl) {
      this.gasEl.classList.toggle('is-pressed', state.gas);
    }
  }

  getState() {
    const gas =
      this.gasPointers.size > 0 ||
      this.keys.has('ArrowRight') ||
      this.keys.has('KeyD');
    const brake =
      this.brakePointers.size > 0 ||
      this.keys.has('ArrowLeft') ||
      this.keys.has('KeyA');
    return { gas, brake };
  }

  reset() {
    this.keys.clear();
    this.brakePointers.clear();
    this.gasPointers.clear();
    this._syncPedalClasses();
  }

  destroy() {
    for (const [target, event, handler, options] of this._handlers) {
      target.removeEventListener(event, handler, options);
    }
    this._handlers = [];
    this.reset();
  }
}

import { isFullscreenActive, isFullscreenSupported, toggleFullscreen } from './fullscreen';
import type { WeaponMode } from './weapon-mode';

export interface HudAim {
  x: number;
  y: number;
  active: boolean;
  kind: 'pointer' | 'stick';
}

export type HudDockStatus = 'docked' | 'docking' | 'flying';

export interface HudDockingState {
  distanceM: number;
  headingDeg: number;
  speedMps: number;
  speedThresholdMps: number;
  positionScore: number;
  headingScore: number;
  speedScore: number;
  aligned: boolean;
}

export interface HudState {
  mode: WeaponMode;
  cargo: number;
  /** Cargo already unloaded at the dock. */
  banked: number;
  dockStatus: HudDockStatus;
  /** Populated only while close enough to show docking alignment. */
  docking: HudDockingState | null;
  /** Per-barrel laser heat, 0..1 plus lockout flag. */
  laserHeat: readonly { heat: number; overheated: boolean }[];
  /** Both barrels are cutting the same small spot. */
  laserFocused: boolean;
  aim: HudAim;
  firing: boolean;
  touch: boolean;
}

export interface PlayerHud {
  element: HTMLElement;
  update(state: HudState): void;
  /** Contextual control hint; auto-fades after a few seconds. */
  setHint(text: string, persist?: boolean): void;
  destroy(): void;
}

const HINT_VISIBLE_MS = 6500;

/** Player-facing HUD: brand, mode/cargo status, reticle and hint line. */
export function createPlayerHud(): PlayerHud {
  const element = document.createElement('div');
  element.id = 'hud';
  element.setAttribute('aria-hidden', 'true');

  const identity = document.createElement('div');
  identity.className = 'hud-id';

  const brand = document.createElement('div');
  brand.className = 'hud-brand';
  brand.innerHTML = 'COLD ROCK<span>: PROSPECT</span>';

  const status = document.createElement('div');
  status.className = 'hud-status';
  const mode = document.createElement('span');
  mode.className = 'hud-pill hud-pill--mode';
  mode.textContent = 'GUNS';
  const cargo = document.createElement('span');
  cargo.className = 'hud-pill';
  cargo.innerHTML = 'CARGO <b>0</b>';
  const cargoValue = cargo.querySelector('b');
  const bank = document.createElement('span');
  bank.className = 'hud-pill';
  bank.innerHTML = 'BANK <b>0</b>';
  const bankValue = bank.querySelector('b');
  const dock = document.createElement('span');
  dock.className = 'hud-pill hud-pill--dock';
  dock.textContent = 'DOCKED';
  status.append(mode, cargo, bank, dock);

  const heat = document.createElement('div');
  heat.className = 'hud-heat';
  const heatLabel = document.createElement('span');
  heatLabel.className = 'hud-heat__label';
  heatLabel.textContent = 'HEAT';
  heat.append(heatLabel);
  const heatBars = Array.from({ length: 2 }, () => {
    const bar = document.createElement('span');
    bar.className = 'hud-heat__bar';
    const fill = document.createElement('i');
    fill.className = 'hud-heat__fill';
    bar.append(fill);
    heat.append(bar);
    return { bar, fill };
  });
  identity.append(brand, status, heat);

  const hint = document.createElement('div');
  hint.className = 'hud-hint';

  const reticle = document.createElement('div');
  reticle.className = 'hud-reticle';
  reticle.innerHTML = '<i></i>';

  const fullscreen = document.createElement('button');
  fullscreen.type = 'button';
  fullscreen.className = 'hud-fullscreen';
  fullscreen.textContent = 'FULLSCREEN';
  fullscreen.setAttribute('aria-label', 'Toggle fullscreen');
  fullscreen.hidden = !isFullscreenSupported();

  const docking = document.createElement('div');
  docking.className = 'dock-align';
  const dockingTitle = document.createElement('div');
  dockingTitle.className = 'dock-align__title';
  dockingTitle.textContent = 'DOCKING ALIGNMENT';
  const dockingStatus = document.createElement('div');
  dockingStatus.className = 'dock-align__status';
  const dockingRows = [
    { label: 'POSITION', key: 'position', value: '0.0 m' },
    { label: 'HEADING', key: 'heading', value: '0°' },
    { label: 'SPEED', key: 'speed', value: '0.0 m/s' },
  ].map((spec) => {
    const row = document.createElement('div');
    row.className = 'dock-align__row';
    const label = document.createElement('span');
    label.className = 'dock-align__label';
    label.textContent = spec.label;
    const value = document.createElement('span');
    value.className = 'dock-align__value';
    const bar = document.createElement('span');
    bar.className = 'dock-align__bar';
    const fill = document.createElement('i');
    bar.append(fill);
    row.append(label, value, bar);
    return { key: spec.key, row, value, fill };
  });
  for (const row of dockingRows) docking.append(row.row);
  docking.append(dockingStatus);
  element.append(identity, hint, reticle, docking, fullscreen);
  document.body.append(element);

  let hintTimer: ReturnType<typeof setTimeout> | null = null;
  const syncFullscreen = (): void => {
    const active = isFullscreenActive();
    fullscreen.textContent = active ? 'EXIT FULLSCREEN' : 'FULLSCREEN';
    fullscreen.classList.toggle('hud-fullscreen--active', active);
  };
  const onFullscreenChange = (): void => syncFullscreen();
  fullscreen.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    void toggleFullscreen().then(syncFullscreen);
  });
  document.addEventListener('fullscreenchange', onFullscreenChange);
  document.addEventListener('webkitfullscreenchange', onFullscreenChange);
  syncFullscreen();

  const setHint = (text: string, persist = false): void => {
    hint.textContent = text;
    hint.classList.add('hud-hint--visible');
    if (hintTimer) clearTimeout(hintTimer);
    hintTimer = null;
    if (persist) return;
    hintTimer = setTimeout(() => {
      hint.classList.remove('hud-hint--visible');
    }, HINT_VISIBLE_MS);
  };

  const update = (state: HudState): void => {
    const mining = state.mode === 'mining';
    mode.textContent = mining ? 'MINING' : 'GUNS';
    mode.classList.toggle('hud-pill--mining', mining);
    if (cargoValue) cargoValue.textContent = String(state.cargo);
    if (bankValue) bankValue.textContent = String(state.banked);
    dock.textContent =
      state.dockStatus === 'docked'
        ? 'DOCKED'
        : state.dockStatus === 'docking'
          ? 'DOCKING'
          : 'FLIGHT';
    dock.classList.toggle('hud-pill--docked', state.dockStatus === 'docked');
    dock.classList.toggle('hud-pill--docking', state.dockStatus === 'docking');

    heat.classList.toggle('hud-heat--hidden', !mining);
    heat.classList.toggle('hud-heat--focus', mining && state.laserFocused);
    heatLabel.textContent = mining && state.laserFocused ? 'FOCUS' : 'HEAT';
    heatBars.forEach((bar, index) => {
      const readout = state.laserHeat[index];
      const value = Math.max(0, Math.min(1, readout?.heat ?? 0));
      bar.fill.style.transform = `scaleX(${value})`;
      bar.bar.classList.toggle('hud-heat__bar--hot', readout?.overheated === true);
    });

    const showReticle = state.aim.active;
    reticle.classList.toggle('hud-reticle--hidden', !showReticle);
    reticle.classList.toggle('hud-reticle--mining', mining);
    reticle.classList.toggle('hud-reticle--firing', state.firing);
    if (showReticle) {
      reticle.style.transform = `translate(${state.aim.x}px, ${state.aim.y}px) translate(-50%, -50%)`;
    }

    hint.classList.toggle('hud-hint--touch', state.touch);

    const dockState = state.docking;
    docking.classList.toggle('dock-align--visible', dockState !== null);
    docking.classList.toggle('dock-align--aligned', dockState?.aligned === true);
    if (dockState) {
      const values: Record<string, string> = {
        position: `${dockState.distanceM.toFixed(1)} m`,
        heading: `${dockState.headingDeg.toFixed(0)}°`,
        speed: `${dockState.speedMps.toFixed(1)} m/s`,
      };
      const scores: Record<string, number> = {
        position: dockState.positionScore,
        heading: dockState.headingScore,
        speed: dockState.speedScore,
      };
      for (const row of dockingRows) {
        row.value.textContent = values[row.key] ?? '';
        const score = Math.max(0, Math.min(1, scores[row.key] ?? 0));
        row.fill.style.transform = `scaleX(${score})`;
      }
      if (dockState.aligned) {
        dockingStatus.textContent = 'ALIGNED · SPACE TO DOCK';
      } else if (dockState.distanceM > 1.5) {
        dockingStatus.textContent = 'CENTER ON PAD';
      } else if (dockState.headingDeg > 10) {
        dockingStatus.textContent = 'ROTATE TO PAD';
      } else {
        dockingStatus.textContent = 'STOP TO DOCK';
      }
    }
  };

  return {
    element,
    update,
    setHint,
    destroy(): void {
      if (hintTimer) clearTimeout(hintTimer);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
      element.remove();
    },
  };
}

// The HUD and the full-screen states (title, pause, victory, loss), all built from the page's own DOM.
// The HUD owns the crystal count, score, the flip countdown and its warning, the vigor bar, which way
// the sky holds you up, the hotbar with atlas-drawn icons, the crosshair's mining ring, and toasts.

import { BLOCKS, HOTBAR, GOAL_CRYSTALS } from './config.js';
import { drawBlockIcon } from './textures.js';

const SCREENS = ['title', 'pause', 'win', 'lose'];

export class Hud {
  constructor(atlas) {
    this.atlas = atlas;
    this.el = {
      hud: document.getElementById('hud'),
      crystals: document.getElementById('hud-crystals'),
      score: document.getElementById('hud-score'),
      mined: document.getElementById('hud-mined'),
      timer: document.getElementById('hud-timer'),
      caption: document.getElementById('hud-flip-caption'),
      flipLabel: document.getElementById('hud-flip-label'),
      flipArrow: document.getElementById('hud-flip-arrow'),
      flipPanel: document.getElementById('hud-flip-panel'),
      flipBar: document.getElementById('hud-flip-bar'),
      flipNote: document.getElementById('hud-flip-note'),
      healthFill: document.getElementById('hud-health-fill'),
      healthNum: document.getElementById('hud-health-num'),
      shelter: document.getElementById('hud-shelter'),
      hotbar: document.getElementById('hud-hotbar'),
      mine: document.getElementById('hud-mine'),
      toast: document.getElementById('hud-toast'),
      hint: document.getElementById('hud-hint'),
      crosshair: document.getElementById('hud-crosshair'),
      winStats: document.getElementById('win-stats'),
      loseStats: document.getElementById('lose-stats'),
      pauseStats: document.getElementById('pause-stats'),
      loseTitle: document.getElementById('lose-title'),
      loseCopy: document.getElementById('lose-copy'),
      loseEyebrow: document.getElementById('lose-eyebrow'),
    };
    this.slots = [];
    this.toastTimer = null;
    this.flashEl = document.createElement('div');
    this.flashEl.className = 'flash';
    document.body.appendChild(this.flashEl);
    this.buildHotbar();
  }

  buildHotbar() {
    this.el.hotbar.innerHTML = '';
    HOTBAR.forEach((block, i) => {
      const slot = document.createElement('div');
      slot.className = 'slot';
      const canvas = document.createElement('canvas');
      canvas.width = 32;
      canvas.height = 32;
      drawBlockIcon(canvas, this.atlas, block);
      const name = document.createElement('div');
      name.className = 'slot-name';
      name.textContent = BLOCKS[block].name;
      const count = document.createElement('div');
      count.className = 'slot-count';
      count.textContent = '0';
      const key = document.createElement('div');
      key.className = 'slot-key';
      key.textContent = String(i + 1);
      slot.append(canvas, name, count, key);
      this.el.hotbar.appendChild(slot);
      this.slots.push({ root: slot, count });
    });
  }

  setHotbar(counts, selected) {
    this.slots.forEach((slot, i) => {
      const n = counts[HOTBAR[i]] || 0;
      slot.count.textContent = String(n);
      slot.root.classList.toggle('active', i === selected);
      slot.root.classList.toggle('empty', n === 0);
    });
  }

  setVisible(visible) {
    this.el.hud.classList.toggle('hidden', !visible);
    this.el.hud.setAttribute('aria-hidden', visible ? 'false' : 'true');
  }

  setHint(text) {
    if (!text) {
      this.el.hint.classList.add('hidden');
      return;
    }
    this.el.hint.classList.remove('hidden');
    this.el.hint.textContent = text;
  }

  update(state) {
    this.el.crystals.textContent = String(state.crystals);
    this.el.score.textContent = String(state.score);
    this.el.mined.textContent = String(state.mined);

    const total = Math.max(0, state.flipRemaining);
    const minutes = Math.floor(total / 60);
    const seconds = Math.ceil(total - minutes * 60);
    const label = `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
    this.el.timer.textContent = label;
    this.el.flipBar.style.width = `${Math.max(0, Math.min(100, (total / state.flipPeriod) * 100))}%`;

    const warning = state.warning;
    this.el.flipPanel.classList.toggle('warning', warning);
    this.el.flipPanel.classList.toggle('flipping', state.flipping);
    this.el.caption.textContent = warning ? 'FLIP IN' : 'NEXT FLIP';
    this.el.flipLabel.textContent = state.gravityDir > 0 ? 'GRAVITY UP' : 'GRAVITY DOWN';
    this.el.flipArrow.textContent = state.gravityDir > 0 ? '↑' : '↓';
    this.el.flipNote.textContent = warning
      ? (state.sheltered ? 'CANOPY ABOVE · HOLD ON' : 'OPEN SKY · FIND AN ISLE')
      : 'FALL UP ONTO THE ISLANDS';

    const healthPct = Math.max(0, Math.min(100, state.health));
    this.el.healthFill.style.width = `${healthPct}%`;
    this.el.healthFill.style.background = healthPct < 35
      ? 'linear-gradient(90deg, #ff5d70, #ff8a6b)'
      : 'linear-gradient(90deg, #ff9a6b, #ffd08a)';
    this.el.healthNum.textContent = String(Math.round(state.health));

    this.el.shelter.textContent = state.sheltered ? 'CANOPY ABOVE' : 'OPEN SKY';
    this.el.shelter.classList.toggle('open', !state.sheltered);

    const mining = state.mining || 0;
    this.el.mine.classList.toggle('on', mining > 0.001);
    this.el.mine.style.setProperty('--p', `${Math.round(mining * 100)}%`);
    this.el.crosshair.classList.toggle('locked-on', Boolean(state.target));

    this.setHotbar(state.counts, state.selected);
  }

  toast(text, kind = '', duration = 2300) {
    const el = this.el.toast;
    el.textContent = text;
    el.className = `toast show ${kind}`;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      el.classList.remove('show');
    }, duration);
  }

  flash(color = 'rgba(200, 245, 255, 0.75)') {
    this.flashEl.style.background = color;
    this.flashEl.classList.remove('on');
    // Force a reflow so the animation can restart while one is already running.
    void this.flashEl.offsetWidth;
    this.flashEl.classList.add('on');
  }

  screen(name) {
    for (const key of SCREENS) {
      const node = document.getElementById(`screen-${key}`);
      if (node) node.classList.toggle('hidden', key !== name);
    }
  }

  statChips(list) {
    return list.map((item) => `<div class="stat"><small>${item.label}</small><span>${item.value}</span></div>`).join('');
  }

  showPause(stats) {
    this.el.pauseStats.innerHTML = this.statChips(stats);
    this.screen('pause');
  }

  showWin(stats) {
    this.el.winStats.innerHTML = this.statChips(stats);
    this.screen('win');
  }

  showLose(reason, stats) {
    this.el.loseTitle.textContent = reason.title;
    this.el.loseCopy.textContent = reason.copy;
    this.el.loseEyebrow.textContent = reason.eyebrow;
    this.el.loseStats.innerHTML = this.statChips(stats);
    this.screen('lose');
  }

  goal() {
    return GOAL_CRYSTALS;
  }
}

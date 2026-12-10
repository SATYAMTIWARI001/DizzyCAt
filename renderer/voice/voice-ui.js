/**
 * PixelPaw — Overlay Voice Indicator & Confirmation UI
 * Renders a small non-intrusive mic ring / listening / thinking / talking / confused
 * indicator next to the pet, a last-transcript pill, and clickable Yes/No confirmation controls.
 */

export class VoiceOverlayUI {
  constructor(containerEl, { onConfirm = () => {}, onCancelMic = () => {} } = {}) {
    this.container = containerEl;
    this.onConfirm = onConfirm;
    this.onCancelMic = onCancelMic;

    this.el = document.createElement('div');
    this.el.id = 'voice-hud';
    this.el.className = 'voice-hud hidden';

    this.ringEl = document.createElement('button');
    this.ringEl.type = 'button';
    this.ringEl.className = 'voice-pill';
    this.ringEl.title = 'Click to mute/stop listening';
    this.ringEl.addEventListener('click', () => this.onCancelMic());

    this.dotEl = document.createElement('span');
    this.dotEl.className = 'voice-dot';
    this.labelEl = document.createElement('span');
    this.labelEl.className = 'voice-label';
    this.ringEl.append(this.dotEl, this.labelEl);

    this.confirmBox = document.createElement('div');
    this.confirmBox.className = 'voice-confirm hidden';
    this.confirmMsg = document.createElement('div');
    this.confirmMsg.className = 'voice-confirm-msg';
    this.confirmBtns = document.createElement('div');
    this.confirmBtns.className = 'voice-confirm-btns';

    const yesBtn = document.createElement('button');
    yesBtn.type = 'button';
    yesBtn.className = 'voice-yes';
    yesBtn.textContent = 'Yes';
    yesBtn.addEventListener('click', () => this.onConfirm(true));

    const noBtn = document.createElement('button');
    noBtn.type = 'button';
    noBtn.className = 'voice-no';
    noBtn.textContent = 'No';
    noBtn.addEventListener('click', () => this.onConfirm(false));

    this.confirmBtns.append(yesBtn, noBtn);
    this.confirmBox.append(this.confirmMsg, this.confirmBtns);

    this.el.append(this.ringEl, this.confirmBox);
    this.container.appendChild(this.el);

    this.state = 'idle';
    this.muted = false;
    this.pendingConfirm = null;
  }

  setState({ state = 'idle', muted = false, transcript = '', pendingConfirm = null } = {}) {
    this.state = state;
    this.muted = Boolean(muted);
    this.pendingConfirm = pendingConfirm;

    this.el.dataset.state = muted ? 'muted' : state;

    if (pendingConfirm) {
      this.confirmMsg.textContent = pendingConfirm.prompt;
      this.confirmBox.classList.remove('hidden');
    } else {
      this.confirmBox.classList.add('hidden');
    }

    if (muted) {
      this.labelEl.textContent = 'Mic muted';
      this.el.classList.remove('hidden');
      return;
    }

    if (state === 'command_listening') {
      this.labelEl.textContent = transcript ? `"${transcript}"` : 'Listening...';
      this.el.classList.remove('hidden');
    } else if (state === 'wake_listening') {
      this.labelEl.textContent = 'Mic ready';
      this.el.classList.remove('hidden');
    } else if (state === 'thinking') {
      this.labelEl.textContent = 'Thinking...';
      this.el.classList.remove('hidden');
    } else if (state === 'talking') {
      this.labelEl.textContent = 'Speaking...';
      this.el.classList.remove('hidden');
    } else if (state === 'confused') {
      this.labelEl.textContent = 'Didn\'t catch that';
      this.el.classList.remove('hidden');
    } else if (pendingConfirm) {
      this.labelEl.textContent = 'Confirm action';
      this.el.classList.remove('hidden');
    } else {
      this.el.classList.add('hidden');
    }
  }

  positionNear(rect) {
    if (this.el.classList.contains('hidden') || !rect) return;
    const x = Math.max(100, Math.min(window.innerWidth - 100, rect.headX));
    const y = Math.min(window.innerHeight - 16, Math.max(36, rect.bottom + 34));
    this.el.style.left = `${x}px`;
    this.el.style.top = `${y}px`;
  }

  isHit(x, y) {
    if (this.el.classList.contains('hidden')) return false;
    const r = this.el.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }
}

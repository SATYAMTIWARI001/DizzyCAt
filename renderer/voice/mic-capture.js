/**
 * PixelPaw — Microphone Audio Capture
 * Wraps getUserMedia (echoCancellation, noiseSuppression, autoGainControl),
 * device enumeration, AudioWorklet 16 kHz PCM streaming, and live mic level events.
 * Audio stays strictly in RAM and is never recorded to disk.
 */

export class MicCapture {
  constructor({ workletUrl = './audio-worklet.js', onAudio = () => {}, onLevel = () => {} } = {}) {
    this.workletUrl = workletUrl;
    this.onAudio = onAudio;
    this.onLevel = onLevel;

    this.stream = null;
    this.audioCtx = null;
    this.sourceNode = null;
    this.workletNode = null;
    this.silentGain = null;
    this.deviceId = 'default';
    this.muted = false;
    this.active = false;
  }

  static async listMicrophones() {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((d) => d.kind === 'audioinput')
      .map((d, idx) => ({
        deviceId: d.deviceId,
        label: d.label || `Microphone ${idx + 1}`,
      }));
  }

  static async listDevices() {
    return MicCapture.listMicrophones();
  }

  setMuted(flag) {
    this.muted = Boolean(flag);
    if (this.stream) {
      for (const track of this.stream.getAudioTracks()) {
        track.enabled = !this.muted;
      }
    }
    if (this.muted) this.onLevel(0);
  }

  async start(deviceId = 'default') {
    if (this.active && this.deviceId === deviceId) return;
    await this.stop();
    this.deviceId = deviceId || 'default';

    const audioConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
    };
    if (this.deviceId && this.deviceId !== 'default') {
      audioConstraints.deviceId = { exact: this.deviceId };
    }

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: audioConstraints,
      video: false,
    });

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.audioCtx = new AudioCtx();
    await this.audioCtx.audioWorklet.addModule(this.workletUrl);

    this.sourceNode = this.audioCtx.createMediaStreamSource(this.stream);
    this.workletNode = new AudioWorkletNode(this.audioCtx, 'pixelpaw-audio-processor');
    // Connect through zero-gain sink so AudioWorklet keeps running without local speaker feedback
    this.silentGain = this.audioCtx.createGain();
    this.silentGain.gain.value = 0;

    this.workletNode.port.onmessage = (e) => {
      if (this.muted) return;
      if (e.data?.type === 'level') {
        this.onLevel(e.data.rms);
      } else if (e.data?.type === 'audio' && e.data.pcm) {
        this.onAudio(e.data.pcm, e.data.sampleRate || 16000);
      }
    };

    this.sourceNode.connect(this.workletNode);
    this.workletNode.connect(this.silentGain);
    this.silentGain.connect(this.audioCtx.destination);

    this.setMuted(this.muted);
    this.active = true;
  }

  async stop() {
    this.active = false;
    try {
      this.workletNode?.disconnect();
      this.sourceNode?.disconnect();
      this.silentGain?.disconnect();
      if (this.stream) {
        for (const t of this.stream.getTracks()) t.stop();
      }
      if (this.audioCtx && this.audioCtx.state !== 'closed') {
        await this.audioCtx.close();
      }
    } catch {
      // Ignore cleanup errors
    }
    this.workletNode = null;
    this.sourceNode = null;
    this.silentGain = null;
    this.stream = null;
    this.audioCtx = null;
    this.onLevel(0);
  }
}

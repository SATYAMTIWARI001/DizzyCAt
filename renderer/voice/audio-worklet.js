/**
 * PixelPaw — AudioWorklet PCM Resampler (44.1/48 kHz -> 16 kHz Mono Float32)
 * Computes live RMS mic level and emits fixed 16 kHz mono frames to MicCapture.
 */

class PixelPawAudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetRate = 16000;
    this.buffer = [];
    this.frameSize = 2048; // ~128 ms @ 16 kHz for low latency & low CPU
    this.levelCounter = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0 || !input[0]) return true;

    const channel = input[0];
    const ratio = sampleRate / this.targetRate;

    // Linear interpolation downsample to 16 kHz + compute RMS level
    let sumSq = 0;
    for (let i = 0; i < channel.length; i++) {
      sumSq += channel[i] * channel[i];
    }

    const outLen = Math.max(1, Math.floor(channel.length / ratio));
    for (let i = 0; i < outLen; i++) {
      const srcIdx = i * ratio;
      const i0 = Math.floor(srcIdx);
      const i1 = Math.min(channel.length - 1, i0 + 1);
      const frac = srcIdx - i0;
      const sample = channel[i0] * (1 - frac) + channel[i1] * frac;
      this.buffer.push(sample);
    }

    this.levelCounter += channel.length;
    if (this.levelCounter >= sampleRate * 0.05) {
      this.levelCounter = 0;
      const rms = Math.sqrt(sumSq / channel.length);
      this.port.postMessage({ type: 'level', rms: Math.min(1, rms * 3.8) });
    }

    if (this.buffer.length >= this.frameSize) {
      const chunk = new Float32Array(this.buffer.splice(0, this.frameSize));
      this.port.postMessage({ type: 'audio', pcm: chunk, sampleRate: this.targetRate }, [chunk.buffer]);
    }

    return true;
  }
}

registerProcessor('pixelpaw-audio-processor', PixelPawAudioProcessor);

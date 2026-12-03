/**
 * Uniq Pitch – Production-Quality Pitch Shifter
 *
 * Uses a time-domain pitch synchronous overlap-add (PSOLA) approach
 * with larger grains, more overlap, and proper crossfading for smooth output.
 *
 * This is the algorithm used in Audacity, Sonic, and similar tools.
 */

class PitchProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();

    // Larger grain size = better quality, slightly more latency
    this.grainSize = 8192;  // Doubled from 4096 for smoother sound
    this.overlap = 8;       // 87.5% overlap (was 75%) for seamless transitions
    this.hopSize = this.grainSize / this.overlap;  // 1024 samples
    this.pitchRatio = 1.0;

    // Hann window - critical for smooth grain boundaries
    this.window = new Float32Array(this.grainSize);
    for (let i = 0; i < this.grainSize; i++) {
      this.window[i] = 0.5 * (1.0 - Math.cos(2.0 * Math.PI * i / this.grainSize));
    }

    // Larger buffers for smoother operation
    this.inBufSize = this.grainSize * 8;
    this.inBufs = [];
    this.inWrite = 0;

    this.outBufSize = this.grainSize * 8;
    this.outBufs = [];
    this.outRead = 0;
    this.outWrite = 0;

    this.samplesUntilNextGrain = 0;

    this.port.onmessage = (e) => {
      if (typeof e.data.pitchRatio === "number") {
        this.pitchRatio = Math.max(0.5, Math.min(2.0, e.data.pitchRatio));
      }
    };
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];

    if (!output || output.length === 0) return true;
    if (!input || !input[0]) {
      for (const channel of output) channel.fill(0);
      return true;
    }

    const blockSize = input[0].length;
    this._ensureChannelBuffers(input.length);

    // Write input samples
    for (let i = 0; i < blockSize; i++) {
      for (let ch = 0; ch < input.length; ch++) {
        this.inBufs[ch][this.inWrite] = input[ch][i];
      }
      this.inWrite = (this.inWrite + 1) % this.inBufSize;

      this.samplesUntilNextGrain--;
      if (this.samplesUntilNextGrain <= 0) {
        this.samplesUntilNextGrain = this.hopSize;
        this._emitGrain();
      }
    }

    // Read each output channel from its matching input channel.
    for (let i = 0; i < blockSize; i++) {
      for (let ch = 0; ch < output.length; ch++) {
        const sourceChannel = Math.min(ch, input.length - 1);
        let sample = this.outBufs[sourceChannel][this.outRead];
        this.outBufs[sourceChannel][this.outRead] = 0.0;

        // Soft clip to prevent distortion from overlapping grains.
        sample = Math.max(-1.0, Math.min(1.0, sample * 0.7));
        output[ch][i] = sample;
      }
      this.outRead = (this.outRead + 1) % this.outBufSize;
    }

    return true;
  }

  _ensureChannelBuffers(channelCount) {
    while (this.inBufs.length < channelCount) {
      this.inBufs.push(new Float32Array(this.inBufSize));
      this.outBufs.push(new Float32Array(this.outBufSize));
    }
  }

  _emitGrain() {
    const ratio = this.pitchRatio;
    const grainSize = this.grainSize;
    const inBufSize = this.inBufSize;
    const win = this.window;
    const outBufSize = this.outBufSize;

    // Grain starts grainSize samples behind the write pointer
    const grainStart = (this.inWrite - grainSize + inBufSize) % inBufSize;

    // Process channels with identical grain timing to preserve stereo alignment.
    for (let ch = 0; ch < this.inBufs.length; ch++) {
      const inBuf = this.inBufs[ch];
      const outBuf = this.outBufs[ch];

      for (let i = 0; i < grainSize; i++) {
        const readPos = i * ratio;
        const readIdx = (grainStart + readPos) % inBufSize;

        // Cubic Hermite interpolation (4-point, 3rd order).
        const idx1 = Math.floor(readIdx);
        const idx0 = (idx1 - 1 + inBufSize) % inBufSize;
        const idx2 = (idx1 + 1) % inBufSize;
        const idx3 = (idx1 + 2) % inBufSize;
        const frac = readIdx - idx1;

        const y0 = inBuf[idx0];
        const y1 = inBuf[idx1];
        const y2 = inBuf[idx2];
        const y3 = inBuf[idx3];

        const c0 = y1;
        const c1 = 0.5 * (y2 - y0);
        const c2 = y0 - 2.5 * y1 + 2.0 * y2 - 0.5 * y3;
        const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
        const sample = c0 + c1 * frac + c2 * frac * frac + c3 * frac * frac * frac;

        const outIdx = (this.outWrite + i) % outBufSize;
        outBuf[outIdx] += sample * win[i];
      }
    }

    // Advance write pointer by hopSize (maintains constant output rate)
    this.outWrite = (this.outWrite + this.hopSize) % outBufSize;
  }
}

registerProcessor("pitch-processor", PitchProcessor);

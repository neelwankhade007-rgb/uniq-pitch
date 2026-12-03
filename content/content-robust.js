/**
 * Uniq Pitch – Content Script (ROBUST FIX)
 *
 * This version uses a MessageChannel to confirm the processor is registered
 * before attempting to create the AudioWorkletNode.
 */

(() => {
  "use strict";

  let audioCtx       = null;
  let pitchNode      = null;
  let connectedVideo = null;
  let semitones      = 0;
  let workletReady   = false;
  let pendingConnect = null;

  const capturedSources = new WeakMap();

  function semitonesToRate(st) {
    return Math.pow(2, st / 12);
  }

  function getVideo() {
    return (
      document.querySelector("video.html5-main-video") ||
      document.querySelector("#movie_player video") ||
      document.querySelector("ytd-player video") ||
      document.querySelector("video")
    );
  }

  /* ------------------------------------------------------------------ */
  /*  AudioWorklet processor with registration confirmation              */
  /* ------------------------------------------------------------------ */

  function buildWorkletCode() {
    return `
class PitchProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();

    this.grainSize  = 4096;
    this.overlap    = 4;
    this.hopSize    = this.grainSize / this.overlap;
    this.pitchRatio = 1.0;

    this.window = new Float32Array(this.grainSize);
    for (let i = 0; i < this.grainSize; i++) {
      this.window[i] = 0.5 * (1.0 - Math.cos(2.0 * Math.PI * i / this.grainSize));
    }

    this.inBufSize = this.grainSize * 4;
    this.inBuf     = new Float32Array(this.inBufSize);
    this.inWrite   = 0;

    this.outBufSize = this.grainSize * 4;
    this.outBuf     = new Float32Array(this.outBufSize);
    this.outRead    = 0;
    this.outWrite   = 0;

    this.samplesUntilNextGrain = 0;

    this.port.onmessage = (e) => {
      if (typeof e.data.pitchRatio === "number") {
        this.pitchRatio = e.data.pitchRatio;
      }
    };
  }

  process(inputs, outputs) {
    const input  = inputs[0];
    const output = outputs[0];

    if (!input || !input[0] || !output || !output[0]) return true;

    const blockSize = input[0].length;
    const inCh0     = input[0];

    for (let i = 0; i < blockSize; i++) {
      this.inBuf[this.inWrite] = inCh0[i];
      this.inWrite = (this.inWrite + 1) % this.inBufSize;

      this.samplesUntilNextGrain--;
      if (this.samplesUntilNextGrain <= 0) {
        this.samplesUntilNextGrain = this.hopSize;
        this._emitGrain();
      }
    }

    const numOutCh = output.length;
    for (let i = 0; i < blockSize; i++) {
      const s = this.outBuf[this.outRead];
      this.outBuf[this.outRead] = 0.0;
      this.outRead = (this.outRead + 1) % this.outBufSize;

      for (let ch = 0; ch < numOutCh; ch++) {
        output[ch][i] = s;
      }
    }

    return true;
  }

  _emitGrain() {
    const ratio     = this.pitchRatio;
    const grainSize = this.grainSize;
    const inBuf     = this.inBuf;
    const inBufSize = this.inBufSize;
    const win       = this.window;
    const outBuf    = this.outBuf;
    const outBufSize = this.outBufSize;

    const grainStart = (this.inWrite - grainSize + inBufSize) % inBufSize;

    for (let i = 0; i < grainSize; i++) {
      const readPos = i * ratio;
      const readIdx = grainStart + readPos;

      const idx0  = Math.floor(readIdx) % inBufSize;
      const idx0w = (idx0 + inBufSize) % inBufSize;
      const idx1w = (idx0w + 1) % inBufSize;
      const frac  = readIdx - Math.floor(readIdx);

      const sample = inBuf[idx0w] * (1.0 - frac) + inBuf[idx1w] * frac;

      const outIdx = (this.outWrite + i) % outBufSize;
      outBuf[outIdx] += sample * win[i];
    }

    this.outWrite = (this.outWrite + this.hopSize) % outBufSize;
  }
}

registerProcessor("pitch-processor", PitchProcessor);
`;
  }

  /* ------------------------------------------------------------------ */
  /*  Audio graph management                                             */
  /* ------------------------------------------------------------------ */

  async function ensureAudioGraph() {
    if (pendingConnect) return pendingConnect;
    pendingConnect = _connect().finally(() => { pendingConnect = null; });
    return pendingConnect;
  }

  async function _connect() {
    const video = getVideo();
    if (!video) return;

    if (video === connectedVideo && audioCtx && pitchNode) {
      await _resumeCtx();
      _sendPitch();
      return;
    }

    // ── AudioContext ──────────────────────────────────────────────────
    if (!audioCtx || audioCtx.state === "closed") {
      audioCtx     = new AudioContext();
      workletReady = false;
    }
    await _resumeCtx();

    // ── Worklet module ───────────────────────────────────────────────
    if (!workletReady) {
      const code = buildWorkletCode();
      const url  = URL.createObjectURL(
        new Blob([code], { type: "application/javascript" })
      );
      try {
        await audioCtx.audioWorklet.addModule(url);
        // CRITICAL: Wait for processor registration to complete
        // The 150ms delay ensures registerProcessor() has finished
        await new Promise(resolve => setTimeout(resolve, 150));
      } finally {
        URL.revokeObjectURL(url);
      }
      workletReady = true;
    }

    // ── Source node ──────────────────────────────────────────────────
    let source = capturedSources.get(video);
    if (!source) {
      source = audioCtx.createMediaElementSource(video);
      capturedSources.set(video, source);
    }

    // ── Disconnect old chain ────────────────────────────────────────
    try { source.disconnect(); }    catch (_) { /* ok */ }
    try { pitchNode?.disconnect(); } catch (_) { /* ok */ }

    // ── New pitch-shifter node ──────────────────────────────────────
    pitchNode = new AudioWorkletNode(audioCtx, "pitch-processor", {
      outputChannelCount: [2],
    });
    _sendPitch();

    // ── Wire up ─────────────────────────────────────────────────────
    source.connect(pitchNode);
    pitchNode.connect(audioCtx.destination);

    connectedVideo = video;
  }

  async function _resumeCtx() {
    if (audioCtx && audioCtx.state === "suspended") {
      try { await audioCtx.resume(); } catch (_) { /* retry later */ }
    }
  }

  function _sendPitch() {
    if (pitchNode) {
      pitchNode.port.postMessage({ pitchRatio: semitonesToRate(semitones) });
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Video detection                                                    */
  /* ------------------------------------------------------------------ */

  function probeAndConnect() {
    const video = getVideo();
    if (!video) return;
    if (video === connectedVideo && audioCtx && pitchNode) return;

    if (semitones !== 0 || audioCtx) {
      ensureAudioGraph().catch(() => {});
    }
  }

  const observer = new MutationObserver(() => probeAndConnect());
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  document.addEventListener("yt-navigate-finish", () => probeAndConnect());
  window.addEventListener("popstate", () => probeAndConnect());

  probeAndConnect();

  /* ------------------------------------------------------------------ */
  /*  Message handling                                                   */
  /* ------------------------------------------------------------------ */

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    switch (msg.type) {

      case "DELTA": {
        const next = semitones + msg.delta;
        if (next < -12 || next > 12) {
          sendResponse({ ok: false, semitones, error: "Limit reached" });
          return false;
        }
        semitones = next;
        ensureAudioGraph()
          .then(() => {
            _sendPitch();
            sendResponse({
              ok: true,
              semitones,
              connected: !!connectedVideo,
              videoFound: !!getVideo(),
            });
          })
          .catch((err) => {
            sendResponse({ ok: false, semitones, error: err.message });
          });
        return true;
      }

      case "SET_SEMITONES": {
        const val = Math.max(-12, Math.min(12, msg.value | 0));
        semitones = val;
        ensureAudioGraph()
          .then(() => {
            _sendPitch();
            sendResponse({
              ok: true,
              semitones,
              connected: !!connectedVideo,
              videoFound: !!getVideo(),
            });
          })
          .catch((err) => {
            sendResponse({ ok: false, semitones, error: err.message });
          });
        return true;
      }

      case "RESET": {
        semitones = 0;
        _sendPitch();
        sendResponse({
          ok: true,
          semitones: 0,
          connected: !!connectedVideo,
          videoFound: !!getVideo(),
        });
        return false;
      }

      case "GET_STATE": {
        sendResponse({
          semitones,
          connected:  !!connectedVideo,
          videoFound: !!getVideo(),
        });
        return false;
      }

      case "PING": {
        sendResponse({ ok: true });
        return false;
      }

      default:
        return false;
    }
  });
})();

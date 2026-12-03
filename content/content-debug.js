/**
 * Uniq Pitch – Content Script (DEBUG BUILD)
 *
 * This version adds extensive console logging to diagnose pitch-shifting issues.
 * Check the browser console (F12 → Console) to see what's happening.
 */

(() => {
  "use strict";

  console.log("[Uniq Pitch] Content script loaded");

  /* ------------------------------------------------------------------ */
  /*  State                                                              */
  /* ------------------------------------------------------------------ */

  let audioCtx       = null;
  let pitchNode      = null;
  let connectedVideo = null;
  let semitones      = 0;
  let workletReady   = false;
  let pendingConnect = null;

  const capturedSources = new WeakMap();

  /* ------------------------------------------------------------------ */
  /*  Helpers                                                            */
  /* ------------------------------------------------------------------ */

  function semitonesToRate(st) {
    return Math.pow(2, st / 12);
  }

  function getVideo() {
    const v = (
      document.querySelector("video.html5-main-video") ||
      document.querySelector("#movie_player video") ||
      document.querySelector("ytd-player video") ||
      document.querySelector("video")
    );
    if (v) {
      console.log("[Uniq Pitch] Found video element:", v);
    } else {
      console.warn("[Uniq Pitch] No video element found");
    }
    return v;
  }

  /* ------------------------------------------------------------------ */
  /*  AudioWorklet processor                                             */
  /* ------------------------------------------------------------------ */

  function buildWorkletCode() {
    return `
console.log("[Uniq Pitch Worklet] Registering processor");

class PitchProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    console.log("[Uniq Pitch Worklet] PitchProcessor constructor called");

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
        console.log("[Uniq Pitch Worklet] Setting pitchRatio to", e.data.pitchRatio);
        this.pitchRatio = e.data.pitchRatio;
      }
    };

    console.log("[Uniq Pitch Worklet] Initialized - grainSize:", this.grainSize, "hopSize:", this.hopSize);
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
console.log("[Uniq Pitch Worklet] Processor registered successfully");
`;
  }

  /* ------------------------------------------------------------------ */
  /*  Audio graph management                                             */
  /* ------------------------------------------------------------------ */

  async function ensureAudioGraph() {
    console.log("[Uniq Pitch] ensureAudioGraph called, semitones:", semitones);

    if (pendingConnect) {
      console.log("[Uniq Pitch] Connection already in progress, waiting...");
      return pendingConnect;
    }

    pendingConnect = _connect().finally(() => {
      pendingConnect = null;
      console.log("[Uniq Pitch] Connection attempt completed");
    });
    return pendingConnect;
  }

  async function _connect() {
    const video = getVideo();
    if (!video) {
      console.error("[Uniq Pitch] Cannot connect - no video element");
      return;
    }

    if (video === connectedVideo && audioCtx && pitchNode) {
      console.log("[Uniq Pitch] Already connected to this video, just updating pitch");
      await _resumeCtx();
      _sendPitch();
      return;
    }

    console.log("[Uniq Pitch] Starting new connection...");

    // ── AudioContext ──────────────────────────────────────────────────
    if (!audioCtx || audioCtx.state === "closed") {
      console.log("[Uniq Pitch] Creating new AudioContext");
      audioCtx     = new AudioContext();
      workletReady = false;
      console.log("[Uniq Pitch] AudioContext created, state:", audioCtx.state, "sampleRate:", audioCtx.sampleRate);
    }
    await _resumeCtx();

    // ── Worklet module ───────────────────────────────────────────────
    if (!workletReady) {
      console.log("[Uniq Pitch] Loading AudioWorklet module...");
      const code = buildWorkletCode();
      const url  = URL.createObjectURL(
        new Blob([code], { type: "application/javascript" })
      );
      try {
        await audioCtx.audioWorklet.addModule(url);
        console.log("[Uniq Pitch] AudioWorklet module loaded, waiting for processor registration...");
        // Give the processor an extra tick to register
        await new Promise(resolve => setTimeout(resolve, 50));
        console.log("[Uniq Pitch] Processor should now be registered");
      } catch (err) {
        console.error("[Uniq Pitch] Failed to load AudioWorklet module:", err);
        throw err;
      } finally {
        URL.revokeObjectURL(url);
      }
      workletReady = true;
    }

    // ── Source node ──────────────────────────────────────────────────
    let source = capturedSources.get(video);
    if (!source) {
      console.log("[Uniq Pitch] Creating MediaElementSource for video");
      try {
        source = audioCtx.createMediaElementSource(video);
        capturedSources.set(video, source);
        console.log("[Uniq Pitch] MediaElementSource created successfully");
      } catch (err) {
        console.error("[Uniq Pitch] Failed to create MediaElementSource:", err);
        throw err;
      }
    } else {
      console.log("[Uniq Pitch] Reusing existing MediaElementSource");
    }

    // ── Disconnect old chain ────────────────────────────────────────
    try {
      source.disconnect();
      console.log("[Uniq Pitch] Disconnected old source chain");
    } catch (_) { /* ok */ }

    try {
      pitchNode?.disconnect();
      console.log("[Uniq Pitch] Disconnected old pitch node");
    } catch (_) { /* ok */ }

    // ── New pitch-shifter node ──────────────────────────────────────
    console.log("[Uniq Pitch] Creating AudioWorkletNode...");
    try {
      pitchNode = new AudioWorkletNode(audioCtx, "pitch-processor", {
        outputChannelCount: [2],
      });
      console.log("[Uniq Pitch] AudioWorkletNode created");
    } catch (err) {
      console.error("[Uniq Pitch] Failed to create AudioWorkletNode:", err);
      throw err;
    }

    _sendPitch();

    // ── Wire up ─────────────────────────────────────────────────────
    console.log("[Uniq Pitch] Wiring audio graph: source → pitchNode → destination");
    try {
      source.connect(pitchNode);
      pitchNode.connect(audioCtx.destination);
      console.log("[Uniq Pitch] Audio graph connected successfully");
    } catch (err) {
      console.error("[Uniq Pitch] Failed to wire audio graph:", err);
      throw err;
    }

    connectedVideo = video;
    console.log("[Uniq Pitch] ✓ Connection complete, now listening at", semitonesToRate(semitones).toFixed(3) + "× pitch");
  }

  async function _resumeCtx() {
    if (audioCtx && audioCtx.state === "suspended") {
      console.log("[Uniq Pitch] AudioContext suspended, attempting resume...");
      try {
        await audioCtx.resume();
        console.log("[Uniq Pitch] AudioContext resumed, state:", audioCtx.state);
      } catch (err) {
        console.warn("[Uniq Pitch] Failed to resume AudioContext:", err);
      }
    } else if (audioCtx) {
      console.log("[Uniq Pitch] AudioContext state:", audioCtx.state);
    }
  }

  function _sendPitch() {
    if (pitchNode) {
      const ratio = semitonesToRate(semitones);
      console.log("[Uniq Pitch] Sending pitch ratio to worklet:", ratio, "(semitones:", semitones + ")");
      pitchNode.port.postMessage({ pitchRatio: ratio });
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Video detection                                                    */
  /* ------------------------------------------------------------------ */

  function probeAndConnect() {
    const video = getVideo();
    if (!video) return;
    if (video === connectedVideo && audioCtx && pitchNode) return;

    console.log("[Uniq Pitch] Video detected, semitones:", semitones, "audioCtx exists:", !!audioCtx);

    if (semitones !== 0 || audioCtx) {
      console.log("[Uniq Pitch] Auto-connecting to video...");
      ensureAudioGraph().catch((err) => {
        console.error("[Uniq Pitch] Auto-connect failed:", err);
      });
    }
  }

  const observer = new MutationObserver(() => probeAndConnect());
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  document.addEventListener("yt-navigate-finish", () => {
    console.log("[Uniq Pitch] YouTube SPA navigation detected");
    probeAndConnect();
  });

  window.addEventListener("popstate", () => {
    console.log("[Uniq Pitch] Browser history navigation detected");
    probeAndConnect();
  });

  probeAndConnect();

  /* ------------------------------------------------------------------ */
  /*  Message handling                                                   */
  /* ------------------------------------------------------------------ */

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    console.log("[Uniq Pitch] Received message:", msg.type);

    switch (msg.type) {

      case "DELTA": {
        const next = semitones + msg.delta;
        console.log("[Uniq Pitch] DELTA request:", msg.delta, "→ next would be:", next);

        if (next < -12 || next > 12) {
          console.warn("[Uniq Pitch] Limit reached, rejecting");
          sendResponse({ ok: false, semitones, error: "Limit reached" });
          return false;
        }

        semitones = next;
        console.log("[Uniq Pitch] New semitones:", semitones);

        ensureAudioGraph()
          .then(() => {
            _sendPitch();
            const res = {
              ok: true,
              semitones,
              connected: !!connectedVideo,
              videoFound: !!getVideo(),
            };
            console.log("[Uniq Pitch] DELTA complete, responding:", res);
            sendResponse(res);
          })
          .catch((err) => {
            console.error("[Uniq Pitch] DELTA failed:", err);
            sendResponse({ ok: false, semitones, error: err.message });
          });
        return true;
      }

      case "SET_SEMITONES": {
        const val = Math.max(-12, Math.min(12, msg.value | 0));
        console.log("[Uniq Pitch] SET_SEMITONES request:", msg.value, "→ clamped:", val);
        semitones = val;

        ensureAudioGraph()
          .then(() => {
            _sendPitch();
            const res = {
              ok: true,
              semitones,
              connected: !!connectedVideo,
              videoFound: !!getVideo(),
            };
            console.log("[Uniq Pitch] SET_SEMITONES complete, responding:", res);
            sendResponse(res);
          })
          .catch((err) => {
            console.error("[Uniq Pitch] SET_SEMITONES failed:", err);
            sendResponse({ ok: false, semitones, error: err.message });
          });
        return true;
      }

      case "RESET": {
        console.log("[Uniq Pitch] RESET request");
        semitones = 0;
        _sendPitch();
        const res = {
          ok: true,
          semitones: 0,
          connected: !!connectedVideo,
          videoFound: !!getVideo(),
        };
        console.log("[Uniq Pitch] RESET complete, responding:", res);
        sendResponse(res);
        return false;
      }

      case "GET_STATE": {
        const res = {
          semitones,
          connected:  !!connectedVideo,
          videoFound: !!getVideo(),
        };
        console.log("[Uniq Pitch] GET_STATE responding:", res);
        sendResponse(res);
        return false;
      }

      case "PING": {
        console.log("[Uniq Pitch] PING responding");
        sendResponse({ ok: true });
        return false;
      }

      default:
        console.warn("[Uniq Pitch] Unknown message type:", msg.type);
        return false;
    }
  });

  console.log("[Uniq Pitch] Message listener registered");
})();

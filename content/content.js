/**
 * Uniq Pitch – Content Script (Tone.js Implementation)
 *
 * Uses Tone.js's professional-grade PitchShift effect for high-quality,
 * artifact-free pitch shifting without changing tempo.
 *
 * Tone.js handles all the complex DSP internally with optimized algorithms.
 */

(() => {
  "use strict";

  let toneContext     = null;
  let pitchShift      = null;
  let mediaSource     = null;
  let connectedVideo  = null;
  let semitones       = 0;
  let pendingConnect  = null;

  const capturedVideos = new WeakMap();

  function getVideo() {
    return (
      document.querySelector("video.html5-main-video") ||
      document.querySelector("#movie_player video") ||
      document.querySelector("ytd-player video") ||
      document.querySelector("video")
    );
  }

  /* ------------------------------------------------------------------ */
  /*  Tone.js-based pitch shifting                                       */
  /* ------------------------------------------------------------------ */

  async function ensureAudioGraph() {
    if (pendingConnect) return pendingConnect;
    pendingConnect = _connect().finally(() => { pendingConnect = null; });
    return pendingConnect;
  }

  async function _connect() {
    const video = getVideo();
    if (!video) return;

    // Already connected to this video
    if (video === connectedVideo && toneContext && pitchShift) {
      await _resume();
      _updatePitch();
      return;
    }

    // ── Initialize Tone.js context ────────────────────────────────────
    if (!toneContext) {
      // Use Tone's internal AudioContext
      toneContext = Tone.getContext();
      await Tone.start(); // Required for autoplay policy
    }

    await _resume();

    // ── Create PitchShift effect ──────────────────────────────────────
    if (!pitchShift) {
      // Tone.js PitchShift with optimal settings for quality
      pitchShift = new Tone.PitchShift({
        pitch: semitones,           // Semitones to shift
        windowSize: 0.1,            // 100ms grain - balance quality/latency
        delayTime: 0,               // No additional delay
        feedback: 0,                // No feedback loop
        wet: 1.0                    // 100% processed signal
      }).toDestination();
    }

    // ── Create or reuse MediaElementSource ────────────────────────────
    let source = capturedVideos.get(video);
    if (!source) {
      source = toneContext.rawContext.createMediaElementSource(video);
      capturedVideos.set(video, source);
    }

    // ── Wire the native source into Tone's input node ─────────────────
    if (mediaSource && mediaSource !== source) {
      mediaSource.disconnect();
    }
    source.disconnect();
    source.connect(pitchShift.input);

    mediaSource = source;
    connectedVideo = video;

    _updatePitch();
  }

  async function _resume() {
    if (toneContext && toneContext.state !== "running") {
      await Tone.start();
    }
  }

  function _updatePitch() {
    if (pitchShift) {
      pitchShift.pitch = semitones;
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Video detection                                                    */
  /* ------------------------------------------------------------------ */

  function probeAndConnect() {
    const video = getVideo();
    if (!video) return;
    if (video === connectedVideo && toneContext && pitchShift) return;

    if (semitones !== 0 || toneContext) {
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
            _updatePitch();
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
            _updatePitch();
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
        _updatePitch();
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

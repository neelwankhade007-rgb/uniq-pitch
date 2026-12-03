/**
 * Uniq Pitch – Popup Script
 *
 * Starts tab audio capture on demand and controls the offscreen audio graph.
 *
 * Design:
 *   - The popup stores no pitch state; the offscreen audio processor is authoritative.
 *   - Pitch changes are clamped to ±12 before they reach the audio processor.
 *   - On open, GET_STATE fetches the active capture state from the offscreen page.
 */

(() => {
  "use strict";

  const display    = document.getElementById("semitones-value");
  const btnUp      = document.getElementById("btn-up");
  const btnDown    = document.getElementById("btn-down");
  const btnReset   = document.getElementById("btn-reset");
  const statusDot  = document.getElementById("status-dot");
  const statusText = document.getElementById("status-text");
  let isAdjusting = false;

  /* ------------------------------------------------------------------ */
  /*  Display helpers                                                    */
  /* ------------------------------------------------------------------ */

  function updateDisplay(st) {
    const prefix = st > 0 ? "+" : "";
    display.textContent = prefix + st;
    display.className =
      "value " + (st > 0 ? "positive" : st < 0 ? "negative" : "zero");
  }

  /**
   * @param {"active"|"waiting"|"error"} level
   * @param {string} text
   */
  function setStatus(level, text) {
    statusDot.className    = "dot " + level;
    statusText.textContent = text;
    statusText.title = text;
  }

  function setAdjusting(adjusting) {
    isAdjusting = adjusting;
    btnUp.disabled = adjusting;
    btnDown.disabled = adjusting;
    btnReset.disabled = adjusting;
  }

  function applyStatus(res, tabId) {
    const connected = res.connected && res.tabId === tabId;
    if (connected) {
      if (res.semitones === 0) {
        setStatus("active", "Active & Ready — original pitch");
      } else {
        const dir = res.semitones > 0 ? "↑" : "↓";
        setStatus("active", `Active & Ready ${dir}`);
      }
    } else {
      setStatus("waiting", "Ready — press +/− to start pitch shifting.");
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Offscreen audio processing                                         */
  /* ------------------------------------------------------------------ */

  async function ensureOffscreenDocument() {
    const url = chrome.runtime.getURL("offscreen.html");
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ["OFFSCREEN_DOCUMENT"],
      documentUrls: [url],
    });
    if (contexts.length === 0) {
      await chrome.offscreen.createDocument({
        url: "offscreen.html",
        reasons: ["USER_MEDIA"],
        justification: "Process captured tab audio for pitch shifting.",
      });
    }
  }

  function sendToOffscreen(message) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ ...message, target: "offscreen" }, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (!response) {
          reject(new Error("The audio processor did not respond."));
          return;
        }
        if (response.error) {
          reject(new Error(response.error));
          return;
        }
        resolve(response);
      });
    });
  }

  function getActiveTab() {
    return new Promise((resolve, reject) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        const tab = tabs[0];
        if (!tab?.id || !tab.url?.includes("youtube.com")) {
          reject(new Error("Open a YouTube video first."));
          return;
        }
        resolve(tab);
      });
    });
  }

  async function pauseVideo(tabId) {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const video =
          document.querySelector("video.html5-main-video") ||
          document.querySelector("#movie_player video") ||
          document.querySelector("video");
        if (!video) return null;
        const wasPlaying = !video.paused && !video.ended;
        video.pause();
        return wasPlaying;
      },
    });
    if (injection.result === null) {
      throw new Error("No video was found on the active tab.");
    }
    return injection.result;
  }

  async function resumeVideo(tabId) {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: async () => {
        const video =
          document.querySelector("video.html5-main-video") ||
          document.querySelector("#movie_player video") ||
          document.querySelector("video");
        if (!video) throw new Error("The video is no longer available.");
        await video.play();
      },
    });
  }

  async function whileVideoPaused(tab, operation) {
    const wasPlaying = await pauseVideo(tab.id);
    let result;
    let operationError;
    try {
      result = await operation();
      await new Promise((resolve) => setTimeout(resolve, 200));
    } catch (error) {
      operationError = error;
    }

    if (wasPlaying) {
      try {
        await resumeVideo(tab.id);
      } catch (error) {
        if (operationError) {
          throw new Error(`${operationError.message}; also failed to resume video: ${error.message}`);
        }
        throw error;
      }
    }

    if (operationError) throw operationError;
    return result;
  }

  async function setPitch(tab, semitones) {
    const state = await sendToOffscreen({ type: "GET_STATE" });
    if (state.connected && state.tabId === tab.id) {
      return sendToOffscreen({ type: "SET_SEMITONES", semitones });
    }

    if (state.connected) {
      await sendToOffscreen({ type: "STOP_CAPTURE" });
    }
    const streamId = await chrome.tabCapture.getMediaStreamId({
      targetTabId: tab.id,
    });
    return sendToOffscreen({
      type: "START_CAPTURE",
      streamId,
      tabId: tab.id,
      semitones,
    });
  }

  /* ------------------------------------------------------------------ */
  /*  Button handlers                                                    */
  /* ------------------------------------------------------------------ */

  async function handleDelta(delta) {
    if (isAdjusting) return;
    setAdjusting(true);
    try {
      const tab = await getActiveTab();
      const state = await sendToOffscreen({ type: "GET_STATE" });
      const current = state.tabId === tab.id ? state.semitones : 0;
      const next = current + delta;
      if (next < -12 || next > 12) {
        setStatus("waiting", "Pitch shift limit reached (±12).");
        return;
      }
      setStatus("waiting", "Pausing video and adjusting pitch…");
      const res = await whileVideoPaused(tab, () => setPitch(tab, next));
      updateDisplay(res.semitones);
      applyStatus(res, tab.id);
    } catch (error) {
      setStatus("error", error.message);
    } finally {
      setAdjusting(false);
    }
  }

  btnUp.addEventListener("click", () => handleDelta(+1));
  btnDown.addEventListener("click", () => handleDelta(-1));

  btnReset.addEventListener("click", async () => {
    if (isAdjusting) return;
    setAdjusting(true);
    try {
      const tab = await getActiveTab();
      const state = await sendToOffscreen({ type: "GET_STATE" });
      if (state.connected && state.tabId === tab.id) {
        setStatus("waiting", "Pausing video and resetting pitch…");
        const res = await whileVideoPaused(
          tab,
          () => sendToOffscreen({ type: "SET_SEMITONES", semitones: 0 })
        );
        updateDisplay(0);
        applyStatus(res, tab.id);
      } else {
        updateDisplay(0);
        setStatus("waiting", "Ready — press +/− to start pitch shifting.");
      }
    } catch (error) {
      setStatus("error", error.message);
    } finally {
      setAdjusting(false);
    }
  });

  /* ------------------------------------------------------------------ */
  /*  Init: fetch current state from the offscreen audio processor       */
  /* ------------------------------------------------------------------ */

  (async () => {
    setStatus("waiting", "Connecting…");

    try {
      await ensureOffscreenDocument();
      const tab = await getActiveTab();
      const state = await sendToOffscreen({ type: "GET_STATE" });
      const sameTab = state.tabId === tab.id;
      updateDisplay(sameTab ? state.semitones : 0);
      applyStatus(state, tab.id);
    } catch (error) {
      setStatus("error", error.message);
    }
  })();
})();

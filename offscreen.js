"use strict";

let stream = null;
let mediaSource = null;
let pitchShift = null;
let audioContext = null;
let tabId = null;
let semitones = 0;

function getState() {
  return {
    connected: Boolean(stream && pitchShift),
    semitones,
    tabId,
  };
}

function stopCapture() {
  if (mediaSource) {
    mediaSource.disconnect();
    mediaSource = null;
  }
  if (pitchShift) {
    pitchShift.disconnect();
    pitchShift = null;
  }
  if (stream) {
    stream.getTracks().forEach((track) => track.stop());
    stream = null;
  }
  tabId = null;
  semitones = 0;
}

async function startCapture(streamId, targetTabId, requestedPitch) {
  stopCapture();

  const capturedStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      mandatory: {
        chromeMediaSource: "tab",
        chromeMediaSourceId: streamId,
      },
    },
    video: false,
  });

  let source;
  let effect;
  try {
    audioContext ??= new AudioContext();
    if (audioContext.state !== "running") await audioContext.resume();
    const rawContext = audioContext;
    const targetPitch = Math.max(-12, Math.min(12, Math.trunc(requestedPitch)));

    source = rawContext.createMediaStreamSource(capturedStream);
    SignalsmithStretch.moduleUrl = chrome.runtime.getURL("content/SignalsmithStretchWorklet.js");
    effect = await SignalsmithStretch(rawContext, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
    effect.configure({ preset: "default", splitComputation: true });

    source.connect(effect);
    effect.connect(rawContext.destination);
    await effect.start({ semitones: targetPitch });

    stream = capturedStream;
    mediaSource = source;
    pitchShift = effect;
    tabId = targetTabId;
    semitones = targetPitch;

    capturedStream.getAudioTracks()[0]?.addEventListener("ended", () => {
      if (stream === capturedStream) stopCapture();
    }, { once: true });

    return getState();
  } catch (error) {
    source?.disconnect();
    effect?.disconnect();
    capturedStream.getTracks().forEach((track) => track.stop());
    throw error;
  }
}

async function setPitch(requestedPitch) {
  if (!pitchShift) throw new Error("Start pitch shifting with + or − first.");

  const context = audioContext;
  const nextPitch = Math.max(-12, Math.min(12, Math.trunc(requestedPitch)));
  const outputTime = context.currentTime + await pitchShift.latency();
  await pitchShift.schedule({ output: outputTime, semitones: nextPitch });
  semitones = nextPitch;
  return getState();
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.target !== "offscreen") return false;

  if (message.type === "GET_STATE") {
    sendResponse(getState());
    return false;
  }

  if (message.type === "STOP_CAPTURE") {
    stopCapture();
    sendResponse(getState());
    return false;
  }

  if (message.type === "SET_SEMITONES") {
    Promise.resolve()
      .then(() => setPitch(message.semitones))
      .then(sendResponse)
      .catch((error) => sendResponse({ error: error.message }));
    return true;
  }

  if (message.type === "START_CAPTURE") {
    startCapture(message.streamId, message.tabId, message.semitones)
      .then(sendResponse)
      .catch((error) => sendResponse({ error: error.message }));
    return true;
  }

  return false;
});
# Tasks Claude Cannot Complete

## Download Tone.js Library

**What needs to be done:**
Download Tone.js (a professional Web Audio library) to use for high-quality pitch shifting.

**Commands to run:**

```bash
cd "D:/Projects/extensions/uniq-pitch/content"
curl -L -o tone.min.js "https://unpkg.com/tone@14.7.77/build/Tone.js"
```

Or download manually:
1. Go to https://unpkg.com/tone@14.7.77/build/Tone.js
2. Save as `D:\Projects\extensions\uniq-pitch\content\tone.min.js`

**Why this is needed:**
The manual pitch-shifting implementations have poor audio quality (choppy, distorted). Tone.js has a production-grade pitch shifter that will give clean, professional results.

**After downloading:**
The `content.js` and `manifest.json` are already configured to use it — just reload the extension.

---

## Alternative: Use a simpler library

If Tone.js is too large (~180KB), you can use **Soundtouchjs** instead (smaller, specialized for pitch shifting):

```bash
cd "D:/Projects/extensions/uniq-pitch/content"
curl -L -o soundtouch.min.js "https://cdn.jsdelivr.net/npm/soundtouchjs@0.1.28/dist/soundtouch.min.js"
```

Then update `manifest.json` to load `soundtouch.min.js` instead of `tone.min.js`.

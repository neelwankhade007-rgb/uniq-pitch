# Uniq Pitch

Uniq Pitch is a Chrome extension that changes the pitch of YouTube audio without changing the video's playback speed. Adjust the pitch from 12 semitones lower to 12 semitones higher.

## Requirements

- Chrome 116 or newer.
- The project files. Use a source checkout or download and extract a project archive.

All runtime files are included, including the icons and Signalsmith audio library. No Node.js, `npm install`, separate library download, or build step is required to install or use the extension.

## Install in Chrome

1. If you downloaded an archive, extract it.
2. Open Chrome and go to **[chrome://extensions](chrome://extensions)**.
3. Turn on **Developer mode** using the switch in the top-right corner of the page.
4. Click **Load unpacked**.
5. Select the project folder that contains `manifest.json` directly—not the archive, `icons` folder, or an outer folder that only contains another project folder.
6. Chrome should show **Uniq Pitch – YouTube Audio Transposer** in your extensions list.

If Chrome displays a warning about developer mode or unpacked extensions, that is expected for an extension installed from local files. This adds the extension to your Chrome browser; it does **not** publish or install it from the Chrome Web Store.

## Use the extension

1. Open a YouTube video in Chrome and wait for the video to load.
2. Click the **Extensions** puzzle-piece button near the address bar. You can pin **Uniq Pitch** there to make it easier to reach.
3. Click **Uniq Pitch** to open its controls.
4. Click **+** to raise the pitch by one semitone, **−** to lower it by one semitone, or **Reset** to return to the original pitch.

The video may pause briefly while the audio is connected or adjusted. If it was playing, it should resume automatically. The displayed value shows the current shift: `+12` is one octave up and `−12` is one octave down. The controls stop at those limits.

## Troubleshooting

- **“Open a YouTube video first.”** Make sure the active Chrome tab is a YouTube video, then reopen the extension.
- **The extension says it is waiting or ready.** Click **+** or **−** to start pitch shifting. Make sure the video has loaded.
- **The extension does not appear in the list.** Repeat **Load unpacked** and select the folder that contains `manifest.json`.
- **The video does not resume or the audio is not right.** Start playback again and try **Reset**. You can also refresh the YouTube tab and reopen the extension.
- **Chrome reports that the extension is unsupported.** This project requires Chrome 116 or newer.

## Updating or removing it

To update, replace the installed project folder with the new version, open **chrome://extensions**, and click **Reload** on the Uniq Pitch card. To remove it, click **Remove** on that card.

## Development

There are no project dependencies or build step. To work on the extension, edit the source files, open **chrome://extensions**, and click **Reload** on its card. Refresh the YouTube tab to load the updated extension code.

The icon PNGs are already included. Only if you want to regenerate them, install Node.js and run this command from the project root:

```bash
node icons/generate-icons.js
```

This optional command uses Node.js built-in modules; it does not require `npm install`.

## Browser support

Chrome 116 or newer is required. Other Chromium-based browsers may support the extension's developer-mode installation, but they are not covered by these instructions.

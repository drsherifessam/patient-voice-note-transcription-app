# Rounds: patient voice notes

A phone app (an installable web app, or PWA) for ward rounds:

- **Photograph the patient label.** Name, MRN and date of admission are read from the photo (English and Arabic) and filled in for you to check.
- **One file per patient**, filed under hospital folders: DAF, KIH, ASUSH, DEMERDASH, My Clinic. You can add, rename or recolour hospitals in Settings.
- **Record voice notes.** They are transcribed on the phone, and you can edit the text.
- **Add colleagues' voice notes** (WhatsApp .opus, .m4a, .mp3, etc.). They are transcribed too and marked with who sent them. On Android, once Rounds is installed, choose **Share → Rounds** in WhatsApp.
- **Add recorded phone calls.** Tap **+ Add recording → Recorded call**. They are transcribed and marked as calls. Speakers are not labelled in the text.
- Share a patient's file as a message or .txt, print it, or save it as a PDF.
- Back up and restore everything as one file.

## Privacy

There is no server and no account. Audio, photos and transcripts are stored and processed **on the phone only**.
The speech-recognition model (OpenAI Whisper, run with transformers.js) is downloaded once from huggingface.co. After that, transcription works offline.

## Putting it on your phone

Open **https://drsherifessam.github.io/patient-voice-note-transcription-app/**

It is served by GitHub Pages from the `main` branch of this repository, so every push to `main` updates the app. (Addresses ending in netlify.app did not open on the phone this was made for.) It runs on any static host that uses https, which phones require for the microphone and for installing apps.

On your phone:
- **Android (Chrome):** menu ⋮ → *Install app*. This also adds Rounds to WhatsApp's Share menu.
- **iPhone (Safari):** Share → *Add to Home Screen*. iPhone has no share-to-app for web apps: in WhatsApp, long-press the voice note → Forward/Share → *Save to Files*, then in Rounds tap **+ Add recording** and pick it.

On first use, open Settings → **Download the speech model now** while on Wi-Fi. The default *Accurate* model is about 250 MB; choose *Balanced* (about 80 MB) on older phones.

## Files

- `index.html`, `css/`, `js/`: the app (`app.js` UI, `db.js` storage, `asr*.js` transcription, `ocr.js` label reading, `inbox.js` shared files)
- `sw.js`: offline support, share target, and the headers that let transcription use several CPU cores
- `vendor/`: bundled libraries: transformers.js 4.3.2 (Apache-2.0), onnxruntime-web (MIT), tesseract.js 7 (Apache-2.0) with English and Arabic data

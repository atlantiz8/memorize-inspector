# 背诵小督察 · Memorize Inspector

A **GitHub Pages** web app that supervises daily Chinese article memorization so parents don't have to sit, read along, and listen to every word.

Built specifically for **Malaysian Chinese (大马华语)** speakers, using the browser's built-in speech recognition plus **Malaysian Mandarin Fuzzy Pinyin Alignment**.

---

## Key Features

- **Word-by-Word Blind Reveal**: Masks the article when reciting begins and flips open characters as your child recites them accurately.
- **Malaysian Chinese Accent Tolerance (大马华语容错)**:
  - Retroflex/dental equivalence (`zh / ch / sh` = `z / c / s`, e.g., 是/四, 知/姿, 山/三)
  - Front/back nasal equivalence (`-in / -ing`, `-en / -eng`, e.g., 心/星, 真/争, 风/分)
  - Tone-lenient matching & polyphone (多音字) awareness
  - Seamless Traditional ↔ Simplified Pinyin matching
- **Logged "Peek Hint" Button (`空格键` / `提示`)**: When stuck, the child can reveal the next 3 characters—logged in amber on the Parent Report so you know where they hesitated.
- **Natural Self-Correction**: If the child stumbles or skips a word and immediately re-says that clause, the aligner backtracks and marks it self-corrected.
- **10-Second Parent Inspection (`只听错漏处`)**: Locally records session audio in the browser and timestamps every sentence. Parents tap one button to listen **only** to the 3–5 second clips where errors or hints occurred.
- **Zero-Backend Assignment Sharing**: Generate a `#assign=...` link to send today's article to your child's tablet via WhatsApp/WeChat.

---

## Speech-to-Text

Recognition runs in Chrome / Edge through the Web Speech API in `zh-CN`. Chrome has no Malaysian Mandarin locale (`cmn-Hans-MY` returns nothing), so the fuzzy pinyin aligner absorbs the accent instead.

Android Chrome in continuous mode holds back Chinese results until the session ends, so on Android the app runs one-utterance sessions back to back and commits each phrase's settled text as it grows. Android also gives the mic to the page's own recorder, and the speech recogniser then hears only silence without raising an error, so sessions on Android are not recorded and have no parent replay.

`speech-test.html` (next to the app) runs speech recognition alone and logs every event, for diagnosing a device.

---

## Local Development & GitHub Pages Deployment

```bash
npm install
npm test
npm run dev
```

### Enable GitHub Pages
1. Push this repository to `main` on GitHub (`https://github.com/atlantiz8/memorize-inspector`).
2. Go to **Settings → Pages → Build and deployment → Source** and select **GitHub Actions**.
3. The included `.github/workflows/deploy.yml` workflow will automatically build and publish your app to `https://atlantiz8.github.io/memorize-inspector/`.

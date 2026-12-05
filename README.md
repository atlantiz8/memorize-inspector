# 背诵小督察 · Memorize Inspector

A **GitHub Pages** web app that supervises daily Chinese article memorization so parents don't have to sit, read along, and listen to every word.

Built specifically for **Malaysian Chinese (大马华语)** speakers and powered by **OpenFormosa BlackBear-ASR (台湾黑熊)** + **Malaysian Mandarin Fuzzy Pinyin Alignment**.

---

## Key Features

- **Word-by-Word Blind Reveal**: Masks the article when reciting begins and flips open characters as your child recites them accurately.
- **Malaysian Chinese Accent Tolerance (大马华语容错)**:
  - Retroflex/dental equivalence (`zh / ch / sh` = `z / c / s`, e.g., 是/四, 知/姿, 山/三)
  - Front/back nasal equivalence (`-in / -ing`, `-en / -eng`, e.g., 心/星, 真/争, 风/分)
  - Tone-lenient matching & polyphone (多音字) awareness
  - Seamless Traditional ↔ Simplified Pinyin matching (BlackBear-ASR outputs Traditional Chinese while Malaysian school texts use Simplified Chinese)
- **Logged "Peek Hint" Button (`空格键` / `提示`)**: When stuck, the child can reveal the next 3 characters—logged in amber on the Parent Report so you know where they hesitated.
- **Natural Self-Correction**: If the child stumbles or skips a word and immediately re-says that clause, the aligner backtracks and marks it self-corrected.
- **10-Second Parent Inspection (`只听错漏处`)**: Locally records session audio in the browser and timestamps every sentence. Parents tap one button to listen **only** to the 3–5 second clips where errors or hints occurred.
- **Zero-Backend Assignment Sharing**: Generate a `#assign=...` link to send today's article to your child's tablet via WhatsApp/WeChat.

---

## Speech-to-Text Modes (Configurable in ⚙️ Settings)

1. **🐻 Hybrid Recommended (`BlackBear-ASR` + `cmn-Hans-MY` Live Preview)** *(Default)*
   - Reveals characters in `<150ms` via Chrome's Malaysian Mandarin (`cmn-Hans-MY`) stream while slicing phrases on natural pauses to verify with **OpenFormosa BlackBear-ASR** on Hugging Face Spaces (`voidful/blackbear-asr-demo`).
   - Optional: Add a free Hugging Face Read Token (`hf_...`) in Settings for higher daily ZeroGPU quota.
2. **🐻 Pure BlackBear-ASR (Hugging Face Space)**
   - 100% BlackBear-ASR via automatic Voice Activity Detection (VAD) WAV chunks.
3. **🖥️ Self-Hosted BlackBear-ASR (`server/blackbear_server.py`)**
   - Run `OpenFormosa/blackbear-asr` (~5.4 GB VRAM recommended) on your own GPU machine or cloud box with zero quota limits:
     ```bash
     git clone https://github.com/OpenFormosa/blackbear-asr && pip install -e ./blackbear-asr
     pip install -r server/requirements.txt
     HF_TOKEN=hf_your_approved_token python server/blackbear_server.py
     ```
4. **⚡ Browser Malaysian Mandarin (`cmn-Hans-MY`)**
   - 100% free, zero GPU quota, instant streaming in Chrome/Edge.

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

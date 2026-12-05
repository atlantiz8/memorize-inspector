# Voice fixtures

Recordings of real recitations, made on the Android tablet (Honor NDL-L09, Chrome 158) through MediaRecorder.

| File | Content |
| --- | --- |
| `youziyin-correct.webm` | 游子吟 read correctly, 45 s (speech in the first ~25 s) |

To hear what desktop Chrome's speech recognition makes of a clip, run:

```sh
node scripts/replay-voice.mjs test-fixtures/voice/youziyin-correct.webm
```

It needs Chrome, ffmpeg and ffprobe, and it calls Google's speech service, so it is a local check and not part of `npm test`.
Set `DEBUG=1` to also print the recognition events.

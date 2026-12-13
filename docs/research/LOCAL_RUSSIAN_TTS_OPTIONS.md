# Local Russian TTS options (Piper / offline, Windows)

**Goal:** free, local, redistributable Russian TTS voice(s) for offline use on Windows, preferring a female/young voice other than `ru_RU-denis-medium`. No cloud TTS. Research based on primary sources (official Piper voices repository, model cards, engine license). No code files were changed.

---

## 1. Bottom line

- Piper's official Russian roster has exactly 4 voices, all `medium` quality, all single-speaker: **denis, dmitri, irina, ruslan**.
- The only **female** Russian Piper voice is **`ru_RU-irina-medium`** (~63 MB ONNX, 22.05 kHz, ~15M params). It is the direct replacement candidate for `ru_RU-denis-medium` (male).
- Redistributability caveat: `irina`'s training-data license is listed as **Unknown** (source: RHVoice). Do not ship it commercially until the voice/derivative-work status is verified. `ruslan` is CC BY-NC-SA (non-commercial only). `denis` and `dmitri` are CC0 (safest, but both male).
- If a guaranteed-redistributable female voice is required, options are: train/fine-tune a Piper voice on CC0/Public-Domain Russian data, or use RHVoice (engine GPLv3+, voice licenses mixed/unknown) or eSpeak-ng (GPLv3+, fully redistributable, robotic quality).
- Windows built-in SAPI voice **Microsoft Irina** (female Russian) is available locally after a one-time language-pack/voice download, but its files are not redistributable (bound to the Windows license).

---

## 2. Piper Russian voices (official repo: rhasspy/piper-voices)

Repository: https://huggingface.co/rhasspy/piper-voices (license tag: MIT; per-voice legal status comes from each MODEL_CARD)
Official index: https://github.com/rhasspy/piper/blob/master/VOICES.md (Russian section lists denis, dmitri, irina, ruslan — medium only)
Engine (successor of archived rhasspy/piper): https://github.com/OHF-Voice/piper1-gpl (GPL-3.0, `pip install piper-tts`)

| Voice | Gender | File (ONNX) | Config | Size | Sample rate | Dataset / training-data license | Training base | Notes |
|---|---|---|---|---|---|---|---|---|
| denis | Male | ru_RU-denis-medium.onnx | ru_RU-denis-medium.onnx.json | ~63 MB | 22.05 kHz | CC0 (OHF-Voice/voice-datasets) | rdh base (nl_BE Flemish, CC0) | Safe to redistribute; male |
| dmitri | Male | ru_RU-dmitri-medium.onnx | ru_RU-dmitri-medium.onnx.json | ~63 MB | 22.05 kHz | CC0 (OHF-Voice/voice-datasets) | hifi_tts_92 (Cori Samuel, Hi-Fi TTS, public-domain-ish) | Safe to redistribute; male |
| irina | Female | ru_RU-irina-medium.onnx | ru_RU-irina-medium.onnx.json | ~63.2 MB | 22.05 kHz | **Unknown** (RHVoice/RHVoice) | hifi_tts_92 | **Only female Russian Piper voice** — redistributability unverified |
| ruslan | Male | ru_RU-ruslan-medium.onnx | ru_RU-ruslan-medium.onnx.json | ~63 MB | 22.05 kHz | CC BY-NC-SA 4.0 (ruslan-corpus.github.io) | rdh base (CC0) | Non-commercial only — not for commercial redistribution |

Direct model URLs (Hugging Face resolve, `main` branch):
- https://huggingface.co/rhasspy/piper-voices/resolve/main/ru/ru_RU/irina/medium/ru_RU-irina-medium.onnx
- https://huggingface.co/rhasspy/piper-voices/resolve/main/ru/ru_RU/denis/medium/ru_RU-denis-medium.onnx
- https://huggingface.co/rhasspy/piper-voices/resolve/main/ru/ru_RU/dmitri/medium/ru_RU-dmitri-medium.onnx
- https://huggingface.co/rhasspy/piper-voices/resolve/main/ru/ru_RU/ruslan/medium/ru_RU-ruslan-medium.onnx

Model cards (primary source for licenses):
- Irina: https://huggingface.co/rhasspy/piper-voices/blob/main/ru/ru_RU/irina/medium/MODEL_CARD  (Dataset URL: https://github.com/RHVoice/RHVoice, License: Unknown)
- Denis: https://huggingface.co/rhasspy/piper-voices/blob/main/ru/ru_RU/denis/medium/MODEL_CARD  (License: CC0)
- Dmitri: https://huggingface.co/rhasspy/piper-voices/blob/main/ru/ru_RU/dmitri/medium/MODEL_CARD  (License: CC0)
- Ruslan: https://huggingface.co/rhasspy/piper-voices/blob/main/ru/ru_RU/ruslan/medium/MODEL_CARD  (License: https://creativecommons.org/licenses/by-nc-sa/4.0/)

All cards state: 1 speaker, quality medium, 22,050 Hz, default inference `noise_scale 0.5`, `noise_w 0.333`, requires Piper 1.5+.

---

## 3. Controllability (speed / pitch / pause / emotion)

Piper (VITS, end-to-end, single-speaker per model) exposes **no pitch control and no emotion control**. Controls that exist:

- **Speed:** `length_scale` (CLI `--length-scale` / Python API `length_scale`). Below 1.0 = faster, above 1.0 = slower. Uses the voice default when unset.
  - Evidence: https://github.com/rhasspy/piper/issues/714 ("main flag ... is --length_scale"); https://docs.pipecat.ai/api-reference/server/services/tts/piper (PiperTTSService settings table)
- **Pause between sentences:** `--sentence-silence <seconds>` (CLI).
- **Variance / speaking style (not pitch):** `noise_scale`, `noise_w` (defaults 0.5 / 0.333 per model cards).
- **SSML:** Piper does not process SSML.
- sherpa-onnx binding for the same ONNX files exposes a `speed` parameter (default 1.0): https://k2-fsa.github.io/sherpa/onnx/tts/all/Russian/vits-piper-ru_RU-irina-medium.html

---

## 4. Fallback: Windows SAPI / system voices (local, no per-request cloud)

- **Microsoft Irina Desktop** — female Russian (ru-RU); **Microsoft Pavel** — male Russian. Built into Windows 10/11 (OneCore/SAPI5); appears after installing the Russian language pack / "Add voices" (one-time internet download, then fully offline, no cloud API per request).
  - Source: Microsoft Support, "Appendix A: Supported languages and voices" (Russian (Russia): Pavel male, Irina female): https://support.microsoft.com/en-gb/accessibility/windows/narrator/appendix-a-supported-languages-and-voices
- Controls: SAPI `IspVoice::SetRate` (-10..10), `SetVolume`; SSML `prosody` for rate/pitch/volume (support varies by voice/engine); `break`/pause support varies; **no emotion**.
- Redistributability: voice files belong to Microsoft and are licensed with Windows, not freely redistributable. An application may use whatever voice is installed on the target machine but cannot bundle Irina.
- Verdict: acceptable local fallback for Windows-only distribution; not suitable if you must ship the voice files yourself.

---

## 5. Other fully offline engines (for comparison)

- **RHVoice** — free open-source synthesizer (engine GPL-3.0-or-later), Windows + SAPI/NVDA; Russian voices include Aleksandr, Anna, Irina, etc. Engine is redistributable; voice-data licenses are mixed/unknown per voice (project lists voices at https://rhvoice.org/ru-voices/). Same caveat as Piper Irina: verify before commercial shipping. Controls: rate/pitch/volume via API. Sources: https://github.com/RHVoice/RHVoice, https://rhvoice.org/
- **eSpeak-ng** — Russian support, GPLv3+, fully free and redistributable, robotic quality; controls: speed (`-s` words/minute), pitch (`-p`). Runs on Windows. Source: https://github.com/espeak-ng/espeak-ng
- **sherpa-onnx** — Apache-2.0 (engine), runs Piper ONNX models offline on Windows with `speed` parameter. Good wrapper if using Piper models from C++/C#/Python.

---

## 6. Recommendation & risks

1. **Preferred Piper candidate:** `ru_RU-irina-medium` (only female Russian Piper voice, distinct from denis). Download ONNX + `.onnx.json` from the rhasspy/piper-voices `main` branch; run with piper-tts (GPL-3.0 engine) or sherpa-onnx (Apache-2.0). Use `length_scale` for speed; no pitch/emotion.
2. **Risk:** `irina`'s training-data license is "Unknown". For a commercial/redistributable product, either (a) confirm RHVoice voice licensing with the rights holders, or (b) train a Piper voice from CC0/Public-Domain Russian speech data, or (c) accept Windows SAPI Irina (not redistributable as a file).
3. **Avoid `ruslan`** if any commercial use is possible (CC BY-NC-SA = non-commercial, share-alike).
4. `denis`/`dmitri` are the only clearly CC0 Piper Russian voices, but both are male — they do not meet the female-voice goal.

---

## Sources

1. Piper voices repository: https://huggingface.co/rhasspy/piper-voices
2. Official voice index (Russian section): https://github.com/rhasspy/piper/blob/master/VOICES.md
3. Model cards: Irina / Denis / Dmitri / Ruslan (MODEL_CARD links in section 2 above)
4. Piper engine (current): https://github.com/OHF-Voice/piper1-gpl (GPL-3.0)
5. Piper speed/pause controls: https://github.com/rhasspy/piper/issues/714 ; https://docs.pipecat.ai/api-reference/server/services/tts/piper
6. sherpa-onnx Piper Irina (speed param): https://k2-fsa.github.io/sherpa/onnx/tts/all/Russian/vits-piper-ru_RU-irina-medium.html
7. Windows SAPI voices: https://support.microsoft.com/en-gb/accessibility/windows/narrator/appendix-a-supported-languages-and-voices
8. RHVoice: https://github.com/RHVoice/RHVoice ; https://rhvoice.org/ru-voices/
9. eSpeak-ng: https://github.com/espeak-ng/espeak-ng

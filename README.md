# Vaani Pay: voice-first UPI in your mother tongue

Send and check UPI payments **by speaking Malayalam, Tamil, Hindi or English**. It's built for elders, first-time smartphone users, visually impaired people, and vendors who can't stop to tap through 6 to 8 screens.

> **No API keys. No `.env` file. No `npm install`. It uses only Node.js, with zero dependencies.**

---

## ▶️ How to run (2 minutes)

### Step 0: Install Node.js (skip if `node -v` shows v18 or higher)

```bash
# Windows (PowerShell)
winget install OpenJS.NodeJS.LTS

# macOS
brew install node

# Ubuntu / Debian
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs
```

Or download the LTS installer from https://nodejs.org. Afterwards, close and reopen your terminal, then check with `node -v`.

### Step 1: Get the code

```bash
git clone https://github.com/YOUR-USERNAME/vaani-pay.git
cd vaani-pay
```

(No git? Click **Code → Download ZIP** on GitHub, unzip it, and open a terminal inside the `vaani-pay` folder.)

### Step 2: Start the app

```bash
node server.js
```

You should see:

```
Vaani Pay running on http://localhost:3000 (no API keys required)
```

### Step 3: Open it

Open **http://localhost:3000** in **Google Chrome or Microsoft Edge**. Those browsers support the live microphone.

To stop the app, press `Ctrl + C` in the terminal.

---

## 🎙 Try it in 30 seconds

1. Choose a language at the top: **മലയാളം · தமிழ் · हिन्दी · English**.
2. Click the big **mic button**, allow microphone access, and say something like:
   - Malayalam: *"പാൽക്കാരന് 200 രൂപ അയക്കുക"* (send ₹200 to the milkman)
   - Tamil: *"ஆன்ட்டிக்கு 500 அனுப்பு"* (send ₹500 to aunty)
   - Hindi: *"दूधवाले को 200 भेजो"*
   - English: *"Send 200 rupees to the milkman"*
3. Say **yes** (ശരി / சரி / हाँ), enter **any 4 digits** on the PIN pad, and you'll see the receipt.

**No microphone, or it's blocked?** Click any of the phrase buttons under **"Try saying"**, or type in the text box. They go through the same voice pipeline.

**Worth trying:**
- *"Biju-nu 5000 ayakkuka"*: a new, unverified payee and a large amount trigger spoken scam warnings and a second "yes".
- *"Pay the auto driver 80"*: two people share that role, so it asks "Murugan or Selvam?"
- **⚠ Simulate scam collect request** (right panel): catches the "approve to receive a refund" trap.
- **Zero-look mode** (top right): high contrast, extra-large text, tap anywhere to talk.

> This is a prototype, so no real money moves. The PIN is never heard, spoken or sent to the server.

---

## 🛠 Troubleshooting

| Problem | Fix |
|---|---|
| `node: command not found` | Install Node.js (Step 0), then **reopen** the terminal |
| `EADDRINUSE` (port 3000 busy) | Run on another port. Mac/Linux: `PORT=4000 node server.js` · Windows PowerShell: `$env:PORT=4000; node server.js`. Then open http://localhost:4000 |
| Mic button does nothing | Use Chrome or Edge, open it at `localhost` (not an IP address), and allow the microphone from the 🔒 icon in the address bar |
| Malayalam/Tamil is read aloud in English | That voice isn't installed on this computer. The captions still show in the right language, and Android Chrome usually has these voices |

---

## 🐳 Optional: run with Docker

If you have Docker installed:

```bash
docker compose up --build
```

Then open **http://localhost:3000**. To stop it, run `docker compose down`.

---
## What it does

| | Feature | Why it matters |
|---|---|---|
| 🗣 | **Speak in your own language**: ml / ta / hi / en, native script or romanised | No English menus, no small buttons |
| 📒 | **Voice Alias & Relationship Book**: "milkman / paalkaran / doodhwala / பால்காரர்" resolves to a verified UPI ID | Elders say roles, not `ramesh.kerala@okicici` |
| 🤔 | **Ambiguity handling**: two auto drivers? It asks "Murugan or Selvam?" | It never guesses with money |
| 🛡 | **Scam & error guardrails** before the PIN pad unlocks | Stops the most common UPI frauds |
| 🚨 | **Collect-request trap detector**: "This will TAKE ₹4,999 from your account. You never need a PIN to receive money." | The #1 UPI scam on elders |
| 🔇 | **PIN never touches voice**: mic is off, keypad is shuffled, PIN is never sent to the server (the server rejects any request containing one) | No more handing your phone and PIN to a stranger |
| ◐ | **Zero-look mode**: black/yellow high contrast, huge type, tap anywhere to talk, haptic pulses, every state read aloud | Usable by low-vision users |
| 🔗 | **`upi://pay` intent hand-off**: every confirmed payment produces a standard NPCI deep link | Pre-UPI intent layer that sits in front of any UPI app |

### Guardrail rules (`src/guardrails.js`)

| Code | Trigger | Severity |
|---|---|---|
| `NEW_PAYEE` | Never paid this person before | high → needs a second "yes" |
| `UNVERIFIED` | UPI ID not verified by family | high |
| `HIGH_AMOUNT` | Above ₹2,000 (configurable) | high |
| `UNUSUAL_FOR_PAYEE` | ≥3× what you usually pay them ("You usually pay ₹200, this time ₹2,000") | warn |
| `RAPID_REPEAT` | Same person paid in the last 10 min (duplicate) | warn |
| `DAILY_LIMIT` | Crosses the daily limit | warn |
| `LATE_NIGHT` | 11 pm – 5 am ("Is someone pressuring you?") | warn |
| `NOT_IN_BOOK` | Spoken name not in book and no UPI ID | **blocked** |
| `INSUFFICIENT` / `OVER_UPI_LIMIT` | Balance / ₹1 lakh limit | **blocked** |
| `COLLECT_DEDUCTS` + `SCAM_KEYWORDS` | Collect request; "refund / prize / KYC / cashback" in its note | critical |

The server enforces these rules too: `/api/pay` refuses blocked payments, and refuses high-risk ones without the second confirmation.

---

## Architecture: local-first, zero keys

```
 Mic ──► Web Speech API (browser, ml-IN / ta-IN / hi-IN / en-IN)  ─┐
 Tap a phrase / type ──────────────────────────────────────────────┤  (fallback, works with no mic)
                                                                   ▼
            ┌──────────────── Node server (no dependencies) ────────────────┐
            │ normalize → numbers → intent → alias resolver → guardrails    │
            │ (Indic digits, chillus,  (do hazaar paanch sau = 2500,        │
            │  agglutinated suffixes)   irunooru = 200, ढाई सौ = 250)       │
            └───────────────────────────────────────────────────────────────┘
                                                                   ▼
 speechSynthesis readback (browser) ◄── confirm card + warnings ── secure PIN pad ── receipt + upi:// link
```

| Layer | Implementation | If it gets expensive or stops working |
|---|---|---|
| Speech-to-text | Browser Web Speech API, no key | Phrase buttons and typed input feed the same local NLU, so every feature still works |
| Understanding | Local rule-based multilingual NLU (`src/nlu/`) | Nothing external to break: deterministic and offline |
| Fraud checks | Local rules engine (`src/guardrails.js`) | Same: offline |
| Voice readback | Browser `speechSynthesis`, no key | Falls back to an English voice and large on-screen captions if a language voice isn't installed |
| Payments | Simulated ledger and a standard `upi://pay` intent | Production path: hand off to any UPI app or partner PSP via the intent link |

**Honest note on speech recognition:** Chrome's Web Speech API is free and keyless, but Chrome sends the audio to Google's speech service, so live mic recognition needs internet. Everything after the transcript (understanding, fraud checks, the PIN, the ledger) runs locally. On-device ASR (for example Vosk or AI4Bharat IndicConformer) is the roadmap step for fully offline voice.

---

## Demo script (≈2.5 min)

1. **Malayalam, happy path:** tap the mic and say *"പാൽക്കാരന് 200 രൂപ അയക്കുക"*. It resolves to Raghavan (milkman) with no warnings. Say *"ശരി"*, the shuffled PIN pad appears with the mic off, then the receipt and the `upi://` link.
2. **Ambiguity:** *"ഓട്ടോക്കാരന് 80 രൂപ കൊടുക്കുക"* → "Murugan or Selvam?" → say *"Murugan"*.
3. **Scam guardrails:** *"Biju-nu 5000 ayakkuka"* → new payee + unverified + large amount, a risk bar at 100, and it needs "yes" twice. Say *"വേണ്ട"* to cancel.
4. **Collect trap:** click *Simulate scam collect request*. You get a red alert: "This will TAKE ₹4,999… you never need a PIN to receive money." Say *"venda"* to decline and report it.
5. **Tamil + zero-look:** switch to தமிழ், turn on zero-look mode, and say *"ஆன்ட்டிக்கு 500 அனுப்பு"*.
6. **Hindi numbers:** *"Doodhwale ko do hazaar bhejo"* → "You usually pay ₹200, this time ₹2,000."

Tip: set `LATE_NIGHT_CHECK=false` if you record at night, so the late-night warning doesn't appear on every payment.

---

## Project layout

```
server.js               HTTP server + JSON API (no dependencies)
src/nlu/normalize.js    Indic digit/chillu/nukta normalisation, fuzzy matching
src/nlu/numbers.js      Spoken amounts in 4 languages
src/nlu/lexicon.js      Intent words + relationship roles (ml/ta/hi/en)
src/nlu/resolver.js     Alias → contact resolution, ambiguity, unknown names
src/nlu/index.js        Intent detection with conversation context
src/guardrails.js       Scam & error rules, collect-trap detection
src/store.js            In-memory demo ledger (resets on restart)
src/upi.js              upi://pay deep links
public/                 Web app (vanilla JS, no build step)
test/                   node --test suite (14 tests)
```

API: `GET /api/state`, `POST /api/parse`, `POST /api/check`, `POST /api/pay`, `POST /api/contacts`, `POST /api/collect/simulate`, `POST /api/collect/:id/decide`, `POST /api/reset`, `GET /api/health`.

Run tests with `npm test`.

## Prototype limits

- No real money moves. The bank PIN screen is simulated; in production that step is the UPI app's own secure PIN or biometric screen.
- Malayalam and Tamil voices for read-back depend on the device (Android Chrome usually has them; desktop may fall back to English audio with native captions).
- Translations should be reviewed by native speakers before launch.

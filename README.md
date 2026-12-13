<div align="center">

# JanSaathi

### आपका सरकारी साथी · Your government helper

**Speak once. Find your schemes. Verify documents. Fill the real form. All by voice.**

[![Video Demo](https://img.shields.io/badge/Video%20Demo-youtube.com%20-FF0000?style=for-the-badge&logo=youtube&logoColor=white)](https://youtu.be/qMgkCOT8kCQ)
![React](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115-009688?style=for-the-badge&logo=fastapi&logoColor=white)
![LLM](https://img.shields.io/badge/LLM-Self--hosted%20Ollama-000000?style=for-the-badge)
![Languages](https://img.shields.io/badge/Languages-4%20Indian-FF6B35?style=for-the-badge)

*India Runs on Voice · Grand Finale · Civic services · Team MIND OVER MODEL*

</div>

---

## The problem

**The schemes exist. People can't reach them.**

| Can't find | Can't read | Can't type |
|---|---|---|
| Schemes are scattered across central and state portals. | Long forms and official jargon, mostly in English or Hindi. | For first-time internet users, typing is the first barrier. |

Only **2.44%** of Karnataka's ₹725.33 crore workers' welfare fund was used, mostly because workers didn't know about it.

## The solution

**From question to filled form. Done by voice.**

1. **Speak:** ask in your own language. Wispr Flow turns speech into text.
2. **Get matched:** fixed rules check your profile against about 4,600 central and state schemes and show the ones you qualify for.
3. **Verify documents:** scan with the camera or upload a PDF. Saathi guides you by voice.
4. **Fill the real form:** the official application form, filled by speaking.
5. **Hear it back:** Saathi speaks every answer and every step in your language.

> Priya, 20, rural Rajasthan: *"क्या मेरे लिए कोई स्कॉलरशिप है?"* → matching scholarships, documents checked, form filled.

[Watch the demo on YouTube](https://youtu.be/qMgkCOT8kCQ)

---

## What's live today

| Feature | What it does |
|---|---|
| **Voice form filling** | The official **PMJJBY** and **PMSBY** application forms (PDF), filled by speaking and checked field by field. The finished PDF is printed and handed in at the bank, post office or CSC. |
| **Document check, 2 ways** | A **camera scanner** (a card-shaped frame, spoken tips, the user presses the button; Aadhaar asks for the front, then the back, and merges them) or a **photo/PDF upload**. The voice guide helps with both. |
| **Three-stage verification** | 1. Is it the right document (template check)? 2. Do the name, age, gender and state match the profile? 3. Do the documents agree with each other (e.g. the father's name on the passbook vs the Aadhaar)? Names are compared across scripts: गुरप्रीत सिंह matches Gurpreet Singh. |
| **Scheme search (RAG)** | A search index of about 4,600 central and state schemes built from public myScheme data, plus 21 hand-verified schemes. Rebuild it to pick up new schemes. |
| **Rule-based matching** | Eligibility is decided by rules, not the AI: each scheme shows as *eligible*, *maybe* (with what to confirm) or ruled out, with the reasons. |
| **Self-hosted LLM** | Ollama runs on our own server, so citizen data does not go to a third-party model. |
| **Natural voice** | Wispr Flow for speech in, ElevenLabs for speech out, with the browser's speech as a fallback. |
| **Avatar in a saree** | Saathi, a lip-synced 3D avatar in a traditional saree, speaks Hindi, English, Gujarati and Punjabi. |
| **Money insights** | "What if" answers and the benefits a family is missing ("rupees left on the table"). |
| **Works offline** | An installable app (PWA): the app and the official forms keep working without internet. |

## Trust by design

**A familiar face people trust.** Saathi wears a traditional saree and speaks like a helper at the panchayat office, not like a website. For first-time users, a familiar-looking person makes a government tool feel safe to talk to.

- **Wispr Flow:** accurate speech-to-text, even with mixed Hindi and English.
- **ElevenLabs:** natural Indian voices, lip-synced to the avatar using ElevenLabs' character timestamps.

---

## Architecture

**How a spoken question becomes an answer**

```mermaid
flowchart LR
    A[Citizen speaks] -->|Wispr Flow: speech to text| B[FastAPI + profile<br/>age, state, income, category]
    B --> C[RAG retrieval<br/>scheme index, SQLite FTS5]
    C --> D[Ollama + reply guard<br/>self-hosted LLM, unverified figures removed]
    D --> E[Saathi speaks<br/>ElevenLabs voice + 3D GLB avatar]
```

| Path | Steps |
|---|---|
| **Document path** | Camera scan or PDF upload → OCR (Tesseract: English, Hindi, Gujarati, Punjabi) → rule-based template, profile and cross-document checks → ID numbers masked; the file itself is never stored |
| **Form path** | Matched scheme → official form → fields filled by voice and checked → filled PDF to print and sign |
| **Matching path** | Profile → rules over every scheme's extracted conditions → eligible / maybe / ruled out, with reasons |

## Security and privacy

**A government helper must keep data safe and never invent benefits.**

| | How |
|---|---|
| **No outside LLM** | The LLM is self-hosted **Ollama**. With `GROQ_API_KEY` left empty (the deployment setting), no text goes to a cloud model. |
| **Speech becomes text first** | Wispr Flow converts speech to text; the rest of the pipeline works only on text. |
| **Rule-based document check** | Fixed rules check the document type, name, number format and Aadhaar checksum. The local model may only fill in a name the rules missed, and only if that name is printed in the text, so it cannot invent one. |
| **Masked, not kept** | Documents are read in memory and discarded. Aadhaar and PAN numbers are masked in every response and on screen (e.g. `XXXX XXXX 1234`), and ID numbers are redacted from document text before the local model reads it. |
| **Never invents benefits** | The reply guard removes amounts and figures that are not in the verified schemes or the search results. Vague questions get a clarifying question instead of a guess. |

## How we're different

**Others answer questions. JanSaathi gets the form done.**

| | myScheme | Jugalbandi | **JanSaathi** |
|---|---|---|---|
| Voice in, voice out | No, a text portal | WhatsApp voice notes | **Live voice + avatar** |
| Schemes matched to you | Typed questionnaire | Chat answers | **Spoken profile** |
| Checks your documents | Lists them only | No | **Yes, scan or PDF** |
| Fills the real form | No, sends you onward | No | **Yes, by voice** |
| Where the AI runs | No AI assistant | Cloud LLM | **Self-hosted Ollama** |
| Trusted face | No | No | **Saathi avatar** |

## Future scope

**"Find the money your family is owed."**

- **Last mile, from scheme to money in the account:** apply, track the status and follow up by voice until the benefit is credited.
- **DigiLocker and government APIs:** pull verified documents from DigiLocker, and live eligibility from myScheme (via API Setu) and other scheme APIs.
- **Every local language:** more Indian languages, with each translation checked by language experts.
- **Every form, by voice:** new bank accounts, insurance forms, asset transfer documents. India runs on voice, end to end.

---

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19 + TypeScript, Vite, Tailwind CSS, Three.js / React Three Fiber (avatar), pdf-lib (official forms), vite-plugin-pwa (offline) |
| Backend | FastAPI, Pydantic v2, SQLite FTS5 (scheme search, BM25), JSON file store |
| AI | Ollama (self-hosted LLM, default `llama3.2`) |
| Documents | Tesseract OCR (eng + hin + guj + pan), pypdfium2 (PDFs, including password-protected e-Aadhaar) |
| Voice | Wispr Flow (speech to text), ElevenLabs `eleven_v3` with timestamps (speech + lip-sync), Rhubarb Lip Sync (optional), Web Speech API (fallback) |

## Setup

Run the backend and the frontend in two terminals.

**Prerequisites**
- Python 3.11 or 3.12, Node.js 18+
- Tesseract OCR with the Indian language packs: `sudo apt-get install tesseract-ocr tesseract-ocr-hin tesseract-ocr-guj tesseract-ocr-pan` (macOS: `brew install tesseract tesseract-lang`)
- [Ollama](https://ollama.com) with a model: `ollama pull llama3.2`
- Optional: `FLOW_API_KEY` (Wispr Flow) and `ELEVENLABS_API_KEY` + `ELEVENLABS_VOICE_ID`. Without them the browser's own speech is used.

**Backend**
```bash
cd backend
cp .env.example .env        # set OLLAMA_BASE_URL / OLLAMA_MODEL; leave GROQ_API_KEY empty
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python -m scripts.ingest_schemes   # downloads the scheme data and builds data/schemes.db
uvicorn app.main:app --reload --port 8000
```
API docs: `http://localhost:8000/docs` · health: `http://localhost:8000/api/health`

**Frontend**
```bash
cd frontend
cp .env.example .env        # VITE_API_URL=http://localhost:8000
npm install
npm run dev                 # http://localhost:3000
```

**Ollama settings** (in `backend/.env`): `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `OLLAMA_NUM_CTX`. On a CPU-only machine, `OLLAMA_CHAT_TIMEOUT` (default 120 s) and `OLLAMA_MAX_TOKENS` (default 512) keep chat answers in time. A 3B model answers better than a 1.5B one. In GitHub Codespaces the dev container installs and starts Ollama for you.

**Development only:** setting `GROQ_API_KEY` makes Groq answer first, with Ollama as the fallback, and adds Groq Whisper as a speech-to-text fallback. Leave it empty wherever real citizen data is used.

**Tests:** `cd backend && python -m pytest`

## Scheme data and matching

| Part | What it does |
|---|---|
| **Data** | About 4,600 schemes from public myScheme data on Hugging Face ([GovtScheme_AI](https://huggingface.co/datasets/pramanikkunal65/GovtScheme_AI), MIT; [Multilingual_Government_Schemes_Dataset](https://huggingface.co/datasets/Shree0804/Multilingual_Government_Schemes_Dataset)), plus 21 hand-verified schemes in `scheme_reference.py`. Schemes from the dataset are marked unverified, and users are asked to confirm them on the official page. |
| **Ingestion** | `python -m scripts.ingest_schemes` downloads the data, reads each scheme's conditions from its eligibility text (age, gender, caste, income, student, disability, occupation...) and builds the search index. Re-run it to pick up new schemes. |
| **Retrieval** | BM25 search limited to central schemes and the user's state. Hindi, Punjabi and Gujarati questions are turned into English search words first. |
| **Matching** | `matcher.py` and `eligibility.py`: rules, not the LLM, decide eligibility. The LLM only writes the explanation. |

## Folder structure

```
Jansaathi/
├── frontend/src/
│   ├── components/
│   │   ├── tabs/                 # Dashboard, Chat, Profile, Verify
│   │   ├── DocumentScanner.tsx   # Camera scanner with voice tips, front + back for Aadhaar
│   │   ├── FormFillModal.tsx     # Official form filled by voice
│   │   ├── AvatarCanvas.tsx      # 3D Saathi avatar, saree, lip-sync
│   │   ├── VoiceProfileFill.tsx  # Profile filled by speaking
│   │   └── InsightsPanel.tsx     # What-if and missed benefits
│   ├── services/                 # API client, voice (TTS / STT)
│   └── utils/                    # documents, frameQuality, officialForms, guide scripts
├── frontend/public/forms/        # Official PMJJBY / PMSBY PDFs and their field layouts
├── backend/app/
│   ├── api/                      # chat, schemes, verify, forms, tts, stt, profile, health
│   └── services/
│       ├── ai.py                 # Ollama (and optional Groq), prompts, RAG chat
│       ├── doc_check.py          # OCR and the three-stage document check
│       ├── doc_fields.py         # Document templates and the details read from them
│       ├── doc_match.py          # Name / age / state matching across scripts and documents
│       ├── pii.py                # Masking and redaction
│       ├── scheme_store.py       # Scheme search index
│       ├── matcher.py, eligibility.py  # Rule-based matching
│       └── reply_guard.py        # Removes unverified figures
├── backend/scripts/ingest_schemes.py
├── notification-engine/          # Scheme alerts (run separately)
└── .devcontainer/                # Codespaces: installs and starts Ollama
```

## Limitations

- **Two official forms so far:** PMJJBY and PMSBY. Other schemes link to their official application page.
- **Scheme data is a copy, not an official feed:** official myScheme access needs API Setu approval. Conditions read from free text can be missed, so unclear ones are shown as "please confirm".
- **Profiles are stored as plain JSON on one server**, without encryption at rest or OTP login yet; all demo visitors share one profile.
- **A small local model is slower** than a cloud model on a CPU; replies are kept short so they arrive in time.
- **Four languages today:** Hindi, English, Gujarati and Punjabi.

---

<div align="center">

**JanSaathi:** Government help, in your language, by voice.

[github.com/GhiyadShreya/Jansaathi](https://github.com/GhiyadShreya/Jansaathi) · Team MIND OVER MODEL

</div>

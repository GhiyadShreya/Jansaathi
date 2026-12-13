<div align="center">

# 🏛️ JanSaathi

### AI-Powered Citizen Assistance Platform

*Helping Indian citizens discover government schemes through multilingual, voice-first AI*

<br/>

[![Video Demo](https://img.shields.io/badge/Video%20Demo-youtube.com%20-FF0000?style=for-the-badge&logo=youtube&logoColor=white)](https://youtu.be/qMgkCOT8kCQ)

![Version](https://img.shields.io/badge/version-1.0.0-orange?style=for-the-badge)
![React](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115-009688?style=for-the-badge&logo=fastapi&logoColor=white)
![Groq](https://img.shields.io/badge/LLM-Groq-F55036?style=for-the-badge)
![Languages](https://img.shields.io/badge/Languages-4%20Indian-FF6B35?style=for-the-badge)

</div>

---

## 🎬 Demo

| | Link |
|---|---|
| 🎥 **Video Demo** | **[Watch on YouTube](https://youtu.be/qMgkCOT8kCQ)** |

---

## 📖 Overview

**JanSaathi** *(Jan = People, Saathi = Companion)* is a citizen assistance platform built to bridge the gap between government welfare schemes and the people they serve.

- 🎤 Users interact via **voice or text** in their preferred language
- 🧠 An **LLM via Groq** (`qwen/qwen3.8-27b`, with `openai/gpt-oss-120b` as backup) answers questions, grounded in a **verified reference of 21 central schemes** and a **search index of ~4,600 central and state schemes**
- ⚖️ **Eligibility is decided by rules, not the AI**: every scheme is checked against the user's profile and shown as eligible, "maybe" (with what to confirm) or ruled out
- 👤 A **3D talking avatar** provides a conversational, accessible interface
- 🌐 Currently supports **Hindi, English, Gujarati, and Punjabi**


---

## ✅ Implemented Features

| Feature | Description |
|---|---|
|  **Voice Input** | Speech-to-text on the backend (Wispr Flow, or Groq Whisper), with the browser's Web Speech API as a fallback; profiles and forms can be filled by voice, several answers at once |
|  **Voice Output** | Natural Indian-language voices via ElevenLabs TTS (cached on the server), with browser speech as a fallback |
|  **4-Language Support** | Hindi, English, Gujarati, and Punjabi across UI, chat, and voice |
|  **3D Avatar (Saathi)** | GLB avatar rendered with React Three Fiber; lip-sync follows the playing audio's clock using Rhubarb mouth cues |
|  **AI Chat** | Scheme questions answered by Groq LLM from search results (RAG), with follow-up questions understood from the last messages; Ollama is a local fallback, and a fixed reply lists what was found if no model answers |
|  **Scheme Personalization** | Rule-based matching on age, gender, income, category, occupation, state, disability and life situation (student, widow, pregnant...), with the reasons and what to confirm on each card |
|  **Answer Safeguards** | Official scheme names and links; figures not found in the sources are removed automatically; schemes from the unofficial copy are marked unverified; vague or unanswerable questions get a clarifying question or an honest "no checked information" instead of a guess |
|  **Document Verification** | Image upload with Tesseract OCR that detects Aadhaar cards and income certificates, plus AI document checks |
|  **Login** | Mobile-number sign-in kept in the browser (no OTP verification yet) |
|  **Notification Engine** | Standalone Python scheduler for scheme alerts and reminders (run separately) |

---

## 🚧 Planned Features

| Feature | Description |
|---|---|
|  **Semantic Search** | Vector search (embeddings) alongside today's keyword search, if testing shows keyword search misses schemes |
|  **Airavata + IndicTrans** | Production-grade Indic language translation |
|  **Bhashini TTS** | Government-backed Indian language speech synthesis |
|  **vLLM Inference** | Scalable, multi-user LLM serving |
|  **PostgreSQL + Redis + Qdrant** | Full production database architecture |
|  **Per-User Accounts** | OTP-verified login with separate profiles and chat history |
|  **WhatsApp Notifications** | Scheme deadline alerts via WhatsApp |
|  **Production Cloud** | Tata Cloud / hybrid infrastructure |
|  **More Languages** | Tamil, Telugu, Bengali, Marathi, and others |

---

## 🏗️ Architecture Diagram

```mermaid
flowchart TD
    subgraph Client [Client Layer]
        A([User])
        B[React Frontend + 3D Avatar]
    end

    subgraph Backend [Backend Services]
        C[FastAPI Backend]
        E[(JSON Data Store)]
        H[Document Verification: Tesseract OCR]
        R[Verified Scheme Reference + Reply Guard]
        S[(Scheme Index: SQLite FTS5)]
        M[Rule-based Matcher]
    end

    subgraph External [External AI & Voice Services]
        F[Groq LLM: qwen3.8-27b / gpt-oss-120b]
        F2[Ollama: optional local fallback]
        T[ElevenLabs TTS]
    end

    subgraph Workers [Run Separately]
        I[Notification Engine: Python Scheduler]
    end

    A -- "Voice/Text Input" --> B
    B -- "Text + Voice Output" --> A
    B -- "REST API Call" --> C

    C -- "Read/Write" --> E
    C -- "Process Images" --> H
    C -- "Search question" --> S
    C -- "Profile" --> M
    M -- "Reads conditions" --> S
    C -- "Prompt + Profile + Search Results" --> F
    C -. "If Groq fails" .-> F2
    F -- "Reply" --> R
    R -- "Checked Reply" --> C
    C -- "Text to Speak" --> T
    T -- "Audio (cached)" --> C

    I -- "Read/Write Alerts" --> E
```

---

## 🔄 User Flow Diagram

```mermaid
flowchart TD
    A([🚀 Open JanSaathi]) --> B[Login with Mobile Number]
    B --> C[🌐 Select Language\nHindi · English · Gujarati · Punjabi]
    C --> D[👤 Complete Profile\nAge · Income · Category · State]
    D --> E{How would you like to interact?}

    E -->|🎤 Voice| F[Mic Captures Speech]
    E -->|⌨️ Text| G[User Types Query]

    F --> H[🔄 Speech-to-Text\nWispr Flow · Groq Whisper · Web Speech]
    G --> I
    H --> I[⚙️ FastAPI Backend\nQuery + Profile]

    I --> J[🤖 Groq LLM\nGrounded in Verified Schemes + Search Results]
    J --> K[🛡️ Reply Guard\nRemoves Unverified Figures]

    K --> L{Output Format}
    L -->|Text| M[👤 Avatar Displays Response]
    L -->|Audio| N[🔊 ElevenLabs Voice Output]

    M --> O([📋 User Reviews Schemes])
    N --> O

    O -->|📄 Upload Docs| P[🛡️ OCR Document Verification]
    P --> Q([✅ Document Type Detected])

    style A fill:#4A90D9,color:#fff,stroke:#2c6fad
    style J fill:#F5A623,color:#fff,stroke:#c07d00
    style Q fill:#27AE60,color:#fff,stroke:#1e8449
```

---

## ⚙️ Tech Stack

<br/>

**Frontend**

| Technology | Purpose |
|---|---|
| React 19 + TypeScript | UI framework |
| Vite | Build tool and dev server |
| Tailwind CSS + Motion | Styling and animation |
| Three.js + React Three Fiber | 3D GLB avatar with lip-sync, expressions and idle motion |
| react-markdown + remark-gfm | Formatted chat replies |
| Web Speech API | Voice input (and fallback voice output) |

<br/>

**Backend**

| Technology | Purpose |
|---|---|
| FastAPI (Python) | REST API server |
| Pydantic v2 | Data validation and schemas |
| Tesseract + pytesseract + Pillow | OCR for document verification |
| JSON file store | Lightweight data persistence |
| SQLite FTS5 | Scheme search index (keyword search, BM25 ranking) |

<br/>

**AI / Voice**

| Technology | Status | Purpose |
|---|---|---|
| Groq — `qwen/qwen3.8-27b`, `openai/gpt-oss-120b` | ✅ Current | LLM for chat, translation of scheme cards, document checks |
| Groq Whisper (`whisper-large-v3`) | ✅ Current | Speech-to-text when Wispr Flow is not set |
| Ollama — Llama 3.2 | ✅ Optional | Local fallback when Groq is unavailable |
| ElevenLabs (`eleven_v3`) | ✅ Current | Text-to-speech in Hindi, English, Gujarati and Punjabi |
| Wispr Flow | ✅ Optional | Speech-to-text for voice input (see *Voice pipeline* below) |
| Web Speech API | ✅ Current | Fallback voice input and output |
| Rhubarb Lip Sync | ✅ Optional | Mouth shapes for the avatar from the TTS audio |
| Bhashini TTS | 🚧 Planned | Production Indic TTS |
| Airavata + IndicTrans | 🚧 Planned | Indic language translation |
| vLLM | 🚧 Planned | Scalable inference |
| Vector search (e.g. Qdrant) | 🚧 Planned | Semantic search alongside keyword search |

---

## 🌐 Supported Languages

| Language | Code | UI | Voice Input (STT) | Voice Output (TTS) |
|---|---|---|---|---|
| English  | `en` | ✅ | ✅ | ✅ |
| Hindi    | `hi` | ✅ | ✅ | ✅ |
| Gujarati | `gu` | ✅ | ✅ | ✅ |
| Punjabi  | `pa` | ✅ | ✅ | ✅ |

> 🚧 Tamil, Telugu, Bengali, and Marathi support is planned for future releases.

---

## 🚀 Setup & Installation

> Run the **backend** and **frontend** in two terminals.

**No API keys are needed to start.** Without keys the app still opens and you can use the main screens:

- scheme matching works fully (it is rule-based)
- chat lists the schemes found for a question, with links, instead of an AI answer (or uses Ollama if it runs)
- voice input and output use the browser's built-in speech
- OCR document detection works fully once Tesseract is installed

> **GitHub Codespaces:** the dev container (`.devcontainer/`) installs Ollama and a small model on creation and starts it on every start, so the AI fallback is always there.

<br/>

### Prerequisites

- Python **3.11 or 3.12** (the pinned Pillow version has no wheels for 3.13+)
- Node.js **18+**
- **Tesseract OCR** for document upload
  - Ubuntu/Debian: `sudo apt-get install tesseract-ocr`
  - macOS: `brew install tesseract`
  - Windows: [installer](https://github.com/UB-Mannheim/tesseract/wiki)
  - Hindi, Gujarati and Punjabi text: also install `tesseract-ocr-hin tesseract-ocr-guj tesseract-ocr-pan` (Ubuntu/Debian)
- **Rhubarb Lip Sync** for the avatar's mouth shapes (optional; without it the browser builds them from the audio): download from [rhubarb-lip-sync releases](https://github.com/DanielSWolf/rhubarb-lip-sync/releases), put `rhubarb` on your `PATH` or set `RHUBARB_PATH`, and install `mpg123` to convert the ElevenLabs MP3s for it
- A **Groq API key** ([console.groq.com](https://console.groq.com/))
- **ElevenLabs** API key and voice ID for voice output (optional; the browser voice is used without them)

<br/>

### ⚙️ Terminal 1 — FastAPI Backend

```bash
cd backend
cp .env.example .env        # then fill in GROQ_API_KEY (and ELEVENLABS_* for voice)
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python -m scripts.ingest_schemes   # downloads the scheme data and builds data/schemes.db, the search index
uvicorn app.main:app --reload --port 8000
```

> API docs available at `http://localhost:8000/docs` · health check at `http://localhost:8000/api/health`

<br/>

### 🌐 Terminal 2 — React Frontend

```bash
cd frontend
cp .env.example .env        # VITE_API_URL=http://localhost:8000
npm install
npm run dev
```

> App available at `http://localhost:3000`

<br/>

### 🧠 Optional — Local LLM fallback (Ollama)

```bash
ollama pull llama3.2
ollama serve
```

Used only if Groq is not configured or fails. Set `OLLAMA_BASE_URL` / `OLLAMA_MODEL` in `backend/.env` if they differ from the defaults.

<br/>

### 🎙️ Optional — Wispr Flow speech-to-text

Set `FLOW_API_KEY` in `backend/.env` (key from platform.wisprflow.ai). The mic then records and
transcribes through Wispr Flow via the backend (`POST /api/stt`). Without a key, or if Flow fails,
Groq Whisper is used (with `GROQ_API_KEY`), and the browser's own speech recognition after that.

<br/>

### 🔔 Optional — Notification Engine

```bash
cd notification-engine
python worker.py
```

---

## 📚 Scheme data, search (RAG) and matching

| Part | What it does |
|---|---|
| **Data** | ~4,600 central and state schemes from a **copy of [myScheme](https://www.myscheme.gov.in)** (Hugging Face datasets [GovtScheme_AI](https://huggingface.co/datasets/pramanikkunal65/GovtScheme_AI), MIT, and [Multilingual_Government_Schemes_Dataset](https://huggingface.co/datasets/Shree0804/Multilingual_Government_Schemes_Dataset) for page links and documents), plus the **21 verified schemes** in `scheme_reference.py`. The copy is **not an official feed**: those schemes are marked unverified in the app and users are asked to confirm on the official page. |
| **Ingestion** | `python -m scripts.ingest_schemes` cleans the data, reads each scheme's conditions out of its eligibility text (`scheme_tags.py`: age limits, women only, caste, income limit, student, disability, BPL, occupation), and writes `backend/data/schemes.db` (SQLite) with a full-text index (FTS5, BM25) over each scheme's sections. |
| **Retrieval** | `scheme_store.search()`: BM25 over the index, limited to central schemes and the user's state. Questions in Hindi, Punjabi or Gujarati are turned into English search words with a glossary (`query_terms.py`), or by the LLM when the glossary finds too little. |
| **Chat (generation)** | The top results go into the prompt with their links; the Reply Guard also accepts figures that appear in them. Answers that use an unverified scheme end with a note to confirm on the official site. |
| **Follow-ups** | The chat sends the last 6 messages, so "how do I apply for it?" is searched with the scheme named in the earlier answer, and the reply adds that scheme's application steps. |
| **Questions we can't answer** | Each question is sorted before the LLM sees it. *Vague* ("what can I get?", "help"): the LLM is given the top rule-matched schemes for the person's profile, suggests them and asks one question about what they need (just the question if the profile is empty). *Nothing found* (no search result covers at least half the question's topic words, and no verified scheme is named): the reply says we have no checked information, never that no scheme exists, and points to myScheme, the state portal or the nearest CSC. Off-topic and "my payment hasn't come" questions are steered to schemes or to the official status page. If no AI model answers at all, a fixed reply in the user's language lists the search results or matched schemes with their links. |
| **Matching** | Rules decide, not the LLM (`matcher.py`): every scheme is *eligible*, *maybe* (with what to confirm) or ruled out. Verified schemes use `RULES` in `eligibility.py`; indexed ones use their extracted conditions and are shown only when aimed at something in the profile. Ranking is by how specific the match is (occupation, widow, pregnant, senior > caste or group > women > state), and each further scheme picked for the same reason loses rank, so one fact ("farmer") can't fill the whole list. The LLM only translates the cards. |
| **Official data** | Official myScheme access goes through [API Setu](https://apisetu.gov.in) (request access; myScheme approves). Add it as a source in `scripts/ingest_schemes.py:load_rows()`. |

## 🎙️ Voice pipeline

| Step | Service | Without its key |
|---|---|---|
| User speaks → text | **[Wispr Flow](https://wisprflow.ai/)** via `POST /api/stt` (`FLOW_API_KEY`); without it, or if it fails, **Groq Whisper** (`whisper-large-v3`, uses `GROQ_API_KEY`) | Browser Web Speech API |
| Text → AI reply | Scheme search (RAG) + Groq LLM + Reply Guard, as 1–3 segments each with an avatar mood | Local Ollama model with a short, grounded prompt; if neither runs, a fixed reply lists the schemes found |
| Reply → speech | **ElevenLabs** via `POST /api/tts` (`ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`), cached on disk | Browser speech synthesis |
| Speech → avatar lips | Rhubarb Lip Sync (`rhubarb` on the `PATH` or `RHUBARB_PATH`) | Mouth shapes built from the audio in the browser |

- All keys stay **on the backend only**; the browser talks to FastAPI, never to the vendors.
- ElevenLabs uses `eleven_v3` by default, which covers all four languages
  (`eleven_multilingual_v2` and `eleven_flash_v2_5` have no Gujarati). One voice speaks every
  language; `ELEVENLABS_VOICE_ID_HI` / `_GU` / `_PA` / `_EN` override it per language.
- API references: [api-docs.wisprflow.ai](https://api-docs.wisprflow.ai/), [elevenlabs.io/docs](https://elevenlabs.io/docs/api-reference/text-to-speech/convert)

---

## 📁 Folder Structure

```
Jansaathi/
│
├── frontend/                          # React + TypeScript frontend
│   ├── src/
│   │   ├── components/
│   │   │   ├── tabs/                  # Dashboard, Chat, Profile, Verify tabs
│   │   │   ├── ui/                    # Shared UI (ChatMarkdown, buttons, ...)
│   │   │   ├── layout/                # App layout
│   │   │   ├── GLBAvatar.tsx          # Avatar wrapper (low-data mode, lazy-loads AvatarCanvas.tsx)
│   │   │   ├── AuthScreen.tsx         # Mobile-number login
│   │   │   ├── LanguageSelect.tsx     # 4-language picker
│   │   │   ├── ProfileForm.tsx        # Multilingual profile form
│   │   │   ├── SchemeList.tsx         # Scheme recommendation cards
│   │   │   └── NotificationPanel.tsx  # Alerts and reminders UI
│   │   ├── config/api.ts              # Backend URL (VITE_API_URL)
│   │   ├── hooks/                     # useChat, useAppState
│   │   ├── services/
│   │   │   ├── api.ts                 # Backend API client
│   │   │   ├── tts.ts                 # Voice output + speech recognition
│   │   │   └── storage.ts             # LocalStorage persistence
│   │   ├── types.ts                   # TypeScript types
│   │   └── App.tsx                    # Main app flow
│   ├── public/avatar.glb              # Avatar model
│   ├── .env.example
│   └── package.json
│
├── backend/                           # FastAPI Python backend
│   ├── app/
│   │   ├── api/                       # chat, schemes, verify, tts, profile,
│   │   │                              # notifications, health endpoints
│   │   ├── services/
│   │   │   ├── ai.py                  # Groq / Ollama, prompts, chat (RAG + fallbacks)
│   │   │   ├── scheme_store.py        # Scheme search index (SQLite FTS5)
│   │   │   ├── matcher.py             # Rule-based eligibility matching
│   │   │   ├── eligibility.py         # Rules for the 21 verified schemes
│   │   │   ├── scheme_tags.py         # Reads conditions out of eligibility text
│   │   │   ├── query_terms.py         # Hindi/Punjabi/Gujarati words to English search terms
│   │   │   ├── scheme_reference.py    # Verified scheme names, figures, links
│   │   │   ├── reply_guard.py         # Removes unverified figures from replies
│   │   │   └── ocr_service.py         # Tesseract document detection
│   │   ├── models/models.py           # Pydantic models
│   │   ├── utils/storage.py           # JSON file store
│   │   └── main.py                    # FastAPI entry point (CORS from env)
│   ├── scripts/ingest_schemes.py      # Builds the scheme search index
│   ├── tests/                         # pytest tests
│   ├── data/                          # Runtime data, search index, TTS cache (not committed)
│   ├── .env.example
│   └── requirements.txt
│
├── notification-engine/               # Standalone notification scheduler
│   ├── worker.py                      # Main worker loop
│   └── scheduler.py                   # Schedule rules
│
├── .devcontainer/                     # Codespaces setup (installs and starts Ollama)
└── README.md
```

---

## ⚠️ Limitations

- **AI can still make mistakes** — Answers are grounded in 21 verified schemes and the search results, and figures not found there are removed, but wording can be wrong. Users are told to confirm on official sites.
- **Scheme data is an unofficial copy** — Beyond the 21 verified schemes, data comes from a third-party copy of myScheme (last updated April 2026) and may be out of date; official access needs API Setu approval. Conditions read from free text can be missed, so unknown conditions are shown as "please confirm", never assumed.
- **Groq free-tier limits** — About 8,000 tokens per minute (roughly 3–4 chat messages per minute across all users).
- **Shared demo data** — All visitors share one profile on the server (chat history stays in each browser).
- **No persistent database** — Data is stored in JSON files, which works for one server only.
- **Basic login** — The mobile number is not verified (no OTP).
- **Partial document verification** — OCR detects Aadhaar cards and income certificates only; full eligibility checks are incomplete.
- **Keyword search only** — Search matches words, not meaning; Hindi, Punjabi and Gujarati questions are turned into English search words first, so unusual wording can be missed.
- **4 languages only** — Only Hindi, English, Gujarati, and Punjabi are supported today.

---

## 🔮 Future Scope

- 📚 **Official scheme data** through API Setu, and **semantic search** alongside keyword search
- 🔊 **Bhashini TTS** for production-quality Indic voice output
- 🌏 **Airavata + IndicTrans** for all 22 scheduled Indian languages
- ⚡ **vLLM** for high-throughput, concurrent LLM serving
- 🗄️ **PostgreSQL + Redis + Qdrant** for full production data architecture
- 🔐 **OTP login** with per-user profiles and history
- 📱 **WhatsApp integration** for scheme deadline alerts and status updates
- ☁️ **Production cloud** on Tata Cloud or hybrid infrastructure
- 🗣️ **Expanded language support** — Tamil, Telugu, Bengali, Marathi

---

## 👩‍💻 Author

<div align="center">

**JanSaathi** — Built to make government welfare schemes accessible to every Indian citizen.

[![GitHub](https://img.shields.io/badge/GitHub-GhiyadShreya%2FJansaathi-181717?style=for-the-badge&logo=github)](https://github.com/GhiyadShreya/Jansaathi)

<br/>

*🇮🇳 Bridging citizens and government — one conversation at a time.*

</div>

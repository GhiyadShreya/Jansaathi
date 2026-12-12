"""
JanSaathi AI - FastAPI Backend
Handles: AI chat, scheme matching, document verification, notifications, profile management
"""
from dotenv import load_dotenv
from pathlib import Path

# Load environment variables BEFORE importing any modules that use them
load_dotenv(Path(__file__).resolve().parents[2] / ".env")  # root .env
load_dotenv(Path(__file__).resolve().parents[1] / ".env")  # backend/.env

import asyncio
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import uvicorn 
from app.api import chat, forms, schemes, notifications, profile, health, verify, tts, stt
from app.services import ai

@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Prepare preset voice clips (and their lip-sync data) in the background;
    # the server starts answering immediately.
    task = asyncio.create_task(tts.preload_model())
    warm = asyncio.create_task(ai.warm_ollama())
    yield
    task.cancel()
    warm.cancel()


app = FastAPI(
    lifespan=lifespan,
    title="JanSaathi AI Backend",
    description="Government scheme guidance and AI assistant for Indian citizens",
    version="1.0.0",
)

# Comma-separated list of frontend origins allowed to call the API.
ALLOWED_ORIGINS = [
    o.strip().rstrip("/")
    for o in os.getenv("ALLOWED_ORIGINS", "http://localhost:5173,http://localhost:3000").split(",")
    if o.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health.router,         prefix="/api",              tags=["Health"])
app.include_router(chat.router,           prefix="/api/chat",         tags=["Chat"])
app.include_router(schemes.router,        prefix="/api/schemes",      tags=["Schemes"])
app.include_router(verify.router,         prefix="/api/verify",       tags=["Verify"])
app.include_router(notifications.router,  prefix="/api/notifications", tags=["Notifications"])
app.include_router(profile.router,        prefix="/api/profile",      tags=["Profile"])
app.include_router(forms.router,          prefix="/api/forms",        tags=["Forms"])
app.include_router(tts.router,            prefix="/api",              tags=["TTS"])
app.include_router(stt.router,            prefix="/api",              tags=["STT"])


@app.get("/")
async def root():
    return {"message": "JanSaathi AI Backend v1.0 🇮🇳", "status": "running"}


if __name__ == "__main__":
    uvicorn.run("app.main:app", host="0.0.0.0", port=int(os.getenv("PORT", "8000")), reload=True)

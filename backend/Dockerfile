FROM python:3.11-slim

# Rhubarb Lip Sync (MIT, ~90 MB) turns TTS audio into mouth shapes for the avatar.
# Optional at runtime: without it the frontend builds mouth shapes from the audio itself.
ARG RHUBARB_VERSION=1.14.0
# Rhubarb reads WAV directly, which is Speakatoo's default format here. Only if
# SPEAKATOO_TTS_FORMAT is changed to mp3, build with --build-arg INSTALL_FFMPEG=true
# (adds ~400 MB) so the audio can be converted first.
ARG INSTALL_FFMPEG=false

# Tesseract is a system binary that pytesseract shells out to; OCR fails without it
RUN apt-get update \
 && apt-get install -y --no-install-recommends tesseract-ocr curl unzip ca-certificates \
 && if [ "$INSTALL_FFMPEG" = "true" ]; then apt-get install -y --no-install-recommends ffmpeg; fi \
 && curl -fsSL -o /tmp/rhubarb.zip \
      "https://github.com/DanielSWolf/rhubarb-lip-sync/releases/download/v${RHUBARB_VERSION}/Rhubarb-Lip-Sync-${RHUBARB_VERSION}-Linux.zip" \
 && unzip -q /tmp/rhubarb.zip -d /tmp/rhubarb \
 && mv "/tmp/rhubarb/Rhubarb-Lip-Sync-${RHUBARB_VERSION}-Linux" /opt/rhubarb \
 && rm -rf /tmp/rhubarb /tmp/rhubarb.zip /opt/rhubarb/tests /opt/rhubarb/extras \
 && apt-get purge -y curl unzip && apt-get autoremove -y \
 && rm -rf /var/lib/apt/lists/*

ENV RHUBARB_PATH=/opt/rhubarb/rhubarb

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app

ENV PORT=8000
EXPOSE 8000
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT}"]

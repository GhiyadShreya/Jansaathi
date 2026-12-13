#!/usr/bin/env bash
# Starts the Ollama server in the background if it isn't running. Safe to run more than once.
command -v ollama >/dev/null || { echo "ollama is not installed: run .devcontainer/setup-ollama.sh"; exit 0; }
curl -sf -m 2 http://localhost:11434/api/tags >/dev/null && { echo "Ollama already running."; exit 0; }
setsid nohup ollama serve > /tmp/ollama.log 2>&1 < /dev/null &
for _ in $(seq 1 20); do
  curl -sf -m 2 http://localhost:11434/api/tags >/dev/null && { echo "Ollama started."; exit 0; }
  sleep 1
done
echo "Ollama did not start: see /tmp/ollama.log"

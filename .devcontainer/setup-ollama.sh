#!/usr/bin/env bash
# Installs Ollama and the local model once, when the codespace is created.
set -euo pipefail
MODEL="${OLLAMA_MODEL:-llama3.2:1b}"
command -v ollama >/dev/null || curl -fsSL https://ollama.com/install.sh | sh
bash "$(dirname "$0")/start-ollama.sh"
ollama pull "$MODEL"

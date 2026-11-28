#!/usr/bin/env bash
set -euo pipefail

project_dir="$(cd -- "$(dirname -- "$0")" && pwd)"
port="${1:-4173}"
url="http://127.0.0.1:${port}/arena.html"

cd "$project_dir"
echo "Arena LELLINI: ${url}"
echo "Lascia questa finestra aperta mentre giochi. Premi Ctrl+C per fermare il server."

python3 -m http.server "$port" --bind 127.0.0.1 &
server_pid=$!
trap 'kill "$server_pid" 2>/dev/null || true' EXIT INT TERM
sleep 0.35

if command -v xdg-open >/dev/null 2>&1; then
  xdg-open "$url" >/dev/null 2>&1 || true
else
  echo "Apri manualmente questo indirizzo: ${url}"
fi

wait "$server_pid"

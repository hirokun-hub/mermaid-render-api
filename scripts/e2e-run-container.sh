#!/usr/bin/env bash
# Start a container from an image with the same runtime settings as
# docker-compose.yml + docker-compose.dev-sysadmin.yml (for local e2e).
# Usage: scripts/e2e-run-container.sh <image> <name> <host-port> [-e KEY=VALUE ...]
set -euo pipefail
image="$1"; name="$2"; port="$3"; shift 3
docker rm -f "$name" >/dev/null 2>&1 || true
docker run -d --name "$name" \
  --user 1000:1000 --read-only \
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=256m \
  --tmpfs /tmp/mermaid-render-api:rw,noexec,nosuid,nodev,size=256m \
  --tmpfs /home/node/.cache:rw,noexec,nosuid,nodev,size=128m \
  --shm-size 256m --pids-limit 256 --memory 1g \
  --cap-drop ALL --cap-add SYS_ADMIN --cap-add SYS_CHROOT \
  -p "127.0.0.1:${port}:3000" "$@" "$image" >/dev/null
for _ in $(seq 1 60); do
  if curl -fsS "http://127.0.0.1:${port}/readyz" >/dev/null 2>&1; then
    echo "ready: http://127.0.0.1:${port}"; exit 0
  fi
  sleep 1
done
echo "container did not become ready" >&2
docker logs "$name" 2>&1 | tail -30 >&2
exit 1

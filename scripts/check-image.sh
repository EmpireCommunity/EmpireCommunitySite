#!/usr/bin/env bash
# Image rules of docs/contracts/deploy.md section 4. Usage: scripts/check-image.sh <image-ref>
# Inspects the built image and both base images; exits non-zero on any violation.
set -euo pipefail

image="${1:?usage: check-image.sh <image-ref>}"
status=0
fail() { echo "::error::$1"; status=1; }

# Base image references come from the FROM lines, so the check cannot drift from what is built. Only the Docker official
# images pass: node (the major of .nvmrc, Alpine) and nginx (alpine-slim), each exactly once and pinned by digest.
major="$(tr -d '[:space:]v' < .nvmrc | cut -d. -f1)"
mapfile -t bases < <(awk 'toupper($1) == "FROM" && $2 != "scratch" { print $2 }' Dockerfile)
[ "${#bases[@]}" -eq 2 ] || fail "Dockerfile must have exactly two FROM lines with a base image (node and nginx), got ${#bases[@]}"
node_re="^(docker\.io/library/)?node:${major}(\.[0-9]+)*-alpine[0-9.]*@sha256:[0-9a-f]{64}$"
nginx_re='^(docker\.io/library/)?nginx:[0-9]+(\.[0-9]+)*-alpine-slim@sha256:[0-9a-f]{64}$'
node_base='' nginx_base=''
for base in "${bases[@]}"; do
  if [[ "$base" =~ $node_re ]]; then node_base="$base"
  elif [[ "$base" =~ $nginx_re ]]; then nginx_base="$base"
  else fail "base is not an official node:${major} Alpine or nginx alpine-slim image pinned by digest: $base"; fi
done
[ -n "$node_base" ] || fail "Dockerfile has no official node base image pinned by digest"
[ -n "$nginx_base" ] || fail "Dockerfile has no official nginx base image pinned by digest"

if grep -qiE '^[[:space:]]*LABEL.*traefik\.' Dockerfile; then fail "the Dockerfile has a traefik.* label"; fi

# Base images are pulled by digest so their labels can be read; an unreadable image is a failure, never a pass.
for base in "${bases[@]}"; do
  docker pull --quiet "$base" > /dev/null || fail "could not pull $base to inspect its labels"
done
for ref in "$image" "${bases[@]}"; do
  if ! labels="$(docker image inspect "$ref" --format '{{json .Config.Labels}}')"; then
    fail "could not inspect $ref"
  elif grep -qi '"traefik\.' <<< "$labels"; then
    fail "traefik.* label in the labels of $ref"
  fi
done

inspect() { docker image inspect "$image" --format "$1"; }
user="$(inspect '{{.Config.User}}')"
case "$user" in ''|0|root|0:*|root:*) fail "the image runs as root (User='${user}')" ;; esac
ports="$(inspect '{{range $p, $_ := .Config.ExposedPorts}}{{$p}} {{end}}')"
[ "${ports% }" = "8080/tcp" ] || fail "exposed ports must be exactly 8080/tcp, got: ${ports}"
volumes="$(inspect '{{json .Config.Volumes}}')"
case "$volumes" in null|'{}') ;; *) fail "the image declares a VOLUME: $volumes" ;; esac

# The runtime stage is copied onto an empty image, so what the nginx base set is repeated in the Dockerfile: compare it.
settings() {
  docker image inspect "$1" --format '{{json .Config.Entrypoint}} {{json .Config.Cmd}} {{json .Config.StopSignal}}' &&
    docker image inspect "$1" --format '{{range .Config.Env}}{{println .}}{{end}}' | grep '^PATH='
}
if ! base_settings="$(settings "$nginx_base")"; then fail "could not read the settings of the nginx base"
elif ! image_settings="$(settings "$image")" || [ "$image_settings" != "$base_settings" ]; then
  fail "Entrypoint, Cmd, StopSignal or PATH differs from the nginx base: ${image_settings//$'\n'/ } (base: ${base_settings//$'\n'/ })"
fi

# Content: dist/ and the nginx configuration only; no source, data files or Node.
if ! docker run --rm --entrypoint sh "$image" -c '
  for forbidden in /app /usr/src /src /usr/share/nginx/html/src /usr/local/bin/node /usr/bin/node; do
    [ ! -e "$forbidden" ] || { echo "present in the image: $forbidden"; exit 1; }
  done
  [ -f /usr/share/nginx/html/index.html ] || { echo "no index.html"; exit 1; }
  if find /usr/share/nginx/html -name "*.yaml" -o -name "*.yml" -o -name "*.ts" -o -name "*.astro" | grep -q .; then
    echo "source or data files in dist"; exit 1
  fi
'; then fail "unexpected content in the image"; fi

# The effective configuration of the image, base includes and all (scripts/check-nginx-reach.sh).
if ! dump="$(docker run --rm --pull never --network none --read-only --tmpfs /tmp --entrypoint nginx "$image" -T 2>/dev/null)"; then
  fail "nginx -T failed in the image"
elif ! scripts/check-nginx-reach.sh <<< "$dump"; then
  status=1
fi

exit "$status"

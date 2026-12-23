#!/usr/bin/env bash
# Image rules of docs/contracts/deploy.md section 13 for the member-count relay. Usage: scripts/check-relay-image.sh <image-ref>
# Inspects the built image and its base; exits non-zero on any violation. The Dockerfile declares the base in
# `ARG NODE_IMAGE=` (same convention as the site Dockerfile): the official Node image, the major of .nvmrc, Alpine, by digest.
set -euo pipefail
export LC_ALL=C

image="${1:?usage: check-relay-image.sh <image-ref>}"
dockerfile="deploy/members-source/Dockerfile"
status=0
fail() { echo "::error::$1"; status=1; }

base="$(sed -n 's/^ARG NODE_IMAGE=//p' "$dockerfile")"
major="$(tr -d '[:space:]v' < .nvmrc | cut -d. -f1)"
[ "$(wc -l <<< "$base")" -eq 1 ] && [ -n "$base" ] || fail "$dockerfile must declare exactly one ARG NODE_IMAGE"
[[ "$base" =~ ^(docker\.io/library/)?node:${major}(\.[0-9]+)*-alpine[0-9.]*@sha256:[0-9a-f]{64}$ ]] \
  || fail "base must be the official node:${major} Alpine image pinned by digest, got: $base"
if grep -qiE '^[[:space:]]*LABEL.*traefik\.' "$dockerfile"; then fail "the Dockerfile has a traefik.* label"; fi
# Two package lines are allowed, each exactly as written here: the removal of the npm of the base (never run here; its bundled
# packages only add findings) and the upgrade of packages the base already has (SUP-ALPINE, deploy.md section 13). Nothing else.
alpine_upgrade='RUN apk add --no-cache busybox=1.38.0-r13 busybox-binsh=1.38.0-r13 ssl_client=1.38.0-r13 && apk info -e busybox=1.38.0-r13 busybox-binsh=1.38.0-r13 ssl_client=1.38.0-r13 > /dev/null'
npm_removal='RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx'
if grep -vxF -e "$npm_removal" -e "$alpine_upgrade" "$dockerfile" | grep -qE '^[[:space:]]*(ADD|RUN)[[:space:]].*(npm|pnpm|yarn|apk|corepack)'; then fail "the relay image adds no package install"; fi

docker pull --quiet "$base" > /dev/null || fail "could not pull $base to inspect it"
for ref in "$image" "$base"; do
  if ! labels="$(docker image inspect "$ref" --format '{{json .Config.Labels}}')"; then fail "could not inspect $ref"
  elif grep -qi '"traefik\.' <<< "$labels"; then fail "traefik.* label in the labels of $ref"; fi
done

inspect() { docker image inspect "$image" --format "$1"; }
user="$(inspect '{{.Config.User}}')"
case "$user" in ''|0|root|0:*|root:*) fail "the image runs as root (User='${user}')" ;; esac
ports="$(inspect '{{range $p, $_ := .Config.ExposedPorts}}{{$p}} {{end}}')"
[ "${ports% }" = "8080/tcp" ] || fail "exposed ports must be exactly 8080/tcp, got: ${ports}"
volumes="$(inspect '{{json .Config.Volumes}}')"
case "$volumes" in null|'{}') ;; *) fail "the image declares a VOLUME: $volumes" ;; esac

# Process settings: only Cmd differs from the base (the script it runs). Entrypoint, Env and WorkingDir are compared with the
# base as inspected, not with literals (NODE_VERSION moves with base bumps); Cmd is the one literal, so no flag such as
# `node --import data:...` or `-e` can enter through it without a file.
for field in Entrypoint Env WorkingDir; do
  [ "$(inspect "{{json .Config.${field}}}")" = "$(docker image inspect "$base" --format "{{json .Config.${field}}}")" ] \
    || fail "Config.${field} differs from the base image"
done
[ "$(inspect '{{json .Config.Cmd}}')" = '["node","/opt/members-source/relay.mjs"]' ] \
  || fail "Config.Cmd must be exactly [node, /opt/members-source/relay.mjs], got: $(inspect '{{json .Config.Cmd}}')"

# The reference for the content rule: the base with the allowed upgrade and nothing more, built here from the line above.
reference="relay-reference:$$"
trap 'docker rmi "$reference" > /dev/null 2>&1 || true' EXIT
printf 'FROM %s\n%s\n' "$base" "$alpine_upgrade" | docker build --load --quiet --tag "$reference" - > /dev/null \
  || fail "could not build the reference image (the base with the allowed upgrade)"

# Content: that reference plus exactly one file (the relay script). Every file and symlink is listed with its hash (H),
# mode and owner (S) or link target (L), so a changed base file, a changed mode or owner, or a new symlink counts as an
# addition too. The three files Docker mounts into every container at run time are not part of the image,
# and the apk log holds the time of the run.
listing() {
  docker run --rm --network none --entrypoint sh "$1" -c '
    find / -xdev -type f -exec sha256sum {} + 2>/dev/null | sed "s/^/H /"
    find / -xdev \( -type f -o -type l \) -exec stat -c "S %a %u:%g %n" {} + 2>/dev/null
    find / -xdev -type l -exec sh -c '\''for f; do echo "L $f -> $(readlink "$f")"; done'\'' sh {} + 2>/dev/null' | sort
}
pathof() { awk '{ if ($1 == "H") { sub(/^H [0-9a-f]+  /, "") } else if ($1 == "S") { sub(/^S [0-7]+ [0-9]+:[0-9]+ /, "") } else { sub(/^L /, ""); sub(/ -> .*$/, "") } print }'; }
changes="$(comm -13 <(listing "$reference") <(listing "$image"))"
added="$(pathof <<< "$changes" | sort -u | grep -vxE '/etc/(hostname|hosts|resolv\.conf)|/var/log/apk\.log' || true)"
count="$(grep -c . <<< "$added" || true)"
if [ "$count" -ne 1 ]; then fail "the image must add exactly one file, found ${count}: $(tr '\n' ' ' <<< "$added")"
elif ! [[ "$added" =~ \.(mjs|js)$ ]] || [[ "$added" =~ (package\.json|node_modules|\.ya?ml|\.ts|\.astro)$ ]]; then fail "the added file is not the relay script: $added"
elif grep -q '^L ' <<< "$changes"; then fail "the relay script must be a regular file, not a symlink: $added"
elif ! grep -qE "^S (644|444) 0:0 ${added//./\\.}$" <<< "$changes"; then fail "the relay script must be owned by root with mode 644 or 444: $(grep "^S .* ${added}$" <<< "$changes")"; fi

# B-IMG2-T (SUP-OPENSSL): the relay is an outbound HTTPS client on the OpenSSL built into the node binary, which no package scan sees.
# Node 24.24.0 links OpenSSL 3.5.10, which has the fixes of the nine ids judged for 3.5.9 (private backlog entry B-IMG2-T). A Node or
# OpenSSL change, or a date past the review, fails until judged again.
node_reviewed='24.24.0 3.5.10'
node_review_by=20270213
node_found="$(docker run --rm --pull never --network none --read-only --cap-drop ALL --entrypoint node "$image" \
  -p 'process.versions.node + " " + process.versions.openssl')" || node_found=unreadable
[ "$node_found" = "$node_reviewed" ] \
  || fail "Node and its OpenSSL are '$node_found', reviewed '$node_reviewed': review B-IMG2-T again, then update this script"
[ "$(date -u +%Y%m%d)" -le "$node_review_by" ] \
  || fail "the review of the OpenSSL built into Node (B-IMG2-T) is past $node_review_by: review it again, then set the next date"

exit "$status"

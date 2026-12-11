#!/bin/sh
# Base-image vulnerability scan of a local Docker image (D-98). Usage: sh scripts/scan-image.sh <image>
# Needs GRYPE_VERSION and GRYPE_SHA256 (the workflows set them), RUNNER_TEMP and the pinned Node of the workflow (node runs the rules).
# Grype comes from its release archive, checked by hash; its vulnerability database is downloaded fresh on every run (that is the
# point of a scan) and the run fails when the download fails or the database is older than the scanner's own limit of five days.
# Fails closed: any scanner or judge error is a failure, never a pass. Rules and ignore file: scripts/lib/image-scan-rules.ts, .github/image-scan-ignore.json.
set -eu
image="${1:?usage: scan-image.sh <image>}"
: "${GRYPE_VERSION:?}" "${GRYPE_SHA256:?}" "${RUNNER_TEMP:?}"
root="$(pwd)"
dir="$RUNNER_TEMP/grype"
mkdir -p "$dir" "$dir/work"
archive="grype_${GRYPE_VERSION}_linux_amd64.tar.gz"
curl -fsSL -o "$dir/$archive" "https://github.com/anchore/grype/releases/download/v${GRYPE_VERSION}/$archive"
echo "$GRYPE_SHA256  $dir/$archive" | sha256sum -c -
tar -xzf "$dir/$archive" -C "$dir" grype
# Grype runs from an empty folder outside the checkout, with a clean environment (no job token, no stray GRYPE_ variable): it reads a
# configuration file (.grype.yaml, which could ignore a finding or switch off the age limit of the database) from the working directory.
cd "$dir/work"
scanner() { env -i PATH="$PATH" HOME="$HOME" GRYPE_CHECK_FOR_APP_UPDATE=false GRYPE_DB_AUTO_UPDATE="${GRYPE_DB_AUTO_UPDATE_RUN:-true}" "$dir/grype" "$@"; }
attempt=1
until scanner db update; do
  if [ "$attempt" -ge 3 ]; then echo "::error::The vulnerability database could not be downloaded; the image was not scanned."; exit 1; fi
  attempt=$((attempt + 1))
  sleep 15
done
GRYPE_DB_AUTO_UPDATE_RUN=false scanner "docker:${image}" --output json --file "$dir/report.json" --quiet
status=0
node "$root/scripts/image-scan.ts" "$dir/report.json" "$image" "$root/.github/image-scan-ignore.json" "$root/.github/image-scan-triaged.json" > "$dir/summary.md" || status=$?
cat "$dir/summary.md"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then cat "$dir/summary.md" >> "$GITHUB_STEP_SUMMARY"; fi
exit "$status"

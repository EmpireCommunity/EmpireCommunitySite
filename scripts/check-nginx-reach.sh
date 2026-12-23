#!/usr/bin/env bash
# SUP-SITE-SCAN-GATE (Sentinela): an nginx finding is accepted as "not reachable" only because of what the configuration does not
# switch on, so those features stay off even while .github/image-scan-ignore.json is empty. Reads an `nginx -T` dump on stdin and
# fails if it switches any of that on.
set -euo pipefail
export LC_ALL=C
# One statement per line: comments dropped, lines joined, split at ; { } so that layout cannot hide a directive.
# Limit: a # inside a quoted value cuts the rest of that line, so a directive written after it on the same line would be missed; our
# configuration keeps one directive per line. nginx reads flag values without case (gzip ON), so the match ignores case.
statements="$(sed 's/#.*//' | tr '\n\t\r' '   ' | tr ';{}' '\n\n\n' | tr -d "\"'" | sed 's/^ *//; s/  */ /g; s/ $//')"
[ -n "$statements" ] || { echo "::error::empty nginx configuration dump"; exit 1; }
banned='^(listen .* (ssl|quic|http2)( |$)|(http2|http3|ssi|gzip|ssl_early_data|ssl_stapling|underscores_in_headers) on$|ssl_ocsp (on|leaf)$|(mail|stream|mp4)$|(resolver|proxy_pass|fastcgi_pass|grpc_pass|uwsgi_pass|scgi_pass|memcached_pass|mirror|load_module|auth_request|add_before_body|add_after_body)( |$)|(root|alias) .*\$)'
if hits="$(grep -iE "$banned" <<< "$statements")"; then
  echo "::error::nginx configuration switches on a feature the image scan triage depends on being off: $(tr '\n' ';' <<< "$hits")"
  exit 1
fi

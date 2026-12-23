ARG NODE_IMAGE=node:24-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4
# Member-count relay image (docs/contracts/deploy.md section 13, members-json 2.11). Build context: deploy/members-source.
# The official Node base (major of .nvmrc, Alpine, by digest, the same as the site Dockerfile) plus the one script:
# no new package, no node_modules, no other file; the npm of the base is removed. busybox wget stays in the base for the compose healthcheck.
# No traefik.* label here: routing labels live only in compose.yml.
FROM ${NODE_IMAGE}
# SUP-ALPINE: no node:24-alpine image has Alpine's later BusyBox yet (checked 2026-12-23), so the three packages of the base are
# upgraded at the exact version (a withdrawn version fails the build). Drop this step, and the matching line of
# scripts/check-relay-image.sh, at the first base digest that already has them. Alpine keeps only the latest version, so a later
# rebuild of this commit can fail at the pin: roll back with the signed release digest, never with a rebuild.
# The apk log holds the time of the run, so it is removed: the image and the reference of the check then match file for file.
RUN apk add --no-cache busybox=1.38.0-r13 busybox-binsh=1.38.0-r13 ssl_client=1.38.0-r13 && apk info -e busybox=1.38.0-r13 busybox-binsh=1.38.0-r13 ssl_client=1.38.0-r13 > /dev/null && rm -f /var/log/apk.log
# npm is never run here: removed so that the packages bundled with it are not in the image (SUP-SITE-SCAN-GATE).
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
COPY relay.mjs /opt/members-source/relay.mjs
USER node
EXPOSE 8080
CMD ["node", "/opt/members-source/relay.mjs"]

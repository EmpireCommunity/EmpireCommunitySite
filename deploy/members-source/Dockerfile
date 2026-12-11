ARG NODE_IMAGE=node:24-alpine@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4
# Member-count relay image (docs/contracts/deploy.md section 13, members-json 2.11). Build context: deploy/members-source.
# The official Node base (major of .nvmrc, Alpine, by digest, the same as the site Dockerfile) plus the one script:
# no package install, no node_modules, no other file; the npm of the base is removed. busybox wget stays in the base for the compose healthcheck.
# No traefik.* label here: routing labels live only in compose.yml.
FROM ${NODE_IMAGE}
# npm is never run here: removed so that the packages bundled with it are not in the image (SUP-SITE-SCAN-GATE).
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
COPY relay.mjs /opt/members-source/relay.mjs
USER node
EXPOSE 8080
CMD ["node", "/opt/members-source/relay.mjs"]

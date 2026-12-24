# Update tracker, never built. Dependabot's docker ecosystem reads these two FROM lines and opens the update PR for the BuildKit
# builder image and for the SBOM generator image; release.yml must carry the same references (setup-buildx-action driver-opts for the
# builder, the `sbom: generator=...` input of every build-push-action that attaches an SBOM for the generator), and
# scripts/check-workflows.ts fails CI when they differ, when an SBOM job has no setup-buildx step, or when an SBOM is attached another way
# (an `attests` input with type=sbom, a `docker buildx build` run step with another --sbom). Bump both together, 2 weeks after the upstream release (the Dependabot cooldown is 14 days).
# A Dependabot bump PR stays red in Workflow lint until release.yml is edited in the same PR: by design, so the pin never moves alone.
FROM moby/buildkit:v0.35.1@sha256:baf6138eb8c37644800c7c913fba051e840ebb9ba13eaf92d92ef9a1712d0b4c
FROM docker/buildkit-syft-scanner:1.13.0@sha256:a190379321cf51fba8c284a1834555b55e7bf58d577d574db23370461defc430

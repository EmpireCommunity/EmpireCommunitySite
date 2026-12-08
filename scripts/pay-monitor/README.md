# Payment-page monitor

Watches the probe pages of `pay.empirecommunity.org` from outside our host (Donations contract phase 3, G6 and G7). No
secret, no dependency, no artifact. Workflow: `.github/workflows/pay-monitor.yml`. The host job of the Donations
repository reads its runs through the public API and alerts the private channel.

**State: not live.** `baseline.json` is empty (the monitor fails on it) and the workflow has no schedule, because the
probe pages and the DNS record do not exist yet. The pull request that fills the baseline adds the hourly `schedule`.

## Baseline

`baseline.json` lists the targets: `id`, `path` (a probe path, the expired page) and `accept`, the answers that pass.

```json
{ "targets": [ { "id": "stripe-pt-br", "path": "/pt-br/probe/stripe", "accept": [ { "status": 404 } ] } ] }
```

An open page is a `200` variant with `bodySha256`, every header of `PINNED_HEADERS` (a value, or `null` for "not
sent"), `scripts` (`src` and `integrity` or `null`, in page order), `inline: 0` and `assets` (our own script and style
files, path and SHA-256). The monitor checks the script list against the page, so the baseline says in readable form
what the hash accepts. To write or review one, take the body of the release build and run
`node scripts/pay-monitor/monitor.ts describe <file>`: it prints the hash, the scripts and the inline count.

The extractor is strict, not a parser: every `<script` in the bytes, comments included, must be
`<script src="..." ...></script>`, or it counts as inline.

A release that changes a page: a pull request accepting old and new, the deploy, then one removing the old. **Every
baseline pull request names the page change it accepts** (PC-R3); the host alerts on each commit that touches this
folder or the workflow.

## Findings

The `Reachability` step fails only for `edge-challenge` and `unreachable` (alert after two runs in a row). Everything
else alerts at once: a `Baseline` or `Page change` failure (an oversized body and an error of the script included).
`Page change` still judges the targets that were reached when another one was not. A run without a successful
`Verdict` step is never a pass.

Not built yet: the weekly headless run (D2, PC-R8); it needs the probe and the page scripts.

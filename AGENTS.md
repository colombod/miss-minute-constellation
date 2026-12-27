# Operating Miss Minute Constellation

This file is for Amplifier, Constellation agents and human operators working in this checkout. The wearable and private adapter belong to this project. The [Eve instructions](eve/AGENTS.md) apply to the hosted reasoning service.

## Start with evidence

Read the [onboarding runbook](docs/onboarding.md), [architecture](docs/architecture.md) and [current acceptance record](docs/voice-verification.md). Identify the requested interface and whether the site is new, paired or recovering. Inspect the checkout before changing anything.

```sh
git status --short --branch
git remote
git rev-parse HEAD
git branch --show-current
```

Verify the target owner, host, private workspace, gateway and Eve project IDs, store, pairing identity, Observatory registration, Instance UUID and enabled peer IDs. Resolve ambiguities with the owner. Check that the deployment targets belong to Constellation. This fork may have a standalone upstream. Specify the intended repository explicitly for PRs and pushes. Never merge these integrations into standalone.

## Execute the selected path

- **Existing site** — [inspect first](docs/onboarding.md#existing-installations). Keep the issuer, device token, owner memory, installed profiles, relationships, sessions, service overrides, private stores and receipts. Never run initialization to repair connectivity.
- **New site** — follow [stages 1–6](docs/onboarding.md#1-prepare-a-new-site) in order. Record each verified target before proceeding. The Mac holds the issuer, Linux runs the private services, and Vercel hosts the gateway and Eve separately. Replace deployment-specific paths and pins before provisioning. The installer does not create the upstream fleet.
- **Badge** — verify the exact [board](docs/firmware.md), USB identity, backup and offline image checks before an authorized write. Preserve Wi-Fi and user settings. Never change the computer’s network to make a badge test pass.
- **Peers** — check the live directory lease, pinned identity, workspace, allowed directions and existing sessions. Use the [coordination rules](docs/observatory.md#request-foreground-work-by-voice). Never grant broad tools, impersonate the owner, bypass peer approvals or expand an ambiguous name.
- **Companion** — use the [browser procedure](docs/companion.md). Check the input device before playback. Host-wide tool configuration affects other agents. Confirm the scope of authorization before changing it.
- **Recovery** — preserve pending jobs. Reconcile the existing job, room and post IDs against receipts before any retry. Restore the affected component using its previous verified version. Do not wipe state to clear an unknown outcome.

Use local credentials and protected transfers. Do not print secrets, upload private configuration or commit captures. Check the owner’s authorization for device writes, deployments, shared settings, paid calls and external messages. If an agent lacks access, identify the missing host or scope and complete the independent checks it can run.

## Check and report

From the checkout root with the [Python environment](docs/installation.md#reproduce-the-build) installed:

```sh
PYTHONPATH=constellation:scripts .private/tools/bin/python -B -m unittest \
  test_agent test_directory test_minute_memory test_paired test_reconcile test_wrath test_huddles
git diff --check
git status --short --branch
```

Run firmware installer tests in a separate Python process with `PYTHONPATH=scripts:qualification/replay:constellation`. Both `scripts/` and `constellation/` contain an `install.py`, so putting the adapter first can load the wrong installer.

Use the [software and firmware checks](docs/installation.md#reproduce-the-build) for the changed components. Run only authorized [live checks](docs/onboarding.md#acceptance). Record the exact interface, revision, installed version, outcome, evidence and remaining gap for each check. Distinguish queued work, peer replies, returned result, playback receipt and human hearing. A browser pass cannot certify a badge. A successful lookup cannot certify a new task.

Finish with changed components, deployment and rollback references, skipped checks, unresolved jobs, grant renewal dates and Git status. Keep credentials, personal transcripts and raw room IDs out of public reports.

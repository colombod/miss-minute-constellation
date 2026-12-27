# Use and configure Miss Minute

Target board · [Waveshare ESP32-S3-Touch-LCD-1.85B, SKU 34554](https://www.waveshare.com/esp32-s3-touch-lcd-1.85b.htm?sku=34554)

**New installation?** Begin with [hardware, service dependencies and setup order](onboarding.md). For automation use the [agent runbook](../AGENTS.md). Existing owners can use the following controls without provisioning a new issuer.

## Start and use

With 0.8.0-rc8, tap the sleeping screen once and wait for the face before holding to talk. Leave **Wi-Fi Live** selected for [periodic inbox delivery](power.md).

On a paired badge, swipe to **Phone setup** if Wi-Fi needs configuring. Scan the Wi-Fi QR, tap once, scan the setup QR and select a 2.4 GHz network. Keep the existing assistant pairing. The badge remembers up to six networks. Use **Debug → Test Vercel** for a silent connectivity check.

Choose **Wi-Fi Live** in Settings. Hold the clock face until the cream bars appear, release and speak. Talk over the reply to interrupt it. Tap during speech to cut playback or while listening to close the microphone. [Try the interruption check](../qualification/Acceptance.md).

The paired badge works away from home with internet access. Ordinary voice requires the gateway and its configured services. Saved facts and named handoffs also need the private worker. A trusted host must stay online if you select SSH forwarding.

To restart, finish the call, wait for writes to finish, then switch the badge off and on with PWR. See the [board controls and power notes](power.md). The **Auto Live** setting survives a restart. Toggle the right side of the speaker row in Settings. Standard builds default to off. Only for a wearer who has opted in, build with `MINUTE_AUTO_LIVE=1 sh scripts/build.sh`. An explicit saved choice overrides the build default. Check **Agent status** before repeating a pending task.

## Choose the correct pairing

| Product | Gateway | Eve | Saved facts |
| --- | --- | --- | --- |
| Constellation | `miss-minute-constellation-agent.vercel.app` | `miss-minute-constellation-eve.vercel.app` | Bound Instance via the private worker |
| Standalone cloud | `miss-minute-agent.vercel.app` | `miss-minute-eve.vercel.app` | Standalone Eve profile |

Each product has its own badge issuer, service signing key and private stores. Only Constellation connects to private agents. Its [dedicated worker](constellation.md) handles native memory and handoffs. Deploy this checkout only to the Constellation projects. Verify both project links before publishing. Keep the standalone release and its stores together.

A previously paired badge keeps its saved address across firmware updates. To switch products, back up the badge, then use **Phone setup** to set the destination HTTPS gateway and its matching badge token together. Keep tokens private. Verify **Debug → Test Vercel** and check the Constellation roster after a restart. Switching products does not copy memories or pending tasks.

The [December 22 migration record](../qualification/results/constellation/service-separation.json) covers the physical badge, silent connectivity, cross-product credential rejection and synthetic memory checks. Renew the [directory grant](observatory.md) and [profile grant](../constellation/README.md#install-the-observatory-test-agent) separately before expiry. Both default to seven days.

## Configure services

1. **Gateway.** Build [backend](../backend/) with Node 26 and the Go version in its module file. Retain the paired verifier and private Blob binding. Keep provider credentials and metering on the service. Check [usage](costs.md) before live calls.
2. **Reasoning.** Deploy [Eve](../eve/README.md) separately. The gateway and Eve share a dedicated signing key. Keep badge and worker credentials separate.
3. **Observatory.** [Install the Instance](../constellation/README.md#install-the-observatory-test-agent) and verify its identity. Choose a disposable workspace for isolated tests. Set up the [owner memory binding](responsibilities.md#bind-one-badge-to-one-instance) for voice recall.
4. **Agent features.** Enable [incoming speech](../constellation/README.md#enable-agent-initiated-speech) and [outbound agents](../constellation/README.md#enable-outbound-private-agents) independently. Verify each sender, recipient and session binding before use.

## Deploy an independent installation

The repository includes installation-specific hosts and bindings. Set up your own projects and identity before sending any credentials or messages. The standalone release uses a different gateway revision. Build the badge and gateway from the same Constellation revision to enable automatic direct answers.

1. Prepare the [local tools](#reproduce-the-build). In a **fresh, independent checkout only**, run `.private/tools/bin/python scripts/pair.py badge --initialize`. This creates the local issuer and badge token and rewrites the [gateway public verifier](../backend/lib/paired.ts). Back up the issuer privately. Replacing an existing verifier breaks existing pairings.
2. Create two Vercel projects, one rooted at `eve/` and one at `backend/`. Give the gateway a private Blob store and set `OPENAI_API_KEY` and the same dedicated `MINUTE_EVE_SIGNING_KEY` as service secrets. Keep `.private/` on the pairing machine. Deploy only the corresponding service directory.
3. Before deploying, replace the Eve origin in the [gateway client](../backend/lib/eve.mjs). Review the [firmware default](../firmware/main/network.cpp) and [memory dispatcher](../backend/lib/memory.mjs). Set your gateway host in the [voice lookup](../backend/lib/live.mjs), [tunnel dispatcher](../backend/lib/dispatch.ts), [Eve schedule](../eve/agent/schedules/dream.ts), [ACP client](../constellation/agent.py), [worker](../scripts/wrath.py) and any enabled MCP publisher. Check the [home installer](../scripts/install_home.py), [tunnel](../backend/api/tunnel.go) and worker for site-specific account paths, ports, peer pins and agent bindings. Keep the peer and host-key checks enabled.
4. Deploy Eve first, then the gateway using its [function configuration](../backend/vercel.json). Check each project's team, private store, protection and destination. Staging may still call a production hostname if a pinned URL was left unchanged. Confirm an unpaired check is rejected before testing with a disposable pairing.
5. For [agent setup](../constellation/README.md), choose the delivery route explicitly. Native memory and the tagged push route need a scoped `TS_AUTHKEY` on the gateway. The verified SSH route uses `MINUTE_HANDOFF_TRANSPORT=ssh` and a trusted forwarder. Keep the forwarder available for queued jobs. Incoming notices and questions use HTTP MCP independently.
6. On the badge, enter the HTTPS address of your own `.vercel.app` gateway and your badge token under **Phone setup**. Run **Debug → Test Vercel** before a metered conversation. Verify a non-sensitive preference from both clients, then send a test question and check its result with the original publisher.

## Reproduce the build

Begin at the source root. The verified Mac environment uses Node 26.5, npm, Go 1.27.5, Lean 4.36, Git, Python 3, C++17 and Docker with ESP-IDF 5.5.4. Install the Python dependencies from scripts/requirements.txt. Use a disposable checkout for clean dependency installation. The software checks make no model calls. Dependency installation can download packages and images. The verification script reinstalls dependencies, so run it in a disposable checkout.

```sh
umask 077
python3 -m venv .private/tools
.private/tools/bin/python -m pip install -r scripts/requirements.txt
sh qualification/verify-local.sh
sh scripts/build.sh
shasum -a 256 firmware/build/miss-minute-agent.bin
PYTHONPATH=scripts:qualification/replay:constellation .private/tools/bin/python -B -m unittest \
  test_install test_prototype test_live test_wifi test_wrath test_stop_evidence \
  test_gate_c test_gate_c_loop test_score test_pilot
```

Run the [Constellation integration checks](../AGENTS.md#check-and-report) in a separate process. The firmware and adapter installers have the same Python module name. The firmware installer tests simulate the flash in RAM.

The build script resolves two local driver paths from the lock template. The normal image includes response scoping.

Build output is local. For the evidence checks, see [qualification](../QUALIFICATION.md).

## Install and recover the badge app

**Check the starting image before any write.** The supplied app-only installer expects a backup of the original `01_factory` app, active factory slot, matching factory partition table and an app offset of `0x20000`. An erased board, a different factory image or an unrelated OTA layout needs a separate recovery procedure. Do not force a write or erase the device to satisfy these checks. The backup tool also checks the chip security state.

This repository publishes development source. Keep a working release image and its matching installation receipt before installing a development build. The [installer](../scripts/install.py) checks the board, partition layout, app digest and existing app region. It writes only the app region when explicitly given `--apply`.

1. Close serial monitors and relay tools. Identify the 16 MiB 1.85B by USB port and chip MAC. Store those exact strings under `port` and `mac` in the private JSON file `.private/device.json`. Check the [USB binding](../scripts/backup.py) before use.
   To identify the USB device on the Mac without flashing, run the following in the checkout. Compare the result with the physical device and unplug other ambiguous targets.

   ```sh
   .private/tools/bin/python -m serial.tools.list_ports -v
   ```

   The private file has this shape. Replace both placeholders with verified values. Never reuse another badge’s backup.

   ```json
   {"port": "/dev/cu.usbmodem<device>", "mac": "<chip MAC in lower-case colon notation>"}
   ```

2. Before first installation, run `.private/tools/bin/python scripts/backup.py`. It reads the chip twice and matches both copies against the device. Keep the printed directory private. For an existing installation use the original verified backup plus the exact installed image and most recent matching receipt.
3. Set `BACKUP` to a private working copy of the backup directory. For an upgrade, place the receipt in that directory, set `RECEIPT` to its filename and `PREVIOUS` to the installed image path. Run the appropriate offline check from the source root. Check the computed digest against an independently trusted artifact or your reviewed build record before proceeding.

```sh
APP=firmware/build/miss-minute-agent.bin
SHA256=$(shasum -a 256 "$APP" | cut -d ' ' -f 1)
# First installation only
.private/tools/bin/python scripts/install.py "$BACKUP" "$APP" "$SHA256"
```

For an existing installation set APP and SHA256 as above and use the upgrade check instead.

```sh
.private/tools/bin/python scripts/install.py "$BACKUP" "$APP" "$SHA256" \
  --previous "$PREVIOUS" --receipt "$RECEIPT"
```

Check the digest against the intended build, device identity and app range. To install, repeat the verified command with `--apply`. Keep the new verified receipt. Stop if a write intent exists without a verified result. Inspect the live image and receipts before any further write.

To return to a previous Miss Minute version after a verified upgrade, run the same upgrade check with the saved release as the target, the current development image as `--previous` and its matching receipt. Use a fresh private copy of the verified backup and matching receipt. After installation, check Wi-Fi, volume and the silent Vercel test before opening a microphone.

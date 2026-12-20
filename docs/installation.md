# Use and configure Miss Minute

Target board · [Waveshare ESP32-S3-Touch-LCD-1.85B, SKU 34554](https://www.waveshare.com/esp32-s3-touch-lcd-1.85b.htm?sku=34554)

## Start and use

On a paired badge, swipe to **Phone setup** if Wi-Fi needs configuring. Scan the Wi-Fi QR, tap once, scan the setup QR and select a 2.4 GHz network. Keep the existing assistant pairing. The badge remembers up to six networks. Use **Debug → Test Vercel** for a silent connectivity check.

Choose **Wi-Fi Live** in Settings. Hold the clock face until the cream bars appear, release and speak. Talk over the reply to interrupt it. Tap during speech to cut playback or while listening to close the microphone. [Try the interruption check](../qualification/Acceptance.md).

The paired badge works away from home with internet access. Ordinary voice requires the gateway and its configured services. A named handoff also needs the private worker. A trusted host must stay online if you select SSH forwarding.

## Configure services

1. **Gateway.** Build [backend](../backend/) with Node 26 and the Go version in its module file. Retain the paired verifier and private Blob binding. Keep provider credentials and metering on the service. Check [usage](costs.md) before live calls.
2. **Profile.** Deploy [Eve](../eve/README.md) separately with its own private Blob store. The gateway and Eve share a dedicated signing key. Keep badge and worker credentials separate.
3. **Observatory.** [Install the Instance](../constellation/README.md#install-the-observatory-test-agent) and verify its identity. Choose a disposable workspace for isolated tests. Pair a profile only when both clients should recall the same preferences.
4. **Agent features.** Enable [incoming speech](../constellation/README.md#enable-agent-initiated-speech) and [outbound agents](../constellation/README.md#enable-outbound-private-agents) independently. Verify each sender, recipient and session binding before use.

## Deploy an independent installation

The repository includes installation-specific hosts and bindings. Set up your own projects and identity before sending any credentials or messages. The standalone release uses a different gateway revision. Build the badge and gateway from the same Constellation revision to enable automatic direct answers.

1. Prepare the [local tools](#reproduce-the-build). In a **fresh, independent checkout only**, run `.private/tools/bin/python scripts/pair.py badge --initialize`. This creates the local issuer and badge token and rewrites the [gateway public verifier](../backend/lib/paired.ts). Back up the issuer privately. Replacing an existing verifier breaks existing pairings.
2. Create two Vercel projects, one rooted at `eve/` and one at `backend/`. Give each its own private Blob store and set `OPENAI_API_KEY` and the same dedicated `MINUTE_EVE_SIGNING_KEY` as service secrets. Keep `.private/` on the pairing machine. Deploy only the corresponding service directory.
3. Before deploying, replace the Eve origin in the [gateway client](../backend/lib/eve.mjs). Set your gateway host in the [voice lookup](../backend/lib/live.mjs), [tunnel dispatcher](../backend/lib/dispatch.ts), [Eve schedule](../eve/agent/schedules/dream.ts), [ACP client](../constellation/agent.py), [worker](../scripts/wrath.py) and any enabled MCP publisher. Check the [home installer](../scripts/install_home.py), [tunnel](../backend/api/tunnel.go) and worker for site-specific account paths, ports, peer pins and agent bindings. Keep the peer and host-key checks enabled.
4. Deploy Eve first, then the gateway using its [function configuration](../backend/vercel.json). Check each project's team, private store, protection and destination. Staging may still call a production hostname if a pinned URL was left unchanged. Confirm an unpaired check is rejected before testing with a disposable pairing.
5. For [agent setup](../constellation/README.md), choose the delivery route explicitly. The tagged push route needs a scoped `TS_AUTHKEY` on the gateway. The verified SSH route uses `MINUTE_HANDOFF_TRANSPORT=ssh` and a trusted forwarder. Keep the forwarder available for confirmed jobs. Incoming notices and questions use HTTP MCP independently.
6. On the badge, enter the HTTPS address of your own `.vercel.app` gateway and your badge token under **Phone setup**. Run **Debug → Test Vercel** before a metered conversation. Verify a non-sensitive preference from both clients, then send a test question and check its result with the original publisher.

## Reproduce the build

Begin at the source root. The verified Mac environment uses Node 26.5, npm, Go 1.27.5, Lean 4.36, Git, Python 3, C++17 and Docker with ESP-IDF 5.5.4. Install the Python dependencies from scripts/requirements.txt. Use a disposable checkout for clean dependency installation. The software checks make no provider calls.

```sh
umask 077
python3 -m venv .private/tools
.private/tools/bin/python -m pip install -r scripts/requirements.txt
sh qualification/verify-local.sh
sh scripts/build.sh
shasum -a 256 firmware/build/miss-minute-agent.bin
PYTHONPATH=scripts:qualification/replay .private/tools/bin/python -B -m unittest \
  test_install test_prototype test_live test_wifi test_wrath test_stop_evidence \
  test_gate_c test_gate_c_loop test_score test_pilot
```

The build script resolves two local driver paths from the lock template. The normal image includes response scoping.

Build output is local. For the evidence checks, see [qualification](../QUALIFICATION.md).

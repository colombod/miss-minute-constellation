# Constellation review evidence

[Current badge and Companion results](voice-verification.md) · [Which component handles this request?](architecture.md)

These are the inherited [review branch](https://github.com/colombod/miss-minute/pull/1) results. They cover the earlier two-step answer flow. See the [current architecture](architecture.md) and [two direct replies](direct-replies.md) for the current behavior.

[Operator guide and architecture](../constellation/README.md) · [Wearer test](../qualification/Acceptance.md) · [Sanitized records](../qualification/results/constellation/)

**Review build 0.8.0-rc1, December 19–20, 2026 UTC.** These trials used a separate Miss Minute test Instance, disposable profile, protected unaliased gateway deployments and the physical 1.85B badge on its existing away-from-home Wi-Fi. They did not promote a release or install new policies on the other agents.

## Hear the badge

The clips are 24 kHz mono WAV files. For inbox playback the fixture copied the exact PCM buffer after successful codec writes and closure. For live calls it captured the submitted speaker frames, omitting idle time. These files contain synthetic test content only. They establish what was written to the audio path. They cannot establish acoustic loudness or how a wearer heard the speaker.

| Check | Audio | Corroboration |
| --- | --- | --- |
| M2 profile continuity | [Silver maple](../qualification/results/constellation/theme.wav) | The spoken question omitted the answer. The same value appeared in Observatory. |
| M3 named agents | [Wrath’s reply](../qualification/results/constellation/wrath.wav) · [Flask draft and queue receipt](../qualification/results/constellation/flask-draft.wav) | The test host checked the named readback before playing “Confirm send” to the badge. |
| M4 unavailable forwarder | [Seven plus eight](../qualification/results/constellation/offline-math.wav) · [Flask’s recovered reply](../qualification/results/constellation/flask-reply.wav) | The same request was pending on both sides of the calculation. The badge boot ID stayed unchanged. |
| M5 Envy conversation | [Notice](../qualification/results/constellation/notice.wav) · [Question](../qualification/results/constellation/question.wav) · [Reply readback and confirmation result](../qualification/results/constellation/reply.wav) | Envy retrieved the answer through its original ACP session. The successful reply used a manual re-open during the same question’s two-minute lifetime. |
| M5 automatic call | [Envy’s question](../qualification/results/constellation/hands-free-question.wav) · [Orange readback](../qualification/results/constellation/hands-free-answer.wav) | The physical badge transmitted pre-recorded samples in a single automatic call. [Envy retrieved Orange](../qualification/results/constellation/hands-free.json). |

## M1 and M2 · Observatory, sessions and Eve

Observatory 0.12.6 inspected the pinned loopback Instance 0.22.23 and negotiated ACP with the Miss Minute Eve backend. Two initial metered requests saved and recalled a synthetic theme across restart for $0.003139. The separate test registration uses scoped observe and ACP credentials.

For the shared profile trial the **Miss Minute (test)** backend temporarily targeted the protected gateway with a profile-only grant. Its original credential file stayed in place. The badge received the matching disposable wearable grant in RAM. The gateway used the configured hosted Eve service with the synthetic principal. The private server kept the same installation, endpoint and database.

Observatory saved “silver maple.” After an Instance restart, the existing connection reported an uncertain turn. Inspection found no receipt and the database showed no new turn. After acknowledging the uncertainty, a fresh question in that same conversation returned the saved value. A different principal had no saved theme. The badge then asked “What is my saved clock theme?” and spoke the correct answer. The original engine was restored and re-probed. Loading one scope’s session under the other scope produced `Unknown session` in both directions. [Session and agent records](../qualification/results/constellation/agents.json)

## M3 and M4 · Travel and private delegation

The tagged push attempt on the isolated port **18444** reached the tailnet but could not dial its private listener. The unclaimed request became `unknown`. It was never replayed. The existing production listener on 18443, access rules, routes and Wi-Fi were left alone. There is no live qualification here of additional recipients over the original push transport.

The successful route used the [opt-in SSH forwarder](../constellation/README.md#use-an-existing-tailscale-ssh-connection). It verified the server's Tailscale identity and existing SSH host key. The server independently claimed each envelope against the authenticated gateway, selected the recipient from the claim and used that agent's real ACP session. Wrath returned “teal meadow” after a test client submitted and confirmed the draft. Flask returned “purple kite” after a physical voice handoff. The signed worker endpoint denied the wearable and profile roles. A second claim of the completed Flask job returned HTTP 204 with no work.

To simulate a home-side outage, the test forwarder stayed offline with no isolated listener. The Flask request remained queued at 00:05:34 and 00:06:07 UTC. Between those observations, the badge answered “Fifteen.” On restoring the forwarder, Flask claimed the original job once. Three unsuccessful audio fetches preceded playback and a successful acknowledgment at 00:08:13. No resend or reboot was required. The exercise did not bring down the home server or switch the access point. [Handoff receipts](../qualification/results/constellation/handoffs.json) · [Device trace](../qualification/results/constellation/device.json)

## M5 · Incoming speech and confirmation

Envy used HTTP MCP through a temporary loopback adapter on its own host. It held a sender-scoped grant and the deployment cookie outside the agent prompt. Each allowed call was checked against the exact tool, event ID and synthetic arguments. Envy published the notice and question and later called `minute_status` on its own key. The same ACP session hash appears on the publish and retrieval records. This exercises an authorized agent tool call. Always-on monitoring still requires the owner’s event policy.

The notice completed without microphone activation. Only a fully rendered question and prompt acknowledgment opened the automatic session. In the first build “Envy” was recognized as “ND” or “NV.” Neither received an answer. The revised command “Answer this question” selects only the current acknowledged question and keeps the named readback. An early confirmation interrupted one readback. The wearer can reopen the call while the question is current. The subsequent complete readback and separate “Confirm reply” yielded **Emerald Green**, which Envy retrieved. Wrath and Flask could not read the key. Retrying the identical question returned the recorded answer without a second delivery.

The hosted quiet-hours test used another disposable principal. The muted gateway returned HTTP 204 while leaving the notice queued. The same event on the enabled deployment produced 208,800 audio bytes and closed on its exact acknowledgment. [Gateway transactions](../qualification/results/constellation/transactions.json)

### What changed after failed calls

An early call repeated the sender without finishing the prompt. Others lost the voice link, received late acknowledgements or produced no recognizable speech. A test-driver timeout could send synthetic confirmation without first seeing a matching transcript. That event expired unanswered. The driver now checks both the match and the deadline. The production gateway independently requires a verified reading and device playback receipts.

The gateway buffers a separately metered reading of the whole line. An isolated fixed-sentence probe reproduced a false rejection when the provider enclosed the correct transcript in double quotes. The check now tolerates one matching outer pair. It rejects incomplete text, changed words, silence, stale output and missing playback receipts.

### Single automatic call on the revised gateway

The final trial ran on the physical badge with the same Wi-Fi and a real Envy session. The Mac speakers were muted, so the [test build](../qualification/constellation/prepare.py) replaced the microphone samples with zeroes or scripted 24 kHz mono PCM immediately before encoding. The two inputs were [“Answer this question, orange”](../qualification/results/constellation/input-answer.wav) and [“Confirm reply”](../qualification/results/constellation/input-confirm.wav). The earlier Emerald Green trial exercised the physical microphone. **An uninterrupted hands-free exchange through the physical microphone remains unverified.**

| UTC on 20 December | Observation |
| --- | --- |
| 07:11:07.746 | The badge finished Envy’s question. |
| 07:11:09.186 | The acknowledgment succeeded and the badge started the automatic call. |
| 07:11:15.561 | The badge began sending the answer sample. |
| 07:11:33.116 | The test driver observed the named readback with Orange and the confirmation prompt. |
| 07:11:33.787 | The badge began sending the separate confirmation sample. |
| 07:11:38.659 | The status monitor observed the answer. Envy then retrieved Orange using the original event key and session. |

The recording ends with “Checking.” The bounded call closed before a spoken delivery receipt. The [event record](../qualification/results/constellation/hands-free.json) shows that the original sender could collect the answer, both other senders were denied, and a duplicate publish returned the same answer. The [agent receipts](../qualification/results/constellation/agents.json) and [device trace](../qualification/results/constellation/device.json) identify this specific call. One successful scripted run does not measure reliability.

## M6 · Installation and recovery

A clean ARM64 Linux container with networking disabled installed the checksum-verified Instance and Observatory releases, registered the agent, checked the pinned identity and ACP handshake, refused to overwrite it, then independently verified the registration. The clean install used a synthetic grant without a provider call. The metered profile evidence came from the separate live installation.

All eight app-only trials have [restoration receipts](../qualification/results/constellation/restoration.json). The fifth test process stopped before automatic restoration. Recovery resumed from its verified installation receipt. After every restoration, the protected flash ranges matched the snapshot, the 0.7.13 app hash matched, volume was 100 and 100 silent authenticated exchanges passed. The [separate wearer test](../qualification/Acceptance.md) did not capture a build revision.

All seven test deployments had zero aliases and zero protection bypass records at cleanup. The gateway and Eve production aliases remained on their original deployments. Temporary grants and the disposable signing key were removed. The registered Miss Minute test Instance remains separate.

### Metering

At the final [gateway ledger snapshot](../qualification/results/constellation/budget.json), the disposable workspace had **$0.543191 settled** and **$1.80 held** across two live calls and twelve speech requests. No reservations were pending. The recorded model estimates totaled approximately $0.59317 including partial reports on held calls. The global ledger, including other workspaces, had $6.9781 remaining under its $10 limit. These figures cover gateway usage. The provider invoice and other agents’ independent costs are outside this ledger. [How to interpret usage](costs.md)

## Recheck

Run from the root with the [build prerequisites](installation.md#reproduce-the-build). The first command checks the published files against one another, including PCM hashes, session ownership, receipt ordering and restoration digests. It does not rerun hardware or hosted agents.

```sh
python3 -B qualification/constellation/verify.py
sh qualification/constellation/reproduce.sh
sh qualification/verify-local.sh
sh scripts/build.sh
```

The local suite passed Lean, C++ firmware harnesses, the Python agent and worker tests, Go, five live audio tests and 126 backend tests. The ordinary ESP-IDF 5.5.4 build also passed. Private credentials, raw microphone samples and flash images are excluded.

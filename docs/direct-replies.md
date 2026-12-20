# A question from Envy, answered in one turn

On December 20, 2026, Envy asked “Which color should I use for the test?” twice, using distinct event keys in one Constellation session. The paired Waveshare badge played each question on the existing away-from-home Wi-Fi. Each completed playback opened an automatic reply call. The wearer had enabled **Auto mic** for the test.

| Question at the speaker | Synthetic speech sent by the badge | Acknowledgment at the speaker | Retrieved by Envy |
| --- | --- | --- | --- |
| [First question](../qualification/results/direct/orange-question.wav) | [Orange](../qualification/results/direct/orange-input.wav) | [OK, I passed that on to Envy](../qualification/results/direct/orange-receipt.wav) | `Orange` |
| [Second question](../qualification/results/direct/named-question.wav) | [Tell Envy orange](../qualification/results/direct/named-input.wav) | [OK, I passed that on to Envy](../qualification/results/direct/named-receipt.wav) | `orange` |

Each time the [gateway](architecture.md#a-question-from-an-agent) saved one answer without a confirmation turn. Envy later called `minute_status` through its original MCP connection in the same ACP session. The [receipts](../qualification/results/direct/receipts.json) show both transitions from queued through played to answered, including the result Envy retrieved. Neither Wrath nor Flask could retrieve either answer. A new task still needs a readback and **Confirm send**.

## What this trial measured

The physical badge used a temporary [test build](../qualification/constellation/prepare.py) and a protected gateway deployment. The fixture substituted synthetic 24 kHz samples for the microphone input. The output files capture the speaker data path. These checks cover device playback, automatic call setup, transcription, reply routing and collection. Room acoustics, recognition of a live wearer in this flow and the manual “Tell Envy” path were outside this trial. The [earlier manual microphone trial](constellation-results.md) used the previous confirmation flow.

The ninth restoration matched the original 0.7.13 app and protected flash ranges. Volume was 100 and 100 silent authenticated exchanges passed. Temporary deployment access was revoked. The gateway and Eve production destinations stayed unchanged. The two trials settled six gateway charges totaling **$0.055191**. The shared $10 ledger showed **$6.922909 available** after holds. These are gateway records, excluding independent agent costs and provider invoice reconciliation.

## Check the evidence

Run `python3 -B qualification/constellation/verify.py` from the repository root. It cross-checks the six PCM hashes, one input per automatic call, sender session and event identity, the retrieved values, denied reads and the restoration record. This offline check verifies the saved evidence. It does not rerun the device or contact agents.

The [routing tests](../backend/test/natural-replies.test.mjs) cover manual replies, stale questions, mismatched senders, cancellation, interrupted turns, storage failure and the separate approval path for new tasks. See the [build instructions](installation.md#reproduce-the-build) for the full local suite.

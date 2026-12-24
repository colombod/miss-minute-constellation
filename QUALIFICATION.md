# Miss Minute qualification

[Current badge and Companion results](docs/voice-verification.md) · [Which component handles this request?](docs/architecture.md)

| Scope | Result and evidence |
| --- | --- |
| Wearer interruption | [Passed once on a physical badge](qualification/Acceptance.md). The wearer heard seven, interrupted, heard four and resumed at eight through twenty. |
| Profile continuity | [Observatory and badge](docs/constellation-results.md) recalled the same synthetic preference. Separate identities retained distinct sessions. |
| Badge Huddle after wake | [Roy and Hawkeye both answered](docs/voice-verification.md). The wearer heard both attributions and a follow-up in the same Wi-Fi Live call. |
| Browser Huddle | A separate [Companion call](docs/voice-verification.md) returned both real peer posts. Captured system audio verified readback. |
| Earlier agent delivery | [Wrath and Flask](docs/constellation-results.md) returned replies using SSH forwarding. A queued job survived an outage. See the current test record for later direct and Huddle results. |
| Direct replies | [Two one-turn answers collected by Envy](docs/direct-replies.md) using synthetic input on the physical badge. |
| Earlier confirmation flow | [Envy retrieved a confirmed answer](docs/constellation-results.md) through the physical microphone after manual reopening. An automatic call also succeeded with scripted input on the badge. |
| Scripted counting | [Archived speaker monitor](docs/voice-interruption.md#reproduce-the-recording-checks) matched all fifty numbers in order. It measures the electrical signal. |

## Check the records offline

Run `python3 -B qualification/constellation/verify.py` from the repository root. It checks consistency across saved evidence without contacting the badge or a provider. The [review report](docs/constellation-results.md#recheck) lists the separate software checks and build. The wearer test did not identify a build and does not qualify every feature of the release candidate.

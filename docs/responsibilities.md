# Who owns Miss Minute?

[Current badge and Companion results](voice-verification.md) · [Which component handles this request?](architecture.md)

[System diagram](architecture.md) · [Observatory controls](observatory.md) · [Voice and interruption](voice-interruption.md)

**Constellation owns saved personal facts.** A request in Talk and a request from the paired badge reach the same native owner records. Eve handles reasoning. Its deployed agent has no profile memory slot. There is no background synchronization of personal facts.

## Try it

1. Say “Remember my clock theme is silver maple.” Wait for “Saved in Constellation.”
2. In Observatory, open Miss Minute, follow **Open agent settings** and choose **Memory**. Look for the topic **clock theme**, owner audience and source **Paired voice badge**. Ask “What is my clock theme?” in a fresh Talk conversation.
3. In Talk, say “Remember my test fruit is mango.” Alternatively, create an owner entry in Memory with topic **test fruit** and statement **mango**. Ask the badge “What is my test fruit?”
4. Say “Forget my test fruit.” This archives the record. Source history and past conversations remain. Check the archive before retrying an interrupted change.

Use short topics and plain spoken values. Say “Remember my X is Y,” “Recall my X,” or “Forget my X.” The handler also accepts “Remember I prefer Y” under the topic **preference**. Free-form conversation does not automatically become a fact. Avoid secrets and sensitive information. The owner audience restricts native lookup. Anyone with physical access to an unlocked, paired badge could hear the answer.

## Current implementation

| Component | Responsibility |
| --- | --- |
| [Badge](../firmware/main/main.cpp) | Audio, playback, interruption, Wi-Fi and pairing. No local database of personal facts. |
| [Vercel gateway](../backend/lib/live.mjs) | Authenticate the wearer, route a current utterance, verify narration, deliver audio and meter usage. Local interruption stays available during a lookup. |
| [Memory handler](../constellation/minute_memory.py) | Read and update the pinned Instance's native owner records. Use a single active, selected candidate. Require a verified readback after a write. |
| [Eve](../eve/agent/agent.ts) | Text reasoning and the scheduled review trigger. Each invocation starts a new session. The gateway still owns tasks, review suggestions and approved speaking defaults. |
| [Observatory](observatory.md) | Manage identity, roles and configuration, open Talk and inspect or resolve memory records through the linked Instance. |
| [Worker](../scripts/wrath.py) | Receive tagged Tailscale traffic. Verify the paired memory signature or, separately, claim a queued peer job. Memory needs no peer relationship. |

```mermaid
flowchart LR
  B["Badge"] <-->|Paired audio| V["Vercel gateway"]
  V <-->|Signed memory request over Tailscale| W["Private worker"]
  W <--> H["Owner memory handler"]
  O["Observatory Talk"] <--> A["Miss Minute ACP"]
  A <--> H
  H <--> N[("Instance Memory")]
  O -->|Inspect and resolve| N
  A <-->|Reasoning| V
  V <-->|Signed text request| E["Eve"]
```

The gateway sends only the current memory command to the worker. Audio processing and narration still involve the configured voice provider. These turns skip the gateway's recent-turn journal and Eve reasoning. Observatory keeps the local conversation for replay. Memory status, recent dialogue, job history and the review journal have separate retention rules.

## Bind one badge to one Instance

Install the [managed worker](observatory.md#connect-a-managed-gateway) and current Instance adapter first. This feature uses the tagged Tailscale listener on port 18443 even if peer jobs use an SSH forwarder. Check the separate [memory dispatcher](../backend/lib/memory.mjs) hostname when deploying an independent gateway. Never expose the Instance API publicly.

On the private pairing machine, verify the Instance UUID against the pinned Observatory registration. Set `INSTANCE_ID` to that UUID and run from the checkout root.

```sh
umask 077
.private/tools/bin/python constellation/pair_memory.py .private/badge.token "$INSTANCE_ID" .private/memory.json
```

Transfer only that file over your trusted channel. Install it as `$MM/secrets/memory.json` with mode 0600 for the Instance owner. Protect it like a credential. It contains a derived memory key bound to the wearable workspace and Instance. Keep the original token and issuer on the pairing machine. Deploy the matching worker and restart its service. Deploy the Eve and gateway builds. Verify a synthetic topic in both directions before relying on it. Removing the binding revokes voice memory access. Replace it when rotating a wearable.

Keep ACP access to this Instance owner-only. Every authenticated Talk client attached to this owner backend can request the same memory. Use a different private Instance for another owner. The worker verifies the tagged caller, signature, timestamp, workspace, installation and one-use request ID. It stores replay receipts without fact text. Losing the worker or a response leaves the voice result unverified. Inspect Memory before resubmitting. A private host outage does not switch writes to Eve.

## Reconcile existing memories

Existing Eve files stay in place and are no longer loaded. Do not import a test profile into a wearable by matching a display name. The [read-only comparison](../constellation/reconcile.py) uses an independently verified owner, permanent entry numbers, exact source text and reviewed key mappings. It flags conflicts and changed inputs for review. It never writes. Review legacy entries individually in private, check current records including archives, and enter only approved facts into native Memory. An old file must never automatically restore an archived fact.

If two statements disagree, inspect their sources in **Memory** and select the right account. The handler refuses ambiguous, conflicted or unselected records. Conversation-only entries are outside the voice lookup. Archiving removes an active record from recall without erasing the audit history.

## Physical verification

The paired 1.85B running 0.8.0-rc2 performed three separate, microphone-free USB loopback runs on the production services. The Mac sent synthetic speech through the badge and checked each returned frame against its sequence, checksum and expected PCM. The Mac relayed the returned input to the gateway using the scoped voice protocol. It sent the response to the badge and checked the digital speaker frames returned by the firmware.

| Input | Independent observation |
| --- | --- |
| Badge loopback, “Remember my test flower is violet.” | The native owner record showed the badge source. A fresh Talk session returned **violet**. |
| Talk, “Remember my test fruit is mango.” | Native Memory showed the Talk source. The badge asked “What is my test fruit?” and its speaker stream said **mango**. |
| Talk, “Forget my test flower.” | A new badge session reported no active memory. The reverse archive check also passed. |

All three device loops closed cleanly. The [frame counts and PCM hashes](../qualification/results/constellation/owner-memory.json) identify each run. Both synthetic records were archived afterward. The saved Wi-Fi network was unavailable. These runs verify USB audio, the hosted voice service, the private route and native persistence. They do not establish direct Wi-Fi operation or acoustic microphone quality.

### Badge microphone over Wi-Fi, December 22, 2026

A temporary diagnostic build sent live microphone samples from the 1.85B to the production gateway over the badge’s own Wi-Fi. USB controlled the trials and returned the digital speaker frames. Each call let up to 3.8 seconds of microphone audio through. A nearby audio output played synthetic speech.

| Direction | What we verified |
| --- | --- |
| Badge to Talk | “Remember my test planet is Saturn” created an owner record with source **Paired voice badge**. A fresh Talk session recalled **Saturn**. |
| Talk to badge | Talk saved **zebra** as the test animal. The first spoken question produced a brief acknowledgment without a signed memory lookup. Repeating the same clip at a higher playback level produced a signed lookup and **Zebra** in the speaker frames. |

[All three calls](../qualification/results/constellation/owner-memory-wifi.json) ended cleanly with the boot ID unchanged during each call. Both synthetic records were archived and the gateway confirmed neither was active. The test establishes two-way recall with synthetic speech. It does not measure first-try reliability, speaker loudness or recognition of a live wearer.

After restoring **0.8.0-rc2**, the app readback and protected settings matched the preflight snapshot. The paired badge reconnected to Wi-Fi, passed a silent 100-frame gateway check and reported 12 of 12 agents reachable with one outgoing and zero incoming permissions.

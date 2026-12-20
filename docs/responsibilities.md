# Who owns Miss Minute?

[System diagram](architecture.md) · [Observatory controls](observatory.md) · [Voice and interruption](voice-interruption.md)

**Recommendation. Keep Eve for now.** Vercel runs both the voice gateway and a separate Eve application. The gateway can stream a conversation without Eve. Removing the Eve deployment today would break ordinary Observatory chat, personal lookups and the scheduled review trigger. None of those dependencies requires two permanent copies of the owner's preferences.

## Current implementation

| Component | What it owns today | Boundary |
| --- | --- | --- |
| [Waveshare badge](../firmware/main/main.cpp) | Microphone, echo control, interruption, speaker, playback acknowledgements, network pairing, clock and status | No personal profile or agent permissions on flash. It can stop playback locally. |
| [Vercel gateway](../backend/lib/live.mjs) | Authenticated audio stream, model connection, usage reservations, action confirmation, expiring directory, jobs, events and playback | Fast spoken responses can bypass Constellation. Voice instructions are independent of Observatory's profile. |
| [Gateway journal](../backend/api/turn.ts) | Recent turns, tasks, review suggestions and approved speaking defaults | Recent conversation context has a 24-hour freshness check. That check does not delete the underlying data. |
| [Eve](../eve/agent/agent.ts) | Model-backed text reasoning, delegated questions, a private [file profile](../eve/agent/memory/profile.ts) per principal and the [review schedule](../eve/agent/schedules/dream.ts) | Each consultation starts a new session. Eve triggers reviews. The [gateway](../backend/api/dream.ts) processes them and stores their results. |
| [Miss Minute Instance](../constellation/agent.py) | Registered identity, ACP conversations, purpose, profiles, native Memory records and role relationships | Local inventory questions avoid the model. Ordinary Talk uses Eve via the gateway. Native Memory has no automatic bridge to Eve. |
| [Observatory](observatory.md) | Inventory, inspection, Talk, and management of the pinned Instance | The Instance enforces its own records. Visibility alone grants no permission. |
| [Private worker](../scripts/wrath.py) | Check the current relationship and installed peer, claim confirmed work, bind a peer session and return the result | It cannot grant permissions. Tailscale connects the gateway to the private host. The badge needs ordinary Internet Wi-Fi. |

**Example today.** “Can you see Pride?” in Talk reads the local inventory. “Ask Pride to check the plan” on the badge requires an active outgoing relationship and confirmation, plus a matching worker installation. “Remember my clock theme is silver maple” takes a third path through Eve. An isolated test principal and the paired wearable cannot recall each other's Eve entries.

## Recommended ownership

The diagram below is a design for the next memory change. The deployed [system diagram](architecture.md) shows the current routes.

```mermaid
flowchart LR
  B["Badge · audio and playback"] <--> V["Vercel · live voice and delivery"]
  O["Observatory · Talk and controls"] <--> M["Miss Minute Instance"]
  V <-->|Authenticated owner requests| M
  M --> R[("Native roles and owner memory")]
  M -->|Selected facts for this turn| E["Eve · optional reasoning"]
  E -->|Answer or proposed fact| M
  M -->|Authorized handoff| P["Private peer worker"]
```

* **Constellation** should own the durable assistant identity, approved preferences, individually scoped memory and peer relationships. Use the same Instance for voice and Talk. Keep the owner identity separate from agent, publisher, and test identities. Tie the wearable to the owner explicitly.
* **Vercel** should keep speech, interruption timing, delivery receipts, retries and metering near the device. A versioned, bounded voice profile can carry the approved speaking style. A directory grant must never confer memory access.
* **Eve** can handle reasoning that benefits from a model and return a proposed fact with provenance. Give it only the relevant context for the current turn. Disable its independent profile writer at cutover. Keep one review scheduler until another component can provide verified equivalent delivery.
* **Observatory** should expose the authoritative record and its history, including conflicts. Let a new fact become active only after an explicit request and a verified native readback. A suggestion from a review or another agent stays a suggestion. The speaking device should report an unavailable memory service honestly during an outage.

## Reconcile existing memories

The safe migration direction is from a verified Eve principal to one owner's native records. Continuous copying in both directions would let an old Eve entry recreate a preference the owner deleted in Observatory.

1. Resolve the signed wearable principal and intended Instance independently. Exclude separate test principals. Inventory only the corresponding Eve profile, with its version and permanent entry numbers. Check a known synthetic profile as a positive control before interpreting a missing document. If an identity, namespace, permission or read fails, stop.
2. Snapshot all owner records and their revisions, including inactive and disputed records. Keep session transcripts, peer messages, tasks and raw review history separate. Review each legacy line privately. Map an explicit preference to a key and statement or mark it excluded. Exclude secrets, commands and test exchanges.
3. Run the [read-only comparison](../constellation/reconcile.py). An identical selected fact is already matched. Repeated entries count once. Missing mappings, changed source text, inconsistent values, ambiguous native matches and inactive records require review. A candidate has no automatic write authority. Never use timestamps alone to settle a disagreement.
4. Before importing an approved candidate, recheck both versions and the owner binding. Preserve source, entry number and revision in private provenance. Record an idempotency receipt and verify the selected native statement. A missed acknowledgment requires inspection before retry. Retain deletion decisions even if an old snapshot reappears.
5. Freeze legacy writes for the final comparison. Switch both clients together. Verify save from voice, read from a new Talk session, edit in Observatory, recall from voice after a restart, forget and verify absence on both. Test interrupted writes, stale versions and a separate principal. Retire the old writer only after these checks. Preserve the source until the owner decides retention.

The [tests](../constellation/test_reconcile.py) cover comparison and separation. The comparison function takes verified inputs in memory and returns dispositions by entry number. It cannot export, import or change a profile. No cross-store migration or voice-to-native memory cutover is included in this build.

## When to reconsider Eve

Compare the same Talk requests and voice delegations through the native backend and through Eve. Measure answer quality, first audible response, completion time, cost, recovery after interruption and behavior when the private host is unreachable. If native reasoning covers those cases and the review schedule has an owner, the separate Eve application becomes optional. The Vercel voice gateway can stay in either design.

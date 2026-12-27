# Miss Minute release agreement

This slice applies [Microsoft Amplifier Converge](https://github.com/microsoft/amplifier-converge/tree/9c785283c6ef16782ad7847e3ef3ddc8ac7e6462/contracts) to the existing badge. The owner decides the experience and permission to send work. The implementer owns integration, evidence and recovery. No assignment to another person or agent is implicit in this release.

## Shared direction

With the Mac off, hold the face, release, talk on Wi-Fi, interrupt a count and ask for an explicitly saved preference after reconnecting. Ask Wrath for a short response, hear the proposed text, then either change it or confirm it. Ask about it later. The home server may be unavailable without taking away ordinary speech. Keep the existing phone setup, public badge endpoint and single recipient. Voice interruption supersedes speech. Cancellation of accepted work requires a worker capability we do not have.

## Ownership and system design

| Contract | Producer and consumer | Observable promise and rejection case |
| --- | --- | --- |
| C1 identity | Badge → gateway → eve | Only a verified badge workspace owns its profile. A worker token, another principal, a prompt or a supplied path cannot select that profile. Compare two synthetic identities and reject unauthenticated access. |
| C2 memory | eve → private Blob | Remember an explicitly requested preference across different sessions and deployments. An unrelated workspace should not recall it. A failed operation must not receive a successful receipt. Recent conversation and job state have separate lifetimes. |
| C3 voice | Gateway ↔ badge and GPT-Live | Keep the 961-byte wire frame and 20 ms clock. Continue processing frames during slow tools. Reject superseded commentary and clear pending playback on tap. Check correction while counting and while awaiting a result. Already played sound cannot be recalled. |
| C4 authorization | Current Live user input → mailbox | A draft alone cannot send. Require a separate explicit confirmation of the current bound, fresh draft and configured private route. Reject replacement, expiry, command-like generated output and interrupted readback. The legacy one-turn path retains its separate protocol. |
| C5 custody | Mailbox → worker → Wrath | One atomic claim for the matching queued ID and digest. A pre-claim cancellation bars pickup. After claim, never infer cancellation from silence. Only a matching finish can produce a reply. Queued, claimed, completed and uncertain have different meanings. |
| C6 recovery | Release owner → wearer | Verify the new service on synthetic identities and a protected gateway path first. Retain the previous production deployment and existing firmware. Avoid automatic replay of ambiguous actions. Smoke-test the actual alias and instrument the physical badge separately. |

## Execution, verification and learning

Baseline gateway deployment `dpl_4iwsxy5EkTNpEbg1tmUGLmnL1f1L`. The prototype used synthetic PCM and process-local memory. Neither a model response nor a silent Wi-Fi check established physical acceptance. The old command parser could confirm a replacement draft. A bare boolean confirmation therefore fails C4. Bind the readback to a revision and test both revisions. A status reply that drops the task name fails the earlier spoken-status example.

The Lean model checks logical promises under trusted identity, time, transcript segmentation and atomic storage. Exercise the implementation against the same decisions, malformed input, contention and a real private store. The model cannot prove speech recognition, acoustic echo, network delivery, provider retention or human understanding. Record observations and any narrower release scope separately. If a candidate fails, keep or restore the known production alias, retain mailbox state, and inspect outstanding work before deciding on a retry.

[Release observations](evidence.md) · [Lean model](Minute.lean) · [Run the proof and test suite](check.sh) · [System diagram](../docs/architecture.md)

### C7 · Review a workday
The wearer asks for shorter answers on separate turns. At 13:00 and 23:00
Europe/Rome, eve signs a review of pending gateway evidence. On the next
"What did you learn?" the wearer hears one reversible proposal. Only an
explicit acceptance of that same proposal in the current conversation
changes future voice defaults. Rejection suppresses repetition. Reset clears
the review journal. A stale writer must lose to newer evidence or deletion.
The scheduled reviewer has no tools, profile access or send capability.
Only completed user speech supplies evidence. Never infer task completion
or consent from the assistant's speech or a Wrath result. Check the Lean
decision relation, synthetic journal transitions and signed deployed path
separately. Physical recognition remains a separate acceptance test.

### C8 · Reconnect
Disconnect during an eve lookup. Queue two results for one signed workspace.
After restart fetch the oldest ready item. With Auto Live enabled open a scoped
call before playback, otherwise keep the microphone closed. Acknowledge only that ID. A failed transfer, restart or stale receipt
cannot consume another item. A disconnected readout stays pending.
Live interruption supersedes the corresponding lookup. Delivery is at least
once, so losing a receipt can replay a reply. Never run queued text as commands.

### C9 · Adaptive Wi-Fi audio
Under bursty delivery the codec must keep running at 20 ms while the network
task catches up. Keep all speech in order unless explicitly superseded.
Only trim silent frames to reduce latency. On tap suppress every older
sequence even if its TLS read completes later. Tell the gateway which speaker
frame was played for echo cancellation. Bound outstanding work and fail closed
on a dead link. Compare fixed and adaptive on one physical badge with the
same synthesized request, microphone closed, no tools or durable history.
Report actual underruns during speech, audio loop timing, interruption result
and unchanged boot ID. Synthetic input does not establish acoustic barge-in.

### C10 · Live interruption timing
Measure the start of overlapping near-end speech and the end of the old
speaker audio on the same device clock. A pause before the correction
cannot establish interruption latency. Account for the codec delay using
the microphone's acoustic echo. Verify a second question in the same call.
Diagnostic mode is one-shot, expires, requires physical activation and
uses the tool-free lab session. Stop on tap, timeout or transport failure.
Do not persist audio, log transcripts or reopen a microphone after exit.

### C11 · Wrath work inquiries
A question about Wrath's progress is read-only, even if speech recognition
writes Wraith or the speaker says “ask Wrath what he's working on”.
Return the latest verified handoff state. No draft, send, confirmation
prompt, profile call or change to a pending job is allowed. Report missing
or stale evidence explicitly. A request to send a new assignment remains
a separate action under C4. Check every phase, including an unsent draft.

### C12 · Speech interruption
While an adaptive reply plays, a knock must leave playback and the
conversation intact. Only a new speech onset can request an acoustic cut.
Require three consecutive 32 ms scores of at least 0.85 on non-tonal windows after echo
suppression. Forward buffered speech including its onset, then continue
listening. Touch and transport resets are separate controls. Check the
decision rule in Lean, the stream state in Node, and noise followed by
speech over delayed speaker output with `node backend/test/noisy-room.mjs`.
A room test must still verify audible stop latency, both follow-ups, the
last number heard and the next number through fifty.

### C13 · Proposed continuous call contract
Hold once, ask quietly for a count to fifty. Drop a pen. Interrupt at
normal volume with a question. Ask another without touching. Interrupt
again and ask to resume through fifty. Only deliberate end, expiry, a
terminal fault or exhausted recovery ends capture. Never require the
interruption classifier for a first request. Distinguish conversational
progress, speaker progress and job progress. During playback a rejected
noise must leave the count intact. Discard superseded speech. Accept a
readback only after the badge reports its voiced frames on the same link.
An observed playback position cannot prove which words a person heard.

Inject a stalled return path during a pending job. In a normal call retain
the original activation deadline and allow at most two transport repairs.
Discard audio during repair. A tap ends the call even during repair. Never
restart after exit or reconnect a diagnostic session. Never replay a
microphone packet, send a second assignment or acknowledge an undelivered
reply on reconnect. Keep accepted work and its delivery state independent
of a cut. A status question remains read-only. Diagnostic and legacy paths
keep their existing limits. The candidate wire extension to C3 uses
244-byte independent blocks only on explicitly selected adaptive links.

C13 receive path refinement. Only reported playback and its echo tail can
start overlap classification. A queued answer alone cannot turn the end
of a request into an interruption. Under the optional sparse response
header the gateway sends three blocks in order. A block always carries
its control byte. Only voiced blocks also carry the 243 sample bytes.
An invalid length or codec index fails closed. Keep accepting a full
732-byte legacy response for rollback. The original 240-frame bound,
two repairs, microphone rate, echo reference and delivery semantics stay
unchanged.

C13 speaker feedback during a cut. Stop offering old audio immediately.
Continue accepting receipts only for frames already offered by the same
segment, until the next segment starts or those frames expire. Use the
latest checkpoint when resuming. An intervening answer cannot advance the
count. Release pending confirmed microphone samples in order exactly once
when leaving overlap. Abandon them on tap, reconnect or close.

C13 extended acceptance. The 93-second fixture can end while speech is
still playing. A separate muted test appends silence through 120 seconds
without changing any question, the 20 ms clock, ordinary call deadline,
or profile isolation. The legacy 25-second measurement stays intact.
An explicitly selected long measurement requires the same deliberate hold
and keeps at most 1250 frames in volatile memory. Use two rolling windows
for the first two cuts and their immediate aftermath. No cut or recording
limit ends a long measurement. Do not join disjoint windows when measuring
latency. Discard all retained frames at exit even if the host disappears.

### C14 · Full-duplex Wi-Fi admission

The [decision record](https://github.com/colombod/miss-minute/blob/ab9193da23dbb94b930c55b67dbe29ba6d77032a/docs/duplex.md) extends C13 on negotiated fd1 links.
A single authenticated connection carries the call. A confirmed acoustic
interruption invalidates the upstream source and stops the local output at
the received fence. The source may keep emitting old audio indefinitely.
A successful test must exclude all of it after retirement, preserve the
correction once and accept two further requests. A delayed or fabricated
age that does not name pending speech cannot initiate overlap. A partially
written or attenuated block cannot count toward authorization.

[Duplex.lean](Duplex.lean) checks invariants across traces, the finite
hardware guard, two-sided evidence window, metadata packing, and
provider isolation for a check request. Its generated vectors exercise
actual host-compiled speaker admission and simulated provider callbacks.
A CPU trace with overflow, a link trace with insufficient returns, an
unobserved physical mic, and a response generated without playback all
have different evidence status. None constitutes room acceptance.

The offline replay route requires a paired badge and the combination
of check, lab, adaptive, IMA3, sparse and fd1 headers. Legacy check
requests accept only empty PCM. Check traffic cannot select the billable
provider. The simulated provider has no account actions, stored history
or real voice connection. Only synthetic USB data is allowed on the
firmware replay path. The normal user gesture remains the sole opener
of the Wi-Fi conversation microphone.

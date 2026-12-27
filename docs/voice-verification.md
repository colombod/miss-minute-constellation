# What has actually worked?

**Test record · 27 December 2026** · [Architecture and ownership](architecture.md) · [Setup](observatory.md#conversations-huddles)

## Physical Wi-Fi badge · 27 December 2026

The paired rc8 badge used its own mic and speaker over Wi-Fi. The Volt headphones beside its mic supplied synthetic speech. The gateway ran with configuration revision 21 and organization revision 6. The live directory showed five eligible task roles. No Teams check or external post was requested.

| Check | Observed result |
| --- | --- |
| Short request without a name | “Ask Strategic Command to pick speed or reliability for a lighthouse” reached Roy twice. His first reply referenced “fetal reliability.” Delivery succeeded but the task meaning was wrong. A second voice reading the same sentence produced a 223-character answer beginning “Pick reliability.” |
| Same call | The badge acknowledged that second reply at 03:25:59 UTC. Two subsequent questions selected conversation and produced confirmed speaker writes on the same connection. |
| Delayed peer result | At 03:28:09 UTC the call ended at its duration limit. The worker had claimed a fresh task for Roy. His 424-character story was saved after disconnect, beyond the former 320-character cutoff. A new Auto Live call opened at 03:28:55 and the badge acknowledged complete narration at 03:29:27. The inbox cleared. |
| Follow-up after automatic readback | A new spoken question about grass was classified as conversation and produced a confirmed speaker write at 03:29:45 on the reopened call. The wearer heard “safe at last” and the answer about grass without touching the badge. |
| Limits of this check | The original short-request transcript was not retained, so the cause of that earlier clarification remains uncertain. The two voice samples demonstrate that a correctly chosen agent can still receive misrecognized words. |

## Badge routing by role · 25 December 2026

After a fresh verified 16 MB backup, the installed 0.8.0-rc8 app matched the build byte for byte. All flash outside the app matched preflight. The wearer confirmed that the five white dial marks around 12 stayed lit during speech.

| Check | Observed result |
| --- | --- |
| Live configuration | The installed Eve adapter and worker used configuration revision 20 and organization revision 5. The signed directory listed four task destinations with role titles. This is a snapshot. Discover the current assignments with [the routing setup](observatory.md#route-work-by-configured-responsibility). |
| Proposals without dispatch | 13 synthetic checks covered four roles, both workstream phrasings, ordinary questions and ambiguity. The workstream proposals selected Roy Mustang. No Teams data was requested from Roy. |
| Short voice request | “Ask Strategic Command to pick speed or reliability for a lighthouse” worked as text. The physical call asked for clarification and sent nothing. The production log recorded the decision without the spoken text, so the cause is unresolved. |
| Role-only handoff | An inbox notification opened Wi-Fi Live. In the same call the wearer asked the strategic command specialist to choose and explain. One private task was queued, claimed and completed by Roy without naming him. He chose reliability and mentioned backup power and fault alerts. The wearer confirmed hearing the reply. The gateway recorded an interruption during narration, so full playback is unverified. |
| Follow-up | The call stayed open. An intermediate turn logged a failure, then the badge acknowledged audio and the wearer confirmed the grass question was answered without a touch. This did not test a real peer reply arriving after the first call ended. |

## Auto Live and configured assignments · 24 December 2026

The 0.8.0-rc7 badge image was read back byte for byte. Protected flash regions matched the preflight backup. Auto Live was enabled for this installation.

| Check | Observed result |
| --- | --- |
| Server-triggered Wi-Fi call | A synthetic train announcement survived a dropped connection and restarted on the next poll. The second call recorded the spoken interruption and stopped the readback. The wearer confirmed the subsequent grass answer. |
| Ordinary speech | The sky request incorrectly triggered agent clarification. The revised gateway selected conversation for the synthetic sky prompt. This text test does not establish speech recognition accuracy. |
| Revision 19 | Both synthetic workstream phrasings selected the configured delegate. Four ordinary questions stayed conversational, an ambiguous pronoun required clarification and an explicitly named task selected its recipient. The profile test left the job record unchanged. |
| Installed Talk adapter | In an isolated ACP session the installed adapter identified the configured delegate for “Give me a workstream update” and reported that it sent nothing. No Teams content was accessed. |
| Long-answer checks | Synthetic audio frames covered delayed sections, voice cuts, touch, disconnect, delivery receipts, follow-up and the question acknowledgment boundary. These checks do not measure real room acoustics. |

## Structured routing qualification

The current evidence separates decisions, execution, delivery and hearing. The earlier browser and badge tests appear under [Earlier build history](#earlier-build-history).

| Check | Observed result |
| --- | --- |
| Signed directory and hosted Eve | Owner and profile MCP clients listed and called `list_agents`. At the tested snapshot 16 agents were visible, 15 allowed outgoing messages, none had incoming grants and two were enrolled Huddle destinations. Eve initially miscounted outgoing grants. After the tool computed totals, Eve returned the same four counts and timestamp as a direct MCP read. These counts are observations, never configuration. |
| Live software replay against production | A synthetic Spain request reached Roy and Hawkeye in a real room. Their answers were “Madrid is the capital of Spain.” and “The capital of Spain is Madrid.” A separate foreground request to Hawkeye returned 9:55 and 10:30. The first attempt at the task failed before dispatch and had no verified narration. The retry succeeded. Software generated the playback receipts. |
| Final deployed pair, single software Live connection | A new two-peer Huddle returned the same two attributed Madrid answers. The follow-up was a fresh task. Hawkeye replied “The proposed first meeting runs from 9:15 to 9:55, and the second runs from 9:55 to 10:30.” The gateway logged two verified result playbacks on the same socket. The test client received 406 and 503 audio frames respectively, including queue notices. No hardware microphone or speaker was in that loop. |
| Late results and interruptions | Local tests advanced the clock an hour after disconnect, completed a result after two intervening turns, withheld speaker receipts, interrupted an MCP invocation and retried result publication after two simulated failures. These tests exercise state transitions without waiting for a real hour. |
| Physical badge, Wi-Fi Live at 21:55 UTC | The first playback occurred before Live opened and created no job. The test restarted on a fresh call with Volt headphones beside the badge microphone. Roy replied “Madrid is the capital of Spain.” Hawkeye replied “The capital of Spain is Madrid.” After the badge acknowledged the readback, a second spoken request reached Hawkeye on the same connection. Her new task returned “The proposed first meeting runs from 9:15 to 9:55, and the second runs from 9:55 to 10:30.” The same gateway request recorded both routing decisions, both verified result narrations and both playback acknowledgments. The single call closed on normal idle timeout after both results. The wearer was away during this run, so audible quality is unknown. |
| Physical repeat, 22:46 UTC | Both agent posts arrived. Live rejected the Huddle narration twice. The same call then picked up a fresh Hawkeye scheduling task and played the response, which the wearer heard. The wearer heard Madrid later, after the meeting answer. The duration limit and a separate speech charge around disconnect are consistent with inbox playback. This failed the required order. The gateway did not preserve the rejected transcripts, so the exact cause of rejection is unknown. |
| Huddle readback regression | Using the Madrid replies, tests cover quotation differences, omitted people, a changed capital, interruption and repeated narration failure. The gateway verifies speaker names and words, retries only the saved speech and leaves the inbox copy intact when verification fails. |
| Physical retest after the readback fix, 22:54 UTC | On one Wi-Fi Live connection, the gateway verified Roy’s “Madrid is the capital of Spain.” and Hawkeye’s “The capital of Spain is Madrid.” The badge acknowledged that readback at 22:55:08 UTC. The Volt follow-up started at 22:55:14. Hawkeye returned “Proposed consecutively from 9:15, the 40-minute first meeting would end at 9:55 and the 35-minute second meeting would end at 10:30.” The badge acknowledged the second readback at 22:55:57. No retry or reconnect was needed. The wearer confirmed hearing “Queued for Roy and Hawkeye” and all correct replies in order. The second request needed no new call or touch. This qualifies the tested sequence, not an unlimited listening session. |
| Browser Companion | No new browser qualification. The browser has its own microphone, audio output, delegation and provider policy. |
| External systems | No Teams lookup or new external write. An approval blocker is a valid peer response and does not count as task completion. |

### Why use a decision on each turn?

The [comparison harness](../backend/test/compare-routing.mjs) sends identical synthetic clips through Live. It compares native Live delegation to a required structured proposal on the resulting transcript. Neither branch of the harness executes work.

| Approach | Observations and tradeoff |
| --- | --- |
| Native Live delegation | Can skip the extra decision for ordinary chat. A missed delegation leaves no tool request for the gateway to validate. An early trial lost one participant. |
| Gateway decision on each sealed transcript, selected | One proposal even when Live chooses to speak directly. The gateway can withhold speculative audio, check the current roster and permissions and reject incomplete groups. This adds model cost, transcript processing and time before speech. Missing or inaccurate transcripts can still fail. |

In one trial both paths selected a single task for a group request. After instruction changes, both handled the three final clips as intended (joint Huddle, task, ordinary chat). The native tool appeared about 1.58 and 1.73 seconds after the expected end of the first two clips. The gateway decision calls took about 0.89, 0.59 and 0.79 seconds **after transcription**, excluding turn sealing, authorization, execution and readback. These measurements have different start points and cannot establish which is faster end to end. The [synthetic text set](../backend/test/decision-eval.mjs) went from 14/16 to 16/16 during development. It is a tuning sample, not a reliability estimate.

## Earlier build history

Read the row for the interface you are using. Each test has its own success condition. These observations describe the tested Constellation installation. They do not certify a fresh installation, every peer or the standalone product.

| Test | Result | Evidence and limits |
| --- | --- | --- |
| Physical badge, direct Roy request after waking | **Passed** | The microphone captured a status question. Roy answered. The wearer heard the reply and a second answer in the same Wi-Fi call without touching the screen again. No Huddle was involved. |
| Physical badge, Hawkeye Huddle | **Passed** | For a 9:15 start and 40 minutes, the live room contained Miss Minute's request, Hawkeye's 9:55 reply and the matching outcome. Playback was acknowledged and the wearer heard 9:55 clearly. This was one peer. |
| Physical badge, Roy and Hawkeye after wake | **Passed** | One Spain Huddle addressed both peers. Roy posted “Madrid is the capital of Spain.” Hawkeye posted “The capital of Spain is Madrid.” The stored outcome quoted both. The same Wi-Fi Live connection logged verified narration, completed agent playback and a confirmed speaker write after a separate follow-up. The wearer confirmed both named answers and the follow-up were clear without touching the badge again. Live then closed on its normal idle timeout. |
| Private connector, Roy and Hawkeye | **Passed in isolation** | A separate Conversations server created a test room. Both real peer sessions supplied playback criteria. The connector recorded both replies and outcomes. No live browser source or browser playback was verified in this test. |
| MCP tool access | **Passed in a fixture** | A scoped test Instance listed and called a tool after approval. Rejection produced zero tool calls. An injected Companion descriptor was visible on the deployed Instance and absent from a separate session without it. |
| Native browser voice connection | **Passed** | Edge opened a live call to Miss Minute. The host supplied a tool connection and recorded speech. This establishes connectivity only. |
| Native browser, two-peer Huddle | **Passed on the installed host** | The France call produced two peer posts, two stored outcomes and a recorded spoken answer naming both peers. |
| New background work or permission to change external systems | **Outside this test** | A spoken response, room receipt or successful lookup cannot establish delegated execution. |

## Browser trace

1. The live transcript rendered Hawkeye as “Okai”. The adapter did not guess the recipient.
2. A subsequent call captured both names but included corrections such as “Yes, start to huddle…” and “I told you…”. The initial parser rejected those turns. That grammar has since been removed.
3. On another call the chat displayed a refusal to start a Huddle. There was no delegated backend request and no room for that call. The microphone was later observed muted. The timing of the mute is unknown.

4. After updating the Miss Minute profile, playback went to headphones beside the badge while Edge used a separate microphone. The call captured no request, created no delegation and opened no room. This attempt cannot establish whether the profile change helped.

## Choose the input before testing

| Interface | Where to speak | Where to check the response |
| --- | --- | --- |
| Badge Live | Badge microphone after wake and connection | Badge speaker and matching worker receipt |
| Browser Companion | Microphone selected in the browser call | Browser audio or visible call result and matching room receipts |

For browser calls, configure the Conversations voice provider separately from the badge gateway. Enable Companion tools on the host and select Miss Minute. Preserve other profiles and the installed bridge paths. The tested `companion.json` profile uses this description under `profiles.minute.description`:

> Miss Minute supports Constellation Huddles with Roy Mustang and Hawkeye (Hawk Eye) through her connected backend. Starting a huddle requires delegating the caller’s exact new request to the backend. Only the returned Huddle reports establish what each peer said.

This description guides the voice model. It cannot force delegation or grant permissions. Check the actual transcript before troubleshooting peer routing. Using full names helped in this run. Stop the call if the request is missing.

5. The Italy request reached the adapter. A wording mismatch blocked the first attempt. The retry opened the room, but delivery required manual intervention. Both results were stored and the provider rejected voice updates. The Portugal retry exposed a punctuation-only interruption and the same delivery problem. Neither counts as a pass.
6. Reproducing the worker inside Instance showed that its private home directory hid the expected connection file. The worker now resolves the installed sibling services directly. Miss Minute waits for verified replies in the original turn. Punctuation alone stays local.
7. **Passing run** — Edge with Volt 476P selected as the Mac default input and output. The caller requested a Huddle with Roy Mustang and Hawkeye about the capital of France. The worker delivered automatically. Roy posted “Paris is the capital of France.” Hawkeye posted “The capital of France is Paris.” Both outcomes returned to the originating conversation. System audio captured Miss Minute attributing and speaking both answers. Roy sounded like “Rory” in playback. This verifies browser audio output, without testing the physical headphones or badge.

## How to verify a browser run

Call Miss Minute from **Companion** and say “Huddle with Roy and Hawk Eye about the capital of Italy.” A correct answer of Rome alone is insufficient.

1. Confirm a current human transcript, an active tool connection and a delegation for that call. With no delegation, inspect the Companion voice route.
2. Match the original conversation and source request to the created room. If there is no room, check the proposed tool, permissions, enrollment and the tool receipt.
3. Check the room for a post from Miss Minute addressed to both peers and **two distinct attributed replies**, one from Roy and one from Hawkeye. Membership or a queued message is insufficient.
4. Match the returned reports to those replies and to the original conversation. Confirm the result is visible in the browser or heard on the call. A saved return is separate from audible playback.

If an acknowledgment is lost, reconcile the same operation ID before retrying. Do not create another room to infer the original outcome. Avoid publishing host URLs, credentials, personal transcripts or room identifiers in the repository.

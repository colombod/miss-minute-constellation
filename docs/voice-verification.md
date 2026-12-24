# What has actually worked?

**Test record · 24 December 2026** · [Architecture and ownership](architecture.md) · [Setup](observatory.md#conversations-huddles)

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
2. A subsequent call captured both names but included corrections such as “Yes, start to huddle…” and “I told you…”. The initial parser rejected those turns. Tests now cover the captured variants, empty fragments, negation and ambiguous names.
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
2. Match the original conversation and source request to the created room. If there is no room, check parsing, permissions, enrollment and the tool receipt.
3. Check the room for a post from Miss Minute addressed to both peers and **two distinct attributed replies**, one from Roy and one from Hawkeye. Membership or a queued message is insufficient.
4. Match the returned reports to those replies and to the original conversation. Confirm the result is visible in the browser or heard on the call. A saved return is separate from audible playback.

If an acknowledgment is lost, reconcile the same operation ID before retrying. Do not create another room to infer the original outcome. Avoid publishing host URLs, credentials, personal transcripts or room identifiers in the repository.

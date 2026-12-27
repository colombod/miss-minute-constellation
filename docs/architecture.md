# How Miss Minute connects to Constellation

[Start here](../README.md#how-constellation-fits) · [Operator guide](../constellation/README.md) · [Evidence](constellation-results.md)

[Installation sequence](onboarding.md#installation-sequence) · [Companion troubleshooting](companion.md#locate-a-failure)

## Start with the microphone

**Miss Minute is the agent. The badge and Companion are two ways to talk to her.** They can reach the same private identity and peers, but they open different voice sessions. A browser response can appear before the Miss Minute backend ever receives a request.

[Current test results and failure points](voice-verification.md) · [Operating instructions](observatory.md#conversations-huddles)

### Path A — Wi-Fi Live on the badge

The badge carries audio. The gateway pairs the device, meters the session and owns the decision to deliver a request. OpenAI Live hears the conversation. The gateway holds provisional speech until it has a structured proposal for the current turn. Eve supplies additional reasoning only when selected.

```mermaid
flowchart LR
  B[Badge] <-->|Wi-Fi and playback receipts| G[Gateway]
  G <-->|Audio and transcripts| L[OpenAI Live]
  G -->|Current turn and heard context| D[Responses tool selection]
  D -->|One proposed operation| V[Gateway validation]
  V -->|Reasoning| E[Hosted Eve]
  E -->|Read-only MCP| A[Live directory]
  A --> D
  O[Operator instructions and revision] -->|Opted-in private directory sync| D
  V -->|Signed job| J[Private mailbox]
  J -->|Atomic claim| W[Private worker]
  W <-->|ACP| P[Authorized agents]
  W <-->|Enrolled room| H[Conversations]
  W -->|Result by job ID| I[Outbox]
  I -->|Verified narration or later inbox| G
  S[Authorized publisher] -->|Grant and event key| G
  G -->|Auto Live offer on idle poll| B
  B -->|New duplex call with item key| G
  V -->|Owner-bound request| M[Native memory]
```

The [directory publisher](../constellation/sync.py) can include the full operator guidance and revision for [role routing](observatory.md#route-work-by-configured-responsibility). The gateway supplies that guidance, assignment purposes, templates and directed relationships before choosing a tool. Ordinary questions stay in conversation. The gateway builds a private task tool with a dynamic list of permitted roles. The decision selects one role and a task body. Server code binds the choice to a peer, verifies both directions of authority and checks pinned identity and revisions before delivery. A role choice cannot authorize an implicit message or Huddle. The worker rechecks both live organizations. The interpreter can still misunderstand a speaker, so the physical test must check which peer actually received the work.

For Talk the profile endpoint returns the verified delegate’s label without the operator instructions. A profile can identify the responsible peer but cannot enqueue this task. Talk sessions opened before an adapter update may need to be reopened.

The [model tool](../backend/lib/decision.mjs) selects conversation, reasoning, discovery, message, work, Huddle, status, memory, review or clarification. A turn uses one model decision even when Live did not request a delegation. No text directive is assembled for another language interpreter. The [gateway](../backend/lib/wrath.ts) checks the active turn, membership, directory lease and pinned bindings. A second name omitted from the proposed recipients blocks dispatch. The worker checks the authenticated envelope, local bindings and relationship permissions. A prior result can provide context for a pronoun only after confirmed playback in this call.

#### Discover peers by MCP

The stateless HTTP MCP endpoint is `/api/events`. Initialize the session, list tools and call `list_agents` with `{}`. A signed owner or profile principal gets workspace-scoped discovery. The [Eve tool](../eve/agent/tools/list_agents.ts) signs a separate short-lived discovery grant. Peer publisher credentials have only the notification and receipt interface. No caller chooses a workspace in arguments. The badge uses the same directory projection locally in the gateway.

Each row supplies the route name, full label, allowed directions and Huddle eligibility. Visibility, permission to message, participation in a room and approval to execute work are separate checks. Read the current roster before naming a peer. Changes take effect on successful directory sync. If two first names collide the current voice handles are withheld. Resolve the collision in enrollment.

#### Long work and interruptions

The V2 envelope carries an operation, pinned participants and a bounded body. The worker acknowledges a claim independently of finishing ACP. A claimed job stays pending across microphone turns and call closure. Polling cadence controls when a ready result is noticed. Elapsed time never establishes success. The current mailbox serializes work per workspace. Ask for status while busy. A second job is not queued behind the first.

The worker records the result locally before publishing it. Transient network failures trigger backed-off publication retries using the original ID. Startup reconciliation republishes saved results, never the request. A permanent refusal requires operator review. An interrupted execution without a saved answer is uncertain. Inspect receipts before taking action. A successful result enters the outbox. A matching render receipt completes delivery. An intentional interruption retires automatic speech separately. When the call ends, inbox polling can deliver it later. A Huddle readback can retry speech from the saved answer without contacting the peers again. A second verification failure keeps the result in the inbox and triggers a spoken notice if the notice verifies. The [badge](../firmware/main/call_policy.hpp) limits a Live session to three minutes. The [gateway](../backend/api/voice.ts) closes the socket after 185 seconds. The call can end sooner on inactivity. Neither limit expires the peer job. With Auto Live enabled, a late result starts a new call. With it disabled, the inbox uses speaker-only delivery. A manual MCP call waits for ACP approval, completion or cancellation. Connection failures and upstream session limits can leave the outcome unknown. The worker does not grant interactive approval. A blocked peer operation requires review in the receiving agent.

### Path B — the upstream browser experience

You click **Call Miss Minute** in Companion. Constellation Conversations owns the browser call and uses the host's OpenAI credential. The live model may speak directly. Only delegated requests enter the Miss Minute Instance. Browser voice usage is outside the badge ledger. A delegated Eve request still goes through our metered gateway.

```mermaid
flowchart TB
  Browser["Browser microphone and speaker"] <--> C["Constellation Companion"]
  C <-->|Native voice call| Live["OpenAI Live"]
  C <-->|Delegated request and result| I["Constellation Instance"]
  I <--> A["This project's Miss Minute adapter"]
  A <-->|General reasoning| E["Vercel gateway and Eve"]
  A <-->|Call-scoped MCP tools| H["Conversations Huddle"]
  H <-->|Project connector| P["Roy and Hawkeye via existing ACP sessions"]
  H -->|Targeted peer continuation| A
  H -->|Outcome tied to original request| C
```

For **“Huddle with Roy and Hawk Eye about …”**, Companion must delegate the speech and provide a call-scoped tool connection. Our adapter extracts current human speech, resolves the roster and requests a room and post. Conversations validates the original delegation and audience. The connector checks each relationship and asks each existing peer session. It locates the Conversations and Instance installations beside the worker because Instance assigns a private home directory. The adapter waits for the original worker invocation and returns attributed reports only for replies with matching saved receipts. Missing replies remain explicitly unverified. The adapter verifies targeted replies against the room before posting progress to the original conversation. The browser must still present the result. A chat bubble saying “I can't” or “I did it” proves none of those later steps.

### Who supplies what?

| Component | Maintained by | Responsibility and evidence |
| --- | --- | --- |
| [Firmware](../firmware/main/main.cpp), [gateway](../backend/lib/live.mjs), [Eve agent](../eve/agent/instructions.md) | This repository, deployed on the device and Vercel | Device audio, badge session and hosted reasoning. OpenAI supplies models. |
| [Miss Minute adapter](../constellation/agent.py) and [MCP client](../constellation/connected_tools.py) | This repository, installed on the private server | ACP means Agent Client Protocol. The adapter called `miss-minute-eve` is Python code. It can call the separate hosted Eve agent, handle native memory or invoke tools locally. |
| [Huddle routing](../constellation/huddles.py), [delivery](../scripts/huddle_delivery.py), [worker](../scripts/wrath.py) | This repository | Validate the typed requests, check permissions and receipts, route to peers and return their reports. The historical filename does not mean Wrath is the destination. |
| [Instance](https://github.com/microsoft/amplifier-constellation-instance), Observatory | Amplifier Constellation | Identity, native owner memory, relationships, configuration, permissions and session access. Observatory Talk is a text client. |
| [Conversations and Companion](https://github.com/microsoft/amplifier-constellation-conversations), [Huddles](https://github.com/microsoft/amplifier-constellation-conversations/blob/main/docs/huddles.md) | Amplifier Constellation | Browser voice, delegation, call-scoped Model Context Protocol (MCP) tools, rooms, membership, origin checks and return receipts. |
| [Vigil](https://github.com/bkrabach/amplifier-constellation-vigil) | Upstream peer runtime | Roy and Hawkeye use Vigil. Miss Minute keeps her own adapter. Peer capabilities and approvals remain with the receiving agents. |

### What can be changed independently?

- **Remove Companion voice** and browser calling stops. Direct badge calls and ordinary peer messages have independent routes. Badge Huddles still need the Conversations room service.
- **Remove the Vercel gateway** and badge Wi-Fi Live, inbox delivery and the adapter's hosted reasoning path stop. Companion can still establish its own voice call.
- **Remove Eve** and general reasoning routed to Eve fails. Huddle routing itself is implemented in Python. A Huddle test cannot establish that Eve works.
- **Remove the private worker** and ordinary badge speech can continue, while private badge memory and peer jobs lose their route.

The paired badge and Observatory can access the same native owner facts. Their histories, browser call records, Huddle transcripts and gateway spending ledger remain separate. Neither a Huddle nor an ACP reply grants background execution. Unified and Work Relay are outside these tested paths. The standalone Miss Minute product has its own deployment and is outside this assessment.

## Detailed badge and Observatory wiring

This diagram expands Path A and the text interface. See Path B above for browser voice.

```mermaid
flowchart TB
  subgraph Device["Wearable · Waveshare 1.85B"]
    Mic["Microphones and echo control"] --> Badge["Voice task and clock face"]
    Badge --> Codec["Speaker and playback receipts"]
  end
  subgraph Hosted["Vercel"]
    Voice["Gateway · /api/voice"]
    Inbox["/api/inbox and /api/events"]
    Jobs["/api/wrath and /api/tunnel"]
    Store[("Private Blob · events, jobs, transcripts, budget")]
    Eve["Separate Eve deployment"]
    Directory["/api/directory"] --> Store
    Voice --> Store
    Inbox --> Store
    Jobs --> Store
    Voice --> Inbox
    Voice --> Jobs
    Inbox -->|Signed request| Eve
  end
  subgraph Host["Private Constellation host"]
    Obs["Observatory"] -->|Inspect and ACP attach| Instance["Miss Minute Instance"]
    Instance -->|ACP over stdio| Agent["miss-minute-eve backend"]
    Instance --> Native[("Profiles, relationships and native memory")]
    Instance --> Sync["Directory publisher"]
    Agent <--> Native
    Worker <-->|Paired memory calls| Native
    Agent --> Sessions[("Principal-scoped SQLite sessions")]
    Worker["Private worker"] -->|Bound ACP sessions| Peers["Authorized peer Instances"]
  end
  Sync -->|HTTPS policy snapshot| Directory
  Badge <-->|Paired WSS| Voice
  Badge <-->|Idle poll and playback ACK| Inbox
  Agent <-->|HTTPS and scoped grant| Inbox
  Jobs <-->|Tailscale push or trusted SSH forwarder| Worker
  Peers <-->|HTTP MCP · publish and collect| Inbox
  Voice <-->|Metered audio| Model["OpenAI voice services"]
```

[Target board · SKU 34554](https://www.waveshare.com/esp32-s3-touch-lcd-1.85b.htm?sku=34554) · [Wiring and codecs](firmware.md) · [Service setup](installation.md#configure-services) · [Instance setup](../constellation/README.md#install-the-observatory-test-agent)

## Discovery and management

The [management guide](observatory.md) covers the exact controls. Each directory query reads current agent registrations locally. Discovery excludes adapters and Miss Minute’s own identity. A dedicated admin credential allows the owner to edit this Instance through Observatory. ACP remains separate.

```mermaid
flowchart LR
  Talk["Observatory Talk"] -->|ACP| MM["Miss Minute Instance"]
  MM -->|Read labels on demand| Inventory["Observatory inventory"]
  Owner["Configuration panel"] -->|Validate and apply| Settings["Instance settings"]
  Settings --> MM
  Owner --> Roles["Roles and relationships"]
  Roles --> Sync["Private directory sync"]
  Settings --> Sync
  Inventory --> Sync
  Sync -->|Scoped HTTPS update| Gateway["Gateway directory per workspace"]
  Gateway -->|Incoming policy| Inbox["MCP and badge inbox"]
  Gateway -->|Outgoing policy| Claim["Authorized handoff"]
  Roles -->|Recheck local recipient| Worker["Private worker"]
  Worker -->|Claim| Claim
```

The optional gateway connection uses outbound HTTPS from the private host. It keeps agent discovery independent of messaging permissions. Managed mode requires a fresh policy before dispatch or speech. The explicit local /agents command reads Observatory directly. Spoken requests use the metered model.

## What happens when you open Observatory

```mermaid
sequenceDiagram
    participant O as Observatory
    participant I as Constellation Instance
    participant A as Miss Minute backend
    participant G as Vercel gateway
    participant E as Eve
    O->>I: Inspect installation and verify pinned identity
    O->>I: Attach with ACP scope
    I->>A: Initialize and create or load session
    A-->>I: Replay completed turns for this principal
    O->>I: What time is twenty minutes after ten?
    I->>A: Prompt in that conversation
    A->>A: Record pending turn
    A->>G: Request reasoning turn with scoped grant
    G->>G: Check role and reserve budget
    G->>E: Signed request for text reasoning
    E-->>G: Result and usage
    G-->>A: Return answer as text
    A->>A: Persist completed exchange
    A-->>I: ACP response
    I-->>O: Show response
```

[Installation](../constellation/install.py) pins the installation ID and trust file and separates the read-only observer credential from ACP access. The [agent process](../constellation/agent.py) advertises session loading. The legacy profile grant authorizes reasoning only. The isolated test installation uses a separate principal. An ACP restart can leave an uncertain turn. Check the original session and receipt before repeating it.

## A voice turn on the badge

The [badge](../firmware/main/main.cpp) handles touch, sound and the display. During Wi-Fi Live it sends microphone audio to the [gateway](../backend/) over a paired connection. The gateway streams model audio back. The badge can mute the current reply locally while the gateway checks for speech. If the interruption is confirmed, the gateway replaces the upstream voice session and discards stale output.

The gateway tracks [playback receipts](../backend/lib/count-progress.mjs) to decide where to continue a count. A queued word may never reach the speaker. If the checkpoint is uncertain, the badge can ask which number you heard last. See [the audio path](voice-interruption.md).

## Profiles, memory and conversations

The [memory handler](../constellation/minute_memory.py) reads and writes native owner records. Observatory Talk calls it locally. The gateway selects a typed memory operation from the current utterance and forwards the signed operation over the pinned Tailscale connection. Confirmed saves require a fresh readback. A scoped voice session uses a separately verified spoken response. Eve has no profile tools.

[Pairing, conflict handling, archive semantics and physical verification](responsibilities.md)

## A request from the wearer

```mermaid
sequenceDiagram
    participant B as Badge
    participant G as Gateway
    participant F as Trusted forwarder
    participant W as Private worker
    participant A as Named agent
    B->>G: Speak a request
    G->>G: Propose one typed action using live grants and operator guidance
    alt Unresolved recipient, missing permission or changed binding
        G-->>B: Clarify or report the blocker without sending
    else Authorized and mailbox available
        G->>G: Persist one job with pinned participants
        alt Trusted SSH forwarder
            F->>G: Request queued envelope
            G-->>F: Return envelope
            F->>W: Forward over pinned SSH
        else Tagged push
            G->>W: Deliver through the private tunnel
        end
        W->>G: Claim matching job ID and digest
        G-->>W: Claim accepted
        W->>A: Message, foreground task or enrolled Huddle
        Note over B,G: Other turns can continue or the call can end
        A-->>W: Reply or approval blocker
        W->>W: Save result
        W->>G: Publish by original job ID
        alt Original call has ended and Auto Live is on
            B->>G: Idle poll
            G-->>B: Item key
            B->>G: Start full duplex Live
        end
        G-->>B: Verified readback
        B->>G: Report playback or intentional interruption
    end
```

The [managed route](../backend/lib/wrath.ts) uses a structured proposal and validates the recipient against the current microphone turn. “Tell me about an agent” is conversational. “Tell that agent to check the workstream” can use a single peer from an answer played earlier in the same call. After a group reply, name the peer explicitly. An unclear request requires a complete new instruction. A bare “yes” cannot authorize a guessed name.

The [Live session](../backend/lib/live-turn.mjs) discards superseded decisions and clears conversational references on disconnect. Queueing uses a version check. At claim, the gateway revalidates grants and pinned identities. Direct messages reuse a bound conversation. A new task starts a fresh session and needs the sender and receiver coordination grants. Its answer may report a blocker. A Huddle also needs room enrollment and saved per-peer receipts.

The [mailbox](../backend/lib/wrath.ts) distinguishes queued, claimed and finished work. The direct route uses Tailscale. The optional [SSH forwarder](../constellation/README.md#use-an-existing-tailscale-ssh-connection) collects queued jobs on a trusted host and delivers them to the same worker. The badge needs neither a tailnet identity nor an SSH key.

If the worker is down, a request can stay queued while the badge answers ordinary questions. Check **Agent status** before sending again. After pickup, cancellation cannot undo the agent’s work. A lost receipt requires checking the original session.

## A question from an agent

A publisher needs its workspace grant and current incoming permission to use [minute_speak](../backend/api/events.ts). The [gateway](../backend/lib/opening.ts) rechecks the inbox, quiet hours for incoming events and the exact item key when the first microphone batch arrives. Late results of requested work use the paired outbox independently of publisher grants.

```mermaid
sequenceDiagram
    participant S as Worker or authorized publisher
    participant G as Constellation gateway
    participant B as Badge
    participant U as Wearer
    S->>G: Save result, notice or question
    B->>G: Idle Wi-Fi poll with Auto Live enabled
    G-->>B: Pending item key, no audio
    B->>B: Wake display and show mic indicator
    B->>G: Open normal Live call with key and microphone frames
    G->>G: Revalidate item and verify narrated sections
    G-->>B: Stream update through Live
    alt Wearer speaks over update
        U->>B: Interrupt
        B->>G: Speech and playback evidence
        G->>G: Drop remaining audio without crediting a heard question
    else Complete playback
        B->>G: Speaker receipts
        G->>G: Record delivery and bind first answer for a question
    end
    U->>B: Continue talking in the same call
```

**What “reply ready” means.** The answer has been stored for the original publisher. It may still be waiting for collection. The publisher must poll using its own grant and event key. The answer is message data. It grants no tool permissions.

The [badge](../firmware/main/inbox.inc) persists **Auto Live** locally, checks for intervening touches and uses the same [duplex call](../firmware/main/duplex.inc) as a manual hold. It polls only while idle. New items arriving during unrelated calls wait until the badge polls again. Standard builds default to off. An older gateway can still return buffered audio and use the legacy question-only window. A disconnect without a speaker receipt leaves the saved item pending. The [Live handler](../backend/lib/live.mjs) treats the opening as output and never routes it as a microphone instruction.

The [gateway](../backend/api/voice.ts) accepts the question key only on the scoped live connection. Only the first mic turn inherits it. A reconnect drops the binding. The [event store](../backend/lib/events.ts) enforces one active question, a two-minute answer window, the exact sender and a 220-character limit. A different sender cannot read the answer. A failed write produces no success receipt. “Cancel” leaves the question unanswered. The explicit “Reply to Envy” and “Answer this question” commands still support a readback followed by “Confirm reply” for callers who prefer it.

## State, trust and recovery

| Boundary | What crosses it | What remains private |
| --- | --- | --- |
| Badge to gateway | Authenticated audio, playback acknowledgments, scoped event key | Wi-Fi credentials and pairing configuration stay on the device |
| Observatory to Instance | Pinned identity, observer and ACP grants | Session history stays in the installation, scoped to the principal |
| Gateway to Eve | Signed reasoning requests and metered results | The signing key stays on the services. The badge never receives provider credentials |
| Agent to event endpoint | Allowlisted sender grant, event text and event key | Only the sender can collect the answer |
| Worker to gateway | Confirmed job ID, claim digest and result | Agent sessions, host identity and SSH keys stay on the private side |

The [shared budget](costs.md) covers gateway calls. A separately synthesized acknowledgment is metered. Loss of spoken feedback does not roll back an already stored answer. Check the event status before repeating work.

## Away from home

The badge needs an internet connection to Vercel. Only the private delivery route uses Tailscale. The [away-from-home trial](constellation-results.md#m3-and-m4--travel-and-private-delegation) used SSH forwarding. On the existing Wi-Fi, a confirmed Flask request waited in the queue while the badge answered a math question. The forwarder resumed and Flask replied on the same badge boot. The isolated tagged push test could not reach its listener. Treat that route as unverified for additional recipients.

| Condition | Expected behavior |
| --- | --- |
| Badge has internet, private worker is offline | Ordinary voice and reasoning continue. Voice memory reports an unavailable result. A queued SSH job can wait for the forwarder. |
| Badge has no internet | No cloud conversation or live delivery. The gateway retains unplayed events for up to an hour. |
| Private host is offline | Observatory cannot reach that Instance. Hosted events already accepted can still reach the badge, but an offline sender cannot collect an answer. |
| Quiet hours, Settings or an active call | Unsolicited delivery waits. Quiet hours do not mute a reply the wearer requested. |
| Direct push cannot be confirmed | Check the original session. Never replay an uncertain job automatically through another transport. |

The [worker guide](constellation.md) explains tagged Tailscale push. The [SSH alternative](../constellation/README.md#use-an-existing-tailscale-ssh-connection) requires a trusted forwarder online. Verify the peer pin, SSH host key, service URLs, worker identity and account paths for your own installation. The [review evidence](constellation-results.md) identifies which route was actually tested.

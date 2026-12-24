# How Miss Minute connects to Constellation

[Start here](../README.md#how-constellation-fits) · [Operator guide](../constellation/README.md) · [Evidence](constellation-results.md)

[Installation sequence](onboarding.md#installation-sequence) · [Companion troubleshooting](companion.md#locate-a-failure)

## Start with the microphone

**Miss Minute is the agent. The badge and Companion are two ways to talk to her.** They can reach the same private identity and peers, but they open different voice sessions. A browser response can appear before the Miss Minute backend ever receives a request.

[Current test results and failure points](voice-verification.md) · [Operating instructions](observatory.md#conversations-huddles)

### Path A — the product we build here

You hold the badge. Its firmware captures sound and plays the answer. Vercel hosts two separate services for this project. The **gateway** handles the badge connection, metering, pairing, inbox and routing. **Eve** handles reasoning when invoked. A live voice turn or a peer message can bypass Eve entirely.

```mermaid
flowchart LR
  B["Physical badge"] <-->|Wi-Fi audio| G["Project gateway on Vercel"]
  G <-->|Live conversation| L["OpenAI Live"]
  G <-->|Optional reasoning| E["Project Eve deployment"]
  G <-->|Claimed peer job and reply| W["Project worker on private host"]
  W <-->|Direct message| P["Authorized peer session"]
  W <-->|Explicit Huddle| H["Constellation Conversations"]
  H <-->|Project delivery connector| P
```

For **“Tell Hawkeye, huddle about …”**, the authenticated job binds the peer and request. The worker opens a room, checks Hawkeye's posted reply and saves a matching outcome. The gateway can speak it in the same call or retain it for the inbox. This path does not open a Companion browser call or require its voice credential.

For **“Ask Roy Mustang, start a Huddle with Hawkeye about …”**, the badge sends one gateway job to Roy. Its signed body names the second participant. The worker requires both outgoing routes and both coordination grants, then posts one shared topic addressed to both peers. It checks each reply against its saved receipt and returns one attributed outcome. The gateway verifies narration against that outcome. The badge acknowledges playback and continues listening while Live remains open.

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

For **“Huddle with Roy and Hawk Eye about …”**, Companion must delegate the speech and provide a call-scoped tool connection. Our adapter extracts current human speech, resolves the roster and requests a room and post. Conversations validates the original delegation and audience. The connector checks each relationship and asks each existing peer session. It locates the Conversations and Instance installations beside the worker because Instance assigns a private home directory. The original call waits up to 90 seconds for the worker and returns attributed reports only for replies with matching saved receipts. Missing replies remain explicitly unverified. The adapter verifies targeted replies against the room before posting progress to the original conversation. The browser must still present the result. A chat bubble saying “I can't” or “I did it” proves none of those later steps.

### Who supplies what?

| Component | Maintained by | Responsibility and evidence |
| --- | --- | --- |
| [Firmware](../firmware/main/main.cpp), [gateway](../backend/lib/live.mjs), [Eve agent](../eve/agent/instructions.md) | This repository, deployed on the device and Vercel | Device audio, badge session and hosted reasoning. OpenAI supplies models. |
| [Miss Minute adapter](../constellation/agent.py) and [MCP client](../constellation/connected_tools.py) | This repository, installed on the private server | ACP means Agent Client Protocol. The adapter called `miss-minute-eve` is Python code. It can call the separate hosted Eve agent, handle native memory or invoke tools locally. |
| [Huddle routing](../constellation/huddles.py), [delivery](../scripts/huddle_delivery.py), [worker](../scripts/wrath.py) | This repository | Parse the supported requests, check permissions and receipts, route to peers and return their reports. The historical filename does not mean Wrath is the destination. |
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
  Gateway -->|Outgoing policy| Claim["Confirmed handoff"]
  Roles -->|Recheck local recipient| Worker["Private worker"]
  Worker -->|Claim| Claim
```

The optional gateway connection uses outbound HTTPS from the private host. It keeps agent discovery independent of messaging permissions. Managed mode requires a fresh policy before dispatch or speech. Local roster commands never need a model call.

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

The [memory handler](../constellation/minute_memory.py) reads and writes native owner records. Observatory Talk calls it locally. The badge sends a current utterance to the authenticated gateway, which forwards the signed request over the pinned Tailscale connection. Confirmed saves require a fresh readback. A scoped voice session uses a separately verified spoken response. Eve has no profile tools.

[Pairing, conflict handling, archive semantics and physical verification](responsibilities.md)

## A request from the wearer

```mermaid
sequenceDiagram
    participant B as Badge
    participant G as Gateway
    participant F as Trusted forwarder
    participant W as Private worker
    participant A as Named agent
    B->>G: Ask Envy to review the setup
    opt Recipient unclear
        G-->>B: Did you mean Envy?
        B->>G: Yes, or give the correct name
    end
    G->>G: Check the current outgoing permission
    G->>G: Queue one job for this workspace
    alt SSH mode verified with Wrath and Flask
        F->>G: Request next queued job
        G-->>F: Return envelope
        F->>F: Verify Tailscale peer and SSH host key
        F->>W: Send envelope over SSH on standard input
    else Tagged push mode
        G->>W: Deliver job through the private tunnel
    end
    W->>G: Claim job using ID and text digest
    G-->>W: Claim accepted
    W->>A: Send text to bound ACP session
    A-->>W: Return reply
    W->>G: Finish claimed job
    B->>G: Poll while idle
    G-->>B: Play reply
    B->>G: Acknowledge playback
```

The [managed voice route](../backend/lib/wrath.ts) queues an explicit command from a current microphone turn when the transcript names a unique permitted agent. Directory names help transcription. Similar spellings can prompt a question, but can never authorize sending. “Tell me about Envy” is conversational. “Tell Envy the test passed” is a command.

The [live session](../backend/lib/live-turn.mjs) holds an unclear request until the next turn. A “yes” applies only to a single suggested name after the question has played. A different name selects that recipient. Before queuing, the gateway checks the current permissions, the two-minute deadline and the mailbox version. A disconnected session cannot resume a choice from history. The worker checks permissions again at claim time.

The [mailbox](../backend/lib/wrath.ts) distinguishes queued, claimed and finished work. The direct route uses Tailscale. The optional [SSH forwarder](../constellation/README.md#use-an-existing-tailscale-ssh-connection) collects queued jobs on a trusted host and delivers them to the same worker. The badge needs neither a tailnet identity nor an SSH key.

If the worker is down, a request can stay queued while the badge answers ordinary questions. Check **Agent status** before sending again. After pickup, cancellation cannot undo the agent’s work. A lost receipt requires checking the original session.

## A question from an agent

Envy’s configured policy chooses when to call the [HTTP MCP endpoint](../backend/api/events.ts). Installing a pack alone does not subscribe the badge to every agent event. The call carries a signed grant for a specific publisher and workspace. A notice plays without opening a microphone. A question can start a short reply session if **Auto mic** is enabled.

```mermaid
sequenceDiagram
    participant E as Envy
    participant G as Vercel gateway
    participant B as Badge
    participant U as Wearer
    E->>G: minute_speak with question and unique event key
    G-->>E: queued
    B->>G: Poll while idle
    G-->>B: Spoken question and event key
    B-->>U: Envy asks, which color?
    B->>G: Acknowledge complete playback of this key
    alt Auto mic enabled and prompt acknowledgment
        B->>G: Open scoped voice call bound to that question
        U->>B: Orange
    else Manual reply within two minutes
        U->>B: Hold, release, say Tell Envy orange
    end
    B->>G: Microphone frames over the paired voice connection
    G->>G: Verify sender, active question and expiry, then save once
    G-->>B: OK, I passed that on to Envy
    E->>G: minute_status with original event key
    G-->>E: answered, Orange
```

**What “passed on” means.** The answer has been stored for the original publisher. It may still be waiting for collection. The publisher must poll using its own grant and event key. The answer is message data. It grants no tool permissions.

The [badge](../firmware/main/inbox.inc) checks playback, touch generation and opt-in. The [window](../firmware/main/question.h) requires acknowledgment within eight seconds. After connection setup, the badge checks that playback finished less than twelve seconds ago. An automatic call lasts up to 30 seconds. Auto mic resets on restart. A failed or delayed acknowledgment, intervening touch, or interrupted playback cannot start an automatic call.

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

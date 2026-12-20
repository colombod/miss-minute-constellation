# How Miss Minute connects to Constellation

[Start here](../README.md#how-constellation-fits) · [Operator guide](../constellation/README.md) · [Evidence](constellation-results.md)

A conversation can begin at the badge, in Observatory, or with another agent. The gateway owns the badge connection and meters use. The private worker is involved only when a confirmed request needs to reach a named agent.

[Responsibility review, Eve decision and memory reconciliation](responsibilities.md)

## What makes Miss Minute a Constellation agent

In Observatory, open **Miss Minute (test)** to start or resume a conversation. The registered identity belongs to a Constellation Instance on the private host. It presents Miss Minute’s Agent Client Protocol (ACP) backend to Observatory. The ESP32 is a second interface to that assistant. Vercel supplies the public voice and profile services. The badge can reach them from ordinary Wi-Fi without a private route home.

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
    Memory[("Private Eve profile store")]
    Voice --> Store
    Inbox --> Store
    Jobs --> Store
    Voice --> Inbox
    Voice --> Jobs
    Inbox -->|Signed request| Eve
    Eve --> Memory
  end
  subgraph Host["Private Constellation host"]
    Obs["Observatory"] -->|Inspect and ACP attach| Instance["Miss Minute Instance"]
    Instance -->|ACP over stdio| Agent["miss-minute-eve backend"]
    Instance --> Native[("Profiles, relationships and native memory")]
    Instance --> Sync["Directory publisher"]
    Sync -->|Expiring policy snapshot| Store
    Agent --> Sessions[("Principal-scoped SQLite sessions")]
    Worker["Private worker"] -->|Bound ACP sessions| Peers["Authorized peer Instances"]
  end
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
    O->>I: Remember my clock theme is silver maple
    I->>A: Prompt in that conversation
    A->>A: Record pending turn
    A->>G: Request profile turn with scoped grant
    G->>G: Check role and reserve budget
    G->>E: Signed request for paired profile
    E-->>G: Result and usage
    G-->>A: Return answer as text
    A->>A: Persist completed exchange
    A-->>I: ACP response
    I-->>O: Show response
```

[Installation](../constellation/install.py) pins the installation ID and trust file and separates the read-only observer credential from ACP access. The [agent process](../constellation/agent.py) advertises session loading. A profile grant can read and update the paired Eve memory. The isolated test installation uses a separate principal. An ACP restart can leave an uncertain turn. Check the original session and receipt before repeating it.

## A voice turn on the badge

The [badge](../firmware/main/main.cpp) handles touch, sound and the display. During Wi-Fi Live it sends microphone audio to the [gateway](../backend/) over a paired connection. The gateway streams model audio back. The badge can mute the current reply locally while the gateway checks for speech. If the interruption is confirmed, the gateway replaces the upstream voice session and discards stale output.

The gateway tracks [playback receipts](../backend/lib/count-progress.mjs) to decide where to continue a count. A queued word may never reach the speaker. If the checkpoint is uncertain, the badge can ask which number you heard last. See [the audio path](voice-interruption.md).

## Profiles, memory and conversations

Observatory is the operator interface. It attaches to a Miss Minute **Instance** using the Agent Client Protocol (ACP). The [Python agent](../constellation/agent.py) uses a scoped grant to reach the gateway. The gateway signs requests to [Eve](../eve/README.md), which maintains profile memory for the paired identity.

That cross-device recall works only with the same signed Eve principal. A test Instance with its own principal can see the same roster yet have a different Eve profile. Native Constellation Memory is a separate store. See [the reconciliation design](responsibilities.md#reconcile-existing-memories). Each ACP conversation retains its own session ID. Clearing a voice transcript leaves profile memory and agent jobs intact.

## A request from the wearer

```mermaid
sequenceDiagram
    participant B as Badge
    participant G as Gateway
    participant F as Trusted forwarder
    participant W as Private worker
    participant A as Named agent
    B->>G: Ask Envy to review the setup
    G-->>B: Read back recipient and draft
    B->>G: Confirm send
    G->>G: Queue one job for this workspace
    alt SSH mode verified with Wrath and Flask
        F->>G: Request next confirmed job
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

The [mailbox](../backend/lib/wrath.ts) separates a draft, a queued request, a claim and a finished reply. Only enabled recipients can receive work. The direct route uses Tailscale. The optional [SSH forwarder](../constellation/README.md#use-an-existing-tailscale-ssh-connection) collects confirmed jobs on a trusted host and delivers them to the same worker. The badge needs neither a tailnet identity nor an SSH key.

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
| Gateway to Eve | Signed profile requests and metered results | The signing key stays on the services. The badge never receives provider credentials |
| Agent to event endpoint | Allowlisted sender grant, event text and event key | Only the sender can collect the answer |
| Worker to gateway | Confirmed job ID, claim digest and result | Agent sessions, host identity and SSH keys stay on the private side |

The [shared budget](costs.md) covers gateway calls. A separately synthesized acknowledgment is metered. Loss of spoken feedback does not roll back an already stored answer. Check the event status before repeating work.

## Away from home

The badge needs an internet connection to Vercel. Only the private delivery route uses Tailscale. The [away-from-home trial](constellation-results.md#m3-and-m4--travel-and-private-delegation) used SSH forwarding. On the existing Wi-Fi, a confirmed Flask request waited in the queue while the badge answered a math question. The forwarder resumed and Flask replied on the same badge boot. The isolated tagged push test could not reach its listener. Treat that route as unverified for additional recipients.

| Condition | Expected behavior |
| --- | --- |
| Badge has internet, private worker is offline | Ordinary voice and hosted profile requests continue. A queued SSH job can wait for the forwarder. |
| Badge has no internet | No cloud conversation or live delivery. The gateway retains unplayed events for up to an hour. |
| Private host is offline | Observatory cannot reach that Instance. Hosted events already accepted can still reach the badge, but an offline sender cannot collect an answer. |
| Quiet hours, Settings or an active call | Unsolicited delivery waits. Quiet hours do not mute a reply the wearer requested. |
| Direct push cannot be confirmed | Check the original session. Never replay an uncertain job automatically through another transport. |

The [worker guide](constellation.md) explains tagged Tailscale push. The [SSH alternative](../constellation/README.md#use-an-existing-tailscale-ssh-connection) requires a trusted forwarder online. Verify the peer pin, SSH host key, service URLs, worker identity and account paths for your own installation. The [review evidence](constellation-results.md) identifies which route was actually tested.

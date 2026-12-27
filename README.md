# Miss Minute Constellation

Miss Minute is a voice badge for the [**Waveshare ESP32-S3-Touch-LCD-1.85B · SKU 34554**](https://www.waveshare.com/esp32-s3-touch-lcd-1.85b.htm?sku=34554). Ask a question, interrupt an answer, or send a request to a named agent. With Constellation, an authorized agent can also ask you a question through the badge.

**Development build** · [System architecture](docs/architecture.md) · [Device and service setup](docs/installation.md) · [Connect agents](constellation/README.md) · [Test results](QUALIFICATION.md)

## Start here

| I want to… | Start with |
| --- | --- |
| Use a paired badge or change Wi-Fi | [Wake, talk and reconnect](docs/installation.md#start-and-use) |
| Choose hardware or deploy on a new fleet | [Requirements and installation sequence](docs/onboarding.md) |
| Have Amplifier or another agent perform setup | [Operator instructions](AGENTS.md) |
| Configure peers, memory or tools | [Observatory](docs/observatory.md) · [Owner memory](docs/responsibilities.md#bind-one-badge-to-one-instance) |
| Start a Huddle from the badge or browser | [Badge commands](docs/observatory.md#conversations-huddles) · [Companion setup](docs/companion.md) |
| Diagnose missing replies | [Trace a browser call](docs/companion.md#locate-a-failure) · [Check badge delivery](docs/onboarding.md#acceptance) |

**Try it on a configured badge.** Tap to wake, wait for the face, hold until the bars appear and release. Say “Ask Roy Mustang, start a Huddle with Hawkeye about the capital of Spain.” Wait for both answers and ask a follow-up without touching the screen. This needs both peers enrolled and authorized.

**Find the current agents.** Ask who you can contact, or use the [read-only MCP directory](docs/architecture.md#discover-peers-by-mcp). A voice turn uses a structured model decision. Messages, fresh work and Huddles have separate permissions. You can keep talking while the worker runs. A late reply goes to the inbox. See [verification scope](docs/voice-verification.md) before qualifying a device.

## Three ways to use Miss Minute

**The product in this repository is the Constellation badge and the software that connects it to the fleet.** Companion is an additional browser interface supplied by Constellation. A browser call never exercises the badge microphone, firmware, Wi-Fi or speaker.

| Where you start | Who handles speech | What this project contributes |
| --- | --- | --- |
| Hold the physical badge | Badge firmware and the Vercel gateway use OpenAI Live | Device, voice session, pairing, private worker, inbox and speaker receipts |
| Call Miss Minute in a browser | Constellation Conversations runs Companion with its own OpenAI connection | Miss Minute’s adapter handles requests delegated by Companion and coordinates peers |
| Type in Observatory Talk | Text only | The same adapter routes memory, directory and tool requests locally and general questions to Eve |

**Why keep Vercel?** Two separate services run there. The gateway connects the wearable. Eve handles delegated reasoning. A Huddle can finish without invoking Eve. Removing the gateway would break badge Wi-Fi Live even if browser calls still worked.

[Follow the two voice paths and see who owns each part](docs/architecture.md) · [See exactly what passed on each path](docs/voice-verification.md)

The standalone product has separate deployments, credentials and storage.

<details>
<summary>Repository history and standalone release</summary>

This project was derived from [colombod/miss-minute](https://github.com/colombod/miss-minute). This repository carries the history of the closed, unmerged standalone [PR #1](https://github.com/colombod/miss-minute/pull/1) through [9f2848d](https://github.com/colombod/miss-minute/commit/9f2848d1d3a7ebde0ac66f26737c6fee8ea6220b), based on [903d3bb](https://github.com/colombod/miss-minute/commit/903d3bb25e015d8c9e49a826cd654f4ce3e00279). The [standalone 0.7.13 release](https://github.com/colombod/miss-minute/releases/tag/v0.7.13) does not include these Constellation features.

</details>

In the 0.8.0-rc8 source build, the badge sleeps after five idle minutes. Tap to wake it. Wi-Fi Live keeps [checking the inbox while idle](docs/power.md).

<p align="center">
  <img src="preview/screen.png" width="300" alt="Miss Minute listening, with a Wi-Fi indicator and cream audio bars">
  <br>
  <em>Listening · 360 × 360 screen capture from the <a href="preview/render.cpp">firmware renderer</a></em>
</p>

![Idle, listening, thinking, speaking and offline faces](preview/expressions.png)

## Find Miss Minute in Observatory

Open **Advanced controls → Agents → Miss Minute (test) → Open → Talk**. Enter `/agents` for the live roster or `/permissions` to inspect configured messaging. Use **Configuration** for instructions and the linked Instance’s **Roles & relationships** for messaging. [Configure discovery and permissions](docs/observatory.md).

## Talk to a paired agent

Say “Tell Roy to reply with ready.” Miss Minute sends a clear request directly. [Paired remote agents](docs/observatory.md#paired-remote-agents) can use their unique first name or full name. To talk after sleep, tap once to wake, wait for Wi-Fi, then hold the face until five dots appear. Release and speak. Short dark bars show sound, moving cream bars show locally detected speech, and red dots warn that processing fell behind. Check agent status before repeating a send.

## Answer another agent

> **Miss Minute** — Envy asks, “Which color should I use for the test?”<br>
> **You** — Orange.<br>
> **Miss Minute** — Reply ready for Envy.

With **Auto Live** enabled, the first answer goes to the agent that asked. Say “Cancel” to leave the question unanswered. With Auto Live off, hold and release the face and say “Reply to Envy, orange” within two minutes of playback. Listen to the draft and say “Confirm reply”. The acknowledgment means the reply is ready for Envy to collect. On managed Wi-Fi Live, a clear command like “Tell Envy the design is ready” goes straight to the queue. If asked to clarify, repeat the full request with the intended name.

[Listen to both replies and inspect Envy’s receipts](docs/direct-replies.md) · [Follow this exchange from microphone to Observatory](docs/architecture.md) · [Set up a publisher](constellation/README.md#enable-agent-initiated-speech)

## Try a conversation

Hold the clock face until the listening bars appear, release and speak. Say “Count from one to twenty, one number per second.” While the badge is talking, ask “Stop. What is two plus two?” After the answer, say “Resume counting where you left off.”

In the [wearer test](qualification/Acceptance.md), seven was the last number heard. Miss Minute answered “four” and continued from eight through twenty. The answer belongs to its own turn, so it leaves the count in place. [How interruption works](docs/voice-interruption.md)

**When she calls you.** With Auto Live on, a delayed job result or authorized server update starts a normal Live call on the next idle Wi-Fi check. The five white marks around 12 o’clock stay lit while Live is open on rc8. Speak over her to interrupt, or let her finish and keep talking. Tap while listening to end the call. “Queued” means the gateway saved your request. The worker must still claim it and obtain the agent’s reply.

## How Constellation fits

```mermaid
flowchart LR
  Badge["Wi-Fi badge"] <--> Gateway["Vercel gateway"]
  Gateway <--> Voice["OpenAI Live"]
  Gateway <--> Worker["Private worker"]
  Gateway -->|Auto Live on next poll| Badge
  Browser["Browser mic"] <--> Companion["Conversations Companion"]
  Companion <--> BrowserVoice["OpenAI Live · separate call"]
  Companion <-->|Delegation| Adapter["Miss Minute Instance adapter"]
  Talk["Observatory Talk"] <--> Adapter
  Adapter <-->|General text| Gateway
  Gateway <-->|Reasoning| Eve["Vercel Eve"]
  Adapter <--> Memory[("Owner memory")]
  Worker <--> Memory
  Adapter <-->|Scoped MCP| Rooms["Conversations Huddles"]
  Worker <--> Rooms
  Rooms <-->|Delivery connector| Peers["Enrolled peers"]
```


[Badge and browser diagrams](docs/architecture.md) · [Component ownership](docs/architecture.md#who-supplies-what) · [Test evidence](docs/voice-verification.md)

The badge talks to the metered voice gateway over Wi-Fi. Observatory connects to a Miss Minute Instance. The badge and Talk use the same Constellation owner memory. Say “Remember my clock theme is silver maple,” then ask “What is my clock theme?” in Talk. [Which system owns each kind of memory?](docs/responsibilities.md) Ordinary voice works even when the private worker is offline.

| What you want | What to do | What happens next |
| --- | --- | --- |
| Ask another agent for help | Say “Ask Envy to review the setup flow.” Clarify the name only if asked. | New work requires coordination grants and opens a fresh session. Ask “Agent status” to check the result. |
| Hear a notice | Leave the paired badge idle in Wi-Fi Live mode. | With Auto Live on, the mic opens before the notice. Speak over it or continue afterward. |
| Answer a question | Say “Tomorrow morning” during the automatic call or “Tell Flask tomorrow morning” after starting manually. | Flask can retrieve the answer to that question. A reply grants no additional tool permissions. |

Incoming speech requires an authorized publisher. Enable **Auto Live** on the right of the speaker row in Settings to let a late job result, notice or question start a full call. This choice persists across sleep and reboot. Nearby speech can reach Live during that call. Turn it off for speaker-only inbox delivery. If the listening bars do not appear, use the face control. [Controls, time limits and recovery](constellation/README.md#wearing-the-badge)

## Find your way around

- [Build and configure the services](docs/installation.md#configure-services) and [check usage](docs/costs.md). Live model calls can incur charges.
- [Follow a turn through the system](docs/architecture.md), including the [badge audio hardware](docs/firmware.md) and [counting logic](docs/paced-counting.md).
- [Install the Instance and enable agents](constellation/README.md). Check [what the review build demonstrated](docs/constellation-results.md) before relying on hands-free replies.

# Set up Miss Minute Constellation

[README](../README.md) · [Architecture](architecture.md) · [Agent instructions](../AGENTS.md) · [What passed](voice-verification.md)

**First choose the installation you own.** If you already have a paired badge, keep its issuer, gateway, workspace, memory and pending jobs together. Start with [existing installations](#existing-installations). For a new site, follow stages 1–6 in order. These instructions describe the source build. Several bindings are specific to the original installation. A clone alone cannot connect a new fleet.

## What you need

| Goal | Required | Optional or separate |
| --- | --- | --- |
| Wear an already paired badge | Waveshare **ESP32-S3-Touch-LCD-1.85B**, SKU 34554, 16 MiB flash, working microphones and speaker, power, 2.4 GHz Wi-Fi with internet | A phone for the setup QR codes. No external microphone, Volt, laptop or browser during normal direct operation |
| Build and install | That exact board, USB data cable, Mac with access to its USB serial device, Docker and the [build tools](installation.md#reproduce-the-build) | Battery for untethered use. Check the [board map](firmware.md) before substituting any parts |
| Operate the cloud services | Two distinct Vercel projects, private gateway Blob store, OpenAI provider access, a private pairing machine | The [gateway allowance](costs.md) is separate from provider billing |
| Join a fleet | Private Linux user with Python 3.11+, user systemd, uv, Observatory, Instance, Tailscale, trusted SSH access for provisioning and approved peer connections | Use the tagged worker route for native memory. A continuously running SSH forwarder is needed only if selected for jobs |
| Run a two-peer Huddle | Conversations with Huddles, three enrolled contacts, existing Roy and Hawkeye sessions and matching permissions | Browser voice is unnecessary for badge Huddles |
| Call from a browser | Conversations Companion, agent registration, provider credential on that host, browser microphone permission and audio output | No badge or firmware. Browser calls incur separate usage. A browser cannot verify badge audio |

The 1.85, 1.85C, AMOLED and knob boards use different wiring. The supplied backup utility expects a Mac USB modem port, USB ID 303a:1001 and a USB serial number matching the chip MAC. A different board or identity is a stop condition.

## Give this task to an agent

Open the intended Constellation checkout in Amplifier or another agent with authorized host access. Use the following request after filling in the site and scope. Keep credentials in their existing stores.

> Read AGENTS.md and docs/onboarding.md. My site is [new or existing]. The intended owner and host are [owner and host]. Enable [badge, Talk, browser Companion or a combination] with [approved peers and directions]. First verify the checkout, identity, service bindings and existing state. Use the documented path for this site and preserve standalone. Stay within [authorized changes and live tests]. Report each interface separately, including actual peer receipts, audio evidence, rollback references and anything still blocked.

## Installation sequence

```mermaid
flowchart TD
  S{"Already paired?"} -->|Yes| V["Inspect existing identity and grants"]
  S -->|No| I["Review site bindings and create issuer"]
  I --> E["Deploy Eve then gateway with private Blob"]
  E --> B["Back up badge, install app and pair"]
  E --> M["Register Miss Minute in Observatory"]
  M --> W["Install worker, directory sync and owner memory"]
  W --> P["Authorize peers and establish direct sessions"]
  P --> H["Enroll Conversations Huddles"]
  B --> T["Verify badge speech after wake"]
  H --> T
  H --> C["Optional browser Companion call"]
  V --> R["Run checks for the selected interface"]
  T --> R
  C --> R
```

## Existing installations

1. Identify the product, owner, Git revision, gateway and Eve project IDs, alias targets, private store, badge workspace, Observatory home, Instance ID and worker host. Compare the installed configuration with the intended site privately. A matching name alone is insufficient. Never print credentials or full configuration files.
2. On the wearer’s badge, check **Settings → Wi-Fi Live** and **Debug → Test Vercel**. For new Wi-Fi use [Phone setup](installation.md#start-and-use) and preserve the pairing. Check Agent status before retrying a request.
3. On Linux use the [read-only checks](#read-only-checks). Review active relationships and grant expiration. For a managed installation, use the management check. Both verification paths check the original test identity. Inspect any renamed endpoint before using either helper.
4. Repair only the failed layer. A new Wi-Fi network does not require flashing. A changed worker does not require reissuing the badge token. A move to another server requires reconciling the private state, pinned identity, service paths, tailnet peer and trust bindings before cutover.
5. After a change run the affected [acceptance checks](#acceptance). Preserve the previous deployment references, private configuration, service overrides and receipts until verified.

### Update an existing managed adapter

Confirm that the registered identity still matches, no turn is active and the worker has no pending delivery. Preserve the previous private state and the deployed code revision. Use the current source on Linux. For an authorized adapter update to an already managed registration, run:

```sh
python3 -B constellation/manage.py --observatory "${OBS:?set Observatory home}" --check
python3 -B constellation/manage.py --observatory "$OBS" --refresh
python3 -B constellation/manage.py --observatory "$OBS" --check
```

The [refresh helper](../constellation/manage.py) backs up the adapter and configuration. It does not deploy the gateway, recreate the paired Python environment or update the separate worker. Review any new dependencies and update the matching worker files together. For an adapter rollback, restore the exact prior files and reconcile the configuration revision. The management `--rollback` operation reverses management enrollment, a different change.

## 1. Prepare a new site

Use separate checkouts on the pairing Mac and Linux host at the same reviewed revision. Commands start at the repository root unless specified. Keep owner data outside Git. On the Mac follow [build prerequisites](installation.md#reproduce-the-build). On Linux first install [Observatory](https://github.com/microsoft/amplifier-constellation-observatory) and [Instance](https://github.com/microsoft/amplifier-constellation-instance) using their own distribution instructions. This project supplies the Miss Minute adapter and integration.

Before creating credentials, locate installation-specific defaults in tracked source:

```sh
git status --short --branch
git rev-parse HEAD
git grep -nE 'vercel[.]app|amplifier-srv-01|/home/|18443|PEER_SHA256|miss-minute-test|minute-coordination' -- backend/api backend/lib constellation scripts firmware/main eve/agent home
```

| Review these files | Match to the new installation |
| --- | --- |
| [Pairing](../scripts/pair.py), [verifier](../backend/lib/paired.ts), [device default](../firmware/main/network.cpp) | New issuer and matching gateway. Saved device settings override firmware defaults |
| [Gateway client](../backend/lib/eve.mjs), [Live](../backend/lib/live.mjs), [dispatch](../backend/lib/dispatch.ts), [memory](../backend/lib/memory.mjs), [Eve schedule](../eve/agent/schedules/dream.ts) | Gateway and Eve production origins, including server callbacks. Review preview destinations before any staging request |
| [Adapter](../constellation/agent.py), [directory sync](../constellation/sync.py), [worker](../scripts/wrath.py), [installer](../scripts/install_home.py), [tunnel](../backend/api/tunnel.go) | Gateway, Linux account, trusted SSH alias, Instance binary, stable tailnet identity hashes, tag and port. Preserve identity checks |
| [Enrollment](../constellation/enroll_huddles.py), [delivery](../scripts/huddle_delivery.py), [service files](../home/) | Contact IDs, namespace, existing sessions and directory layout. Discover eligible peers from the live roster and pinned outbound routes. Supply the [private enrollment file](companion.md) |

## 2. Provision the cloud and pairing

Follow [independent deployment](installation.md#deploy-an-independent-installation). Run issuer initialization only on a new pairing root. It writes a new public verifier into source. Keep the private key and credential files in owner-only storage. Deploy [Eve](../eve/README.md) first, then the gateway. Record both deployment IDs and check their aliases before pairing.

| Location | Settings and private material |
| --- | --- |
| Pairing Mac | `.private/relay.pem` signs credentials. `.private/badge.token` identifies the wearable workspace. Back up both privately |
| Eve and gateway | Configure `OPENAI_API_KEY` on each service and the same dedicated `MINUTE_EVE_SIGNING_KEY` for this pair |
| Gateway only | Bind its private store as `BLOB_READ_WRITE_TOKEN`. For the direct tunnel use `TS_AUTHKEY`. Enable `MINUTE_DIRECTORY=observatory` after preparing sync for every workspace. Use `MINUTE_HANDOFF_TRANSPORT=ssh` only for the [forwarder route](../constellation/README.md#use-an-existing-tailscale-ssh-connection) |
| Badge | HTTPS gateway origin and matching badge token through Phone setup. The [validator](../firmware/main/wifi_setup.hpp) accepts a single lowercase Vercel project hostname without path, port or trailing slash |
| Linux host | Separate profile and directory grants, bound memory file, worker credential, peer sessions and optional publisher secrets. Never install the pairing key here |

## 3. Install or pair the device

Follow [backup, dry run, install and recovery](installation.md#install-and-recover-the-badge-app). Keep two matching flash reads, the verified image digest and the resulting install receipt. Use the exact previous image for upgrades. If any check fails, preserve the device and resolve the mismatch first.

After boot, use **Phone setup** to enter the gateway and matching badge token privately, select Wi-Fi Live, run the silent test and restart to confirm persistence. Tap once to wake, wait for the face, then hold until the five bars appear. Release to speak. A paid call is separate from the silent check.

## 4. Register Miss Minute and enable the private worker

1. On the Mac issue the [profile grant](../constellation/README.md#install-the-observatory-test-agent). On Linux install the Instance once, verify its pinned identity and enable [managed controls](observatory.md#enable-management-on-an-existing-test-instance) for the intended owner. Use the starter persona only on an empty installation. Preserve existing profiles and relationships.
2. Follow [worker installation](constellation.md#running-the-bridge). The installer transfers the worker credential and code and restarts a user service. Its base unit uses system Python. Configure the [managed override](constellation.md#managed-service-configuration) and paired Python environment before testing. Keep peer routes disabled until policy is ready.
3. Follow [directory setup](observatory.md#connect-a-managed-gateway) to install the separate directory grant, select managed policy, publish the first snapshot and enable the timer. Confirm the actual roster and allowed directions. Set up [owner memory](responsibilities.md#bind-one-badge-to-one-instance) using the verified Instance UUID. Test a harmless preference in both directions.
4. Review [role routing and operator consent](observatory.md#route-work-by-configured-responsibility). Confirm that a synthetic request selects the configured specialist and an ordinary question selects no peer. Verify permission separately from intent.
5. For each [remote peer](observatory.md#paired-remote-agents), verify identity, workspace, outgoing voice permission and reachability. Send one authorized direct message and verify the reply. This establishes the peer session used for coordination. For unsolicited notices configure [publisher credentials](../constellation/README.md#enable-agent-initiated-speech) separately. Enable **Auto Live** only with the wearer’s consent. A late result or authorized incoming item then opens the microphone before speaking.

## 5. Add Huddles and optional browser voice

Follow [Conversations Huddles](observatory.md#conversations-huddles). Confirm peer permission in **both** directions of the request, with Miss Minute allowed to send and the selected peer allowed to receive coordination. Verify the three contacts before enrollment. The connector shares only the topic. A request to perform work has a [separate approval path](observatory.md#request-foreground-work-by-voice).

For browser voice, follow [Companion setup](companion.md). A badge Huddle needs Conversations and its scoped registrations, but no browser microphone or Companion provider key. Neither interface requires direct Work Relay access for Miss Minute.

## 6. Verify and maintain

### Read-only checks

Run as the installation owner in the Linux checkout. Set `OBS` to the verified Observatory home. Skip optional services that have not been installed.

```sh
MM="$HOME/.local/share/agent-instance/miss-minute-test"
WORKER="$HOME/.local/share/miss-minute-constellation-agent"
test -x "$MM/bin/agent-instance" && "$MM/bin/agent-instance" --home "$MM" status
systemctl --user is-active miss-minute-constellation.service miss-minute-directory.timer
systemctl --user list-timers miss-minute-directory.timer
systemctl --user show miss-minute-directory.service -p Result -p ExecMainStatus
test -x "$WORKER/.acp-venv/bin/python" && "$WORKER/.acp-venv/bin/python" -c 'import websockets'
```

For a managed endpoint, separately run `python3 -B constellation/manage.py --observatory "$OBS" --check`. Inspect the correct installation in Observatory. A successful timer invocation does not establish a usable peer session.

### Acceptance

| Check | Pass evidence |
| --- | --- |
| Badge after wake | Wi-Fi Live connects, bars react and the wearer hears a reply. A silent connectivity test alone is insufficient |
| Direct peer | An authorized request reaches the pinned peer. Its actual answer matches the returned message |
| Two-peer badge | Say “Ask Roy Mustang, start a Huddle with Hawkeye about the capital of Spain.” Match both room posts to the saved outcome. Hear both names and replies. Ask a follow-up without touching the screen. Confirm one continuous Live connection |
| Discovery | With the matching owner or profile token, initialize HTTP MCP at `/api/events`, list tools and call `list_agents` with `{}`. Compare the returned names, directions and Huddle flags against current Observatory relationships and Conversations enrollment. Test a permission removal before restoring it on a disposable installation. |
| Slow work | Start one approved foreground task. Ask for status and continue talking. Verify the original ID, no repeat prompt and delivery on completion. In a separate run end the call before completion and verify later inbox delivery. |
| Browser | Start a fresh Companion call. Match the current human request, delegation, room, both replies and actual audio. Use a different topic from the badge check |
| Memory | Save a synthetic preference on one interface and recall it on the other. Resolve conflicts in owner Memory |
| Recovery | Let Live close on idle. After a host or badge restart, recheck identity, timer, roster, memory and session bindings. Verify the saved Auto Live choice. Queue a synthetic result after Live closes. With opt-in, confirm automatic wake, interrupt it by voice and continue hands-free. With opt-out, verify speaker-only playback |

Keep [test evidence](voice-verification.md) separate by interface. Report what failed or was skipped. Track renewal of profile, directory and publisher grants (seven days by default), Instance scopes and tailnet credentials separately. Recheck the transient Instance service after a reboot. Preserve the same workspace and ledgers during recovery.

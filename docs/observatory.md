# Manage Miss Minute in Observatory

[Deployment sequence](onboarding.md) · [Managed worker](constellation.md#managed-service-configuration) · [Browser calling](companion.md)

## Find her and talk

Open the Observatory that owns your Miss Minute registration. On a private tailnet, connect to Tailscale first. Under **Advanced controls → Agents**, search for **Miss Minute (test)**, select **Open → Talk → New conversation**. Choose **Saved conversation** to resume a previous discussion. On the main canvas, a registration without a computer assignment appears under **Other agents**.

| Ask in Talk | What happens |
| --- | --- |
| `/agents` or “Which agents can you see?” | Miss Minute reads the current Observatory roster, excluding herself and non-agent adapters. Offline agents stay visible. |
| “Can you see Pride?” | Checks whether the agent is registered. This sends nothing to Pride. |
| `/permissions` | Shows configured outgoing recipients and incoming senders that match the roster. |
| “Remember my clock theme is silver maple.” | Writes an owner-private record in native Memory and verifies it before answering. |

The first three queries use the local [directory](../constellation/directory.py). Miss Minute runs the Observatory inventory command on the private host each time. She keeps these exchanges in the local conversation history and excludes them from later Eve prompts. A failed inventory read produces an unavailable message. A successful empty inventory produces a different message.

## Change settings

**Open the correct interface.** In Observatory, select Miss Minute and load **Configuration** for purpose, instructions and backend settings. For native controls, follow the agent's web link on the same registration. Connect to the host's tailnet and sign in to the Instance. A headless host can keep its management address on loopback. Its user-facing URL must be a browser-reachable Tailscale HTTPS address. Do not copy the admin credential into a browser.

| Where | What to change |
| --- | --- |
| Profiles | Edit identity, communication and working style. The native profile describes the assistant. The ACP adapter passes the first 900 UTF-8 bytes of configured instructions to ordinary Eve chat. The badge has separate voice instructions. |
| Roles & relationships | Open the **Wearable assistant** assignment and the relationship for the intended peer. Verify the pinned peer ID. Enable the relationship and the direction you want, then save. Leave goal and evidence details off for short messages. |
| Memory | Inspect native owner records, their source and candidate history. [Connect the badge to these records](responsibilities.md#bind-one-badge-to-one-instance). |
| Configuration | Change the display and quiet hours under **backend → env**, validate, apply and reload. |

Use an active owner assignment selected in the Instance’s `MINUTE_ROUTING_ASSIGNMENTS` mapping. **Allow preparing delegations** permits outgoing requests. **Allow receiving delegations** permits incoming offers for the voice assignment. A receive grant for coordination alone cannot switch on inbound badge speech. In managed mode neither `MINUTE_RECIPIENTS` nor `MINUTE_AGENTS` sets policy. An inactive entry appears in the roster. A newly registered agent appears immediately in Talk and needs its own pinned relationship for messaging.

Check `/permissions` in a new Talk session. Check **Debug** on the badge after the next synchronization and idle poll. A change to `MINUTE_ROSTER_VIEW` from `status` to `names` changes the badge from a reachable count to a total only. It also hides reachability in Talk. `MINUTE_QUIET` accepts a daily period such as `20-08 Europe/Rome`. An invalid nonempty value silences unsolicited offers.

**Visibility and permission are separate.** A new agent appears without a code change. Only a peer with an active outgoing relationship under a configured voice assignment can receive a voice request. An operational relationship alone does not grant that access. A paired remote agent with a multi-word name uses its unique first name for voice. The gateway accepts a name of up to 48 ASCII letters, digits or underscores starting with a letter. If two peers share a first name, the worker withholds the conflicting destination. Observatory keeps full labels. Use a distinct label and retire the previous sender grant before reusing a name. Removing a destination cannot undo work already claimed.

**Deployment boundary.** Roster queries and configuration work on the registered Instance itself. The messaging fields describe the desired policy. They affect the wearable only after the [managed gateway connection](#connect-a-managed-gateway) is installed. A standalone 0.7.13 badge and gateway retain their existing behavior. A saved setting is not a delivery receipt.

## Enable management on an existing test Instance

Run from the matching source checkout on the private server as the installation owner. Set `OBS` to the actual Observatory home. The [installer](../constellation/README.md#install-the-observatory-test-agent) initially registers an observer with a separate ACP connection.

```sh
OBS="$HOME/.local/share/agent-observatory/srv01-pilot"
python3 -B constellation/manage.py --observatory "$OBS" --upgrade
python3 -B constellation/manage.py --observatory "$OBS" --check
```

For an already managed Instance use [refresh](onboarding.md#update-an-existing-managed-adapter) instead of repeating the upgrade.

The [upgrade](../constellation/manage.py) verifies the registration, local service URL, trust file, installation ID and ACP binding. It saves the previous backend and configuration under the private Instance home, then updates the existing endpoint with its expected revision. It uses a separate **30-day admin credential** for this one Instance. That credential also permits backend and lifecycle changes. Only enable management for a trusted Observatory owner. Store the credential in Observatory, never in the badge, Vercel, chat, source or backend environment.

If **Configuration** says “This connection can observe,” the registration still has read-only management access. ACP remains separate. For roster lookup alone use `--discover` on an older install. New installs include discovery. Use `--refresh` to update an already managed backend and fill missing settings while retaining current values. A new managed installation has no messaging permissions by default. On an empty Instance only, run `python3 -B constellation/persona.py --observatory "$OBS"` to install the starter profiles, role and inactive relationships. To preserve one existing outgoing peer during the initial transition, append `--outgoing-peer-id` followed by its verified Instance UUID. The installer refuses existing profiles or roles. It removes the legacy lists after native readback. For a populated installation, use the native controls. Review these before connecting a gateway. Check the original ACP and observer expiry separately from the admin expiry.

To revert the management upgrade use `--rollback`. First restore any later owner edits to the backed-up settings with the upgrade defaults. Rollback refuses to overwrite a different manager or unexpected configuration changes. It restores the original observer reference and saved backend. Detaching an admin credential leaves it valid until expiry or revocation. Retire unused credentials separately. Use `--revert_discovery` only for an earlier discovery-only installation.

## Connect a managed gateway

This publishes peer labels, scoped role summaries, authorized directions, quiet period, optional aggregate reachability and a timestamp to the paired gateway. With the owner’s opt-in it also publishes operator guidance. It does not publish registration addresses, per-agent health reports, credentials or conversations.

1. Use a matched gateway and worker build. Check the [service bindings](installation.md#deploy-an-independent-installation), including the gateway host in [sync.py](../constellation/sync.py). Set `MINUTE_DIRECTORY=observatory` on the intended gateway deployment. This opts **all workspaces on that deployment** into managed policy. Use an isolated deployment first. Each workspace needs its own sync.
2. On the pairing machine, issue a separate grant with `.private/tools/bin/python constellation/issue.py directory .private/badge.token .private/directory.token --days 7`. Transfer only that grant securely to the Instance owner as `$MM/secrets/directory.token` with mode 0600. Set `MM="$HOME/.local/share/agent-instance/miss-minute-test"`. Never reuse the admin, wearable or profile credential for sync.
3. Set `MINUTE_MANAGED_INSTANCE` to the absolute path of that same Instance in the private worker's service environment or SSH receiver environment. The worker must use the matching workspace. Use a matching local installation under the lowercase label or a [paired remote agent](#paired-remote-agents). The installation ID must match both the Observatory pin and inspection. The worker checks the title during ACP negotiation. Each agent and workspace has a separate session binding.
4. Run `python3 -B "$MM/bin/sync.py" --home "$MM"`. After confirming the response, install the [service](../home/miss-minute-directory.service) and [timer](../home/miss-minute-directory.timer) under `~/.config/systemd/user/`. Run `systemctl --user daemon-reload` and `systemctl --user enable --now miss-minute-directory.timer`. Check the service log and renew the separate directory grant before expiry. Keep both host clocks synchronized.
5. For incoming speech, configure the [publisher grant and tools](../constellation/README.md#enable-agent-initiated-speech) on each chosen agent. For outgoing work, verify the [private delivery route](../constellation/README.md#enable-outbound-private-agents). Test a non-sensitive question and inspect the sender's receipt before using real information.

The inventory reader uses the local CLI on loopback. When Observatory binds a private address and has a public HTTPS URL, the reader checks the system trust chain, hostname, configured listener IP and the installed leaf certificate before using the local control credential for a single GET of the endpoint list. The credential stays on the host. Keep the configured certificate file current after renewal. A redirect or identity mismatch stops publication. This path covers inventory reads. Administrative commands still use the Observatory CLI.

### Route work by configured responsibility

In the Miss Minute Instance, set `config.backend.env.MINUTE_ROUTING_ASSIGNMENTS` to a JSON string containing two disjoint arrays of real active owner assignment IDs. For example, if the site's assignments are called `wearable` and `coordination`, use:

```json
{"voice":["wearable"],"tasks":["coordination"]}
```

Read the latest config and organization revisions first. Use the Instance’s validation and revision-checked update controls. Preserve all other settings. Map each new assignment ID once. Edit the assignment’s purpose, domain, template or relationships in Constellation for subsequent changes. Remove an assignment from the mapping to stop using it on the badge. Voice and task scopes remain distinct. A missing mapping authorizes no sends.

The directory service needs `directory.py`, `sync.py` and a copy of `scripts/paired_acp.py` alongside its existing peer helpers. The private worker needs the same directory and ACP code. The publisher joins pinned relationships with current receiving assignments. It shares their names, domains and purposes with the decision service. Peer credentials and peer private instructions remain on the private side. `list_agents` exposes task availability and role names. The full owner configuration is never an MCP response.

Use Miss Minute’s persistent instructions for preferences that are more specific than the receiving role, such as who owns a particular data source. The role tool exposes only currently eligible task destinations. A read-only check does not authorize a post. A peer that cannot verify its receiving assignment stays unavailable for work even when ordinary messages are possible.

With the owner’s consent, run `systemctl --user edit miss-minute-directory.service` and add the following override.

```ini
[Service]
Environment=MINUTE_ROUTING_INSTRUCTIONS=1
```

Run `systemctl --user start miss-minute-directory.service`. This sends the **full operator instructions** and revision to the paired gateway for OpenAI turn selection. Keep credentials out of instructions. Backend environment values, tool secrets and the rest of the instance config stay private. Remove the override and start the service again to withdraw guidance from new decisions.

Use a fresh Talk session with a synthetic request to verify the assigned delegate. Talk must name the correct specialist and say nothing was sent. For a physical badge test use an approved, harmless task. Verify a single private claim, result, speaker receipt and a spoken follow-up. Real workstream checks can read private data. A check never authorizes posting.

The timer submits a fresh snapshot about every minute. A missing or 150-second-old snapshot disables incoming offers and new handoffs, including Wrath. It never silently reverts to the standalone list. Ordinary voice and the local Observatory roster are independent. If the private host is down, allow the lease to expire. Recheck the existing job before sending anything again.

## Paired remote agents

On the badge say “Tell Roy to reply with ready.” You can also use “Tell Roy Mustang to reply with ready.” The gateway queues the request for Roy. The model receives current full labels and route names. The worker validates each pinned recipient. Use one recipient per direct message. For two peers, use the explicit Huddle command below. “Queued” means the gateway accepted the job. A reply verifies completion.

For a Wi-Fi Live request, wait in the same call after the queue receipt. Miss Minute checks for that request’s reply and reads it aloud when ready. Speak again when the five bars return. If you end the call or the badge cannot confirm playback, the inbox can deliver the reply later. With **Auto Live** on, a later result starts a fresh Live call before the first word. Interrupt by speaking or follow up hands-free. With Auto Live off the inbox is speaker-only. The normal idle and call time limits still apply.

Pair the remote Instance with Observatory through Constellation Computer. Check the inspected identity, enabled status and remote workspace. In Miss Minute's **Roles & relationships**, create an active send-only relationship for that instance ID under **Wearable assistant**. Keep receive and detail sharing off unless separately required. The worker uses the pairing's private certificate and credential, verifies the live identity, then opens ACP over secure WebSocket. It ignores executable names from the roster. A handshake timeout gets one retry before starting a session. A submitted prompt is never retried.

From the source checkout on the private worker host, install the optional transport alongside the existing managed service. Keep the existing environment override for the managed Instance.

```sh
umask 077
worker="$HOME/.local/share/miss-minute-constellation-agent"
instance="$HOME/.local/share/agent-instance/miss-minute-test"
overrides="$HOME/.config/systemd/user/miss-minute-constellation.service.d"
mkdir -p "$worker/constellation" "$overrides"
test -x "$worker/.acp-venv/bin/python" || uv venv --python /usr/bin/python3 "$worker/.acp-venv"
uv pip install --python "$worker/.acp-venv/bin/python" -r scripts/requirements-paired.txt
install -m 600 scripts/wrath.py scripts/paired_acp.py "$worker/scripts/"
install -m 600 constellation/directory.py constellation/peers.py constellation/enroll_huddles.py "$worker/constellation/"
install -m 600 constellation/directory.py constellation/peers.py constellation/enroll_huddles.py "$instance/bin/"
install -m 600 home/paired-agent.conf "$overrides/"
systemctl --user daemon-reload
systemctl --user restart miss-minute-constellation.service
# Once the directory grant and timer units are installed
systemctl --user start miss-minute-directory.service
```

Check the directory service log and compare the number of recipients with the expected outgoing permissions. The reachable count alone only reports the last inspection. The remote computer must be awake and reachable to answer.

## Verification

Run `sh qualification/constellation/reproduce.sh` to exercise the actual Linux Instance and Observatory in an isolated container. The [test](../qualification/constellation/roster.py) changes the inventory after installation, checks Talk, excludes an adapter, applies a display change and verifies the new output. It uses disposable accounts and no external network. The [gateway tests](../backend/test/directory.test.mjs) check scope, expiration and permission removal before confirmation or claim. The [HTTP tests](../backend/test/constellation-transport.test.mjs) check sender authorization, quiet hours, playback and acknowledgment. These local tests do not establish a deployed gateway connection.

## Physical verification on December 20, 2026

On the target 1.85B, application **0.8.0-rc2** matched the flashed bytes. The protected flash ranges matched their preflight digests. The saved Wi-Fi connection and silent gateway check passed. The [USB roster report](../firmware/main/main.cpp) then recorded these three readings on one boot. Times are UTC.

| Configuration revision | Display | Snapshot time | Badge read | Badge text | Outgoing | Incoming |
| --- | --- | --- | --- | --- | ---: | ---: |
| 9 | `status` | 10:55:15 | 10:55:55 | 12/12 agents reachable | 1 | 0 |
| 10 | `names` | 10:56:20 | 10:56:41 | 12 agents | 1 | 0 |
| 11 | `status` | 10:56:49 | 10:57:27 | 12/12 agents reachable | 1 | 0 |

The operator changed only the display setting using the same authenticated configuration operations as Observatory. The production gateway returned the matching counts, and the original display was restored. The signed-in browser loaded and validated revision 11. The linked Instance showed the private assignment and directional relationships. This check did not start a voice conversation, send a job, enable incoming messages, or prove shared personal memory.

Firmware SHA-256 `a76ddcf9af69bd0c451b883169a60dda4062a685ad3541903cfa044afc0cdafc`. Machine names, session identifiers and credentials are omitted.

## Connected tools in Talk

The Eve adapter advertises HTTP MCP. Configure **HTTP MCP connections** in Instance
advanced settings and grant the connecting ACP client `acp` and the appropriate
`tools:use` scope. Reconnect after edits. Use the installed workspace. The adapter
matches the connection name, URL and header names to the local configuration.
Use HTTPS or loopback HTTP. Client-only endpoints cannot be called.

- `/tools` lists connections available to this session.
- `/tools reports` lists the first page of tool names on the reports connection.
- `/call reports summary {"week":4}` requests one call through ACP permission policy.

Instance automatic approval can decide without prompting. With Ask, use a client
that displays permission requests. Denial or cancellation before approval prevents the call. A transport
failure after approval can leave the outcome unknown. Do not blindly retry.
Tool commands and results are recorded locally like other Talk turns. They are
excluded from Eve context. Avoid secrets in arguments and results. HTTP credentials
come from Instance. No MCP credential goes to the wearable.

For an existing managed installation, [refresh the matching adapter files](onboarding.md#update-an-existing-managed-adapter), including `huddles.py`. Install the SDK using the backend interpreter, for example
`uv pip install --python /usr/bin/python3 --target "$MM/bin/mcp-deps" -r constellation/requirements-mcp.txt`.
Reconnect the ACP client. No voice gateway redeploy is needed.

## Request foreground work by voice

For example, ask “Can Hawkeye plan a morning agenda and report the finish time?” No command prefix is required.
The worker verifies the active voice and task send relationships and the peer’s active owner receive relationship. A task is bound to the sender’s configuration revision and both organization revisions. A change before delivery blocks the old request. Huddles also require enrollment. Remote pairing requires organization read access.

A separately approved ACP credential is optional. If used, keep `.private/private-task-bindings.json` on the worker, mode 0600, as a JSON array of objects containing the verified `pin`, exact `url` and `credential` basename ending in `.acp`. Preserve the existing credential file and its private permissions. Only a private foreground task can select that credential. Messages and shared rooms keep their original pairing.

A task gets a fresh ACP session. The request asks for a finished analysis or draft.
The receiving agent's own tools, credentials and approvals apply. The worker grants
no permissions. If an interactive request reaches it, it cancels that request and
reports the blocker. An instruction to avoid external changes is not a sandbox.
Review standing automatic approvals before authorizing a recipient. Physical
access to an unlocked paired badge permits requests.

For a single peer, the worker requests a concise plain-text answer. Live verifies and plays it in sections. The gateway accepts 1,200 UTF-16 units per result. The worker reserves space for a spoken notice if an answer exceeds that limit. The inbox can open a new Live call for a result that arrives after disconnect. A playback interruption stops narration and leaves the result available through agent status.

This is foreground ACP work. It does not queue scheduler jobs, create native work
records, or enable direct Work Relay access. The response is the peer's report,
not independent verification of external effects. Check the peer before retrying
a timed-out request. Ordinary messages retain their existing conversation session.

## Conversations Huddles

The paired Constellation installation uses [Conversations Huddles](https://github.com/microsoft/amplifier-constellation-conversations/blob/main/docs/huddles.md).
The existing badge directory and the Huddle roster have different scopes.
Use the current installation IDs, labels, namespace and owner from Conversations.
The examples below assume these particular peers have already been enrolled.
Their names and IDs are not defaults. Check the signed directory after syncing.

- In a Companion call, say “List Huddle peers” or “Huddle with Roy and Hawkeye
  about how to check speaker quality.” Only the topic is shared. The adapter
  uses the current call's HTTP MCP descriptor and exact human delegation.
  It accepts the five Companion Huddle tools on the enrolled HTTPS host.
  Room membership does not authorize work. A saved post does not prove delivery.
- On Wi-Fi Live, say “Tell Hawkeye, huddle about a short microphone check.”
  For both peers, say “Ask Roy Mustang, start a Huddle with Hawkeye about the capital of Spain.”
  The signed job carries both identities and the discussion topic separately.
  The worker checks both voice routes and coordination permissions before opening
  one room. Each peer receives just the shared topic. Both replies must be saved
  before the worker returns an attributed summary within the 1,200-unit gateway limit.
  The signed, claimed gateway dispatch provides
  the external source. The holder is identified by possession of the paired
  badge. The worker verifies the peer receipt and the room's returned outcome
  before handing the answer back to the normal Live and inbox path.
- Meeting an existing Huddle invitation does not create an ACP session.
  The connector requires an existing peer session and current voice and
  coordination grants. Replies are conversational, with no new tool grants.
  A stopped room prevents further posts. An uncertain request remains pending
  in the private worker receipt ledger. Inspect the room before retrying.

Install the HTTP MCP dependencies above. Update the agent and worker together,
including `constellation/huddles.py` in the Instance bin directory,
`constellation/peers.py` and `constellation/enroll_huddles.py` in both the worker constellation and Instance bin directories and
`scripts/huddle_delivery.py` in the worker scripts directory. The worker needs
its existing paired ACP environment. Prepare the [private site JSON](companion.md) from registered Conversations contacts before enrollment. Run `python3 constellation/enroll_huddles.py
"$HOME/.local/share/agent-conversations" "$MM" "$SITE_JSON"` on the host with the correct
contact bindings. It checks existing registrations and keeps scoped credentials
in the host's private secrets directory. Never copy tokens into prompts.
For browser calls, the Conversations owner enables the [host-wide Companion switch](companion.md#enable-browser-calling).
No external commands are necessary. Start a fresh call to acquire a scoped
descriptor. Normal Eve conversations continue without one.

To disable, stop the affected rooms, disable the installation bindings using
the Conversations admin API and restore the previous adapter and worker files.
Restore the original host switch only if no other deployment depends on it.
Preserve the credential and receipt directories for reconciliation.

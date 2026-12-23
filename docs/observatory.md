# Manage Miss Minute in Observatory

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

The assignment ID is `minute-voice`. It must be active with owner audience. **Allow preparing delegations** permits outgoing requests. **Allow receiving delegations** permits incoming offers. Each relationship must include that assignment. Disable the relationship to stop both. In managed mode neither `MINUTE_RECIPIENTS` nor `MINUTE_AGENTS` sets policy. An inactive entry appears in the roster. A newly registered agent appears immediately in Talk and needs its own pinned relationship for messaging.

Check `/permissions` in a new Talk session. Check **Debug** on the badge after the next synchronization and idle poll. A change to `MINUTE_ROSTER_VIEW` from `status` to `names` changes the badge from a reachable count to a total only. It also hides reachability in Talk. `MINUTE_QUIET` accepts a daily period such as `20-08 Europe/Rome`. An invalid nonempty value silences unsolicited offers.

**Visibility and permission are separate.** A new agent appears without a code change. Only selected, unique, case-matched labels are eligible for messaging. The current speech grammar supports one-word names of up to 48 ASCII letters, digits or underscores starting with a letter. Names with spaces remain visible. Use a distinct label and retire the previous sender grant before reusing a name. Removing a destination cannot undo work already claimed.

**Deployment boundary.** Roster queries and configuration work on the registered Instance itself. The messaging fields describe the desired policy. They affect the wearable only after the [managed gateway connection](#connect-a-managed-gateway) is installed. A standalone 0.7.13 badge and gateway retain their existing behavior. A saved setting is not a delivery receipt.

## Enable management on an existing test Instance

Run from the matching source checkout on the private server as the installation owner. Set `OBS` to the actual Observatory home. The [installer](../constellation/README.md#install-the-observatory-test-agent) initially registers an observer with a separate ACP connection.

```sh
OBS="$HOME/.local/share/agent-observatory/srv01-pilot"
python3 -B constellation/manage.py --observatory "$OBS" --upgrade
python3 -B constellation/manage.py --observatory "$OBS" --check
```

The [upgrade](../constellation/manage.py) verifies the registration, local service URL, trust file, installation ID and ACP binding. It saves the previous backend and configuration under the private Instance home, then updates the existing endpoint with its expected revision. It uses a separate **30-day admin credential** for this one Instance. That credential also permits backend and lifecycle changes. Only enable management for a trusted Observatory owner. Store the credential in Observatory, never in the badge, Vercel, chat, source or backend environment.

If **Configuration** says “This connection can observe,” the registration still has read-only management access. ACP remains separate. For roster lookup alone use `--discover` on an older install. New installs include discovery. Use `--refresh` to update an already managed backend and fill missing settings while retaining current values. A new managed installation has no messaging permissions by default. On an empty Instance only, run `python3 -B constellation/persona.py --observatory "$OBS"` to install the starter profiles, role and inactive relationships. To preserve one existing outgoing peer during the initial transition, append `--outgoing-peer-id` followed by its verified Instance UUID. The installer refuses existing profiles or roles. It removes the legacy lists after native readback. For a populated installation, use the native controls. Review these before connecting a gateway. Check the original ACP and observer expiry separately from the admin expiry.

To revert the management upgrade use `--rollback`. First restore any later owner edits to the backed-up settings with the upgrade defaults. Rollback refuses to overwrite a different manager or unexpected configuration changes. It restores the original observer reference and saved backend. Detaching an admin credential leaves it valid until expiry or revocation. Retire unused credentials separately. Use `--revert_discovery` only for an earlier discovery-only installation.

## Connect a managed gateway

This is a separate operator action. It publishes the peer labels, selected names, quiet period, optional aggregate reachability and timestamp to the paired gateway. It does not publish registration addresses, per-agent health reports, credentials or conversations.

1. Use a matched gateway and worker build. Check the [service bindings](installation.md#deploy-an-independent-installation), including the gateway host in [sync.py](../constellation/sync.py). Set `MINUTE_DIRECTORY=observatory` on the intended gateway deployment. This opts **all workspaces on that deployment** into managed policy. Use an isolated deployment first. Each workspace needs its own sync.
2. On the pairing machine, issue a separate grant with `.private/tools/bin/python constellation/issue.py directory .private/badge.token .private/directory.token --days 7`. Transfer only that grant securely to the Instance owner as `$MM/secrets/directory.token` with mode 0600. Set `MM="$HOME/.local/share/agent-instance/miss-minute-test"`. Never reuse the admin, wearable or profile credential for sync.
3. Set `MINUTE_MANAGED_INSTANCE` to the absolute path of that same Instance in the private worker's service environment or SSH receiver environment. The worker must use the matching workspace. For outgoing work, a peer must have a matching local installation under the lowercase label and its installation ID must match both the Observatory pin and inspection. The worker checks the local title during ACP negotiation. Each agent and workspace has a separate session binding.
4. Run `python3 -B "$MM/bin/sync.py" --home "$MM"`. After confirming the response, install the [service](../home/miss-minute-directory.service) and [timer](../home/miss-minute-directory.timer) under `~/.config/systemd/user/`. Run `systemctl --user daemon-reload` and `systemctl --user enable --now miss-minute-directory.timer`. Check the service log and renew the separate directory grant before expiry. Keep both host clocks synchronized.
5. For incoming speech, configure the [publisher grant and tools](../constellation/README.md#enable-agent-initiated-speech) on each chosen agent. For outgoing work, verify the [private delivery route](../constellation/README.md#enable-outbound-private-agents). Test a non-sensitive question and inspect the sender's receipt before using real information.

The inventory reader uses the local CLI on loopback. When Observatory binds a private address and has a public HTTPS URL, the reader checks the system trust chain, hostname, configured listener IP and the installed leaf certificate before using the local control credential for a single GET of the endpoint list. The credential stays on the host. Keep the configured certificate file current after renewal. A redirect or identity mismatch stops publication. This path covers inventory reads. Administrative commands still use the Observatory CLI.

The timer submits a fresh snapshot about every minute. A missing or 150-second-old snapshot disables incoming offers and new handoffs, including Wrath. It never silently reverts to the standalone list. Ordinary voice and the local Observatory roster are independent. If the private host is down, allow the lease to expire. Recheck the existing job before sending anything again.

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

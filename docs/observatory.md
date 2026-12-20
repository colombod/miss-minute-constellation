# Manage Miss Minute in Observatory

## Find her and talk

Open the Observatory that owns your Miss Minute registration. On a private tailnet, connect to Tailscale first. Under **Advanced controls → Agents**, search for **Miss Minute (test)**, select **Open → Talk → New conversation**. Choose **Saved conversation** to resume a previous discussion. On the main canvas, a registration without a computer assignment appears under **Other agents**.

| Ask in Talk | What happens |
| --- | --- |
| `/agents` or “Which agents can you see?” | Miss Minute reads the current Observatory roster, excluding herself and non-agent adapters. Offline agents stay visible. |
| “Can you see Pride?” | Checks whether the agent is registered. This sends nothing to Pride. |
| `/permissions` | Shows configured outgoing recipients and incoming senders that match the roster. |
| “Remember my clock theme is silver maple.” | Starts a metered Eve profile request. An isolated test profile is separate from the badge. |

The first three queries use the local [directory](../constellation/directory.py). Miss Minute runs the Observatory inventory command on the private host each time. She keeps these exchanges in the local conversation history and excludes them from later Eve prompts. A failed inventory read produces an unavailable message. A successful empty inventory produces a different message.

## Change settings

Select **Configuration → Load configuration**. In the existing JSON, edit only the relevant values under **backend → env**. Keep the rest of the configuration. Choose **Validate**, **Apply configuration**, then reload to verify the saved values. Open a new Talk session and check `/agents` and `/permissions`.

Example settings for an installation that already sends to Wrath and has no incoming publishers

```json
{
  "MINUTE_ROSTER_VIEW": "status",
  "MINUTE_RECIPIENTS": "Wrath",
  "MINUTE_AGENTS": "",
  "MINUTE_QUIET": ""
}
```

| Field | Effect |
| --- | --- |
| `MINUTE_ROSTER_VIEW` | `names` lists peers. `status` adds the last inspection result. A reachable management endpoint does not guarantee an agent can take work. |
| `MINUTE_RECIPIENTS` | Comma-separated destinations for confirmed handoffs, for example `Wrath,Pride`. An empty value disables new handoffs in managed mode. |
| `MINUTE_AGENTS` | Comma-separated senders of notices and questions. Empty disables incoming speech. The sender also needs its own expiring credential and HTTP MCP connection. |
| `MINUTE_QUIET` | Optional daily quiet period for unsolicited speech, for example `20-08 Europe/Rome`. An invalid nonempty value silences unsolicited offers. |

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

If **Configuration** says “This connection can observe,” the registration still has read-only management access. ACP remains separate. For roster lookup alone use `--discover` on an older install. New installs include discovery. Use `--refresh` to update an already managed backend and fill missing settings while retaining current values. Initial managed defaults select Wrath, no incoming publishers and no quiet period. Review these before connecting a gateway. Check the original ACP and observer expiry separately from the admin expiry.

To revert the management upgrade use `--rollback`. First restore any later owner edits to the backed-up settings with the upgrade defaults. Rollback refuses to overwrite a different manager or unexpected configuration changes. It restores the original observer reference and saved backend. Detaching an admin credential leaves it valid until expiry or revocation. Retire unused credentials separately. Use `--revert_discovery` only for an earlier discovery-only installation.

## Connect a managed gateway

This is a separate operator action. It publishes the peer labels, selected names, quiet period and timestamp to the paired gateway. It does not publish registration addresses, health reports, credentials or conversations.

1. Use a matched gateway and worker build. Check the [service bindings](installation.md#deploy-an-independent-installation), including the gateway host in [sync.py](../constellation/sync.py). Set `MINUTE_DIRECTORY=observatory` on the intended gateway deployment. This opts **all workspaces on that deployment** into managed policy. Use an isolated deployment first. Each workspace needs its own sync.
2. On the pairing machine, issue a separate grant with `.private/tools/bin/python constellation/issue.py directory .private/badge.token .private/directory.token --days 7`. Transfer only that grant securely to the Instance owner as `$MM/secrets/directory.token` with mode 0600. Set `MM="$HOME/.local/share/agent-instance/miss-minute-test"`. Never reuse the admin, wearable or profile credential for sync.
3. Set `MINUTE_MANAGED_INSTANCE` to the absolute path of that same Instance in the private worker's service environment or SSH receiver environment. The worker must use the matching workspace. For outgoing work, a peer must have a matching local installation under the lowercase label and its installation ID must match both the Observatory pin and inspection. The worker checks the local title during ACP negotiation. Each agent and workspace has a separate session binding.
4. Run `python3 -B "$MM/bin/sync.py" --home "$MM"`. After confirming the response, install the [service](../home/miss-minute-directory.service) and [timer](../home/miss-minute-directory.timer) under `~/.config/systemd/user/`. Run `systemctl --user daemon-reload` and `systemctl --user enable --now miss-minute-directory.timer`. Check the service log and renew the separate directory grant before expiry. Keep both host clocks synchronized.
5. For incoming speech, configure the [publisher grant and tools](../constellation/README.md#enable-agent-initiated-speech) on each chosen agent. For outgoing work, verify the [private delivery route](../constellation/README.md#enable-outbound-private-agents). Test a non-sensitive question and inspect the sender's receipt before using real information.

The timer submits a fresh snapshot about every minute. A missing or 150-second-old snapshot disables incoming offers and new handoffs, including Wrath. It never silently reverts to the standalone list. Ordinary voice and the local Observatory roster are independent. If the private host is down, allow the lease to expire. Recheck the existing job before sending anything again.

## Verification

Run `sh qualification/constellation/reproduce.sh` to exercise the actual Linux Instance and Observatory in an isolated container. The [test](../qualification/constellation/roster.py) changes the inventory after installation, checks Talk, excludes an adapter, applies a display change and verifies the new output. It uses disposable accounts and no external network. The [gateway tests](../backend/test/directory.test.mjs) check scope, expiration and permission removal before confirmation or claim. The [HTTP tests](../backend/test/constellation-transport.test.mjs) check sender authorization, quiet hours, playback and acknowledgment. These local tests do not establish a deployed gateway connection.

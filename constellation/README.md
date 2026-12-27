# Miss Minute in Constellation

**Constellation development build.** The wearable talks to Vercel over ordinary Wi-Fi. An installed Constellation Instance exposes Miss Minute in Observatory. Both use the same native owner memory after the [memory binding](../docs/responsibilities.md#bind-one-badge-to-one-instance). Private agent work goes through the home worker. Ordinary Wi-Fi Live conversation can continue while the worker is offline. Native memory and peer delivery depend on it.

[Start a new installation](../docs/onboarding.md) · [Companion](../docs/companion.md) · [Agent runbook](../AGENTS.md)

[What was tested](../docs/constellation-results.md) · [Private worker](../docs/constellation.md) · [Build and setup](../docs/installation.md)

[See how a request moves through the system](../docs/architecture.md)

## Manage through Observatory

[Open Talk, see every registered peer and edit permissions](../docs/observatory.md). Discovery reads the live local inventory. Use native **Roles & relationships** for managed permissions. The legacy environment lists below belong to earlier unmanaged Constellation installations. Standalone has no private worker. See [component ownership and memory](../docs/responsibilities.md).

## Wearing the badge

Swipe to Settings and select **Wi-Fi Live**. Leave the badge on its clock face. You can use any saved 2.4 GHz network with Internet access. The phone and badge need no tailnet credential. A notice plays when the badge next polls while idle, usually within 45 seconds plus synthesis. With **Auto Live** enabled, a notice, question or delayed task result opens the regular Live call before the first word. A busy call, Settings, loss of Wi-Fi or configured quiet hours can delay playback.

For “Envy asks, which color?”, say **Orange** when the listening bars appear. Miss Minute saves the first answer for Envy and says “Reply ready for Envy.” No confirmation is needed. The sender retrieves it using the original event key. This message does not grant tool permissions.

**Auto Live** defaults to off in standard builds. Toggle the right half of the speaker row. The choice survives sleep and restart. During an automatic call the five white marks around 12 o’clock stay visible on rc8 while Miss Minute speaks. Talk over the update to interrupt, or keep talking after it finishes. Only a fully played and acknowledged question can bind your first answer to its sender. Nearby speech can be captured, so turn Auto Live off for speaker-only delivery in public. If a connection fails, the update can play again. Interrupting a Live readback intentionally stops its automatic delivery.

**Manual reply.** Hold and release the face and say **Reply to Envy, orange** within two minutes of acknowledged playback. The name must match the sender. Wait for the complete readback, then say **Confirm reply** or **Cancel reply**. The [gateway](../docs/architecture.md) meters speech and checks playback. If a delivery receipt is missing, check the original event before retrying.

**New messages on managed Wi-Fi Live.** Say “Tell Envy the setup is ready” or “Ask Envy to review the setup flow.” When the name matches one authorized agent, Miss Minute queues the request immediately. “Queued for Envy” means the gateway accepted the request. Ask **Agent status** for the result.

If a name is unclear, repeat the whole request with the full name. A bare “yes” does not select a recipient. A blocked recipient stays blocked. Only one handoff runs per workspace. Cancellation after pickup cannot stop work. A lost receipt leaves the outcome uncertain. Check the original session before submitting again.

## Install the Observatory test agent

Use a private Linux account with Python 3.11+, user systemd, an installed [Observatory](https://github.com/microsoft/amplifier-constellation-observatory) and a trusted [Instance](https://github.com/microsoft/amplifier-constellation-instance) binary. Keep the two installations on the same host. The test service binds loopback and pins its installation ID and TLS trust file. Its observer credential is read-only. Its attach credential has ACP scope. Both use Instance's default 30-day lifetime.

**Managed Constellation installation.** On the pairing Mac use the existing [pairing environment](../docs/installation.md#reproduce-the-build) and issuer for this workspace. Issue an expiring text credential. The historical name `profile` means reasoning access. It cannot authorize audio, badge playback or peer messages. Native owner memory needs a [separate binding](../docs/responsibilities.md#bind-one-badge-to-one-instance).

```sh
umask 077
.private/tools/bin/python constellation/issue.py profile .private/badge.token .private/observatory-profile.token
```

Transfer the matching source checkout without its private files. Separately transfer only the profile grant to the Linux owner as `$HOME/private/observatory-profile.token` with mode 0600. Keep the issuer and wearable token on the Mac. On Linux set `OBS` to the actual Observatory home and `BIN` to a trusted Instance executable. The following assumes a new installation.

```sh
umask 077
GRANT="$HOME/private/observatory-profile.token"
python3 -B constellation/install.py --observatory "${OBS:?set Observatory home}" --install --binary "${BIN:?set Instance binary}" --token "$GRANT"
python3 -B constellation/install.py --observatory "$OBS" --verify
```

For disposable tests only, `scripts/pair.py observatory-test` creates a fresh workspace with the current issuer. Transfer its synthetic token instead and supply `--isolated` at installation. Verify the adapter's configured gateway first. Never use the physical badge token for this option.

The installer creates a separate home at `~/.local/share/agent-instance/miss-minute-test`, refuses an existing home or duplicate label, starts a transient user service, then registers and checks **Miss Minute (test)**. After host restart run the same command with `--start` in place of `--verify`. An interrupted installation may leave a partial home. Inspect it before starting a replacement. Preserve the existing registration and state.

For a clean, offline installation check on ARM64 Docker, run `sh qualification/constellation/reproduce.sh` from the repository root. It downloads the two pinned Linux archives with the GitHub CLI and verifies their checksums. Set `MINUTE_DIST` to an existing archive directory for offline reuse. Docker needs the Python 3.13 slim Trixie image. The test starts both real services in a disposable network-isolated container, uses `--standalone` in place of systemd and supplies a test-only grant. It checks registration, identity, ACP and duplicate installation refusal. It never prompts a model.

In Observatory, open the test agent and ask it to remember a unique non-sensitive clock theme. Restart only `miss-minute-test-instance.service`, verify the connection, then ask for the theme in a fresh conversation. After binding owner memory, ask the paired badge as well. Model turns are metered. The installer and probe make no model calls.

If an open conversation reports **needs review** after a connection loss, inspect the uncertain input and its receipt first. Reconcile any action at the destination before resuming the session. Acknowledging an unknown outcome does not prove delivery. The [live results](../docs/constellation-results.md) record an example during a test Instance restart.

A session load replays completed messages from a private local SQLite file. A new Eve invocation receives up to eight recent, non-memory reasoning exchanges, bounded to 4,000 UTF-8 bytes including the current question. Each question is limited to 3,000 bytes. Cancelling suppresses the response. A remote call may already have incurred costs or updated memory. A crash during dispatch leaves a pending row that blocks another submission in that session. Inspect the provider outcome before opening new work. History remains in that installation until the owner removes it. Pairing memory leaves ACP conversation logs on the private host.

## Enable agent-initiated speech

Use the [gateway deployment process](../docs/installation.md#configure-services) for this branch. Retain the existing private Blob store, verifier, metering, provider and Eve bindings. For a legacy deployment, set `MINUTE_AGENTS` on the gateway to a comma-separated allowlist such as `Wrath,Flask`. An empty list disables this route. Set `MINUTE_QUIET` to a daily interval such as `20-08 Europe/Rome`. Omit it for no quiet period. The start hour is inclusive, the end exclusive. Invalid settings silence these offers. This setting covers unsolicited events, leaving ordinary profile replies and previously requested job results available.

Issue a separate sender header for each authorized Instance. The default lifetime is seven days. The supported range is one through 30 days.

```sh
.private/tools/bin/python constellation/issue.py Flask .private/badge.token .private/flask-events.token
```

Store the complete header in Flask's Instance secret store as `minute-events-auth`. Add this one entry to the existing HTTP MCP connections, preserving existing tools.

```json
{
  "name": "miss-minute",
  "url": "https://miss-minute-constellation-agent.vercel.app/api/events",
  "header_secrets": {"Authorization": "minute-events-auth"}
}
```

The calling agent's backend must support HTTP MCP and the authorized session must carry `acp` and `tools:use`. See [Instance tool connections](https://github.com/microsoft/amplifier-constellation-instance/blob/main/docs/tool-connections.md). Do not grant general approvals. Limit the integration to selected, non-sensitive updates that the wearer is willing to hear in public. Use the existing assistant's briefing or monitor policy to decide when to publish. A pack installation alone does not publish events.

An authorized monitor calls `minute_speak` once for a selected update. Persist a fresh UUID with that source event. An example tool call follows.

```json
{
  "name": "minute_speak",
  "arguments": {
    "key": "4fd2a9ef-66c2-4715-8f72-9e6d9fc14522",
    "kind": "question",
    "text": "Would you like the morning briefing now?"
  }
}
```

Use `notice` for a one-way update. Use `minute_status` with only the same `key` to read queued, played, answered or expired state. Another sender cannot retrieve the answer. Keep the key bound to the originating conversation and treat replies as data. A successful status lookup is distinct from acting on the reply. Never automatically approve a tool or execute returned text.

| Condition | Behavior |
| --- | --- |
| Same key and payload | Returns current state within the 24-hour retention window |
| Reused key with different content or sender | Rejected |
| No connectivity or interrupted playback | Remains queued until acknowledged or expired |
| Unplayed event | Expires after one hour |
| Active question | Blocks another unsolicited event for up to two minutes |
| Queue limits | Eight unplayed offers and 96 records per rolling day per workspace |

Incoming speech requires a badge that advertises event support. The event store prunes old entries on subsequent writes. Expiry is an access limit, not a deletion guarantee. Disable a sender in the allowlist before rotating a compromised credential. Re-enable only after previously issued grants expire.

## Enable outbound private agents

Keep the [Tailscale bridge](../docs/constellation.md#running-the-bridge) and its existing port, tag, peer identity and worker role. Install the updated worker before enabling additional destinations. For a legacy deployment, set `MINUTE_RECIPIENTS=Envy,Flask,Winry` or a subset on both the worker's user service and gateway. The signed job identifier and text digest must match an atomic claim. The worker takes the recipient only from the authenticated claim response. An old worker cannot claim additional destinations. The installed title for Winry is **Winry Rockbell**. Each agent has its own saved session per workspace.

The existing worker expects a fixed server, account and installation layout. Review those bindings before adapting it to another deployment. Ordinary messages request conversation only. [Explicit foreground tasks](../docs/observatory.md#request-foreground-work-by-voice) require additional coordination relationships. The worker cannot grant interactive approvals. Existing server-side grants still apply. Keep higher-risk tools outside the connected agents' standing permissions.

### Use an existing Tailscale SSH connection

The default `push` mode sends a queued job through the tagged gateway to the private listener. If that path is unavailable, an operator can configure an isolated deployment with `MINUTE_HANDOFF_TRANSPORT=ssh`. This is a separate choice for future jobs. There is no automatic failover or replay of an uncertain delivery.

1. Keep the existing worker credential on the pairing host and its matching copy in the private worker directory on the server. Install the same version of [wrath.py](../scripts/wrath.py) on both hosts. Enable the same recipients on the gateway and in the remote worker's login environment. The default is Wrath.
2. On the pairing host verify the pinned `amplifier-srv-01` Tailscale peer and its existing SSH host key. The forwarder expects the host's MagicDNS name in known_hosts. It refuses to enroll a new key. The server account needs access to its Constellation installations.
3. Run `python3 -B scripts/wrath.py --forward-once` after queuing a handoff, or schedule that command on the trusted pairing host. It checks the signed worker mailbox once. An empty poll exits without connecting to SSH. Polling incurs gateway and storage requests. The pairing host must be available for delivery in this mode.
4. Ask **Agent status**. Only a queued message less than ten minutes old can be picked up. While the forwarder is offline the wearer may cancel an unclaimed message. After a successful claim only a terminal answer produces a reply. Investigate uncertain outcomes before issuing new work.

The sender pins the Tailscale identity and SSH host key, passes the envelope only on standard input and disables agent and port forwarding. The receiving worker independently claims the job against the gateway using the ID, text digest and enabled recipients. A repeated envelope cannot restart a claimed job. Ordinary voice and the incoming notification path do not use this forwarder.

## Verification and rollback

Run `sh qualification/verify-local.sh` with the [build prerequisites](../docs/installation.md#reproduce-the-build), then `sh scripts/build.sh`. For a live deployment, verify a non-sensitive notice, an interrupted request, a confirmed response retrieved by the originating agent and another sender's denial on the same key.

To stop the test, stop only `miss-minute-test-instance.service` using `systemctl --user stop`. Remove the exact test entry in Observatory and revoke its two scoped tokens in Instance. Disable event publishers and additional recipients before rolling the gateway and worker back. Preserve session state, profile data, receipts and the cost ledger.

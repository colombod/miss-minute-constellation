# Private worker transport

[Architecture](architecture.md) · [Configure recipients](../constellation/README.md#enable-outbound-private-agents)

Use the direct route below for a gateway with access to the private worker. For a trusted pairing host with an existing Tailscale SSH connection, follow the [forwarder guide](../constellation/README.md#use-an-existing-tailscale-ssh-connection). The reviewed multi-agent run used SSH.

## Dedicated Constellation listener

Only `miss-minute-constellation.service` listens on the pinned host at TCP 18443. It runs under `~/.local/share/miss-minute-constellation-agent` and accepts only frames with the Constellation prefix from a verified tagged peer. Native memory also checks its own signature. The standalone product uses its own cloud gateway and Eve profile. It has no worker or private agent connection.

Before migrating a combined listener, verify that the standalone cloud gateway has retired its worker and tunnel routes and that both mailboxes are idle. Preserve existing bindings and back up the old unit and overrides. Stop and disable `miss-minute-wrath.service`. Transfer only the managed Instance setting to the new service override. Never import the standalone token, session or partition override. Check the fresh roster and a private memory read after the switch.

## Running the bridge

1. On the pairing Mac, run `.private/tools/bin/python scripts/wrath.py --issue` once for a new pairing. The worker credential is separate from the badge credential.
2. Run `.private/tools/bin/python scripts/install_home.py` over the existing SSH alias. This installs the systemd user service and private worker credential. A different saved ACP session stops the import. Use `systemctl --user status miss-minute-constellation.service` on the server to check it. Enable user lingering if it needs to survive logout.
3. Give `tag:miss-minute` access only to TCP 18443 on the intended server in your tailnet policy. Check existing broader grants. Create a reusable, ephemeral, tagged Tailscale auth key. Store it as sensitive production `TS_AUTHKEY` on Vercel and redeploy. Keep it off the badge. Replace it before expiry. Untagged nodes fail the identity check. The Go function also pins the SHA-256 of the server's stable Tailscale ID. Recheck that identity if the host is re-enrolled.
4. Test with a short message and verify the actual reply using **Agent status**. A queued message alone does not establish delivery.

The worker binds only to its Tailscale IPv4 address. It checks the peer tag with Tailscale WhoIs. The Go function verifies the dispatch signature and timestamp before joining the tailnet. It accepts no caller-supplied host. For a handoff the link carries the queued job envelope. For native memory it carries a separately authenticated owner request and the response. The worker presents that ID and the text digest to the Vercel mailbox over authenticated HTTPS. An atomic claim must succeed before the selected agent sees the message. The reply returns through the authenticated HTTPS finish operation. The direct route has no LAN fallback.

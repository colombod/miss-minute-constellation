# Private worker transport

[Architecture](architecture.md) · [Configure recipients](../constellation/README.md#enable-outbound-private-agents)

Use the direct route below for a gateway with access to the private worker. For a trusted pairing host with an existing Tailscale SSH connection, follow the [forwarder guide](../constellation/README.md#use-an-existing-tailscale-ssh-connection). The early review run used SSH. The dedicated tagged listener also carries native memory. See [current results](voice-verification.md) for the two-peer Huddles.

## Dedicated Constellation listener

Only `miss-minute-constellation.service` listens on the pinned host at TCP 18443. It runs under `~/.local/share/miss-minute-constellation-agent` and accepts only frames with the Constellation prefix from a verified tagged peer. Native memory also checks its own signature. The standalone product uses its own cloud gateway and Eve profile. It has no worker or private agent connection.

Before migrating a combined listener, verify that the standalone cloud gateway has retired its worker and tunnel routes and that both mailboxes are idle. Preserve existing bindings and back up the old unit and overrides. Stop and disable `miss-minute-wrath.service`. Transfer only the managed Instance setting to the new service override. Never import the standalone token, session or partition override. Check the fresh roster and a private memory read after the switch.

## Running the bridge

1. On the pairing Mac, run `.private/tools/bin/python scripts/wrath.py --issue` once for a new pairing. The worker credential is separate from the badge credential.
2. Run `.private/tools/bin/python scripts/install_home.py` over the existing SSH alias. This installs the systemd user service and private worker credential. A different saved ACP session stops the import. Use `systemctl --user status miss-minute-constellation.service` on the server to check it. Enable user lingering if it needs to survive logout.
3. Give `tag:miss-minute` access only to TCP 18443 on the intended server in your tailnet policy. Check existing broader grants. Create a reusable, ephemeral, tagged Tailscale auth key. Store it as sensitive production `TS_AUTHKEY` on Vercel and redeploy. Keep it off the badge. Replace it before expiry. Untagged nodes fail the identity check. The Go function also pins the SHA-256 of the server's stable Tailscale ID. Recheck that identity if the host is re-enrolled.
4. Test with a short message and verify the actual reply using **Agent status**. A queued message alone does not establish delivery.

The worker binds only to its Tailscale IPv4 address. It checks the peer tag with Tailscale WhoIs. The Go function verifies the dispatch signature and timestamp before joining the tailnet. It accepts no caller-supplied host. For a handoff the link carries the queued job envelope. For native memory it carries a separately authenticated owner request and the response. The worker presents that ID and the text digest to the Vercel mailbox over authenticated HTTPS. An atomic claim must succeed before the selected agent sees the message. The reply returns through the authenticated HTTPS finish operation. The direct route has no LAN fallback.

## Managed service configuration

Run on Linux as the same user that owns the Instance. The [installer](../scripts/install_home.py) installs a base listener. It does not build the paired Python environment, set the managed Instance path, install the directory timer or enroll Huddles. The service uses the following layout under the service account’s real home:

```text
.local/share/
  agent-instance/miss-minute-test/       Instance, adapter, grants and owner state
  agent-conversations/                    Conversations settings and Huddle registrations
  miss-minute-constellation-agent/        Worker, paired Python and private receipts
```

For a **new** managed installation, prepare the Instance and worker files first. Check existing drop-ins before writing. Keep unrelated settings. In an existing installation update the managed setting through its current configuration owner. The following creates the missing override with a resolved absolute path and refuses to overwrite that file.

```sh
(
  set -eu
  umask 077
  MM="$HOME/.local/share/agent-instance/miss-minute-test"
  overrides="$HOME/.config/systemd/user/miss-minute-constellation.service.d"
  test -f "$MM/config.json"
  mkdir -p "$overrides"
  set -C
  printf '[Service]\\nEnvironment="MINUTE_MANAGED_INSTANCE=%s"\\n' "$MM" > "$overrides/managed.conf"
)
```

Follow [paired transport](observatory.md#paired-remote-agents) to install the locked WebSocket dependency and the separate [interpreter override](../home/paired-agent.conf). The override changes only the worker command. Keep the managed environment setting. Install the directory grant, [oneshot unit](../home/miss-minute-directory.service) and [timer](../home/miss-minute-directory.timer) before starting the sync service.

For a new installation, from the matching checkout after reviewing the unit files:

```sh
mkdir -p "$HOME/.config/systemd/user"
install -m 600 home/miss-minute-directory.service home/miss-minute-directory.timer "$HOME/.config/systemd/user/"
systemctl --user daemon-reload
systemctl --user restart miss-minute-constellation.service
systemctl --user is-active miss-minute-constellation.service
```

Verify the first [managed sync](observatory.md#connect-a-managed-gateway) before enabling the timer. A working listener can still have an expired directory grant. For recovery, restore the original unit and drop-ins together with their matching code and interpreter. Reload user systemd, restart only the affected service and verify identity and delivery. Preserve the receipt database and existing session files.

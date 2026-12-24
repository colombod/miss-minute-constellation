# Browser voice and Huddles

[Setup sequence](onboarding.md) · [Voice paths](architecture.md) · [Test evidence](voice-verification.md)

**On a badge-only installation, skip browser voice.** Both Huddle paths use the Conversations room service. Only a browser call needs the Companion bridge and its provider credential. The browser captures its selected microphone, while the wearable captures its onboard microphones.

## Before enrollment

Use the Linux installation owner account. The reference host runs Conversations 0.14.4. Check the matching upstream [Companion guide](https://github.com/microsoft/amplifier-constellation-conversations/blob/v0.14.4/docs/companion.md) and [Huddle contract](https://github.com/microsoft/amplifier-constellation-conversations/blob/v0.14.4/docs/huddles.md) for the installed release. Confirm the HTTPS public origin resolves correctly and the certificate is trusted. Use the supported saved-agent registration flow to attach each existing ACP endpoint. Verify each installation ID and workspace in its own session.

| Contact | Reference Conversations ID | Connector ID |
| --- | --- | --- |
| Miss Minute | `minute` | `minute` |
| Roy Mustang | `roy` | `roy` |
| Hawkeye | `default` | `hawkeye` |

These are site bindings. In particular, **never assume that the default contact is Hawkeye**. Supply the operator-owned site file as the third argument. Use the inspected namespace, owner agent ID and contact bindings. The shape below is illustrative. Store the file privately. The keys are Conversations agent IDs and each pair contains its local contact ID and exact enrolled display label.

~~~json
{"namespace":"example-room","owner":"clock","contacts":{"clock":["clock-contact","Miss Minute"],"peer":["contact-id","Peer Name"]}}
~~~

Enrollment writes `huddle-site.json` with just namespace and owner. Directory sync and delivery read the live enrolled roster using that binding. Keep the owner secret and individual peer credentials on the private host. No source edits are required to change the participant list.

## Connect the room service

1. Establish direct sessions and verify [voice and coordination relationships](observatory.md#request-foreground-work-by-voice). A room membership cannot grant task privileges. The badge connector checks authorization again on each delivery.
2. Install the matching adapter, MCP dependencies and worker as described in [Observatory](observatory.md#conversations-huddles). Confirm that the service owner can read its own configuration. Never forward control tokens to the model.
3. In the private Linux checkout, after checking the contact map, run the enrollment below. It changes registrations, creates scoped credentials and records the approved origin. Preserve existing registrations and credentials. If a conflict stops enrollment, inspect what was already registered before retrying.

```sh
umask 077
CONV="$HOME/.local/share/agent-conversations"
MM="$HOME/.local/share/agent-instance/miss-minute-test"
python3 -B constellation/enroll_huddles.py "$CONV" "$MM" "$SITE_JSON"
```

Expect three verified registrations in the `minute-coordination` namespace. Verify direct badge Huddles with the [wearer test](onboarding.md#acceptance). The worker finds Conversations and Instance beside its own installation. An ACP process can have a different home directory from the interactive shell.

## Enable browser calling

1. On the server, verify the installed bridge and Node executable against the installation manifest. Use the host’s native `credential import-openai` command with protected standard input. An existing service-level `OPENAI_API_KEY` takes precedence. Keep credentials out of browser settings, command arguments, chat and Git. The gateway’s $10 limit does not cover these calls.
2. Preserve existing settings and merge only the intended profile into `$CONV/companion.json`. Replace both example paths and the profile ID with verified local values. The following shows the relevant fields for a new configuration.

```json
{
  "enabled": true,
  "node": "/opt/companion/bin/node",
  "bridge": "/opt/companion/bridge/live.mjs",
  "profiles": {
    "minute": {
      "voice": "marin",
      "context_registered": false,
      "description": "Miss Minute supports Constellation Huddles with Roy Mustang and Hawkeye (Hawk Eye) through her connected backend. Starting a huddle requires delegating the caller’s exact new request to the backend. Only the returned Huddle reports establish what each peer said."
    }
  }
}
```

3. The Conversations owner controls the **host-wide** tool switch in `$CONV/companion-actions.json`. It affects future calls to other agents too. For a new host with no external command bindings the tested configuration was `{"enabled":true,"agents":{}}`. On a shared host review and preserve existing entries. Miss Minute accepts the five scoped Huddle tools from the matching call endpoint. Configure unrelated [Talk MCP tools](observatory.md#connected-tools-in-talk) independently.
4. Open the verified public origin at `/companion`. Select Miss Minute and confirm her profile. Select the actual browser microphone and output, allow microphone access and start a fresh call. The camera is unnecessary. Say “Start a Huddle with Roy Mustang and Hawkeye about the capital of France.” Leave the call open for both answers. End it and confirm the microphone is released.

## Locate a failure

```mermaid
flowchart TD
  A{"Current request transcribed correctly?"} -->|No| B["Check input, mute and names"]
  A -->|Yes| C{"Delegation for this call?"}
  C -->|No| D["Check selected profile and voice routing"]
  C -->|Yes| E{"Room and targeted post saved?"}
  E -->|No| F["Check interrupted turns, tool decisions, grants and enrollment"]
  E -->|Yes| G{"Two distinct replies?"}
  G -->|No| H["Inspect worker paths, session bindings and peer permissions"]
  G -->|Yes| I{"Both results spoken?"}
  I -->|No| J["Check original turn, voice service and output device"]
  I -->|Yes| K["Compare spoken names and content with both receipts"]
```

**Agent needs review** means Conversations paused work. Open **Open conversation & work controls → Review earlier message for Miss Minute**. Inspect the exact interrupted request and reconcile any possible effects. For a verified punctuation-only fragment, **Continue without resending** clears it. Check queued requests before resuming. Never replay an unknown action automatically.

**A voice update could not be confirmed** means the visible report is insufficient evidence of speech. Inspect the current delegation, room posts, original answer and audio output separately. The adapter waits for verified peer receipts in the original turn. An unverified peer must remain unverified even when the answer is obvious.

For rollback, close calls, restore the previous profile and scope changes to the affected registrations. Coordinate any host-wide change with other users. Preserve rooms, credentials and delivery records for reconciliation.

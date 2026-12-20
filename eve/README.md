# Miss Minute reasoning service

The [gateway](../backend/) delegates text reasoning to Eve. The separate [review schedule](agent/schedules/dream.ts) signs requests for the gateway to process. The [Constellation Instance](../docs/responsibilities.md) owns saved personal facts. Leave legacy profile storage untouched during upgrades.

Deploy this directory as the dedicated Eve project with Node 26 and `npm run build`. Set `OPENAI_API_KEY` and a dedicated random `MINUTE_EVE_SIGNING_KEY` as service secrets. Configure the same signing key on the gateway. Keep the badge token, private issuer and Tailscale credentials off Eve. Update the gateway URL in the schedule and the Eve origin in the [gateway client](../backend/lib/eve.mjs) for a separate installation.

Each request creates a fresh Eve session. The [channel](agent/channels/eve.ts) checks the signed caller and scope for session creation or a particular stream. The gateway owns spending reservations. A reasoning request cannot invoke the native memory handler. Historical Eve sessions and legacy files are outside the active memory path.

Run `node qualification/profile-restart.mjs` from the repository root to check the agent layout. The [end-to-end checks](../docs/responsibilities.md#physical-verification) cover memory. Confirm reasoning separately with a new ordinary Talk question.

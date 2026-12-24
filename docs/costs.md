# Voice usage and metering

The [gateway ledger](../backend/lib/budget.ts) applies a **$10 shared limit** across workspaces on one gateway. Constellation and standalone each have a separate $10 limit in their own private store. The caps limit spending. They do not add funds to the provider account. Redeploying the gateway or changing the badge does not reset the ledger. A workspace can see its own itemized usage and the remaining shared allowance through the authenticated [usage endpoint](../backend/api/usage.ts). Keep the wearable credential private.

Browser Companion runs through Conversations with its own provider credentials. Its calls are outside the gateway ledger. Check the provider account separately. [Browser setup](companion.md)

## What a request reserves

| Operation | Reservation |
| --- | ---: |
| Wi-Fi Live call | $0.60 |
| Single voice turn | $0.50 |
| Eve reasoning request | $1.00 |
| Profile review | $0.10 |
| Speech synthesis, including a separate answer readback | $0.05 |

Before starting work, the gateway checks the remaining allowance, ledger capacity and concurrent reservations. It saves the reservation first. A call may need additional budget for a separate readback. A failed audio fetch leaves the event pending. An unverified readback cannot authorize an answer.

## Read the ledger

The [meter](../backend/lib/meter.mjs) records live seconds and pauses for time-based calls. For token-based requests it records input, cached input and output, splitting text and audio or cache writes where applicable. The ledger groups estimates by model, feature, request session and deployment. Amounts in entry fields `charge` and `reserved` use integer millionths of a dollar. The summary uses dollars.

- A pending reservation counts at its full value.
- A settled request counts at its rounded-up estimate.
- An incomplete usage report holds at least the reserved amount. Check provider records before retrying. Do not clear the ledger to recover headroom.

The [trial summary](../qualification/results/constellation/budget.json) separates the disposable workspace from the shared balance. Recorded model estimates can include partial reports on held calls. Adding estimates to holds can double-count those calls. The shared balance is independent of the provider’s credit balance. Use the provider invoice for actual spend.

[Constellation trials](constellation-results.md) · [Offline qualification](../QUALIFICATION.md#check-the-records-offline)

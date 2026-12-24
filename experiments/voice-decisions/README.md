# Synthetic routing evaluation

This experiment has no gateway imports, live transcripts, audio or tool execution. It uses fictional names. No production wiring is enabled.

## December 24, 2026

The [TypeSafe System One API](https://docs.typesafe.ai/introduction/quickstart.md) returned Jev 1.14.0 for both runs. Latency is elapsed request time from the test Mac including network, never badge end-to-end latency.

| Probe | Observed result | Median |
| --- | --- | --- |
| Intent, recipient, authorization and verbatim suffix selection | Expected action in 9/12. Zero of five positive cases cleared every 0.90 gate. No negative case cleared the gate. | 141 ms |
| Agent-related vs other, 16 different prompts | 8/8 agent turns and 7/8 other turns routed as expected. A conditional was misrouted to agent reasoning with confidence 0.10. | 150 ms |

One additional diagnostic request inspected confidence for the first synthetic example. The 0.90 cutoff was a conservative experiment setting, not a validated production threshold. The suffix candidates overlap and cannot represent every possible message. The two groups measure different tasks on small samples. A positive triage decision can justify consulting a tool-capable reasoner, never contacting a peer on its own.

## Reproduce from this directory

Run `node eval.mjs` for offline validation. With explicit provider authorization and a local TYPESAFE_API_KEY, `node eval.mjs --live` and `node triage.mjs --live` send the fixed synthetic sets and print JSON lines. TypeSafe usage is separate from badge billing. The model alias can change. Compare the returned model and record the version before interpreting results.

The next decision is whether the added provider and latency improve on the existing voice model with a typed tool interface. Compare both on the same held-out requests, including interruptions, ambiguous names, conditional requests, refusals, negative controls, and tool failures. Any execution still requires a current human instruction, a valid workspace and peer, the appropriate grants, duplicate protection and a verified result.

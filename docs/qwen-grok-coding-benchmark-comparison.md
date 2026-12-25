# Published coding benchmark comparison: Qwen4 35B-A3B vs Grok 4.7

TODO: DOC-79fcc8ab7ce244c9a1a7aeed83a0d27c

## Scope and method

This note records a **published** comparison of coding benchmark results. It was assembled solely from the Artificial Analysis direct model comparison page:

- Source: <https://artificialanalysis.ai/models/comparisons/qwen4-35b-a3b-vs-grok-4-7>
- Checked: 2026-12-25
- Evaluation versions as listed there: **Terminal-Bench 4.1** and **FrontierCode-AA 2.0**

Constraints honored while writing this document:

- Only the values supplied from that checked source were used. No number was re-measured, recomputed, or invented, and the page was not re-fetched or invoked during authoring.
- No benchmark job was run locally, no model or provider API was called for this research, and no model quota was spent.

## Models compared

| Model | Effort tiers reported |
|---|---|
| Qwen4 35B-A3B | low, high, xhigh |
| Grok 4.7 | low, high, xhigh |

The published figures refer to the model variants evaluated by Artificial Analysis. **They are not equivalent to the Code for Battle local setup**, which runs a quantized GGUF build (`UD-Q4_K_M`) of Qwen4 35B-A3B through the Pi coding-agent harness. Local quantized performance is **unmeasured**; nothing in this document may be read as a statement about it.

## Terminal-Bench 4.1 (published scores)

| Effort tier | Qwen4 35B-A3B | Grok 4.7 |
|---|---|---|
| low | 11.6% | 16.2% |
| high | 11.1% | 25.8% |
| xhigh | 21.7% | 25.3% |

## FrontierCode-AA 2.0 (published scores)

| Effort tier | Qwen4 35B-A3B | Grok 4.7 |
|---|---|---|
| low | 16.9% | 21.8% |
| high | 15.9% | 27.5% |
| xhigh | 16.1% | 28.9% |

## Observations

- On the published data, Grok 4.7 scores above Qwen4 35B-A3B at every reported effort tier in both evaluations.
- Values are reproduced exactly as provided, including cases where a higher effort tier does not increase the score (Qwen4 35B-A3B `high` 11.1% below `low` 11.6%, and Grok 4.7 `xhigh` 25.3% below `high` 25.8%, both on Terminal-Bench 4.1). No explanation is offered for these results; benchmark methodology is defined by the respective evaluation owners.

## Limitations

- These are published third-party results, not measurements by this repository.
- Scores are only comparable within the same evaluation and effort tier; different evaluations must not be mixed.
- Because the local deployment is a quantized GGUF model in a different harness, any inference from these figures to Code for Battle runtime behavior is unsupported and is deliberately not made.

# Pack-of-Pups narrator and four-owner neutral model check

Canonical TODO IMP-dd6a7bd77c0d42b8bf0c16342763c8e7. Decision-model
integration FEAT-6490a6ebaa257f0faedd9e57853f52d1 remains partial.

Settings → Runtime → LLM Strategic AI → Independent local commentary:
the protected local CFB gateway can separately report Qwen and Pack-of-Pups
commentary. The exact supported Pack alias is `LoyalAI/Pack-of-Pups-PTQ1_S`
and short gateway key `pups`. It is disclosed as available only when the
qualified gateway health result reports the exact alias, commentary capability
and available=true. Previous gateway releases, service stop, wrong model ID or
missing capability report it offline/unqualified. It never appears in the
local economy model discovery options, even if the gateway supports extra
roles, and it is not added to the legacy strategic pool. The gateway's
commentary route receives only aggregate ordinary own-economy state and
the fixed narrator key; the browser renders factual text from a finite topic
and verified numbers. The expected returned Pack identity is checked before
rendering. There is no automatic cloud or other-local-model fallback.

Settings → Runtime → LLM Strategic AI → Four-owner neutral model check:
explicitly run a **synthetic, ordinary-only** four-owner test. This is separate
from the actual live game/host party AI; it does not take live enemy snapshots,
alter a match, exercise hostile logic, or queue/apply any orders. One
shared synthetic world has four owners, ordinary building and service-unit
counts, credits and gross generation/consumption. The same own-economy
aggregation function used for normal local commentary filters each owner
before dispatch; the outbound data excludes owner IDs, positions, hidden
or other-owner state and unapproved command/action data.

The check first reads gateway health. Both JEV economy and the exact Pack
narrator must already be running/qualified. Otherwise it sends zero
inference calls. In the valid case it starts four independent JEV finite
review-choice requests and four independent Pack finite commentary requests
without awaiting results serially; per-owner status is tied to the originating
context. Concurrency is a request-level test, not a measured model-engine
parallelism claim. The actual gateway may rate-limit or reject busy models;
display a partial result and do not retry/switch models. The settings-side
fixture works against the fixed, authenticated localhost CFB gateway and uses
the existing memory-only owner session key. Neither the check nor discovery
starts or stops an inference service.

The actual Pack runtime qualification and full gateway execution with JEV
remain pending, to be performed separately when inference capacity is
available and explicitly authorized. Existing live enemy AI planning paths
are not isolated ordinary resource-only controllers. The synthetic neutral
test is not a real four-party AI-controlled match and does not claim per-party
hostile automation. The game browser fixture remains paused and verifies the
player's actual balance and queue are unchanged.

Manual acceptance: discover models with Pack unavailable (not selectable),
then after actual qualified service activation verify it appears only in
commentary. In the synthetic check verify four distinguishable own contexts,
eight bound requests, per-owner JEV selection and factual Pack narration, no
fallback on stopped or busy service, and unchanged game state. Test on a
private gateway with owner authorization; no public secrets or proxy.

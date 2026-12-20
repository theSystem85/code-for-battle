# EU AI Act assessment — 2026-12-05

Repository review, not a legal opinion or certification. Production configuration, contracts, staff practices, supplier assurances and asset provenance were not independently verified. The conclusions cover the reviewed entertainment game, not future real-world military use.

## Scope and preliminary classification

`src/ai/llmSettings.js`, `llmProviders.js` and `llmStrategicController.js` integrate optional OpenAI, InceptionLabs, Anthropic, xAI and Ollama models for strategy and commentary. Ordinary scripted opponents need a separate AI-definition analysis; the label “AI” alone does not establish legal scope. No model training or supply of a general-purpose model was identified. Integrating a third-party model can still make the publisher a downstream AI-system provider; using AI to create production assets can separately create deployer duties. A player's personal use and the publisher's obligations must be considered separately. Free/open-source distribution does not automatically remove applicable transparency duties.

No apparent Article 6 / Annex I or III high-risk purpose, biometric/emotion recognition, social scoring, or Article 5 prohibited practice was found in the reviewed features. Fictional combat does not itself make this a military-purpose exemption. Reassess if purposes change, particularly profiling or manipulation of vulnerable players. Do not infer CE marking, high-risk registration or a fundamental-rights impact assessment is required solely because LLMs are used.

## Findings and remediation scope

| Finding | Evidence and uncertainty | Required follow-up |
|---|---|---|
| Classification and responsibility are undocumented | Model integration is evident; contracts and placing-on-market dates are not established. | Record system inventory, intended purpose, EU availability, publisher/provider/deployer roles, supplier responsibility, version and release dates; obtain owner/legal confirmation. |
| First-exposure transparency needs review (Article 50(1), (5)) | Settings and overlays identify LLMs, but no verified disclosure covers every human player, including guests and AI takeovers. The “obvious interaction” exception may apply to some opponents; do not assume it applies everywhere. | Review strategy versus commentary interaction separately; show accessible EN/DE notices before relevant first exposure, identify AI commentary and LLM-controlled parties consistently, and document any exception relied upon. |
| Machine-readable output marking is unverified (Article 50(2)) | `llmProviders.js` extracts text/JSON; no end-to-end marking/detectability assurance was identified. Human-readable labels alone are insufficient evidence. | Obtain supplier documentation, assess applicable output scope/exceptions and technical feasibility; preserve supported provenance through display/save/export and implement appropriate marking/detection for covered human-facing synthetic outputs. Distinguish machine-only commands from exposed commentary. Do not claim a custom JSON flag alone proves compliance. |
| Generated asset provenance and disclosure need an inventory (Article 50(4)) | Landing copy describes generated production assets; narration and images ship with the game. Origin, generation dates, resemblance to real persons/events and rights were not verified. | Inventory assets, suppliers, licenses, voice permissions, dates and provenance; assess deepfake criteria individually. Add appropriate creative-work disclosure where applicable. Ordinary fictional art is not automatically a deepfake; gameplay commentary is not automatically public-interest reporting. Review any factual promotional/public-interest text and editorial responsibility separately. |
| Operational AI literacy evidence is absent from reviewed material | No staff/contractor competence record was identified. This does not prove training never occurred. | Confirm current Article 4 wording and applicable organisational duties with legal review; record proportionate literacy/support measures, owners, model limitations, hallucinations, provider handling and escalation practices. |
| Supporting privacy and user documentation lack operational detail | `legalPage.js` provides a generic optional external-provider notice; user manual omits the LLM workflow. Settings persist credentials locally and provider requests carry game context. | Document actual recipients, payload categories, storage, retention/transfers as verified, credential deletion and disable controls; explain limitations and safe configuration before activation. These privacy/security items also engage GDPR and supplier terms independently of the AI Act; do not present consent as universal AI Act compliance. |

## Timing and sources

The Commission says Article 50 applies from 2 August 2026, with a limited Article 50(2) legacy-system grace period ending 2 December 2026. Both dates have passed at this assessment date. Confirm the consolidated law, release history and transitional scope before making a compliance claim.

Sources checked 2026-12-05:

- [Consolidated Regulation (EU) 2024/1689](https://eur-lex.europa.eu/eli/reg/2024/1689/2026-07-27/eng): Articles 2–6, 50, 53, 111, 113 and Annex III. Direct retrieval encountered an anti-bot page; confirm exact current text during legal sign-off.
- [Commission AI Act Service Desk — Article 50 text](https://ai-act-service-desk.ec.europa.eu/en/ai-act/article-50): accessible reproduction of the consolidated transparency provisions.
- [European Commission Article 50 FAQ](https://digital-strategy.ec.europa.eu/en/faqs/transparency-obligations-under-article-50-ai-act): roles, exceptions, output marking, disclosure and timing.
- [Commission transparency guidelines](https://digital-strategy.ec.europa.eu/en/policies/guidelines-ai-transparency-obligations).

Conclusion: preliminary ordinary entertainment use with targeted transparency concerns, rather than an identified high-risk system. Compliance is not demonstrated by the reviewed repository. The grouped follow-up is in `docs/changes/2026-12-05-eu-ai-act-remediation.md`; all findings should be resolved or supported by a documented non-applicability decision before that item is closed.

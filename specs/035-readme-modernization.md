# 035 - README modernization and legacy preservation

## Requirements
- Replace the top-level README with a professional project overview.
- Describe project origin and purpose:
  - started in December 2024
  - began as an LLM benchmark for 0-shot complex RTS generation
  - evolved toward LLM-controllable AI players
  - includes a planned built-in user-friendly AI programming workflow (TBD)
  - state that the project is fully vibe coded
- Document local installation and run steps.
- Link to user-facing gameplay documentation.
- Link to architecture-focused documentation.
- Preserve the previous README content in a dedicated legacy file.
- Add an optional local Netlify testing note for multiplayer using `netlify dev` when Netlify CLI is installed globally.
- Add lightweight section icons in README headings to improve scanability.
- Add a visually appealing screenshots section (desktop + mobile landscape + mobile portrait).
- Convert the referenced screenshot assets under `public/images/docs/` to WebP with ~85% quality and remove the original PNGs.

Audit evidence: [Qwen batch 13](../docs/spec-audit-qwen-batch13.md) row 3 sampled the document-structure, link and presentation requirements against `README.md` (screenshots :15–45, Netlify note :120–126, How to Play :138–143, Architecture :149–155, Legacy :157–161, emoji headings) and `README.legacy.md` at commit `dccaedbadf43e252e3118c0dd8680ab058ebaf97`. Status: partial — all sampled structure/link clauses match at source level with no test assertions; the "~85% quality" WebP clause was not measured (the referenced screenshots are WebP with no PNG originals left). Origin/purpose content wording was out of scope and has since evolved. Non-normative evidence snapshot: no tests were run and no manual QA is claimed; open findings stay in the report.

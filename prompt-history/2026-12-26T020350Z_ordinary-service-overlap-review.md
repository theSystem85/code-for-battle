# Ordinary service overlap candidate review

- Model/harness: local Qwen / Pi candidate (ec57dd33), independent Dot review.
- Review base: 852b545d3e819f910cea6f19cbf7207d38624a3f.
- Scope: same-owner routine noncombat service vehicles; isolate frame-start position cache regression and ensure forward progress; no combat or tactical movement changes.
- Candidate Pi reported exit 1 despite worker tests/lint passing; independent review narrows scope and verifies exact regression on current Dev. Agent-owned worktree unchanged.
- Start/end timing was not instrumented separately from review and test waits; no active-coding duration or token counts claimed.

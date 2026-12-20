# 2026-12-05 08:06:39 UTC

Codex desktop using GPT-6.

The chron job should not be a node script running in CI but a skill that will be read by an agent that is triggered by an external chron job that reads the skill which points that agent to the prepared batched todo list. That agent needs access to redis as well in order to read the answers for the todos so I will provide the same access token.

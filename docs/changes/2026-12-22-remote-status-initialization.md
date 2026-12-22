- [x] **Bugfix: initialize remote invite status labels safely**
  Resolve existing invite connection-status text lazily to avoid an import-order cycle exposed by the rematch module graph; status strings and connection behavior remain unchanged.
  TODO: `BUG-3840c6f7732749b88b31f2c4bfa907de`
  Spec: none

  The existing application-start integration test U00001 reproduced the failure on the unchanged Dev stack and passes with this repair.

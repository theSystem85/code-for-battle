# Building power-disconnect request: independent sidebar layout

Partial progress for FEAT-9c1a1d9c6dbf45d3a0682e876792488a; the power-disconnect feature remains open and is **not implemented**.

- Desktop: Unit Policies appears immediately right of Online on the second sidebar row. Perks and Online occupy the central space. The inline update prompt gets a full-width row only while present so existing feedback stays accessible.
- Mobile: the same policy button remains in the existing movable controls, with repair, sell, the menu source and swipe handling unchanged. The menu is not removed as part of this partial change.
- No new toggle, power effects, service/production effects, save-state field, building badge, permission or network changes. No change or merge of the separately reserved sidebar review PR #815.

The current shared energy updater simultaneously drives ordinary capacity, radar availability, danger-zone updates and global production-speed modifiers. A genuine ordinary-facility disconnect cannot be isolated by changing shared consumption alone. Do not mark the requested feature complete or imply that buildings can be disconnected.

Verification: focused browser checks E00108 (inline update feedback), E09999 (desktop policy menu, mobile action placement and original edge-swipe access); audio requests blocked. No simulation-performance or gameplay claim.

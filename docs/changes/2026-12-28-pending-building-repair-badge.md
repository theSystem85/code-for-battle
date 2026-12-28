# Pending building repair badge

The existing wrench badge now appears for both awaiting and active repair orders, including the attack cooldown. The power-off badge uses the same repair-order presence for paired placement. Countdown, repair progress, payments and existing orders are unchanged.

Verification: U99891, E99891 (the latter fails on unchanged Dev). The browser exercises actual repair request, cooldown, transition to active repair and removal of the order, with canvas-drawn status badges.

# CFBL oil leak maintenance check

The unit-control CFBL and Buttons catalogs expose `oilLeaking()` for eligible
ground vehicles. It observes their existing oil leak status. The
language reference includes a rearming, once-per-leak fuel request. Both CFBL
and legacy machine validation constrain documents using this check to
maintenance actions. No changes were made to leak probabilities, physics or
existing fuel delivery commands.

Tests: U99881–U99883 (catalog, validation, leak onset, rearm and eligibility) and E99881
(real browser policy save, binding, leak and friendly tanker fuel request).

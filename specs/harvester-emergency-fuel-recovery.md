# Harvester emergency fuel recovery

TODO BUG-213611f251f549a38bf508eb5b531d4d

A fuel-depleted harvester retains its cargo and manual movement intent and re-registers the existing emergency request when transient state is missing (including after a legacy save). It remains unable to move until an eligible ordinary tanker transfers real fuel. A tanker must not replace an active emergency with a later harvester request; waiting harvesters remain eligible for sequential service.

Verification: U99884–U99887 and E99884 cover the existing request, finite fuel transfer, no free movement, and normal movement after legitimate service. The ordinary workshop regressions E99911/E15203 and compiled startup E15221 also passed.

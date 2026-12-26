# Ground unit cover association

FEAT-811503ba79cd428cabe0927a4ca6456f

Eligible ground units can associate with gameplay wrecks, substantial decorative props (tag-driven: roadside vehicle wrecks, impassable ruins/rocks/stones), and city building edges (adjacent passable tile only). Hover shows the shield cursor; click issues a cover order that paths to an adjacent non-overlapping tile. Recovery Tanks keep wreck tow/recovery as the primary click; **Take cover** is available from the map context menu on eligible targets.

While in contact, a dashed shield link renders between the unit and cover. Association clears when contact breaks, the cover object is destroyed or moves (wreck physics), or the player issues ordinary movement. Combat applies an approximate 33% chance that incoming direct hits are caught by the cover object (wreck HP / city HP); wrecks coupled for cover also grant about +20% effective armor. Bradley, tank variants and the flamethrower tank may fire over their own coupled wreck only during active association. Artillery indirect rules are unchanged.

Burning or fire-compromised cover is flagged visually (orange feedback) and does not grant new protection.

Spec: this file. TODO: FEAT-811503ba79cd428cabe0927a4ca6456f.
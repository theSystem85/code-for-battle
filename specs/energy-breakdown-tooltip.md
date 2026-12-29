# Energy breakdown tooltip

The sidebar energy bar opens a read-only popover on hover or keyboard focus. Separate named generation rows show active/total count and actual MW; rows include construction yards, power plants and completed Icarus satellites. Offline sources remain counted with zero generation; a disconnected receiver does not multiply or produce orbital power. Display current generation, consumption and surplus/deficit. Exclude other owners. When a remote guest lacks a matching owner grid receipt or its source data does not reconcile to the total, indicate missing details rather than inventing counts.

Read existing effective building and satellite grid values only while the tooltip is open; refresh on the existing one-second energy bar cadence or immediate power updates. No simulation, save format, multiplayer protocol, production timing, or render-loop changes. Existing popover CSS remains shared, with a constrained viewport width.

Regression: U99998, U99999, U99894 and E99996. Hardware-specific and physical mobile visual acceptance pending.

# Building power disconnect (ordinary civilian)

TODO `FEAT-9c1a1d9c6dbf45d3a0682e876792488a`

Independent lightning toggle beside Repair/Sell lets the owning player disconnect or restore power on ordinary civilian buildings (`powerPlant`, `oreRefinery`, `hospital`, `gasStation`, `vehicleFactory`, `vehicleWorkshop`, `fireDepartment`). Disconnected buildings show an **OFFLINE** badge, stop contributing to the power grid, and pause ordinary services (fuel, healing, workshop repair intake, harvester refinery routing, vehicle-factory spawn selection, fire-department dispatch). Weapon systems, turrets, and military combat linkage are explicitly out of scope.

Desktop keeps Unit Policies in the second sidebar status row to the right of Online. Portrait condensed mode keeps the menu button source in the DOM but hides it visually; the power toggle appears in the Repair/Sell action row while the existing swipe-to-expand gesture remains.
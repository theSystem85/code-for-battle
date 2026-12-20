# Quadcopter recovery
TODO: FEAT-7d7409d693774203b0d356b3e27a9cf7

Select a Recovery Tank and click an owned grounded quadcopter. It loads from the same or a neighboring tile, or drives to a reachable pickup tile first. The context menu also offers **Recover quadcopter**. Use an AGF drag box over several eligible landed drones to collect them in sequence, up to five. Pickup does not consume any remaining charge.

With cargo aboard, click an owned operational Drone Factory or Vehicle Workshop (or choose **Unload quadcopters**). The Tank unloads to distinct, legal orthogonally adjacent ground tiles. If blocked it waits for space in simulation time. Only the normal depot recharge mechanic charges the drones; nothing recharges aboard the Tank.

Stop or a replacement order cancels movement without losing loaded cargo. A destroyed, removed or transferred Tank releases its cargo onto nearby unoccupied legal tiles, if available. The host checks both target and Tank ownership; a replay and save restore pending orders and loaded cargo.

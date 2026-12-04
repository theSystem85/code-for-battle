# Gyro control and tilt parallax

Airborne units and smoke shift visually with device tilt; world positions remain unchanged. Both effects default on, with independent toggles and a shared 0–24 pixel impact setting in Graphics.

Gyro availability defaults on. Double tapping the right mobile stick toggles active gyro input and calibrates neutral. Pitch drives forward/backward, roll steers, yaw aims turrets or strafes Apache. Key bindings offers independent mapping and inversion of all axes. A dead zone suppresses small hand tremors. Blur and hidden documents release input; entering remote control recalibrates. iOS requests permission from the toggle gesture or Graphics’ Allow device tilt button; unsupported/denied devices report status in the icon tooltip/accessibility label.

Performance: offsets are calculated on sensor events; rendering uses scalar additions per airborne sprite and one reusable scroll offset per smoke batch. No extra sprite passes. Hardware 75 FPS acceptance and physical-device portrait/landscape calibration remain pending; do not benchmark with software GPU.

Manual checks: grant/deny motion permission; double tap to toggle and inspect icon; enter remote mode at a new angle; pitch forward/back through neutral to reverse; roll to turn; yaw tank turret/Apache drift; remap/invert each axis; disable/reload settings; check landed units stay fixed; check smoke GPU/procedural paths; background while driving and confirm release.

Validation: five focused gyro tests and 15 renderer ammo/HUD tests pass. Production build and 86 integration tests pass. Two settings browser tests and desktop/phone tutorial input checks pass using system Chromium; settings checks now wait for boot completion. Full unit run: 357 files passed; two settings import-cycle failures were fixed and both affected suites passed focused reruns. Release-script and Netlify subprocess failures were sandbox restrictions; both suites passed with subprocess permission. No qualifying-hardware performance claim.

TODO: FEAT-39692b58d2f24ed5ada00a055a4de608

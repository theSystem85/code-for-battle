# Continuous oil and rear vehicle-effect artwork

- Moving oil follows the rendered vehicle position between tile boundaries, while stationary oil uses a growing irregular puddle. Existing visible oil marks remain the source of truth; historical marks without position samples retain their original presentation.
- Puddles use normal-sized existing fire art; moving trails use touching small flames above the oil. All flames belong to their original tile state.
- Vehicle flame art is anchored in the rear third; a bounded cached rear smoke fallback restores the visible red-health appearance for the applicable sprites and respects the smoke setting.
- Presentation only: no game state, damage, ignition, movement, or RNG changes.

Verification: 17 focused unit tests and six Chromium artwork tests passed, including phone-width canvas and an actual moving ordinary service vehicle. Historical unsampled tracks retain the prior fallback; physical-phone acceptance remains outstanding.

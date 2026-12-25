# Oil trail artwork

- [x] **Keep the decorative base dark when lit** (BUG-a4fca5d8b35f40fbad3923f5c43bf8b5). Use the same prepared ink stamps for both states; existing flame artwork remains separate. Spec: none (render-only correction).

Verification: U09921 and E09921 synthetic visual fixture. Actual M5 Ultra ANGLE Metal Chromium: 25 visible oil pixels, zero base-channel differences, 945 changed channel values when the flame overlay is drawn. No gameplay or damage changes. Manual QA pending.

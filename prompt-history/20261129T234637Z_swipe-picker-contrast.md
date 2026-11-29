# 2026-11-29 23:46:37 UTC · Swipe picker contrast

Processed with Codex using GPT-6.

> 1. ensure to blur (with a 1s animation from 0 blur to some defined blur level) the automation modal when stc is active because there is little contrast between the modal and stc dialog (see image). when stc is closed then unblur the automation modal again (also with same animation but in reverse)
> 2. ensure to not show tooltips when user hovers over the options of the stc lists (questions), so remove the title attribute which is most likely used.
>
> when this is done directly merge this branch to dev (rebase before and fix merge conflicts if needed).

The attached screenshot shows the Swipe to Code picker over the Buttons form.

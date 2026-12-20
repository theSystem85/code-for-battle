# 2026-11-29 23:14:55 UTC · Swipe picker improvements

Processed with Codex using GPT-6.

> some things to improve:
>
> 1) ensure the 2 lists are always directly next to each other with no gap in the middle
> 2) they are located in the bottom right of the screen (on mobile) so the user can use them with thumb only (so the height of the list can at most be half the height of the screen)
> 3) the lists must not be transparent
> 4) ensure to show the current state of chosen selections as a sentence above the two lists like "if number of harvesters <= 4 then build a new harvester". For else conditions make a new sentence.
> 5) try to reduce the number of questions in stc to a minimum. currently it feels like there are some redundant questions like cases where you only have one option. If there is only one option choose that one automatically and go directly to the follow up question so the user does not see a list with one option (back does not count here as an option).
> 6) when the user clicks on each section of the generated sentence (also show that one in button mode as always on top) the he will come to the swipe mode again in the step where that step/value/action was defined so he can change it.
> 7) when a certain input in the button tab of the automation modal is focussed and user clicks stc button then stc will show the step for that specific input so user can change the selected options. From there he can always go back and forth through the entire automation!
> 8) remove the question of "keep current state" when making a new state in stc because in 90% of the cases the first state will always be the start state
> 9) prevent questions where followup options equal previous selected option like "if" -> "if". This feels redundant to the user
> 10) if user is in add state list and the option "continue" is selected and the next list is only "finish" then ensure to show "finish" option directly in the add state list instead of "continue" so the continue option will be implicitly set when "finish" was selected. Apply this transitivity rule when ever a chain of follow up lists (aka questions) has only one answer so you always show the end answer in the beginning of that transitivity chain directly, so that all the steps in between will be skipped for the user but autofilled in the background!
> 11) ensure the width of the lists is as narrow as possible based on the width of the options but each list is never wider than 50% of screen width on mobile portrait but also find a max width in absolute pixels that makes sense
> 12) in the last step when user selects "finish" I can see another list with a "finish" option that is redundant and has to be prevented!

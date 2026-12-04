# Cheat console placeholders

## Goal

Make the cheat console command list insert a template into the input, then let the player replace each `[placeholder]` from the values the cheat parser already accepts.

## Behaviour

- Every template in the Available Cheat Codes list is a button. Click, Enter or Space inserts that template into the cheat input and focuses it. The command is not executed.
- `[placeholder]` tokens in the input are highlighted. A click or tap on a token opens a compact picker anchored to that token.
- The picker lists every value that placeholder accepts. Unit and building types come from `UNIT_PROPERTIES` and `buildingData`. Parties come from the shared party alias map. Booleans are `on` and `off`. Numbers, mine sizes and mine gaps offer presets plus a custom value when a free-form entry is valid.
- `[type]` is a unit type, except in `build [type]` where it is a building type. The same helpers resolve aliases while parsing spawn and build commands.
- Choosing a value replaces only that token. Remaining placeholders stay highlighted. Tab moves to the next placeholder and opens its picker.
- Typing, Execute, and ArrowUp/ArrowDown history behave as they do when the picker is closed.
- The picker filters when the list has at least eight values. Arrow keys, Enter and Escape work from the picker. A pointer press outside the picker closes it.
- Buttons have no shadow and no browser title tooltip. The picker list uses a hairline scrollbar. The dialog body is the only scroller for the command list.

## Manual check

1. Open the cheat console and click `[type] [amount] [party]`. The input shows that template and does not spawn anything.
2. Click `[type]`, filter to `apache`, and choose it. The input becomes `apache [amount] [party]`.
3. Choose an amount and a party, then Execute. The units spawn for that party.
4. Repeat on a narrow viewport: the template buttons and the picker are usable with a finger.

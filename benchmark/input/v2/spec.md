# Civic Works • Code for Battle abstract application benchmark v2

Write one plain strict JavaScript source file with two top-level functions,
app(request) below and play(commands) in the companion exercise. Return only
code. No imports, timers, randomness, I/O, host APIs, dependencies or Markdown.
Each call starts fresh. Use deterministic state transitions and JSON results.
Each request has a string area and the fields stated for that area. Return
the named fields directly. Use zero-based indices. Commands run in order.
Unrecognized commands are inert. Integers and arrays are small and valid
unless an invalid case is explicitly described. No combat systems.

Eight application areas worth 10 each plus the 20-point companion exercise
give 100 points. Independent field groups can earn partial credit. Architecture
guidance is advisory. Browser pixels, device APIs and real codecs are outside
the contract. Implement these abstract equivalents.

## shell
Input width, height, actions (strings). Portrait means width < 600 and
height > width. Return layout ("portrait" or "desktop"), zenButton (hidden
in portrait, boolean true when visible), hud (visible unless Zen), panel
(initially "map"), focus (initially "map"), paused (false), pauseLabel
("Resume game" when paused, "Pause game" otherwise). SETTINGS opens
"settings" with focus "tabs". AUDIO inside settings selects panel "audio"
with focus "search". ESC from either closes settings and restores focus
to "settingsButton". Z toggles Zen by keyboard at any size. PAUSE toggles
pause. Zen hides only the map HUD. Controls remain operable.

## settings
Input seed, actions. Keep a draft separate from applied seed. EDIT:n replaces
draft with integer n. APPLY commits only a changed draft and increments
regenerations from zero. REFUSE leaves changes pending. RESET cancels edits.
TOGGLE:name independently opens/closes a named section. REOPEN closes
all sections without changing draft. Return seed (applied), draft, dirty
(boolean), regenerations, open (lexically sorted array of open names). Start with no open sections and draft equal to seed.

## terrain
Input seed (nonnegative), width, height, view [left,top,w,h], courier [x,y].
Generate rows of characters. At (x,y) compute (seed+3*x+5*y)%11.
0 or 1 gives water ~, 2 gives rock #, otherwise land (a dot). Force the entire
top row and first column to land. Return rows (full terrain strings),
visible (strings clipped to intersection of view with board, no blank rows,
courier @ on top only here), and mask (at courier, sum N=1 E=2 S=4 W=8
for in-bounds neighbors matching the underlying tile). Never wrap edges.

## traffic
Input size [cols,rows], pixel [left,top] for the first tile of a horizontal
two-tile service cart, id, cells (array of [x,y,owner]), moves (string of
UDLR). Start anchor is floor((coordinate+16)/32) on each axis. Valid start.
Move one tile per letter. Both footprint tiles must stay inside and avoid
every other owner, including fixed "#" and temporary reservations. Ignore
all own entries even when the footprint overlaps its old position. A refusal
consumes a tick without moving. Return anchor [x,y], footprint [[x,y],[x+1,y]],
ticks, blocked (count) and path (array of accepted anchors excluding start).

## works
Input owner, buildings (array of [id,owner,signedPower,connectedBoolean]),
credits, actions. Positive is supply, negative demand. Ignore other owners.
SWITCH:id toggles an owned building's connection. BUY:name spends 5 credits
if affordable and queues a job with 20 units remaining. Duplicate names OK.
TICK adds one tick and serves only the FIFO head. With connected supply s and
positive demand d, work per tick is d==0 ? 10 : clamp(floor(10*s/d),1,10).
Never transfer excess work. No lost progress on rate changes. PAUSE toggles
pause, suppressing only TICK. Return credits, ticks, rate (current work per
tick), queue (array of [name,remaining]) and done (names in completion order).
Start unpaused at tick zero with empty lists.

## logistics
Input stock (units at depot), jobs (array [id,requested,readyTick] in input
order), ticks. One truck, capacity 3, initially idle. For t=1 through ticks,
first deliver any cargo due now, then if idle dispatch the earliest input
job with positive unmet demand and readyTick<=t, limited by stock, remaining
demand and capacity. Deduct stock and demand on dispatch. Delivery is due
at t+2, and the same truck can depart on that tick. Return stock, remaining
(array of demands in input order), cargo ([id,quantity,due] or null),
deliveries (array [id,quantity,arrivalTick] in arrival order).

## archive
Input current (a valid {name,coins,tiles} object with a nonempty string of
. and # tiles), files (array of strings), drop (boolean), edits (object).
Parse by content. Accept JSON with that object shape, or the compact string
C2|name|coins|runs where runs concatenates positive decimal counts without
leading zeros followed by . or # (e.g. 3.2#). Valid names are 1–12 ASCII
letters, coins are integers 0–999 (decimal digits only in C2), tiles length
1–64. Reject malformed or oversized input without partial writes. Keep valid
records in input order. Return imported (valid names, empty for drop), errors
(invalid count), active (full current object unless exactly one valid import
or a drop with any valid files, then first valid object). Make a separate
draft of active. Apply each valid name or coins edit independently. Ignore
tiles and unknown edits. Return draft, packed (C2 for draft with maximal
runs and canonical decimal integers), bytes (ASCII length of packed) and
tileCount. Never mutate the active record during edits. Do not retain extra fields when normalizing JSON.

## lifecycle
Input native, forced, online, probeFailed, ready (booleans), saved (object
with completed boolean and either stepId or legacy stepIndex), actions.
Return offline (forced or !online or probeFailed), multiplayer (inverse),
worker (browser only, i.e. !native), canStart (native or online with
effective offline false or ready cache). Tutorial IDs in order are "input",
"welcome","map","finish". Migrate legacy zero-based indices against the
old sequence without "input". Prefer a valid ID, otherwise fall back to
legacy index or "input". NEXT advances, SKIP completes, completed stays
complete. Return lesson (ID or null). DEMO starts a temporary demo, EXIT
ends it. UPDATE marks a pending update. PEER toggles peer presence. RELOAD
with a pending update and no peer records one checkpoint, consumes the
update and exits any demo, otherwise does nothing. Return demo, pending,
peer (booleans starting false), checkpoints (count) and restored (last
checkpoint's lesson ID or null). Demo never replaces the underlying lesson.

# Orchard Courier • compatibility exercise

Implement a deterministic 2D tile arcade game core as plain strict JavaScript.
Alongside app, define function play(commands). No Markdown, imports,
host APIs, timers, randomness, I/O or external dependencies. Each call starts
fresh. Return a JSON object with exactly these fields (key order irrelevant).

- x,y are integers starting at 0,0. A 5 by 4 board has origin top left.
- coins and ticks start at 0. paused and muted start false.
- fruit is an array of remaining [x,y] pairs in initial order [[2,0],[4,2]].
- rows is four strings of five characters, top to bottom. Draw dots for
  floor, # at fixed walls (1,1) and (3,2), * for fruit, @ for the courier
  on top of any other symbol.
- sounds is a chronological array of event strings emitted during this call.

Process 0 to 128 string commands in order, case sensitive.

1. P toggles pause. M toggles mute even while paused. Unknown commands
   do nothing. These operations never advance time.
2. While running, each U,D,L,R consumes one tick and attempts one tile up,
   down, left or right. Reject moves outside the board or into walls.
   A blocked move still consumes its tick. While paused ignore movement entirely.
3. On entering a fruit tile remove it permanently and earn 3 coins. Emit
   "pick" for that move, "step" for another successful move, nothing for
   blocked moves. Mute suppresses new events only.
4. SAVE replaces a single in-memory snapshot of position, coins, ticks,
   pause and remaining fruit. LOAD restores it without consuming it. Without
   a snapshot LOAD does nothing. Both work during pause, are silent and cost
   no ticks. Mute and sound history are never saved or restored.

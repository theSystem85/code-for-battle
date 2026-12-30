- [x] **Save durability and early map drop**
  Register map save-file drop handlers before the loading screen hides, commit plaintext browser saves before async compression, and await durable persistence before `saveGame` resolves.
  Spec: [browser-save-storage-compression.md](../specs/browser-save-storage-compression.md), [066-savegame-storage-dnd.md](../specs/066-savegame-storage-dnd.md)
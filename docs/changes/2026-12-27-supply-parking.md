- [x] **Space local supply ship deliveries (#1395)**
  Without a rally, eligible idle vessels can move aside and paid orders wait for clear hull space before spawning.
  Spec: none

BUG-7724eb3364c14302b8c20ba818970bb0. Single-player and local host queue only. Existing orders and hull positions reserve space. No guest accounting changes. The synchronous reservation ends with insertion into the units array. Blocked local production retries every 500 ms of simulation time. Save, replay, resync and hardware performance acceptance remain unverified. No new controls, build prerequisites, AI behavior or rendering.

The lone ship crossed from (10,20) to (32,20) in 977 ticks on the parent with zero dodge ticks. Four additional bearings also arrived with zero dodges. All five routes and a mid-trip redirection passed on the candidate. The reported loop remains unreproduced. Manual movement is unchanged.

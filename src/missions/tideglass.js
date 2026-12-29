// FEAT-0bc73cc0df9545619bd5c657e0170916
// Objectives read the restored world only when the player opens the log.
const built = type => state => state.buildings.some(b => b.owner === 'player1' && b.type === type && b.health > 0 && b.constructionFinished !== false)
const produced = type => state => state.units.some(u => u.owner === 'player1' && u.type === type && u.health > 0)
const whole = type => state => state.buildings.some(b => b.owner === 'player1' && b.type === type && b.health >= b.maxHealth && b.constructionFinished !== false)
const ambulance = state => state.units.find(u => u.type === 'ambulance' && u.owner === 'player1')
const surplus = state => state.playerPowerSupply > 0

export const chapters = [
  {
    title: 'The Last Bell',
    opening: 'Nell • The tide clock at Glassport stopped at six. My brother Kit took the last ferry to the outer islands. If we miss the next low water, he’ll have to guess the channel.',
    hint: 'Use Find to center the ambulance. Select it, then choose clear ground several squares away. Pan to explore the quay. Open the log again to check your work.',
    focus: 'ambulance',
    cues: [],
    goals: [['Move the ambulance at least three tiles from its start.', state => {
      const van = ambulance(state)
      return van && Math.hypot(van.tileX - 32, van.tileY - 34) >= 3
    }]],
    update: 'Kit • I hear the little bell on your van through the radio. Our clock isn’t broken, Nell. Every clock out here stopped together.'
  },
  {
    title: 'Lamp Street',
    opening: 'Nell • The observatory sent the time to every island. Its last reading is still inside a darkroom on Lamp Street.',
    hint: 'Open Buildings. Use the upper half of Power Plant to queue it. When ready choose open land near the yard, or drag the card there. Wait for the roof to finish.',
    focus: 'constructionYard',
    cues: ['[data-building-type="powerPlant"]'],
    goals: [['Finish a Power Plant.', built('powerPlant')]],
    update: 'Nell • Under the red lamp the chart shows a second shoreline. Someone drew it in pencil. That’s Mum’s handwriting.'
  },
  {
    title: 'Silver Silt',
    opening: 'Kit • Mum drew the channel as it used to be. We need silver from the flats to print a fresh plate.',
    hint: 'Place an Ore Refinery near the ore east of the yard. In Units queue a Harvester from the Vehicle Factory. It gathers automatically. Watch the credit counter when it unloads.',
    focus: 'vehicleFactory',
    cues: ['[data-building-type="oreRefinery"]', '[data-unit-type="harvester"]'],
    goals: [['Finish an Ore Refinery.', built('oreRefinery')], ['Produce a Harvester.', produced('harvester')]],
    update: 'Nell • The new plate fits exactly over the old one. The channel hasn’t moved. The times along the edge have.'
  },
  {
    title: 'A Broken Hand',
    opening: 'Nell • The clock’s minute hand is fine. It’s the roof over the power room that let the rain in.',
    hint: 'Find the damaged Power Plant. Choose Repair (wrench), then select the building. Repairs spend credits. Wait for a full health bar and leave repair mode.',
    focus: 'powerPlant',
    cues: ['#repairBtn'],
    goals: [['Restore the Power Plant to full health.', whole('powerPlant')]],
    update: 'Kit • Power’s back. Listen closely. There’s an extra tick between six and seven. It’s a message.'
  },
  {
    title: 'The Long Hose',
    opening: 'Kit • The relay keeper can read that pulse, but her service van is running on fumes. Can we send a fuel delivery?',
    hint: 'Build a Gas Station near the factory. In Units queue a Tanker Truck. Select it and point at the low-fuel ambulance to see the refuel cursor. Keep the station accessible for refills.',
    focus: 'ambulance',
    cues: ['[data-building-type="gasStation"]', '[data-unit-type="tankerTruck"]'],
    goals: [['Complete a Gas Station.', built('gasStation')], ['Produce a Tanker Truck.', produced('tankerTruck')]],
    update: 'Nell • The keeper remembers that rhythm. Mum used to tap it on the kitchen table when she wanted us to be quiet and listen.'
  },
  {
    title: 'Names at Roll Call',
    opening: 'Nell • The keeper’s last log lists twelve people on the sandbar. The ferry manifest lists eleven. Put a relief crew on standby.',
    hint: 'Finish a Hospital and queue an Ambulance from the Vehicle Factory. Crew indicators show missing people. An ambulance can replenish crew from a hospital. Save under a new label in Save/Load Game and select it to resume here.',
    focus: 'vehicleFactory',
    cues: ['[data-building-type="hospital"]', '[data-unit-type="ambulance"]'],
    goals: [['Open a Hospital.', built('hospital')], ['Produce an Ambulance.', produced('ambulance')]],
    update: 'Kit • Twelve is right. The keeper counted herself. She stayed at the tide gauge so we’d have a reading.'
  },
  {
    title: 'Between Two Tides',
    opening: 'Kit • From the ferry I can see the keeper’s yellow scarf across the inlet. The old causeway is showing through the water.',
    hint: 'Find the ambulance. Follow the pale street east through the water. Choose land beyond the far bank, then check the log. On a small screen pan in short stages.',
    focus: 'ambulance',
    cues: [],
    goals: [['Bring the ambulance east across the causeway to the far bank.', state => ambulance(state)?.tileX >= 42]],
    update: 'Nell • She’s safe. In her pocket is a strip of paper with a single word punched in it. “Above.”'
  },
  {
    title: 'Borrowed Light',
    opening: 'Nell • The observatory roof is drawing more power than we have. Its mirrors are trying to follow something in the sky.',
    hint: 'Read the power balance. Finish two additional Power Plants near the yard. Low power can slow construction. Keep a positive reserve before you check in.',
    focus: 'radarStation',
    cues: ['[data-building-type="powerPlant"]', '[data-building-type="powerPlant"]'],
    goals: [['Have three finished Power Plants.', state => state.buildings.filter(b => b.owner === 'player1' && b.type === 'powerPlant' && b.health > 0 && b.constructionFinished !== false).length >= 3], ['Keep power positive.', surplus]],
    update: 'Kit • I see it too. One little point blinking in daylight. Mum’s weather satellite still knows the time.'
  },
  {
    title: 'The Quiet Frequency',
    opening: 'Kit • The satellite repeats the old tide tables every minute. We need a way to tell yesterday’s water from today’s.',
    hint: 'Radar and Command are ready. Build the Technology Research Center. Use ★ → Tech center perks to inspect the research tree. In Settings → Tutorial review the voice controls. No purchase or microphone required.',
    focus: 'commandCenter',
    cues: ['[data-building-type="technologyResearchCenter"]', '[data-building-type="powerPlant"]'],
    goals: [['Complete the Technology Research Center.', built('technologyResearchCenter')], ['Keep power positive.', surplus]],
    update: 'Nell • The little pauses are dates. Mum left room in the signal for anyone to add a reading. We can write back.'
  },
  {
    title: 'A Clock for Everyone',
    opening: 'Nell • Back at Glassport, the receiver below the satellite is cracked. We need steady power and a supply of silver. Kit has one last crossing.',
    hint: 'Find and repair the Receiver Station. Add a Power Plant and produce a Harvester. Inspect the Spaceship Factory beside the receiver. The orbit link is part of the story. No launch is needed.',
    focus: 'civilianReceiverStation',
    cues: ['#repairBtn', '[data-building-type="powerPlant"]', '[data-unit-type="harvester"]'],
    goals: [['Restore the Receiver Station.', whole('civilianReceiverStation')], ['Keep the grid in surplus.', surplus], ['Produce a Harvester.', produced('harvester')]],
    update: 'Kit • Twelve ashore. Every boat in the bay is tapping the time on its bell. Nell, leave the darkroom door open. I’m coming home to draw tomorrow’s line.'
  }
].map((chapter, index) => ({ ...chapter, id: 'tideglass-' + String(index + 1).padStart(2, '0') }))

const indices = new Map(chapters.map((chapter, i) => [chapter.id, i]))

export function chapterIndex(state) {
  return state?.playerCount === 1 && state.humanPlayer === 'player1' && state.currentSessionId === state.mapSeed
    ? indices.get(state.mapSeed) ?? -1 : -1
}

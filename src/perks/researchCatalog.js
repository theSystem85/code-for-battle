const projects = [
  ['tc.foundation', 'Research Program', 2, [], 'Open the advanced research branches.', []],
  ['tc.autonomy', 'Autonomous Systems', 3, ['tc.foundation'], 'Unlock the Drone Factory and AI Center blueprints.', [
    ['droneFactory', 'Drone Factory', 'drone_factory_sidebar'],
    ['aiCenter', 'AI Center', 'ai_center_sidebar']
  ]],
  ['tc.orbit', 'Orbital Engineering', 4, ['tc.foundation'], 'Unlock the Rocket Launch Base and Spaceship Factory blueprints.', [
    ['rocketLaunchBase', 'Rocket Launch Base', 'rocket_launch_base_sidebar'],
    ['spaceshipFactory', 'Spaceship Factory', 'spaceship_factory_sidebar']
  ]],
  // FEAT-36d89a5c21d244fe85edf2ac2c19b292 (#1405) / FEAT-c95624c1df0b4e4191cb9a3ac31edec0 (#1406):
  // the purely abstract civilian orbital payloads unlock individually under
  // Orbital Engineering. They reuse the existing tc.orbit badge art; no new or
  // regenerated images. Descriptive, non-brand names per
  // docs/civilian-orbital-artwork-naming.md.
  ['tc.orbit.solar', 'Civilian Solar Array', 2, ['tc.orbit'], 'Unlock the fictional civilian solar array and receiver station. Standalone civilian capacity; no shared power-grid or combat linkage.', [
    ['civilianSolarArray', 'Civilian Solar Array', 'orbital_solar_array_sidebar'],
    ['civilianReceiverStation', 'Civilian Receiver Station', 'civilian_receiver_station_sidebar']
  ], 'images/perks/tc.orbit.webp'],
  ['tc.orbit.compute', 'Civilian Compute Station', 2, ['tc.orbit'], 'Unlock the fictional civilian compute-station orbital payload. Abstract display-only capacity; no combat, reconnaissance or engineering linkage.', [
    ['civilianComputeStation', 'Civilian Compute Station', 'orbital_compute_station_sidebar']
  ], 'images/perks/tc.orbit.webp'],
  ['tc.orbit.observation', 'Civilian Earth Observation', 3, ['tc.orbit'], 'Unlock a fictional civilian Earth observation payload. Owned count and abstract observation capacity are display only; no map visibility or operational surveillance.', [
    ['civilianEarthObservation', 'Civilian Earth Observation', 'orbital_earth_observation_sidebar']
  ], 'images/perks/tc.orbit.webp'],
  ['tc.orbit.broadband', 'Civilian Broadband Relay', 2, ['tc.orbit'], 'Unlock a fictional civilian broadband relay payload. Owned count and abstract bandwidth are display only; no operational command or control linkage.', [
    ['civilianBroadbandRelay', 'Civilian Broadband Relay', 'orbital_broadband_relay_sidebar']
  ], 'images/perks/tc.orbit.webp'],
  ['tc.aerospace', 'Aerospace Engineering', 3, ['tc.foundation'], 'Reserved for flight drones.', []]
]

export const RESEARCH_PERK_CATALOG = projects.map(([id, name, cost, prerequisites, summary, blueprints, badge = `images/perks/${id}.webp`]) => ({
  id, name, cost, summary, tree: 'research', lane: prerequisites.length ? 'research' : 'start',
  requires: { all: prerequisites }, badge, manualAnchor: 'technology-research-center',
  howTo: 'Right-click or touch and hold your Technology Research Center, then choose Research Perks.',
  unlocks: { conditions: [], effects: [], options: [] },
  blueprints: blueprints.map(([type, name, image]) => ({ type, name, image }))
}))

// Keep Aerospace Engineering in the catalog for existing saves and replays.
export const RESEARCH_PERKS = RESEARCH_PERK_CATALOG.filter(perk => perk.id !== 'tc.aerospace')

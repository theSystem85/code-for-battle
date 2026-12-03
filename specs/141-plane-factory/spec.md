# Plane Factory

FEAT-4bf584a2341b80cf57d44d426138b599 · FEAT-bd8ce229e5bf43beaeba97224230a839

The Plane Factory is the aircraft assembly Hangar. An owned, living Helipad or Airstrip unlocks it, together with the standard construction requirements.

| Footprint | Cost | Power draw | HP | Armor | Limit |
| --- | ---: | ---: | ---: | ---: | ---: |
| 3×3 | $5,500 | 120 | 500 | 2 | 1 per player |

| Aircraft | Direct production | Hangar production and delivery |
| --- | --- | --- |
| Apache | Helipad or Airstrip | 3× speed. Flies to an available Helipad or Airstrip. |
| F-22 Raptor | Airstrip | 3× speed. Taxis on a paved route to the Airstrip. |
| F-35 | | 3× speed. Flies to an available Airstrip or Helipad. |
| C-5 Galaxy | | 3× speed. Needs a clear apron and a paved taxi route to compatible Airstrip parking. |

The sidebar prefers the Hangar when available. Choose a specific production facility from its map production menu to build there. Direct production uses normal speed and waits for a spot if the facility is full. The scripted opponent can deploy its opening Apache from its Helipad before constructing a Hangar. The Apache's existing target selection prioritizes undefended harvesters and construction yards.

## Planning the connection

Place or plan a Hangar with an owned Airstrip on the map. Missing street tiles appear as gold outlines from the F-22 rollout point to the Airstrip. Once the Hangar is placed, accept **Queue connecting street** to add paid Street blueprints to normal production, or choose **Build manually**. The prompt names the F-22 Raptor and C-5 Galaxy and explains the C-5 apron requirement. The preview targets the F-22's exit route. A C-5 apron in a different spot can need a separate spur. Placement warns when a route cannot be suggested or an Airstrip is absent.

Routing runs on placement input when the cursor changes tiles, plus placement and confirmation. The frame loop checks a cached plan only while placing a Hangar. It draws one viewport-culled stroke per visible missing tile at the existing DPR. It adds no per-entity work or scaled-area translucent fill. The existing per-lane aircraft progress lookup now uses one building pass with no temporary candidate array, and parking checks run only while an aircraft is ready to spawn. Hardware validation of 60 presented FPS remains pending under the repository performance protocol.

Patrick approved map option 4 and sidebar option 5 on 2026-11-21. [Map sprite](../../public/images/map/buildings/plane_factory_open_hangar_map.webp) · [Build button](../../public/images/sidebar/plane_factory_sidebar.webp)

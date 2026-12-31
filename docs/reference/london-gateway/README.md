# DP World London Gateway | Terminal Twin research and build brief

**Stanford-le-Hope, Essex, UK · Thames Estuary · 31 December 2026**  
**Reference scenario:** four working berths, 39 automated modules, two operational rail areas. Keep future construction separately switchable.

Prepared by an AI from public operator, contractor, equipment supplier and port authority material, with a read-only review of MrCull/shipping-container-sims. This is a technical handover for the developer or coding AI. Recheck the branch before editing. Use your judgement on implementation. No internal operating manual, survey, dispatch data or live equipment register was available.

**Evidence key** • **Published** means a source states it. **Legacy** means documented for an earlier phase. **Derived** means arithmetic or a reasoned interpretation. **Sim** means a proposed setting or behaviour that needs validation. Numbers in square brackets refer to the source index. The diagrams show relationships, not surveyed routes.

## How to use this pack

Start with the [flow diagram](operations/Flows.md) and [orientation drawing](scene/Orientation.svg). Use the topic files below as needed. This is research for a coding AI. No source files or terminal presets are installed by extracting the archive.

| Task | Read first | Related evidence |
|---|---|---|
| Choose the reference phase | [Inventory](terminal/Inventory.md) | [Expansion](terminal/Expansion.md) |
| Place the terminal | [Layout](terminal/Layout.md) | [Trial geometry and inventory JSON](data/Reference.json) |
| Model ship moves | [Quay cranes and carriers](operations/Quay.md) | [Flow diagram](operations/Flows.md) |
| Handle HGVs | [Road and yard](operations/Road-and-yard.md) | [Special cargo](operations/Special-cargo.md) |
| Handle trains | [Two rail areas](operations/Rail.md) | [Cassette circuit](operations/Cassettes.md) |
| Build the backdrop | [Buildings](scene/Buildings.md) | [Terrain and river](scene/Terrain.md) · [Viewpoints](scene/Views.md) |
| Connect to the repo | [Engine and presets](simulation/Repo.md) | [Scenery API](simulation/Scenery.md) |
| Prove the result | [Calibration](simulation/Calibration.md) | [Acceptance tests](simulation/Tests.md) |
| Resolve contradictions | [Review notes](sources/Review.md) | [41 sources](sources/Index.md) |

**Recommended first milestone.** Run a small fixture in which a road truck and a cassette compete for one landside ASC. Let the tractor leave the loaded cassette while the rail crane is busy. Check that the HGV can be served, the platform remains occupied and the container is counted exactly once. Then scale up.

**Visual target.** The estuary is wide and the surrounding land low. Make the low Kent shore, east jetty and tank farm, western marshes, terminal cranes and long warehouse roofs recognisable before adding fine props. The drawing shows relative placement. No georeferenced survey or third-party photo files are included.

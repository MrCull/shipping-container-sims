# Realistic equipment

Read this before you add or redraw anything that stands for a real machine in a 3D scene: a crane, vehicle, locomotive, wagon, ship, spreader or fixed plant. **All equipment should look realistic**, close up as well as from afar. A person who works with the machine should recognise it.

## Before you build

1. **Name one real machine**: maker and type, one that does this job in this place (at a Spanish terminal, a locomotive that hauls freight in Spain). Write the name in the module's header comment or the asset's sidecar. "A typical diesel" cannot be checked against anything.
2. **Get its measures**: length, width, height, wheelbase, wheel diameter and the spacing of its main parts, each with its source. Mark a value you estimated as an estimate.
3. **Collect pictures** of it from the front, the side, three-quarters and above, and of its joints. Look first in `docs/reference/tti-algeciras/` and `knowledge-base/images/tti-algeciras-sts/cc0/` (STS cranes). Commit a photo the user uploads (`docs/reference/README.md`); one you found yourself stays out unless its licence allows it.
4. **Look for a finished model first**: `available-media/`, then free downloads. A good model with textures beats one built from boxes. Record its title, author, link and licence.

## What makes it real

- **Shape:** the outline is the machine's own, with its slopes, rounded edges, recesses and overhangs. No large side is a single flat sheet: it has doors, seams, ribs, grilles, bolts.
- **What the crew uses:** lights, wipers, mirrors, handrails, steps, ladders, door handles, horns, visible seats in a cab with glass.
- **Running gear:** whole wheels, frames, springs, axle boxes, brakes, hoses, tanks.
- **Markings:** number, operator or maker lettering, load and warning marks, a livery of more than one colour.
- **Wear:** dirt and rust where they gather, on running gear, below edges and around exhausts, not an even noise.
- **Joints:** every part touches what holds it, and vehicles that run together are coupled. Nothing floats, and nothing cuts through its neighbour.
- **What it stands on:** track, paving and shadows get the same care.
- **Movement:** the parts that move on the real machine move here, from the same pivots.

## How to judge it

1. Take pictures at a person's eye height: the whole machine, then each end, the side, the running gear and every joint from about 5 to 15 m. Add one from the distance it is usually seen at.
2. Put each beside a photo of the named machine taken from the same side. List what differs, worst first, and fix the list. Repeat until what is left is small.
3. Without a photo, compare with its written description and measures, and say in the pull request that no photo was used.
4. Show the close-ups in the pull request, not only the view from afar.

**It is not done while it still looks like plain boxes**, whatever the tests say. It is also not done when you can only name the type because of its colour or its label.

## Staying within budget

Detail belongs close up. Give each machine a plainer level for the distance, share geometry and materials between copies, and put fine detail in textures or shaders. If the triangle limit is in the way, take detail from the far level first; do not leave the near level plain.

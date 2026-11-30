// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { collectorBench } from "../M30-collector/fixture";
import { stage as collector } from "../M30-collector";
import { MARBLE } from "../../constants";
import { stageLayout } from "../../layout";
import { RAIL, RAIL_SEAT } from "../../rail";

/** Isolate the downstream failure: no M29 geometry or moving parts participate. */
it("the collector accepts fifty rolling arrivals at its port speed limits without M29 present", async () => {
  const b = await collectorBench();
  try {
    b.run(60);
    const arrival = stageLayout("M29").arrival;
    // The contact point on the two round rails is above the marble's bottom.
    const rollingRadius = RAIL_SEAT * MARBLE.radius / (MARBLE.radius + RAIL.rodRadius);
    for (let pair = 0; pair < 25; pair++) {
      for (let j = 0; j < arrival.group; j++) {
        const speed = (pair + j) % 2 ? 0.3 : 0.8;
        b.add(collector.entry.position, speed);
        // Initial conditions only; the bench and collector move the marble by physics thereafter.
        b.balls.at(-1)!.handle.body.setAngvel({ x: 0, y: 0, z: -speed / rollingRadius }, true);
        b.run(j === 0 ? arrival.spread : arrival.spacing - arrival.spread);
      }
    }
    b.run(stageLayout("M30").worstCase + 1);
    const undelivered = b.balls.filter((ball) => !ball.done).map((ball) => ({
      id: ball.handle.id,
      lost: ball.tracker.lostMarbles(),
      passes: ball.tracker.passes(),
    }));
    expect(undelivered).toEqual([]);
  } finally {
    b.world.free();
  }
});

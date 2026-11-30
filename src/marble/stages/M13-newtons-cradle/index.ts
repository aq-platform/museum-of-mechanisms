import { stageLayout } from "../../layout";
import type { StageDefinition } from "../../types";
import { createRelay, WAITING } from "./relay";

const plan = stageLayout("M13");

/** M13; spec §5, R01, R07, R10, R14, R16, R17, R22, R28, R30. */
export const stage: StageDefinition = {
  id: "M13",
  entry: plan.entry,
  exit: plan.exit,
  volumes: plan.volumes,
  holdZones: plan.holdZones,
  initialMarbles: [WAITING],
  plate: { position: { x: -2.8, y: 5.6, z: 2.35 }, yaw: 0 },
  sound: { pass: { preset: "chime", pitch: 1.63, gain: 0.45 } },
  create: createRelay,
};

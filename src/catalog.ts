/** The fixed list of 40 exhibits and 30 marble machine stages (spec sections 4 and 5). */

export interface ExhibitDef {
  readonly id: string;
  readonly name: string;
  /** Index into the five halls, 0 to 4. */
  readonly hall: number;
  readonly showpiece: boolean;
}

export interface StageDef {
  readonly id: string;
  readonly name: string;
}

const EXHIBIT_NAMES: readonly string[] = [
  "Anchor escapement and pendulum",
  "Verge and foliot",
  "Grasshopper escapement",
  "Fusee and mainspring",
  "Going train with hands",
  "Count-wheel striking clock",
  "Tourbillon",
  "Geared orrery",
  "Spur gear train",
  "Planetary gearset",
  "Open differential",
  "Worm drive",
  "Geneva drive",
  "Strain-wave (harmonic) drive",
  "Five-speed manual gearbox",
  "Belt CVT",
  "Four-bar linkage explorer",
  "Straight-line linkages",
  "Jansen walker",
  "Slider-crank and scotch yoke",
  "Universal joints",
  "Pantograph",
  "Cam and follower set",
  "Hoberman sphere",
  "Beam engine with centrifugal governor",
  "Four-stroke inline-four cutaway",
  "Beta Stirling engine",
  "Wankel rotary engine",
  "Archimedes screw",
  "Hydraulic press",
  "Water wheel and trip hammer",
  "Walschaerts valve gear",
  "Pascaline",
  "Difference engine section",
  "Antikythera mechanism",
  "Jacquard loom",
  "Music box",
  "Marble binary adder",
  "Rotor cipher machine",
  "Writing automaton",
];

const STAGE_NAMES: readonly string[] = [
  "Chain lift",
  "Spiral descent",
  "Tipping divider",
  "Xylophone stairs",
  "Loop-the-loop",
  "Galton board",
  "Vortex funnel",
  "Zigzag ladder",
  "Pendulum gate",
  "Archimedes screw lift",
  "Seesaw accumulator",
  "Trampolines",
  "Newton's cradle relay",
  "Wave track",
  "Stepped lift",
  "Binary counter",
  "Cup wheel",
  "Jump",
  "Wire slalom",
  "Domino trigger",
  "Catapult",
  "Bell tree",
  "Corkscrew lift",
  "Pinball field",
  "Ferris lift",
  "Brachistochrone race",
  "Maze drum",
  "Switchyard",
  "Hammer and gong",
  "Collector and return",
];

const SHOWPIECES: ReadonlySet<string> = new Set(["E08", "E15", "E19", "E28", "E32", "E35", "E36", "E40"]);

const pad = (n: number): string => String(n).padStart(2, "0");

export const EXHIBITS: readonly ExhibitDef[] = EXHIBIT_NAMES.map((name, i) => {
  const id = `E${pad(i + 1)}`;
  return { id, name, hall: Math.floor(i / 8), showpiece: SHOWPIECES.has(id) };
});

export const STAGES: readonly StageDef[] = STAGE_NAMES.map((name, i) => ({ id: `M${pad(i + 1)}`, name }));

export const EXHIBIT_COUNT = 40;
export const STAGE_COUNT = 30;
export const TOUR_STOP_COUNT = 74;

const BY_ID = new Map<string, ExhibitDef | StageDef>();
for (const e of EXHIBITS) BY_ID.set(e.id, e);
for (const s of STAGES) BY_ID.set(s.id, s);

export function isExhibitId(id: string): boolean {
  return /^E\d\d$/.test(id) && BY_ID.has(id);
}

export function isStageId(id: string): boolean {
  return /^M\d\d$/.test(id) && BY_ID.has(id);
}

/** The English catalog name of an exhibit or stage, or undefined for an unknown id. */
export function catalogName(id: string): string | undefined {
  return BY_ID.get(id)?.name;
}

export function exhibitDef(id: string): ExhibitDef | undefined {
  const d = BY_ID.get(id);
  return d !== undefined && "hall" in d ? d : undefined;
}

/** Parses a tour stop id "T00" to "T73" into its number, or null. */
export function parseTourStop(id: string): number | null {
  const m = /^T(\d\d)$/.exec(id);
  if (m === null) return null;
  const n = Number(m[1]);
  return n < TOUR_STOP_COUNT ? n : null;
}

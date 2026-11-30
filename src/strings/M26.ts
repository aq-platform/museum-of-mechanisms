const placardEn =
  "Two marbles wait at the top of two tracks that share both ends: a straight ramp, and a cycloid, the curve a point on a rolling wheel traces. When a pair is ready the gates open together. The straight ramp is the shortest way down, yet the steeper start of the cycloid makes marbles gather speed sooner, so the cycloid wins. A brass pennant rises over the winner.";
const placardEs =
  "Dos canicas esperan arriba en dos pistas con los mismos extremos: una rampa recta y una cicloide, la curva que traza un punto de una rueda que rueda. Cuando la pareja está lista, las compuertas se abren a la vez. La rampa recta es el camino más corto, pero el arranque más inclinado de la cicloide hace que las canicas ganen velocidad antes, y gana la cicloide. Un banderín de latón sube sobre la ganadora.";

export const en = {
  name: "Brachistochrone race",
  placard: placardEn,
  summary: "Paired marbles race down a cycloid and a straight ramp with shared endpoints; the cycloid wins.",
};

export const es: Record<keyof typeof en, string> = {
  name: "Carrera braquistócrona",
  placard: placardEs,
  summary: "Dos canicas compiten por una cicloide y una rampa recta con los mismos extremos; gana la cicloide.",
};

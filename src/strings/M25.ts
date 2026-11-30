const placardEn =
  "Four gondolas hang from a wheel that turns in quarter steps. At the bottom a gate lets a marble roll into the cradle waiting there, and the wheel then carries it round. Because each gondola hangs from its own pivot, its rail stays level all the way up. At the top the cradle tips, a pin lifts, and the marble rolls out onto the exit rail two metres higher than it came in.";
const placardEs =
  "Cuatro góndolas cuelgan de una rueda que gira a saltos de un cuarto de vuelta. Abajo, una compuerta deja que una canica ruede hasta la cuna que espera allí, y la rueda se la lleva. Como cada góndola cuelga de su propio pivote, su carril permanece horizontal durante todo el ascenso. Arriba la cuna se inclina, se eleva un pasador y la canica sale rodando hacia el carril de salida, dos metros más alta que al entrar.";

export const en = {
  name: "Ferris lift",
  placard: placardEn,
  summary: "A wheel of gondolas carries marbles up 2 m and tips them out at the top.",
};

export const es: Record<keyof typeof en, string> = {
  name: "Noria elevadora",
  placard: placardEs,
  summary: "Una rueda de góndolas sube las canicas 2 m y las vuelca en lo alto.",
};

const placardEn =
  "A marble leaves the entry rail tangentially onto the wall of a brass funnel. Gravity pulls it down the slope, while its sideways speed keeps it circling the axis. Friction slowly takes that sideways motion away, so the circles shrink and the marble spins faster, as water does above a drain. After at least three orbits it drops through the centre.";
const placardEs =
  "Una canica sale del riel de entrada y pasa tangencialmente a la pared de un embudo de latón. La gravedad la tira hacia abajo por la pendiente, mientras su velocidad lateral la mantiene girando alrededor del eje. El rozamiento le quita poco a poco ese movimiento lateral, así que los círculos se encogen y la canica gira más rápido, como el agua sobre un desagüe. Tras al menos tres órbitas cae por el centro.";

export const en = {
  name: "Vortex funnel",
  placard: placardEn,
  summary: "A marble spirals down a brass funnel, making at least three orbits before it drops through the centre.",
};

export const es: Record<keyof typeof en, string> = {
  name: "Embudo vórtice",
  placard: placardEs,
  summary: "Una canica baja en espiral por un embudo de latón y da al menos tres órbitas antes de caer por el centro.",
};

const placardEn =
  "A pendulum swings under a brass anchor, and each time it passes the vertical the anchor frees one tooth edge of the escape wheel. The wheel gains half a tooth pitch per beat, so it advances one full tooth every period. The swing time depends on the pendulum's length and on gravity alone, not on how far it swings. Change the length or visit another world and watch the tick slow or quicken.";
const placardEs =
  "Un péndulo oscila bajo un áncora de latón y, cada vez que pasa por la vertical, el áncora libera el borde de un diente de la rueda de escape. La rueda gana medio paso de diente en cada pulso, así que avanza un diente completo en cada período. El tiempo de oscilación depende solo de la longitud del péndulo y de la gravedad, no de cuánto se abre. Cambia la longitud o el mundo y oye cómo cambia el tictac.";

export const en = {
  name: "Anchor escapement and pendulum",
  placard: placardEn,
  origin: "Robert Hooke and William Clement, London",
  era: "About 1670",
  summary: "A pendulum paces an anchor escapement that lets the wheel advance one tooth per swing period.",
  "control.length": "Pendulum length",
  "control.body": "Gravity of",
  "option.body.earth": "Earth",
  "option.body.moon": "Moon",
  "option.body.mars": "Mars",
  "readout.length": "Length",
  "readout.period": "Measured period",
  "readout.theoreticalPeriod": "Period from 2π√(L/g)",
  "readout.teethAdvanced": "Teeth advanced",
  "part.pendulum": "Pendulum rod",
  "part.bob": "Bob",
  "part.anchor": "Anchor",
  "part.escapeWheel": "Escape wheel",
  "part.case": "Glass front",
  "part.pallets": "Pallets",
};

export const es: Record<keyof typeof en, string> = {
  name: "Escape de áncora y péndulo",
  placard: placardEs,
  origin: "Robert Hooke y William Clement, Londres",
  era: "Hacia 1670",
  summary: "Un péndulo marca el escape de áncora, que deja avanzar la rueda un diente por período de oscilación.",
  "control.length": "Longitud del péndulo",
  "control.body": "Gravedad de",
  "option.body.earth": "la Tierra",
  "option.body.moon": "la Luna",
  "option.body.mars": "Marte",
  "readout.length": "Longitud",
  "readout.period": "Período medido",
  "readout.theoreticalPeriod": "Período según 2π√(L/g)",
  "readout.teethAdvanced": "Dientes avanzados",
  "part.pendulum": "Varilla del péndulo",
  "part.bob": "Lenteja",
  "part.anchor": "Áncora",
  "part.escapeWheel": "Rueda de escape",
  "part.case": "Frente de cristal",
  "part.pallets": "Paletas",
};

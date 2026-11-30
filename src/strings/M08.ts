const placardEn =
  "Six brass ramps stand side by side, each sloping the opposite way to the one before. The steel marble rolls down a ramp, drops onto a tray, curls through a half circle and sets off back down the next, so it reverses direction on every ramp. Each drop turns downward speed into a ringing note, so the ladder carries the marble down without any brake.";
const placardEs =
  "Seis rampas de latón se alinean una junto a otra, cada una inclinada en sentido contrario a la anterior. La canica de acero baja rodando por una rampa, cae sobre una bandeja, da media vuelta y vuelve a bajar por la siguiente, de modo que invierte su sentido en cada rampa. Cada caída convierte la velocidad vertical en una nota sonora, así que la escalera baja la canica sin ningún freno.";

export const en = {
  name: "Zigzag ladder",
  placard: placardEn,
  summary: "The marble rolls down six ramps in turn, reversing direction on each and ringing a note at every drop.",
};

export const es: Record<keyof typeof en, string> = {
  name: "Escalera en zigzag",
  placard: placardEs,
  summary: "La canica baja por seis rampas por turno, invierte su sentido en cada una y hace sonar una nota en cada caída.",
};

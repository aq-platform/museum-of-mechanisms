const placardEn =
  "A steel marble rolls down a rail that rises and falls five times. Gravity pays for each climb: the drop before every crest gives the marble just enough speed to cross it. On a rail the marble spins as it rolls, so it needs more energy than if it slid. A flyball governor beside the track spreads its brass balls as the marble speeds up and holds it below the speed the next stage accepts.";
const placardEs =
  "Una canica de acero rueda por un riel que sube y baja cinco veces. La gravedad paga cada subida: la caída previa a cada cresta le da la velocidad justa para cruzarla. En un riel la canica gira al rodar y necesita más energía que si se deslizara. Un regulador de bolas junto a la pista abre sus bolas de latón cuando la canica acelera y la mantiene por debajo de la velocidad que admite la siguiente etapa.";

export const en = {
  name: "Wave track",
  placard: placardEn,
  summary: "A rail with five undulations that a marble crosses on the energy of its own fall, watched by a flyball governor.",
};

export const es: Record<keyof typeof en, string> = {
  name: "Pista ondulada",
  placard: placardEs,
  summary: "Un riel con cinco ondulaciones que la canica cruza con la energía de su propia caída, vigilado por un regulador de bolas.",
};

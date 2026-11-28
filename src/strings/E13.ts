const placardEn =
  "A steady crank carries a small pin round a circle. Once per turn the pin slips into a slot of the six-slot wheel and swings it through exactly one sixth of a turn, then leaves. For the rest of the turn a rounded locking disc holds the wheel still, so it cannot drift or be pushed. Film projectors and watches use this trick to turn steady motion into precise steps.";
const placardEs =
  "Una manivela constante lleva un pequeño perno en círculo. Una vez por vuelta, el perno entra en una ranura de la rueda de seis ranuras y la hace girar exactamente una sexta parte de vuelta; después sale. Durante el resto de la vuelta, un disco de bloqueo redondeado mantiene la rueda inmóvil, de modo que no puede desviarse ni empujarse. Los proyectores de cine y los relojes usan este truco para convertir un giro continuo en pasos precisos.";

export const en = {
  name: "Geneva drive",
  placard: placardEn,
  origin: "Swiss watchmakers of the Geneva region; used in film projectors from the 1890s",
  era: "19th century",
  summary: "A six-slot wheel that steps 60° for every turn of its crank and is locked between steps.",
  "control.speed": "Crank speed",
  "control.reverse": "Reverse crank",
  "readout.inputSpeed": "Crank speed",
  "readout.outputSpeed": "Wheel speed",
  "readout.lastTurnAdvance": "Wheel advance per turn",
  "readout.indexCount": "Steps made",
  "part.driver": "Crank arm",
  "part.pin": "Drive pin",
  "part.wheel": "Slotted wheel",
  "part.slotLining": "Slot marker",
  "part.lockingDisc": "Locking disc",
  "part.baseplate": "Mounting board",
  "part.casing": "Glass cover",
};

export const es: Record<keyof typeof en, string> = {
  name: "Cruz de Malta",
  placard: placardEs,
  origin: "Relojeros suizos de la región de Ginebra; usada en proyectores de cine desde la década de 1890",
  era: "Siglo XIX",
  summary: "Una rueda de seis ranuras que avanza 60° por cada vuelta de su manivela y queda bloqueada entre pasos.",
  "control.speed": "Velocidad de la manivela",
  "control.reverse": "Invertir manivela",
  "readout.inputSpeed": "Velocidad de la manivela",
  "readout.outputSpeed": "Velocidad de la rueda",
  "readout.lastTurnAdvance": "Avance de la rueda por vuelta",
  "readout.indexCount": "Pasos dados",
  "part.driver": "Brazo de la manivela",
  "part.pin": "Perno motor",
  "part.wheel": "Rueda ranurada",
  "part.slotLining": "Marca de ranura",
  "part.lockingDisc": "Disco de bloqueo",
  "part.baseplate": "Tablero de montaje",
  "part.casing": "Cubierta de cristal",
};

const placardEn =
  "Turn the crank and the gears spin a tilted helical screw inside its trough. The foot of the screw scoops a pocket of water from the lower tank on every turn, and each pocket climbs one pitch per turn until it spills into the upper tank. A pipe lets the water run back down. Turn faster and more pockets arrive each second, so the flow grows in step with the rotation.";
const placardEs =
  "Gira la manivela y los engranajes hacen girar un tornillo helicoidal inclinado dentro de su canal. El pie del tornillo recoge una bolsa de agua del depósito inferior en cada vuelta, y cada bolsa sube un paso por vuelta hasta verterse en el depósito superior. Una tubería devuelve el agua hacia abajo. Si giras más rápido llegan más bolsas por segundo, así que el caudal crece al ritmo del giro.";

export const en = {
  name: "Archimedes screw",
  placard: placardEn,
  origin: "Archimedes of Syracuse, described by Vitruvius",
  era: "About 250 BCE",
  summary: "A turning helical screw lifts water from a lower tank to an upper one, and the flow rises in step with its rotation.",
  "control.crankSpeed": "Crank speed",
  "control.tilt": "Screw tilt",
  "control.immersion": "Foot under water",
  "readout.rotationSpeed": "Screw rotation",
  "readout.flowRate": "Flow rate",
  "readout.liftHeight": "Lift height",
  "part.screw": "Helical flight",
  "part.shaft": "Central shaft",
  "part.trough": "Trough",
  "part.lowerTank": "Lower tank",
  "part.upperTank": "Upper tank",
  "part.water": "Particle water",
  "part.returnPipe": "Return pipe",
  "part.gears": "Gear pair",
  "part.crank": "Hand crank",
  "part.support": "Supports",
};

export const es: Record<keyof typeof en, string> = {
  name: "Tornillo de Arquímedes",
  placard: placardEs,
  origin: "Arquímedes de Siracusa, descrito por Vitruvio",
  era: "Hacia el 250 a. C.",
  summary: "Un tornillo helicoidal que gira eleva agua de un depósito inferior a uno superior, y el caudal crece con su giro.",
  "control.crankSpeed": "Velocidad de la manivela",
  "control.tilt": "Inclinación del tornillo",
  "control.immersion": "Pie bajo el agua",
  "readout.rotationSpeed": "Giro del tornillo",
  "readout.flowRate": "Caudal",
  "readout.liftHeight": "Altura de elevación",
  "part.screw": "Espira helicoidal",
  "part.shaft": "Eje central",
  "part.trough": "Canal",
  "part.lowerTank": "Depósito inferior",
  "part.upperTank": "Depósito superior",
  "part.water": "Agua de partículas",
  "part.returnPipe": "Tubería de retorno",
  "part.gears": "Pareja de engranajes",
  "part.crank": "Manivela",
  "part.support": "Soportes",
};

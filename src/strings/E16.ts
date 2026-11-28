const placardEn =
  "Two pulleys, each made of a pair of cones, carry one belt. Squeeze the cones together on one shaft and the belt climbs to a wider track; open them on the other and it sinks. The belt is never slack and never stretched, because one side gains exactly the length the other gives up. The ratio slides smoothly from half to double, with no gears to change. Open the cutaway to see the screw that moves the cones.";
const placardEs =
  "Dos poleas, cada una formada por un par de conos, llevan una sola correa. Si se juntan los conos de un eje, la correa sube a una pista más ancha; si se abren los del otro, se hunde. La correa nunca queda floja ni tensa de más, porque un lado gana justo la longitud que cede el otro. La relación pasa sin saltos de la mitad al doble. Abre el corte para ver el tornillo que mueve los conos.";

export const en = {
  name: "Belt CVT",
  placard: placardEn,
  origin: "Variable-pitch pulley drives such as Milton Reeves' of 1896; rubber-belt cars by DAF in the Netherlands",
  era: "1896 to 1958",
  summary: "Two cone pulleys and one belt of fixed length give any ratio from 0.5 to 2.",
  "control.ratio": "Ratio",
  "control.sweep": "Sweep the ratio",
  "control.inputSpeed": "Input speed",
  "readout.ratio": "Ratio",
  "readout.outputSpeed": "Output speed",
  "readout.driveRadius": "Input belt radius",
  "readout.drivenRadius": "Output belt radius",
  "readout.beltLength": "Belt length",
  "part.drivePulley": "Input pulley",
  "part.drivenPulley": "Output pulley",
  "part.belt": "Belt",
  "part.inputShaft": "Input shaft",
  "part.outputShaft": "Output shaft",
  "part.shiftScrew": "Shift screw",
  "part.casing": "Glass case",
};

export const es: Record<keyof typeof en, string> = {
  name: "Variador de correa",
  placard: placardEs,
  origin: "Poleas de paso variable como las de Milton Reeves de 1896; coches con correa de goma de DAF, en los Países Bajos",
  era: "De 1896 a 1958",
  summary: "Dos poleas cónicas y una correa de longitud fija dan cualquier relación de 0,5 a 2.",
  "control.ratio": "Relación",
  "control.sweep": "Recorrer la relación",
  "control.inputSpeed": "Velocidad de entrada",
  "readout.ratio": "Relación",
  "readout.outputSpeed": "Velocidad de salida",
  "readout.driveRadius": "Radio de la correa en la entrada",
  "readout.drivenRadius": "Radio de la correa en la salida",
  "readout.beltLength": "Longitud de la correa",
  "part.drivePulley": "Polea de entrada",
  "part.drivenPulley": "Polea de salida",
  "part.belt": "Correa",
  "part.inputShaft": "Eje de entrada",
  "part.outputShaft": "Eje de salida",
  "part.shiftScrew": "Tornillo de ajuste",
  "part.casing": "Vitrina",
};

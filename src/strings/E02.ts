const placardEn =
  "Before the pendulum, clocks kept time with a verge and foliot. A weight turns the crown wheel, and two small pallets on a vertical shaft let one tooth pass at a time, pushing the foliot first one way and then the other. Slide the two weights outward and the foliot becomes harder to turn, so each swing takes longer and the clock runs slow. Move them inward and it hurries.";
const placardEs =
  "Antes del péndulo, los relojes medían el tiempo con un verge y un foliot. Un peso hace girar la rueda de corona, y dos pequeñas paletas en un eje vertical dejan pasar un diente cada vez, empujando el foliot primero hacia un lado y luego hacia el otro. Si deslizas las dos pesas hacia fuera, el foliot cuesta más de girar, cada vaivén dura más y el reloj se atrasa. Si las acercas al eje, se adelanta.";

export const en = {
  name: "Verge and foliot",
  placard: placardEn,
  origin: "Medieval European clockmakers",
  era: "Late 13th century",
  summary: "A crown wheel pushes two pallets in turn; foliot weights set the beat.",
  "control.weightRadius": "Weight position",
  "control.driveTorque": "Drive weight pull",
  "readout.beatRate": "Beat rate",
  "readout.weightRadius": "Weight distance from shaft",
  "readout.driveTorque": "Crown wheel torque",
  "readout.ticks": "Beats counted",
  "part.foliot": "Foliot bar",
  "part.weights": "Foliot weights",
  "part.verge": "Verge shaft",
  "part.pallets": "Pallets",
  "part.crownWheel": "Crown wheel",
  "part.frame": "Wooden frame",
  "part.casing": "Glass case",
};

export const es: Record<keyof typeof en, string> = {
  name: "Verge y foliot",
  placard: placardEs,
  origin: "Relojeros medievales europeos",
  era: "Finales del siglo XIII",
  summary: "Una rueda de corona empuja dos paletas por turnos; las pesas del foliot fijan el compás.",
  "control.weightRadius": "Posición de las pesas",
  "control.driveTorque": "Tirón del peso motor",
  "readout.beatRate": "Ritmo de compás",
  "readout.weightRadius": "Distancia de las pesas al eje",
  "readout.driveTorque": "Par de la rueda de corona",
  "readout.ticks": "Compases contados",
  "part.foliot": "Barra del foliot",
  "part.weights": "Pesas del foliot",
  "part.verge": "Eje del verge",
  "part.pallets": "Paletas",
  "part.crownWheel": "Rueda de corona",
  "part.frame": "Armazón de madera",
  "part.casing": "Vitrina",
};

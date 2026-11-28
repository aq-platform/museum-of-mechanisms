const placardEn =
  "John Harrison's grasshopper escapement lets a pendulum meter out a clock's power without rubbing. Two spring-hinged pallet arms take turns holding the toothed wheel. As the pendulum swings, one arm lifts clear of its tooth, the wheel drops half a pitch, and the other arm falls in to catch the next tooth. Nothing slides, so nothing needs oil. Try a shorter pendulum, a stronger drive or more drag, and watch the arms keep control.";
const placardEs =
  "El escape de saltamontes de John Harrison permite que un péndulo dosifique la fuerza de un reloj sin rozamiento. Dos brazos elásticos se turnan para sujetar la rueda dentada. Al oscilar el péndulo, un brazo se aparta de su diente, la rueda avanza medio paso y el otro brazo cae para detener el diente siguiente. Nada se desliza ni necesita aceite. Prueba otro péndulo, otra fuerza motriz o más rozamiento y observa cómo los brazos conservan el control.";

export const en = {
  name: "Grasshopper escapement",
  placard: placardEn,
  origin: "John Harrison, England",
  era: "1722",
  summary: "Two spring-hinged pallets hold and release a toothed wheel without sliding, so a pendulum keeps time with no oil.",
  "control.length": "Pendulum length",
  "control.torque": "Drive torque",
  "control.drag": "Air drag",
  "readout.period": "Pendulum period",
  "readout.amplitude": "Swing amplitude",
  "readout.teethAdvanced": "Teeth advanced",
  "readout.slideEvents": "Sliding contacts",
  "part.escapeWheel": "Escape wheel",
  "part.entryPallet": "Entry pallet",
  "part.exitPallet": "Exit pallet",
  "part.pendulum": "Pendulum rod",
  "part.bob": "Pendulum bob",
  "part.backplate": "Back plate",
  "part.barrel": "Drive barrel",
  "part.case": "Glass case",
};

export const es: Record<keyof typeof en, string> = {
  name: "Escape de saltamontes",
  placard: placardEs,
  origin: "John Harrison, Inglaterra",
  era: "1722",
  summary: "Dos paletas con bisagra elástica sujetan y sueltan una rueda dentada sin deslizarse, y así un péndulo mide el tiempo sin aceite.",
  "control.length": "Longitud del péndulo",
  "control.torque": "Par motriz",
  "control.drag": "Rozamiento del aire",
  "readout.period": "Período del péndulo",
  "readout.amplitude": "Amplitud de la oscilación",
  "readout.teethAdvanced": "Dientes avanzados",
  "readout.slideEvents": "Contactos con deslizamiento",
  "part.escapeWheel": "Rueda de escape",
  "part.entryPallet": "Paleta de entrada",
  "part.exitPallet": "Paleta de salida",
  "part.pendulum": "Varilla del péndulo",
  "part.bob": "Lenteja del péndulo",
  "part.backplate": "Placa trasera",
  "part.barrel": "Barrilete motor",
  "part.case": "Vitrina de cristal",
};

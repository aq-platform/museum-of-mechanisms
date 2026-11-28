const placardEn =
  "A weight pulls the going train, and the escapement lets one tooth of the escape wheel pass every second. That single motion is all there is: each wheel and pinion after it turns by its tooth count. Sixty seconds make one turn of the minute hand, and the motion work behind the dial slows that by twelve for the hour hand. Count the teeth printed on every wheel and check the ratios.";
const placardEs =
  "Un peso tira del tren de marcha y el escape deja pasar un diente de la rueda de escape cada segundo. Ese único movimiento es todo: cada rueda y piñón siguiente gira según su número de dientes. Sesenta segundos dan una vuelta de la aguja minutera, y la minutería tras la esfera la divide entre doce para la aguja horaria. Cuenta los dientes impresos en cada rueda y comprueba las relaciones.";

export const en = {
  name: "Going train with hands",
  placard: placardEn,
  origin: "European turret clockmakers; anchor escapement credited to William Clement",
  era: "c. 1300 to 1680",
  summary: "Watch tooth counts turn one escape wheel into seconds, minute and hour hands at 60:1 and 12:1.",
  "control.clockRate": "Clock speed",
  "readout.secondsPerMinute": "Seconds hand to minute hand",
  "readout.minutesPerHour": "Minute hand to hour hand",
  "readout.clockSeconds": "Time since 12:00:00",
  "part.plate": "Baseplate and dial rings",
  "part.centreWheel": "Centre wheel and minute arbor",
  "part.thirdWheel": "Third wheel and pinion",
  "part.escapement": "Escape wheel and anchor",
  "part.secondsHand": "Seconds hand",
  "part.minuteHand": "Minute hand",
  "part.hourHand": "Hour hand",
  "part.motionWork": "Motion work: cannon pinion, stud wheel and hour wheel",
  "part.crystal": "Glass crystal",
};

export const es: Record<keyof typeof en, string> = {
  name: "Tren de marcha con agujas",
  placard: placardEs,
  origin: "Relojeros europeos de torre; el escape de ancla se atribuye a William Clement",
  era: "h. 1300 a 1680",
  summary: "Mira cómo los dientes convierten una rueda de escape en segundero, minutero y horario a 60:1 y 12:1.",
  "control.clockRate": "Velocidad del reloj",
  "readout.secondsPerMinute": "Segundero respecto al minutero",
  "readout.minutesPerHour": "Minutero respecto al horario",
  "readout.clockSeconds": "Tiempo desde las 12:00:00",
  "part.plate": "Placa base y anillos de esfera",
  "part.centreWheel": "Rueda central y eje del minutero",
  "part.thirdWheel": "Tercera rueda y piñón",
  "part.escapement": "Rueda de escape y ancla",
  "part.secondsHand": "Segundero",
  "part.minuteHand": "Minutero",
  "part.hourHand": "Aguja horaria",
  "part.motionWork": "Minutería: piñón del cañón, rueda intermedia y rueda de horas",
  "part.crystal": "Cristal",
};

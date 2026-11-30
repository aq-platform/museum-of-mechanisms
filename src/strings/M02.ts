const placardEn =
  "Raised to the top of the machine, each marble now spirals back down. The rail winds three and three-quarter times round a vertical axis and falls 1.4 metres on the way. It leans into every curve, so the sideways push of the turn presses the marble into the track instead of flinging it out, and rods above close the rail into a cage. Gravity alone sets the pace.";
const placardEs =
  "Elevada hasta lo alto de la máquina, cada canica vuelve a bajar en espiral. El carril da tres vueltas y tres cuartos alrededor de un eje vertical y desciende 1,4 metros. Se inclina en cada curva, de modo que el empuje lateral del giro aprieta la canica contra la vía en lugar de lanzarla fuera, y unas varillas superiores cierran el carril como una jaula. Solo la gravedad marca el ritmo.";

export const en = {
  name: "Spiral descent",
  placard: placardEn,
  summary: "A banked helical rail turns each marble three full times while it falls 1.4 m.",
};

export const es: Record<keyof typeof en, string> = {
  name: "Descenso en espiral",
  placard: placardEs,
  summary: "Un carril helicoidal peraltado hace girar cada canica tres vueltas completas mientras cae 1,4 m.",
};

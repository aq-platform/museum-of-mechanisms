const placardEn =
  "A watch lying still lets gravity pull on its balance in one direction. Abraham-Louis Breguet's tourbillon puts the balance and escapement in a small cage and turns the cage, so every position is visited in turn and the errors cancel. Here the cage turns once a minute. Its escape pinion rolls around a stationary wheel, so each beat of the balance releases one step of the cage.";
const placardEs =
  "Un reloj quieto deja que la gravedad tire de su volante siempre en la misma dirección. El tourbillon de Abraham-Louis Breguet coloca volante y escape en una pequeña jaula que gira, así que se recorren todas las posiciones y los errores se compensan. Aquí la jaula da una vuelta por minuto. Su piñón de escape rueda alrededor de una rueda fija, y cada latido del volante libera un paso de la jaula.";

export const en = {
  name: "Tourbillon",
  placard: placardEn,
  origin: "Abraham-Louis Breguet, Paris",
  era: "Patented 1801",
  summary: "A cage carrying the balance and escapement turns once a minute, driven by the beat of the balance.",
  "control.amplitude": "Balance swing",
  "control.lift": "Lever lift",
  "readout.cageAngle": "Cage angle",
  "readout.cagePeriod": "Cage turn time",
  "readout.cageTurns": "Cage turns",
  "readout.balanceAmplitude": "Balance swing",
  "readout.balanceFrequency": "Balance frequency",
  "readout.impulseFraction": "Impulse share of a beat",
  "part.mainplate": "Mainplate",
  "part.case": "Case ring and train cover",
  "part.goingTrain": "Going train: third wheel and cage gear",
  "part.cage": "Rotating cage",
  "part.fixedWheel": "Stationary wheel",
  "part.escapeWheel": "Escape wheel and pinion",
  "part.lever": "Pallet lever",
  "part.balance": "Balance wheel",
  "part.hairspring": "Hairspring",
};

export const es: Record<keyof typeof en, string> = {
  name: "Tourbillon",
  placard: placardEs,
  origin: "Abraham-Louis Breguet, París",
  era: "Patentado en 1801",
  summary: "Una jaula con el volante y el escape da una vuelta por minuto, movida por el latido del volante.",
  "control.amplitude": "Oscilación del volante",
  "control.lift": "Levantamiento del áncora",
  "readout.cageAngle": "Ángulo de la jaula",
  "readout.cagePeriod": "Tiempo de vuelta de la jaula",
  "readout.cageTurns": "Vueltas de la jaula",
  "readout.balanceAmplitude": "Oscilación del volante",
  "readout.balanceFrequency": "Frecuencia del volante",
  "readout.impulseFraction": "Parte del latido con impulso",
  "part.mainplate": "Platina",
  "part.case": "Aro de la caja y tapa del tren",
  "part.goingTrain": "Tren de marcha: tercera rueda y engranaje de la jaula",
  "part.cage": "Jaula giratoria",
  "part.fixedWheel": "Rueda fija",
  "part.escapeWheel": "Rueda de escape y piñón",
  "part.lever": "Áncora",
  "part.balance": "Volante",
  "part.hairspring": "Espiral",
};

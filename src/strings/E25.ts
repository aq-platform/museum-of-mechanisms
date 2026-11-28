const placardEn =
  "A steam beam engine rocks its great iron beam, and the flywheel turns the load. Two heavy balls spin on a spindle driven from the shaft. Faster running flings them outward and upward; a sleeve lifts and closes the throttle. Slower running lets them drop and the throttle opens. Add the heavy load and watch the speed dip, then settle close to the set point.";
const placardEs =
  "Un motor de balancín de vapor mece su gran viga de hierro, y el volante mueve la carga. Dos bolas pesadas giran en un eje accionado desde el árbol. Si la marcha se acelera, salen despedidas hacia fuera y arriba; un manguito sube y cierra la mariposa. Si se frena, caen y la mariposa se abre. Añade la carga pesada y observa cómo baja la velocidad y luego se estabiliza cerca de la consigna.";

export const en = {
  name: "Beam engine with centrifugal governor",
  placard: placardEn,
  origin: "James Watt, Boulton and Watt, Birmingham",
  era: "1780s",
  summary: "A beam engine whose flyball governor closes the throttle as speed rises and holds it near the set point.",
  "control.setPoint": "Set point speed",
  "control.load": "Load torque",
  "control.heavy": "Heavy load",
  "readout.speed": "Engine speed",
  "readout.ballAngle": "Ball angle",
  "readout.throttle": "Throttle opening",
  "readout.load": "Load",
  "part.flywheel": "Flywheel",
  "part.beam": "Walking beam",
  "part.cylinder": "Steam cylinder",
  "part.piston": "Piston and rod",
  "part.connectingRod": "Connecting rod",
  "part.governorBalls": "Governor balls",
  "part.sleeve": "Governor sleeve",
  "part.throttleValve": "Throttle valve",
  "part.frame": "Frame",
};

export const es: Record<keyof typeof en, string> = {
  name: "Motor de balancín con regulador centrífugo",
  placard: placardEs,
  origin: "James Watt, Boulton y Watt, Birmingham",
  era: "Década de 1780",
  summary: "Un motor de balancín cuyo regulador de bolas cierra la mariposa al subir la velocidad y la mantiene cerca de la consigna.",
  "control.setPoint": "Velocidad de consigna",
  "control.load": "Par de carga",
  "control.heavy": "Carga pesada",
  "readout.speed": "Velocidad del motor",
  "readout.ballAngle": "Ángulo de las bolas",
  "readout.throttle": "Apertura de la mariposa",
  "readout.load": "Carga",
  "part.flywheel": "Volante",
  "part.beam": "Balancín",
  "part.cylinder": "Cilindro de vapor",
  "part.piston": "Pistón y vástago",
  "part.connectingRod": "Biela",
  "part.governorBalls": "Bolas del regulador",
  "part.sleeve": "Manguito del regulador",
  "part.throttleValve": "Válvula de mariposa",
  "part.frame": "Bancada",
};

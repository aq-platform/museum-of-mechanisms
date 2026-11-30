const placardEn =
  "Three brass pendulums hang over the track and swing across it, each a little behind the one before. A marble can pass a pendulum only while its tip has swung clear of the rail. When the tip is in the way the marble stops and waits, and the marbles behind it queue. The gaps open and close in a steady rhythm.";
const placardEs =
  "Tres péndulos de latón cuelgan sobre la vía y oscilan a través de ella, cada uno un poco retrasado respecto al anterior. Una canica solo puede pasar un péndulo mientras su punta se aparta del riel. Cuando la punta estorba, la canica se detiene y espera, y las que vienen detrás hacen cola. Los huecos se abren y se cierran con un ritmo constante.";

export const en = {
  name: "Pendulum gate",
  placard: placardEn,
  summary: "Three swinging pendulums block the track; marbles pass only through the gaps and queue behind when blocked.",
};

export const es: Record<keyof typeof en, string> = {
  name: "Compuerta de péndulos",
  placard: placardEs,
  summary: "Tres péndulos oscilantes cierran la vía; las canicas solo pasan por los huecos y hacen cola cuando están bloqueadas.",
};

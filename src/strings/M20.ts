const placardEn =
  "A marble rolls onto a wooden bed and brushes the first of twenty dominoes standing in a row. Each domino falls into the next, so one small push becomes a travelling wave of tipping. A brass gate holds the marble back until the last domino has fallen; then it sinks and lets the marble run on. Meanwhile the dominoes stand up again, ready for the next marble.";
const placardEs =
  "Una canica rueda sobre un lecho de madera y roza la primera de veinte fichas de dominó puestas en fila. Cada ficha cae sobre la siguiente, de modo que un pequeño empujón se vuelve una ola de caídas. Una compuerta de latón retiene la canica hasta que cae la última ficha; entonces se hunde y deja seguir a la canica. Entretanto las fichas se levantan de nuevo, listas para la próxima canica.";

export const en = {
  name: "Domino trigger",
  placard: placardEn,
  summary: "A marble tips twenty dominoes in a row; the last one opens a gate for it, and the dominoes stand up again.",
};

export const es: Record<keyof typeof en, string> = {
  name: "Disparador de dominó",
  placard: placardEs,
  summary: "Una canica derriba veinte fichas de dominó en fila; la última le abre una compuerta y las fichas se levantan de nuevo.",
};

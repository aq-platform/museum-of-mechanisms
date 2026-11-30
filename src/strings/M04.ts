const placardEn =
  "Eight brass bars form a staircase, each shorter and so higher in pitch than the one before. The steel marble rolls off the rail, drops from step to step and strikes every bar in turn, so an ascending scale rings out. Each fall turns the marble's downward speed into sound and heat, while its forward speed is kept, so the stairs slow the marble without any brake.";
const placardEs =
  "Ocho barras de latón forman una escalera, cada una más corta y por tanto más aguda que la anterior. La canica de acero sale rodando del riel, cae de escalón en escalón y golpea cada barra por turno, y así suena una escala ascendente. Cada caída convierte la velocidad vertical de la canica en sonido y calor, pero conserva su velocidad horizontal, de modo que la escalera la frena sin ningún freno.";

export const en = {
  name: "Xylophone stairs",
  placard: placardEn,
  summary: "The marble drops down eight brass bars and strikes each in turn, ringing an ascending scale.",
};

export const es: Record<keyof typeof en, string> = {
  name: "Escalera de xilófono",
  placard: placardEs,
  summary: "La canica baja por ocho barras de latón y golpea cada una por turno, haciendo sonar una escala ascendente.",
};

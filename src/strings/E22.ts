const placardEn =
  "Four hinged bars form a parallelogram, and the tracing point, the fixed pivot and the pencil always lie on one straight line. Move the stylus along any drawing and the pencil follows the same path, larger by the ratio of the bar lengths. Slide the scale control between two and five times and the copy grows to match. Open the cutaway to see the sight line that holds the three points in line.";
const placardEs =
  "Cuatro barras articuladas forman un paralelogramo, y la punta trazadora, el pivote fijo y el lápiz quedan siempre en una misma línea recta. Si mueves el estilete sobre cualquier dibujo, el lápiz sigue el mismo camino, ampliado según la proporción de las barras. Desliza el control de escala entre dos y cinco veces y la copia crece en esa medida. Abre el corte para ver la línea de mira que mantiene alineados los tres puntos.";

export const en = {
  name: "Pantograph",
  placard: placardEn,
  origin: "Christoph Scheiner, Ingolstadt",
  era: "1603",
  summary: "A jointed parallelogram that copies a drawing at two to five times its size.",
  "control.scale": "Copy scale",
  "control.pad": "Drawing pad",
  "preset.pad.house": "House",
  "preset.pad.wave": "Wave",
  "preset.pad.circle": "Circle",
  "readout.scale": "Scale",
  "readout.copyRatio": "Measured copy ratio",
  "readout.tracerLength": "Traced length",
  "readout.pencilLength": "Copied length",
  "part.pivot": "Fixed pivot",
  "part.longArm": "Long arm",
  "part.returnArm": "Return arm",
  "part.tracerArm": "Tracer arms",
  "part.pencilArm": "Pencil arms",
  "part.stylus": "Tracing stylus",
  "part.pencil": "Pencil",
  "part.board": "Drawing board",
};

export const es: Record<keyof typeof en, string> = {
  name: "Pantógrafo",
  placard: placardEs,
  origin: "Christoph Scheiner, Ingolstadt",
  era: "1603",
  summary: "Un paralelogramo articulado que copia un dibujo de dos a cinco veces su tamaño.",
  "control.scale": "Escala de la copia",
  "control.pad": "Tablero de dibujo",
  "preset.pad.house": "Casa",
  "preset.pad.wave": "Onda",
  "preset.pad.circle": "Círculo",
  "readout.scale": "Escala",
  "readout.copyRatio": "Proporción medida de la copia",
  "readout.tracerLength": "Longitud trazada",
  "readout.pencilLength": "Longitud copiada",
  "part.pivot": "Pivote fijo",
  "part.longArm": "Brazo largo",
  "part.returnArm": "Brazo de retorno",
  "part.tracerArm": "Brazos del trazador",
  "part.pencilArm": "Brazos del lápiz",
  "part.stylus": "Estilete trazador",
  "part.pencil": "Lápiz",
  "part.board": "Tablero",
};

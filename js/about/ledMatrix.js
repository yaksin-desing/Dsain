// ledMatrix.js
// Pantalla LED de matriz de puntos para three.js (sin postprocesado).
// El texto usa una fuente bitmap 5x7 (como los letreros LED reales): cada letra se
// dibuja sobre una cuadrícula fija de LEDs, sin suavizado ni trazos irregulares.
//
// Uso: const led = new LedMatrix(THREE, { rows: 12, aspect: 5 });
//      led.setMessages(['SINTETIZANDO DATOS', ...]);
//      mesh.material = led.material;
//      en el loop: led.update(dt);
//
// Nota: con rows >= 12 caben los acentos (É, È, Ñ, Ç...). Con menos filas se recortan.

const ALTO = 7;          // alto de las letras en LEDs
const ANCHO_ESPACIO = 3; // ancho del espacio entre palabras

/* Fuente 5x7: '#' = LED encendido; las 7 filas van separadas por '/' */
export const FUENTE = {
  'A': '.###./#...#/#...#/#####/#...#/#...#/#...#',
  'B': '####./#...#/#...#/####./#...#/#...#/####.',
  'C': '.###./#...#/#..../#..../#..../#...#/.###.',
  'D': '###../#..#./#...#/#...#/#...#/#..#./###..',
  'E': '#####/#..../#..../####./#..../#..../#####',
  'F': '#####/#..../#..../####./#..../#..../#....',
  'G': '.###./#...#/#..../#.###/#...#/#...#/.###.',
  'H': '#...#/#...#/#...#/#####/#...#/#...#/#...#',
  'I': '.###./..#../..#../..#../..#../..#../.###.',
  'J': '..###/...#./...#./...#./...#./#..#./.##..',
  'K': '#...#/#..#./#.#../##.../#.#../#..#./#...#',
  'L': '#..../#..../#..../#..../#..../#..../#####',
  'M': '#...#/##.##/#.#.#/#.#.#/#...#/#...#/#...#',
  'N': '#...#/##..#/#.#.#/#..##/#...#/#...#/#...#',
  'O': '.###./#...#/#...#/#...#/#...#/#...#/.###.',
  'P': '####./#...#/#...#/####./#..../#..../#....',
  'Q': '.###./#...#/#...#/#...#/#.#.#/#..#./.##.#',
  'R': '####./#...#/#...#/####./#.#../#..#./#...#',
  'S': '.####/#..../#..../.###./....#/....#/####.',
  'T': '#####/..#../..#../..#../..#../..#../..#..',
  'U': '#...#/#...#/#...#/#...#/#...#/#...#/.###.',
  'V': '#...#/#...#/#...#/#...#/#...#/.#.#./..#..',
  'W': '#...#/#...#/#...#/#.#.#/#.#.#/##.##/#...#',
  'X': '#...#/#...#/.#.#./..#../.#.#./#...#/#...#',
  'Y': '#...#/#...#/.#.#./..#../..#../..#../..#..',
  'Z': '#####/....#/...#./..#../.#.../#..../#####',
  '0': '.###./#...#/#..##/#.#.#/##..#/#...#/.###.',
  '1': '..#../.##../..#../..#../..#../..#../.###.',
  '2': '.###./#...#/....#/...#./..#../.#.../#####',
  '3': '#####/...#./..#../...#./....#/#...#/.###.',
  '4': '...#./..##./.#.#./#..#./#####/...#./...#.',
  '5': '#####/#..../####./....#/....#/#...#/.###.',
  '6': '..##./.#.../#..../####./#...#/#...#/.###.',
  '7': '#####/....#/...#./..#../.#.../.#.../.#...',
  '8': '.###./#...#/#...#/.###./#...#/#...#/.###.',
  '9': '.###./#...#/#...#/.####/....#/...#./.##..',
  '.': '...../...../...../...../...../.##../.##..',
  ',': '...../...../...../...../.##../..#../.#...',
  '-': '...../...../...../#####/...../...../.....',
  '_': '...../...../...../...../...../...../#####',
  '/': '....#/....#/...#./..#../.#.../#..../#....',
  ':': '...../.##../.##../...../.##../.##../.....',
  '!': '..#../..#../..#../..#../..#../...../..#..',
  '?': '.###./#...#/....#/...#./..#../...../..#..',
  '+': '...../..#../..#../#####/..#../..#../.....',
  '=': '...../...../#####/...../#####/...../.....',
  '&': '.##../#..#./#.#../.#.../#.#.#/#..#./.##.#',
  '%': '##..#/##..#/...#./..#../.#.../#..##/#..##',
  "'": '..#../..#../...../...../...../...../.....',
  '(': '...#./..#../.#.../.#.../.#.../..#../...#.',
  ')': '.#.../..#../...#./...#./...#./..#../.#...',
  '<': '...#./..#../.#.../#..../.#.../..#../...#.',
  '>': '.#.../..#../...#./....#/...#./..#../.#...',
};

const GLIFOS = Object.fromEntries(Object.entries(FUENTE).map(([k, v]) => [k, v.split('/')]));

/* acentos: 2 filas que se dibujan encima de la letra (con 1 fila de aire) */
const ACENTOS = {
  '\u0301': ['...#.', '..#..'],   // ´
  '\u0300': ['.#...', '..#..'],   // `
  '\u0302': ['..#..', '.#.#.'],   // ^
  '\u0308': ['.....', '.#.#.'],   // ¨
  '\u0303': ['.##.#', '#.##.'],   // ~
};
const CEDILLA = ['..#..', '.##..'];   // dos filas debajo de la letra

/* Convierte un texto en un mapa de LEDs. Devuelve { lit: Uint8Array, width } */
export function renderBitmap(texto, rows, { bold = false, spacing = 1 } = {}) {

  const top = Math.round((rows - ALTO) / 2);
  const gw = bold ? 6 : 5;

  const norm = texto
    .toUpperCase()
    .replace(/Œ/g, 'OE')
    .replace(/Æ/g, 'AE')
    .normalize('NFD');

  const items = [];

  for (const ch of norm) {
    if (ch === '\u0327' || ACENTOS[ch]) {
      if (items.length) items[items.length - 1].marks.push(ch);
      continue;
    }
    if (/[\u0300-\u036f]/.test(ch)) continue;          // otras marcas: se ignoran
    if (ch === ' ') { items.push({ espacio: true, marks: [] }); continue; }
    items.push({ g: GLIFOS[ch] || GLIFOS['?'], marks: [] });
  }

  let width = 0;
  for (const it of items) width += (it.espacio ? ANCHO_ESPACIO : gw) + spacing;
  width = Math.max(1, width);

  const lit = new Uint8Array(width * rows);
  const put = (x, y) => {
    if (x >= 0 && x < width && y >= 0 && y < rows) lit[y * width + x] = 1;
  };
  const dibujar = (patron, x0, y0) => {
    for (let r = 0; r < patron.length; r++) {
      for (let c = 0; c < 5; c++) {
        if (patron[r][c] === '#') {
          put(x0 + c, y0 + r);
          if (bold) put(x0 + c + 1, y0 + r);
        }
      }
    }
  };

  let x0 = 0;

  for (const it of items) {

    if (it.espacio) { x0 += ANCHO_ESPACIO + spacing; continue; }

    dibujar(it.g, x0, top);

    for (const m of it.marks) {
      if (m === '\u0327') dibujar(CEDILLA, x0, top + ALTO);
      else dibujar(ACENTOS[m], x0, top - 3);
    }

    x0 += gw + spacing;
  }

  return { lit, width };
}

export class LedMatrix {
  constructor(THREE, opts = {}) {
    this.THREE = THREE;
    this.rows = opts.rows ?? 12;                       // filas de LEDs
    this.aspect = opts.aspect ?? 5;                    // ancho/alto del plano
    this.cols = Math.round(this.rows * this.aspect);   // columnas visibles
    this.speed = opts.speed ?? 14;                     // columnas por segundo
    this.bold = opts.bold ?? false;                    // letras más gruesas (6 LEDs de ancho)
    this.spacing = opts.spacing ?? 1;                  // LEDs entre letras
    // 'left' = el texto entra por la derecha y sale por la izquierda (como un letrero normal)
    // 'right' = entra por la izquierda y sale por la derecha
    this.direction = opts.direction === 'right' ? 'right' : 'left';
    this.messages = [];
    this.index = 0;
    this.scroll = 0;
    this.textCols = 1;
    this.texture = null;

    // flipV: GLTFLoader invierte la V de los UV de Blender; con true el texto sale derecho.
    // Si lo usas en un plano creado en three.js (UV normales), pásale flipV: false.
    this.material = new THREE.ShaderMaterial({
      toneMapped: false,
      side: THREE.DoubleSide,
      uniforms: {
        uFlipV:    { value: (opts.flipV ?? true) ? 1 : 0 },
        uDot:      { value: opts.dot ?? 0.4 },          // radio del LED (0.5 = tocan al vecino)
        uText:     { value: null },
        uCols:     { value: this.cols },
        uRows:     { value: this.rows },
        uTextCols: { value: 1 },
        uScroll:   { value: 0 },
        uOn:  { value: new THREE.Color(opts.colorOn  ?? '#4f7bff') },
        uOff: { value: new THREE.Color(opts.colorOff ?? '#0a1450') },
        uBg:  { value: new THREE.Color(opts.bg       ?? '#030826') },
      },
      vertexShader: /* glsl */`
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */`
        varying vec2 vUv;
        uniform sampler2D uText;
        uniform float uCols, uRows, uTextCols, uScroll, uFlipV, uDot;
        uniform vec3 uOn, uOff, uBg;

        void main() {
          vec2 uvq = vec2(vUv.x, uFlipV > 0.5 ? 1.0 - vUv.y : vUv.y);
          vec2 p = uvq * vec2(uCols, uRows);
          vec2 cell = floor(p);
          vec2 f = fract(p) - 0.5;

          // Columna del texto que cae en este LED (scroll creciente = hacia la derecha)
          float tx = mod(cell.x - uScroll, uTextCols);
          vec2 uv = vec2((tx + 0.5) / uTextCols, (cell.y + 0.5) / uRows);
          float lit = texture2D(uText, uv).a;

          float d = length(f);
          float dotMask = smoothstep(uDot + 0.04, uDot - 0.06, d);   // el punto
          float halo = smoothstep(0.95, 0.15, d) * 0.35 * lit;        // brillo suave

          vec3 c = uBg;
          c += uOff * dotMask;                 // LEDs apagados (tenues)
          c = mix(c, uOn, dotMask * lit);      // LEDs encendidos
          c += uOn * halo;
          // núcleo más claro en los LEDs encendidos
          c += vec3(0.25) * smoothstep(uDot * 0.5, 0.0, d) * lit;

          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }
      `,
    });
  }

  // Define la lista de mensajes (ya en el idioma elegido) y arranca el ciclo.
  setMessages(list) {
    this.messages = list.length ? list : [''];
    this.index = 0;
    this._build(this.messages[0]);
  }

  // Construye la textura de 1 píxel = 1 LED con el texto actual.
  _build(text) {
    const THREE = this.THREE;

    const { lit, width } = renderBitmap(text, this.rows, { bold: this.bold, spacing: this.spacing });

    // Layout: [texto][espacio en blanco del ancho de la pantalla]
    const total = width + this.cols;
    const canvas = document.createElement('canvas');
    canvas.width = total;
    canvas.height = this.rows;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(total, this.rows);

    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < width; x++) {
        if (lit[y * width + x]) {
          const i = (y * total + x) * 4;
          img.data[i] = img.data[i + 1] = img.data[i + 2] = img.data[i + 3] = 255;
        }
      }
    }
    ctx.putImageData(img, 0, 0);

    if (this.texture) this.texture.dispose();
    const tex = new THREE.CanvasTexture(canvas);
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.wrapS = THREE.RepeatWrapping;
    this.texture = tex;

    this.textCols = total;
    this.textPx = width;
    // El texto empieza fuera de la pantalla: a la derecha si se mueve a la izquierda, y al revés
    this.scroll = this.direction === 'left' ? this.cols : -width;

    const u = this.material.uniforms;
    u.uText.value = tex;
    u.uTextCols.value = total;
    u.uScroll.value = this.scroll;
  }

  // Llamar en cada frame con el delta en segundos.
  update(dt) {
    if (!this.texture) return;
    const izq = this.direction === 'left';
    this.scroll += (izq ? -this.speed : this.speed) * dt;
    // Cuando el texto salió de la pantalla, pasa al siguiente mensaje
    if (izq ? this.scroll <= -this.textPx : this.scroll >= this.cols) {
      this.index = (this.index + 1) % this.messages.length;
      this._build(this.messages[this.index]);
    }
    this.material.uniforms.uScroll.value = this.scroll;
  }
}
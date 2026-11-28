import * as THREE from 'three';

/* =========================================================
   CRISTAL ROTO (sección 8)

   Un cristal limpio y fino (transmisión + refracción + dispersión cromática)
   del tamaño exacto de la pantalla. Detrás hay un plano de color plano igual
   al del tubo: así el vidrio lo refracta y lo tiñe.

   SECUENCIA: el cristal permanece oculto mientras el tubo se expande. En el
   instante en que el tubo cubre la pantalla ('tubo:fondo') aparece el cristal
   entero durante `entera` segundos y luego se rompe en fragmentos (Voronoi
   concentrado alrededor del impacto) que flotan casi sin gravedad y chocan
   entre sí.

   AHORRO DE RECURSOS
     · Fuera de las secciones 7 y 8 no existe renderer ni bucle: cero consumo.
     · Sección 7: solo se prepara (se compilan shaders, 1 frame, canvas oculto).
     · Sección 8 con el cristal entero: solo se dibuja cuando mueves el ratón.
     · Tras romperse: bucle continuo; se pausa si la pestaña no está visible.
     · Al salir de 7–8 se detiene todo y el canvas se reduce a 1×1 px.

   Marcado (dentro de la sección 8):
     <section ... data-cristal>
       <div class="escena-cristal"><canvas></canvas></div>

   Eventos: escucha 'secciones:cambio' y 'tubo:fondo'; emite 'cristal:roto'.
   Consola: cristalAbout.romper() / .reiniciar() / .config
   Ajustes en ANIM.cristal (animaciones.js).
   ========================================================= */

const A_ANIM = window.ANIM || {};

const DEF = {
  zIndex: 50,               // por encima del tubo (2) y por debajo de la barra de navegación (1000)
  contenedor: '.escena-cristal',
  seccion: '[data-cristal]',

  grosor: 0.02,             // grosor del cristal (fracción del lado menor)
  bisel: { alto: 0.4, segmentos: 6, fragmentos: false },   // fragmentos: false = cantos vivos de vidrio roto   // canto redondeado: curva el vidrio y refracta en los bordes (alto = fracción del grosor)
  fov: 30,
  pixelRatioMax: 1.5,

  /* vidrio limpio: transmisión + refracción sobre el plano de fondo */
  color: 0xffffff,
  rugosidad: 0.03,
  ior: 1.5,
  refraccion: 120,          // grosor óptico en px (como `thickness` de MeshTransmissionMaterial): más = más distorsión
  dispersion: 6,            // aberración cromática (como `chromaticAberration` de drei); 0 = apagada
  iridiscencia: 0.2,
  reflejo: 2,               // intensidad de los reflejos del entorno

  /* plano de fondo: color plano del tubo, sin luces */
  colorFondo: (A_ANIM.tubo && A_ANIM.tubo.color) || '#0048ff',

  /* texto en el fondo (detrás del vidrio: se refracta). Usa la fuente del proyecto */
  texto: {
    contenido: 'LA EXPERIENCIA DEL USUARIO ES LO MIO',
    mayusculas: true,
    lineas: 3,              // el párrafo se reparte en este número de líneas, equilibradas y centradas
    color: '#ffffff',
    fuente: 'bold',         // nombre del font-family del proyecto (en el SCSS: font-family: "bold")
    interlineado: 1.15,     // alto de línea (múltiplo del tamaño de la letra)

    /* tras romperse el cristal, el texto se acuesta sobre el eje X:
       la base del párrafo se acerca y la cabecera se aleja */
    angulo: 25,             // grados (positivo = la cabecera se aleja; negativo = se acerca; 0 = recto)
    giro: { espera: 0, duracion: 0.7 },   // segundos tras romperse
    y: 0,                   // desplazamiento vertical (fracción del alto; positivo = arriba)

    /* margen a cada lado, como fracción del ancho de la pantalla (0.15 = 15 %).
       El texto se agranda hasta ocupar justo el ancho que queda libre. */
    margen: { escritorio: 0.2, tablet: 0.15, movil: 0.10 },

    /* anchos de pantalla (px) que separan móvil / tablet / escritorio */
    cortes: { movil: 768, tablet: 1024 }
  },

  luz: 1.2,                 // luz direccional: solo da brillos al vidrio (el fondo no la recibe)

  /* canto del vidrio: tinte verde-azulado de los lados, como el vidrio real */
  canto: { color: 0x8fdcff, distancia: 140, grosor: 150 },

  /* los trozos despejan el centro y buscan las esquinas con suavidad */
  esquinas: { fuerza: 60, alcance: 0.4 },   // fuerza: px/s² de empuje (0 = apagado); alcance: hasta qué distancia del centro empuja (0..1)

  /* choques entre fragmentos */
  colision: { activa: true, radio: 0.85, rebote: 0.8, zPeso: 0.35 },

  /* rotura */
  fragmentos: 70,
  irregular: 0,             // dentadura de las grietas (fracción del largo de cada arista; 0 = cortes rectos, 0.1 = dentadas)
  concentracion: 0.7,
  impacto: { x: 0.5, y: 0.45 },

  /* tiempos (segundos) */
  entera: 0.2,              // el cristal entero se ve este tiempo antes de romperse
  aparicion: 0.04,          // fundido de entrada (casi instantáneo)
  respaldo: 1.4,            // si no llega 'tubo:fondo', aparece pasado este tiempo desde que entra a la sección 8
  grieta: 0,                // espera tras romperse antes de que los trozos se muevan

  explosion: { velocidad: 700, z: 0.6, decaimiento: 2.4, giro: 3.5 },
  deriva: { velocidad: 14, giro: 0.35 },

  parallax: 0.05            // la cámara sigue al ratón (fracción del ancho): mueve los reflejos
};

function mezclar(base, extra) {
  const o = { ...base };
  for (const k in (extra || {})) {
    const v = extra[k];
    o[k] = (v && typeof v === 'object' && !Array.isArray(v) && base[k]) ? mezclar(base[k], v) : v;
  }
  return o;
}

const C = mezclar(DEF, A_ANIM.cristal);

/* ---- voronoi ---- */

/* recorta un polígono conservando los puntos con n·p <= c (Sutherland–Hodgman) */
function recortar(poly, nx, ny, c) {

  const out = [];

  for (let k = 0; k < poly.length; k++) {

    const a = poly[k];
    const b = poly[(k + 1) % poly.length];
    const da = nx * a[0] + ny * a[1] - c;
    const db = nx * b[0] + ny * b[1] - c;

    if (da <= 0) out.push(a);

    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }

  return out;
}

/* semillas: parte concentrada alrededor del impacto y parte repartida (trozos grandes en los bordes) */
function generarSemillas(W, H, n, imp, conc, minD) {

  const sem = [];
  const maxR = Math.hypot(W, H) * 0.5;

  let intentos = 0;

  while (sem.length < n && intentos++ < n * 40) {

    let x, y;

    if (Math.random() < 0.25) {
      x = (Math.random() - 0.5) * W;
      y = (Math.random() - 0.5) * H;
    } else {
      const a = Math.random() * Math.PI * 2;
      const r = Math.pow(Math.random(), conc) * maxR;
      x = imp.x + Math.cos(a) * r;
      y = imp.y + Math.sin(a) * r;
    }

    if (x < -W / 2 || x > W / 2 || y < -H / 2 || y > H / 2) continue;
    if (sem.some((s) => Math.hypot(s[0] - x, s[1] - y) < minD)) continue;

    sem.push([x, y]);
  }

  return sem;
}

/* celda de la semilla i: la pantalla recortada por la mediatriz con cada otra semilla */
function celda(i, sem, W, H) {

  let poly = [[-W / 2, -H / 2], [W / 2, -H / 2], [W / 2, H / 2], [-W / 2, H / 2]];

  const sx = sem[i][0];
  const sy = sem[i][1];

  for (let j = 0; j < sem.length && poly.length; j++) {

    if (j === i) continue;

    const tx = sem[j][0];
    const ty = sem[j][1];

    poly = recortar(poly, tx - sx, ty - sy, (tx * tx + ty * ty - sx * sx - sy * sy) / 2);
  }

  return poly;
}

function areaCentroide(p) {

  let area = 0, cx = 0, cy = 0;

  for (let k = 0; k < p.length; k++) {
    const a = p[k];
    const b = p[(k + 1) % p.length];
    const f = a[0] * b[1] - b[0] * a[1];
    area += f;
    cx += (a[0] + b[0]) * f;
    cy += (a[1] + b[1]) * f;
  }

  area /= 2;

  return { area, cx: cx / (6 * area), cy: cy / (6 * area) };
}

/* aristas dentadas: cada arista compartida se parte en 3 tramos con quiebres pequeños.
   El desplazamiento depende solo de los extremos de la arista, así los dos fragmentos
   vecinos reciben exactamente la misma grieta y encajan. Las aristas del borde de la
   pantalla se dejan rectas. */
function dentar(poly, W, H, k) {

  if (!k) return poly;

  const q = (v) => Math.round(v * 20) / 20;

  const hash = (a, b, c, d, i) => {
    let h = 2166136261;
    for (const n of [a, b, c, d, i]) {
      h ^= Math.round(n * 20);
      h = Math.imul(h, 16777619);
    }
    return ((h >>> 0) % 10007) / 10007;
  };

  const out = [];

  for (let i = 0; i < poly.length; i++) {

    const p = poly[i];
    const r = poly[(i + 1) % poly.length];

    out.push(p);

    /* arista sobre el borde de la pantalla: recta */
    const bx = Math.abs(p[0] - r[0]) < 0.5 && Math.abs(Math.abs(p[0]) - W / 2) < 0.5;
    const by = Math.abs(p[1] - r[1]) < 0.5 && Math.abs(Math.abs(p[1]) - H / 2) < 0.5;

    if (bx || by) continue;

    /* orden canónico de los extremos */
    const dir = (q(p[0]) < q(r[0]) || (q(p[0]) === q(r[0]) && q(p[1]) < q(r[1]))) ? 1 : -1;
    const c0 = dir === 1 ? p : r;
    const c1 = dir === 1 ? r : p;

    const ex = c1[0] - c0[0];
    const ey = c1[1] - c0[1];
    const len = Math.hypot(ex, ey);

    if (len < 30) continue;

    const nx = -ey / len;
    const ny = ex / len;

    const pts = [1 / 3, 2 / 3].map((t, n) => {
      const off = (hash(c0[0], c0[1], c1[0], c1[1], n) - 0.5) * 2 * len * k;
      return [c0[0] + ex * t + nx * off, c0[1] + ey * t + ny * off];
    });

    if (dir === -1) pts.reverse();

    out.push(...pts);
  }

  return out;
}

/* ---- fin voronoi ---- */

const cont = document.querySelector(C.contenedor);

if (cont) iniciar(cont);

/* entorno de estudio: fondo oscuro con softboxes de colores (lo que refleja el vidrio) */
function crearEntorno(renderer) {

  const e = new THREE.Scene();
  e.background = new THREE.Color(0x141a3a);

  const caja = (w, h, color, inten, px, py, pz) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(inten), side: THREE.DoubleSide })
    );
    m.position.set(px, py, pz);
    m.lookAt(0, 0, 0);
    e.add(m);
  };

  /* softboxes casi blancos con un toque frío y otro cálido: reflejos limpios */
  caja(6, 10, 0xffffff, 9, -8, 1, 4);
  caja(4, 10, 0xbfeaff, 8, 8, -1, 3);
  caja(14, 2.5, 0xffffff, 10, 0, 8, 2);
  caja(3, 9, 0xffd0f2, 5, -3, 0, 9);
  caja(3, 9, 0xc8f4ff, 6, 3, 0, 9);
  caja(2, 9, 0xffffff, 8, 0, 0, 9);
  caja(18, 4, 0x6f7fd0, 2, 0, -7, 6);
  caja(5, 18, 0xffffff, 14, 9, 3, 0);      // franja alta muy brillante (como el Lightformer del ejemplo)

  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(e, 0.02).texture;
  pm.dispose();

  e.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });

  return tex;
}

/* tamaño mínimo (múltiplo de la pantalla) del plano de fondo para que, inclinado `rx` rad sobre el
   eje X y visto en perspectiva, siga cubriendo toda la pantalla */
function coberturaX(rx, W, H, D, zf) {

  const base = (D - zf) / D;     // tamaño en el mundo por unidad de pantalla, a la profundidad del pivote
  const c = Math.cos(rx);
  const sn = Math.sin(rx);

  const esq = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

  for (let a = 1; a <= 4; a += 0.02) {

    const w = a * W * base / 2;
    const h = a * H * base / 2;

    /* esquinas del plano inclinado, proyectadas a la pantalla (z = 0) */
    const q = esq.map(([sx, sy]) => {
      const x = sx * w;
      const y = sy * h * c;
      const z = zf + sy * h * sn;
      const f = D / (D - z);
      return [x * f, y * f];
    });

    /* ¿las cuatro esquinas de la pantalla caen dentro del cuadrilátero? */
    const dentro = esq.every(([sx, sy]) => {
      const px = sx * W / 2;
      const py = sy * H / 2;
      for (let i = 0; i < 4; i++) {
        const p = q[i];
        const r = q[(i + 1) % 4];
        if ((r[0] - p[0]) * (py - p[1]) - (r[1] - p[1]) * (px - p[0]) < 0) return false;
      }
      return true;
    });

    if (dentro) return a;
  }

  return 4;
}

function iniciar(cont) {

  const secs = [...document.querySelectorAll('.contenedorproyectos > section')];
  let idx = secs.findIndex((s) => s.matches(C.seccion));

  if (idx === -1) {
    idx = secs.findIndex((s) => s.id === 'section_ocho');
  }

  if (idx === -1) {
    console.error('cristalabout.js: no encuentro la sección 8 (falta data-cristal o id="section_ocho").');
    return;
  }

  const canvas = cont.querySelector('canvas') || cont.appendChild(document.createElement('canvas'));

  /* estilos imprescindibles en línea: así funciona aunque el CSS compilado esté desactualizado */
  Object.assign(cont.style, {
    position: 'fixed',
    inset: '0',
    width: '100vw',
    height: '100vh',
    zIndex: String(C.zIndex),
    pointerEvents: 'none',
    transition: 'opacity .5s ease'
  });

  Object.assign(canvas.style, { display: 'block', width: '100%', height: '100%' });

  /* ---------- recursos CPU (baratos); la GPU se crea solo al llegar a la sección 7 ---------- */

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(C.fov, 1, 1, 10000);

  /* vidrio limpio */
  const matCara = new THREE.MeshPhysicalMaterial({
    color: C.color,
    metalness: 0,
    roughness: C.rugosidad,
    transmission: 1,
    ior: C.ior,
    thickness: C.refraccion,
    dispersion: C.dispersion,
    iridescence: C.iridiscencia,
    iridescenceIOR: 1.3,
    iridescenceThicknessRange: [200, 600],
    specularIntensity: 1,
    envMapIntensity: C.reflejo,
    clearcoat: 0,
    side: THREE.DoubleSide        // como `backside` de drei: dibuja también la cara trasera
  });

  /* lados del vidrio: más gruesos ópticamente y con tinte, como el canto de un vidrio real */
  const matLado = matCara.clone();
  matLado.thickness = C.canto.grosor;
  matLado.attenuationColor = new THREE.Color(C.canto.color);
  matLado.attenuationDistance = C.canto.distancia;
  matLado.envMapIntensity = C.reflejo * 1.4;

  /* plano de fondo: color plano del tubo, sin recibir luces */
  const fondo = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(C.colorFondo), toneMapped: false })
  );

  const luz = new THREE.DirectionalLight(0xffffff, C.luz);
  luz.position.set(-400, 600, 900);

  scene.add(fondo, luz);

  const mats = [matCara, matLado];

  const panel = new THREE.Mesh(new THREE.BufferGeometry(), mats);
  const grupo = new THREE.Group();
  const frag = [];

  scene.add(panel, grupo);

  /* ---------- estado ---------- */

  let renderer = null;

  let W = 1, H = 1, D = 1, g = 10;

  let despierto = false;   // hay renderer a tamaño real (secciones 7 y 8)
  let activo = false;      // la sección 8 está en pantalla
  let roto = false;
  let visible = false;     // el cristal entero ya se muestra
  let raf = null;
  let tPrev = 0;
  let tRoto = 0;

  let tRespaldo = null, tEvento = null, tReset = null, tSueno = null;

  let texFondo = null;     // textura del fondo (color del tubo + texto)
  let pW = 0, pH = 0;      // tamaño con el que se pintó
  let F = 1.15;            // cuántas veces mayor que la pantalla es el plano del fondo

  let camX = 0, camY = 0;
  const raton = { x: 0, y: 0 };

  /* ---------- GPU: solo al despertar ---------- */

  function montar() {

    if (renderer) return true;

    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch (err) {
      console.warn('cristalabout.js: WebGL no disponible.', err);
      return false;
    }

    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, C.pixelRatioMax));

    const env = crearEntorno(renderer);

    matCara.envMap = env;
    matLado.envMap = env;
    matCara.needsUpdate = true;
    matLado.needsUpdate = true;

    /* cuando la fuente del proyecto esté lista, se repinta el texto */
    if (document.fonts && C.texto && C.texto.contenido) {
      document.fonts.load(`100px "${C.texto.fuente}"`, C.texto.contenido).then(() => {
        if (despierto) {
          pintarFondo();
          dibujar();
        }
      }).catch(() => {});
    }

    return true;
  }

  /* ---------- tamaño ---------- */

  function crearPanel() {

    const bt = g * C.bisel.alto;

    const s = new THREE.Shape();
    s.moveTo(-W / 2, -H / 2);
    s.lineTo(W / 2, -H / 2);
    s.lineTo(W / 2, H / 2);
    s.lineTo(-W / 2, H / 2);
    s.closePath();

    const geo = new THREE.ExtrudeGeometry(s, {
      depth: g - 2 * bt,
      bevelEnabled: true,
      bevelThickness: bt,
      bevelSize: bt,
      bevelOffset: -bt,
      bevelSegments: C.bisel.segmentos
    });

    panel.geometry.dispose();
    panel.geometry = geo;

    panel.position.z = -(g - bt);      // la cara frontal queda exactamente en z = 0
  }

  /* fondo = color plano del tubo + texto blanco, todo en una sola textura opaca (así el vidrio lo refracta) */
  function pintarFondo() {

    const T = C.texto;
    const cw = 2048;
    const ch = Math.max(2, Math.round(cw * H / W));

    const cv = document.createElement('canvas');
    cv.width = cw;
    cv.height = ch;

    const x = cv.getContext('2d');

    x.fillStyle = new THREE.Color(C.colorFondo).getStyle();
    x.fillRect(0, 0, cw, ch);

    if (T && T.contenido) {

      const fam = `"${T.fuente}", sans-serif`;
      const texto = T.mayusculas ? T.contenido.toUpperCase() : T.contenido;
      const palabras = texto.split(/\s+/).filter(Boolean);

      /* margen según el tamaño de pantalla */
      const M = T.margen;
      const vw = window.innerWidth;
      const margen = vw <= T.cortes.movil ? M.movil : vw <= T.cortes.tablet ? M.tablet : M.escritorio;

      /* el plano del fondo mide F veces la pantalla */
      const px = cw / (F * W);                      // píxeles de textura por píxel de pantalla
      const libre = W * (1 - 2 * margen) * px;         // ancho disponible entre márgenes

      /* reparto en N líneas equilibradas (minimiza la línea más ancha) */
      x.font = `100px ${fam}`;

      const cache = new Map();
      const ancho = (i, j) => {
        const key = i * 1000 + j;
        if (!cache.has(key)) cache.set(key, x.measureText(palabras.slice(i, j).join(' ')).width);
        return cache.get(key);
      };

      const n = Math.max(1, Math.min(T.lineas, palabras.length));
      const m = palabras.length;

      const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(Infinity));
      const cut = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));

      dp[0][0] = 0;

      for (let k = 1; k <= n; k++) {
        for (let j = k; j <= m; j++) {
          for (let i = k - 1; i < j; i++) {
            const c = Math.max(dp[k - 1][i], ancho(i, j));
            if (c < dp[k][j]) { dp[k][j] = c; cut[k][j] = i; }
          }
        }
      }

      const lineas = [];

      for (let k = n, j = m; k >= 1; k--) {
        const i = cut[k][j];
        lineas.unshift(palabras.slice(i, j).join(' '));
        j = i;
      }

      /* tamaño de letra: la línea más ancha ocupa justo el ancho libre (sin pasarse de alto) */
      let fs = 100 * libre / (dp[n][m] || 1);

      const altoMax = H * 0.85 * px;
      const bloque = (tam) => (lineas.length - 1) * tam * T.interlineado + tam * 0.72;

      if (bloque(fs) > altoMax) fs *= altoMax / bloque(fs);

      x.font = `${fs}px ${fam}`;
      x.fillStyle = T.color;
      x.textAlign = 'center';
      x.textBaseline = 'alphabetic';

      const capH = x.measureText('H').actualBoundingBoxAscent || fs * 0.72;
      const lh = fs * T.interlineado;
      const alto = (lineas.length - 1) * lh + capH;
      const cy = ch / 2 - T.y * H * px - alto / 2 + capH;

      lineas.forEach((l, i) => x.fillText(l, cw / 2, cy + i * lh));
    }

    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    if (texFondo) texFondo.dispose();
    texFondo = t;

    fondo.material.map = t;
    fondo.material.color.set(0xffffff);
    fondo.material.needsUpdate = true;

    pW = W;
    pH = H;
  }

  function dibujar() {
    if (renderer) renderer.render(scene, camera);
  }

  function ajustar() {

    if (!despierto || !renderer) return;

    W = Math.max(1, cont.clientWidth);
    H = Math.max(1, cont.clientHeight);

    renderer.setSize(W, H, false);

    D = (H / 2) / Math.tan(THREE.MathUtils.degToRad(C.fov / 2));
    g = Math.min(W, H) * C.grosor;

    camera.fov = C.fov;
    camera.aspect = W / H;
    camera.near = D * 0.05;
    camera.far = D * 6;
    camera.position.set(camX, camY, D);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();

    /* el plano de fondo cubre todo el encuadre aunque la cámara se mueva (parallax) */
    const zf = -D * 0.9;

    /* con el texto inclinado, el plano debe seguir cubriendo toda la pantalla */
    const rx = -THREE.MathUtils.degToRad((C.texto && C.texto.angulo) || 0);

    F = 1.15 * coberturaX(rx, W, H, D, zf);

    const k = (D - zf) / D * F;

    fondo.position.z = zf;
    fondo.scale.set(W * k, H * k, 1);

    if (!texFondo || pW !== W || pH !== H) pintarFondo();

    if (!roto) crearPanel();

    dibujar();
  }

  /* ---------- rotura ---------- */

  function rd() { return Math.random() * 2 - 1; }

  function romper() {

    if (!activo || roto || !renderer) return;

    roto = true;
    clearTimeout(tRespaldo);
    clearTimeout(tEvento);

    const imp = { x: (C.impacto.x - 0.5) * W, y: (0.5 - C.impacto.y) * H };
    const minDim = Math.min(W, H);
    const sem = generarSemillas(W, H, C.fragmentos, imp, C.concentracion, minDim * 0.02);
    const areaRef = (W * H) / Math.max(1, sem.length);
    const E = C.explosion;
    const F = C.deriva;
    const bt = g * C.bisel.alto;
    sem.forEach((_, i) => {

      const poly = celda(i, sem, W, H);
      if (poly.length < 3) return;

      const { area, cx, cy } = areaCentroide(poly);
      if (!Number.isFinite(area) || Math.abs(area) < 40) return;

      const borde = dentar(poly, W, H, C.irregular);
      const shape = new THREE.Shape(borde.map((p) => new THREE.Vector2(p[0] - cx, p[1] - cy)));

      let geo;

      if (C.bisel.fragmentos) {

        /* el bisel no puede ser mayor que el trozo */
        const bs = Math.min(bt, Math.sqrt(Math.abs(area)) * 0.08);

        geo = new THREE.ExtrudeGeometry(shape, {
          depth: g - 2 * bt,
          bevelEnabled: true,
          bevelThickness: bt,
          bevelSize: bs,
          bevelOffset: -bs,
          bevelSegments: C.bisel.segmentos
        });

        geo.translate(0, 0, -(g / 2 - bt));

      } else {

        /* cantos vivos: corte limpio de vidrio roto */
        geo = new THREE.ExtrudeGeometry(shape, { depth: g, bevelEnabled: false });
        geo.translate(0, 0, -g / 2);
      }

      const mesh = new THREE.Mesh(geo, mats);
      mesh.position.set(cx, cy, -g / 2);

      const dx = cx - imp.x;
      const dy = cy - imp.y;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist;
      const uy = dy / dist;

      const cerca = Math.exp(-dist / (minDim * 0.5));
      const tam = Math.min(1.6, Math.max(0.6, Math.sqrt(areaRef / Math.abs(area))));
      const sp = E.velocidad * (0.3 + 0.7 * cerca) * tam * (0.7 + Math.random() * 0.6);

      const desvio = rd() * 0.3;
      const ca = Math.cos(desvio);
      const sa = Math.sin(desvio);

      const dr = { x: rd() * F.velocidad, y: rd() * F.velocidad, z: rd() * F.velocidad * 0.5 };

      frag.push({
        mesh,
        t0: C.grieta + (dist / Math.max(W, H)) * 0.25,
        /* velocidad única: explosión + deriva; el exceso sobre la velocidad de crucero decae */
        v: {
          x: (ux * ca - uy * sa) * sp + dr.x,
          y: (ux * sa + uy * ca) * sp + dr.y,
          z: (Math.random() * 1.4 - 0.5) * E.z * sp + dr.z
        },
        cr: Math.hypot(dr.x, dr.y, dr.z),                         // velocidad de crucero (deriva lenta)
        r: Math.sqrt(Math.abs(area) / Math.PI) * C.colision.radio,   // radio de colisión
        m: Math.abs(area),                                        // masa ∝ área
        wb: { x: rd() * E.giro, y: rd() * E.giro, z: rd() * E.giro },
        w: { x: rd() * F.giro, y: rd() * F.giro, z: rd() * F.giro }
      });

      grupo.add(mesh);
    });

    panel.visible = false;

    tRoto = 0;
    arrancar();

    window.dispatchEvent(new CustomEvent('cristal:roto'));
  }

  /* el tubo ya cubre la pantalla: aparece el cristal entero y, tras `entera` s, se rompe */
  function mostrar() {

    if (!activo || visible || roto) return;

    visible = true;

    clearTimeout(tRespaldo);
    clearTimeout(tEvento);

    dibujar();

    cont.style.transition = `opacity ${C.aparicion}s linear`;
    cont.style.opacity = '1';

    tEvento = setTimeout(romper, C.entera * 1000);
  }

  /* ---------- bucle: solo corre cuando hace falta ---------- */

  function rebote(pos, lim, v, eje) {

    if (pos > lim && v[eje] > 0) v[eje] *= -0.7;
    else if (pos < -lim && v[eje] < 0) v[eje] *= -0.7;
  }

  /* choques elásticos entre fragmentos: esferas aplastadas en z (zPeso) con masa ∝ área */
  function colisiones() {

    const e = C.colision.rebote;
    const zp = C.colision.zPeso;
    const n = frag.length;

    for (let i = 0; i < n; i++) {

      const a = frag[i];
      if (tRoto < a.t0) continue;

      const pa = a.mesh.position;

      for (let j = i + 1; j < n; j++) {

        const b = frag[j];
        if (tRoto < b.t0) continue;

        const pb = b.mesh.position;
        const R = a.r + b.r;

        const dx = pb.x - pa.x;
        if (dx > R || dx < -R) continue;

        const dy = pb.y - pa.y;
        if (dy > R || dy < -R) continue;

        const dz = (pb.z - pa.z) * zp;
        const d2 = dx * dx + dy * dy + dz * dz;

        if (d2 >= R * R || d2 < 1e-6) continue;

        const dist = Math.sqrt(d2);
        const nx = dx / dist;
        const ny = dy / dist;
        const nz = dz / dist;

        const vn = (b.v.x - a.v.x) * nx + (b.v.y - a.v.y) * ny + (b.v.z - a.v.z) * zp * nz;

        if (vn >= 0) continue;      // ya se están separando

        const J = -(1 + e) * vn / (1 / a.m + 1 / b.m);

        a.v.x -= J * nx / a.m;  a.v.y -= J * ny / a.m;  a.v.z -= J * nz / a.m / zp;
        b.v.x += J * nx / b.m;  b.v.y += J * ny / b.m;  b.v.z += J * nz / b.m / zp;

        /* el golpe los hace girar */
        const giro = Math.min(3, -vn / 150);

        a.wb.x += rd() * giro; a.wb.y += rd() * giro; a.wb.z += rd() * giro;
        b.wb.x += rd() * giro; b.wb.y += rd() * giro; b.wb.z += rd() * giro;
      }
    }
  }

  function arrancar() {

    if (raf !== null || !despierto || !activo || document.hidden) return;

    tPrev = performance.now();
    raf = requestAnimationFrame(bucle);
  }

  function parar() {

    if (raf !== null) cancelAnimationFrame(raf);
    raf = null;
  }

  function bucle(ahora) {

    const dt = Math.min((ahora - tPrev) / 1000, 0.05);
    tPrev = ahora;

    if (roto) {

      tRoto += dt;

      const kB = Math.exp(-C.explosion.decaimiento * dt);
      const zMax = D * 0.3;
      const zMin = D * 0.45;

      for (const s of frag) {

        if (tRoto < s.t0) continue;

        const m = s.mesh;
        const v = s.v;

        /* empuje suave hacia la esquina más cercana: máximo en el centro, nulo cerca de las esquinas */
        if (C.esquinas.fuerza) {

          const px = m.position.x;
          const py = m.position.y;
          const rn = Math.hypot(px / (W / 2), py / (H / 2)) / Math.SQRT2;
          const f = Math.max(0, 1 - rn / C.esquinas.alcance);

          if (f > 0) {
            const tx = (px < 0 ? -W / 2 : W / 2) - px;
            const ty = (py < 0 ? -H / 2 : H / 2) - py;
            const l = Math.hypot(tx, ty) || 1;
            const a = C.esquinas.fuerza * f * dt;

            v.x += tx / l * a;
            v.y += ty / l * a;
          }
        }

        m.position.x += v.x * dt;
        m.position.y += v.y * dt;
        m.position.z += v.z * dt;

        m.rotation.x += (s.wb.x + s.w.x) * dt;
        m.rotation.y += (s.wb.y + s.w.y) * dt;
        m.rotation.z += (s.wb.z + s.w.z) * dt;

        /* el exceso de velocidad sobre la deriva decae: queda el flotar lento */
        const sp = Math.hypot(v.x, v.y, v.z);

        if (sp > s.cr) {
          const f = (s.cr + (sp - s.cr) * kB) / sp;
          v.x *= f; v.y *= f; v.z *= f;
        }

        s.wb.x *= kB; s.wb.y *= kB; s.wb.z *= kB;

        const esc = (D - m.position.z) / D;

        rebote(m.position.x, (W / 2) * esc * 1.05, v, 'x');
        rebote(m.position.y, (H / 2) * esc * 1.05, v, 'y');

        if (m.position.z > zMax && v.z > 0) v.z *= -0.7;
        else if (m.position.z < -zMin && v.z < 0) v.z *= -0.7;
      }

      if (C.colision.activa) colisiones();
    }

    /* el fondo (con el texto) se acuesta sobre el eje X tras romperse el cristal */
    if (roto && C.texto && C.texto.angulo) {
      const G = C.texto.giro;
      const p = Math.min(1, Math.max(0, (tRoto - G.espera) / G.duracion));

      fondo.rotation.x = -THREE.MathUtils.degToRad(C.texto.angulo) * (1 - Math.pow(1 - p, 3));
    }

    /* paralaje con el ratón (mueve los reflejos sobre el vidrio) */
    let moviendo = false;

    if (C.parallax) {
      const tx = raton.x * W * C.parallax;
      const ty = raton.y * H * C.parallax;
      const k = Math.min(1, dt * 4);

      camX += (tx - camX) * k;
      camY += (ty - camY) * k;

      moviendo = Math.abs(tx - camX) + Math.abs(ty - camY) > 0.3;

      camera.position.x = camX;
      camera.position.y = camY;
      camera.lookAt(0, 0, 0);
    }

    dibujar();

    /* cristal entero y cámara quieta: se detiene (0 % de uso hasta el próximo movimiento) */
    raf = (roto || moviendo) ? requestAnimationFrame(bucle) : null;
  }

  window.addEventListener('pointermove', (e) => {

    raton.x = (e.clientX / window.innerWidth) * 2 - 1;
    raton.y = -((e.clientY / window.innerHeight) * 2 - 1);

    if (C.parallax) arrancar();
  }, { passive: true });

  document.addEventListener('visibilitychange', () => {

    if (document.hidden) parar();
    else if (roto || C.parallax) arrancar();
  });

  /* ---------- ciclo de vida ---------- */

  function reiniciar() {

    parar();

    frag.forEach((s) => {
      grupo.remove(s.mesh);
      s.mesh.geometry.dispose();
    });

    frag.length = 0;

    roto = false;
    visible = false;
    fondo.rotation.x = 0;
    panel.visible = true;
    camX = 0;
    camY = 0;

    if (renderer) renderer.clear();
  }

  /* secciones 7 y 8: se prepara (shaders compilados, 1 frame) con el canvas aún oculto */
  function despertar() {

    clearTimeout(tSueno);

    if (despierto) return;
    if (!montar()) return;

    despierto = true;
    cont.style.visibility = 'visible';
    ajustar();
  }

  /* fuera de 7–8: todo detenido y el buffer de dibujo reducido a 1×1 */
  function dormir() {

    if (!despierto) return;

    activo = false;
    despierto = false;

    clearTimeout(tRespaldo);
    clearTimeout(tEvento);
    clearTimeout(tReset);

    reiniciar();

    cont.style.transition = 'opacity .5s ease';
    cont.style.opacity = '0';
    cont.style.visibility = 'hidden';

    if (texFondo) {
      texFondo.dispose();
      texFondo = null;
      fondo.material.map = null;
      fondo.material.color.set(new THREE.Color(C.colorFondo));
      fondo.material.needsUpdate = true;
    }

    if (renderer) {
      renderer.setSize(1, 1, false);
      renderer.renderLists.dispose();
    }
  }

  function entrar() {

    if (activo) return;

    despertar();
    if (!despierto) return;

    clearTimeout(tReset);

    activo = true;
    visible = false;

    if (roto || raf !== null) reiniciar();

    ajustar();

    /* oculto hasta que el tubo cubra la pantalla ('tubo:fondo'); respaldo por si no llega */
    cont.style.opacity = '0';
    tRespaldo = setTimeout(mostrar, C.respaldo * 1000);
  }

  function salir() {

    if (!activo) return;

    activo = false;
    visible = false;

    clearTimeout(tRespaldo);
    clearTimeout(tEvento);
    parar();

    cont.style.transition = 'opacity .5s ease';
    cont.style.opacity = '0';

    tReset = setTimeout(reiniciar, 650);
  }

  window.addEventListener('secciones:cambio', (e) => {

    const s = e.detail && e.detail.seccion;

    if (s === idx) {
      entrar();
    } else {
      salir();

      if (s === idx - 1) {
        despertar();
      } else {
        clearTimeout(tSueno);
        tSueno = setTimeout(dormir, 700);   // espera a que termine el fundido
      }
    }
  });

  window.addEventListener('tubo:fondo', (e) => {

    if (!activo || visible || roto || !e.detail || !e.detail.activo) return;

    mostrar();
  });

  new ResizeObserver(ajustar).observe(cont);

  cont.style.opacity = '0';
  cont.style.visibility = 'hidden';

  window.cristalAbout = {
    config: C,
    entrar,
    salir,
    romper,
    mostrar,
    reiniciar,
    ajustar,
    despertar,
    dormir,
    escena: scene,
    camara: camera
  };
}
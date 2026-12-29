import * as THREE from 'three';
import { crearEmbudo, PERFIL_EMBUDO } from './embudofisica.js';
import { VERTICE, FRAGMENTO_VIDRIO, FRAGMENTO_CROMO } from './shadersembudo.js';
import { LedMatrix } from './ledMatrix.js';
/* =========================================================
   CRISTAL ROTO (sección 8) — VERSIÓN CON DEPURACIÓN

   DEPURACIÓN:
     · Todos los logs salen en consola con el prefijo [cristal].
     · Abre la página con ?mat al final (aboutme.html?mat) para dibujar las
       esferas con un material sólido (sin transmisión) y descartar el vidrio.
     · Para apagar los logs: DBG = false (dentro de iniciar).

   FONDO DE ESTUDIO (secciones 9 a 12):
     · Un plano propio (`estudio`) con degradado blanco suave, siempre detrás de todo y
       pegado a la cámara: cubre la pantalla aunque la cámara baje por el tubo.
     · Ajustes en ANIM.cristal.nube.estudio (activo, centro, borde, radio, altura).
     · El plano 'Fondo_blanco' del modelo se oculta mientras el estudio está activo.

   MONEDAS (secciones 11 y 12):
     · Cada esfera que se desvanece al final del tubo deja una moneda que cae y desaparece.
     · Cada moneda que aparece dispara el golpe de la salida (base plástica + disco metálico),
       copiado de la animación de Blender. Ajustes en PULSO_SALIDA.
     · Ajustes en ANIM.cristal.nube.moneda (modelo, diametro, gravedad, vida, maximo...).

   Marcado (dentro de la sección 8):
     <section ... data-cristal>
       <div class="escena-cristal"><canvas></canvas></div>

   Eventos: escucha 'secciones:cambio' y 'tubo:fondo'; emite 'cristal:roto' y 'cristal:nube'.
   Consola: cristalAbout.romper() / .reiniciar() / .transformar() / .monedas() / .golpe() / .config
   Ajustes en ANIM.cristal (animaciones.js).
   ========================================================= */

const A_ANIM = window.ANIM || {};

/* =========================================================
   GOLPE DE LA SALIDA (copiado de la animación de Blender)
   Cada vez que se llama golpe(), la base plástica y el disco
   metálico dan un pulso hacia arriba. Si caen varias monedas
   seguidas, los pulsos se combinan sin saltos.
   Valores en unidades del modelo (= metros de Blender).
   ========================================================= */
const PULSO_SALIDA = {
  fps: 24,
  piezas: [
    // nombre del objeto en el .glb, altura del pico, frame del pico, frame final (desde el frame 1)
    { nombre: 'Salida_base_plastica', altura: 0.08, pico: 3, fin: 7 },
    { nombre: 'Salida_disco_metal',   altura: 0.03, pico: 4, fin: 7 },
  ],
  intensidad: 1,   // multiplica la altura (2 = golpe el doble de fuerte)
};

function crearPulsoSalida(raiz) {
  const P = PULSO_SALIDA;
  const suave = (k) => 0.5 - 0.5 * Math.cos(Math.PI * k);   // ease in-out (igual que las curvas AUTO de Blender)

  const piezas = P.piezas.map((d) => {
    const obj = raiz.getObjectByName(d.nombre);
    if (!obj) console.warn('Pulso salida: no encontré', d.nombre, 'en el modelo');
    return obj ? { ...d, obj, y0: obj.position.y } : null;
  }).filter(Boolean);

  const golpes = [];   // segundos transcurridos de cada golpe activo
  const durMax = Math.max(...P.piezas.map((d) => d.fin)) / P.fps;

  function curva(d, t) {   // t en segundos → desplazamiento
    const f = t * P.fps;
    if (f <= 0 || f >= d.fin) return 0;
    const k = f < d.pico ? suave(f / d.pico) : 1 - suave((f - d.pico) / (d.fin - d.pico));
    return d.altura * P.intensidad * k;
  }

  return {
    golpe() { golpes.push(0); },
    update(dt) {
      if (!piezas.length) return;
      for (let i = golpes.length - 1; i >= 0; i--) {
        golpes[i] += dt;
        if (golpes[i] > durMax) golpes.splice(i, 1);
      }
      for (const p of piezas) {
        let off = 0;
        for (const t of golpes) off = Math.max(off, curva(p, t));   // varios golpes: manda el más alto
        p.obj.position.y = p.y0 + off;
      }
    },
    /* deja las piezas en su sitio original (al salir de la sección o limpiar monedas) */
    reset() {
      golpes.length = 0;
      for (const p of piezas) p.obj.position.y = p.y0;
    },
  };
}

const DEF = {
  zIndex: 50,               // por encima del tubo (2) y por debajo de la barra de navegación (1000)
  contenedor: '.escena-cristal',
  seccion: '[data-cristal]',

  grosor: 0.02,             // grosor del cristal (fracción del lado menor)
  bisel: { alto: 0.4, segmentos: 6, fragmentos: false },
  fov: 30,
  pixelRatioMax: 1.5,

  /* vidrio limpio: transmisión + refracción sobre el plano de fondo */
  color: 0xffffff,
  rugosidad: 0.03,
  ior: 1.5,
  refraccion: 120,
  dispersion: 6,
  iridiscencia: 0.2,
  reflejo: 2,

  /* plano de fondo: color plano del tubo, sin luces */
  colorFondo: (A_ANIM.tubo && A_ANIM.tubo.color) || '#0048ff',

  /* texto en el fondo (detrás del vidrio: se refracta) */
  texto: {
    contenido: 'LA EXPERIENCIA DEL USUARIO ES LO MIO',
    mayusculas: true,
    lineas: 3,
    color: '#ffffff',
    fuente: 'bold',
    interlineado: 1.15,

    angulo: 25,
    giro: { espera: 0, duracion: 0.7 },
    y: 0,

    margen: { escritorio: 0.2, tablet: 0.15, movil: 0.10 },
    cortes: { movil: 768, tablet: 1024 }
  },

  /* sección 9: esferas de cristal de color con física de campo de gravedad */
  nube: {
    activa: true,
    colorFondo: '#ffffff',  // respaldo si estudio.activo = false (fondo plano de la sección 9)

    /* fondo de estudio blanco para las secciones 9, 10, 11 y 12 */
    estudio: {
      activo: true,
      centro: '#ffffff',    // color del centro del degradado
      borde: '#e4e8f7',     // color hacia las esquinas (lavanda muy suave, como el render)
      radio: 0.78,          // hasta dónde llega el blanco puro (0..1; más = más blanco)
      altura: 0.44          // posición vertical del foco de luz (0 = arriba, 1 = abajo)
    },

    cantidad: { escritorio: 90, movil: 50 },
    escala: { escritorio: 1, movil: 0.5 },
    y: 0,
    probCristal: 0.55,      // proporción de esferas de cristal; el resto son de plástico (1 = todas de cristal)
    colores: ['#ffffff', '#f4f7ff', '#dfe9ff', '#bcd2ff', '#8fb3ff', '#5b8cff', '#2f63ff', '#1a44d6', '#0d2a99'],

    rugosidad: 0.05,
    ior: 1.485,
    refraccion: 60,
    dispersion: 4,
    iridiscencia: 0.1,
    reflejo: 0.7,           // intensidad de los reflejos del entorno en el cristal (antes 2: parecían espejos)
    especular: 0.6,         // brillo especular del cristal (1 = máximo)

    /* plástico: más rugoso y con barniz suave, reflejos difusos */
    mate: { rugosidad: 0.38, clearcoat: 0.45, clearcoatRugosidad: 0.3, reflejo: 0.6 },

    /* luz de la sección 9 */
    luz: 0.45,              // luz direccional (en la sección 8 se usa la luz general)
    entorno: {              // entorno de reflejos propio de la sección 9: suave y difuso
      intensidad: 0.35,     // multiplica el brillo de los softboxes (1 = igual que el cristal grande)
      desenfoque: 0.08,     // desenfoque de los reflejos (0.02 = nítidos, 0.1+ = muy difusos)
      fondo: 0xaab4dc       // color ambiente del entorno (más claro = esferas más luminosas)
    },

    fisica: {
      atraccion: 0.0035,
      amortiguacion: 0.91,
      rebotePared: -0.3,
      reboteSuelo: 0.3,
      elasticidad: 0.02,
      choque: 0.28,
      subpasos: 4,
      entrada: 2.2,
      repulsion: { fuerza: 0.05, radio: 4.4, impulso: 3.2, clic: { fuerza: 1.7, radio: 1.4 } }
    },

    transformacion: { duracion: 0.5, escalonado: 0.35 },

    /* sección 10: las esferas caen por gravedad sobre el embudo del modelo 3D */
    embudo: {
      activo: true,
      radio: { escritorio: 0.27, movil: 0.46 },   // radio del borde = fracción del ancho visible
      borde: 0.28,            // el borde queda a esta fracción del alto por debajo del centro
      subida: 1.5,            // segundos que tarda en subir el embudo
      bajada: 0.9,            // segundos que tarda en bajar al volver a la sección 9
      gravedad: 0.0032,       // por paso de 60 Hz (más = cae más rápido)
      amortiguacion: 0.992,   // resistencia del aire (1 = ninguna)
      rebote: 0.28,           // rebote contra el embudo y la plataforma
      friccion: 0.985,        // fracción de velocidad que se conserva en cada roce
      velMax: 0.35,           // tope de velocidad por paso (evita atravesar paredes)

      /* fuerza hacia el embudo: que ninguna esfera se quede fuera */
      guia: 0.004,            // resorte hacia el eje: cuanto más lejos, más empuja
      zona: 0.5,              // fracción del radio donde el resorte no actúa
      zonaEmpuje: 0.85,       // más allá de esta fracción del radio hay empuje constante
      empuje: 0.010,          // empuje constante hacia el eje (vence la fricción de la plataforma)
      centrado: 0.002,        // centrado dentro del cuenco, hacia el cuello

      tapon: false,           // false = las esferas entran al tubo de cristal; true = cuello cerrado
      modelo: '../../src/objt/aboutme/embudo_dsain.glb',   // modelo de Blender, ruta relativa a este archivo
      velSubida: 0.45,        // tope de velocidad al volver a la sección 9
      plataforma: true,       // sombra suave alrededor del hueco y colisión con la plataforma
      colorPlataforma: 0xe9ebf8,
      colorEmbudo: 0xf4f5fc,
      colorFondoModelo: '#ffffff',   // plano 'Fondo_blanco' del modelo (solo se usa si estudio.activo = false)

      /* shaders del tubo (ver shadersembudo.js); colores en sRGB 0..1 */
      vidrio: {
        tinte: [0.90, 0.94, 1.0],     // color del cuerpo (casi incoloro)
        borde: [0.78, 0.87, 1.0],     // color hacia el borde del tubo
        opacidad: 0.10,               // opacidad del cuerpo (cada cara)
        bordeOpacidad: 0.60,          // opacidad extra en el borde
        f0: 0.04,                     // reflectancia de frente (fresnel)
        reflejo: 1.0                  // fuerza del reflejo del estudio
      },
      cromo: {
        tinte: [0.93, 0.95, 1.0],     // tinte del metal
        brillo: 1.0
      }
    },

    /* sección 11: la cámara baja por el tubo y las esferas pasan una tras otra */
    flujo: {
      activo: true,
      mitad: 0.6,             // sección 11: punto del tubo al que apunta la cámara (0 = cuello, 1 = salida)

      /* CÁMARA POR SECCIÓN Y POR RANGO DE PANTALLA (los mismos cortes que los @media de _aboutme.scss):
           escritorio  → más de 1024px
           tablet      → 769px a 1024px
           movil       → 481px a 768px
           movilChico  → hasta 480px
         En cada rango, para cada sección (10, 11, 12):
           x, y      → desplazamiento de la cámara, en fracción del alto de pantalla (y positivo = sube la cámara, el contenido baja)
                       se suma al punto de anclaje: s10 = vista base · s11 = mitad del tubo · s12 = salida del tubo
           z         → distancia: 1 = la base · menos = más cerca · más = más lejos
           delay     → segundos de espera antes de que la cámara empiece a moverse HACIA esa sección
           velocidad → 1 = 2.2 s por tramo · 2 = el doble de rápido · 0.5 = el doble de lento
         Lo que no escribas en un rango se toma de 'escritorio'. */
      camara: {
        escritorio: {
          seccion10: { x: 0, y: 0, z: 1,    delay: 0, velocidad: 1 },
          seccion11: { x: 0, y: 0, z: 1.6,  delay: 0, velocidad: 1 },
          seccion12: { x: 0, y: 0, z: 1.25, delay: 0, velocidad: 1 }
        },
        tablet: {                       // valores de partida: sin probar en pantalla real
          seccion10: { x: 0, y: 0, z: 1,    delay: 0, velocidad: 1 },
          seccion11: { x: 0, y: 0, z: 1.3,  delay: 0, velocidad: 1 },
          seccion12: { x: 0, y: 0, z: 1.05, delay: 0, velocidad: 1 }
        },
        movil: {
          seccion10: { x: 0, y: 0, z: 1,    delay: 0, velocidad: 1 },
          seccion11: { x: 0, y: 0, z: 0.99, delay: 0, velocidad: 1 },
          seccion12: { x: 0, y: 0, z: 0.78, delay: 0, velocidad: 1 }
        },
        movilChico: {
          seccion10: { x: 0, y: 0, z: 1,    delay: 0, velocidad: 1 },
          seccion11: { x: 0, y: 0.2, z: 0.70, delay: 0, velocidad: 1 },
          seccion12: { x: 0, y: 0, z: 0.78, delay: 0, velocidad: 1 }
        }
      },
      intervalo: 0.7,         // segundos entre una esfera y la siguiente
      velTubo: 0.1,           // tope de velocidad dentro del tubo (por paso de 60 Hz)
      radioMax: 0.7,          // las esferas más grandes se encogen a este radio para caber en el cuello
      /* final del tubo: CUÁNDO empieza la esfera a encogerse y CUÁNTO tarda en desaparecer */
      finTubo: 1,           // altura (en metros de Blender) por encima del disco de salida donde empieza a encogerse
                              //   (más = antes, más arriba en el tubo · 0 = justo al tocar el disco · el disco está ~0.25 bajo el centro de la cámara de cristal)
      desvanecer: 0.2        // segundos que tarda cada esfera en encogerse hasta desaparecer (más = más lento)
    },

        /* pantalla LED de la salida (plano 'Pantalla_LED' del modelo) */
    pantalla: {
      activa: true,
      objeto: 'Pantalla_LED',   // nombre del plano en el .glb
      filas: 12,                // filas de LEDs (las columnas salen de la proporción del plano)
      velocidad: 14,            // columnas por segundo
      colorOn: '#4f7bff',
      colorOff: '#0a1450',
      fondo: '#030826',
      negrita: true,           // true = letras más gruesas
      punto: 0.4,               // tamaño del LED (0.5 = se tocan entre sí)
      direccion: 'left',        // 'left' = de derecha a izquierda · 'right' = de izquierda a derecha
mensajes: {
  es: ['ENTREVISTAS + MÉTRICAS', 'DATOS > INSIGHTS', 'INSIGHTS > DISEÑO', 'UX/UI CON SENTIDO'],
  en: ['INTERVIEWS + METRICS', 'DATA > INSIGHTS', 'INSIGHTS > DESIGN', 'MEANINGFUL UX/UI'],
  fr: ['ENTRETIENS + MÉTRIQUES', 'DONNÉES > INSIGHTS', 'INSIGHTS > DESIGN', 'UX/UI AVEC SENS']
}
    },

    /* monedas: cada esfera que llega al final del tubo se convierte en una moneda */
    moneda: {
      activa: true,
      modelo: '../../src/objt/piedepagina/monedadsain.glb',   // RUTA del modelo de la moneda, relativa a este archivo
      diametro: 1.1,          // tamaño de la moneda en unidades de la simulación (las esferas miden hasta 1.4)
      orientacion: [0, 0, 0], // rotación inicial del modelo en grados [x, y, z], para dejarla de frente
      aparicion: 0.45,        // segundos que tarda en crecer (se solapa con el desvanecer de la esfera)
      gravedad: 0.0025,       // caída por paso de 60 Hz (0 = se queda flotando donde aparece)
      herencia: 0.6,          // fracción de la velocidad de la esfera que conserva
      giro: 3,                // giro alrededor del eje vertical (rad/s)
      vida: 3.2,              // segundos hasta que desaparece
      desvanecer: 0.5,        // segundos del fundido final
      reflejo: 1.6,           // intensidad de los reflejos del entorno sobre el metal
      maximo: 20              // tope de monedas a la vez: si se supera, se quita la más antigua
    },

    ocultarTexto: true
  },

  luz: 1.2,

  canto: { color: 0x8fdcff, distancia: 140, grosor: 150 },

  esquinas: { fuerza: 77, alcance: 0.5 },

  colision: { activa: true, radio: 0.85, rebote: 0.8, zPeso: 0.35 },

  /* rotura */
  fragmentos: 70,
  irregular: 0,
  concentracion: 0.7,
  impacto: { x: 0.5, y: 0.45 },

  /* tiempos (segundos) */
  entera: 0.2,
  aparicion: 0.04,
  respaldo: 1.4,
  grieta: 0,

  explosion: { velocidad: 700, z: 0.6, decaimiento: 2.4, giro: 3.5 },
  deriva: { velocidad: 14, giro: 0.35 },

  parallax: 0.05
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

/* semillas: parte concentrada alrededor del impacto y parte repartida */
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

/* aristas dentadas (solo si C.irregular > 0) */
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

    const bx = Math.abs(p[0] - r[0]) < 0.5 && Math.abs(Math.abs(p[0]) - W / 2) < 0.5;
    const by = Math.abs(p[1] - r[1]) < 0.5 && Math.abs(Math.abs(p[1]) - H / 2) < 0.5;

    if (bx || by) continue;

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

if (cont) {
  document.body.appendChild(cont);   // fuera de <main>: fixed real y z-index global
  iniciar(cont);
} else {
  console.error('[cristal] no existe el contenedor', C.contenedor);
}

/* entorno de estudio: fondo oscuro con softboxes de colores (lo que refleja el vidrio) */
function crearEntorno(renderer, factor = 1, sigma = 0.02, fondo = 0x141a3a) {

  const e = new THREE.Scene();
  e.background = new THREE.Color(fondo);

  const caja = (w, h, color, inten, px, py, pz) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(inten * factor), side: THREE.DoubleSide })
    );
    m.position.set(px, py, pz);
    m.lookAt(0, 0, 0);
    e.add(m);
  };

  caja(6, 10, 0xffffff, 9, -8, 1, 4);
  caja(4, 10, 0xbfeaff, 8, 8, -1, 3);
  caja(14, 2.5, 0xffffff, 10, 0, 8, 2);
  caja(3, 9, 0xffd0f2, 5, -3, 0, 9);
  caja(3, 9, 0xc8f4ff, 6, 3, 0, 9);
  caja(2, 9, 0xffffff, 8, 0, 0, 9);
  caja(18, 4, 0x6f7fd0, 2, 0, -7, 6);
  caja(5, 18, 0xffffff, 14, 9, 3, 0);

  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(e, sigma).texture;
  pm.dispose();

  e.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });

  return tex;
}

/* tamaño mínimo del plano de fondo para que, inclinado `rx` rad, siga cubriendo la pantalla */
function coberturaX(rx, W, H, D, zf) {

  const base = (D - zf) / D;
  const c = Math.cos(rx);
  const sn = Math.sin(rx);

  const esq = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

  for (let a = 1; a <= 4; a += 0.02) {

    const w = a * W * base / 2;
    const h = a * H * base / 2;

    const q = esq.map(([sx, sy]) => {
      const x = sx * w;
      const y = sy * h * c;
      const z = zf + sy * h * sn;
      const f = D / (D - z);
      return [x * f, y * f];
    });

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

  /* ===== DEBUG ===== */
  const DBG = true;
  const MAT_TEST = location.search.includes('mat');   // aboutme.html?mat → esferas con material sólido
  const log = (...a) => DBG && console.log('%c[cristal]', 'color:#0af;font-weight:bold', ...a);
  let dbgT = 0;

  const secs = [...document.querySelectorAll('.contenedorproyectos > section')];
  let idx = secs.findIndex((s) => s.matches(C.seccion));

  if (idx === -1) {
    idx = secs.findIndex((s) => s.id === 'section_ocho');
  }

  if (idx === -1) {
    console.error('cristalabout.js: no encuentro la sección 8 (falta data-cristal o id="section_ocho").');
    return;
  }

  log('init', {
    idx,
    totalSecciones: secs.length,
    id: secs[idx] && secs[idx].id,
    padreContenedor: cont.parentElement.tagName,
    MAT_TEST,
    nubeActiva: C.nube.activa
  });

  const canvas = cont.querySelector('canvas') || cont.appendChild(document.createElement('canvas'));

  /* estilos imprescindibles en línea */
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

  /* ---------- recursos CPU ---------- */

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
    side: THREE.DoubleSide
  });

  /* lados del vidrio */
  const matLado = matCara.clone();
  matLado.thickness = C.canto.grosor;
  matLado.attenuationColor = new THREE.Color(C.canto.color);
  matLado.attenuationDistance = C.canto.distancia;
  matLado.envMapIntensity = C.reflejo * 1.4;

  /* plano de fondo */
  const fondo = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(C.colorFondo), toneMapped: false })
  );

  /* plano de estudio (secciones 9 a 12): degradado blanco suave pegado a la cámara */
  function texturaEstudio() {

    const S = C.nube.estudio;
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 512;

    const x = cv.getContext('2d');
    const gr = x.createRadialGradient(256, 512 * S.altura, 0, 256, 512 * S.altura, 512 * 0.75);

    gr.addColorStop(0, new THREE.Color(S.centro).getStyle());
    gr.addColorStop(Math.min(0.99, Math.max(0.01, S.radio * 0.6)), new THREE.Color(S.centro).getStyle());
    gr.addColorStop(1, new THREE.Color(S.borde).getStyle());

    x.fillStyle = gr;
    x.fillRect(0, 0, 512, 512);

    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;

    return t;
  }

  const estudio = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: texturaEstudio(), toneMapped: false, dithering: true, depthWrite: true })
  );
  estudio.visible = false;
  estudio.frustumCulled = false;
  estudio.renderOrder = -10;

  const luz = new THREE.DirectionalLight(0xffffff, C.luz);
  luz.position.set(-400, 600, 900);

  scene.add(fondo, estudio, luz);

  const mats = [matCara, matLado];

  /* cristal de color (esferas de la nube) */
  const matPlastico = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    metalness: 0,
    roughness: C.nube.rugosidad,
    transmission: 1,
    ior: C.nube.ior,
    thickness: C.nube.refraccion,
    dispersion: C.nube.dispersion,
    iridescence: C.nube.iridiscencia,
    iridescenceIOR: 1.3,
    iridescenceThicknessRange: [200, 600],
    specularIntensity: C.nube.especular,
    envMapIntensity: C.nube.reflejo,
    side: THREE.FrontSide
  });

  /* esferas mate */
  const matMate = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    metalness: 0,
    roughness: C.nube.mate.rugosidad,
    clearcoat: C.nube.mate.clearcoat,
    clearcoatRoughness: C.nube.mate.clearcoatRugosidad,
    envMapIntensity: C.nube.mate.reflejo
  });

  const panel = new THREE.Mesh(new THREE.BufferGeometry(), mats);
  const grupo = new THREE.Group();
  const frag = [];

  scene.add(panel, grupo);

  /* monedas (secciones 11 y 12): en coordenadas del mundo */
  const grupoMonedas = new THREE.Group();
  scene.add(grupoMonedas);

  /* ---------- estado ---------- */

  let renderer = null;

  let W = 1, H = 1, D = 1, g = 10;

  let despierto = false;
  let activo = false;
  let roto = false;
  let visible = false;
  let raf = null;
  let congelado = false;    // true mientras se está en el pie de página
  let tPrev = 0;
  let tRoto = 0;

  let tRespaldo = null, tEvento = null, tReset = null, tSueno = null;

  let texFondo = null;
  let pW = 0, pH = 0;
  let F = 1.15;

  /* esferas de la nube (sección 9) */
  let enNube = false;
  let tNube = 0;
  let vuelta = false;       // esferas → fragmentos en curso (sección 9 → 8)
  let tVuelta = 0;
  let nubeMesh = null;
  let nubeMate = null;
  let nbAcc = 0, nbPx = 0, nbPy = 0, nbTiene = false;
  let oct = [];
  let textoOculto = false;
  let geoEsfera = null;
  let envNube = null;       // entorno suave de la sección 9
  let mxPrev = 0, myPrev = 0, vmx = 0, vmy = 0;

  /* sección 10: embudo y caída por gravedad */
  let emb = null;           // { grupo, col, zMin, zMax }
  const flujo = { on: false, fase: 0, p: 0, t: 0, espera: 0, metaPrev: 0 };   // fase 1 = sección 11, fase 2 = sección 12; p = progreso de la cámara (0..2)
  let salida = null;        // centro de la cámara de salida del modelo, en unidades del modelo { x, y }
  let caida = null;         // { g: gravedad activa, bajando, fy, desde, t, dur }
  let glb = null;           // escena del modelo de Blender, ya cargada
  let glbPromesa = null;
  let pulsoSalida = null;   // golpe de la base plástica y el disco metálico (se crea al cargar el modelo)

  let led = null;           // pantalla LED de la salida (se crea al cargar el modelo)

  /* monedas */
  let monedaBase = null;     // modelo normalizado (tamaño 1, centrado)
  let monedaPromesa = null;
  let monedas = [];          // { obj, p, v, w, t }
  let envEstudio = null;     // entorno brillante del cristal grande: lo usan las monedas

  let camX = 0, camY = 0;
  const raton = { x: 0, y: 0, hay: false, abajo: false };

  /* ---------- fondo de estudio ---------- */

  const estudioOn = () => !!(C.nube.estudio && C.nube.estudio.activo);

  /* activa/desactiva el estudio; mientras está activo el fondo azul con texto se oculta */
  function ponerEstudio(on) {

    const v = !!on && estudioOn();

    estudio.visible = v;
    fondo.visible = !v;

    /* el plano 'Fondo_blanco' del modelo sobra mientras el estudio cubre la pantalla */
    if (glb) {
      glb.traverse((o) => {
        if (o.isMesh && o.userData.tipo === 'fondo') o.visible = !v;
      });
    }
  }

  /* el plano sigue a la cámara y cubre siempre toda la vista (también al bajar por el tubo) */
  function actualizarEstudio() {

    if (!estudio.visible) return;

    const zf = -D * 0.9;
    const dist = camera.position.z - zf;
    const alto = 2 * dist * Math.tan(THREE.MathUtils.degToRad(C.fov / 2));

    estudio.position.set(camera.position.x, camera.position.y, zf);
    estudio.scale.set(alto * (W / H) * 1.5, alto * 1.5, 1);
  }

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
    envEstudio = env;

    matCara.envMap = env;
    matLado.envMap = env;
    matCara.needsUpdate = true;
    matLado.needsUpdate = true;
    matPlastico.envMap = env;
    matPlastico.needsUpdate = true;
    matMate.envMap = env;
    matMate.needsUpdate = true;

    if (document.fonts && C.texto && C.texto.contenido) {
      document.fonts.load(`100px "${C.texto.fuente}"`, C.texto.contenido).then(() => {
        if (despierto) {
          pintarFondo();
          dibujar();
        }
      }).catch(() => {});
    }

    log('renderer montado');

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

    panel.position.z = -(g - bt);
  }

  /* fondo = color plano del tubo + texto blanco, en una sola textura opaca */
  function pintarFondo() {

    const T = C.texto;
    const cw = 2048;
    const ch = Math.max(2, Math.round(cw * H / W));

    const cv = document.createElement('canvas');
    cv.width = cw;
    cv.height = ch;

    const x = cv.getContext('2d');

    /* en la sección 9 (nube) el fondo cambia al color de C.nube.colorFondo */
    const bg = (enNube && C.nube.colorFondo) ? C.nube.colorFondo : C.colorFondo;

    x.fillStyle = new THREE.Color(bg).getStyle();
    x.fillRect(0, 0, cw, ch);

    if (T && T.contenido && !textoOculto) {

      const fam = `"${T.fuente}", sans-serif`;
      const texto = T.mayusculas ? T.contenido.toUpperCase() : T.contenido;
      const palabras = texto.split(/\s+/).filter(Boolean);

      const M = T.margen;
      const vw = window.innerWidth;
      const margen = vw <= T.cortes.movil ? M.movil : vw <= T.cortes.tablet ? M.tablet : M.escritorio;

      const px = cw / (F * W);
      const libre = W * (1 - 2 * margen) * px;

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

    const zf = -D * 0.9;

    const rx = -THREE.MathUtils.degToRad((C.texto && C.texto.angulo) || 0);

    F = 1.15 * coberturaX(rx, W, H, D, zf);

    const k = (D - zf) / D * F;

    fondo.position.z = zf;
    fondo.scale.set(W * k, H * k, 1);

    if (!texFondo || pW !== W || pH !== H) pintarFondo();

    if (!roto) crearPanel();

    actualizarEstudio();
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
        v: {
          x: (ux * ca - uy * sa) * sp + dr.x,
          y: (ux * sa + uy * ca) * sp + dr.y,
          z: (Math.random() * 1.4 - 0.5) * E.z * sp + dr.z
        },
        cr: Math.hypot(dr.x, dr.y, dr.z),
        r: Math.sqrt(Math.abs(area) / Math.PI) * C.colision.radio,
        m: Math.abs(area),
        wb: { x: rd() * E.giro, y: rd() * E.giro, z: rd() * E.giro },
        w: { x: rd() * F.giro, y: rd() * F.giro, z: rd() * F.giro }
      });

      grupo.add(mesh);
    });

    panel.visible = false;

    tRoto = 0;
    log('romper(): fragmentos', frag.length);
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

    log('mostrar(): cristal entero visible');

    tEvento = setTimeout(romper, C.entera * 1000);
  }

  /* ---------- bucle ---------- */

  function rebote(pos, lim, v, eje) {

    if (pos > lim && v[eje] > 0) v[eje] *= -0.7;
    else if (pos < -lim && v[eje] < 0) v[eje] *= -0.7;
  }

  /* choques elásticos entre fragmentos */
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

        if (vn >= 0) continue;

        const J = -(1 + e) * vn / (1 / a.m + 1 / b.m);

        a.v.x -= J * nx / a.m;  a.v.y -= J * ny / a.m;  a.v.z -= J * nz / a.m / zp;
        b.v.x += J * nx / b.m;  b.v.y += J * ny / b.m;  b.v.z += J * nz / b.m / zp;

        const giro = Math.min(3, -vn / 150);

        a.wb.x += rd() * giro; a.wb.y += rd() * giro; a.wb.z += rd() * giro;
        b.wb.x += rd() * giro; b.wb.y += rd() * giro; b.wb.z += rd() * giro;
      }
    }
  }

  /* ---------- sección 9: campo de esferas ---------- */

  const easeOutBack = (t) => 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2);
  const clamp01 = (t) => Math.max(0, Math.min(1, t));
  const _m = new THREE.Object3D();
  const _q = new THREE.Quaternion();
  const _ax = new THREE.Vector3();

  /* caja de simulación: cámara virtual fov 38 a z = 11 */
  function cajaNube() {
    const vh = 2 * Math.tan(THREE.MathUtils.degToRad(19)) * 11;
    return { vh, vw: vh * W / H, s: H / vh };
  }
    /* factor de tamaño de las esferas según el dispositivo (mismo criterio que el embudo: vertical = móvil) */
  function escalaEsferas() {
    const e = C.nube.escala;
    if (typeof e === 'number') return e;
    return W < H ? e.movil : e.escritorio;
  }

  function crearNube() {

    const N = C.nube;
    const paleta = N.colores.map((c) => new THREE.Color(c));
    const { s: U } = cajaNube();

    /* UNA esfera por cada fragmento (si no hubiera fragmentos, usa nube.cantidad) */
    let n = frag.length;

    if (!n) {
      const cant = N.cantidad;
      n = typeof cant === 'number'
        ? cant
        : (window.innerWidth < 768 ? cant && cant.movil : cant && cant.escritorio);

      if (!Number.isFinite(n) || n <= 0) n = 96;
    }

    if (!geoEsfera) geoEsfera = new THREE.SphereGeometry(1, 40, 40);

    const flags = [];
    let nC = 0, nM = 0;

    for (let i = 0; i < n; i++) {
      const cris = Math.random() < N.probCristal;
      flags.push(cris);
      if (cris) nC++; else nM++;
    }

    const crear = (mat, cuenta) => {
      if (!cuenta) return null;
      const im = new THREE.InstancedMesh(geoEsfera, MAT_TEST ? new THREE.MeshNormalMaterial() : mat, cuenta);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false;
      scene.add(im);
      return im;
    };

    nubeMesh = crear(matPlastico, nC);
    nubeMate = crear(matMate, nM);

    /* tamaños: trozo grande → esfera grande (se reparten según el área del fragmento) */
    const radios = [];

    for (let i = 0; i < n; i++) {
      let r;
      const q = Math.random();
      if (q < 0.3) r = 0.27 + Math.random() * 0.12;
      else if (q < 0.8) r = 0.42 + Math.random() * 0.18;
      else r = 0.66 + Math.random() * 0.21;
            radios.push(r * escalaEsferas());
    }

    radios.sort((a, b) => a - b);

    const rDe = new Array(n);

    frag
      .map((_, i) => i)
      .sort((a, b) => frag[a].m - frag[b].m)
      .forEach((fi, k) => { rDe[fi] = radios[k]; });

    oct = [];
    let iC = 0, iM = 0;

    for (let i = 0; i < n; i++) {

      const r = rDe[i] !== undefined ? rDe[i] : radios[i];

      /* nace exactamente donde está su fragmento, con su giro y parte de su velocidad */
      const f = frag[i] || null;
      const p = new THREE.Vector3();
      const v = new THREE.Vector3();
      const qi = new THREE.Quaternion();

      if (f) {
        p.set(f.mesh.position.x / U, f.mesh.position.y / U, f.mesh.position.z / U);
        v.set(f.v.x / U / 60, f.v.y / U / 60, f.v.z / U / 60).multiplyScalar(0.35);
        qi.copy(f.mesh.quaternion);
      } else {
        p.set(rd() * 3, rd() * 2, 0);
        qi.setFromEuler(new THREE.Euler(rd() * 3, rd() * 3, rd() * 3));
      }

      const cris = flags[i];
      const mesh = cris ? nubeMesh : nubeMate;
      const idx = cris ? iC++ : iM++;

      mesh.setColorAt(idx, paleta[Math.floor(Math.random() * paleta.length)]);

      oct.push({
        id: i, p, v, r, m: r * r * r,
        q: qi,
        mesh, idx,
        frag: f,
        vs: 0,
        r0: r,            // radio original (la sección 11 encoge las grandes)
        desv: 0,          // >0: se está desvaneciendo al final del tubo
        fade: 1,
        pase: false,      // puede cruzar el tapón del cuello (sección 11)
        on: false,
        d: f ? f.dS : Math.random() * N.transformacion.escalonado,   // mismo retraso que su fragmento
        e: 0
      });
    }

    for (const im of [nubeMesh, nubeMate]) {
      if (im && im.instanceColor) im.instanceColor.needsUpdate = true;
    }

    nbAcc = 0;
    nbTiene = false;

    log('nube creada', {
      esferas: oct.length,
      fragmentos: frag.length,
      cristal: nubeMesh ? nubeMesh.count : 0,
      plastico: nubeMate ? nubeMate.count : 0,
      hijosEscena: scene.children.length
    });
  }

  /* ---------- sección 10: embudo y caída ---------- */

  const matEmb = {};

  function texturaSombra() {

    const cv = document.createElement('canvas');
    cv.width = cv.height = 256;

    const x = cv.getContext('2d');
    const g = x.createRadialGradient(128, 128, 0, 128, 128, 128);

    g.addColorStop(0, 'rgba(110,120,185,0.38)');
    g.addColorStop(0.6, 'rgba(110,120,185,0.38)');
    g.addColorStop(1, 'rgba(110,120,185,0)');

    x.fillStyle = g;
    x.fillRect(0, 0, 256, 256);

    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;

    return t;
  }

  function materialesEmbudo() {

    if (matEmb.plastico) return matEmb;

    const E = C.nube.embudo;

    /* mismo plástico que las esferas blancas, para que combinen */
    matEmb.plastico = matMate.clone();
    matEmb.plastico.color.set(E.colorEmbudo);
    matEmb.plastico.side = THREE.DoubleSide;

    /* piezas metálicas: shader de cromo (reflejo de un estudio procedural, sin depender del entorno) */
    matEmb.cromo = new THREE.ShaderMaterial({
      vertexShader: VERTICE,
      fragmentShader: FRAGMENTO_CROMO,
      uniforms: {
        uTinte: { value: new THREE.Vector3(...E.cromo.tinte) },
        uBrillo: { value: E.cromo.brillo }
      },
      toneMapped: false
    });

    /* cristal de los tubos: shader transparente (no transmisión), así se ven las esferas por dentro */
    matEmb.cristal = new THREE.ShaderMaterial({
      vertexShader: VERTICE,
      fragmentShader: FRAGMENTO_VIDRIO,
      uniforms: {
        uTinte: { value: new THREE.Vector3(...E.vidrio.tinte) },
        uBorde: { value: new THREE.Vector3(...E.vidrio.borde) },
        uOpacidad: { value: E.vidrio.opacidad },
        uBordeOpacidad: { value: E.vidrio.bordeOpacidad },
        uF0: { value: E.vidrio.f0 },
        uReflejo: { value: E.vidrio.reflejo }
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false
    });

    matEmb.luz = new THREE.MeshBasicMaterial({ color: 0x1a3cff, toneMapped: false });

    /* fondo blanco del modelo (solo se ve si estudio.activo = false) */
    matEmb.fondo = new THREE.MeshBasicMaterial({ color: new THREE.Color(E.colorFondoModelo), toneMapped: false, transparent: true, opacity: 0, depthWrite: true });
    matEmb.plano = new THREE.MeshBasicMaterial({ color: E.colorPlataforma, side: THREE.DoubleSide, toneMapped: false });

    matEmb.sombra = new THREE.MeshBasicMaterial({
      map: texturaSombra(),
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });

    return matEmb;
  }

  /* escala del modelo según el ancho visible (el borde ocupa ~27 % del ancho) */
  function escalaEmbudo() {

    const E = C.nube.embudo;
    const { vh, vw } = cajaNube();
    const R = (vw >= vh ? E.radio.escritorio : E.radio.movil) * vw;

    return R / PERFIL_EMBUDO.radioBorde;
  }

  const yInicioEmbudo = () => -cajaNube().vh / 2 - 0.4;
  const yFinalEmbudo = () => -C.nube.embudo.borde * cajaNube().vh - emb.col.yBorde;

  function limpiarPiezasEmbudo() {

    if (!emb) return;

    for (const m of [...emb.grupo.children]) {
      emb.grupo.remove(m);
      if (!m.userData.glb) m.geometry.dispose();     // el modelo cargado se conserva
    }
  }

    /* pantalla LED de la salida: matriz de puntos con textos por idioma */
  function crearPantallaLed(raiz) {

    const P = C.nube.pantalla;

    if (!P || !P.activa) return;

    const malla = raiz.getObjectByName(P.objeto);

    if (!malla || !malla.isMesh) {
      console.warn('[cristal] no encontré', P.objeto, 'en el modelo (¿exportaste el .glb de nuevo?)');
      return;
    }

    /* proporción del plano, calculada con su geometría */
    malla.geometry.computeBoundingBox();
    const t = malla.geometry.boundingBox.getSize(new THREE.Vector3());
    const aspecto = t.x / Math.max(t.y, t.z, 1e-6);

    led = new LedMatrix(THREE, {
      rows: P.filas,
      aspect: aspecto,
      speed: P.velocidad,
      colorOn: P.colorOn,
      colorOff: P.colorOff,
      bg: P.fondo,
      bold: P.negrita,
      dot: P.punto,
      direction: P.direccion,
    });

    malla.material = led.material;

    const lang = (localStorage.getItem('lang') || document.documentElement.lang || 'es').slice(0, 2).toLowerCase();
    led.setMessages(P.mensajes[lang] || P.mensajes.es);

    log('pantalla LED lista', { aspecto: +aspecto.toFixed(2), columnas: led.cols, idioma: lang });
  }

  /* modelo de Blender (.glb): se carga una sola vez */
  function cargarModelo() {

    const E = C.nube.embudo;

    if (glb || glbPromesa || !E.modelo) return glbPromesa;

    const url = new URL(E.modelo, import.meta.url).href;

    glbPromesa = import('three/addons/loaders/GLTFLoader.js')
      .then(({ GLTFLoader }) => new GLTFLoader().loadAsync(url))
      .then((gltf) => {

        gltf.scene.traverse((o) => {

          if (!o.isMesh) return;

                    /* la pantalla LED tiene su propio material: que ningún otro código lo pise */
          if (o.name === C.nube.pantalla.objeto) {
            o.userData.tipo = 'pantalla';
            o.frustumCulled = false;
            return;
          }

          const n = ((o.material && o.material.name) || o.name || '').toLowerCase();

          o.userData.tipo = n.includes('fondo') ? 'fondo'
            : n.includes('plataforma') ? 'plano'
            : n.includes('cristal') ? 'cristal'
            : n.includes('metal') ? 'cromo'
            : n.includes('luz') ? 'luz'
            : 'plastico';

          o.frustumCulled = false;
        });

        /* centro de la salida (cámara de cristal y piezas 'Salida_*') */
        const cs = new THREE.Box3();
        let haySalida = false;

        gltf.scene.updateMatrixWorld(true);
        gltf.scene.traverse((o) => {
          if (o.isMesh && /salida/i.test(o.name || '')) { cs.expandByObject(o); haySalida = true; }
        });

        if (haySalida) {
          const c = cs.getCenter(new THREE.Vector3());
          salida = { x: c.x, y: c.y };
          log('centro de la salida (modelo)', salida);
        }

        gltf.scene.userData.glb = true;
        glb = gltf.scene;

        /* golpe de la salida: guarda la posición original de la base y el disco */
        pulsoSalida = crearPulsoSalida(glb);

        crearPantallaLed(glb);

        log('modelo cargado', url);

        /* si el embudo ya está en pantalla, se le pone el modelo */
        if (emb) construirEmbudo(emb.col.escala);
      })
      .catch((err) => {
        console.error('[cristal] no se pudo cargar el modelo del embudo:', url, err);
      });

    return glbPromesa;
  }

  /* construye el embudo a partir del modelo de Blender (.glb), en unidades de la simulación */
  function construirEmbudo(s) {

    const E = C.nube.embudo;
    const M = materialesEmbudo();
    const col = crearEmbudo({ escala: s, tapon: E.tapon, plataforma: E.plataforma });

    if (!emb) {
      emb = { grupo: new THREE.Group(), col };
      scene.add(emb.grupo);
    } else {
      limpiarPiezasEmbudo();
      emb.col = col;
    }

    emb.zMin = -2;
    emb.zMax = col.R * 1.1;

    /* si el modelo aún no ha cargado, el grupo queda vacío; cargarModelo() volverá a llamar aquí */
    if (!glb) {
      log('embudo: esperando al modelo .glb');
      return;
    }

    /* modelo de Blender: mismas unidades; la escala lo lleva al tamaño de la simulación */
    glb.scale.setScalar(s);

    glb.traverse((o) => {
      if (!o.isMesh) return;
            o.material = (o.userData.tipo === 'pantalla' && led) ? led.material : (M[o.userData.tipo] || M.plastico);

      /* con el estudio activo, el plano 'Fondo_blanco' del modelo se oculta */
      if (o.userData.tipo === 'fondo') o.visible = !estudio.visible;
    });

    emb.grupo.add(glb);

    /* plataforma del propio modelo: define el fondo y el tope de las esferas */
    const caja = new THREE.Box3();
    let hayPlataforma = false;

    glb.updateMatrixWorld(true);
    glb.traverse((o) => {
      if (o.isMesh && o.userData.tipo === 'plano') {
        hayPlataforma = true;
        caja.expandByObject(o);
      }
    });

    if (hayPlataforma) {

      /* la plataforma puede ser muy honda: las esferas no necesitan tanto fondo (≈ 2,6 radios, como antes) */
      emb.zMin = Math.max(caja.min.z, -col.R * 2.64);
      emb.zMax = Math.min(emb.zMax, caja.max.z);

      /* solo la sombra suave alrededor del hueco */
      if (E.plataforma) {

        const sombra = new THREE.RingGeometry(col.radioHueco * 0.98, col.R * 1.55, 96);
        sombra.rotateX(-Math.PI / 2);

        const m = new THREE.Mesh(sombra, M.sombra);
        m.position.y = col.yPlano + 0.004;
        m.frustumCulled = false;
        emb.grupo.add(m);
      }
    }

    if (flujo.on) {
      col.cerrarCuello(true);
      col.fondoAbierto(true);
    }

    log('embudo construido', { escala: +s.toFixed(3), R: +col.R.toFixed(2), zMin: +emb.zMin.toFixed(2), plataformaModelo: hayPlataforma, cuelloAbierto: col.abierto });
  }

  function liberarEmbudo() {

    caida = null;

    if (emb) {
      limpiarPiezasEmbudo();
      scene.remove(emb.grupo);
      emb = null;
    }

    for (const k of Object.keys(matEmb)) {
      if (matEmb[k].map) matEmb[k].map.dispose();
      matEmb[k].dispose();
      delete matEmb[k];
    }

    monedasLimpiar();
  }

  /* sección 9 → 10: el embudo sube y las esferas caen sobre él */
  function iniciarCaida() {

    const E = C.nube.embudo;

    if (!E.activo || !enNube || !renderer) return log('iniciarCaida(): no se puede', { activo: E.activo, enNube, renderer: !!renderer });
    if (caida && caida.g) return;

    cargarModelo();

    const s = escalaEmbudo();

    if (!emb || Math.abs(s - emb.col.escala) > 0.01) construirEmbudo(s);

    const fy0 = caida ? caida.fy : yInicioEmbudo();

    caida = { g: true, bajando: false, fy: fy0, desde: fy0, t: 0, dur: Math.max(0.1, E.subida) };

    emb.grupo.visible = true;
    actualizarEmbudo(0);

    log('iniciarCaida()', { R: +emb.col.R.toFixed(2) });
    arrancar();
  }

  /* sección 10 → 9: el embudo baja y las esferas vuelven al campo */
  function detenerCaida() {

    if (!caida || !caida.g) return;

    log('detenerCaida()');

    /* las esferas que están dentro del tubo (bajo el borde de la pantalla) suben sin que el suelo las corte */
    const { vh } = cajaNube();
    for (const o of oct) o.bajo = o.p.y - o.vs < -vh / 2 + 0.05;

    caida.g = false;
    caida.bajando = true;
    caida.desde = caida.fy;
    caida.t = 0;
    caida.dur = Math.max(0.1, C.nube.embudo.bajada);
  }

  /* ---------- monedas ---------- */

  /* modelo de la moneda (.glb): se carga una sola vez y se normaliza a tamaño 1, centrado */
  function cargarMoneda() {

    const M = C.nube.moneda;

    if (!M || !M.activa || monedaBase || monedaPromesa || !M.modelo) return monedaPromesa;

    const url = new URL(M.modelo, import.meta.url).href;

    monedaPromesa = import('three/addons/loaders/GLTFLoader.js')
      .then(({ GLTFLoader }) => new GLTFLoader().loadAsync(url))
      .then((gltf) => {

        const d = Math.PI / 180;
        const modelo = gltf.scene;
        const envoltura = new THREE.Group();

        modelo.rotation.set(M.orientacion[0] * d, M.orientacion[1] * d, M.orientacion[2] * d);
        envoltura.add(modelo);
        envoltura.updateMatrixWorld(true);

        const caja = new THREE.Box3().setFromObject(envoltura);
        const centro = caja.getCenter(new THREE.Vector3());
        const tam = caja.getSize(new THREE.Vector3());

        /* centrada en el origen y con su lado mayor = 1 */
        modelo.position.sub(centro);
        envoltura.scale.setScalar(1 / Math.max(tam.x, tam.y, tam.z, 1e-6));

        /* reflejos del entorno brillante sobre los materiales del modelo */
        envoltura.traverse((o) => {

          if (!o.isMesh) return;

          o.frustumCulled = false;

          for (const m of (Array.isArray(o.material) ? o.material : [o.material])) {
            if (!m) continue;
            if ('envMap' in m) {
              m.envMap = envEstudio;
              m.envMapIntensity = M.reflejo;
            }
            m.needsUpdate = true;
          }
        });

        /* mismo ajuste azul aplicado a la cara 'carasimbolo' del modelo de moneda */
        const caraSimbolo = modelo.getObjectByName('carasimbolo');
        const baseMaterialColor = new THREE.MeshStandardMaterial({
          metalness: 0.3,
          roughness: 0.6
        });

        if (caraSimbolo) {
          caraSimbolo.traverse((child) => {
            if (!child.isMesh) return;

            const value = Math.random() * 0.8 + 0.5;
            const color = new THREE.Color(0, 0, value);

            child.material = baseMaterialColor.clone();
            child.material.color = color;

            /* conserva los reflejos del entorno también en el material nuevo */
            if ('envMap' in child.material) {
              child.material.envMap = envEstudio;
              child.material.envMapIntensity = M.reflejo;
            }

            child.material.needsUpdate = true;
          });
        }

        const base = new THREE.Group();
        base.add(envoltura);
        monedaBase = base;

        log('moneda cargada', url, { tamanoOriginal: tam.toArray().map((v) => +v.toFixed(3)) });
      })
      .catch((err) => {
        monedaPromesa = null;   // permite reintentar más tarde
        console.error('[cristal] no se pudo cargar el modelo de la moneda:', url, err);
      });

    return monedaPromesa;
  }

  function quitarMoneda(i) {
    grupoMonedas.remove(monedas[i].obj);
    monedas.splice(i, 1);
  }

  /* la esfera empieza a desvanecerse al final del tubo: en su sitio aparece una moneda */
  function monedaAparecer(o) {

    const M = C.nube.moneda;

    if (!M || !M.activa || !monedaBase) return;

    /* tope de monedas: se quita la más antigua */
    const maximo = Math.max(1, M.maximo || 20);
    while (monedas.length >= maximo) quitarMoneda(0);

    const U = cajaNube().s;
    const obj = new THREE.Group();

    obj.add(monedaBase.clone(true));   // comparte geometría y materiales: no se duplica memoria
    obj.position.set(o.p.x * U, o.p.y * U, o.p.z * U);
    /* orientación inicial aleatoria entre 50 y 180 grados */
    const giroY = THREE.MathUtils.randFloat(50, 180) * Math.PI / 180;
    obj.rotation.set(giroY, 0, 0);

    /* velocidad de giro continuo sobre el eje Y: radianes por segundo */
    const velocidadGiroY = THREE.MathUtils.randFloat(2, 5) * (Math.random() < 0.5 ? -1 : 1);
    obj.scale.setScalar(1e-4);

    grupoMonedas.add(obj);

    monedas.push({
      obj,
      p: o.p.clone(),
      v: o.v.clone().multiplyScalar(M.herencia),
      /* giro lineal y continuo alrededor del eje Y mientras cae */
      w: new THREE.Vector3(0, velocidadGiroY, 0),
      t: 0
    });

    /* cada moneda nueva: golpe de la base plástica y el disco metálico (animación de Blender) */
    if (pulsoSalida) pulsoSalida.golpe();
  }

  /* caída, giro, crecimiento y fundido de cada moneda; al acabar su vida se elimina */
  function monedasActualizar(dt) {

    if (!monedas.length) return;

    const M = C.nube.moneda;
    const U = cajaNube().s;

    for (let i = monedas.length - 1; i >= 0; i--) {

      const c = monedas[i];

      c.t += dt;

      c.v.y -= M.gravedad * dt * 60;
      c.p.addScaledVector(c.v, dt * 60);

      c.obj.position.set(c.p.x * U, c.p.y * U, c.p.z * U);
      c.obj.rotateX(c.w.x * dt);
      c.obj.rotateY(c.w.y * dt);
      c.obj.rotateZ(c.w.z * dt);

      const crece = Math.max(0, easeOutBack(clamp01(c.t / M.aparicion)));
      const k = clamp01((c.t - (M.vida - M.desvanecer)) / M.desvanecer);
      const fin = 1 - k * k * (3 - 2 * k);

      c.obj.scale.setScalar(Math.max(1e-4,       M.diametro * escalaEsferas() * U * crece * fin));

      if (c.t >= M.vida) quitarMoneda(i);
    }
  }

  function monedasLimpiar() {

    for (const c of monedas) grupoMonedas.remove(c.obj);

    monedas = [];

    /* la base y el disco vuelven a su sitio si quedó un golpe a medias */
    if (pulsoSalida) pulsoSalida.reset();
  }

  /* ---------- sección 11: flujo por el tubo ---------- */

  /* sección 10 → 11: la cámara baja; el cuello se tapa y las esferas pasan de una en una */
  function flujoIniciar(fase = 1) {

    const F = C.nube.flujo;

    if (!F.activo) return;

    flujo.fase = fase;

    if (flujo.on) return;

    flujo.on = true;
    flujo.t = F.intervalo;          // la primera sale enseguida

    if (emb) {
      emb.col.cerrarCuello(true);
      emb.col.fondoAbierto(true);
    }

    log('flujoIniciar()');
    arrancar();
  }

  /* sección 11 → 10: la cámara sube y todo vuelve a como estaba en la 10 */
  function flujoDetener() {

    if (!flujo.on) return;

    flujo.on = false;
    flujo.fase = 0;

    if (emb) {
      emb.col.cerrarCuello(false);
      emb.col.fondoAbierto(false);
    }

    for (const o of oct) {
      o.desv = 0;
      o.fade = 1;
      o.pase = false;
    }

    log('flujoDetener()');
  }

  function flujoReset() {
    flujo.on = false;
    flujo.fase = 0;
    flujo.p = 0;
    flujo.t = 0;
  }

  /* suelta la esfera más cercana al cuello */
  function flujoLiberar() {

    const col = emb.col;
    const yT = PERFIL_EMBUDO.yTapon * col.escala;

    let mejor = null, md = Infinity;

    for (const o of oct) {

      if (!o.on || o.enTubo || o.pase || o.desv || o.vs < 1e-3) continue;

      const yl = o.p.y - caida.fy;

      if (yl > col.yBorde) continue;          // aún no ha caído al cuenco

      const d = Math.hypot(Math.hypot(o.p.x, o.p.z), yl - yT);

      if (d < md) { md = d; mejor = o; }
    }

    if (!mejor || md > col.R * 0.9) return false;

    mejor.pase = true;
    return true;
  }

  /* la esfera llegó al final: vuelve arriba, fuera de pantalla, para caer otra vez */
  function flujoReciclar(o) {

    const { vh } = cajaNube();

    o.desv = 0;
    o.fade = 1;
    o.pase = false;
    o.enTubo = false;

    o.p.set(rd() * emb.col.R * 0.35, vh / 2 - 0.05 - o.r - Math.random() * 0.4, rd() * emb.col.R * 0.2);
    o.v.set(0, 0, 0);
  }

  function flujoActualizar(dt) {

    const F = C.nube.flujo;

    /* tamaño: las grandes se encogen para caber en el cuello */
    for (const o of oct) {

            const rObj = flujo.on ? Math.min(o.r0, F.radioMax * escalaEsferas()) : o.r0;

      if (o.r !== rObj) {
        o.r += (rObj - o.r) * Math.min(1, dt * 3);
        if (Math.abs(o.r - rObj) < 1e-3) o.r = rObj;
        o.m = o.r * o.r * o.r;
      }
    }

    if (!flujo.on || !emb || !caida || !caida.g) return;

    /* una esfera cada 'intervalo' segundos */
    flujo.t += dt;

    if (flujo.t >= F.intervalo && flujoLiberar()) flujo.t = 0;

    /* al llegar al final del modelo se desvanece y se recicla */
    const yFin = emb.col.yFondo + (F.finTubo ?? 0.9) * emb.col.escala;    // altura donde empieza a encogerse (ANIM.cristal.nube.flujo.finTubo)

    for (const o of oct) {

      if (o.desv > 0) {

        o.desv += dt;

        const k = clamp01(o.desv / F.desvanecer);
        o.fade = 1 - k * k * (3 - 2 * k);

        if (k >= 1) flujoReciclar(o);

      } else if (o.enTubo && o.p.y - caida.fy < yFin) {
        o.desv = 1e-6;
        monedaAparecer(o);          // la esfera se desvanece y en su sitio aparece una moneda
      }
    }
  }

  /* progreso de la cámara (0 = sección 10, 1 = mitad del tubo, 2 = salida en el centro) y su objetivo (px) */
  /* rango de pantalla activo: mismos cortes que los @media de _aboutme.scss */
  function rangoPantalla() {
    const w = window.innerWidth;
    return w <= 480 ? 'movilChico' : w <= 768 ? 'movil' : w <= 1024 ? 'tablet' : 'escritorio';
  }

  /* valores de cámara de una sección (n = 10, 11, 12) para el rango de pantalla actual */
  function camaraSeccion(n) {
    const K = C.nube.flujo.camara;
    const clave = 'seccion' + n;
    const base = (K.escritorio && K.escritorio[clave]) || {};
    const rango = (K[rangoPantalla()] && K[rangoPantalla()][clave]) || {};
    return Object.assign({ x: 0, y: 0, z: 1, delay: 0, velocidad: 1 }, base, rango);
  }

  function flujoCamara(dt) {

    const F = C.nube.flujo;
    const meta = flujo.fase;
    const dest = camaraSeccion(10 + meta);

    /* al cambiar de sección, espera el 'delay' de la sección de destino */
    if (flujo.metaPrev !== meta) {
      flujo.metaPrev = meta;
      flujo.espera = dest.delay || 0;
    }

    if (flujo.espera > 0) flujo.espera -= dt;

    else if (flujo.p !== meta) {
      const paso = dt * Math.max(0.05, dest.velocidad) / 2.2;
      flujo.p = flujo.p < meta ? Math.min(meta, flujo.p + paso) : Math.max(meta, flujo.p - paso);
    }

    if (!emb || !caida) return null;
    if (flujo.p <= 0 && !caida.g) return null;

    const suave = (t) => t * t * (3 - 2 * t);
    const e1 = suave(Math.min(1, flujo.p));
    const e2 = suave(Math.max(0, flujo.p - 1));

    const pt = emb.col.puntoEje(emb.col.largoTubo * F.mitad);

    if (!pt) return null;

    const sc = emb.col.escala;

    /* salida: centro de la cámara del modelo; si no se encontró, el final del eje del tubo */
    const fin = salida ? { x: salida.x * sc, y: salida.y * sc } : emb.col.puntoEje(emb.col.largoTubo);

    const U = cajaNube().s;
    const fy = caida.fy;

    const c10 = camaraSeccion(10), c11 = camaraSeccion(11), c12 = camaraSeccion(12);

    /* mezcla de las tres secciones: 10 → 11 con e1, 11 → 12 con e2 */
    const mez = (k) => c10[k] + (c11[k] - c10[k]) * e1 + (c12[k] - c11[k]) * e2;

    return {
      x: (pt.x * e1 * (1 - e2) + fin.x * e2) * U + mez('x') * H,
      y: ((fy + pt.y) * e1 * (1 - e2) + (fy + fin.y) * e2) * U + mez('y') * H,
      z: mez('z')
    };
  }

  function actualizarEmbudo(dt) {

    if (!caida || !emb) return;

    const { s: U } = cajaNube();

    if (caida.g) {
      const s = escalaEmbudo();
      if (Math.abs(s - emb.col.escala) > 0.01) construirEmbudo(s);
    }

    caida.t += dt;

    const k = clamp01(caida.t / caida.dur);
    const hacia = caida.bajando ? yInicioEmbudo() : yFinalEmbudo();

    caida.fy = caida.desde + (hacia - caida.desde) * (caida.bajando ? k * k * (3 - 2 * k) : easeOutCubic(k));

    emb.grupo.scale.setScalar(U);
    emb.grupo.position.y = caida.fy * U;

    /* fondo blanco del modelo (solo si el estudio está desactivado): aparece al subir el embudo y se va al bajar */
    const mf = matEmb && matEmb.fondo;

    if (mf) {

      const q = caida.bajando ? 1 - k : k;
      const op = q * q * (3 - 2 * q);
      const opaco = op > 0.999;

      /* opaco del todo en cuanto termina: así las esferas de cristal lo ven al refractar */
      if (mf.transparent === opaco) { mf.transparent = !opaco; mf.needsUpdate = true; }

      mf.opacity = opaco ? 1 : op;
    }

    if (caida.bajando && k >= 1) {
      emb.grupo.visible = false;
      caida = null;
    }
  }

  /* los fragmentos pasan a ser esferas */
  function transformar() {

    log('transformar() llamado', { enNube, renderer: !!renderer, activo, roto });

    if (enNube) return log('  ✗ salgo: ya está en nube');
    if (!renderer) return log('  ✗ salgo: no hay renderer');
    if (!activo) return log('  ✗ salgo: activo = false');

    /* si la vuelta a cristal no había terminado, se cierra antes de crear la nube */
    if (vuelta) liberarNube();

    if (!roto) {
      mostrar();
      romper();
    }

    if (!roto) return log('  ✗ salgo: no se pudo romper');

    log('  ✓ creando nube, fragmentos:', frag.length);

    /* sección 9: entorno difuso y luz más baja para evitar reflejos tipo espejo */
    if (!envNube) {
      const EN = C.nube.entorno;
      envNube = crearEntorno(renderer, EN.intensidad, EN.desenfoque, EN.fondo);
    }

    matPlastico.envMap = envNube;
    matMate.envMap = envNube;
    matPlastico.needsUpdate = true;
    matMate.needsUpdate = true;
    luz.intensity = C.nube.luz;

    enNube = true;
    tNube = 0;
    mxPrev = raton.x * W / 2;
    myPrev = raton.y * H / 2;
    vmx = 0;
    vmy = 0;

    frag.forEach((s) => {
      s.dS = Math.random() * C.nube.transformacion.escalonado;
      s.mesh.visible = true;
      s.mesh.scale.setScalar(1);
    });

    crearNube();

    /* secciones 9 a 12: fondo de estudio blanco */
    ponerEstudio(true);
    actualizarEstudio();

    if (C.nube.ocultarTexto) {
      textoOculto = true;
      pintarFondo();
    }

    arrancar();

    cargarModelo();                   // el .glb se descarga mientras el usuario está en la sección 9
    cargarMoneda();                   // y el de la moneda

    window.dispatchEvent(new CustomEvent('cristal:nube'));
  }

  /* vuelta a la sección 8: cada esfera se convierte de nuevo en su fragmento, en el sitio donde está */
  function volverACristal() {

    if (!enNube) return;

    log('volverACristal(): esferas → fragmentos', { esferas: oct.length });

    const T = C.nube.transformacion;
    const U = cajaNube().s;
    const VMAX = 900;           // px/s: tope de la velocidad con la que sale el fragmento

    for (const o of oct) {

      const s = o.frag;
      if (!s) continue;

      const m = s.mesh;

      m.position.set(o.p.x * U, o.p.y * U, o.p.z * U);
      m.quaternion.copy(o.q);

      let vx = o.v.x * U * 60;
      let vy = o.v.y * U * 60;
      let vz = o.v.z * U * 60;

      const sp = Math.hypot(vx, vy, vz);

      if (sp > VMAX) {
        const k = VMAX / sp;
        vx *= k; vy *= k; vz *= k;
      }

      s.v.x = vx;
      s.v.y = vy;
      s.v.z = vz;

      s.wb.x = rd() * 0.8;
      s.wb.y = rd() * 0.8;
      s.wb.z = rd() * 0.8;

      s.dV = Math.random() * T.escalonado;

      m.visible = false;
      m.scale.setScalar(1e-4);
    }

    monedasLimpiar();

    enNube = false;
    vuelta = true;
    tVuelta = 0;

    /* vuelven el fondo azul con el texto y la luz del cristal */
    ponerEstudio(false);
    textoOculto = false;
    luz.intensity = C.luz;
    pintarFondo();

    arrancar();
  }

  /* quita las esferas y deja todos los fragmentos completos */
  function liberarNube() {

    for (const im of [nubeMesh, nubeMate]) {
      if (im) { scene.remove(im); im.dispose(); }
    }

    nubeMesh = null;
    nubeMate = null;

    oct = [];
    vuelta = false;

    for (const s of frag) {
      s.mesh.visible = true;
      s.mesh.scale.setScalar(1);
    }

    log('liberarNube(): vuelta completada');
  }

  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

  /* un paso de física a 60 Hz */
  function pasoNube(tt, caja, mwx, mwy, interactua) {

    const N = C.nube;
    const F = N.fisica;
    const Rp = F.repulsion;
    const { vw, vh } = caja;
    const cy = N.y * vh;

    /* sección 10: gravedad y colisión con el embudo en lugar del campo de atracción */
    const EG = N.embudo;
    const activa = !!(caida && emb);         // el embudo existe (sube, está o baja)
    const cae = activa && caida.g;           // gravedad activa

    const boost = 7.5 + (1 - 7.5) * easeOutCubic(clamp01(tt / F.entrada));

    let vel = 0;
    if (interactua && nbTiene) vel = Math.min(3, Math.hypot(mwx - nbPx, mwy - nbPy));
    nbPx = mwx; nbPy = mwy; nbTiene = interactua;

    const abajo = raton.abajo;
    const radRep = abajo ? Rp.radio * Rp.clic.radio : Rp.radio;
    const fzaRep = abajo ? Rp.fuerza * Rp.clic.fuerza : Rp.fuerza;
    const cs = F.atraccion * boost;

    for (const o of oct) {

      o.ox = o.p.x; o.oy = o.p.y;

      if (!o.on) continue;     // aún no ha aparecido: se queda donde estaba su fragmento

      const p = o.p;
      const v = o.v;

      v.x += Math.sin(tt * 0.4 + o.id * 1.5) * 0.0004 * o.r;
      v.y += Math.cos(tt * 0.5 + o.id * 1.2) * 0.0004 * o.r;
      v.z += Math.sin(tt * 0.35 + o.id) * 0.0001;

      if (cae) {

        v.y -= EG.gravedad;

        /* hacia el eje del embudo, a cualquier altura, mientras no estén ya en el tubo */
        if (!o.enTubo) {

          const rho = Math.hypot(p.x, p.z);

          if (rho > 1e-4) {

            const R = emb.col.R;
            const yl = p.y - caida.fy;
            let f = 0;

            /* resorte suave: cuanto más lejos del eje, más empuja */
            if (rho > R * EG.zona) f += EG.guia * (rho - R * EG.zona);

            /* empuje constante para las que están sobre la plataforma o el borde */
            if (rho > R * EG.zonaEmpuje) f += EG.empuje;

            /* dentro del cuenco: centra las esferas para que pasen por el cuello */
            if (yl < emb.col.yBorde) f += EG.centrado * rho;

            if (f) {
              v.x -= (p.x / rho) * f;
              v.z -= (p.z / rho) * f;
            }
          }
        }

      } else {

        v.x += (0 - p.x) * cs * 0.38;
        v.y += (cy - p.y) * cs * 1.85;
        v.z += (0 - p.z) * cs * 1.8;
      }

      if (interactua) {
        let dx = p.x - mwx, dy = p.y - mwy, dz = p.z;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);

        if (d < radRep && d > 0.0001) {
          const ra = d / radRep;
          const suav = 1 - (ra * ra * (3 - 2 * ra));
          const push = suav * fzaRep * (1 + vel * Rp.impulso);

          dx /= d; dy /= d; dz = (dz / d) * 0.12;
          const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;

          v.x += (dx / l) * push;
          v.y += (dy / l) * push;
          v.z += (dz / l) * push;
        }
      }

      v.multiplyScalar(cae ? EG.amortiguacion : F.amortiguacion);

      if (cae || o.bajo) {
        const tope = cae ? (flujo.on && o.enTubo ? N.flujo.velTubo : EG.velMax) : EG.velSubida;
        const sp = v.length();
        if (sp > tope) v.multiplyScalar(tope / sp);
      }

      p.add(v);
    }

    /* choques entre esferas */
    for (let st = 0; st < F.subpasos; st++) {
      for (let i = 0; i < oct.length; i++) {
        const a = oct[i];
        if (a.vs < 1e-3) continue;

        for (let j = i + 1; j < oct.length; j++) {
          const b = oct[j];
          if (b.vs < 1e-3) continue;

          let dx = b.p.x - a.p.x, dy = b.p.y - a.p.y, dz = b.p.z - a.p.z;
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          const min = a.vs + b.vs;

          if (d < min && d > 0.001) {
            const solap = min - d;
            dx /= d; dy /= d; dz /= d;

            const mt = a.m + b.m;
            const r1 = b.m / mt, r2 = a.m / mt;
            const k = F.choque;

            a.p.x -= dx * solap * r1 * k; a.p.y -= dy * solap * r1 * k; a.p.z -= dz * solap * r1 * k;
            b.p.x += dx * solap * r2 * k; b.p.y += dy * solap * r2 * k; b.p.z += dz * solap * r2 * k;

            const vn = (b.v.x - a.v.x) * dx + (b.v.y - a.v.y) * dy + (b.v.z - a.v.z) * dz;

            if (vn < -0.0001) {
              const J = -(1 + F.elasticidad) * vn / (1 / a.m + 1 / b.m);
              a.v.x -= J * dx / a.m; a.v.y -= J * dy / a.m; a.v.z -= J * dz / a.m;
              b.v.x += J * dx / b.m; b.v.y += J * dy / b.m; b.v.z += J * dz / b.m;
            }
          }
        }
      }

      /* colisión con el embudo en cada subpaso, para que el montón no lo atraviese */
      if (activa) {
        for (const o of oct) {
          if (o.vs > 1e-3) emb.col.colisionar(o.p, o.v, o.vs, caida.fy, EG.rebote, EG.friccion, o);
        }
      }
    }

    /* bordes de la pantalla */
    const xB = vw / 2 - 0.2;
    const top = vh / 2 - 0.05;
    const suelo = cae ? -Infinity : -vh / 2 + 0.05;

    for (const o of oct) {

      const p = o.p, v = o.v, r = o.vs;

      if (p.x < -xB - r) { p.x = -xB - r; v.x *= F.rebotePared; }
      else if (p.x > xB + r) { p.x = xB + r; v.x *= F.rebotePared; }

      if (o.bajo && p.y - r >= suelo) o.bajo = false;     // ya volvió a la pantalla
      if (!o.bajo && p.y - r < suelo) { p.y = suelo + r; if (v.y < 0) v.y = -v.y * F.reboteSuelo; }
      if (p.y + r > top) { p.y = top - r; if (v.y > 0) v.y *= F.rebotePared; }

      if (cae) {

        const zi = emb.zMin + r;
        const zf = emb.zMax - r;

        if (p.z < zi) { p.z = zi; v.z *= F.rebotePared; }
        else if (p.z > zf) { p.z = zf; v.z *= F.rebotePared; }

        /* red de seguridad: si algo se escapa por debajo, vuelve a caer desde arriba */
        if (p.y < -vh / 2 - 4 && !o.enTubo) { p.set(rd() * emb.col.R * 0.4, vh / 2 + r, rd()); v.set(0, 0, 0); }

      } else if (p.z < -2) { p.z = -2; v.z *= F.rebotePared; }
      else if (p.z > 2) { p.z = 2; v.z *= F.rebotePared; }

      const dx = p.x - o.ox, dy = p.y - o.oy;
      if (dx * dx + dy * dy > 1e-6) {
        _ax.set(dy, -dx, 0).normalize();
        _q.setFromAxisAngle(_ax, (Math.hypot(dx, dy) / o.r) * 0.95);
        o.q.premultiply(_q);
      }
    }
  }

  function actualizarNube(dt) {

    const N = C.nube;
    const T = N.transformacion;

    tNube += dt;

    const caja = cajaNube();
    const U = caja.s;

    /* aparición de cada esfera */
    for (const o of oct) {
      o.on = tNube >= o.d;
      const e = easeOutBack(clamp01((tNube - o.d) / T.duracion));
      o.e = e < 0 ? 0 : e;
      o.vs = o.r * Math.min(1, o.e);
    }

    /* cada fragmento se encoge siguiendo a su esfera */
    for (const o of oct) {

      const s = o.frag;
      if (!s || !s.mesh.visible) continue;

      const k = clamp01((tNube - o.d) / T.duracion);

      s.mesh.position.set(o.p.x * U, o.p.y * U, o.p.z * U);
      s.mesh.quaternion.copy(o.q);
      s.mesh.scale.setScalar(Math.max(1e-4, 1 - k * k * k));

      if (k >= 1) s.mesh.visible = false;
    }

    /* cursor en el plano z = 0 */
    /* en móvil, desde la sección 10 (embudo activo) el dedo no empuja las esferas */
const esMovil = window.matchMedia('(max-width: 768px), (pointer: coarse)').matches;
const bloqueado = esMovil && !!(caida && caida.g);

const interactua = !bloqueado && raton.hay && (Math.abs(raton.x) < 0.99 || Math.abs(raton.y) < 0.99);
    const mwx = raton.x * caja.vw / 2;
    const mwy = raton.y * caja.vh / 2;

    /* sección 10: el embudo sube / baja */
    actualizarEmbudo(dt);

    /* sección 11: esferas de una en una por el tubo */
    flujoActualizar(dt);

    /* monedas que salen al final del tubo */
    monedasActualizar(dt);

    /* golpe de la base plástica y el disco metálico de la salida */
    if (pulsoSalida) pulsoSalida.update(dt);

    /* pantalla LED: el texto corre mientras el flujo está activo (secciones 11 y 12) */
    if (led && flujo.on) led.update(dt);

    /* física a paso fijo de 60 Hz */
    nbAcc = Math.min(nbAcc + dt, 4 / 60);
    let tt = tNube - nbAcc;

    while (nbAcc >= 1 / 60) {
      nbAcc -= 1 / 60;
      tt += 1 / 60;
      pasoNube(tt, caja, mwx, mwy, interactua);
    }

    /* matrices de las instancias */
    for (const o of oct) {

      _m.position.set(o.p.x * U, o.p.y * U, o.p.z * U);
      _m.quaternion.copy(o.q);
      _m.scale.setScalar(Math.max(1e-4, o.r * o.e * o.fade * U));
      _m.updateMatrix();

      o.mesh.setMatrixAt(o.idx, _m.matrix);
    }

    if (nubeMesh) nubeMesh.instanceMatrix.needsUpdate = true;
    if (nubeMate) nubeMate.instanceMatrix.needsUpdate = true;

    /* DEBUG: estado cada segundo */
    dbgT += dt;
    if (DBG && dbgT > 1) {
      dbgT = 0;
      const o = oct[0];
      log('tick nube', {
        tNube: +tNube.toFixed(2),
        px: o && +(o.p.x * U).toFixed(1),
        py: o && +(o.p.y * U).toFixed(1),
        escalaPx: o && +(o.r * o.e * U).toFixed(1),
        monedas: monedas.length,
        NaN: oct.some((q) => !Number.isFinite(q.p.x + q.p.y + q.p.z)),
        triangulos: renderer.info.render.triangles,
        opacidadCont: getComputedStyle(cont).opacity,
        visibilidad: getComputedStyle(cont).visibility
      });
    }
  }

  /* sección 9 → 8: cada fragmento crece mientras su esfera se encoge sobre él (inverso exacto de la ida) */
  function actualizarVuelta(dt) {

    const T = C.nube.transformacion;
    const U = cajaNube().s;

    tVuelta += dt;

    let fin = true;

    for (const o of oct) {

      const s = o.frag;
      const dV = s ? s.dV : 0;
      const k = clamp01((tVuelta - dV) / T.duracion);

      if (k < 1) fin = false;

      if (s) {
        s.mesh.visible = k > 0;
        s.mesh.scale.setScalar(Math.max(1e-4, 1 - Math.pow(1 - k, 3)));

        /* la esfera acompaña a su fragmento mientras desaparece */
        o.p.set(s.mesh.position.x / U, s.mesh.position.y / U, s.mesh.position.z / U);
        o.q.copy(s.mesh.quaternion);
      }

      const e = easeOutBack(1 - k);

      _m.position.set(o.p.x * U, o.p.y * U, o.p.z * U);
      _m.quaternion.copy(o.q);
      _m.scale.setScalar(Math.max(1e-4, o.r * Math.max(0, e) * U));
      _m.updateMatrix();

      o.mesh.setMatrixAt(o.idx, _m.matrix);
    }

    if (nubeMesh) nubeMesh.instanceMatrix.needsUpdate = true;
    if (nubeMate) nubeMate.instanceMatrix.needsUpdate = true;

    if (fin) liberarNube();
  }

  function arrancar() {

    if (congelado || raf !== null || !despierto || !activo || document.hidden) return;

    tPrev = performance.now();
    raf = requestAnimationFrame(bucle);
  }

  function parar() {

    if (raf !== null) cancelAnimationFrame(raf);
    raf = null;
  }

    function congelar() {

    if (!activo) return;

    congelado = true;
    parar();                                  // sin bucle: ni física ni render

    cont.style.transition = 'opacity .5s ease';
    cont.style.opacity = '0';                 // deja ver el pie de página
  }

  function descongelar() {

    if (!congelado) return;

    congelado = false;

    cont.style.transition = 'opacity .5s ease';
    cont.style.opacity = visible ? '1' : '0';

    arrancar();                               // sigue desde donde quedó
  }

  function bucle(ahora) {

    const dt = Math.min((ahora - tPrev) / 1000, 0.05);
    tPrev = ahora;

    if (roto) {

      tRoto += dt;

      const kB = Math.exp(-C.explosion.decaimiento * dt);
      const zMax = D * 0.3;
      const zMin = D * 0.45;

      for (const s of (enNube ? [] : frag)) {

        if (tRoto < s.t0) continue;

        const m = s.mesh;
        const v = s.v;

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

      if (!enNube) {
        if (C.colision.activa) colisiones();
        if (vuelta) actualizarVuelta(dt);
      } else {
        actualizarNube(dt);
      }
    }

    /* el fondo (con el texto) se acuesta sobre el eje X tras romperse el cristal */
    if (roto && C.texto && C.texto.angulo) {
      const G = C.texto.giro;
      const p = Math.min(1, Math.max(0, (tRoto - G.espera) / G.duracion));

      fondo.rotation.x = -THREE.MathUtils.degToRad(C.texto.angulo) * (1 - Math.pow(1 - p, 3));
    }

    /* paralaje con el ratón */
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
      camera.position.z = D;
      camera.lookAt(0, 0, 0);
    }

    /* sección 11: la cámara baja hasta la mitad del tubo */
    const cf = (flujo.on || flujo.p > 0 || (caida && caida.g)) ? flujoCamara(dt) : null;

    if (cf) {
      camera.position.set(camX + cf.x, camY + cf.y, D * cf.z);
      camera.lookAt(cf.x, cf.y, 0);
      moviendo = true;
    }

    /* el plano de estudio acompaña a la cámara */
    actualizarEstudio();

    dibujar();

    raf = (roto || moviendo) ? requestAnimationFrame(bucle) : null;
  }

  /* ---------- ratón ---------- */

  window.addEventListener('pointermove', (e) => {

    raton.x = (e.clientX / window.innerWidth) * 2 - 1;
    raton.y = -((e.clientY / window.innerHeight) * 2 - 1);
    raton.hay = true;

    if (C.parallax) arrancar();
  }, { passive: true });

  window.addEventListener('pointerdown', () => { raton.abajo = true; });
  window.addEventListener('pointerup', () => { raton.abajo = false; });
  window.addEventListener('pointercancel', () => { raton.abajo = false; });

  document.addEventListener('visibilitychange', () => {

    if (document.hidden) parar();
    else if (roto || C.parallax) arrancar();
  });

  /* ---------- ciclo de vida ---------- */

  function reiniciar() {

    log('reiniciar()', { roto, enNube, fragmentos: frag.length });

    parar();

    frag.forEach((s) => {
      grupo.remove(s.mesh);
      s.mesh.geometry.dispose();
    });

    frag.length = 0;

    /* sección 9: se retira la nube y vuelve el texto */
    for (const im of [nubeMesh, nubeMate]) {
      if (im) { scene.remove(im); im.dispose(); }
    }

    nubeMesh = null;
    nubeMate = null;

    luz.intensity = C.luz;

    flujoReset();
    liberarEmbudo();
    monedasLimpiar();

    oct = [];
    enNube = false;
    vuelta = false;
    tNube = 0;

    /* se retira el fondo de estudio y vuelve el fondo azul */
    ponerEstudio(false);

    if (textoOculto) {
      textoOculto = false;
      if (despierto && renderer) pintarFondo();
    }

    roto = false;
    visible = false;
    fondo.rotation.x = 0;
    panel.visible = true;
    camX = 0;
    camY = 0;

    if (renderer) renderer.clear();
  }

  /* secciones 7 y 8: se prepara con el canvas aún oculto */
  function despertar() {

    clearTimeout(tSueno);

    if (despierto) return;
    if (!montar()) return;

    despierto = true;
    cont.style.visibility = 'visible';
    log('despertar()');
    ajustar();
  }

  /* fuera de 7–8: todo detenido y el buffer reducido a 1×1 */
  function dormir() {

    if (!despierto) return;

    log('dormir()');

    activo = false;
    despierto = false;

    clearTimeout(tRespaldo);
    clearTimeout(tEvento);
    clearTimeout(tReset);

    reiniciar();

    cont.style.transition = 'opacity .5s ease';
    cont.style.opacity = '0';
    cont.style.visibility = 'hidden';

    if (envNube) {
      envNube.dispose();
      envNube = null;
    }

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

  function entrar(nube) {

    log('entrar()', { nube, activo, enNube });

    if (activo) {
      if (!nube && enNube) volverACristal();
      return;
    }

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

    log('salir()', { activo });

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

   function alCambiarSeccion(e) {

    const s = e.detail && e.detail.seccion;

    log('secciones:cambio', { s, idx, activo, roto, enNube, despierto, renderer: !!renderer });

    if (s === idx) {
      entrar(false);
    } else if (s === idx + 1 && C.nube.activa) {
      clearTimeout(tReset);
      clearTimeout(tSueno);
      entrar(true);
      transformar();
      flujoDetener();
      detenerCaida();                 // viene de la sección 10: el embudo baja
    } else if (s === idx + 2 && C.nube.activa && C.nube.embudo.activo) {
      clearTimeout(tReset);
      clearTimeout(tSueno);
      entrar(true);
      transformar();                  // si ya hay nube, no hace nada
      iniciarCaida();                 // sección 10: sube el embudo y las esferas caen
      flujoDetener();                 // viene de la sección 11: la cámara sube
    } else if ((s === idx + 3 || s === idx + 4) && C.nube.activa && C.nube.embudo.activo && C.nube.flujo.activo) {
      clearTimeout(tReset);
      clearTimeout(tSueno);
      entrar(true);
      transformar();
      iniciarCaida();
      flujoIniciar(s === idx + 4 ? 2 : 1);   // 11: cámara a la mitad del tubo · 12: la salida en el centro (el estudio cubre las dos)
    } else {
      salir();

      if (s === idx - 1 || s === idx + 1) {
        despertar();
      } else {
        clearTimeout(tSueno);
        tSueno = setTimeout(dormir, 700);   // espera a que termine el fundido
      }
    }
  }

  window.conPausaEnFooter(alCambiarSeccion, { pausar: congelar, reanudar: descongelar });
  window.addEventListener('tubo:fondo', (e) => {

    log('tubo:fondo', e.detail);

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
    transformar,
    reiniciar,
    ajustar,
    despertar,
    dormir,
    caer: iniciarCaida,
    levantar: detenerCaida,
    flujo: flujoIniciar,
    sinFlujo: flujoDetener,
    embudo: () => emb,
    monedas: () => monedas.length,
    golpe: () => { if (pulsoSalida) pulsoSalida.golpe(); },   // prueba en consola: cristalAbout.golpe()
    pulso: PULSO_SALIDA,                                      // en vivo: cristalAbout.pulso.intensidad = 2
    estudio,
    escena: scene,
    camara: camera
  };
}
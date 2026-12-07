import * as THREE from 'three';

/* =========================================================
   UTILIDADES PARA LAS ESCENAS DE LOS PORTALES
   Se importan en tuboabout.js y se usan en las propiedades
   "crear", "camara" y "alCargar" de cada escena.

   Contiene: cupula, entornoEstudio, sombraContacto,
   camaraFrontal y los materiales de cristal (aplicarCristales).
   ========================================================= */


/* ---------------------------------------------------------
   CÚPULA CON DEGRADADO SIMÉTRICO
   Esfera que encierra la escena (fondo de 360°).
   Blanco al centro, azul pálido hacia los lados.
   --------------------------------------------------------- */

export function cupula(radio = 30, {
  centro = '#ffffff',
  medio = '#d9e2ff',
  borde = '#aebffa'
} = {}) {

  const mat = new THREE.ShaderMaterial({

    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: false,

    uniforms: {
      centro: { value: new THREE.Color(centro) },
      medio: { value: new THREE.Color(medio) },
      borde: { value: new THREE.Color(borde) }
    },

    vertexShader: /* glsl */`
      varying vec3 vDir;

      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,

    fragmentShader: /* glsl */`
      varying vec3 vDir;

      uniform vec3 centro;
      uniform vec3 medio;
      uniform vec3 borde;

      void main() {

        float t = clamp(
          abs(vDir.x) * 1.4 + (0.5 - 0.5 * vDir.y) * 0.25,
          0.0,
          1.0
        );

        vec3 c = t < 0.5
          ? mix(centro, medio, t * 2.0)
          : mix(medio, borde, (t - 0.5) * 2.0);

        gl_FragColor = vec4(c, 1.0);
      }
    `
  });

  const malla = new THREE.Mesh(
    new THREE.SphereGeometry(radio, 48, 24),
    mat
  );

  malla.renderOrder = -1;
  malla.frustumCulled = false;

  return malla;
}


/* ---------------------------------------------------------
   ENTORNO DE ESTUDIO (reflejos del vidrio)
   Softboxes blancos arriba y azules a los lados, simétricos.
   k multiplica la intensidad de todos los paneles:
   1 = suave, 2 = más reflejos, 0.5 = muy tenue.
   --------------------------------------------------------- */

export function entornoEstudio(renderer, k = 1) {

  const s = new THREE.Scene();

  s.add(cupula(20));

  const panel = (w, h, pos, color, intensidad) => {

    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(color).multiplyScalar(intensidad * k),
        side: THREE.DoubleSide,
        toneMapped: false
      })
    );

    m.position.set(...pos);
    m.lookAt(0, 0, 0);

    s.add(m);
  };

  panel(14, 14, [0, 14, 4], '#ffffff', 1.6); // softbox superior
  panel(18, 1.6, [0, 9, 10], '#ffffff', 3); // tira superior (filos brillantes)
  panel(8, 12, [-14, 3, 6], '#5b7bff', 1.4); // relleno azul izquierdo
  panel(8, 12, [14, 3, 6], '#5b7bff', 1.4); // relleno azul derecho
  panel(16, 6, [0, 2, 16], '#eaf0ff', 0.8); // relleno frontal

  const pmrem = new THREE.PMREMGenerator(renderer);

  const textura = pmrem.fromScene(s, 0.02).texture;

  pmrem.dispose();

  return textura;
}


/* ---------------------------------------------------------
   SOMBRA SUAVE BAJO EL MODELO
   --------------------------------------------------------- */

export function sombraContacto({
  ancho = 2.4,
  posicion = [0, 0, 0],
  rgb = '60,90,230',
  opacidad = 0.35
} = {}) {

  const c = document.createElement('canvas');

  c.width = c.height = 256;

  const g = c.getContext('2d');

  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);

  grad.addColorStop(0, `rgba(${rgb}, ${opacidad})`);
  grad.addColorStop(0.6, `rgba(${rgb}, ${opacidad * 0.35})`);
  grad.addColorStop(1, `rgba(${rgb}, 0)`);

  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);

  const textura = new THREE.CanvasTexture(c);

  textura.colorSpace = THREE.SRGBColorSpace;

  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(ancho * 1.7, ancho * 1.7),
    new THREE.MeshBasicMaterial({
      map: textura,
      transparent: true,
      depthWrite: false,
      toneMapped: false
    })
  );

  m.rotation.x = -Math.PI / 2;
  m.position.set(posicion[0], posicion[1] - 0.004, posicion[2]);

  return m;
}


/* ---------------------------------------------------------
   CÁMARA FRONTAL
   Calcula la distancia según el aspecto de la pantalla:
   en móvil vertical la cámara se aleja para que el modelo
   siga entrando completo.
   Devuelve { y, z, foco } en unidades del portal.
   --------------------------------------------------------- */

export function camaraFrontal({
  aspecto,
  ancho = 2.4, // ancho del modelo
  fov = 30,
  elevacion = 9, // grados de picado
  z = -4.4, // z del centro del modelo
  margen = 1.9 // 1.9 = el modelo ocupa ~53 % del ancho de pantalla
}) {

  const tanMitad = Math.tan(THREE.MathUtils.degToRad(fov / 2));

  const d = Math.max(
    3.8,
    (ancho * margen / 2) / (tanMitad * aspecto)
  );

  return {
    y: d * Math.tan(THREE.MathUtils.degToRad(elevacion)),
    z: z + d,
    foco: z
  };
}


/* =========================================================
   MATERIALES DE CRISTAL
   Reemplaza los materiales del GLB por cristales propios:
   MeshPhysicalMaterial (transmisión, grosor, refracción) más
   un pequeño shader que añade:
     - brillo de borde (Fresnel): las aristas y biseles brillan
     - degradado interno: el cristal es más claro arriba y más
       azul abajo, como si tuviera luz dentro

   Uso (en la escena, en tuboabout.js; importa desde './utilesPortal.js'):
     alCargar: ({ modelo }) => aplicarCristales(modelo, { panel: { roughness: 0.2 } })

   Desde la consola, para ajustar en vivo:
     cristal.aplicar(tuboAbout.portales.escenas[0].modelo, { panel: { roughness: 0.25 } });
     tuboAbout.portales.aplicar(0);
   ========================================================= */


/* ---------------------------------------------------------
   VALORES BASE (todo cristal parte de aquí)
   --------------------------------------------------------- */

const BASE = {
  transmission: 1, // 1 = totalmente translúcido
  roughness: 0.1, // 0 = cristal pulido, 0.3 = esmerilado
  thickness: 0.3, // grosor del volumen (se escala con el modelo)
  ior: 1.45, // índice de refracción del vidrio
  attenuationColor: '#cfdcff', // tinte que se acumula con el grosor
  attenuationDistance: 4, // más bajo = tinte más fuerte
  clearcoat: 0.5, // capa de brillo superior
  clearcoatRoughness: 0.08,
  specularIntensity: 1,
  envMapIntensity: 1.2, // fuerza de los reflejos del entorno
  dispersion: 0, // separación cromática en los bordes (si tu three.js la soporta)
  doble: false, // true = dibuja también la cara trasera (más profundidad, más costo)

  // Efectos de lente (inspirados en MeshTransmissionMaterial)
  aberracion: 0, // separa los colores al refractar (0 a 1)
  desenfoque: 0, // difumina lo que se ve a través (0 a 1)
  distorsion: 0, // ondulación del vidrio (0 a 1)
  escalaDistorsion: 0.5, // tamaño de la ondulación
  muestras: 6, // calidad de los efectos; más = más costo

  color: '#ffffff',
  emissive: '#000000',
  emissiveIntensity: 0,

  rim: { color: '#ffffff', intensidad: 1, potencia: 2.5 }, // brillo de borde
  degradado: { arriba: '#ffffff', abajo: '#9db2ff', fuerza: 0 } // luz interna
};


/* ---------------------------------------------------------
   TIPOS DE CRISTAL (solo azules y blancos)
   --------------------------------------------------------- */

export const CRISTALES = {

  // Ventana, barra de herramientas y tarjeta: panel esmerilado muy translúcido
  panel: {
    color: '#e6edff',
    roughness: 0.16,
    thickness: 0.5,
    attenuationColor: '#9db2ff',
    attenuationDistance: 2.5,
    clearcoat: 0.8,
    envMapIntensity: 1.4,
    dispersion: 0.2,
    doble: true,
    rim: { color: '#ffffff', intensidad: 1.3, potencia: 2.4 },
    degradado: { arriba: '#ffffff', abajo: '#a9bcff', fuerza: 0.12 }
  },

  // Marco de la imagen: cristal azul claro
  marco: {
    color: '#9db4ff',
    transmission: 0.85,
    roughness: 0.1,
    thickness: 0.2,
    attenuationColor: '#7f98ff',
    attenuationDistance: 0.8,
    clearcoat: 1,
    rim: { color: '#dfe8ff', intensidad: 1.4, potencia: 2.2 },
    degradado: { arriba: '#cfdcff', abajo: '#7f98ff', fuerza: 0.2 }
  },

  // Montañas: azul intenso translúcido
  azul: {
    color: '#2b3cf5',
    transmission: 0.55,
    roughness: 0.12,
    thickness: 0.2,
    attenuationColor: '#2b3cf5',
    attenuationDistance: 0.6,
    clearcoat: 1,
    doble: true,
    rim: { color: '#8fa8ff', intensidad: 1.4, potencia: 2 },
    degradado: { arriba: '#6f8cff', abajo: '#1a2fb0', fuerza: 0.25 }
  },

  // Cursor grande: azul vivo con luz interna
  cursor: {
    color: '#3350ff',
    transmission: 0.65,
    roughness: 0.06,
    thickness: 0.45,
    attenuationColor: '#2f46ff',
    attenuationDistance: 0.5,
    clearcoat: 1,
    envMapIntensity: 1.5,
    doble: true,
    rim: { color: '#bcd0ff', intensidad: 1.8, potencia: 2.2 },
    degradado: { arriba: '#7f9bff', abajo: '#2338f0', fuerza: 0.3 }
  },

  // Líneas de texto, íconos y sol: blanco esmerilado
  blanco: {
    color: '#f4f7ff',
    transmission: 0.45,
    roughness: 0.28,
    thickness: 0.07,
    attenuationColor: '#e6ecff',
    attenuationDistance: 1,
    clearcoat: 0.3,
    emissive: '#ffffff',
    emissiveIntensity: 0.25,
    rim: { color: '#ffffff', intensidad: 0.8, potencia: 2.5 }
  },

  // Puntos de la ventana (el color se define por nombre más abajo)
  punto: {
    transmission: 0.5,
    roughness: 0.05,
    thickness: 0.4,
    attenuationDistance: 0.4,
    clearcoat: 1,
    envMapIntensity: 1.5,
    rim: { color: '#ffffff', intensidad: 1, potencia: 3 }
  },

  // Plato inferior fino del pedestal
  pedestalBorde: {
    color: '#dfe8ff',
    roughness: 0.04,
    thickness: 0.15,
    attenuationColor: '#a8bcff',
    attenuationDistance: 1,
    rim: { color: '#ffffff', intensidad: 1.5, potencia: 2 }
  },

  // Cuerpo grueso del pedestal (conserva las franjas del GLB como emisión)
  cuerpo: {
    color: '#cfdcff',
    roughness: 0.03,
    thickness: 0.43,
    ior: 1.5,
    attenuationColor: '#8fa6ff',
    attenuationDistance: 1.2,
    clearcoat: 0.6,
    emissiveIntensity: 0.8,
    dispersion: 0.2,
    doble: true,
    rim: { color: '#ffffff', intensidad: 1, potencia: 2.4 }
  },

  // Superficie azul del pedestal
  cuenco: {
    color: '#8fa6ff',
    transmission: 0.8,
    roughness: 0.03,
    thickness: 0.02,
    attenuationColor: '#6f8cff',
    attenuationDistance: 0.2,
    rim: { color: '#ffffff', intensidad: 1, potencia: 2 },
    degradado: { arriba: '#cfdcff', abajo: '#6f8cff', fuerza: 0.35 }
  }
};


/* ---------------------------------------------------------
   QUÉ MATERIAL DEL GLB RECIBE QUÉ CRISTAL
   Se busca el texto en el nombre del material; el primero
   que coincide gana (por eso "cursor" va antes que "azul").
   --------------------------------------------------------- */

const REGLAS = [
  ['vidrio_panel', 'panel'],
  ['vidrio_azul_cursor', 'cursor'],
  ['vidrio_azul', 'azul'],
  ['marco_imagen', 'marco'],
  ['blanco_esmerilado', 'blanco'],
  ['punto_azul_real', 'punto', { color: '#2b3cf5', attenuationColor: '#2b3cf5' }],
  ['punto_azul_oscuro', 'punto', { color: '#1a2fb0', attenuationColor: '#1a2fb0' }],
  ['punto_azul_claro', 'punto', { color: '#7fa8ff', attenuationColor: '#7fa8ff' }],
  ['pedestal_borde', 'pedestalBorde'],
  ['pedestal_cuenco', 'cuenco'],
  ['pedestal_cuerpo', 'cuerpo']
];


/* ---------------------------------------------------------
   UTILIDADES
   --------------------------------------------------------- */

function mezclar(...objetos) {

  const salida = {};

  objetos.forEach((o) => {

    if (!o) return;

    Object.keys(o).forEach((k) => {

      const v = o[k];

      salida[k] = (v && typeof v === 'object' && !Array.isArray(v) && !v.isColor)
        ? mezclar(salida[k], v)
        : v;
    });
  });

  return salida;
}


// Reemplaza la lectura de transmisión de three.js por varias muestras
function transmisionLente() {

  const chunk = THREE.ShaderChunk.transmission_fragment;
  const patron = /vec4 transmitted = getIBLVolumeRefraction\(([\s\S]*?)\);/;
  const hallado = chunk.match(patron);

  if (!hallado) {
    console.warn('cristal: esta versión de three.js no admite los efectos de lente');
    return null;
  }

  const llamada = (k) => 'getIBLVolumeRefraction(' + hallado[1]
    .replace(/^\s*n\s*,/, ' nJ,')
    .replace('material.ior', `material.ior * (1.0 + aberracion * ${k})`) + ')';

  return chunk.replace(patron, () => `
    vec4 transmitted = vec4(0.0);
    vec3 onda = sin(vPosLocal.yzx * escalaDistorsion * 20.0 + sin(vPosLocal.zxy * escalaDistorsion * 13.0));

    for (int i = 0; i < CRISTAL_MUESTRAS; i++) {
      float s = float(i) * 17.0;
      vec3 azar = fract(sin(vec3(
        dot(gl_FragCoord.xy + s, vec2(12.9898, 78.233)),
        dot(gl_FragCoord.xy + s, vec2(39.3468, 11.135)),
        dot(gl_FragCoord.xy + s, vec2(73.156, 52.235))
      )) * 43758.5453) - 0.5;

      vec3 nJ = normalize(n + onda * distorsion * 0.5 + azar * desenfoque * 0.6);

      vec4 r = ${llamada('0.0')};
      vec4 g = ${llamada('0.05')};
      vec4 b = ${llamada('0.1')};

      transmitted += vec4(r.r, g.g, b.b, (r.a + g.a + b.a) / 3.0);
    }

    transmitted /= float(CRISTAL_MUESTRAS);
  `);
}


// Shader: brillo de borde (Fresnel) + degradado interno vertical
function inyectarShader(material, cfg, caja) {

  const u = {
    rimColor: { value: new THREE.Color(cfg.rim.color) },
    rimInt: { value: cfg.rim.intensidad },
    rimPow: { value: cfg.rim.potencia },
    gradTop: { value: new THREE.Color(cfg.degradado.arriba) },
    gradBot: { value: new THREE.Color(cfg.degradado.abajo) },
    gradFuerza: { value: cfg.degradado.fuerza },
    cajaY: { value: new THREE.Vector2(caja.min, caja.max) },
    aberracion: { value: cfg.aberracion },
    desenfoque: { value: cfg.desenfoque },
    distorsion: { value: cfg.distorsion },
    escalaDistorsion: { value: cfg.escalaDistorsion }
  };

  material.userData.uCristal = u;

  const lente = cfg.transmission > 0 && (cfg.aberracion || cfg.desenfoque || cfg.distorsion);
  const muestras = Math.max(1, Math.round(cfg.muestras));

  material.onBeforeCompile = (sh) => {

    Object.assign(sh.uniforms, u);

    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPosLocal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPosLocal = position;');

    const FIN = sh.fragmentShader.includes('#include <opaque_fragment>')
      ? '#include <opaque_fragment>'
      : '#include <output_fragment>';

    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `
        #include <common>
        varying vec3 vPosLocal;
        uniform vec3 rimColor;
        uniform float rimInt;
        uniform float rimPow;
        uniform vec3 gradTop;
        uniform vec3 gradBot;
        uniform float gradFuerza;
        uniform vec2 cajaY;
        uniform float aberracion;
        uniform float desenfoque;
        uniform float distorsion;
        uniform float escalaDistorsion;
      `)
      .replace(FIN, `
        float fres = pow(1.0 - saturate(abs(dot(normalize(normal), normalize(vViewPosition)))), rimPow);
        float alto = clamp((vPosLocal.y - cajaY.x) / max(cajaY.y - cajaY.x, 0.0001), 0.0, 1.0);
        outgoingLight += mix(gradBot, gradTop, alto) * gradFuerza;
        outgoingLight += rimColor * fres * rimInt;
        ${FIN}
      `);

    const codigo = lente && transmisionLente();

    if (codigo) {
      sh.fragmentShader = `#define CRISTAL_MUESTRAS ${muestras}\n` + sh.fragmentShader
        .replace('#include <transmission_fragment>', () => codigo);
    }
  };

  material.customProgramCacheKey = () => `cristalUX_v2_${lente ? muestras : 0}`;
}


function crearMaterial(cfg, original) {

  const m = new THREE.MeshPhysicalMaterial({
    color: cfg.color,
    transmission: cfg.transmission,
    roughness: cfg.roughness,
    metalness: 0,
    thickness: cfg.thickness,
    ior: cfg.ior,
    attenuationColor: cfg.attenuationColor,
    attenuationDistance: cfg.attenuationDistance,
    clearcoat: cfg.clearcoat,
    clearcoatRoughness: cfg.clearcoatRoughness,
    specularIntensity: cfg.specularIntensity,
    envMapIntensity: cfg.envMapIntensity,
    emissive: cfg.emissive,
    emissiveIntensity: cfg.emissiveIntensity,
    side: cfg.doble ? THREE.DoubleSide : THREE.FrontSide
  });

  if ('dispersion' in m) m.dispersion = cfg.aberracion ? 0 : cfg.dispersion;

  // Conserva la textura de franjas del pedestal
  if (original && original.emissiveMap) {

    m.emissiveMap = original.emissiveMap;
    m.emissive.set('#ffffff');
    m.emissiveIntensity = cfg.emissiveIntensity || 1;
  }

  // Lo usa tuboportales.js para multiplicar los reflejos de la escena
  m.userData.envBase = cfg.envMapIntensity;

  return m;
}


/* ---------------------------------------------------------
   APLICAR CRISTALES A UN MODELO
   ajustes: { panel: {...}, cursor: {...}, ... } sobreescribe
   cualquier valor de CRISTALES. Se puede llamar varias veces.
   --------------------------------------------------------- */

export function aplicarCristales(modelo, ajustes = {}) {

  const resumen = [];

  modelo.traverse((malla) => {

    if (!malla.isMesh) return;

    // Guarda el material original la primera vez
    if (!malla.userData.matOriginal) {

      const o = Array.isArray(malla.material) ? malla.material[0] : malla.material;

      malla.userData.matOriginal = {
        name: o.name || '',
        emissiveMap: o.emissiveMap || null
      };
    }

    const original = malla.userData.matOriginal;
    const nombre = original.name.toLowerCase();

    const regla = REGLAS.find(([texto]) => nombre.includes(texto));

    if (!regla) return;

    const [, tipo, extra] = regla;

    const cfg = mezclar(BASE, CRISTALES[tipo], extra, ajustes[tipo]);

    if (!malla.geometry.boundingBox) malla.geometry.computeBoundingBox();

    const bb = malla.geometry.boundingBox;

    const nuevo = crearMaterial(cfg, original);

    inyectarShader(nuevo, cfg, { min: bb.min.y, max: bb.max.y });

    nuevo.name = `${original.name}_cristal`;

    const previo = malla.material;

    malla.material = nuevo;

    if (previo && previo.dispose && !previo.userData.uCristal) previo.dispose();
    if (previo && previo.userData && previo.userData.uCristal) previo.dispose();

    resumen.push({ malla: malla.name, material: original.name, tipo });
  });

  return resumen;
}


/* ---------------------------------------------------------
   LUCES DE REFLEJO MOVIBLES (como los Lightformer de drei)
   azimut: 0 = de frente, 90 = derecha, -90 = izquierda
   elevacion: 90 = arriba
   --------------------------------------------------------- */

export const LUCES = [
  { nombre: 'Superior', azimut: 0, elevacion: 70, ancho: 60, alto: 60, intensidad: 1.6, color: '#ffffff' },
  { nombre: 'Tira (filos)', azimut: 0, elevacion: 42, ancho: 100, alto: 7, intensidad: 3, color: '#ffffff' },
  { nombre: 'Izquierda', azimut: -70, elevacion: 10, ancho: 30, alto: 45, intensidad: 1.4, color: '#5b7bff' },
  { nombre: 'Derecha', azimut: 70, elevacion: 10, ancho: 30, alto: 45, intensidad: 1.6, color: '#ff9db5' },
  { nombre: 'Frontal', azimut: 0, elevacion: 7, ancho: 55, alto: 20, intensidad: 0.8, color: '#eaf0ff' }
];

function texturaLuces(luces, fondo = '#c9ceff') {

  const W = 256, H = 128;
  const datos = new Uint16Array(W * H * 4);
  const rad = THREE.MathUtils.degToRad;
  const base = new THREE.Color(fondo);

  const preparadas = luces.map((l) => {

    const az = rad(l.azimut), el = rad(l.elevacion);
    const dir = new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
    const der = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az));
    const arr = new THREE.Vector3().crossVectors(dir, der);

    return {
      dir, der, arr,
      mx: Math.tan(rad(l.ancho / 2)),
      my: Math.tan(rad(l.alto / 2)),
      color: new THREE.Color(l.color).multiplyScalar(l.intensidad)
    };
  });

  const d = new THREE.Vector3();
  const c = new THREE.Color();

  for (let j = 0; j < H; j++) {

    const el = ((j + 0.5) / H - 0.5) * Math.PI;

    for (let i = 0; i < W; i++) {

      const phi = ((i + 0.5) / W - 0.5) * Math.PI * 2;

      d.set(Math.cos(el) * Math.cos(phi), Math.sin(el), Math.cos(el) * Math.sin(phi));
      c.copy(base);

      for (const l of preparadas) {

        const frente = d.dot(l.dir);
        if (frente <= 0) continue;

        // borde suave del softbox
        const x = Math.abs(d.dot(l.der) / frente) / l.mx;
        const y = Math.abs(d.dot(l.arr) / frente) / l.my;

        c.lerp(l.color, 1 - THREE.MathUtils.smoothstep(Math.max(x, y), 0.8, 1.15));
      }

      const p = (j * W + i) * 4;

      datos[p] = THREE.DataUtils.toHalfFloat(c.r);
      datos[p + 1] = THREE.DataUtils.toHalfFloat(c.g);
      datos[p + 2] = THREE.DataUtils.toHalfFloat(c.b);
      datos[p + 3] = THREE.DataUtils.toHalfFloat(1);
    }
  }

  const t = new THREE.DataTexture(datos, W, H, THREE.RGBAFormat, THREE.HalfFloatType);

  t.mapping = THREE.EquirectangularReflectionMapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;

  return t;
}

// Llamar DESPUÉS de aplicarCristales
export function aplicarLuces(modelo, luces = LUCES) {

  const textura = texturaLuces(luces);

  modelo.traverse((malla) => {

    if (!malla.isMesh || !malla.material.userData.uCristal) return;

    malla.material.envMap = textura;
    malla.material.needsUpdate = true;
  });

  modelo.userData.envLuces?.dispose();
  modelo.userData.envLuces = textura;
}


// Para ajustar desde la consola del navegador
if (typeof window !== 'undefined') {
  window.cristal = { aplicar: aplicarCristales, tipos: CRISTALES };
}
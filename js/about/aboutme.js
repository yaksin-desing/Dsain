import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { FontLoader } from 'three/addons/loaders/FontLoader.js';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';

/* Ruta del modelo, relativa a ESTE archivo (js/proyectos/pasillo.js → raíz del proyecto = ../../) */
const MODEL_URL = new URL('../../src/objt/aboutme/techo_longitudinal.glb', import.meta.url).href;



/* ===== valores fijos ===== */
const SUN_AZ = 80;          // ángulo de la luz (°)
const SUN_EL = 70;          // altura de la luz (°)
const RAYS = 1.10;          // intensidad de los rayos de luz
const REFLECTION = 0.30;    // fuerza del reflejo del piso
const EXPOSURE = 1.2;      // exposición
const QUALITY = 1;       // resolución (pixel ratio)

/* ===== TEXTO A TODO EL ANCHO =====
   Una palabra, puesta justo delante de la cámara inicial y escalada para ocupar el ancho de la
   pantalla (se recalcula al cambiar el tamaño de la ventana / dispositivo). El texto queda fijo en el mundo, en el eje Z que indiques.
   En vivo:  pasilloTextoAncho.config.z = 10;  pasilloTextoAncho.aplicar(); */
const TEXTO_ANCHO = {
  visible: true,                // interruptor: false = no existe en la escena
  palabra: 'DSAIN',
  fuente: new URL('../../src/fonts/false_Semi-bold.json', import.meta.url).href,   // fuente (JSON de three.js)
  z: 14.5,                        // posición en el eje Z del mundo (la cámara inicial está en ESCENA_SCROLL.zBase = 19; menor = más lejos)
  desfaseX: 0,                  // mover a los lados (unidades de escena)
  desfaseY: -0.5,                  // subir (+) / bajar (−) respecto al centro de la vista de la cámara
  ancho: 1,                     // fracción del ancho de la pantalla que ocupa (1 = todo el ancho, 0.8 = 80 %)
  grosor: 0,                    // profundidad de las letras (0 = planas)
  color: '#ffffff',
  opacidad: 1,
  siempreEncima: false,         // true = se dibuja sobre todo lo demás (ignora la profundidad)
};

/* ===== CARRUSEL INFINITO CURVO (cinta de 8 imágenes) =====
   Una cinta horizontal que gira sin fin y se curva hacia la cámara: la imagen del centro es la más cercana, la más grande
   y la más brillante; las de los lados se alejan, se oscurecen y se desvanecen. Todo el tamaño se calcula en proporción al
   ancho de la pantalla, así que se adapta a cualquier dispositivo.
   En vivo:  pasilloCarrusel.config.velocidad = 0.5;  pasilloCarrusel.aplicar();   (si cambias imágenes: pasilloCarrusel.reconstruir()) */
const CARRUSEL = {
  visible: true,                // interruptor: false = el carrusel no existe en la escena
  /* ▼▼▼ PON AQUÍ LAS URL LOCALES DE TUS 8 IMÁGENES (horizontales). Si un hueco queda vacío ('') se usa la imagen de prueba. ▼▼▼
     Ejemplo:  new URL('../src/img/carrusel/foto1.jpg', import.meta.url).href  */
  imagenes: [
    '',   // 1
    '',   // 2
    '',   // 3
    '',   // 4
    '',   // 5
    '',   // 6
    '',   // 7
    '',   // 8
  ],
  /* donde `imagenes` esté vacío se dibuja un cartel de prueba (formas geométricas en verde bosque, rosa y crema) */
  paleta: { verde: '#4907ff', verdeOscuro: '#0004ff', rosa: '#17f0ff', rosaFuerte: '#8fe2e5', crema: '#e9f9ff' },

  /* posición: la imagen central queda justo delante de la cámara inicial, en el plano Z que indiques */
  z: -17,                         // eje Z del mundo de la imagen central (la cámara inicial está en ESCENA_SCROLL.zBase = 19)
  desfaseX: 0,                  // mover a los lados (en anchos de tarjeta)
  desfaseY: -0.7,                  // subir (+) / bajar (−) (en anchos de tarjeta)

  /* cinta continua: todas las imágenes forman UNA sola cinta (un borde pegado al siguiente) que se desliza por una curva fija.
     La curva: el centro se acerca a la cámara y los dos extremos (izquierda y derecha) se curvan hacia atrás. */
  cima: 1.4,                    // cuánto se adelanta el centro de la cinta respecto a la cámara (en anchos de tarjeta)
  anchoCurva: 1.8,              // qué tan ancha es la zona central que se acerca (en anchos de tarjeta; mayor = bulto más ancho)
  curvaExtremos: 1.7,           // cuánto se curvan hacia atrás los extremos izquierdo y derecho (en anchos de tarjeta)
  alcance: 17,                 // a cuántas tarjetas del centro se desvanecen por completo (los extremos)

  /* forma */
  anchoVista: 0.02,             // ancho de la imagen central como fracción del ancho de la pantalla (con ~0.42 se ven la central y parte de las dos vecinas)
  proporcion: 1.7,              // ancho / alto de cada tarjeta (1.6 = 16:10, 1.78 = 16:9)
  responsivo: {
    aspectoRef: 1.7,        // desde esta proporción (ancho/alto) hacia abajo se compensa
    maxEscala: 3.5,         // tope del aumento automático
    corte: 470,             // ancho (px) del contenedor desde el que cuenta como teléfono
    movil: { anchoVista: 0.07, desfaseY: -1 }   // ajuste manual solo para teléfono (null = automático)
  },
  separacion: 0.1,                // hueco entre tarjetas (0 = pegadas, forman una sola cinta)
  segmentos: 24,                // resolución del doblez de cada tarjeta (más = más suave)
  filas: 14,                    // resolución vertical de cada tarjeta (para que la tela ondule bien)
  ondaY: 0,                     // ondulación vertical de la cinta (en anchos de tarjeta, 0 = ninguna; prueba 0.15)

  /* interacción con el mouse / dedo */
  detenerAlPasar: true,         // true = al poner el mouse encima de la cinta se frena (la tela se asienta) y al salir vuelve a moverse
  arrastrar: true,              // true = clic sostenido sobre la cinta para moverla a izquierda o derecha
  abrirAlClic: true,            // true = un clic (sin arrastrar) sobre una tarjeta la saca de la cinta y la agranda en el centro, como un popup
  popup: {
    ancho: 0.80,                // ancho de la tarjeta abierta como fracción del ancho de la pantalla
    duracion: 0.8,              // segundos que tarda en salir de la cinta (y en volver)
    arruga: 0.7,                // cuánto se arruga la tela al salir y al volver (0 = sin arrugas)
    atenuar: 0.25,              // brillo del resto de la cinta mientras hay una abierta (1 = igual, 0 = apagada)
    /* tela de la tarjeta abierta: el mouse la empuja y las ondas viajan y se amortiguan como en una tela de verdad */
    sensibilidad: 1.4,          // cuánto la empuja el mouse (0 = no reacciona; sube a 2 para empujes más grandes)
    brisa: 0.12,                // ondas suaves permanentes en la tarjeta abierta, como si hubiera aire (0 = quieta del todo)
    radio: 0.16,                // tamaño de la zona que empuja el mouse (en anchos de tarjeta)
    propagacion: 1.8,           // rapidez con que viajan las ondas por la tela (anchos de tarjeta por segundo)
    amortiguacion: 5,           // cuánto tardan en apagarse las ondas (mayor = tela más pesada, menor = más rebote)
    rigidez: 4,                 // cuánto vuelve a quedar plana (mayor = más tensa)
    /* acabado de la tarjeta abierta: reflejos en los pliegues */
    reflejo: 0.8,               // barniz brillante sobre la tela: refleja las luces y el entorno en las ondas (0 = tela mate)
    reflejoEntorno: 1.8,        // fuerza del reflejo del entorno de la escena
    rugosidad: 0.5,             // 1 = tela mate · menor = más brillo
    autoiluminacion: 0.28,      // menos luz propia = más contraste entre luz y sombra en los pliegues
  },
  frenado: 4,                   // qué tan rápido frena / arranca (mayor = más brusco, menor = más suave)
  inercia: 0.8,                 // 0 = al soltar se detiene · 1 = sigue con la velocidad con la que la soltaste (y luego frena)

  /* movimiento */
  modo: 'continuo',                // 'pasos' = avanza una tarjeta, se detiene (la tela queda plana) y vuelve a avanzar · 'continuo' = gira sin parar
  velocidad: -0.25,             // sentido: negativo = de derecha a izquierda · positivo = de izquierda a derecha. En modo 'continuo' también es la rapidez (tarjetas/s)
  pausa: 1.7,                   // segundos que se queda quieta cada tarjeta (modo 'pasos')
  duracionPaso: 1.3,            // segundos que tarda en pasar a la siguiente tarjeta (modo 'pasos')

  /* tela: las tarjetas son de tela suave que ondula y se arrastra con el movimiento */
  tela: {
    amplitud: 0.2,             // altura de las arrugas al moverse (en anchos de tarjeta; 0 = tarjeta rígida)
    reposo: 0,                  // ondulación que queda cuando se detiene (0 = totalmente plana; prueba 0.05 para una tela viva)
    frecuencia: 4.5,            // cuántas ondas a lo ancho
    velocidadOnda: 1.7,         // rapidez con que viajan las ondas
    reaccion: 1,                // cuánto se arruga según la velocidad (0 = no reacciona)
    velReferencia: 2,           // velocidad (tarjetas/s) a la que la tela se arruga por completo
    arrastre: 0.14,             // cuánto se "queda atrás" la parte baja de la tela al moverse
    rotacion: 0,                // ° que se tuerce cada tarjeta sobre sí misma mientras se mueve (0 = no se tuerce)
    brillo: 0.9,                // brillo de tela (sheen) en los bordes de las ondas
    sombra: 0.55,               // sombras dentro de los pliegues (los valles de las ondas se oscurecen · 0 = sin sombras)
    autoiluminacion: 0.45,      // 0 = solo la luz de la escena · 1 = la imagen se ve a su color pleno (sin sombras)
  },

  /* realce de la imagen central */
  realce: 1,                    // escala extra de la imagen central (1 = sin realce)
  focoAncho: 1.6,               // hasta dónde llega el realce desde el centro (en anchos de tarjeta)
  empuje: 0,                    // cuánto se adelanta la central hacia la cámara (en anchos de tarjeta)
  oscurecer: 0.6,               // brillo de las tarjetas laterales (1 = igual que la central, 0 = negras)
};

/* ===== SEGUIMIENTO DE CABEZA (experimento: solo PC con mouse y cámara) =====*/

const CABEZA = {
  activa: true,                 // false = no se crea nada (ni el botón)
  boton: true,                  // false = sin botón (actívalo desde la consola con pasilloCabeza.activar())
  vistaAutoOcultar: true,       // true = al terminar la calibración el canvas se minimiza solo al botón-icono
  vistaIcono: new URL('../../src/img/iconoscam.svg', import.meta.url).href,               // tu icono personalizado: ruta/URL de una imagen (png, svg, webp…).
                                //   Ej: new URL('../src/img/ojo.svg', import.meta.url).href   ('' = icono por defecto)
  vistaIconoSvg: '',            // alternativa: pega aquí el CÓDIGO de tu SVG animado (<svg ...>...</svg>) entre comillas invertidas ` `
  vistaIconoEscala: 70,         // tamaño del dibujo dentro del botón, en % (sube a 80–100 si tu SVG ya trae su propio margen)
  vistaIconoTam: 50,            // tamaño del botón-icono en px
  vistaAncho: 240,              // ancho del canvas en px
  debug: true,                  // true = muestra un panelito con el estado (cara detectada, calibración, valores); ponlo en false al terminar
  /* --- textos del popup de permiso de cámara --- */
  textos: {
    titulo: 'Activar la interacción con tu rostro',
    texto: 'Para que la escena reaccione al movimiento de tu cabeza necesitamos usar tu cámara. ' +
           'La usamos únicamente para detectar la posición de tu rostro en tiempo real: el video se procesa en tu ' +
           'dispositivo y no se graba, no se guarda ni se envía a ningún servidor.',
    aceptar: 'Permitir cámara',
    cancelar: 'Ahora no',
    tituloInfo: 'Cámara no disponible',
    bloqueado: 'El acceso a la cámara está bloqueado en tu navegador. Habilítalo desde el icono del candado junto a la ' +
               'dirección de la página y vuelve a pulsar el botón.',
    error: 'No se pudo acceder a la cámara. Comprueba que no la esté usando otra aplicación e inténtalo de nuevo.',
    entendido: 'Entendido',
  },

  /* --- tu equipo (medidas reales: son lo que hace que el efecto sea una ventana de verdad) --- */
  pantallaAnchoCm: 31,          // ancho FÍSICO de la imagen de tu pantalla en cm (MacBook 14" ≈ 30, 16" ≈ 34, monitor 27" ≈ 60)
  distanciaCm: 60,              // distancia habitual de tus ojos a la pantalla en cm
  camFovH: 70,                  // campo de visión horizontal de tu webcam en ° (la mayoría: 65–78)

  /* --- comportamiento --- */
  distanciaVentana: 12,         // distancia (unidades de escena) de tu ojo al cristal (el ojo parte de la posición de la cámara).
                                //   Menos = más paralaje/profundidad; más = más sutil. Antes: lo que estaba ahí no se movía,
                                //   lo más cercano se mueve al lado contrario de tu rostro, lo lejano se mueve con tu cabeza
  intensidad: 0.9,              // 1 = ventana físicamente exacta; menos = movimiento más sutil
  maxCm: 1,                     // máximo desplazamiento lateral/vertical de la cabeza que se tiene en cuenta (cm)
  maxCmZ: 2,                    // máximo acercarte / alejarte (cm)
  zonaMuertaCm: 0.2,            // movimientos menores a esto se ignoran (ahora el temblor lo quita el filtro)
  fovVentana: 0,                // 0 = no tocar el FOV de la cámara

  /* --- dónde se coloca la ventana (la cámara) cuando el rastreo de rostro está ACTIVO ---
     Se suma a la posición normal de la cámara con una transición suave. Cuando desactivas / sales de la sección, vuelve. */
  ventanaX: 0,                  // mover la ventana a los lados (unidades de escena)
  ventanaY: 0,                  // subir (+) / bajar (−) la ventana
  ventanaZ: 0,                  // adelantar (−, entra al pasillo) / retroceder (+) la ventana
  ventanaTransicion: 1.0,       // segundos que tarda en llegar a esa posición al activar el rastreo

  /* filtro One Euro: quita el temblor de la detección SIN meter retardo cuando mueves la cabeza.
     Quieto → muy suave; moviéndote rápido → casi sin filtrar. */
  filtroMinCutoff: 0.5,         // menor = más estable cuando estás quieto (pero con algo más de retardo en movimientos lentos)
  filtroBeta: 0.1,              // mayor = menos retardo al moverte (si notas arrastre, sube a 0.4–1; si tiembla, baja a 0.1)
  filtroDerivCutoff: 1.0,       // suavizado de la velocidad (normalmente no se toca)
  suavizado: 3,                // suavizado final, ya casi sin retardo (mayor = responde más rápido; antes 7 = ~140 ms de arrastre)
  calibrarFrames: 17,           // lecturas para fijar tu posición neutra al activar

  libUrl: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/vision_bundle.mjs',
  wasmUrl: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm',
  modeloUrl: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
};

/* ===== CÁMARA POR SCROLL (la controla js/proyectos/scroll-about.js) =====
   Primer scroll hacia abajo en la sección 1: la cámara se desplaza `avance` unidades en el eje Z.
   Al volver hacia arriba regresa a su posición inicial. */
const ESCENA_SCROLL = {
  /* --- dónde empieza la cámara (sin rastreo de rostro) --- */
  xBase: 0,                     // posición inicial en X (izquierda − / derecha +)
  yBase: 1.5,                   // altura inicial (Y)
  zBase: 19,                    // posición inicial en Z
  giroBase: 0,                  // hacia dónde mira al inicio, en grados (izquierda + / derecha −)
  inclinacionBase: 3,           // inclinación inicial en grados (+ mira hacia arriba, − hacia abajo)
  avance: -30,                   // cuánto se mueve en Z (+15 = hacia atrás, aleja; usa -15 para avanzar hacia el pasillo)
  avance2: -40,                 // tercer paso: cuánto se mueve en Z desde zBase (igual que `avance`: 19 − 40 = −21). Al terminar, el scroll pasa solo a la sección 2
  duracion: 1.3,                // segundos
  botonFade: 0.6,               // segundos del desvanecimiento del botón de la cámara al ir a avance2
  botonFadeEntrada: 1.2,        // segundos de su aparición al volver de la sección 2 (empieza cuando la cámara arranca hacia avance)
  cieloBlancoRetardo: 0.6,      // segundos que espera, desde que empieza el movimiento a avance2, antes de empezar a blanquear el cielo
  cieloBlancoDuracion: 1.0,     // segundos que tarda el cielo en volverse totalmente blanco al ir a avance2 (y en volver al azul al regresar)
  ruedaCamina: false,           // false = la rueda ya no camina por la escena (la usa el scroll de secciones)
};

const cont = document.getElementById('escena3d');
if (cont) {
  // se inicia cuando la escena está cerca de la pantalla
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) { io.disconnect(); init(); }
  }, { rootMargin: '300px' });
  io.observe(cont);
}

function init() {

    /* ---------- aviso de "escena lista" para la transición ---------- */
  let pendientes = 2; // modelo .glb + imagen PNG
  const listo = () => {
    if (--pendientes > 0) return;
    // dos frames para asegurar que la escena ya se dibujó
    requestAnimationFrame(() => requestAnimationFrame(() => {
      window.__escena3dListo = true;
      window.dispatchEvent(new CustomEvent('escena3d:ready'));
    }));
  };

  
  /* ---------- imagen PNG transparente sobre un plano ---------- */

  const PNG_URL = new URL(
    '../../src/img/about.png',
    import.meta.url
  ).href;

  const imageTextureLoader = new THREE.TextureLoader();

  imageTextureLoader.load(
    PNG_URL,
    (texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = Math.min(
        8,
        renderer.capabilities.getMaxAnisotropy()
      );

      // Altura deseada del plano.
      const IMAGE_HEIGHT = 3;

      // Calcula el ancho según las dimensiones originales del PNG.
      const aspect = texture.image.width / texture.image.height;
      const IMAGE_WIDTH = IMAGE_HEIGHT * aspect;

      const imageGeometry = new THREE.PlaneGeometry(
        IMAGE_WIDTH,
        IMAGE_HEIGHT
      );

      const imageMaterial = new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        alphaTest: 0.01,
        side: THREE.DoubleSide,
        depthWrite: false,
        toneMapped: false
      });

const imagePlane = new THREE.Mesh(
  imageGeometry,
  imageMaterial
);

imagePlane.name = 'imagenPNG';
imagePlane.position.set(0, 1.5, 15);
imagePlane.renderOrder = 20;

scene.add(imagePlane);
window.pasilloImagePlane = imagePlane;

      console.log('PNG cargado correctamente:', PNG_URL);
      listo();
    },
    undefined,
    (error) => {
      console.error('Error cargando el PNG:', PNG_URL, error);
      listo();
    }
  );




  const $ = (id) => cont.querySelector('#' + id);
  const isTouch = matchMedia('(pointer:coarse)').matches || /Android|iPhone|iPad/i.test(navigator.userAgent);
  const cw = () => Math.max(1, cont.clientWidth);
  const ch = () => Math.max(1, cont.clientHeight);

  /* ---------- renderer ---------- */
  const canvas = document.createElement('canvas');
  canvas.className = 'escena-canvas'; canvas.tabIndex = 0;
  cont.prepend(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  const PIXEL_RATIO = isTouch ? Math.min(window.devicePixelRatio || 1, 1.5) : QUALITY;
  renderer.setPixelRatio(PIXEL_RATIO);
  renderer.setSize(cw(), ch(), false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = EXPOSURE;

  /* ---------- escena: cielo, entorno y luces ---------- */
  const scene = new THREE.Scene();
  const cielo = (function makeSky() {
    const cv = document.createElement('canvas'); cv.width = 16; cv.height = 256;
    const g = cv.getContext('2d');
    g.fillStyle = (function () {
      const gr = g.createLinearGradient(0, 0, 0, 256);
      gr.addColorStop(0.0, '#3f74d9'); gr.addColorStop(0.42, '#9fc4f2'); gr.addColorStop(0.5, '#e6eef8');
      gr.addColorStop(0.52, '#d9dde4'); gr.addColorStop(1.0, '#bfc5cf');
      return gr;
    })();
    g.fillRect(0, 0, 16, 256);
    const t = new THREE.CanvasTexture(cv);
    t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
    const blanco = new THREE.Color(0xffffff);
    scene.background = t;
    /* three guarda el fondo equirectangular ya convertido y NO lo regenera si repintas el canvas, así que el cielo se
       blanquea con backgroundIntensity (exponencial, el fondo se "quema" a blanco) y al final se cambia por un blanco puro. */
    const api = { v: 0, objetivo: 0, espera: 0, dibujar(b) {                  // b: 0 = cielo normal · 1 = totalmente blanco
      if (b >= 0.999) { scene.background = blanco; scene.backgroundIntensity = 1; return; }
      scene.background = t; scene.backgroundIntensity = Math.pow(80, b);
    }};
    api.dibujar(0);
    return api;
  })();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;

  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0xd2bfa0, 0.7));
  const bounce = new THREE.DirectionalLight(0xffe6c4, 1.0);       // rebote cálido desde el piso
  bounce.position.set(0, -10, 0); bounce.target.position.set(0, 0, 0);
  scene.add(bounce, bounce.target);
  function addSkyLight(x, y, z, intensity, dist) {
    const l = new THREE.PointLight(0xfff1dc, intensity, dist, 2);
    l.position.set(x, y, z); scene.add(l);
  }
  /* coordenadas three.js = (x, z_blender, -y_blender) */
  for (const z of [9, 3, -3, -9]) addSkyLight(0, 10.2, z, 60, 16);   // 4 óculos del pasillo
  addSkyLight(0, 11.2, -14.9, 140, 22);                              // cúpula del final
  addSkyLight(0, 11.2, 15.0, 140, 22);                               // cúpula del comienzo

  /* ---------- reflejo real del piso (planar + Fresnel) ---------- */
  const reflShader = {
    name: 'FloorReflect',
    uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null },
                uStrength: { value: REFLECTION }, uPower: { value: 3.0 } },
    vertexShader: `
      uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vWP;
      void main() {
        vUv = textureMatrix * vec4(position, 1.0);
        vWP = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 color; uniform sampler2D tDiffuse; uniform float uStrength; uniform float uPower;
      varying vec4 vUv; varying vec3 vWP;
      void main() {
        vec4 base = texture2DProj(tDiffuse, vUv);
        vec3 V = normalize(cameraPosition - vWP);
        float fres = pow(1.0 - clamp(V.y, 0.0, 1.0), uPower);
        float a = clamp(uStrength * (0.4 + 0.6 * fres), 0.0, 1.0);
        gl_FragColor = vec4(base.rgb * color, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  };
  function floorGeometry() {           // corredor + dos rotondas (x,y de Blender; z de three = -y)
    const geos = [];
    const rect = new THREE.Shape();
    rect.moveTo(-6.4, -12); rect.lineTo(6.4, -12); rect.lineTo(6.4, 12); rect.lineTo(-6.4, 12); rect.closePath();
    geos.push(new THREE.ShapeGeometry(rect));
    const R = 6.8, t0 = -Math.asin(3 / R), t1 = Math.PI - t0;
    for (const sgn of [1, -1]) {
      const pts = [];
      for (let i = 0; i <= 48; i++) {
        const a = t0 + (t1 - t0) * i / 48;
        pts.push(new THREE.Vector2(R * Math.cos(a), sgn * (15 + R * Math.sin(a))));
      }
      geos.push(new THREE.ShapeGeometry(new THREE.Shape(pts)));
    }
    return BufferGeometryUtils.mergeGeometries(geos);
  }
  const reflScale = isTouch ? 0.4 : 0.6;
  const reflector = new Reflector(floorGeometry(), {
    shader: reflShader, color: 0xffffff, clipBias: 0.003,
    textureWidth: Math.floor(cw() * QUALITY * reflScale), textureHeight: Math.floor(ch() * QUALITY * reflScale)
  });
  reflector.rotation.x = -Math.PI / 2;
  reflector.position.y = 0.012;
  reflector.material.transparent = true; reflector.material.depthWrite = false;
  reflector.renderOrder = 2;
  scene.add(reflector);

  /* ---------- rayos de sol por los óculos (ángulo fijo) ---------- */
  const SUN_DIR = new THREE.Vector3();
  const DOWN = new THREE.Vector3(0, -1, 0);
  const SHAFT_COLOR = new THREE.Color(1.0, 0.90, 0.70);
  const shaftInt = { value: 0.35 * RAYS }, patchInt = { value: 0.55 * RAYS }, shaftTime = { value: 0 };
  const shaftVS = `
    varying vec2 vUv; varying vec3 vWP; varying vec3 vN;
    void main() {
      vUv = uv; vN = normalize(mat3(modelMatrix) * normal);
      vec4 wp = modelMatrix * vec4(position, 1.0); vWP = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }`;
  /* AJUSTE 1: el haz se desvanece según la altura real (vWP.y) y se descarta
     cerca del piso, así su pared ya no corta el mármol y no deja los puntos. */
  const shaftFS = `
    uniform vec3 uColor; uniform float uInt; uniform float uTime;
    varying vec2 vUv; varying vec3 vWP; varying vec3 vN;
    void main() {
      if (vWP.y < 0.05) discard;
      vec3 V = normalize(cameraPosition - vWP);
      float edge = smoothstep(0.0, 0.6, abs(dot(V, normalize(vN))));
      float s = 0.62 + 0.38 * sin(vUv.x * 6.2831853 * 5.0 + 1.7 + uTime * 0.15) * sin(vUv.x * 6.2831853 * 3.0 + 0.4 - uTime * 0.1);
      float g = smoothstep(0.0, 0.10, 1.0 - vUv.y) * pow(vUv.y, 0.85);
      float floorFade = smoothstep(0.05, 1.2, vWP.y);   // 0 en el piso, 1 a 1.2 m de altura
      gl_FragColor = vec4(uColor, uInt * g * edge * s * floorFade);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`;
  const patchFS = `
    uniform vec3 uColor; uniform float uInt; varying vec2 vUv; varying vec3 vWP; varying vec3 vN;
    void main() {
      float r = length(vUv - 0.5) * 2.0;
      gl_FragColor = vec4(uColor, uInt * (1.0 - smoothstep(0.25, 1.0, r)));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`;
  const shafts = new THREE.Group(); scene.add(shafts);
  const shaftList = [];
  function makeShaft(x, topY, z, rx, rz) {
    const geo = new THREE.CylinderGeometry(1, 1.28, 1, 40, 1, true); geo.translate(0, -0.5, 0);
    const beam = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: { uColor: { value: SHAFT_COLOR }, uInt: shaftInt, uTime: shaftTime },
      vertexShader: shaftVS, fragmentShader: shaftFS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    beam.renderOrder = 4;
    const g = new THREE.Group(); g.position.set(x, topY, z); g.add(beam); shafts.add(g);
    const pg = new THREE.CircleGeometry(1, 48); pg.rotateX(-Math.PI / 2);
    const patch = new THREE.Mesh(pg, new THREE.ShaderMaterial({
      uniforms: { uColor: { value: SHAFT_COLOR }, uInt: patchInt },
      vertexShader: shaftVS, fragmentShader: patchFS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    patch.renderOrder = 3;
    const pgp = new THREE.Group(); pgp.add(patch); shafts.add(pgp);
    shaftList.push({
      apply() {
        const H = topY / -SUN_DIR.y;                                   // largo del haz hasta el piso
        g.quaternion.setFromUnitVectors(DOWN, SUN_DIR);
        beam.scale.set(rx, H, rz);
        pgp.position.set(x + SUN_DIR.x * H, 0.03, z + SUN_DIR.z * H);   // mancha de luz en el piso
        pgp.rotation.y = -Math.atan2(SUN_DIR.z, SUN_DIR.x);
        patch.scale.set(rx * 1.28 / Math.abs(SUN_DIR.y), 1, rz * 1.28);
      }
    });
  }
  for (const z of [9, 3, -3, -9]) makeShaft(0, 10.9, z, 1.05, 1.15);   // 4 óculos del pasillo
  makeShaft(0, 11.4, -14.9, 1.55, 1.55);                               // cúpula del final
  makeShaft(0, 11.4, 15.0, 1.55, 1.55);                                // cúpula del comienzo
  {
    const az = THREE.MathUtils.degToRad(SUN_AZ), el = THREE.MathUtils.degToRad(SUN_EL);
    SUN_DIR.set(Math.cos(el) * Math.sin(az), -Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
    for (const s of shaftList) s.apply();
  }

  /* AJUSTE 2: el espejo del piso no dibuja los rayos (evita que se dupliquen
     o se mezclen mal dentro del render target del reflector). */
  {
    const reflRender = reflector.onBeforeRender;
    reflector.onBeforeRender = function (...args) {
      shafts.visible = false;
      reflRender.apply(this, args);
      shafts.visible = true;
    };
  }

  /* ---------- ***********cámara y movimiento********* ---------- */
  const camera = new THREE.PerspectiveCamera(65, cw() / ch(), 0.1, 250);
  camera.layers.enable(1);                                      // capa 1: la tarjeta abierta del carrusel (no sale en el reflejo del piso)
  camera.rotation.order = 'YXZ';
  camera.position.set(ESCENA_SCROLL.xBase, ESCENA_SCROLL.yBase, ESCENA_SCROLL.zBase);
  let yaw = THREE.MathUtils.degToRad(ESCENA_SCROLL.giroBase), pitch = THREE.MathUtils.degToRad(ESCENA_SCROLL.inclinacionBase);

  /* ---------- carrusel infinito curvo ---------- */
  const carrusel = (function () {
    const C = CARRUSEL;
    const N = 8;
    const grupo = new THREE.Group();
    scene.add(grupo);
    let items = [], off = 0, offPrev = 0, xPlano = null, vel = 0, dragVel = 0, hover = false;
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(); ray.layers.enable(1);        // para poder tocar también la tarjeta abierta (capa 1)
    const ptr = { dentro: false, arrastrando: false, id: null, lastX: 0, x0: 0, y0: 0, t0: 0, item: null, mov: 0, px: 0, py: 0, pt: 0, sp: 0 };
    let sel = null;                                             // tarjeta abierta (o abriéndose / cerrándose)
    const qR = new THREE.Quaternion(), qP = new THREE.Quaternion(), pR = new THREE.Vector3(), pP = new THREE.Vector3(), eul = new THREE.Euler(), fwd = new THREE.Vector3();
    const ease = (k) => k * k * (3 - 2 * k);
    const pA = new THREE.Vector3(), pB = new THREE.Vector3();
    const paso = { esperando: 1.2, t: 0, desde: 0, hasta: 0, activo: false };   // avance por pasos
    const easeIO = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
    /* la curva de la cinta (en el plano x–z, unidades de ancho de tarjeta): z(x) = bulto central − curva de los extremos */
    const camino = (x) => { const sg = Math.max(0.2, C.anchoCurva), al = Math.max(0.5, C.alcance);
      return C.cima * Math.exp(-(x * x) / (sg * sg)) - C.curvaExtremos * (x / al) * (x / al); };
    const pendiente = (x) => { const sg = Math.max(0.2, C.anchoCurva), al = Math.max(0.5, C.alcance);
      return -2 * x * C.cima / (sg * sg) * Math.exp(-(x * x) / (sg * sg)) - 2 * C.curvaExtremos * x / (al * al); };
    function ajustar(it, xc, kc = 1, hh = null) {            // hh: alturas de la tela simulada (solo la tarjeta abierta)                          // kc: 1 = sobre la curva de la cinta · 0 = plana (tarjeta abierta)                                  // cada tarjeta es un trozo de la MISMA curva (bordes que coinciden)
      const pos = it.geo.attributes.position, nor = it.geo.attributes.normal, col = it.geo.attributes.color, z0 = camino(xc);
      for (let k = 0; k < pos.count; k++) {
        const X = xc + xPlano[k], m = pendiente(X) * kc, inv = 1 / Math.sqrt(1 + m * m);
        pos.setX(k, xPlano[k]); pos.setZ(k, (camino(X) - z0) * kc);
        nor.setXYZ(k, -m * inv, 0, inv);                         // normal de la curva (para la luz)
      }
      if (hh) {                                                  // relieve de la tela simulada: altura + normal por diferencias finitas
        const nx = Math.max(1, Math.round(C.segmentos)) + 1, ny = Math.max(1, Math.round(C.filas)) + 1, du = 1 / (nx - 1), dv = (1 / C.proporcion) / (ny - 1);
        for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) {
          const k = iy * nx + ix;
          const dhx = (hh[iy * nx + Math.min(nx - 1, ix + 1)] - hh[iy * nx + Math.max(0, ix - 1)]) / ((Math.min(nx - 1, ix + 1) - Math.max(0, ix - 1)) * du);
          const dhy = (hh[Math.max(0, iy - 1) * nx + ix] - hh[Math.min(ny - 1, iy + 1) * nx + ix]) / ((Math.min(ny - 1, iy + 1) - Math.max(0, iy - 1)) * dv);
          pos.setZ(k, pos.getZ(k) + hh[k]);
          const lap = hh[iy * nx + Math.min(nx - 1, ix + 1)] + hh[iy * nx + Math.max(0, ix - 1)] + hh[Math.max(0, iy - 1) * nx + ix] + hh[Math.min(ny - 1, iy + 1) * nx + ix] - 4 * hh[k];
          const valle = Math.max(0, Math.min(1, lap * 35 - hh[k] * 6)), cresta = Math.max(0, Math.min(1, -lap * 35 + hh[k] * 6));
          const sh = 1 - C.tela.sombra * (0.9 * valle - 0.15 * cresta);       // valles oscuros, crestas apenas más claras
          col.setXYZ(k, sh, sh, sh);
          const nxv = nor.getX(k) - dhx, nyv = nor.getY(k) - dhy, nzv = nor.getZ(k), l = Math.hypot(nxv, nyv, nzv) || 1;
          nor.setXYZ(k, nxv / l, nyv / l, nzv / l);
        }
      }
      pos.needsUpdate = true; nor.needsUpdate = true; if (hh) col.needsUpdate = true;
      it.geo.computeBoundingSphere(); it.geo.computeBoundingBox();   // para que el mouse detecte la tarjeta ya deformada
      it.mesh.position.set(xc, 0, z0);
    }

    const loader = new THREE.TextureLoader(); loader.setCrossOrigin('anonymous');

    function urlDe(i) { return (C.imagenes[i] && String(C.imagenes[i]).trim()) || ''; }

    function cartel(i) {                                        // póster de prueba minimalista (semicírculos, círculos y barras)
      const P = C.paleta, w = 800, h = Math.round(800 / C.proporcion);
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const g = cv.getContext('2d');
      const circ = (x, y, r, col, a0 = 0, a1 = Math.PI * 2) => { g.fillStyle = col; g.beginPath(); g.moveTo(x, y); g.arc(x, y, r, a0, a1); g.closePath(); g.fill(); };
      const rect = (x, y, ww, hh, col) => { g.fillStyle = col; g.fillRect(x, y, ww, hh); };
      const U = Math.PI;
      const dis = [
        () => { rect(0, 0, w, h, P.crema); circ(w / 2, h, h * 0.62, P.verde, U, 2 * U); circ(w * 0.7, h * 0.3, h * 0.12, P.rosa); },
        () => { rect(0, 0, w, h, P.verde); circ(w / 2, 0, h * 0.55, P.rosa, 0, U); rect(w * 0.12, h * 0.78, w * 0.76, h * 0.04, P.crema); rect(w * 0.12, h * 0.86, w * 0.4, h * 0.04, P.crema); },
        () => { rect(0, 0, w, h, P.rosa); circ(w * 0.3, h / 2, h * 0.3, P.crema); circ(w * 0.72, h / 2, h * 0.3, P.verde, U / 2, U * 1.5); },
        () => { rect(0, 0, w, h, P.crema); circ(0, h, h * 0.9, P.rosa, U * 1.5, 2 * U); circ(w, 0, h * 0.7, P.verde, U / 2, U); circ(w * 0.5, h * 0.5, h * 0.12, P.rosaFuerte); },
        () => { rect(0, 0, w, h, P.verde); circ(w * 0.62, h * 0.55, h * 0.52, P.crema); circ(w * 0.24, h * 0.3, h * 0.2, P.rosa, U, 2 * U); },
        () => { rect(0, 0, w, h, P.rosa); for (let k = 0; k < 5; k++) rect(w * (0.08 + k * 0.08), h * 0.12, w * 0.04, h * 0.76, P.verde); circ(w * 0.7, h * 0.7, h * 0.3, P.crema, U, 2 * U); },
        () => { rect(0, 0, w, h, P.crema); circ(w / 2, h, h * 0.9, P.verde, U, 2 * U); circ(w / 2, h, h * 0.62, P.rosa, U, 2 * U); circ(w / 2, h, h * 0.34, P.crema, U, 2 * U); },
        () => { rect(0, 0, w, h, P.verdeOscuro); circ(w * 0.3, h, h * 0.55, P.rosa, U, 2 * U); circ(w * 0.7, h, h * 0.55, P.crema, U, 2 * U); circ(w * 0.5, h * 0.28, h * 0.12, P.rosaFuerte); },
      ];
      dis[i % dis.length]();
      g.fillStyle = 'rgba(0,0,0,.35)'; g.font = '600 26px sans-serif'; g.textBaseline = 'top'; g.fillText('0' + (i + 1), 28, 22);
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); return t;
    }

    /* tela: ondas animadas en el vertex shader (con normales corregidas para que se vea la luz sobre los pliegues) */
    const U = { uSombra: { value: 0.55 }, uT: { value: 0 }, uV: { value: 0 }, uS: { value: 0 }, uRest: { value: 0 }, uAmp: { value: 0.16 }, uFreq: { value: 4.5 }, uProp: { value: 1.6 } };
    function materialTela(boost) {
      const m = new THREE.MeshPhysicalMaterial({
        color: 0xffffff, roughness: 0.92, metalness: 0, side: THREE.DoubleSide, transparent: true, depthWrite: false,
        sheen: C.tela.brillo, sheenRoughness: 0.55, sheenColor: new THREE.Color(0xffffff), emissive: 0xffffff,
        vertexColors: true, envMap: scene.environment, envMapIntensity: scene.environmentIntensity, clearcoatRoughness: 0.3,
      });
      m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, U); sh.uniforms.uBoost = boost;      // uBoost: arruga propia de la tarjeta que sale / vuelve
        sh.vertexShader = 'uniform float uSombra; varying float vShade; uniform float uT; uniform float uV; uniform float uBoost; uniform float uS; uniform float uRest; uniform float uAmp; uniform float uFreq; uniform float uProp;\n' +
          sh.vertexShader
            .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
              vec3 nBase = normalize(objectNormal);
              vec3 tanX = vec3(nBase.z, 0.0, -nBase.x);
              float qx = uv.x - 0.5, qy = (uv.y - 0.5) / uProp; float yy = qy * uProp;   /* coordenadas propias de la tarjeta */                            // -0.5 abajo … 0.5 arriba
              float k1 = uFreq, k2 = uFreq * 1.9;
              float p1 = k1 * qx + 2.2 * qy - uT * 1.3;
              float p2 = k2 * qx - 3.1 * qy + uT * 1.9;
              float p3 = 1.4 * k1 * qx + 5.0 * qy + uT * 2.7;
              float borde = smoothstep(0.0, 0.14, uv.x) * smoothstep(0.0, 0.14, 1.0 - uv.x);   // bordes quietos: la cinta no se corta
              float env = uAmp * (uRest + uV + uBoost) * borde * (0.75 + 0.5 * (0.5 - yy)); // plana en reposo; se arruga con la velocidad (más abajo)
              float dsp = env * (0.5 * sin(p1) + 0.3 * sin(p2) + 0.2 * sin(p3));
              float dX = env * (0.5 * k1 * cos(p1) + 0.3 * k2 * cos(p2) + 0.2 * 1.4 * k1 * cos(p3));
              float dY = env * (0.5 * 2.2 * cos(p1) - 0.3 * 3.1 * cos(p2) + 0.2 * 5.0 * cos(p3));
              objectNormal = normalize(nBase - dX * tanX - dY * vec3(0.0, 1.0, 0.0));`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>
              transformed += nBase * dsp;
              vShade = 1.0 - uSombra * (0.9 * clamp(-dsp * 14.0, 0.0, 1.0) - 0.15 * clamp(dsp * 14.0, 0.0, 1.0));   // valles más oscuros, crestas apenas más claras
              transformed.x += uS * (0.5 - yy) * (0.5 - yy);           // la parte baja de la tela se queda atrás`);
        sh.fragmentShader = 'varying float vShade;\n' + sh.fragmentShader
          .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= vShade;')
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= vShade;');   // sombras en los pliegues
      };
      return m;
    }

    function recortar(tex) {                                    // "cover": llena la tarjeta recortando lo que sobre
      const ia = tex.image.width / tex.image.height, ta = C.proporcion;
      tex.repeat.set(1, 1); tex.offset.set(0, 0);
      if (ia > ta) { tex.repeat.x = ta / ia; tex.offset.x = (1 - tex.repeat.x) / 2; }
      else { tex.repeat.y = ia / ta; tex.offset.y = (1 - tex.repeat.y) / 2; }
    }
    function placeholder(i) {                                   // si una imagen no carga: un panel con su número
      const cv = document.createElement('canvas'); cv.width = 640; cv.height = Math.round(640 / C.proporcion);
      const g = cv.getContext('2d'); const gr = g.createLinearGradient(0, 0, cv.width, cv.height);
      gr.addColorStop(0, 'hsl(' + (i * 45) + ',55%,45%)'); gr.addColorStop(1, 'hsl(' + (i * 45 + 40) + ',60%,25%)');
      g.fillStyle = gr; g.fillRect(0, 0, cv.width, cv.height);
      g.fillStyle = 'rgba(255,255,255,.85)'; g.font = '700 160px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(i + 1), cv.width / 2, cv.height / 2);
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
    }

    function limpiar() {
      for (const it of items) { grupo.remove(it.mesh); it.mat.map && it.mat.map.dispose(); it.mat.dispose(); it.geo.dispose(); }
      items = [];
    }

    function construir() {                                      // imágenes, proporción
      limpiar();
      xPlano = null;
      for (let i = 0; i < N; i++) {
        const geo = new THREE.PlaneGeometry(1, 1 / C.proporcion, Math.max(1, Math.round(C.segmentos)), Math.max(1, Math.round(C.filas)));
        if (!xPlano) xPlano = Float32Array.from(geo.attributes.position.array.filter((_, k) => k % 3 === 0));   // x original de cada vértice
        const boost = { value: 0 };
        geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 3).fill(1), 3));   // sombras de los pliegues simulados
        const mat = materialTela(boost);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.renderOrder = 9; mesh.frustumCulled = false;
        grupo.add(mesh);
        const it = { mesh, mat, geo, boost, p: 0, pObj: 0 };    // p: 0 = en la cinta · 1 = abierta en el centro
        items.push(it);
        const poner = (t) => { mat.map = t; mat.emissiveMap = t; mat.needsUpdate = true; };
        if (urlDe(i)) {
          loader.load(urlDe(i), (t) => {
            t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
            recortar(t); poner(t);
          }, undefined, () => {
            console.warn('Carrusel: no se pudo cargar la imagen ' + (i + 1) + ':', urlDe(i));
            poner(cartel(i));
          });
        } else poner(cartel(i));                                // sin imagen: cartel de prueba
      }
      aplicar();
    }

    function aplicar() {                                        // posición y tamaño (también al redimensionar)
      grupo.visible = C.visible !== false;
      const yawI = THREE.MathUtils.degToRad(ESCENA_SCROLL.giroBase), pitI = THREE.MathUtils.degToRad(ESCENA_SCROLL.inclinacionBase);
      const dir = new THREE.Vector3(-Math.sin(yawI) * Math.cos(pitI), Math.sin(pitI), -Math.cos(yawI) * Math.cos(pitI));
      const t = Math.max(0.01, (ESCENA_SCROLL.zBase - C.z) / Math.max(0.05, -dir.z));
      const anchoVista = 2 * t * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
      const R = C.responsivo;
      const k = Math.min(R.maxEscala, Math.max(1, R.aspectoRef / camera.aspect));
      const mov = cont.clientWidth <= R.corte ? R.movil : null;
      const aV = (mov && mov.anchoVista != null) ? mov.anchoVista : C.anchoVista * k;
      const dY = (mov && mov.desfaseY != null) ? mov.desfaseY : C.desfaseY;
      const w = anchoVista * aV;
      grupo.position.set(ESCENA_SCROLL.xBase, ESCENA_SCROLL.yBase, ESCENA_SCROLL.zBase).addScaledVector(dir, t);
      grupo.rotation.set(0, yawI, 0);
      grupo.translateX(C.desfaseX * w); grupo.translateY(dY * w);
      grupo.scale.setScalar(w);                                 // dentro del grupo 1 unidad = 1 ancho de tarjeta
    }

    const sstep = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
    function update(dt) {
      if (C.visible === false || !items.length) return;
      const slot = 1 + C.separacion, L = N * slot;
      const T = C.tela;
      hover = !sel && ptr.dentro && (ptr.arrastrando || golpea());   // el puntero está sobre la cinta
      ptr.sp *= Math.exp(-dt * 6);                               // si el mouse se queda quieto, su velocidad cae a 0
      const quieta = (C.detenerAlPasar && hover) || ptr.arrastrando || !!sel;   // con una tarjeta abierta la cinta se queda quieta
      if (ptr.arrastrando) {                                    // mide la velocidad del arrastre (para la inercia)
        const v = (off - offPrev) / Math.max(1e-4, dt) / slot;
        dragVel += (v - dragVel) * Math.min(1, dt * 12);
      } else if (C.modo === 'pasos') {                          // avanza una tarjeta, se queda quieta, y otra vez
        if (C.velocidad !== 0 && !quieta) {
          if (!paso.activo) {
            paso.esperando -= dt;
            if (paso.esperando <= 0) { paso.activo = true; paso.t = 0; paso.desde = off; paso.hasta = off + (C.velocidad < 0 ? -1 : 1) * slot; }
          } else {
            paso.t += dt / Math.max(0.1, C.duracionPaso);
            const k = Math.min(1, paso.t);
            off = paso.desde + (paso.hasta - paso.desde) * easeIO(k);
            if (k >= 1) { paso.activo = false; paso.esperando = C.pausa; }
          }
        }
      } else {                                                  // continuo: frena suave al pasar el mouse y arranca al salir
        const objetivo = quieta ? 0 : C.velocidad;
        vel += (objetivo - vel) * (1 - Math.exp(-dt * Math.max(0.1, C.frenado)));
        off += vel * dt * slot;
      }
      const dir = (C.modo === 'pasos' || !vel) ? (C.velocidad < 0 ? -1 : 1) : (vel < 0 ? -1 : 1);
      const velReal = Math.abs(off - offPrev) / Math.max(1e-4, dt) / slot;          // tarjetas/s reales en este instante
      offPrev = off;
      canvas.style.cursor = sel ? (ptr.dentro && golpea() ? 'default' : 'zoom-out') : ptr.arrastrando ? 'grabbing' : (hover && C.arrastrar ? 'grab' : '');
      const vN = Math.min(1.3, velReal / Math.max(0.05, T.velReferencia)) * T.reaccion;
      const sube = vN > U.uV.value;                              // la tela se arruga rápido y se alisa despacio
      U.uV.value += (vN - U.uV.value) * Math.min(1, dt * (sube ? 9 : 2.6));
      U.uS.value += (-dir * Math.min(1, velReal) * T.arrastre - U.uS.value) * Math.min(1, dt * 4);
      U.uT.value += dt * T.velocidadOnda * (0.4 + U.uV.value);   // las ondas viajan más rápido al moverse
      U.uSombra.value = T.sombra; U.uRest.value = T.reposo; U.uAmp.value = T.amplitud; U.uFreq.value = T.frecuencia; U.uProp.value = C.proporcion;
      /* tarjeta abierta: progreso 0↔1 y pose de popup (centrada, de frente a la cámara) */
      const P = C.popup; let pSel = 0;
      if (sel) {
        sel.p += Math.sign(sel.pObj - sel.p) * Math.min(Math.abs(sel.pObj - sel.p), dt / Math.max(0.1, P.duracion));
        pSel = ease(sel.p);
        if (sel.tela) simularTela(Math.min(dt, 0.05));            // la tela reacciona al mouse
        sel.boost.value = P.arruga * Math.sin(Math.PI * sel.p) + P.brisa * pSel;   // arrugas al salir/volver + brisa suave una vez abierta   // la tela se arruga mientras sale / vuelve y queda plana al abrirse
        grupo.getWorldPosition(pP);
        const dp = camera.position.distanceTo(pP) * 0.5;          // a qué distancia de la cámara se coloca
        const alto = 2 * dp * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), vw = alto * camera.aspect;
        const wT = Math.min(vw * P.ancho, alto * 0.8 * C.proporcion);   // ancho final en la escena (sin salirse de la pantalla)
        fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
        pP.copy(camera.position).addScaledVector(fwd, dp); grupo.worldToLocal(pP);
        qP.copy(grupo.quaternion).invert().multiply(camera.quaternion);
        sel.destino = { pos: pP.clone(), q: qP.clone(), esc: wT / grupo.scale.x };
        if (sel.p <= 0 && sel.pObj === 0) { normalizar(sel); sel.tela = null; sel.boost.value = 0; sel.mesh.layers.set(0); sel.mat.depthTest = true; sel.destino = null; sel = null; pSel = 0; }
      }
      for (let i = 0; i < N; i++) {
        const it = items[i];
        const x = (((i * slot + off + L / 2) % L) + L) % L - L / 2;   // posición a lo largo de la cinta, en [-L/2, L/2)
        const f = 1 - sstep(0, C.focoAncho, Math.abs(x));       // 1 en el centro, 0 en los lados
        const esc = 1 + (C.realce - 1) * f;
        ajustar(it, x, it === sel ? 1 - ease(sel.p) : 1, it === sel && sel.tela ? sel.tela.h : null);        // coloca la tarjeta sobre la curva de la cinta (se aplana al abrirse)
        it.mesh.position.y = C.ondaY * Math.sin(x * 2);
        it.mesh.position.z += C.empuje * f;
        it.mesh.rotation.set(0, 0, THREE.MathUtils.degToRad(T.rotacion) * -dir * Math.min(1, U.uV.value) * (0.45 + 0.55 * Math.sin(i * 2.1 + 1)));
        it.mesh.scale.set(esc, esc, 1);
        let b = C.oscurecer + (1 - C.oscurecer) * f;
        it.mat.sheen = C.tela.brillo;
        it.mat.opacity = (1 - sstep(C.alcance - 1.2, C.alcance, Math.abs(x))) * (1 - sstep(L / 2 - 1.2 * slot, L / 2 - 0.2 * slot, Math.abs(x)));   // se desvanece en los extremos (y antes del salto del bucle)
        it.mesh.visible = it.mat.opacity > 0.003;
        it.mesh.renderOrder = 9 + Math.round(f * 10);           // la central se dibuja encima
        if (sel && it === sel && sel.destino) {                 // mezcla entre su lugar en la cinta y el popup
          const e = pSel;
          eul.copy(it.mesh.rotation); qR.setFromEuler(eul); pR.copy(it.mesh.position);
          it.mesh.position.lerpVectors(pR, sel.destino.pos, e);
          it.mesh.quaternion.slerpQuaternions(qR, sel.destino.q, e);
          const sc = esc + (sel.destino.esc - esc) * e; it.mesh.scale.set(sc, sc, 1);
          it.mat.opacity += (1 - it.mat.opacity) * e; b += (1 - b) * e; it.mesh.visible = true;
          it.mesh.renderOrder = 60; it.mat.depthTest = e < 0.001; it.mesh.layers.set(e > 0.001 ? 1 : 0);   // encima de todo; fuera del reflejo del piso
          it.mat.roughness = 0.92 + (C.popup.rugosidad - 0.92) * e;                      // acabado brillante: refleja luces y entorno en las ondas
          it.mat.clearcoat = C.popup.reflejo * e; it.mat.envMapIntensity = scene.environmentIntensity + (C.popup.reflejoEntorno - scene.environmentIntensity) * e;
          it.mat.color.setScalar(b); it.mat.emissiveIntensity = (C.tela.autoiluminacion + (C.popup.autoiluminacion - C.tela.autoiluminacion) * e) * b; continue;
        }
        if (pSel > 0) { const a = 1 + (C.popup.atenuar - 1) * pSel; b *= a; it.mat.opacity *= 0.35 + 0.65 * a; }   // el resto de la cinta se apaga
        it.mat.color.setScalar(b); it.mat.emissiveIntensity = C.tela.autoiluminacion * b;
      }
    }

    /* ---- mouse / dedo: frenar al pasar por encima y arrastrar ---- */
    function ponerPuntero(e) {
      const r = canvas.getBoundingClientRect();
      const ahora = performance.now(), dtp = Math.max(1 / 120, (ahora - (ptr.pt || ahora)) / 1000);
      if (ptr.dentro) ptr.sp += (Math.hypot(e.clientX - ptr.px, e.clientY - ptr.py) / dtp - ptr.sp) * 0.5;   // velocidad del mouse (px/s)
      ptr.px = e.clientX; ptr.py = e.clientY; ptr.pt = ahora;
      ptr.dentro = true;
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    }
    function golpeaItem() {                                     // la tarjeta que está bajo el puntero (la más cercana) o null
      if (C.visible === false || !items.length) return null;
      grupo.updateMatrixWorld(true);
      ray.setFromCamera(ndc, camera);
      const lista = sel ? [sel.mesh] : items.filter((it) => it.mesh.visible && it.mat.opacity > 0.2).map((it) => it.mesh);
      const h = ray.intersectObjects(lista, false);
      return h.length ? items.find((it) => it.mesh === h[0].object) : null;
    }
    const golpea = () => !!golpeaItem();
    function abrir(it) {
      if (sel) return; sel = it; it.pObj = 1; vel = 0;
      const nx = Math.max(1, Math.round(C.segmentos)) + 1, ny = Math.max(1, Math.round(C.filas)) + 1, pf = new Float32Array(nx * ny);
      for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++)         // la tela se sujeta más por arriba y por los lados que por abajo
        pf[iy * nx + ix] = (iy === 0 || ix === 0 || ix === nx - 1) ? 1 : (iy === ny - 1 ? 0.15 : 0);
      it.tela = { nx, ny, h: new Float32Array(nx * ny), v: new Float32Array(nx * ny), g: new Float32Array(nx * ny), pf };
    }
    function simularTela(dt) {                                  // tela como una malla de muelles: el mouse empuja, las ondas viajan y se amortiguan
      const K = sel.tela, P = C.popup, nx = K.nx, ny = K.ny, h = K.h, v = K.v, g = K.g, pf = K.pf;
      let hit = false;
      if (ptr.dentro && sel.p > 0.02) {
        ray.setFromCamera(ndc, camera);
        const r = ray.intersectObject(sel.mesh, false);
        if (r.length && r[0].uv) {
          hit = true; const u0 = r[0].uv.x, v0 = r[0].uv.y, rad2 = Math.max(0.02, P.radio) ** 2;
          for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) {
            const dx = ix / (nx - 1) - u0, dy = (1 - iy / (ny - 1) - v0) / C.proporcion;   // distancia en anchos de tarjeta
            g[iy * nx + ix] = Math.exp(-(dx * dx + dy * dy) / rad2);
          }
        }
      }
      if (!hit) g.fill(0);
      const F = hit ? P.sensibilidad * 16 * (0.3 + Math.min(1.5, ptr.sp / 700)) : 0;   // empuje: más fuerte cuanto más rápido mueves el mouse
      const kap = (P.propagacion * Math.max(1, Math.round(C.segmentos))) ** 2;
      const n = Math.max(1, Math.ceil(dt / (1 / 120))), sdt = dt / n;
      for (let s = 0; s < n; s++) {
        for (let iy = 0; iy < ny; iy++) for (let ix = 0; ix < nx; ix++) {
          const k = iy * nx + ix;
          const lap = h[ix > 0 ? k - 1 : k] + h[ix < nx - 1 ? k + 1 : k] + h[iy > 0 ? k - nx : k] + h[iy < ny - 1 ? k + nx : k] - 4 * h[k];
          v[k] += (kap * lap - (P.rigidez + 400 * pf[k]) * h[k] - P.amortiguacion * v[k] - F * g[k]) * sdt;   // el mouse empuja la tela hacia atrás
        }
        for (let k = 0; k < h.length; k++) h[k] = Math.max(-0.4, Math.min(0.4, h[k] + v[k] * sdt));
      }
    }
    function normalizar(it) {                                   // la tarjeta vuelve a su acabado de cinta
      it.mat.roughness = 0.92; it.mat.clearcoat = 0; it.mat.envMapIntensity = scene.environmentIntensity;
      const c = it.geo.attributes.color; c.array.fill(1); c.needsUpdate = true;
    }
    function cerrar(ya) { if (!sel) return; sel.pObj = 0; if (ya) { normalizar(sel); sel.tela = null; sel.p = 0; sel.boost.value = 0; sel.mesh.layers.set(0); sel.mat.depthTest = true; sel = null; } }
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrar(); });
    function pxPorTarjeta() {                                   // píxeles en pantalla que mide una tarjeta (para que el arrastre siga al puntero)
      grupo.updateMatrixWorld(true);
      pA.set(0, 0, 0).applyMatrix4(grupo.matrixWorld).project(camera);
      pB.set(1, 0, 0).applyMatrix4(grupo.matrixWorld).project(camera);
      const W = canvas.clientWidth, H = canvas.clientHeight;
      return Math.max(4, Math.hypot((pB.x - pA.x) * W / 2, (pB.y - pA.y) * H / 2));
    }
    function alPulsar(e) {
      if (!C.arrastrar || C.visible === false) return false;
      ponerPuntero(e);
      if (sel) { if (!golpeaItem()) cerrar(); return true; }      // con una abierta: clic fuera la devuelve a la cinta
      const h = golpeaItem();
      if (!h) return false;
      ptr.arrastrando = true; ptr.id = e.pointerId; ptr.lastX = e.clientX; dragVel = 0; vel = 0;
      ptr.x0 = e.clientX; ptr.y0 = e.clientY; ptr.t0 = performance.now(); ptr.item = h; ptr.mov = 0;
      return true;
    }
    function alMover(e) {
      ponerPuntero(e);
      if (!ptr.arrastrando || e.pointerId !== ptr.id) return false;
      off += (e.clientX - ptr.lastX) / pxPorTarjeta();           // arrastrar a la derecha mueve la cinta a la derecha
      ptr.mov = Math.max(ptr.mov, Math.hypot(e.clientX - ptr.x0, e.clientY - ptr.y0));
      ptr.lastX = e.clientX;
      return true;
    }
    function alSoltar(e) {
      if (!ptr.arrastrando || e.pointerId !== ptr.id) return false;
      ptr.arrastrando = false; ptr.id = null;
      if (C.abrirAlClic && ptr.item && ptr.mov < 6 && performance.now() - ptr.t0 < 600) { abrir(ptr.item); ptr.item = null; return true; }   // fue un clic, no un arrastre
      ptr.item = null;
      vel = dragVel * Math.min(1, Math.max(0, C.inercia));        // sigue un poco con la velocidad con que la soltaste
      if (C.modo === 'pasos') { paso.activo = false; paso.esperando = C.pausa; }
      return true;
    }
    function alSalir() { ptr.dentro = false; }

    construir();
    window.pasilloCarrusel = { config: C, reconstruir: construir, aplicar, grupo, abrir: (i) => abrir(items[i]), cerrar };
    return { aplicar, update, alPulsar, alMover, alSoltar, alSalir, cerrar };
  })();

  /* ---------- texto a todo el ancho, delante de la cámara ---------- */
  const textoAncho = (function () {
    const T = TEXTO_ANCHO;
    const material = new THREE.MeshBasicMaterial({ toneMapped: false, side: THREE.DoubleSide });
    const malla = new THREE.Mesh(new THREE.BufferGeometry(), material);
    scene.add(malla);
    let fuente = null, anchoNatural = 1;

    function construir() {                                      // cambia palabra / fuente / grosor
      if (!fuente) return;
      malla.geometry.dispose();
      const g = new TextGeometry(T.palabra, { font: fuente, size: 1, height: T.grosor, curveSegments: 12, bevelEnabled: false });
      g.computeBoundingBox();
      g.center();                                               // el pivote queda en el centro de la palabra
      anchoNatural = Math.max(1e-3, g.boundingBox.max.x - g.boundingBox.min.x);
      malla.geometry = g;
      aplicar();
    }

    function aplicar() {                                        // posición, escala y color (se llama también al redimensionar)
      malla.visible = T.visible !== false && !!fuente;
      material.color.set(T.color);
      material.opacity = T.opacidad; material.transparent = T.opacidad < 1;
      material.depthTest = !T.siempreEncima;
      malla.renderOrder = T.siempreEncima ? 50 : 8;
      material.needsUpdate = true;
      if (!fuente) return;

      /* punto de la vista inicial de la cámara que está en el plano z = T.z */
      const yawI = THREE.MathUtils.degToRad(ESCENA_SCROLL.giroBase), pitI = THREE.MathUtils.degToRad(ESCENA_SCROLL.inclinacionBase);
      const dir = new THREE.Vector3(-Math.sin(yawI) * Math.cos(pitI), Math.sin(pitI), -Math.cos(yawI) * Math.cos(pitI));
      const t = Math.max(0.01, (ESCENA_SCROLL.zBase - T.z) / Math.max(0.05, -dir.z));    // distancia a lo largo de la vista
      malla.position.set(ESCENA_SCROLL.xBase, ESCENA_SCROLL.yBase, ESCENA_SCROLL.zBase).addScaledVector(dir, t);
      malla.rotation.set(pitI, yawI, 0, 'YXZ');                 // perpendicular a la vista inicial
      malla.translateX(T.desfaseX); malla.translateY(T.desfaseY);

      const anchoVista = 2 * t * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;   // ancho visible a esa distancia
      malla.scale.setScalar(anchoVista * T.ancho / anchoNatural);
    }

    new FontLoader().load(T.fuente, (f) => { fuente = f; construir(); }, undefined,
      (err) => console.error('No se pudo cargar la fuente del texto a todo el ancho:', T.fuente, err));
    window.pasilloTextoAncho = { config: T, reconstruir: construir, aplicar, malla };
    return { aplicar };
  })();
  const keys = Object.create(null);
  const cols = [];
  const inside = (x, z) => {
    if (Math.abs(z) <= 12.05) return Math.abs(x) <= 5.7;
    const cz = z < 0 ? -14.95 : 15.0;
    return Math.hypot(x, z - cz) <= 6.2;
  };
  const free = (x, z) => {
    if (!inside(x, z)) return false;
    for (const c of cols) if (Math.hypot(x - c.x, z - c.y) < 0.7) return false;
    return true;
  };
  let pasoEscena = 0;                                             // 0 = posición inicial · 1 = avance · 2 = avance2
  let listoPendiente = false;
  const camAnim = { activo: false, x0: 0, z0: 0, x1: 0, z1: 0, t0: 0, dur: 1 };
  const easeInOutExpo = (t) => t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5 ? Math.pow(2, 20 * t - 10) / 2 : (2 - Math.pow(2, -20 * t + 10)) / 2;
  function irAPaso(n, instantaneo) {                              // lo llama el scroll de secciones
    carrusel.cerrar(true);                                        // si había una tarjeta abierta, vuelve a la cinta
    pasoEscena = n;
    if (window.pasilloCabeza) window.pasilloCabeza.mostrarUI(n < 2);   // se desvanece al ir a avance2; al volver reaparece cuando la cámara ya se mueve a avance (la escena ya es visible)
    cielo.objetivo = n >= 2 ? 1 : 0;                              // en avance2 el cielo se vuelve blanco
    cielo.espera = (cielo.objetivo === 1 && !instantaneo) ? ESCENA_SCROLL.cieloBlancoRetardo : 0;   // pequeño delay antes de empezar
    if (instantaneo) { cielo.v = cielo.objetivo; cielo.dibujar(cielo.v); }
    const zObjetivo = ESCENA_SCROLL.zBase + (n >= 2 ? ESCENA_SCROLL.avance2 : n === 1 ? ESCENA_SCROLL.avance : 0);
    if (instantaneo) { camera.position.x = ESCENA_SCROLL.xBase; camera.position.z = zObjetivo; camAnim.activo = false; return; }
    Object.assign(camAnim, { activo: true, x0: camera.position.x, z0: camera.position.z, x1: ESCENA_SCROLL.xBase, z1: zObjetivo,
      t0: performance.now(), dur: ESCENA_SCROLL.duracion * 1000 });
  }
  window.pasilloCamara = { config: ESCENA_SCROLL, irAPaso, get paso() { return pasoEscena; } };
  if (window.__pasoEscena) irAPaso(window.__pasoEscena, true);    // el scroll pidió un paso antes de que cargara la escena

  function move(f, s) {
    if (pasoEscena > 0 || camAnim.activo) return;                 // con la cámara desplazada no se camina
    const sx = Math.sin(yaw), cz = Math.cos(yaw);
    const nx = camera.position.x + (-sx * f) + (cz * s), nz = camera.position.z + (-cz * f) + (-sx * s);
    if (free(nx, nz)) { camera.position.x = nx; camera.position.z = nz; }
    else if (free(nx, camera.position.z)) camera.position.x = nx;
    else if (free(camera.position.x, nz)) camera.position.z = nz;
  }

  /* ---------- controles (siempre activos) ---------- */
  const joy = { id: null, ox: 0, oy: 0, dx: 0, dy: 0 };
  const joyEl = $('esc-joy'), knob = joyEl ? joyEl.firstElementChild : null;
  canvas.addEventListener('pointerdown', (e) => {
    if (carrusel.alPulsar(e)) { canvas.setPointerCapture(e.pointerId); return; }   // clic sostenido sobre la cinta = arrastrarla
    const r = cont.getBoundingClientRect();
    if (joyEl && e.pointerType === 'touch' && (e.clientX - r.left) < r.width * 0.4 && joy.id === null) {
      canvas.setPointerCapture(e.pointerId);
      joy.id = e.pointerId; joy.ox = e.clientX; joy.oy = e.clientY; joy.dx = 0; joy.dy = 0;
      joyEl.style.display = 'block'; joyEl.style.left = (e.clientX - r.left) + 'px'; joyEl.style.top = (e.clientY - r.top) + 'px';
      if (knob) knob.style.transform = 'translate(0,0)';
    }                                                           // (ya no se mueve la cámara al arrastrar)
  });
  canvas.addEventListener('pointermove', (e) => {
    if (carrusel.alMover(e)) return;
    if (e.pointerId === joy.id) {
      const dx = e.clientX - joy.ox, dy = e.clientY - joy.oy;
      const L = Math.hypot(dx, dy) || 1, k = Math.min(L, 60) / L;
      joy.dx = dx * k / 60; joy.dy = dy * k / 60;
      if (knob) knob.style.transform = 'translate(' + (joy.dx * 38) + 'px,' + (joy.dy * 38) + 'px)';
    }
  });
  const endPointer = (e) => {
    if (carrusel.alSoltar(e)) return;
    if (e.pointerId === joy.id) { joy.id = null; joy.dx = 0; joy.dy = 0; if (joyEl) joyEl.style.display = 'none'; }
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('pointerleave', () => carrusel.alSalir());
  if (ESCENA_SCROLL.ruedaCamina) {
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); move(-e.deltaY * 0.01, 0); }, { passive: false });
  }
  const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '');
  window.addEventListener('keydown', (e) => {
    if (typing(e)) return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    keys[e.code] = true;
  });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });
  window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

  /* ---------- tamaño del contenedor ---------- */
  function onResize() {
    camera.aspect = cw() / ch(); camera.updateProjectionMatrix();
    textoAncho.aplicar();                                       // el texto vuelve a ocupar el ancho del dispositivo
    carrusel.aplicar();
    renderer.setSize(cw(), ch(), false);
    reflector.getRenderTarget().setSize(Math.floor(cw() * QUALITY * reflScale), Math.floor(ch() * QUALITY * reflScale));
  }
  new ResizeObserver(onResize).observe(cont);

  /* ---------- seguimiento de cabeza (experimento: solo PC con cámara) ---------- */
  const cabeza = (function () {
    const cfg = CABEZA;
    const clamp = THREE.MathUtils.clamp;
    const soportado = cfg.activa && !isTouch
      && matchMedia('(hover: hover) and (pointer: fine)').matches
      && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

    const est = { activo: false, ex: 0, ey: 0, zc: 0 };       // valores suavizados
    const obj = { ex: 0, ey: 0, zc: 0 };                      // valores objetivo (lo que lee la cámara)
    const neutral = { x: 0.5, y: 0.5, d: 0.1 };               // posición de referencia de tu cara
    const cal = { n: 0, x: 0, y: 0, d: 0, listo: false };
    const base = new THREE.Vector3(), off = new THREE.Vector3();

    /* Filtro One Euro (Casiez et al.): el corte de frecuencia sube con la velocidad de la cabeza */
    function oneEuro() {
      let xp = null, dxp = 0, tp = 0;
      const alfa = (fc, dt) => 1 / (1 + (1 / (2 * Math.PI * fc)) / dt);
      return {
        reset() { xp = null; dxp = 0; },
        f(x, t) {
          if (xp === null) { xp = x; tp = t; return x; }
          const dt = Math.max(1e-3, t - tp); tp = t;
          dxp += alfa(cfg.filtroDerivCutoff, dt) * ((x - xp) / dt - dxp);
          xp += alfa(cfg.filtroMinCutoff + cfg.filtroBeta * Math.abs(dxp), dt) * (x - xp);
          return xp;
        },
      };
    }
    const fx = oneEuro(), fy = oneEuro(), fz = oneEuro();
    const reiniciarFiltros = () => { fx.reset(); fy.reset(); fz.reset(); };
    let landmarker = null, video = null, stream = null, lastVT = -1, aplicada = false;
    let fovOriginal = null;

    /* ---- interfaz: botón-icono, panel con la cámara y popup de permiso ---- */
    let vista = null, vctx = null, estadoTxt = '';
    let vWrap = null, vIcon = null, vMin = false, modal = null;
    let sesion = 0, activando = false;                        // sesion: invalida activaciones interrumpidas
    const T = cfg.textos;
    const LS_CAM = 'pasilloCamaraOk';
    const SVG_POWER = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" ' +
      'stroke-width="2.4" stroke-linecap="round"><path d="M12 3v9"/><path d="M6.3 6.8a8 8 0 1 0 11.4 0"/></svg>';

    /* desvanece (o muestra) el botón, el panel y el HUD de la cámara; mientras está oculto no se puede pulsar */
    let uiOculta = false;
    function fadeEl(el) {
      if (!el) return;
      const d = (uiOculta ? ESCENA_SCROLL.botonFade : ESCENA_SCROLL.botonFadeEntrada) + 's';
      el.style.transition = 'opacity ' + d + ' ease, visibility 0s linear ' + (uiOculta ? d : '0s');
      el.style.opacity = uiOculta ? '0' : '1';
      el.style.visibility = uiOculta ? 'hidden' : 'visible';
      el.style.pointerEvents = uiOculta ? 'none' : '';
    }
    function mostrarUI(v) { uiOculta = !v; fadeEl(vIcon); fadeEl(vWrap); fadeEl(hudEl); }
    function refrescarUI() {                                  // el icono solo se ve cuando el panel está cerrado
      const abierto = !!vWrap && !vMin;
      if (vWrap) { vWrap.style.display = abierto ? 'block' : 'none'; fadeEl(vWrap); }
      if (vIcon) {
        fadeEl(vIcon);
        vIcon.style.display = abierto ? 'none' : 'flex';
        vIcon.style.borderColor = est.activo ? '#0051ff' : 'rgba(255,255,255,.6)';   // verde = interacción activa
        vIcon.title = est.activo ? 'Ver cámara (interacción activa)' : 'Activar interacción con la cámara';
        vIcon.setAttribute('aria-label', vIcon.title);
      }
    }
    function minimizar(m) { vMin = m; refrescarUI(); }        // true = solo el botón-icono, false = panel abierto

    function btnRedondo(html, titulo, fn) {
      const bt = document.createElement('button');
      bt.type = 'button'; bt.title = titulo; bt.setAttribute('aria-label', titulo); bt.innerHTML = html;
      bt.style.cssText = 'display:flex;align-items:center;justify-content:center;width:26px;height:26px;padding:0;' +
        'border:1px solid rgba(255,255,255,.7);border-radius:50%;background:rgba(0,0,0,.6);color:#fff;' +
        'font:700 16px/1 sans-serif;cursor:pointer';
      bt.addEventListener('click', fn);
      return bt;
    }
    function crearPanel() {
      if (vWrap) return;
      vWrap = document.createElement('div');
      vWrap.style.cssText = 'position:absolute;right:16px;bottom:16px;z-index:5;';
      vista = document.createElement('canvas');
      vista.style.cssText = 'display:block;border-radius:8px;border:2px solid #f55;background:#000;pointer-events:none';
      const W = cfg.vistaAncho, H = Math.round(W * 0.75);
      vista.width = W; vista.height = H; vista.style.width = W + 'px'; vista.style.height = H + 'px';
      vctx = vista.getContext('2d');
      const barra = document.createElement('div');            // botones: desactivar interacción + minimizar
      barra.style.cssText = 'position:absolute;top:6px;right:6px;display:flex;gap:6px';
      barra.append(btnRedondo(SVG_POWER, 'Desactivar la interacción', () => apagar()),
                   btnRedondo('–', 'Minimizar', () => minimizar(true)));
      vWrap.append(vista, barra);
      cont.appendChild(vWrap);
    }
    function pantallaCarga(txt) {
      if (!vctx) return;
      vctx.save();
      vctx.fillStyle = '#000'; vctx.fillRect(0, 0, vista.width, vista.height);
      vctx.fillStyle = '#ddd'; vctx.font = '12px sans-serif'; vctx.textAlign = 'center';
      vctx.fillText(txt, vista.width / 2, vista.height / 2);
      vctx.restore();
    }

    /* ---- popup (permiso de cámara / avisos) ---- */
    function cerrarModal() {
      if (!modal) return;
      modal.remove(); modal = null;
      window.removeEventListener('keydown', escModal, true);
    }
    function escModal(e) { if (e.code === 'Escape') cerrarModal(); }
    function abrirModal(titulo, texto, botones) {
      cerrarModal();
      modal = document.createElement('div');
      modal.setAttribute('role', 'dialog'); modal.setAttribute('aria-modal', 'true');
      modal.style.cssText = 'position:absolute;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;' +
        'background:rgba(0,0,0,.55);backdrop-filter:blur(4px)';
      const card = document.createElement('div');
      card.style.cssText = 'box-sizing:border-box;max-width:380px;margin:16px;padding:22px;border-radius:16px;' +
        'background:#141414;color:#fff;border:1px solid rgba(255,255,255,.15);font:14px/1.55 sans-serif;' +
        'box-shadow:0 20px 60px rgba(0,0,0,.5)';
      const h = document.createElement('div');
      h.textContent = titulo; h.style.cssText = 'font-weight:600;font-size:16px;margin-bottom:8px';
      const p = document.createElement('p');
      p.textContent = texto; p.style.cssText = 'margin:0 0 18px;color:rgba(255,255,255,.78)';
      const fila = document.createElement('div');
      fila.style.cssText = 'display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap';
      let foco = null;
      for (const d of botones) {
        const bt = document.createElement('button');
        bt.type = 'button'; bt.textContent = d.txt;
        bt.style.cssText = 'padding:9px 16px;border-radius:999px;font:500 13px/1 sans-serif;cursor:pointer;' +
          (d.primario ? 'border:1px solid #fff;background:#fff;color:#111' : 'border:1px solid rgba(255,255,255,.4);background:transparent;color:#fff');
        bt.addEventListener('click', d.fn);
        fila.appendChild(bt);
        if (d.primario) foco = bt;
      }
      card.append(h, p, fila); modal.appendChild(card);
      modal.addEventListener('pointerdown', (e) => { if (e.target === modal) cerrarModal(); });
      window.addEventListener('keydown', escModal, true);
      cont.appendChild(modal);
      if (foco) foco.focus();
    }
    function modalPermiso() {
      abrirModal(T.titulo, T.texto, [
        { txt: T.cancelar, fn: cerrarModal },
        { txt: T.aceptar, primario: true, fn: () => { cerrarModal(); activar(); } },
      ]);
    }
    function modalInfo(texto) {
      abrirModal(T.tituloInfo, texto, [{ txt: T.entendido, primario: true, fn: cerrarModal }]);
    }

    /* ---- permiso de cámara ---- */
    async function estadoPermiso() {                          // 'granted' | 'prompt' | 'denied'
      try { return (await navigator.permissions.query({ name: 'camera' })).state; }
      catch (e) {                                             // navegadores sin Permissions API para la cámara
        try { return localStorage.getItem(LS_CAM) === '1' ? 'granted' : 'prompt'; } catch (e2) { return 'prompt'; }
      }
    }
    function recordarPermiso() { try { localStorage.setItem(LS_CAM, '1'); } catch (e) {} }

    async function alPulsarIcono() {
      if (est.activo || activando) { minimizar(false); return; }   // ya activo: abre el panel con la cámara
      const p = await estadoPermiso();
      if (p === 'granted') activar();                              // ya aceptó antes: directo al canvas y la calibración
      else if (p === 'denied') modalInfo(T.bloqueado);
      else modalPermiso();                                         // aún no aceptó: primero se explica
    }

    function dibujar(lm) {
      if (!vista || vMin || !video || !video.videoWidth) return;   // minimizado: no se dibuja (ahorra recursos)
      const W = cfg.vistaAncho, H = Math.round(W * video.videoHeight / video.videoWidth);
      if (vista.width !== W || vista.height !== H) {
        vista.width = W; vista.height = H; vista.style.width = W + 'px'; vista.style.height = H + 'px';
      }
      const c = vctx;
      c.save();
      c.translate(W, 0); c.scale(-1, 1);                      // espejo, como mirarte en un espejo
      c.drawImage(video, 0, 0, W, H);
      if (lm) {
        c.fillStyle = 'rgba(0,255,255,.85)';                  // los 478 puntos del rostro
        let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
        for (const p of lm) {
          c.fillRect(p.x * W - 0.75, p.y * H - 0.75, 1.5, 1.5);
          if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x;
          if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y;
        }
        c.strokeStyle = 'rgb(0, 4, 255)'; c.lineWidth = 1;              // caja del rostro
        c.strokeRect(x0 * W, y0 * H, (x1 - x0) * W, (y1 - y0) * H);

        const a = lm[33], b = lm[263];                        // esquinas de los ojos: lo que mide la cámara
        c.strokeStyle = 'rgb(0, 238, 255)'; c.lineWidth = 2;
        c.beginPath(); c.moveTo(a.x * W, a.y * H); c.lineTo(b.x * W, b.y * H); c.stroke();
        c.fillStyle = 'rgb(0, 102, 255)';
        for (const p of [a, b]) { c.beginPath(); c.arc(p.x * W, p.y * H, 3, 0, 6.2832); c.fill(); }
        const mx = (a.x + b.x) / 2 * W, my = (a.y + b.y) / 2 * H;
        c.fillStyle = '#f33'; c.beginPath(); c.arc(mx, my, 4, 0, 6.2832); c.fill();   // punto seguido

        if (cal.listo) {                                      // centro neutro (calibrado) y desvío actual
          const nx = neutral.x * W, ny = neutral.y * H;
          c.strokeStyle = '#fff'; c.lineWidth = 1;
          c.beginPath(); c.arc(nx, ny, 9, 0, 6.2832); c.moveTo(nx - 13, ny); c.lineTo(nx + 13, ny);
          c.moveTo(nx, ny - 13); c.lineTo(nx, ny + 13); c.stroke();
          c.beginPath(); c.moveTo(nx, ny); c.lineTo(mx, my); c.stroke();
        }
      }
      c.restore();

      const lineas = (estadoTxt || '').split('\n').filter(Boolean);   // texto (sin espejo)
      const alto = lineas.length * 13 + 6;
      if (lineas.length) {
        c.fillStyle = 'rgba(0, 0, 0, 0.69)'; c.fillRect(0, H - alto, W, alto);
        c.fillStyle = lm ? 'rgb(255, 255, 255)' : '#f88'; c.font = '11px monospace';
        lineas.forEach((l, i) => c.fillText(l, 6, H - alto + 14 + i * 13 - 3));
      }
      c.fillStyle = '#fff'; c.font = '10px monospace';
      c.fillText(video.videoWidth + 'x' + video.videoHeight, 6, 12);
      vista.style.borderColor = lm ? 'rgb(17, 0, 255)' : '#f55';
    }

    let hudEl = null;                                         // panel de estado (cfg.debug)
    function hud(t) {
      if (!cfg.debug) return;
      estadoTxt = t;
      if (vista) return;                                      // con el panel abierto, el texto va dentro del canvas
      if (!hudEl) {
        hudEl = document.createElement('div');
        hudEl.style.cssText = 'position:absolute;left:16px;bottom:56px;z-index:5;padding:6px 10px;' +
          'border-radius:8px;background:rgba(0,0,0,.55);color:#0ff;font:11px/1.4 monospace;' +
          'pointer-events:none;white-space:pre';
        cont.appendChild(hudEl);
        fadeEl(hudEl);
      }
      hudEl.textContent = t;
    }

    function calibrar(silencioso) {
      cal.n = 0; cal.x = cal.y = cal.d = 0; cal.listo = false;
      reiniciarFiltros();
      if (vWrap && !silencioso) minimizar(false);             // al recalibrar (tecla C) se vuelve a abrir para ver el progreso
    }

    function leer() {                                         // una lectura de la cámara (si hay frame nuevo)
      if (!landmarker || !video || video.readyState < 2 || video.currentTime === lastVT) return;
      lastVT = video.currentTime;
      let res;
      try { res = landmarker.detectForVideo(video, performance.now()); }
      catch (err) { hud('error al detectar:\n' + err.message); dibujar(null); console.warn(err); return; }
      const lm = res.faceLandmarks && res.faceLandmarks[0];
      dibujar(lm);
      if (!lm) { obj.ex = obj.ey = obj.zc = 0; reiniciarFiltros(); hud('sin rostro detectado\n(luz de frente, cara visible)'); return; }   // vuelve suave al centro

      // centros de los iris (468 y 473): no cambian al girar la cabeza, a diferencia de las esquinas de los ojos
      const a = lm[468] || lm[33], b = lm[473] || lm[263];
      const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2, d = Math.hypot(a.x - b.x, a.y - b.y);

      if (!cal.listo) {                                       // fija la posición neutra con las primeras lecturas
        cal.x += x; cal.y += y; cal.d += d; cal.n++;
        if (cal.n >= cfg.calibrarFrames) {
          neutral.x = cal.x / cal.n; neutral.y = cal.y / cal.n; neutral.d = cal.d / cal.n; cal.listo = true;
          if (cfg.vistaAutoOcultar && vista) minimizar(true);   // calibración terminada → solo queda el botón-icono
        }
        hud(cal.listo ? 'calibrado' : 'calibrando ' + cal.n + '/' + cfg.calibrarFrames + '\n(quédate quieto mirando la pantalla)');
        return;
      }
      // medidas físicas: en la imagen, un ancho completo = 2·tan(fov/2)·distancia
      const anchoCamCm = 2 * Math.tan(THREE.MathUtils.degToRad(cfg.camFovH) / 2) * cfg.distanciaCm;
      const relAlto = video.videoHeight / video.videoWidth;
      const zm = (v) => (Math.abs(v) < cfg.zonaMuertaCm ? 0 : v - Math.sign(v) * cfg.zonaMuertaCm);
      // la cámara no está espejada: si mueves la cabeza a tu derecha, x baja en la imagen
      const tt = performance.now() / 1000;                    // primero se filtra la medida cruda, luego se limita
      const rx = fx.f((neutral.x - x) * anchoCamCm, tt);
      const ry = fy.f((neutral.y - y) * anchoCamCm * relAlto, tt);
      const rz = fz.f(cfg.distanciaCm * (1 - neutral.d / d), tt);
      obj.ex = clamp(zm(rx), -cfg.maxCm, cfg.maxCm);
      obj.ey = clamp(zm(ry), -cfg.maxCm, cfg.maxCm);
      obj.zc = clamp(zm(rz), -cfg.maxCmZ, cfg.maxCmZ);        // + = más cerca
      hud('rostro detectado\nx ' + obj.ex.toFixed(2) + '  y ' + obj.ey.toFixed(2) + '  z ' + obj.zc.toFixed(2) + '\n(tecla C = recalibrar)');
    }

    /* Se llama justo antes de renderizar: suaviza, desplaza la cámara y le pone el frustum asimétrico */
    let mezcla = 0;                                                   // 0 = posición normal, 1 = posición de ventana con rastreo
    function preparar(dt) {
      if (!est.activo) return;
      leer();
      mezcla = Math.min(1, mezcla + dt / Math.max(0.01, cfg.ventanaTransicion));
      const me = mezcla * mezcla * (3 - 2 * mezcla);                  // suavizado de la transición
      const k = 1 - Math.exp(-cfg.suavizado * dt);
      est.ex += (obj.ex - est.ex) * k;
      est.ey += (obj.ey - est.ey) * k;
      est.zc += (obj.zc - est.zc) * k;

      /* est.* está en cm de movimiento real de tu cabeza. La pantalla es la ventana: mide pantallaAnchoCm
         de ancho y está a distanciaCm. Todo se expresa como fracción de la distancia a la ventana (D). */
      const h = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));   // medio alto de la ventana (D = 1)
      const w = h * camera.aspect;
      const mediaAncho = cfg.pantallaAnchoCm / 2, mediaAlto = mediaAncho / camera.aspect;
      const I = cfg.intensidad;
      const ex = est.ex / mediaAncho * w * I;                         // desplazamiento del ojo / D
      const ey = est.ey / mediaAlto * h * I;
      const zc = clamp(est.zc / cfg.distanciaCm * I, -0.5, 0.5);
      const dz = 1 - zc;                                              // distancia ojo-ventana / D
      /* Tu OJO parte exactamente de la posición de la cámara (lo que ves al empezar no cambia ni se aleja).
         El cristal queda D unidades delante de ese punto y es fijo; al mover la cabeza solo se mueve el ojo.
         Frustum asimétrico (Kooima) con el plano cercano normal, para no recortar lo que está entre el ojo y el cristal. */
      const D = cfg.distanciaVentana;                                 // distancia ojo–cristal (unidades de escena)
      const n = camera.near, f = camera.far;
      camera.projectionMatrix.makePerspective(
        n * (-w - ex) / dz, n * (w - ex) / dz, n * (h - ey) / dz, n * (-h - ey) / dz, n, f);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

      base.copy(camera.position);
      off.set(ex * D, ey * D, -zc * D).applyQuaternion(camera.quaternion);   // solo el ojo se desplaza
      camera.position.add(off);
      camera.position.x += cfg.ventanaX * me; camera.position.y += cfg.ventanaY * me; camera.position.z += cfg.ventanaZ * me;
      aplicada = true;
    }
    function restaurar() {
      if (!aplicada) return;
      camera.position.copy(base);
      aplicada = false;
    }

    /* Apaga la webcam (se apaga también su luz) y devuelve la cámara 3D a su proyección normal.
       El modelo de detección se conserva en memoria para reanudar rápido. */
    function soltarCamara() {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      stream = null;
      if (video) { video.srcObject = null; video.remove(); video = null; }
      est.ex = est.ey = est.zc = obj.ex = obj.ey = obj.zc = 0;
      mezcla = 0;
      reiniciarFiltros();
      if (fovOriginal !== null) { camera.fov = fovOriginal; fovOriginal = null; }
      camera.updateProjectionMatrix();                                // vuelve a la proyección normal
    }

    function apagar() {                                               // el usuario desactiva la interacción
      sesion++; activando = false; suspendido = false;                // cancela cualquier activación en curso
      est.activo = false;
      soltarCamara();
      if (hudEl) { hudEl.remove(); hudEl = null; }
      if (vWrap) { vWrap.remove(); vWrap = null; }
      vista = null; vctx = null; vMin = false;
      estadoTxt = '';
      refrescarUI();                                                  // queda solo el botón-icono
    }

    /* La escena sale de pantalla (sección 2+ o pestaña oculta): libera la webcam y deja de detectar.
       Si la interacción estaba activa (o cargando), se reanuda sola al volver. */
    let suspendido = false;
    function suspender() {
      if (!est.activo && !activando) return;
      sesion++; activando = false;                                    // invalida una carga a medias
      est.activo = false;
      soltarCamara();
      suspendido = true;
      refrescarUI();
    }
    function reanudar() {
      if (!suspendido) return;
      suspendido = false;
      activar({ silencioso: true });                                  // sin abrir el panel; vuelve a calibrar
    }

    async function activar(opts) {
      if (!soportado || est.activo || activando) return;
      const silencioso = !!(opts && opts.silencioso);
      activando = true;
      const mi = ++sesion;
      crearPanel(); if (!silencioso) minimizar(false); pantallaCarga('Cargando cámara…');
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          video: { width: 640, height: 480, facingMode: 'user' }, audio: false });
        if (mi !== sesion) { s.getTracks().forEach((t) => t.stop()); return; }   // lo desactivaron mientras tanto
        stream = s;
        recordarPermiso();
        video = document.createElement('video');
        video.srcObject = stream; video.muted = true; video.playsInline = true;
        video.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none';
        document.body.appendChild(video);
        await video.play();
        if (mi !== sesion) return;

        if (!landmarker) {
          const mp = await import(cfg.libUrl);
          const files = await mp.FilesetResolver.forVisionTasks(cfg.wasmUrl);
          for (const delegate of ['GPU', 'CPU']) {                    // si la GPU falla, prueba con la CPU
            try {
              landmarker = await mp.FaceLandmarker.createFromOptions(files, {
                baseOptions: { modelAssetPath: cfg.modeloUrl, delegate },
                runningMode: 'VIDEO', numFaces: 1 });
              console.log('Seguimiento de cabeza: detector listo con', delegate);
              break;
            } catch (e) {
              console.warn('Detector con ' + delegate + ' falló:', e);
              if (delegate === 'CPU') throw e;
            }
          }
        }
        if (mi !== sesion) return;
        lastVT = -1; calibrar(silencioso); est.activo = true;
        if (cfg.fovVentana > 0) { fovOriginal = camera.fov; camera.fov = cfg.fovVentana; }
        hud('esperando rostro…');
        refrescarUI();
      } catch (err) {                                                 // permiso denegado, sin cámara o falló la librería
        if (mi !== sesion) return;
        console.warn('Seguimiento de cabeza no disponible:', err);
        apagar();
        modalInfo(err && err.name === 'NotAllowedError' ? T.bloqueado : T.error);
      } finally {
        if (mi === sesion) activando = false;
      }
    }

    function crearBoton() {                                           // el único elemento visible al inicio
      if (!cfg.boton || vIcon) return;
      if (getComputedStyle(cont).position === 'static') cont.style.position = 'relative';
      vIcon = document.createElement('button');
      vIcon.type = 'button';
      const Tm = cfg.vistaIconoTam;
      vIcon.style.cssText = 'position:absolute;right:16px;bottom:16px;z-index:5;display:flex;align-items:center;' +
        'justify-content:center;width:' + Tm + 'px;height:' + Tm + 'px;padding:0;border:2px solid rgba(255,255,255,.6);' +
        'border-radius:50%;background:rgb(240, 249, 255);backdrop-filter:blur(6px);cursor:pointer;overflow:hidden';
      if (cfg.vistaIcono) {
        const im = document.createElement('img');
        im.src = cfg.vistaIcono; im.alt = ''; im.draggable = false;
        im.style.cssText = 'width:' + cfg.vistaIconoEscala + '%;height:' + cfg.vistaIconoEscala + '%;object-fit:contain;pointer-events:none';
        vIcon.appendChild(im);
      } else if (cfg.vistaIconoSvg) {                                 // SVG animado pegado como código (inline)
        vIcon.innerHTML = cfg.vistaIconoSvg;
        const sv = vIcon.querySelector('svg');
        if (sv) { sv.style.cssText = 'width:' + cfg.vistaIconoEscala + '%;height:' + cfg.vistaIconoEscala + '%;display:block;pointer-events:none'; }
      } else {
        vIcon.textContent = '👁'; vIcon.style.fontSize = Math.round(Tm * 0.5) + 'px';
      }
      vIcon.addEventListener('click', alPulsarIcono);
      cont.appendChild(vIcon);
      refrescarUI();
    }

    if (soportado) {
      window.addEventListener('keydown', (e) => { if (e.code === 'KeyC' && est.activo && !typing(e)) calibrar(); });
      if (navigator.mediaDevices.enumerateDevices) {                  // el botón solo aparece si hay cámara
        navigator.mediaDevices.enumerateDevices()
          .then((d) => { if (d.some((x) => x.kind === 'videoinput')) crearBoton(); })
          .catch(() => {});
      }
    }
    window.pasilloCabeza = { config: CABEZA, activar, desactivar: apagar, calibrar, mostrarUI };
    return { preparar, restaurar, suspender, reanudar };
  })();

  /* ---------- carga del modelo ---------- */
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const bar = cont.querySelector('.esc-bar i');
  loader.load(MODEL_URL, (gltf) => {
    const root = gltf.scene;
    const maxA = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const seen = new Set();
    root.traverse((o) => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (seen.has(m)) continue; seen.add(m);
        for (const k of ['map', 'normalMap', 'emissiveMap']) if (m[k]) m[k].anisotropy = maxA;
        if (/Piso/i.test(m.name)) m.envMapIntensity = 0.45;
      }
    });
    scene.add(root);
    root.updateMatrixWorld(true);
    const tmp = new THREE.Matrix4(), p = new THREE.Vector3();       // colisión simple con columnas
    root.traverse((o) => {
      if (!/Col/i.test(o.name || '')) return;
      if (o.isInstancedMesh) {
        for (let i = 0; i < o.count; i++) {
          o.getMatrixAt(i, tmp); tmp.premultiply(o.matrixWorld); p.setFromMatrixPosition(tmp);
          cols.push(new THREE.Vector2(p.x, p.z));
        }
      } else if (o.isMesh) { p.setFromMatrixPosition(o.matrixWorld); cols.push(new THREE.Vector2(p.x, p.z)); }
    });
    cont.classList.add('cargado');
    listo();
  }, (xhr) => {
    if (xhr.lengthComputable && bar) bar.style.width = (xhr.loaded / xhr.total * 100) + '%';
  }, (err) => {
    console.error('No se pudo cargar el modelo:', MODEL_URL, err);
    listo();
  });

  /* ---------- bucle ---------- */
  /* Pausa real cuando la escena no se ve (otra sección, pestaña oculta): se detiene el bucle de dibujado
     —sin GPU ni CPU— y se libera la webcam. Al volver todo se reanuda solo. */
  let last = performance.now(), visible = true, corriendo = false;
  const frame = (t) => {
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    const sprint = (keys.ShiftLeft || keys.ShiftRight) ? 2 : 1;
    let f = 0, s = 0;
    if (keys.KeyW || keys.ArrowUp) f += 1;
    if (keys.KeyS || keys.ArrowDown) f -= 1;
    if (keys.KeyD) s += 1;
    if (keys.KeyA) s -= 1;
    if (keys.ArrowLeft) yaw += 1.6 * dt;
    if (keys.ArrowRight) yaw -= 1.6 * dt;
    f += -joy.dy; s += joy.dx;
    if (f || s) move(f * 3.2 * sprint * dt, s * 3.2 * sprint * dt);
    shaftTime.value = t / 1000;
    carrusel.update(dt);
    if (cielo.espera > 0) cielo.espera -= dt;                     // delay antes de iniciar la animación del cielo
    else if (cielo.v !== cielo.objetivo) {                        // cielo → blanco / de vuelta a azul
      const paso = dt / Math.max(0.05, ESCENA_SCROLL.cieloBlancoDuracion);
      cielo.v = cielo.v < cielo.objetivo ? Math.min(cielo.objetivo, cielo.v + paso) : Math.max(cielo.objetivo, cielo.v - paso);
      cielo.dibujar(cielo.v * cielo.v * (3 - 2 * cielo.v));
    }
    if (camAnim.activo) {                                         // desplazamiento de cámara por scroll
      const k = Math.min(1, (performance.now() - camAnim.t0) / camAnim.dur), e = easeInOutExpo(k);
      camera.position.x = camAnim.x0 + (camAnim.x1 - camAnim.x0) * e;
      camera.position.z = camAnim.z0 + (camAnim.z1 - camAnim.z0) * e;
      if (k >= 1) { camAnim.activo = false; listoPendiente = true; }
    }
    if (listoPendiente && !camAnim.activo && cielo.v === cielo.objetivo) {   // cámara Y cielo terminaron → recién ahí se avisa al scroll
      listoPendiente = false;
      window.dispatchEvent(new CustomEvent('escena:camara-lista', { detail: { paso: pasoEscena } }));   // el scroll lo usa para pasar solo a la sección 2
    }
    camera.rotation.set(pitch, yaw, 0);
    cabeza.preparar(dt);                 // desplaza la cámara y ajusta el frustum según tu cabeza
    renderer.render(scene, camera);
    cabeza.restaurar();                  // la posición real (colisiones, movimiento) no se toca
  };
  function reanudarEscena() {
    if (corriendo) return;
    corriendo = true; last = performance.now();
    renderer.setAnimationLoop(frame);
    cabeza.reanudar();
  }
  function pausarEscena() {
    if (!corriendo) return;
    corriendo = false;
    renderer.setAnimationLoop(null);
    for (const k in keys) keys[k] = false;                        // evita teclas "pegadas" al volver
    cabeza.suspender();
  }
  const evaluarVisibilidad = () => (visible && !document.hidden ? reanudarEscena() : pausarEscena());
  // ojo: una sección pegada al borde del contenedor cuenta como "intersectando" con 0 px visibles → se exige ≥ 1 % de área
  new IntersectionObserver((es) => {
    const e = es[es.length - 1];
    visible = e.isIntersecting && e.intersectionRatio >= 0.01;
    evaluarVisibilidad();
  }, { threshold: [0, 0.01] }).observe(cont);
  document.addEventListener('visibilitychange', evaluarVisibilidad);
  reanudarEscena();
}

/* =========================================================
   Etiquetas ancladas a las intersecciones de la retícula (sección 3)
   Lee dónde están los 4 puntos de la retícula fija y coloca cada
   [data-esquina] junto a su intersección. Sigue a la retícula aunque
   se mueva o se anime, y se adapta a cualquier pantalla.
   data-esquina: "sup-izq" | "sup-der" | "inf-izq" | "inf-der"
   ========================================================= */
{
  const AJUSTE = {
    separacionX: 0.8,     // distancia a la derecha del punto (vw)
    separacionY: 0.5,     // distancia hacia abajo del punto (vw)
    seguirOpacidad: true, // aparecen/desaparecen junto con la retícula
  };

  const seccion = document.getElementById('section_tres');
  const svg = document.querySelector('.reticula-svg');
  const puntos = svg ? [...svg.querySelectorAll('.punto-guia')] : [];
  const capa = seccion ? seccion.querySelector('.etiquetas-reticula') : null;
  const etiquetas = capa ? [...capa.querySelectorAll('[data-esquina]')] : [];

  if (seccion && svg && capa && puntos.length >= 4 && etiquetas.length) {
    const esquinas = () => {
      const c = [];
      for (const p of puntos) {
        const r = p.getBoundingClientRect();
        if (r.width > 0) c.push({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
      }
      if (c.length < 4) return null;
      const xs = c.map((p) => p.x), ys = c.map((p) => p.y);
      const x0 = Math.min(...xs), x1 = Math.max(...xs);
      const y0 = Math.min(...ys), y1 = Math.max(...ys);
      if (x1 - x0 < 50 || y1 - y0 < 50) return null; // retícula aún sin colocar
      return {
        'sup-izq': { x: x0, y: y0 }, 'sup-der': { x: x1, y: y0 },
        'inf-izq': { x: x0, y: y1 }, 'inf-der': { x: x1, y: y1 },
      };
    };

    const actualizar = () => {
      const e = esquinas();
      const rs = capa.getBoundingClientRect(); // medir respecto a la propia capa, esté donde esté
      const dx = (innerWidth * AJUSTE.separacionX) / 100;
      const dy = (innerWidth * AJUSTE.separacionY) / 100;
      for (const el of etiquetas) {
        const p = e && e[el.dataset.esquina];
        if (!p) { el.style.display = 'none'; continue; }
        el.style.display = '';
        el.style.left = (p.x - rs.left + dx) + 'px'; // left/top (no transform) para no chocar con GSAP
        el.style.top = (p.y - rs.top + dy) + 'px';
      }
      if (AJUSTE.seguirOpacidad) capa.style.opacity = getComputedStyle(svg).opacity;
    };

    // solo trabaja mientras la sección 3 está en pantalla
    let raf = 0;
    const bucle = () => { actualizar(); raf = requestAnimationFrame(bucle); };
    new IntersectionObserver(([en]) => {
      if (en.isIntersecting) { if (!raf) bucle(); }
      else { cancelAnimationFrame(raf); raf = 0; }
    }).observe(seccion);

    actualizar();
  }
}
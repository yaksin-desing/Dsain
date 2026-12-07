import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { crearTextos } from './textosPortal.js';

/* =========================================================
   PORTALES PARA LAS CARAS DEL TUBO
   Equivalente en Three.js puro al <MeshPortalMaterial> de drei.

   Cómo funciona:
   1. Cada cara tiene su propia escena (THREE.Scene) cuyo contenido
      vive en el espacio local de la cara, "detrás" del plano.
   2. Esa escena se dibuja con la MISMA cámara principal en un
      render target compartido.
   3. El plano de la cara muestra ese render target muestreándolo
      en coordenadas de pantalla (gl_FragCoord). Así se ve como una
      ventana real, con paralaje al mover la cámara o el tubo.
   4. "blend" dibuja ese mismo render target a pantalla completa
      sobre el tubo, igual que el blend de MeshPortalMaterial, y la
      cámara vuela hasta quedar frente a la cara, mirando adentro.

   CLAVES QUE ACEPTA CADA ESCENA (config.escenas[i]):

     modelo      ruta del .glb
     ajuste      { ancho } escala automática al ancho dado, centra el
                 modelo y apoya su base en y = 0
     escala      escala fija (si no usas "ajuste")
     posicion    [x, y, z]  (z negativo = hacia adentro del portal).
                 Con "ajuste" es un desplazamiento sobre el centrado
     rotacion    [x, y, z] en radianes
     fov         fov de la cámara dentro de esta escena
     camara      { y, z, foco } o función (aspecto) => ({ y, z, foco })
     fondo       color de fondo (también lo que ve el vidrio detrás)
     luz         { ambiente, sol, color, solPos }  luces directas
     entorno     { intensidad }  intensidad de los reflejos del entorno
     emision     multiplicador del brillo propio de los materiales
     exposicion  brillo final de toda la escena (1 = normal)
     material    (material, malla) => {}  ajuste libre por material
     alCargar    ({ THREE, modelo, raiz, escena, renderer }) => {}
     crear       ({ THREE, raiz, escena, dibujar, renderer }) => {}
     textos      { titulo, numero, descripcion, pie, color, fuente, tamano }

   Para probar valores en vivo desde la consola:
     const e = tuboAbout.portales.config.escenas[0];
     e.exposicion = 0.8;
     tuboAbout.portales.aplicar(0);
   ========================================================= */

const ALTO_CARA = 2; // mismo valor que "alto" en ajustar() de tuboabout.js
const ALTO_REFERENCIA = 1.61803398875; // alto del Frame original en R3F
const K = ALTO_CARA / ALTO_REFERENCIA; // escala de contenido para conservar el encuadre original

const POR_DEFECTO = {
  calidad: 1, // multiplicador de resolución del render target (baja a 0.75 si va lento)
  msaa: 4, // antialiasing del render target
  fov: 75, // fov por defecto de la cámara dentro del portal (se puede cambiar por escena)
  evento: 'click', // 'click' o 'dblclick'
  cursor: true, // pointer al pasar sobre la cara centrada
  luces: true, // false = ninguna escena usa luces directas

  // Posición por defecto de la cámara dentro del portal, en unidades del Frame original
  camara: { y: 0.5, z: 0.25, foco: -2 },

  entrada: { duracion: 1.4, ease: 'power3.inOut' },
  salida: { duracion: 1.0, ease: 'power3.inOut' },

  // Rueda hacia atrás (arriba) estando dentro del portal vuelve al tubo
  salirConScroll: true,
  bloqueoScroll: 400, // ms que se ignora la rueda tras salir (inercia del trackpad)

  // Giro de la escena con el mouse (arrastrar) estando dentro del portal
  orbita: {
    habilitada: true,
    sensibilidad: 0.005, // radianes por píxel arrastrado
    suavizado: 0.12, // 0 a 1, más alto = más directo
    maxYaw: Math.PI, // giro horizontal máximo a cada lado
    minPolar: 0.15, // límite superior de la cámara (0 = justo arriba)
    maxPolar: Math.PI / 2 // límite inferior: no baja del horizonte, como el original
  },

  escenas: []
};

const _v3 = new THREE.Vector3();


/* =========================================================
   AJUSTE AUTOMÁTICO DEL MODELO
   Escala el modelo a un ancho dado, lo centra en X/Z y apoya
   su base en y = 0.
   ========================================================= */

function ajustarModelo(modelo, { ancho = 2.4 } = {}) {

  modelo.updateMatrixWorld(true);

  const tam = new THREE.Box3()
    .setFromObject(modelo)
    .getSize(new THREE.Vector3());

  if (!tam.x) return;

  modelo.scale.multiplyScalar(ancho / tam.x);
  modelo.updateMatrixWorld(true);

  const caja = new THREE.Box3().setFromObject(modelo);
  const centro = caja.getCenter(new THREE.Vector3());

  modelo.position.x -= centro.x;
  modelo.position.z -= centro.z;
  modelo.position.y -= caja.min.y;
}


export function crearPortales(opciones) {

  const {
    renderer,
    scene,
    camera,
    tubo,
    caras,
    cont,
    caraActual, // () => índice de la cara centrada
    puedeEntrar, // () => boolean
    dibujar, // () => redibuja el tubo
    alEntrar, // () => congela interacción y aplica transformaciones del tubo
    alSalir // () => reactiva interacción
  } = opciones;

  const gs = window.gsap;

  const C = {
    ...POR_DEFECTO,
    ...(opciones.config || {}),
    camara: { ...POR_DEFECTO.camara, ...((opciones.config || {}).camara || {}) },
    entrada: { ...POR_DEFECTO.entrada, ...((opciones.config || {}).entrada || {}) },
    salida: { ...POR_DEFECTO.salida, ...((opciones.config || {}).salida || {}) },
    orbita: { ...POR_DEFECTO.orbita, ...((opciones.config || {}).orbita || {}) }
  };

  const O = C.orbita;

  const textos = crearTextos({ caras, escenas: C.escenas, dibujar });


  /* =======================================================
     CARGADOR DE MODELOS
     Los .glb "-transformed" de gltfjsx suelen venir con
     compresión Draco y/o Meshopt, por eso se registran ambos.
     ======================================================= */

  const gltf = new GLTFLoader();

  const draco = new DRACOLoader();
  draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');

  gltf.setDRACOLoader(draco);
  gltf.setMeshoptDecoder(MeshoptDecoder);


  /* =======================================================
     ESCENA DE CADA PORTAL
     ======================================================= */

  const portales = caras.map((malla, i) => {

    const def = C.escenas[i] || {};

    const escena = new THREE.Scene();

    // "raiz" sigue a la cara: su matriz se copia de la cara en cada frame
    const raiz = new THREE.Group();
    raiz.matrixAutoUpdate = false;
    escena.add(raiz);

    // "contenido" es el equivalente al interior del <Frame> de R3F
    const contenido = new THREE.Group();
    raiz.add(contenido);

    // Luces directas de la escena; sus valores salen de def.luz (ver aplicar)
    const ambiente = new THREE.AmbientLight(0xffffff, 0);

    const sol = new THREE.DirectionalLight(0xffffff, 0);
    sol.position.set(2, 3, 2);

    raiz.add(ambiente, sol, sol.target);

    const portal = {
      escena,
      raiz,
      contenido,
      ambiente,
      sol,
      modelo: null,
      fondo: new THREE.Color('#ffffff'),
      exposicion: 1
    };

    if (def.modelo) {

      gltf.load(
        def.modelo,

        (g) => {

          const modelo = g.scene;

          if (def.ajuste) ajustarModelo(modelo, def.ajuste);
          else if (def.escala) modelo.scale.setScalar(def.escala);

          if (def.posicion) {

            // Con "ajuste", la posición es un desplazamiento sobre el modelo centrado
            if (def.ajuste) modelo.position.add(_v3.fromArray(def.posicion));
            else modelo.position.fromArray(def.posicion);
          }

          if (def.rotacion) modelo.rotation.set(...def.rotacion);

          contenido.add(modelo);

          portal.modelo = modelo;

          if (def.alCargar) {
            def.alCargar({ THREE, modelo, raiz: contenido, escena, renderer });
          }

          aplicar(i);
        },

        undefined,

        (error) => {
          console.warn(`Portal ${i + 1}: no se pudo cargar ${def.modelo}`, error);
        }
      );
    }

    // Escena personalizada: crear({ THREE, raiz, escena, dibujar, renderer })
    if (typeof def.crear === 'function') {
      def.crear({ THREE, raiz: contenido, escena, dibujar, renderer });
    }

    return portal;
  });


  /* =======================================================
     APLICAR CONFIGURACIÓN DE UNA ESCENA
     Luz, fondo, exposición, entorno y materiales.
     Se puede volver a llamar en vivo: tuboAbout.portales.aplicar(0)
     ======================================================= */

  function aplicar(i, redibujar = true) {

    const def = C.escenas[i] || {};
    const p = portales[i];

    if (!p) return;

    const L = {
      ambiente: 0,
      sol: 0,
      color: '#ffffff',
      solPos: [2, 3, 2],
      ...(def.luz || {})
    };

    const luces = C.luces !== false;

    p.ambiente.color.set(L.color);
    p.ambiente.intensity = luces ? L.ambiente : 0;

    p.sol.color.set(L.color);
    p.sol.intensity = luces ? L.sol : 0;
    p.sol.position.set(...L.solPos);

    p.fondo.set(def.fondo || '#ffffff');
    p.exposicion = def.exposicion ?? 1;

    const intEntorno = (def.entorno && def.entorno.intensidad) ?? 1;

    if ('environmentIntensity' in p.escena) {
      p.escena.environmentIntensity = intEntorno;
    }

    if (p.modelo) {

      p.modelo.traverse((o) => {

        if (!o.isMesh) return;

        const materiales = Array.isArray(o.material) ? o.material : [o.material];

        materiales.forEach((m) => {

          if (m.userData.emisionBase === undefined) {
            m.userData.emisionBase = m.emissiveIntensity ?? 1;
          }

          if ('emissiveIntensity' in m) {
            m.emissiveIntensity = m.userData.emisionBase * (def.emision ?? 1);
          }

          // Solo para los modelos que usan entorno; los demás conservan su valor
          if (def.entorno) m.envMapIntensity = intEntorno;

          // Ajuste libre por material
          if (def.material) def.material(m, o);
        });
      });
    }

    if (redibujar) dibujar();
  }

  // Sin redibujar: dibujar() todavía no puede usarse mientras se crean los portales
  caras.forEach((_, i) => aplicar(i, false));


  /* =======================================================
     RENDER TARGET COMPARTIDO + MATERIALES
     ======================================================= */

  const rt = new THREE.WebGLRenderTarget(2, 2, {
    samples: C.msaa,
    depthBuffer: true
  });

  const resolucion = new THREE.Vector2(1, 1);

  // Material de las caras: muestrea el render target en espacio de pantalla
  const materialCara = new THREE.ShaderMaterial({

    uniforms: {
      mapa: { value: rt.texture },
      resolucion: { value: resolucion },
      exposicion: { value: 1 }
    },

    vertexShader: /* glsl */`
      void main() {
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,

    fragmentShader: /* glsl */`
      uniform sampler2D mapa;
      uniform vec2 resolucion;
      uniform float exposicion;

      void main() {
        vec2 uv = gl_FragCoord.xy / resolucion;
        gl_FragColor = vec4(texture2D(mapa, uv).rgb * exposicion, 1.0);
        #include <colorspace_fragment>
      }
    `,

    side: THREE.DoubleSide,
    toneMapped: false
  });

  caras.forEach((malla) => {
    malla.material = materialCara;
  });

  // Superposición a pantalla completa: es el "blend" del portal
  const escenaSuperpuesta = new THREE.Scene();
  const camaraSuperpuesta = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const materialSuperpuesto = new THREE.ShaderMaterial({

    uniforms: {
      mapa: { value: rt.texture },
      resolucion: { value: resolucion },
      opacidad: { value: 0 },
      exposicion: { value: 1 }
    },

    vertexShader: /* glsl */`
      void main() {
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,

    fragmentShader: /* glsl */`
      uniform sampler2D mapa;
      uniform vec2 resolucion;
      uniform float opacidad;
      uniform float exposicion;

      void main() {
        vec2 uv = gl_FragCoord.xy / resolucion;
        gl_FragColor = vec4(texture2D(mapa, uv).rgb * exposicion, opacidad);
        #include <colorspace_fragment>
      }
    `,

    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false
  });

  const quad = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    materialSuperpuesto
  );

  quad.frustumCulled = false;
  escenaSuperpuesta.add(quad);


  /* =======================================================
     ESTADO DEL PORTAL Y CÁMARA
     ======================================================= */

  const estado = {
    activo: -1, // índice de la cara en la que se entró, -1 = fuera
    t: 0, // progreso del vuelo de cámara 0 → 1
    blend: 0, // 0 = solo el plano, 1 = el portal llena la pantalla
    saliendo: false // true mientras dura la animación de salida
  };

  // Giro de la cámara alrededor del foco del portal (yaw = horizontal, pitch = vertical)
  const orbita = { yaw: 0, pitch: 0, objYaw: 0, objPitch: 0 };

  let phi0 = Math.PI / 2; // ángulo polar de la cámara al entrar
  let rafOrbita = null;

  let arrastrando = false;
  let idPuntero = null;
  let ultimoX = 0;
  let ultimoY = 0;

  let bloqueoHasta = 0; // marca de tiempo hasta la que se ignora la rueda

  const base = {
    pos: new THREE.Vector3(),
    foco: new THREE.Vector3(0, 0, 0),
    fov: camera.fov
  };

  const destino = {
    pos: new THREE.Vector3(),
    foco: new THREE.Vector3()
  };

  let tl = null;

  const _foco = new THREE.Vector3();
  const _pos = new THREE.Vector3();
  const _normal = new THREE.Vector3();
  const _haciaCamara = new THREE.Vector3();
  const _escala = new THREE.Matrix4().makeScale(K, K, K);
  const _tam = new THREE.Vector2();
  const _colorPrevio = new THREE.Color();
  const _off = new THREE.Vector3();
  const _posOrb = new THREE.Vector3();
  const _esf = new THREE.Spherical();


  /* ---------- tamaño ---------- */

  // Llamar después de fijar camera.position / fov en ajustar() de tuboabout.js
  function ajustar() {

    renderer.getDrawingBufferSize(_tam);

    resolucion.copy(_tam);

    rt.setSize(
      Math.max(1, Math.floor(_tam.x * C.calidad)),
      Math.max(1, Math.floor(_tam.y * C.calidad))
    );

    base.pos.copy(camera.position);
    base.fov = camera.fov;

    if (estado.activo !== -1) calcularDestino(estado.activo);
  }


  /* ---------- destino de la cámara dentro del portal ---------- */

  function calcularDestino(i) {

    tubo.updateMatrixWorld(true);

    const malla = caras[i];
    const def = C.escenas[i] || {};

    // def.camara puede ser un objeto o una función (aspecto) => ({ y, z, foco })
    const extra = typeof def.camara === 'function'
      ? def.camara(camera.aspect)
      : (def.camara || {});

    const cam = { ...C.camara, ...extra };

    destino.pos.set(0, cam.y * K, cam.z * K);
    malla.localToWorld(destino.pos);

    destino.foco.set(0, 0, cam.foco * K);
    malla.localToWorld(destino.foco);

    // Ángulo polar de partida: sirve para limitar cuánto se puede subir o bajar al girar
    _off.copy(destino.pos).sub(destino.foco);
    phi0 = _esf.setFromVector3(_off).phi;
  }


  // Posición final de la cámara dentro del portal, con el giro del mouse aplicado
  function posicionDestino() {

    if (orbita.yaw === 0 && orbita.pitch === 0) return destino.pos;

    _off.copy(destino.pos).sub(destino.foco);

    _esf.setFromVector3(_off);

    _esf.theta += orbita.yaw;

    _esf.phi = THREE.MathUtils.clamp(
      _esf.phi + orbita.pitch,
      O.minPolar,
      O.maxPolar
    );

    _off.setFromSpherical(_esf);

    return _posOrb.copy(destino.foco).add(_off);
  }


  function actualizarCamara() {

    const t = estado.t;

    if (t > 0) {

      camera.position.lerpVectors(base.pos, posicionDestino(), t);

      _foco.lerpVectors(base.foco, destino.foco, t);
      camera.lookAt(_foco);

      // fov de la escena activa; si no define uno, usa el global
      const fovDentro = (C.escenas[estado.activo] || {}).fov ?? C.fov;

      camera.fov = THREE.MathUtils.lerp(base.fov, fovDentro, t);

    } else {

      camera.position.copy(base.pos);
      camera.quaternion.identity();
      camera.fov = base.fov;
    }

    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  }


  /* =======================================================
     DIBUJADO
     ======================================================= */

  function esFrontal(malla) {

    malla.getWorldPosition(_pos);

    _normal.set(0, 0, 1).transformDirection(malla.matrixWorld);

    _haciaCamara.copy(camera.position).sub(_pos);

    return _normal.dot(_haciaCamara) > 0;
  }


  function pintarPortal(i) {

    const p = portales[i];

    // La raíz del portal toma la posición y rotación de la cara
    p.raiz.matrix.copy(caras[i].matrixWorld).multiply(_escala);
    p.raiz.matrixWorldNeedsUpdate = true;

    renderer.getClearColor(_colorPrevio);
    const alfaPrevio = renderer.getClearAlpha();

    renderer.setRenderTarget(rt);
    renderer.setClearColor(p.fondo, 1);
    renderer.clear();

    renderer.render(p.escena, camera);

    renderer.setClearColor(_colorPrevio, alfaPrevio);
    renderer.setRenderTarget(null);
  }


  // Sustituye a renderer.render(scene, camera) en dibujar()
  function renderizar() {

    const autoClearPrevio = renderer.autoClear;

    renderer.autoClear = false;

    actualizarCamara();
    textos.actualizar(estado, tubo.scale.x);
    tubo.updateMatrixWorld(true);

    renderer.setRenderTarget(null);
    renderer.clear();

    // Con el portal totalmente abierto el tubo queda tapado: no se dibuja
    if (estado.blend < 1) {

      for (let i = 0; i < caras.length; i++) {

        if (!esFrontal(caras[i])) continue;

        pintarPortal(i);

        // Exposición propia de la escena de esta cara
        materialCara.uniforms.exposicion.value = portales[i].exposicion;

        // Se dibuja solo esta cara; el render target es compartido
        caras.forEach((m, j) => { m.visible = j === i; });

        renderer.render(scene, camera);
      }

      caras.forEach((m) => { m.visible = true; });
    }

    if (estado.blend > 0 && estado.activo !== -1) {

      pintarPortal(estado.activo);

      materialSuperpuesto.uniforms.opacidad.value = estado.blend;
      materialSuperpuesto.uniforms.exposicion.value = portales[estado.activo].exposicion;

      renderer.render(escenaSuperpuesta, camaraSuperpuesta);
    }

    renderer.autoClear = autoClearPrevio;
  }


  /* =======================================================
     ENTRAR / SALIR DEL PORTAL
     ======================================================= */

  function avisar(activo, cara) {

    window.dispatchEvent(
      new CustomEvent('tubo:portal', {
        detail: { activo, cara }
      })
    );
  }


  /* ---------- giro de la cámara con el mouse ---------- */

  function detenerOrbita() {

    if (rafOrbita !== null) {
      cancelAnimationFrame(rafOrbita);
      rafOrbita = null;
    }

    arrastrando = false;
    idPuntero = null;
  }


  function reiniciarOrbita() {

    detenerOrbita();

    orbita.yaw = 0;
    orbita.pitch = 0;
    orbita.objYaw = 0;
    orbita.objPitch = 0;
  }


  // Suaviza el giro hacia el objetivo mientras el mouse arrastra
  function animarOrbita() {

    if (rafOrbita !== null) return;

    const paso = () => {

      orbita.yaw += (orbita.objYaw - orbita.yaw) * O.suavizado;
      orbita.pitch += (orbita.objPitch - orbita.pitch) * O.suavizado;

      dibujar();

      const falta = (
        Math.abs(orbita.objYaw - orbita.yaw) > 0.0001 ||
        Math.abs(orbita.objPitch - orbita.pitch) > 0.0001
      );

      if (falta) {

        rafOrbita = requestAnimationFrame(paso);

      } else {

        orbita.yaw = orbita.objYaw;
        orbita.pitch = orbita.objPitch;

        rafOrbita = null;

        dibujar();
      }
    };

    rafOrbita = requestAnimationFrame(paso);
  }


  // Cursor y gestos táctiles mientras se está dentro del portal
  function modoDentro(activo) {

    const girar = activo && O.habilitada;

    sobre = false;

    document.documentElement.style.cursor = girar ? 'grab' : '';

    // En pantallas táctiles evita que el arrastre haga scroll en vez de girar
    document.documentElement.style.touchAction = girar ? 'none' : '';
    document.body.style.touchAction = girar ? 'none' : '';
  }


  function entrar(cara = caraActual()) {

    if (estado.activo !== -1) return;
    if (!puedeEntrar()) return;

    if (tl) tl.kill();

    estado.activo = cara;
    estado.saliendo = false;

    reiniciarOrbita();

    modoDentro(true);

    if (alEntrar) alEntrar();

    calcularDestino(cara);

    avisar(true, cara);

    const E = C.entrada;

    if (!gs) {

      estado.t = 1;
      estado.blend = 1;

      dibujar();

      return;
    }

    tl = gs.timeline();

    tl.to(estado, {
      t: 1,
      duration: E.duracion,
      ease: E.ease,
      onUpdate: dibujar
    }, 0);

    // El portal se expande en la segunda mitad del vuelo
    tl.to(estado, {
      blend: 1,
      duration: E.duracion * 0.5,
      ease: 'power2.in',
      onUpdate: dibujar
    }, E.duracion * 0.5);
  }


  function salir(rapido = false) {

    if (estado.activo === -1) return;

    // Una salida animada ya en curso no se reinicia (la rueda dispara muchos eventos seguidos)
    if (estado.saliendo && !rapido) return;

    if (tl) tl.kill();

    // El giro vuelve a su posición inicial junto con la cámara
    detenerOrbita();

    orbita.objYaw = 0;
    orbita.objPitch = 0;

    estado.saliendo = true;

    const cara = estado.activo;

    const fin = () => {

      estado.activo = -1;
      estado.t = 0;
      estado.blend = 0;
      estado.saliendo = false;

      orbita.yaw = 0;
      orbita.pitch = 0;

      modoDentro(false);

      // Ignora la inercia del trackpad para que no mueva la sección de la página
      if (!rapido) bloqueoHasta = performance.now() + C.bloqueoScroll;

      if (alSalir) alSalir();

      dibujar();
    };

    avisar(false, cara);

    const S = C.salida;

    if (rapido || !gs) {

      fin();

      return;
    }

    tl = gs.timeline({ onComplete: fin });

    tl.to(orbita, {
      yaw: 0,
      pitch: 0,
      duration: S.duracion * 0.6,
      ease: 'power2.out',
      onUpdate: dibujar
    }, 0);

    tl.to(estado, {
      blend: 0,
      duration: S.duracion * 0.6,
      ease: 'power2.out',
      onUpdate: dibujar
    }, 0);

    tl.to(estado, {
      t: 0,
      duration: S.duracion,
      ease: S.ease,
      onUpdate: dibujar
    }, 0);
  }


  /* =======================================================
     INTERACCIÓN: HOVER, CLIC, GIRO, SCROLL, TECLADO
     ======================================================= */

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  function golpeaCaraCentrada(e) {

    const rect = cont.getBoundingClientRect();

    if (!rect.width || !rect.height) return false;

    ndc.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );

    raycaster.setFromCamera(ndc, camera);

    return raycaster.intersectObject(caras[caraActual()], false).length > 0;
  }


  let sobre = false;

  function alMover(e) {

    // Arrastrando dentro del portal: gira la escena
    if (arrastrando) {

      alArrastrar(e);

      return;
    }

    if (estado.activo !== -1) return;

    if (!C.cursor) return;
    if (e.pointerType && e.pointerType !== 'mouse') return;

    const golpe = estado.activo === -1 && puedeEntrar() && golpeaCaraCentrada(e);

    if (golpe !== sobre) {

      sobre = golpe;

      document.documentElement.style.cursor = golpe ? 'pointer' : '';
    }
  }


  function alClic(e) {

    const objetivo = e.target;

    if (objetivo && objetivo.closest) {

      // Cualquier elemento con data-portal-salir cierra el portal
      if (objetivo.closest('[data-portal-salir]')) {

        salir();

        return;
      }

      // Enlaces, botones y elementos marcados no abren el portal
      if (objetivo.closest('a, button, input, textarea, select, [data-no-portal]')) return;
    }

    if (estado.activo !== -1 || !puedeEntrar()) return;

    if (golpeaCaraCentrada(e)) entrar(caraActual());
  }


  /* ---------- girar la escena arrastrando ---------- */

  function alBajar(e) {

    if (!O.habilitada) return;

    // Solo cuando ya se llegó dentro del portal y no se está saliendo
    if (estado.activo === -1 || estado.saliendo || estado.t < 1) return;

    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const objetivo = e.target;

    if (
      objetivo && objetivo.closest &&
      objetivo.closest('a, button, input, textarea, select, [data-no-portal], [data-portal-salir]')
    ) return;

    arrastrando = true;
    idPuntero = e.pointerId;

    ultimoX = e.clientX;
    ultimoY = e.clientY;

    document.documentElement.style.cursor = 'grabbing';
  }


  function alArrastrar(e) {

    if (e.pointerId !== idPuntero) return;

    const dx = e.clientX - ultimoX;
    const dy = e.clientY - ultimoY;

    ultimoX = e.clientX;
    ultimoY = e.clientY;

    // Arrastrar a la derecha gira la escena hacia la derecha; arrastrar hacia abajo sube la cámara
    orbita.objYaw = THREE.MathUtils.clamp(
      orbita.objYaw - dx * O.sensibilidad,
      -O.maxYaw,
      O.maxYaw
    );

    orbita.objPitch = THREE.MathUtils.clamp(
      orbita.objPitch - dy * O.sensibilidad,
      O.minPolar - phi0,
      O.maxPolar - phi0
    );

    animarOrbita();
  }


  function alSoltar(e) {

    if (!arrastrando || e.pointerId !== idPuntero) return;

    arrastrando = false;
    idPuntero = null;

    if (estado.activo !== -1 && !estado.saliendo) {
      document.documentElement.style.cursor = 'grab';
    }
  }


  /* ---------- scroll atrás = volver al tubo ---------- */

  function alRueda(e) {

    // Zoom del navegador (ctrl + rueda): no se toca
    if (e.ctrlKey) return;

    const dentroDelPortal = estado.activo !== -1;

    if (!dentroDelPortal && performance.now() >= bloqueoHasta) return;

    // Dentro del portal, o justo después de salir, la rueda no mueve la página
    e.preventDefault();
    e.stopPropagation();

    if (
      dentroDelPortal &&
      !estado.saliendo &&
      C.salirConScroll &&
      e.deltaY < -2
    ) {
      salir();
    }
  }


  function alTeclear(e) {

    if (estado.activo === -1) return;

    if (
      e.target && e.target.closest &&
      e.target.closest('input, textarea, select')
    ) return;

    // Escape, flecha arriba y RePág equivalen a scroll hacia atrás
    if (e.key === 'Escape' || e.key === 'ArrowUp' || e.key === 'PageUp') {

      e.preventDefault();
      e.stopPropagation();

      salir();

      return;
    }

    // Las teclas de avance no mueven la página mientras se está dentro
    if (['ArrowDown', 'PageDown', ' ', 'End'].includes(e.key)) {

      e.preventDefault();
      e.stopPropagation();
    }
  }


  window.addEventListener('pointermove', alMover, { passive: true });
  window.addEventListener('pointerdown', alBajar);
  window.addEventListener('pointerup', alSoltar);
  window.addEventListener('pointercancel', alSoltar);
  window.addEventListener(C.evento, alClic);

  // Fase de captura y no pasivo: así se adelanta al sistema de scroll de la página
  window.addEventListener('wheel', alRueda, { passive: false, capture: true });
  window.addEventListener('keydown', alTeclear, true);


  function destruir() {

    window.removeEventListener('pointermove', alMover);
    window.removeEventListener('pointerdown', alBajar);
    window.removeEventListener('pointerup', alSoltar);
    window.removeEventListener('pointercancel', alSoltar);
    window.removeEventListener(C.evento, alClic);
    window.removeEventListener('wheel', alRueda, { capture: true });
    window.removeEventListener('keydown', alTeclear, true);

    detenerOrbita();
    modoDentro(false);

    if (tl) tl.kill();

    rt.dispose();
    materialCara.dispose();
    materialSuperpuesto.dispose();
    quad.geometry.dispose();
    draco.dispose();
  }


  return {
    renderizar,
    ajustar,
    entrar,
    salir,
    aplicar,
    destruir,

    activo: () => estado.activo,

    estado,
    orbita,
    escenas: portales,
    config: C
  };
}
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { crearTextos } from './textosPortal.js';

/* =========================================================
   PORTALES PARA LAS CARAS DEL TUBO
   Equivalente en Three.js puro al <MeshPortalMaterial> de drei.

   1. Cada cara tiene su propia escena, "detrás" del plano.
   2. Se dibuja con la cámara principal en un render target compartido.
   3. La cara muestra ese render target en coordenadas de pantalla.
   4. "blend" lo dibuja a pantalla completa al entrar al portal.

   CLAVES DE CADA ESCENA (config.escenas[i]):
     modelo, ajuste, escala, posicion, rotacion, fov, camara, fondo,
     luz, entorno, emision, exposicion, material, alCargar, crear, textos

   Probar valores en vivo desde la consola:
     const e = tuboAbout.portales.config.escenas[0];
     e.exposicion = 0.8;
     tuboAbout.portales.aplicar(0);
   ========================================================= */

/* ---------- optimización: secciones donde se renderiza ---------- */

const RANGO = { desde: 3, hasta: 6 }; // índices 3 a 6 = secciones 4 a 7
const ESPERA_CONGELAR = 2000; // ms para que termine la animación de salida

const ALTO_CARA = 2; // mismo valor que "alto" en ajustar() de tuboabout.js
const ALTO_REFERENCIA = 1.61803398875; // alto del Frame original en R3F
const K = ALTO_CARA / ALTO_REFERENCIA;

const POR_DEFECTO = {
  calidad: 1, // resolución del render target (baja a 0.75 si va lento)
  msaa: 4,
  fov: 75,
  evento: 'click', // 'click' o 'dblclick'
  cursor: true,
  luces: true,

  camara: { y: 0.5, z: 0.25, foco: -2 },

  entrada: { duracion: 1.4, ease: 'power3.inOut' },
  salida: { duracion: 1.0, ease: 'power3.inOut' },

  salirConScroll: true,
  bloqueoScroll: 400, // ms que se ignora la rueda tras salir

  orbita: {
    habilitada: true,
    sensibilidad: 0.005,
    suavizado: 0.12,
    maxYaw: Math.PI,
    minPolar: 0.15,
    maxPolar: Math.PI / 2
  },
  colorReverso: '#0004ee', // color de la parte de atrás

  escenas: []
};

const _v3 = new THREE.Vector3();


/* Escala el modelo a un ancho dado, lo centra en X/Z y apoya su base en y = 0 */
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
    puedeEntrar: puedeEntrarTubo, // () => boolean
    dibujar, // () => redibuja el tubo
    alEntrar,
    alSalir
  } = opciones;

  const gs = window.gsap;

  /* ---------- estado del congelado ---------- */

  let enRango = false;
  let congelado = true; // la página arranca en la sección 1
  let pendiente = true; // permite un dibujo tras redimensionar
  let tCongelar = null;

  const puedeEntrar = () => enRango && puedeEntrarTubo();

  const config = opciones.config || {};

  const C = {
    ...POR_DEFECTO,
    ...config,
    camara: { ...POR_DEFECTO.camara, ...(config.camara || {}) },
    entrada: { ...POR_DEFECTO.entrada, ...(config.entrada || {}) },
    salida: { ...POR_DEFECTO.salida, ...(config.salida || {}) },
    orbita: { ...POR_DEFECTO.orbita, ...(config.orbita || {}) }
  };

  const O = C.orbita;

  const textos = crearTextos({ caras, escenas: C.escenas, dibujar });


  /* =======================================================
     CARGADOR DE MODELOS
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

    // "raiz" sigue a la cara
    const raiz = new THREE.Group();
    raiz.matrixAutoUpdate = false;
    escena.add(raiz);

    const contenido = new THREE.Group();
    raiz.add(contenido);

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

    if (typeof def.crear === 'function') {
      def.crear({ THREE, raiz: contenido, escena, dibujar, renderer });
    }

    return portal;
  });


  /* =======================================================
     APLICAR CONFIGURACIÓN DE UNA ESCENA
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

          if (def.entorno) m.envMapIntensity = intEntorno;

          if (def.material) def.material(m, o);
        });
      });
    }

    if (redibujar) dibujar();
  }

  caras.forEach((_, i) => aplicar(i, false));


  /* =======================================================
     RENDER TARGET COMPARTIDO + MATERIALES
     ======================================================= */

  const rt = new THREE.WebGLRenderTarget(2, 2, {
    samples: C.msaa,
    depthBuffer: true
  });

  const resolucion = new THREE.Vector2(1, 1);

// frente: muestra la escena del portal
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

    side: THREE.FrontSide,
    toneMapped: false
  });

  // reverso: color plano, sin textura
  const materialReverso = new THREE.MeshBasicMaterial({
    color: C.colorReverso || '#0004ee',
    side: THREE.BackSide,
    toneMapped: false
  });

    // cara que asoma de lado: color plano, sin dibujar su escena
  const materialPlano = new THREE.MeshBasicMaterial({
    color: C.colorReverso,
    side: THREE.FrontSide,
    toneMapped: false
  });

    // cara 4 expandiéndose: sin escena, solo color
  let vacio = false;

  // mayor que la inclinación máxima del mouse (12°)
  const MARGEN_REPOSO = THREE.MathUtils.degToRad(15);

  function enReposo() {
    const a = tubo.rotation.y + caraActual() * Math.PI / 2;
    return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < MARGEN_REPOSO;
  }

  caras.forEach((malla) => {
    malla.material = materialCara;
  });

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
    activo: -1,
    t: 0,
    blend: 0,
    saliendo: false
  };

  const orbita = { yaw: 0, pitch: 0, objYaw: 0, objPitch: 0 };

  let phi0 = Math.PI / 2;
  let rafOrbita = null;

  let arrastrando = false;
  let idPuntero = null;
  let ultimoX = 0;
  let ultimoY = 0;

  let bloqueoHasta = 0;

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
  const _giroReverso = new THREE.Matrix4().makeRotationY(Math.PI);
  const _tam = new THREE.Vector2();
  const _colorPrevio = new THREE.Color();
  const _off = new THREE.Vector3();
  const _posOrb = new THREE.Vector3();
  const _esf = new THREE.Spherical();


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


  function calcularDestino(i) {

    tubo.updateMatrixWorld(true);

    const malla = caras[i];
    const def = C.escenas[i] || {};

    const extra = typeof def.camara === 'function'
      ? def.camara(camera.aspect)
      : (def.camara || {});

    const cam = { ...C.camara, ...extra };

    destino.pos.set(0, cam.y * K, cam.z * K);
    malla.localToWorld(destino.pos);

    destino.foco.set(0, 0, cam.foco * K);
    malla.localToWorld(destino.foco);

    _off.copy(destino.pos).sub(destino.foco);
    phi0 = _esf.setFromVector3(_off).phi;
  }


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


  function pintarPortal(i, voltear = false) {

  const p = portales[i];

  p.raiz.matrix.copy(caras[i].matrixWorld);

  // gira la escena 180° para que quede "detrás" de la cara vista desde atrás
  if (voltear) p.raiz.matrix.multiply(_giroReverso);

  p.raiz.matrix.multiply(_escala);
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


  function renderizar() {

    // fuera del rango no se renderiza nada
    if (congelado && !pendiente) return;

    pendiente = false;

    const autoClearPrevio = renderer.autoClear;

    renderer.autoClear = false;

    actualizarCamara();
    textos.actualizar(estado, tubo.scale.x);
    tubo.updateMatrixWorld(true);

    renderer.setRenderTarget(null);
    renderer.clear();

    if (estado.blend < 1) {

      const principal = estado.activo !== -1 ? estado.activo : caraActual();
      const soloUna = estado.activo !== -1 || enReposo();

      for (let i = 0; i < caras.length; i++) {

        const detras = !esFrontal(caras[i]);

        if (detras && i === estado.activo) continue;

        if (detras) {

          caras[i].material = materialReverso;

        } else if ((soloUna && i !== principal) || (vacio && i === caraActual())) {

          caras[i].material = materialPlano;   // sin render de su escena

        } else {

          caras[i].material = materialCara;
          pintarPortal(i);
          materialCara.uniforms.exposicion.value = portales[i].exposicion;
        }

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


  let sobre = false;

  function modoDentro(activo) {

    const girar = activo && O.habilitada;

    sobre = false;

    document.documentElement.style.cursor = girar ? 'grab' : '';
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
    actualizarEtiqueta();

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

    tl.to(estado, {
      blend: 1,
      duration: E.duracion * 0.5,
      ease: 'power2.in',
      onUpdate: dibujar
    }, E.duracion * 0.5);
  }


  function salir(rapido = false) {

    if (estado.activo === -1) return;

    if (estado.saliendo && !rapido) return;

    if (tl) tl.kill();

    detenerOrbita();

    orbita.objYaw = 0;
    orbita.objPitch = 0;

    estado.saliendo = true;
    actualizarEtiqueta();

    const cara = estado.activo;

    const fin = () => {

      estado.activo = -1;
      estado.t = 0;
      estado.blend = 0;
      estado.saliendo = false;

      orbita.yaw = 0;
      orbita.pitch = 0;

      modoDentro(false);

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


  function alMover(e) {

    if (arrastrando) {

      alArrastrar(e);

      return;
    }

    if (estado.activo !== -1) return;

    if (!C.cursor) return;
    if (e.pointerType && e.pointerType !== 'mouse') return;

    const golpe = puedeEntrar() && golpeaCaraCentrada(e);

    if (golpe !== sobre) {

      sobre = golpe;

      document.documentElement.style.cursor = golpe ? 'pointer' : '';
    }
  }


  function alClic(e) {

    const objetivo = e.target;

    if (objetivo && objetivo.closest) {

      if (objetivo.closest('[data-portal-salir]')) {

        salir();

        return;
      }

      if (objetivo.closest('a, button, input, textarea, select, [data-no-portal]')) return;
    }

    if (estado.activo !== -1 || !puedeEntrar()) return;

    if (golpeaCaraCentrada(e)) entrar(caraActual());
  }


  function alBajar(e) {

    if (!O.habilitada) return;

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


  function alRueda(e) {

    if (e.ctrlKey) return;

    const dentroDelPortal = estado.activo !== -1;

    if (!dentroDelPortal && performance.now() >= bloqueoHasta) return;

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

    if (e.key === 'Escape' || e.key === 'ArrowUp' || e.key === 'PageUp') {

      e.preventDefault();
      e.stopPropagation();

      salir();

      return;
    }

    if (['ArrowDown', 'PageDown', ' ', 'End'].includes(e.key)) {

      e.preventDefault();
      e.stopPropagation();
    }
  }


  /* =======================================================
     CONGELAR FUERA DE LAS SECCIONES 4 A 7
     ======================================================= */

  function alCambiarSeccion(e) {

    const idx = e.detail && e.detail.seccion;

    enRango = idx >= RANGO.desde && idx <= RANGO.hasta;
    sobre = false;
    actualizarEtiqueta();

    clearTimeout(tCongelar);

    if (enRango) {
      congelado = false;
      return;
    }

    detenerOrbita();

    tCongelar = setTimeout(() => { congelado = true; }, ESPERA_CONGELAR);
  }


  window.addEventListener('secciones:cambio', alCambiarSeccion);
  window.addEventListener('pointermove', alMover, { passive: true });
  window.addEventListener('pointerdown', alBajar);
  window.addEventListener('pointerup', alSoltar);
  window.addEventListener('pointercancel', alSoltar);
  window.addEventListener(C.evento, alClic);
  window.addEventListener('wheel', alRueda, { passive: false, capture: true });
  window.addEventListener('keydown', alTeclear, true);

    /* =======================================================
     CÍRCULO CON TEXTO: "Entrar" sobre el portal, "Volver" dentro
     ======================================================= */

  const ETQ = {
    activa: true,
    tam: 110,                  // diámetro en px
    fondo: '#ffffff',
    color: '#0004ee',
    fuente: 12,                // px
    familia: 'Medium',
    excluir: 'a, button, nav, input, textarea, select, [data-no-portal]',
    textos: {
      entrar: { es: 'Entrar', en: 'Enter', fr: 'Entrer' },
      volver: { es: 'Volver', en: 'Back', fr: 'Retour' }
    },
    ...(config.etiqueta || {})
  };

  let etq = null;
  let etqEstado = null;        // null | 'entrar' | 'volver'
  let etqUI = false;           // el mouse está sobre menú, botones...
  let moverX = null;
  let moverY = null;

  const punto = { x: 0, y: 0, hay: false };
  const bajada = { x: 0, y: 0 };

  if (ETQ.activa && gs && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {

    const css = document.createElement('style');

    css.textContent =
      'html.cursor-etiqueta, html.cursor-etiqueta * { cursor: none !important; }' +
      'html.cursor-etiqueta .cursorp, html.cursor-etiqueta .cursor { opacity: 0 !important; }';

    document.head.appendChild(css);

    etq = document.createElement('div');
    etq.setAttribute('aria-hidden', 'true');

    etq.style.cssText =
      'position:fixed;top:0;left:0;z-index:10001;pointer-events:none;opacity:0;will-change:transform;' +
      `width:${ETQ.tam}px;height:${ETQ.tam}px;border-radius:50%;box-sizing:border-box;padding:12px;` +
      `background:${ETQ.fondo};color:${ETQ.color};display:flex;align-items:center;justify-content:center;` +
            `text-align:center;text-transform:uppercase;font-family:"${ETQ.familia}",sans-serif;font-weight:normal;font-size:${ETQ.fuente}px;line-height:1.3`;

    document.body.appendChild(etq);

    gs.set(etq, { xPercent: -50, yPercent: -50, scale: 0 });

    moverX = gs.quickTo(etq, 'x', { duration: 0.35, ease: 'power3' });
    moverY = gs.quickTo(etq, 'y', { duration: 0.35, ease: 'power3' });
  }

  function idiomaEtiqueta() {
    let l = 'es';
    try { l = localStorage.getItem('lang') || document.documentElement.lang || 'es'; } catch (e) { }
    return l.slice(0, 2).toLowerCase();
  }

  function queEtiqueta() {

    if (!punto.hay || etqUI) return null;

    if (estado.activo !== -1) return estado.saliendo ? null : 'volver';

    return (sobre && puedeEntrar()) ? 'entrar' : null;
  }

  function actualizarEtiqueta() {

    if (!etq) return;

    const q = queEtiqueta();

    if (q === etqEstado) return;

    const antes = etqEstado;

    etqEstado = q;

    const raiz = document.documentElement;

    if (q) {

      const t = ETQ.textos[q];

      etq.textContent = t[idiomaEtiqueta()] || t.es;

      if (!antes) gs.set(etq, { x: punto.x, y: punto.y });

      raiz.classList.add('cursor-etiqueta');

      if (antes) {
        // de "Entrar" a "Volver": pequeño latido
        gs.fromTo(etq, { scale: 0.8 }, { scale: 1, opacity: 1, duration: 0.35, ease: 'back.out(1.7)', overwrite: 'auto' });
      } else {
        gs.to(etq, { scale: 1, opacity: 1, duration: 0.35, ease: 'back.out(1.7)', overwrite: 'auto' });
      }

    } else {

      raiz.classList.remove('cursor-etiqueta');

      gs.to(etq, { scale: 0, opacity: 0, duration: 0.25, ease: 'power2.in', overwrite: 'auto' });
    }
  }

  function alMoverEtiqueta(e) {

    if (!etq) return;
    if (e.pointerType && e.pointerType !== 'mouse') return;

    punto.x = e.clientX;
    punto.y = e.clientY;
    punto.hay = true;

    etqUI = !!(e.target.closest && e.target.closest(ETQ.excluir));

    moverX(punto.x);
    moverY(punto.y);

    actualizarEtiqueta();
  }

  function alBajarEtiqueta(e) {
    bajada.x = e.clientX;
    bajada.y = e.clientY;
  }

  // clic sin arrastrar dentro del portal = volver
  function alClicVolver(e) {

    if (!etq || estado.activo === -1 || estado.saliendo || estado.t < 1) return;

    if (e.target.closest && e.target.closest(ETQ.excluir)) return;

    if (Math.hypot(e.clientX - bajada.x, e.clientY - bajada.y) > 6) return;   // fue un arrastre

    salir();
  }

  window.addEventListener('pointermove', alMoverEtiqueta, { passive: true });
  window.addEventListener('pointerdown', alBajarEtiqueta);
  window.addEventListener('click', alClicVolver);
  document.addEventListener('mouseleave', () => { punto.hay = false; actualizarEtiqueta(); });


  function destruir() {

    window.removeEventListener('secciones:cambio', alCambiarSeccion);
    window.removeEventListener('pointermove', alMover);
    window.removeEventListener('pointerdown', alBajar);
    window.removeEventListener('pointerup', alSoltar);
    window.removeEventListener('pointercancel', alSoltar);
    window.removeEventListener(C.evento, alClic);
    window.removeEventListener('wheel', alRueda, { capture: true });
    window.removeEventListener('keydown', alTeclear, true);
        window.removeEventListener('pointermove', alMoverEtiqueta);
    window.removeEventListener('pointerdown', alBajarEtiqueta);
    window.removeEventListener('click', alClicVolver);
    if (etq) etq.remove();
    document.documentElement.classList.remove('cursor-etiqueta');

    clearTimeout(tCongelar);
    detenerOrbita();
    modoDentro(false);

    if (tl) tl.kill();

    rt.dispose();
    materialCara.dispose();
    materialSuperpuesto.dispose();
    quad.geometry.dispose();
    draco.dispose();
    materialReverso.dispose();
  }


  return {
    renderizar,

    // tras redimensionar se permite un dibujo, aunque esté congelado
    ajustar() {
      ajustar();
      pendiente = true;
    },

    suspender: detenerOrbita, // lo usa tuboabout.js

        vaciar(v) {
      vacio = !!v;
      dibujar();
    },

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
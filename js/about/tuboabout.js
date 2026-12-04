
import * as THREE from 'three';

/* =========================================================
   TUBO DE 4 CARAS PLANAS
   Soporte para vídeos MP4, mouse y giroscopio.
   ========================================================= */

const A = window.ANIM;

if (!A) {
  throw new Error('tuboabout.js: falta window.ANIM. Carga animaciones.js antes de este módulo.');
}


/* =========================================================
   CONFIGURACIÓN DE VÍDEOS
   ========================================================= */

const VIDEOS_BASE = {
  habilitado: true,

  autoplay: true,
  muted: true,
  loop: true,
  playsInline: true,
  preload: 'auto',
  playbackRate: 1,

  reproducirSoloCaraActiva: false,

  porCara: [
    { habilitado: true, mp4: '../../src/img/prue.mp4' },
    { habilitado: true, mp4: '../../src/img/prue.mp4' },
    { habilitado: true, mp4: '../../src/img/prue.mp4' },
    { habilitado: true, mp4: '../../src/img/prue.mp4' }
  ]
};

const CONFIG_VIDEOS = A.tubo.videos || {};


/* =========================================================
   CONFIGURACIÓN GENERAL
   ========================================================= */

const TUBO = {
  contenedor: '.escena-tubo',
  caja: '[data-marco]',

  color: '#0004ee',
  imagenes: ['', '', '', ''],

  videos: {
    ...VIDEOS_BASE,
    ...CONFIG_VIDEOS,
    porCara: CONFIG_VIDEOS.porCara || VIDEOS_BASE.porCara
  },

  fov: 30,
  hueco: 0.18,
  radioEsquina: 0.020,

  giroInicial: 0,

  /* ---------- interacción mouse / giroscopio ---------- */

  interaccion: {
    habilitada: true,

    maxMouse: 12,
    maxGiroscopio: 9,

    sensibilidad: 0.45,
    suavizado: 0.12
  },

  duracionGiro: A.tubo.giro.duracion,
  easeGiro: A.tubo.giro.ease,
  entrada: A.tubo.entrada,
  salida: A.tubo.salida,

  pausa: A.tubo.pausa || {
    duracion: 0.4,
    ease: 'power2.inOut'
  },

  reanudar: A.tubo.reanudar || {
    duracion: 0.4,
    ease: 'power2.out'
  },

  fondo: A.tubo.fondo || {
    expandir: {
      duracion: 1.2,
      ease: 'power3.inOut'
    },
    contraer: {
      duracion: 0.9,
      ease: 'power3.inOut'
    },
    margen: 1.02
  }
};


const cont = document.querySelector(TUBO.contenedor);

if (cont) iniciar(cont);

const cintaEl = document.querySelector('[data-cinta]');

if (cintaEl) iniciarCinta(cintaEl);


/* =========================================================
   INICIO DEL TUBO
   ========================================================= */

function iniciar(cont) {

  const secs = [
    ...document.querySelectorAll('.contenedorproyectos > section')
  ];

  const seccion = cont.closest('section');

  const caja = seccion
    ? seccion.querySelector(TUBO.caja)
    : null;

  const mapa = new Map();

  secs.forEach((s, i) => {
    if (s.hasAttribute('data-tubo-cara')) {
      mapa.set(
        i,
        parseInt(s.getAttribute('data-tubo-cara'), 10) || 0
      );
    }
  });

  const ultimoTubo = mapa.size
    ? Math.max(...mapa.keys())
    : -1;

  const expandir = new Set();

  secs.forEach((s, i) => {
    if (s.hasAttribute('data-tubo-expandir')) {
      expandir.add(i);
    }
  });

  const canvas = cont.querySelector('canvas') ||
    cont.appendChild(document.createElement('canvas'));

  const gs = window.gsap;
  const rad = THREE.MathUtils.degToRad;


  /* =======================================================
     RENDERER / ESCENA / CÁMARA
     ======================================================= */

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true
  });

  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  renderer.setPixelRatio(
    Math.min(window.devicePixelRatio || 1, 2)
  );

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(
    TUBO.fov,
    1,
    0.1,
    100
  );

  const tubo = new THREE.Group();

  scene.add(tubo);


  /* =======================================================
     ESTADO GENERAL
     ======================================================= */

  const estado = {
    giro: rad(TUBO.giroInicial),
    extra: 0,
    escala: 1,
    expansion: 0
  };


  /* =======================================================
     INTERACCIÓN MOUSE / GIROSCOPIO
     SOLO EJES X E Y
     ======================================================= */

  const inclinacion = {
    x: 0,
    y: 0,

    objetivoX: 0,
    objetivoY: 0
  };

  let giroscopioActivo = false;
  let solicitandoGiroscopio = false;

  let rafInteraccion = null;

  const maxMouse = rad(TUBO.interaccion.maxMouse);
  const maxGyro = rad(TUBO.interaccion.maxGiroscopio);

  const sensibilidadGyro = TUBO.interaccion.sensibilidad;


  /* ---------- limitar valores ---------- */

  function limitar(valor, minimo, maximo) {
    return Math.max(
      minimo,
      Math.min(maximo, valor)
    );
  }


  /* ---------- animación suave de inclinación ---------- */

  function animarInclinacion() {

    if (rafInteraccion !== null) return;

    const actualizar = () => {

      const suavizado = TUBO.interaccion.suavizado;

      inclinacion.x += (
        inclinacion.objetivoX - inclinacion.x
      ) * suavizado;

      inclinacion.y += (
        inclinacion.objetivoY - inclinacion.y
      ) * suavizado;

      dibujar();

      const diferenciaX = Math.abs(
        inclinacion.objetivoX - inclinacion.x
      );

      const diferenciaY = Math.abs(
        inclinacion.objetivoY - inclinacion.y
      );

      if (
        diferenciaX > 0.0001 ||
        diferenciaY > 0.0001
      ) {

        rafInteraccion = requestAnimationFrame(actualizar);

      } else {

        inclinacion.x = inclinacion.objetivoX;
        inclinacion.y = inclinacion.objetivoY;

        rafInteraccion = null;

        dibujar();
      }
    };

    rafInteraccion = requestAnimationFrame(actualizar);
  }


  /* ---------- movimiento del mouse ---------- */

  function moverMouse(e) {

    if (!TUBO.interaccion.habilitada) return;

    if (e.pointerType && e.pointerType !== 'mouse') return;

    if (giroscopioActivo) return;

    const rect = cont.getBoundingClientRect();

    if (!rect.width || !rect.height) return;

    const x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const y = ((e.clientY - rect.top) / rect.height) * 2 - 1;

    const dentroDelArea = (
      e.clientX >= rect.left &&
      e.clientX <= rect.right &&
      e.clientY >= rect.top &&
      e.clientY <= rect.bottom
    );

    if (!dentroDelArea) {

      inclinacion.objetivoX = 0;
      inclinacion.objetivoY = 0;

    } else {

      // Movimiento horizontal del mouse = rotación Y.
      inclinacion.objetivoY =
        -limitar(x, -1, 1) * maxMouse;

      // Movimiento vertical del mouse = inclinación X.
      inclinacion.objetivoX =
        limitar(y, -1, 1) * maxMouse;
    }

    animarInclinacion();
  }


  /* ---------- salida del mouse ---------- */

  function salirMouse() {

    if (giroscopioActivo) return;

    inclinacion.objetivoX = 0;
    inclinacion.objetivoY = 0;

    animarInclinacion();
  }


  /* ---------- recibir datos del giroscopio ---------- */

  function recibirGiroscopio(e) {

    if (!TUBO.interaccion.habilitada) return;
    if (!giroscopioActivo) return;

    const beta = e.beta || 0;
    const gamma = e.gamma || 0;

    const x = limitar(
      beta * sensibilidadGyro / 45,
      -1,
      1
    );

    const y = limitar(
      gamma * sensibilidadGyro / 45,
      -1,
      1
    );

    inclinacion.objetivoX = maxGyro * x;
    inclinacion.objetivoY = -maxGyro * y;

    animarInclinacion();
  }


  /* ---------- activar giroscopio ---------- */

  async function activarGiroscopio() {

    if (!TUBO.interaccion.habilitada) return false;

    if (giroscopioActivo) return true;
    if (solicitandoGiroscopio) return false;

    solicitandoGiroscopio = true;

    try {

      if (typeof DeviceOrientationEvent === 'undefined') {
        return false;
      }

      if (
        typeof DeviceOrientationEvent.requestPermission === 'function'
      ) {

        const permiso =
          await DeviceOrientationEvent.requestPermission();

        if (permiso !== 'granted') {
          return false;
        }
      }

      window.addEventListener(
        'deviceorientation',
        recibirGiroscopio
      );

      giroscopioActivo = true;

      return true;

    } catch (error) {

      console.warn(
        'Tubo: no se pudo activar el giroscopio.',
        error
      );

      return false;

    } finally {

      solicitandoGiroscopio = false;
    }
  }


  /* ---------- desactivar giroscopio ---------- */

  function desactivarGiroscopio() {

    window.removeEventListener(
      'deviceorientation',
      recibirGiroscopio
    );

    giroscopioActivo = false;

    inclinacion.objetivoX = 0;
    inclinacion.objetivoY = 0;

    animarInclinacion();
  }


  /* ---------- eventos de interacción ---------- */

  if (TUBO.interaccion.habilitada) {

    window.addEventListener(
      'pointermove',
      moverMouse,
      { passive: true }
    );

    window.addEventListener(
      'blur',
      salirMouse
    );

    cont.addEventListener('pointerdown', (e) => {

      if (
        e.pointerType === 'touch' &&
        !giroscopioActivo
      ) {
        activarGiroscopio();
      }
    });
  }


  /* =======================================================
     CARAS Y MATERIALES
     ======================================================= */

  const loader = new THREE.TextureLoader();

  const mats = [];
  const caras = [];

  const videosCaras = [];

  let rafVideo = null;

  let caraActual = 0;
  let dentro = false;
  let pausado = false;


  /* ---------- recorte cover ---------- */

  function recortar(texture, ratio) {

    if (!texture || !texture.image) return;

    const img = texture.image;

    const ancho =
      img.videoWidth ||
      img.naturalWidth ||
      img.width;

    const alto =
      img.videoHeight ||
      img.naturalHeight ||
      img.height;

    if (!ancho || !alto) return;

    const ia = ancho / alto;

    texture.repeat.set(1, 1);
    texture.offset.set(0, 0);

    if (ia > ratio) {

      texture.repeat.x = ratio / ia;
      texture.offset.x = (1 - texture.repeat.x) / 2;

    } else {

      texture.repeat.y = ia / ratio;
      texture.offset.y = (1 - texture.repeat.y) / 2;
    }

    texture.needsUpdate = true;
  }


  /* ---------- renderizado de vídeos ---------- */

  function detenerRenderVideos() {

    if (rafVideo !== null) {
      cancelAnimationFrame(rafVideo);
      rafVideo = null;
    }
  }


  function animarVideos() {

    detenerRenderVideos();

    const actualizar = () => {

      const hayVideoReproduciendo = videosCaras.some(
        ({ video }) =>
          video && !video.paused && !video.ended
      );

      if (!hayVideoReproduciendo) {

        rafVideo = null;

        dibujar();

        return;
      }

      dibujar();

      rafVideo = requestAnimationFrame(actualizar);
    };

    rafVideo = requestAnimationFrame(actualizar);
  }


  /* ---------- reproducción de vídeos ---------- */

  function reproducirVideos(cara = caraActual) {

    if (!TUBO.videos.habilitado) return;
    if (pausado || !dentro) return;

    const soloActiva =
      TUBO.videos.reproducirSoloCaraActiva;

    videosCaras.forEach(({ video, habilitado }, i) => {

      if (!video || !habilitado) return;

      const debeReproducir =
        !soloActiva || i === cara;

      if (debeReproducir) {

        if (video.paused) {

          const promesa = video.play();

          if (
            promesa &&
            typeof promesa.catch === 'function'
          ) {

            promesa.catch((error) => {

              console.warn(
                `Tubo: no se pudo reproducir el vídeo de la cara ${i + 1}.`,
                error
              );
            });
          }
        }

      } else {

        video.pause();
      }
    });

    animarVideos();
  }


  /* ---------- pausa de vídeos ---------- */

  function pausarVideos() {

    videosCaras.forEach(({ video }) => {

      if (video && !video.paused) {
        video.pause();
      }
    });

    detenerRenderVideos();

    dibujar();
  }


  /* ---------- creación de vídeo por cara ---------- */

  function crearVideoCara(indice, material) {

    const config = TUBO.videos.porCara[indice];

    if (
      !TUBO.videos.habilitado ||
      !config ||
      !config.habilitado ||
      !config.mp4
    ) {

      videosCaras[indice] = {
        video: null,
        texture: null,
        habilitado: false
      };

      return;
    }

    const video = document.createElement('video');

    video.src = config.mp4;
    video.crossOrigin = 'anonymous';

    video.muted = TUBO.videos.muted;
    video.loop = TUBO.videos.loop;
    video.autoplay = false;

    video.playsInline = TUBO.videos.playsInline;
    video.preload = TUBO.videos.preload;

    video.playbackRate = TUBO.videos.playbackRate;

    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');

    const texture = new THREE.VideoTexture(video);

    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;

    material.map = texture;
    material.color.set(0xffffff);
    material.needsUpdate = true;

    material.userData.video = video;
    material.userData.videoTexture = texture;

    videosCaras[indice] = {
      video,
      texture,
      habilitado: true
    };

    video.addEventListener('loadedmetadata', () => {
      dibujar();
    });

    video.addEventListener('loadeddata', dibujar);
    video.addEventListener('canplay', dibujar);

    video.load();
  }


  /* ---------- creación de las cuatro caras ---------- */

  for (let i = 0; i < 4; i++) {

    const mat = new THREE.MeshBasicMaterial({
      color: TUBO.color,
      side: THREE.DoubleSide,
      toneMapped: false
    });

    const malla = new THREE.Mesh(
      new THREE.BufferGeometry(),
      mat
    );

    tubo.add(malla);

    mats.push(mat);
    caras.push(malla);

    const configVideo = TUBO.videos.porCara[i];

    const tieneVideo = (
      TUBO.videos.habilitado &&
      configVideo &&
      configVideo.habilitado &&
      configVideo.mp4
    );

    if (!tieneVideo) {

      const url = TUBO.imagenes[i] &&
        String(TUBO.imagenes[i]).trim();

      if (url) {

        loader.load(url, (texture) => {

          texture.colorSpace = THREE.SRGBColorSpace;

          texture.anisotropy = Math.min(
            8,
            renderer.capabilities.getMaxAnisotropy()
          );

          mat.map = texture;
          mat.color.set(0xffffff);

          mat.userData.tex = texture;
          mat.needsUpdate = true;

          ajustar();

        }, undefined, () => {

          console.warn(
            'Tubo: no se pudo cargar la imagen',
            i + 1,
            url
          );
        });
      }
    }

    crearVideoCara(i, mat);
  }


  /* =======================================================
     GEOMETRÍA DE LAS CARAS
     ======================================================= */

  function geoRedondeada(w, h, r) {

    const s = new THREE.Shape();

    const x = -w / 2;
    const y = -h / 2;

    s.moveTo(x + r, y);

    s.lineTo(x + w - r, y);

    s.quadraticCurveTo(
      x + w,
      y,
      x + w,
      y + r
    );

    s.lineTo(x + w, y + h - r);

    s.quadraticCurveTo(
      x + w,
      y + h,
      x + w - r,
      y + h
    );

    s.lineTo(x + r, y + h);

    s.quadraticCurveTo(
      x,
      y + h,
      x,
      y + h - r
    );

    s.lineTo(x, y + r);

    s.quadraticCurveTo(
      x,
      y,
      x + r,
      y
    );

    const g = new THREE.ShapeGeometry(s, 8);

    const p = g.attributes.position;
    const uv = g.attributes.uv;

    for (let i = 0; i < p.count; i++) {

      uv.setXY(
        i,
        (p.getX(i) - x) / w,
        (p.getY(i) - y) / h
      );
    }

    return g;
  }


  /* =======================================================
     TAMAÑO Y POSICIÓN
     ======================================================= */

  let geo = null;
  let escalaFondo = 1;

  function ajustar() {

    const W = Math.max(1, cont.clientWidth);
    const H = Math.max(1, cont.clientHeight);

    const bw = caja
      ? caja.offsetWidth
      : W * 0.2;

    const bh = caja
      ? Math.max(1, caja.offsetHeight)
      : H * 0.6;

    renderer.setSize(W, H, false);

    const alto = 2;
    const ancho = alto * bw / bh;

    const ratioCara = ancho / alto;

    const R = ancho * (0.5 + TUBO.hueco);

    const D = alto * H / (
      2 * bh * Math.tan(rad(TUBO.fov / 2))
    );

    camera.fov = TUBO.fov;
    camera.aspect = W / H;

    camera.position.set(0, 0, R + D);

    camera.updateProjectionMatrix();

    const k = Math.max(
      W / bw,
      H / bh
    ) * TUBO.fondo.margen;

    escalaFondo = Math.max(
      1,
      k * (R + D) / (D + k * R)
    );

    const nueva = geoRedondeada(
      ancho,
      alto,
      ancho * TUBO.radioEsquina
    );

    caras.forEach((malla, i) => {

      const a = i * Math.PI / 2;

      malla.geometry = nueva;

      malla.position.set(
        Math.sin(a) * R,
        0,
        Math.cos(a) * R
      );

      malla.rotation.y = a;
    });

    if (geo) geo.dispose();

    geo = nueva;

    mats.forEach((material) => {

      if (material.map) {
        recortar(material.map, ratioCara);
      }
    });

    dibujar();
  }


  /* =======================================================
     DIBUJADO
     ======================================================= */

  function dibujar() {

    // X = inclinación vertical interactiva.
    // Y = giro automático + interacción horizontal.
    // Z = bloqueado en cero.

    tubo.rotation.set(
      inclinacion.x,
      estado.giro + estado.extra + inclinacion.y,
      0
    );

    tubo.scale.setScalar(
      estado.escala *
      (1 + (escalaFondo - 1) * estado.expansion)
    );

    renderer.render(scene, camera);
  }


  /* =======================================================
     APARICIÓN, GIRO, PAUSA Y DESAPARICIÓN
     ======================================================= */

  let entrando = false;

  let tlVida = null;
  let twGiro = null;
  let cancelarEspera = null;


  function aviso(cara) {

    window.dispatchEvent(
      new CustomEvent('tubo:listo', {
        detail: { cara }
      })
    );
  }


  function opacidad(v) {
    cont.style.opacity = String(v);
  }


  /* ---------- espera del marco ---------- */

  function esperarMarco(cb) {

    if (cancelarEspera) cancelarEspera();

    let t = null;

    const limpiar = () => {

      clearTimeout(t);

      window.removeEventListener(
        'reticula:marco-listo',
        disparar
      );

      cancelarEspera = null;
    };

    const disparar = () => {

      limpiar();

      cb();
    };

    t = setTimeout(
      disparar,
      TUBO.entrada.respaldo * 1000
    );

    window.addEventListener(
      'reticula:marco-listo',
      disparar
    );

    cancelarEspera = limpiar;
  }


  /* ---------- entrada y giro ---------- */

  function entrar(cara) {

    if (pausado) {

      reanudar(cara);

      return;
    }

    const E = TUBO.entrada;

    const destino = -cara * Math.PI / 2;

    const previaCara = caraActual;

    caraActual = cara;

    if (!dentro) {

      dentro = true;
      entrando = true;

      if (tlVida) tlVida.kill();
      if (twGiro) twGiro.kill();

      if (cancelarEspera) cancelarEspera();

      estado.giro = destino;
      estado.extra = rad(E.giro);
      estado.escala = E.escala;

      opacidad(0);

      dibujar();

      const fin = () => {

        entrando = false;

        reproducirVideos(caraActual);

        aviso(caraActual);
      };

      if (!gs) {

        opacidad(1);

        estado.extra = 0;
        estado.escala = 1;

        dibujar();

        fin();

        return;
      }

      tlVida = gs.timeline({
        paused: true,
        onComplete: fin
      });

      tlVida
        .to(cont, {
          opacity: 1,
          duration: E.duracion,
          ease: E.ease
        }, 0)

        .to(estado, {
          extra: 0,
          escala: 1,
          duration: E.duracion,
          ease: E.ease,
          onUpdate: dibujar
        }, 0);

      esperarMarco(() => tlVida.play());

      return;
    }

    if (cara === previaCara) {

      reproducirVideos(caraActual);

      return;
    }

    if (twGiro) twGiro.kill();

    window.dispatchEvent(
      new CustomEvent('tubo:cara', {
        detail: { cara }
      })
    );

    reproducirVideos(cara);

    const fin = () => {

      if (!entrando) {
        aviso(caraActual);
      }
    };

    if (!gs) {

      estado.giro = destino;

      dibujar();

      fin();

      return;
    }

    twGiro = gs.to(estado, {

      giro: destino,

      duration: TUBO.duracionGiro,
      ease: TUBO.easeGiro,

      onUpdate: dibujar,
      onComplete: fin
    });
  }


  /* =======================================================
     EXPANSIÓN DE FONDO
     ======================================================= */

  let twFondo = null;
  let destinoFondo = 0;

  function fondo(activo) {

    const destino = activo ? 1 : 0;

    if (destinoFondo === destino) return;

    destinoFondo = destino;

    if (twFondo) twFondo.kill();

    const F = activo
      ? TUBO.fondo.expandir
      : TUBO.fondo.contraer;

    if (!gs) {

      estado.expansion = destino;

      dibujar();

      window.dispatchEvent(
        new CustomEvent('tubo:fondo', {
          detail: { activo }
        })
      );

      return;
    }

    twFondo = gs.to(estado, {

      expansion: destino,

      duration: F.duracion,
      ease: F.ease,

      onUpdate: dibujar,

      onComplete: () => {

        window.dispatchEvent(
          new CustomEvent('tubo:fondo', {
            detail: { activo }
          })
        );
      }
    });
  }


  /* =======================================================
     PAUSA POR FOOTER
     ======================================================= */

  function pausar() {

    if (!dentro || pausado) return;

    if (entrando) {

      salir();

      return;
    }

    pausado = true;

    pausarVideos();

    if (cancelarEspera) cancelarEspera();
    if (tlVida) tlVida.kill();

    const P = TUBO.pausa;

    if (!gs) {

      opacidad(0);

      return;
    }

    tlVida = gs.to(cont, {

      opacity: 0,

      duration: P.duracion,
      ease: P.ease
    });
  }


  /* =======================================================
     REANUDAR DESDE FOOTER
     ======================================================= */

  function reanudar(cara) {

    pausado = false;

    if (tlVida) tlVida.kill();

    if (cara !== caraActual) {

      if (twGiro) twGiro.kill();

      caraActual = cara;

      estado.giro = -cara * Math.PI / 2;
    }

    dibujar();

    reproducirVideos(caraActual);

    const R = TUBO.reanudar;

    if (!gs) {

      opacidad(1);

      return;
    }

    tlVida = gs.to(cont, {

      opacity: 1,

      duration: R.duracion,
      ease: R.ease
    });
  }


  /* =======================================================
     SALIDA Y REINICIO
     ======================================================= */

  function salir() {

    if (!dentro) return;

    dentro = false;
    entrando = false;
    pausado = false;

    pausarVideos();

    if (cancelarEspera) cancelarEspera();
    if (tlVida) tlVida.kill();
    if (twGiro) twGiro.kill();
    if (twFondo) twFondo.kill();

    estado.expansion = 0;
    destinoFondo = 0;

    const S = TUBO.salida;

    if (!gs) {

      opacidad(0);

      return;
    }

    tlVida = gs.timeline();

    tlVida
      .to(cont, {

        opacity: 0,

        duration: S.duracion,
        ease: S.ease

      }, 0)

      .to(estado, {

        extra: rad(S.giro),
        escala: S.escala,

        duration: S.duracion,
        ease: S.ease,

        onUpdate: dibujar

      }, 0);
  }


  /* =======================================================
     EVENTO DE CAMBIO DE SECCIONES
     ======================================================= */

  window.addEventListener('secciones:cambio', (e) => {

    const idx = e.detail && e.detail.seccion;

    if (mapa.has(idx)) {

      entrar(mapa.get(idx));

      fondo(expandir.has(idx));

    } else if (dentro && idx > ultimoTubo) {

      pausar();

    } else {

      salir();
    }
  });


  /* =======================================================
     RESIZE
     ======================================================= */

  const ro = new ResizeObserver(ajustar);

  ro.observe(cont);

  if (caja) ro.observe(caja);

  opacidad(0);

  ajustar();


  /* =======================================================
     API PÚBLICA
     ======================================================= */

  window.tuboAbout = {

    config: TUBO,

    ajustar,
    irACara: entrar,
    salir,
    pausar,
    reanudar,
    fondo,

    reproducirVideos,
    pausarVideos,

    activarGiroscopio,
    desactivarGiroscopio,

    escena: scene,
    camara: camera,
    tubo,

    videos: videosCaras
  };
}


/* =========================================================
   CINTA INFINITA
   ========================================================= */

function iniciarCinta(cinta) {

  const C = A.cinta;
  const gs = window.gsap;

  const secs = [
    ...document.querySelectorAll('.contenedorproyectos > section')
  ];

  const enTubo = new Set();

  secs.forEach((s, i) => {

    if (s.hasAttribute('data-tubo-cara')) {
      enTubo.add(i);
    }
  });

  const ultimoTubo = enTubo.size
    ? Math.max(...enTubo)
    : -1;

  const expandir = new Set();

  secs.forEach((s, i) => {

    if (s.hasAttribute('data-tubo-expandir')) {
      expandir.add(i);
    }
  });

  const pista = cinta.querySelector('.cinta-pista');

  const grupo = pista
    ? pista.querySelector('.cinta-grupo')
    : null;

  if (!pista || !grupo) {

    console.warn(
      'Cinta infinita: faltan .cinta-pista / .cinta-grupo'
    );

    return;
  }


  /* ---------- configuración ---------- */

  const num = (v, d) =>

    Number.isFinite(parseFloat(v))
      ? parseFloat(v)
      : d;

  const velocidad = num(
    cinta.dataset.velocidad,
    C.velocidad
  );

  const retraso = num(
    cinta.dataset.delay,
    C.apertura.delay
  );

  const duracion = num(
    cinta.dataset.duracion,
    C.apertura.duracion
  );

  const visiblesEn = new Set(C.visiblesEn);

  let tOculta = null;

  cinta.style.visibility = 'hidden';


  /* ---------- visibilidad ---------- */

  function actualizarVisibilidad(idx) {

    clearTimeout(tOculta);

    if (visiblesEn.has(idx)) {

      cinta.style.visibility = 'visible';

      return;
    }

    tOculta = setTimeout(() => {

      cinta.style.visibility = 'hidden';

    }, C.cierre.ocultarTras);
  }


  /* ---------- palabras ---------- */

  const palabras = (cinta.dataset.palabras || '')
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);

  const modelo = [...grupo.children].map((n) =>
    n.cloneNode(true)
  );

  let caraPal = 0;
  let visible = false;
  let pausada = false;

  const palabraDe = (cara) =>

    palabras.length
      ? palabras[Math.min(cara, palabras.length - 1)]
      : null;


  function fijarPalabra(texto) {

    modelo.forEach((n) => {

      const p = n.matches('.cinta-palabra')
        ? n
        : n.querySelector('.cinta-palabra');

      if (p) p.textContent = texto;
    });
  }

  if (palabras.length) {
    fijarPalabra(palabras[0]);
  }


  /* ---------- construcción del bucle ---------- */

  function construir() {

    [
      ...pista.querySelectorAll('.cinta-grupo')
    ].forEach((g, i) => {

      if (i > 0) g.remove();
    });

    grupo.replaceChildren(
      ...modelo.map((n) => n.cloneNode(true))
    );

    const minimo = window.innerWidth * 1.1;

    let guardia = 0;

    while (
      grupo.offsetWidth < minimo &&
      guardia++ < 40
    ) {

      modelo.forEach((n) => {
        grupo.appendChild(n.cloneNode(true));
      });
    }

    const copia = grupo.cloneNode(true);

    copia.setAttribute('aria-hidden', 'true');

    pista.appendChild(copia);

    pista.style.setProperty(
      '--dur',
      (grupo.offsetWidth / velocidad) + 's'
    );
  }


  const imagenes = [
    ...cinta.querySelectorAll('img')
  ].map((img) =>

    img.decode
      ? img.decode().catch(() => {})
      : Promise.resolve()
  );

  Promise.all([

    document.fonts
      ? document.fonts.ready
      : Promise.resolve(),

    ...imagenes

  ]).then(construir);


  let tResize = null;

  window.addEventListener('resize', () => {

    clearTimeout(tResize);

    tResize = setTimeout(construir, 200);
  });


  /* ---------- cambio de palabra ---------- */

  function cambiarPalabra(cara) {

    const texto = palabraDe(cara);

    if (texto === null || cara === caraPal) return;

    caraPal = cara;

    if (!visible || !gs) {

      fijarPalabra(texto);

      construir();

      return;
    }

    const viejas = pista.querySelectorAll('.cinta-palabra');

    gs.killTweensOf(viejas);

    const S = C.palabra.salida;
    const E = C.palabra.entrada;

    gs.to(viejas, {

      yPercent: S.y,
      opacity: 0,

      duration: S.duracion,
      ease: S.ease,

      stagger: {
        each: S.stagger,
        from: 'start'
      },

      onComplete: () => {

        fijarPalabra(texto);

        construir();

        gs.fromTo(

          pista.querySelectorAll('.cinta-palabra'),

          {
            yPercent: E.y,
            opacity: 0
          },

          {
            yPercent: 0,
            opacity: 1,

            duration: E.duracion,
            ease: E.ease,

            stagger: {
              each: E.stagger,
              from: 'start'
            },

            clearProps: 'transform,opacity'
          }
        );
      }
    });
  }


  /* ---------- apertura y cierre ---------- */

  const cerrada = 'inset(50% 0% 50% 0%)';
  const abierta = 'inset(0% 0% 0% 0%)';

  let tween = null;

  if (gs) {

    gs.set(cinta, {
      clipPath: cerrada
    });

  } else {

    cinta.style.clipPath = cerrada;
  }


  function mostrar(cara) {

    if (typeof cara === 'number') {

      const t = palabraDe(cara);

      if (t !== null && cara !== caraPal) {

        caraPal = cara;

        fijarPalabra(t);

        construir();
      }
    }

    visible = true;
    pausada = false;

    pista.style.animationPlayState = '';
    cinta.style.opacity = '';

    if (!gs) {

      cinta.style.clipPath = abierta;

      return;
    }

    if (tween) tween.kill();

    tween = gs.to(cinta, {

      clipPath: abierta,

      duration: duracion,
      delay: retraso,
      ease: C.apertura.ease
    });
  }


  function ocultar() {

    visible = false;
    pausada = false;

    pista.style.animationPlayState = '';

    if (!gs) {

      cinta.style.clipPath = cerrada;

      return;
    }

    if (tween) tween.kill();

    tween = gs.to(cinta, {

      clipPath: cerrada,

      duration: C.cierre.duracion,
      ease: C.cierre.ease
    });
  }


  /* ---------- pausa ---------- */

  function pausar() {

    if (!visible || pausada) return;

    pausada = true;

    pista.style.animationPlayState = 'paused';

    if (!gs) {

      cinta.style.opacity = '0';

      return;
    }

    if (tween) tween.kill();

    tween = gs.to(cinta, {

      opacity: 0,

      duration: C.pausa.duracion,
      ease: C.pausa.ease
    });
  }


  /* ---------- reanudación ---------- */

  function reanudar() {

    if (!pausada) return;

    pausada = false;

    pista.style.animationPlayState = 'running';

    if (!gs) {

      cinta.style.opacity = '';

      return;
    }

    if (tween) tween.kill();

    tween = gs.to(cinta, {

      opacity: 1,

      duration: C.reanudar.duracion,
      ease: C.reanudar.ease,

      clearProps: 'opacity'
    });
  }


  /* ---------- eventos del tubo ---------- */

  window.addEventListener('tubo:listo', (e) => {

    if (visible) return;

    mostrar(
      e.detail ? e.detail.cara : 0
    );
  });


  window.addEventListener('tubo:cara', (e) => {

    if (visible && !pausada && e.detail) {

      cambiarPalabra(e.detail.cara);
    }
  });


  /* ---------- navegación entre secciones ---------- */

  window.addEventListener('secciones:cambio', (e) => {

    if (!e.detail) return;

    const idx = e.detail.seccion;

    actualizarVisibilidad(idx);

    if (enTubo.has(idx)) {

      if (expandir.has(idx)) {

        pausar();

      } else {

        reanudar();
      }

    } else if (idx > ultimoTubo && visible) {

      pausar();

    } else {

      ocultar();
    }
  });


  /* ---------- API pública de la cinta ---------- */

  window.cintaInfinita = {

    mostrar,
    ocultar,
    pausar,
    reanudar,
    construir,
    cambiarPalabra
  };
}

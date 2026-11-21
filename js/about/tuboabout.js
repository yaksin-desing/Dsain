import * as THREE from 'three';

/* =========================================================
   TUBO DE 4 CARAS PLANAS

   Cuatro planos en anillo cuadrado: el frontal rellena la caja
   [data-marco] (la que rodea la retícula) y los laterales se ven
   en perspectiva, como tiras, a ambos lados.

   Las secciones con el atributo data-tubo-cara="0..3" comparten el
   tubo (capa fija): al pasar de una a otra, el tubo gira 90° sobre su
   eje y muestra la cara siguiente. Al salir de ese grupo de secciones
   el tubo se desvanece, y al volver aparece con su animación de entrada.

   Eventos:
     escucha  'secciones:cambio'  (lo emite scrollabout.js)
     emite    'tubo:listo'  detail { cara }  cuando termina de aparecer
                                             o de girar a una cara

   En vivo:  tuboAbout.config.hueco = 0.25;  tuboAbout.ajustar();
             tuboAbout.irACara(1);            // gira a la cara 2
   ========================================================= */

const A = window.ANIM;

const TUBO = {
  contenedor: '.escena-tubo',
  caja: '[data-marco]',
  color: '#0048ff',
  imagenes: ['', '', '', ''],
  fov: 30,
  hueco: 0.18,
  radioEsquina: 0.014,
  giroInicial: 0,
  duracionGiro: A.tubo.giro.duracion,
  easeGiro: A.tubo.giro.ease,
  entrada: A.tubo.entrada,
  salida: A.tubo.salida
};

const cont = document.querySelector(TUBO.contenedor);

if (cont) iniciar(cont);

/* la cinta infinita vive en este mismo archivo (ver iniciarCinta al final) */
const cintaEl = document.querySelector('[data-cinta]');

if (cintaEl) iniciarCinta(cintaEl);

function iniciar(cont) {

  const secs = [...document.querySelectorAll('.contenedorproyectos > section')];
  const seccion = cont.closest('section');
  const caja = seccion ? seccion.querySelector(TUBO.caja) : null;

  /* índice de sección → número de cara (0..3) */
  const mapa = new Map();

  secs.forEach((s, i) => {
    if (s.hasAttribute('data-tubo-cara')) {
      mapa.set(i, parseInt(s.getAttribute('data-tubo-cara'), 10) || 0);
    }
  });

  const canvas = cont.querySelector('canvas') || cont.appendChild(document.createElement('canvas'));

  const gs = window.gsap;
  const rad = THREE.MathUtils.degToRad;

  /* ---------- renderer / escena / cámara ---------- */

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);                       // fondo transparente
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(TUBO.fov, 1, 0.1, 100);
  const tubo = new THREE.Group();
  scene.add(tubo);

  const estado = {
    giro: rad(TUBO.giroInicial),   // giro de la cara actual (se anima al cambiar de sección)
    extra: 0,                      // giro adicional de la animación de entrada / salida
    escala: 1
  };

  /* ---------- caras ---------- */

  const loader = new THREE.TextureLoader();
  const mats = [];
  const caras = [];

  for (let i = 0; i < 4; i++) {

    const mat = new THREE.MeshBasicMaterial({
      color: TUBO.color,
      side: THREE.DoubleSide,        // las caras laterales se ven por su cara interior
      toneMapped: false
    });

    const malla = new THREE.Mesh(new THREE.BufferGeometry(), mat);

    tubo.add(malla);
    mats.push(mat);
    caras.push(malla);

    const url = TUBO.imagenes[i] && String(TUBO.imagenes[i]).trim();

    if (url) {
      loader.load(url, (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        mat.map = t;
        mat.color.set(0xffffff);
        mat.userData.tex = t;
        mat.needsUpdate = true;
        ajustar();
      }, undefined, () => console.warn('Tubo: no se pudo cargar la imagen', i + 1, url));
    }
  }

  /* plano de esquinas redondeadas con UV de 0 a 1 */
  function geoRedondeada(w, h, r) {

    const s = new THREE.Shape();
    const x = -w / 2, y = -h / 2;

    s.moveTo(x + r, y);
    s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
    s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);

    const g = new THREE.ShapeGeometry(s, 8);
    const p = g.attributes.position, uv = g.attributes.uv;

    for (let i = 0; i < p.count; i++) {
      uv.setXY(i, (p.getX(i) - x) / w, (p.getY(i) - y) / h);
    }

    return g;
  }

  /* "cover": llena la cara recortando lo que sobre */
  function recortar(t, ratio) {

    const img = t.image;
    if (!img) return;

    const ia = img.width / img.height;

    t.repeat.set(1, 1);
    t.offset.set(0, 0);

    if (ia > ratio) {
      t.repeat.x = ratio / ia;
      t.offset.x = (1 - t.repeat.x) / 2;
    } else {
      t.repeat.y = ia / ratio;
      t.offset.y = (1 - t.repeat.y) / 2;
    }
  }

  /* ---------- tamaño y posición de las caras ---------- */

  let geo = null;

  function ajustar() {

    const W = Math.max(1, cont.clientWidth);
    const H = Math.max(1, cont.clientHeight);

    // la cara frontal mide exactamente lo mismo que la caja de referencia
    const bw = caja ? caja.offsetWidth : W * 0.2;
    const bh = caja ? Math.max(1, caja.offsetHeight) : H * 0.6;

    renderer.setSize(W, H, false);

    const alto = 2;
    const ancho = alto * bw / bh;                        // unidades de escena
    const R = ancho * (0.5 + TUBO.hueco);                // distancia del eje a cada cara

    // distancia a la que el alto de la cara frontal equivale a `bh` píxeles
    const D = alto * H / (2 * bh * Math.tan(rad(TUBO.fov / 2)));

    camera.fov = TUBO.fov;
    camera.aspect = W / H;
    camera.position.set(0, 0, R + D);
    camera.updateProjectionMatrix();

    const nueva = geoRedondeada(ancho, alto, ancho * TUBO.radioEsquina);

    caras.forEach((malla, i) => {
      const a = i * Math.PI / 2;
      malla.geometry = nueva;
      malla.position.set(Math.sin(a) * R, 0, Math.cos(a) * R);
      malla.rotation.y = a;
    });

    if (geo) geo.dispose();
    geo = nueva;

    mats.forEach((m) => { if (m.userData.tex) recortar(m.userData.tex, ancho / alto); });

    dibujar();
  }

  /* se dibuja solo cuando algo cambia (animaciones, tamaño): no hay bucle permanente */
  function dibujar() {
    tubo.rotation.y = estado.giro + estado.extra;
    tubo.scale.setScalar(estado.escala);
    renderer.render(scene, camera);
  }

  /* ---------- aparición, giro entre caras y desaparición ---------- */

  let dentro = false;        // el tubo está en pantalla (o apareciendo)
  let entrando = false;      // la animación de entrada aún no termina
  let caraActual = 0;
  let tlVida = null;         // timeline de entrada / salida
  let twGiro = null;         // tween del giro entre caras

  let cancelarEspera = null;

  /* espera a que la retícula termine de abrir el marco (con tiempo máximo de respaldo) */
  function esperarMarco(cb) {

    if (cancelarEspera) cancelarEspera();

    let t = null;

    const limpiar = () => {
      clearTimeout(t);
      window.removeEventListener('reticula:marco-listo', disparar);
      cancelarEspera = null;
    };

    const disparar = () => { limpiar(); cb(); };

    t = setTimeout(disparar, TUBO.entrada.respaldo * 1000);
    window.addEventListener('reticula:marco-listo', disparar);

    cancelarEspera = limpiar;
  }

  function aviso(cara) {
    window.dispatchEvent(new CustomEvent('tubo:listo', { detail: { cara } }));
  }

  function opacidad(v) {
    cont.style.opacity = String(v);
  }

  function entrar(cara) {

    const E = TUBO.entrada;
    const destino = -cara * Math.PI / 2;     // girar el tubo -90° trae la cara siguiente al frente

    caraActual = cara;

    /* viene de fuera del grupo de secciones: aparece con su animación de entrada */
    if (!dentro) {

      dentro = true;
      entrando = true;

      if (tlVida) tlVida.kill();
      if (twGiro) twGiro.kill();

      estado.giro = destino;
      estado.extra = rad(E.giro);
      estado.escala = E.escala;
      opacidad(0);
      dibujar();

      const fin = () => {
        entrando = false;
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

      tlVida = gs.timeline({ paused: true, onComplete: fin });

      tlVida
        .to(cont, { opacity: 1, duration: E.duracion, ease: E.ease }, 0)
        .to(estado, { extra: 0, escala: 1, duration: E.duracion, ease: E.ease, onUpdate: dibujar }, 0);

      esperarMarco(() => tlVida.play());

      return;
    }

    /* ya está en pantalla: gira a la cara de la nueva sección */
    if (twGiro) twGiro.kill();
    // la cinta cambia de palabra a la vez que gira el tubo
    window.dispatchEvent(new CustomEvent('tubo:cara', { detail: { cara } }));

    const fin = () => { if (!entrando) aviso(caraActual); };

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

  function salir() {

    if (!dentro) return;

    dentro = false;
    entrando = false;

    if (tlVida) tlVida.kill();
    if (twGiro) twGiro.kill();

    const S = TUBO.salida;

    if (!gs) {
      opacidad(0);
      return;
    }

    tlVida = gs.timeline();

    tlVida
      .to(cont, { opacity: 0, duration: S.duracion, ease: S.ease }, 0)
      .to(estado, { extra: rad(S.giro), escala: S.escala, duration: S.duracion, ease: S.ease, onUpdate: dibujar }, 0);
  }

  window.addEventListener('secciones:cambio', (e) => {

    const idx = e.detail && e.detail.seccion;

    if (mapa.has(idx)) entrar(mapa.get(idx));
    else salir();

  });

  /* ---------- tamaño ---------- */

  const ro = new ResizeObserver(ajustar);
  ro.observe(cont);
  if (caja) ro.observe(caja);

  opacidad(0);
  ajustar();

  window.tuboAbout = {
    config: TUBO,
    ajustar,
    irACara: entrar,
    salir,
    escena: scene,
    camara: camera,
    tubo
  };
}


/* =========================================================
   CINTA INFINITA (palabra + imagen repetidas, de derecha a izquierda)

   Atributos (todos opcionales):
     data-velocidad   px por segundo (100)
     data-delay       espera tras 'tubo:listo' antes de abrirse (s)
     data-duracion    duración de la apertura (s)

   El script repite los .cinta-item hasta llenar el ancho de la pantalla y
   duplica el grupo para que el bucle no tenga saltos.

   Eventos:
     escucha  'tubo:listo'        → se abre (si es la cara de su sección)
     escucha  'secciones:cambio'  → se cierra al salir de su sección
   ========================================================= */

function iniciarCinta(cinta) {

  const secs = [...document.querySelectorAll('.contenedorproyectos > section')];
  const C = window.ANIM.cinta

  /* secciones que comparten el tubo: la cinta permanece en todas */
  const enTubo = new Set();
  secs.forEach((s, i) => { if (s.hasAttribute('data-tubo-cara')) enTubo.add(i); });

  const pista = cinta.querySelector('.cinta-pista');
  const grupo = pista ? pista.querySelector('.cinta-grupo') : null;

  if (!pista || !grupo) {
    console.warn('Cinta infinita: faltan .cinta-pista / .cinta-grupo');
    return;
  }

  const num = (v, d) => (Number.isFinite(parseFloat(v)) ? parseFloat(v) : d);

  /* la cinta solo existe en las secciones 3 a 7 (índices 2 a 6) */
  const visiblesEn = new Set(C.visiblesEn);
  let tOculta = null;

  cinta.style.visibility = 'hidden';

  function actualizarVisibilidad(idx) {

    clearTimeout(tOculta);

    if (visiblesEn.has(idx)) {
      cinta.style.visibility = 'visible';
      return;
    }

    // espera a que termine la animación de cierre antes de ocultarla del todo
    tOculta = setTimeout(() => {
      cinta.style.visibility = 'hidden';
    }, C.cierre.ocultarTras);
  }

  const velocidad = num(cinta.dataset.velocidad, C.velocidad);
  const retraso = num(cinta.dataset.delay, C.apertura.delay);
  const duracion = num(cinta.dataset.duracion, C.apertura.duracion);


  /* una palabra por cara (data-palabras="A|B|C|D") */
  const palabras = (cinta.dataset.palabras || '')
    .split('|').map((s) => s.trim()).filter(Boolean);

  const modelo = [...grupo.children].map((n) => n.cloneNode(true));   // items originales

  let caraPal = 0;       // cara cuya palabra se está mostrando
  let visible = false;   // la cinta está abierta (o abriéndose)

  const palabraDe = (cara) =>
    palabras.length ? palabras[Math.min(cara, palabras.length - 1)] : null;

  function fijarPalabra(texto) {
    modelo.forEach((n) => {
      const p = n.matches('.cinta-palabra') ? n : n.querySelector('.cinta-palabra');
      if (p) p.textContent = texto;
    });
  }

  if (palabras.length) fijarPalabra(palabras[0]);

  /* ---------- construcción del bucle ---------- */

  function construir() {

    [...pista.querySelectorAll('.cinta-grupo')].forEach((g, i) => { if (i > 0) g.remove(); });
    grupo.replaceChildren(...modelo.map((n) => n.cloneNode(true)));

    const minimo = window.innerWidth * 1.1;
    let guardia = 0;

    while (grupo.offsetWidth < minimo && guardia++ < 40) {
      modelo.forEach((n) => grupo.appendChild(n.cloneNode(true)));
    }

    const copia = grupo.cloneNode(true);
    copia.setAttribute('aria-hidden', 'true');
    pista.appendChild(copia);

    pista.style.setProperty('--dur', (grupo.offsetWidth / velocidad) + 's');
  }

  const imagenes = [...cinta.querySelectorAll('img')].map((img) =>
    img.decode ? img.decode().catch(() => { }) : Promise.resolve()
  );

  Promise.all([document.fonts ? document.fonts.ready : Promise.resolve(), ...imagenes]).then(construir);

  let tResize = null;

  window.addEventListener('resize', () => {
    clearTimeout(tResize);
    tResize = setTimeout(construir, 200);
  });

  /* ---------- cambio de palabra (animado) ---------- */

  function cambiarPalabra(cara) {

    const texto = palabraDe(cara);

    if (texto === null || cara === caraPal) return;

    caraPal = cara;

    if (!visible || !window.gsap) {
      fijarPalabra(texto);
      construir();
      return;
    }

    const viejas = pista.querySelectorAll('.cinta-palabra');

    gsap.killTweensOf(viejas);

    // las palabras suben y desaparecen; con todo invisible se reconstruye el bucle
    // (así el reinicio de la animación no se nota) y las nuevas entran desde abajo
    const S = C.palabra.salida;
    const E = C.palabra.entrada;

    gsap.to(viejas, {
      yPercent: S.y, opacity: 0, duration: S.duracion, ease: S.ease,
      stagger: { each: S.stagger, from: 'start' },
      onComplete: () => {

        fijarPalabra(texto);
        construir();

        gsap.fromTo(
          pista.querySelectorAll('.cinta-palabra'),
          { yPercent: E.y, opacity: 0 },
          {
            yPercent: 0, opacity: 1, duration: E.duracion, ease: E.ease,
            stagger: { each: E.stagger, from: 'start' },
            clearProps: 'transform,opacity'
          }
        );
      }
    });
  }

  /* ---------- apertura / cierre ---------- */

  const cerrada = 'inset(50% 0% 50% 0%)';
  const abierta = 'inset(0% 0% 0% 0%)';

  let tween = null;

  if (window.gsap) gsap.set(cinta, { clipPath: cerrada });
  else cinta.style.clipPath = cerrada;

  function mostrar(cara) {

    // al abrir desde cerrada, la palabra de la cara actual va directa, sin animación
    if (typeof cara === 'number') {
      const t = palabraDe(cara);
      if (t !== null && cara !== caraPal) {
        caraPal = cara;
        fijarPalabra(t);
        construir();
      }
    }

    visible = true;

    if (!window.gsap) { cinta.style.clipPath = abierta; return; }

    if (tween) tween.kill();

    tween = gsap.to(cinta, {
      clipPath: abierta,
      duration: duracion,
      delay: retraso,
      ease: C.apertura.ease
    });
  }

  function ocultar() {

    visible = false;

    if (!window.gsap) { cinta.style.clipPath = cerrada; return; }

    if (tween) tween.kill();

    tween = gsap.to(cinta, {
      clipPath: cerrada,
      duration: C.cierre.duracion,
      ease: C.cierre.ease
    });
  }

  /* el tubo terminó de aparecer: la cinta se abre (solo si estaba cerrada) */
  window.addEventListener('tubo:listo', (e) => {
    if (visible) return;
    mostrar(e.detail ? e.detail.cara : 0);
  });

  /* el tubo empieza a girar a otra cara: la palabra cambia a la vez */
  window.addEventListener('tubo:cara', (e) => {
    if (visible && e.detail) cambiarPalabra(e.detail.cara);
  });

  /* solo se cierra al salir del grupo de secciones del tubo (4 a 7) */
  window.addEventListener('secciones:cambio', (e) => {

    if (!e.detail) return;

    actualizarVisibilidad(e.detail.seccion);

    if (!enTubo.has(e.detail.seccion)) ocultar();
  });

  window.cintaInfinita = { mostrar, ocultar, construir, cambiarPalabra };
}
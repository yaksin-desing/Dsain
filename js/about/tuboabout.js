import * as THREE from 'three';

/* =========================================================
   TUBO DE 4 CARAS PLANAS

   Cuatro planos en anillo cuadrado: el frontal rellena la caja
   [data-marco] (la que rodea la retícula) y los laterales se ven
   en perspectiva, como tiras, a ambos lados.

   Las secciones con el atributo data-tubo-cara="0..3" comparten el
   tubo (capa fija): al pasar de una a otra, el tubo gira 90° sobre su
   eje y muestra la cara siguiente.

   Ciclo de vida:
     · Desde la sección anterior al grupo (sec 3): entra con su animación
       de entrada, esperando a que la retícula termine de abrir el marco.
     · Hacia la sección anterior (sec 3): se desvanece y se reinicia.
     · Hacia el footer (después de la última cara): se PAUSA. Conserva su
       cara y su giro; al volver reanuda donde se quedó, sin repetir la entrada.

   Todos los tiempos vienen de window.ANIM (js/about/animaciones.js).

   Eventos:
     escucha  'secciones:cambio'      (lo emite scrollabout.js)
     escucha  'reticula:marco-listo'  (lo emite scrollabout.js)
     emite    'tubo:listo'  detail { cara }  cuando termina de aparecer
                                             o de girar a una cara
     emite    'tubo:cara'   detail { cara }  cuando EMPIEZA a girar

   En vivo:  tuboAbout.config.hueco = 0.25;  tuboAbout.ajustar();
             tuboAbout.irACara(1);            // gira a la cara 2
   ========================================================= */

const A = window.ANIM;

if (!A) {
  throw new Error('tuboabout.js: falta window.ANIM. Carga animaciones.js antes de este módulo.');
}

const TUBO = {
  contenedor: '.escena-tubo',   // capa fija que contiene el <canvas>
  caja: '[data-marco]',         // caja de referencia: la cara frontal ocupa exactamente su tamaño

  color: '#0004ee',
  imagenes: ['', '', '', ''],   // URL de una imagen por cara (vacío = color liso)

  fov: 30,                      // campo de visión de la cámara (°): menos = menos perspectiva
  hueco: 0.18,                  // separación entre caras (en anchos de cara): mayor = tiras laterales más separadas
  radioEsquina: 0.014,          // redondeo de las esquinas (fracción del ancho de la cara)

  giroInicial: 0,               // ° iniciales sobre el eje vertical

  /* tiempos (ANIM.tubo) */
  duracionGiro: A.tubo.giro.duracion,
  easeGiro: A.tubo.giro.ease,
  entrada: A.tubo.entrada,
  salida: A.tubo.salida,
  pausa: A.tubo.pausa || { duracion: 0.4, ease: 'power2.inOut' },
  reanudar: A.tubo.reanudar || { duracion: 0.4, ease: 'power2.out' },

  /* expansión de la cara actual a pantalla completa (secciones con data-tubo-expandir) */
  fondo: A.tubo.fondo || {
    expandir: { duracion: 1.2, ease: 'power3.inOut' },
    contraer: { duracion: 0.9, ease: 'power3.inOut' },
    margen: 1.02
  }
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

  /* última sección del grupo: ir más allá (footer) pausa el tubo en vez de reiniciarlo */
  const ultimoTubo = mapa.size ? Math.max(...mapa.keys()) : -1;

  /* secciones donde la cara actual se expande hasta cubrir toda la pantalla (fondo) */
  const expandir = new Set();

  secs.forEach((s, i) => {
    if (s.hasAttribute('data-tubo-expandir')) expandir.add(i);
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
    escala: 1,
    expansion: 0                   // 0 = tubo normal, 1 = la cara frontal cubre toda la pantalla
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
    s.lineTo(x + w - r, y);     s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h);     s.quadraticCurveTo(x, y + h, x, y + h - r);
    s.lineTo(x, y + r);         s.quadraticCurveTo(x, y, x + r, y);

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
  let escalaFondo = 1;   // escala del tubo con la que la cara frontal cubre la pantalla

  function ajustar() {

    const W = Math.max(1, cont.clientWidth);
    const H = Math.max(1, cont.clientHeight);

    // la cara frontal mide exactamente lo mismo que la caja de referencia
    const bw = caja ? caja.offsetWidth  : W * 0.2;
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

    /* escala que hace que la cara frontal cubra toda la pantalla.
       k = cuánto debe crecer su tamaño aparente; como al escalar el tubo la cara
       también se acerca a la cámara, la escala real s sale de  s·D = k·(R + D − s·R) */
    const k = Math.max(W / bw, H / bh) * TUBO.fondo.margen;
    escalaFondo = Math.max(1, k * (R + D) / (D + k * R));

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
    tubo.scale.setScalar(estado.escala * (1 + (escalaFondo - 1) * estado.expansion));
    renderer.render(scene, camera);
  }

  /* ---------- aparición, giro, pausa y desaparición ---------- */

  let dentro = false;        // el tubo está en pantalla (o apareciendo, o pausado)
  let entrando = false;      // la animación de entrada aún no termina
  let pausado = false;       // oculto por ir al footer, conservando cara y giro
  let caraActual = 0;
  let tlVida = null;         // timeline de entrada / salida / pausa
  let twGiro = null;         // tween del giro entre caras
  let cancelarEspera = null; // cancela la espera del marco de la retícula

  function aviso(cara) {
    window.dispatchEvent(new CustomEvent('tubo:listo', { detail: { cara } }));
  }

  function opacidad(v) {
    cont.style.opacity = String(v);
  }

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

  function entrar(cara) {

    /* estaba pausado (se fue al footer): reanuda donde se quedó */
    if (pausado) {
      reanudar(cara);
      return;
    }

    const E = TUBO.entrada;
    const destino = -cara * Math.PI / 2;     // girar el tubo -90° trae la cara siguiente al frente
    const previaCara = caraActual;

    caraActual = cara;

    /* viene de fuera del grupo de secciones: aparece con su animación de entrada */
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
        .to(cont,   { opacity: 1, duration: E.duracion, ease: E.ease }, 0)
        .to(estado, { extra: 0, escala: 1, duration: E.duracion, ease: E.ease, onUpdate: dibujar }, 0);

      // espera a que la retícula termine de abrir el marco antes de aparecer
      esperarMarco(() => tlVida.play());

      return;
    }

    /* ya está en pantalla en esa misma cara (p. ej. de la sec 7 a la sec 8): no hay giro */
    if (cara === previaCara) return;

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

  /* expande la cara frontal hasta cubrir la pantalla (activo) o la devuelve a su tamaño */
  let twFondo = null;
  let destinoFondo = 0;

  function fondo(activo) {

    const destino = activo ? 1 : 0;

    if (destinoFondo === destino) return;   // ya está yendo (o en) ese estado

    destinoFondo = destino;

    if (twFondo) twFondo.kill();

    const F = activo ? TUBO.fondo.expandir : TUBO.fondo.contraer;

    if (!gs) {
      estado.expansion = destino;
      dibujar();
      window.dispatchEvent(new CustomEvent('tubo:fondo', { detail: { activo } }));
      return;
    }

    twFondo = gs.to(estado, {
      expansion: destino,
      duration: F.duracion,
      ease: F.ease,
      onUpdate: dibujar,
      onComplete: () => window.dispatchEvent(
        new CustomEvent('tubo:fondo', { detail: { activo } })
      )
    });
  }

  /* hacia el footer: se oculta pero conserva cara, giro y escala */
  function pausar() {

    if (!dentro || pausado) return;

    // si aún estaba apareciendo no hay nada que conservar: sale normal
    if (entrando) {
      salir();
      return;
    }

    pausado = true;

    if (cancelarEspera) cancelarEspera();
    if (tlVida) tlVida.kill();
    // el giro en curso (si lo hay) termina solo: no se interrumpe a medias

    const P = TUBO.pausa;

    if (!gs) {
      opacidad(0);
      return;
    }

    tlVida = gs.to(cont, { opacity: 0, duration: P.duracion, ease: P.ease });
  }

  /* vuelve del footer: reaparece tal cual estaba, sin animación de entrada */
  function reanudar(cara) {

    pausado = false;

    if (tlVida) tlVida.kill();

    // por si la cara cambió mientras estaba pausado, se coloca directamente
    if (cara !== caraActual) {
      if (twGiro) twGiro.kill();
      caraActual = cara;
      estado.giro = -cara * Math.PI / 2;
    }

    dibujar();

    const R = TUBO.reanudar;

    if (!gs) {
      opacidad(1);
      return;
    }

    tlVida = gs.to(cont, { opacity: 1, duration: R.duracion, ease: R.ease });
  }

  /* hacia la sección anterior al grupo: se desvanece y se reinicia */
  function salir() {

    if (!dentro) return;

    dentro = false;
    entrando = false;
    pausado = false;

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
      .to(cont,   { opacity: 0, duration: S.duracion, ease: S.ease }, 0)
      .to(estado, { extra: rad(S.giro), escala: S.escala, duration: S.duracion, ease: S.ease, onUpdate: dibujar }, 0);
  }

  window.addEventListener('secciones:cambio', (e) => {

    const idx = e.detail && e.detail.seccion;

    if (mapa.has(idx)) {
      entrar(mapa.get(idx));            // (si estaba pausado, reanuda)
      fondo(expandir.has(idx));         // en las secciones de fondo, el plano cubre la pantalla
    } else if (dentro && idx > ultimoTubo) {
      pausar();                         // footer: se congela
    } else {
      salir();                          // antes del grupo: se reinicia
    }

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
    pausar,
    reanudar,
    fondo,
    escena: scene,
    camara: camera,
    tubo
  };
}


/* =========================================================
   CINTA INFINITA (palabra + imagen repetidas, de derecha a izquierda)

   Atributos (opcionales; por defecto salen de ANIM.cinta):
     data-palabras    una palabra por cara, separadas por | (A|B|C|D)
     data-velocidad   px por segundo
     data-delay       espera tras 'tubo:listo' antes de abrirse (s)
     data-duracion    duración de la apertura (s)

   El script repite los .cinta-item hasta llenar el ancho de la pantalla y
   duplica el grupo para que el bucle no tenga saltos.

   Ciclo de vida:
     · 'tubo:listo' (si estaba cerrada) → se abre
     · 'tubo:cara'                      → cambia de palabra con animación
     · hacia el footer                  → se PAUSA (congela y se desvanece)
     · vuelve del footer                → reanuda donde estaba
     · antes del grupo de secciones     → se cierra y se oculta

   Eventos:
     escucha  'tubo:listo' · 'tubo:cara' · 'secciones:cambio'
   ========================================================= */

function iniciarCinta(cinta) {

  const C = A.cinta;

  const secs = [...document.querySelectorAll('.contenedorproyectos > section')];

  /* secciones que comparten el tubo: la cinta permanece en todas */
  const enTubo = new Set();
  secs.forEach((s, i) => { if (s.hasAttribute('data-tubo-cara')) enTubo.add(i); });

  const ultimoTubo = enTubo.size ? Math.max(...enTubo) : -1;

  /* secciones donde el plano del tubo cubre la pantalla: la cinta queda congelada debajo */
  const expandir = new Set();
  secs.forEach((s, i) => { if (s.hasAttribute('data-tubo-expandir')) expandir.add(i); });

  const pista = cinta.querySelector('.cinta-pista');
  const grupo = pista ? pista.querySelector('.cinta-grupo') : null;

  if (!pista || !grupo) {
    console.warn('Cinta infinita: faltan .cinta-pista / .cinta-grupo');
    return;
  }

  const num = (v, d) => (Number.isFinite(parseFloat(v)) ? parseFloat(v) : d);

  const velocidad = num(cinta.dataset.velocidad, C.velocidad);
  const retraso   = num(cinta.dataset.delay, C.apertura.delay);
  const duracion  = num(cinta.dataset.duracion, C.apertura.duracion);

  /* la cinta solo existe en estas secciones; fuera de ellas queda visibility: hidden
     (no display: none, porque construir() necesita medir el ancho) */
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

  /* una palabra por cara (data-palabras="A|B|C|D") */
  const palabras = (cinta.dataset.palabras || '')
    .split('|').map((s) => s.trim()).filter(Boolean);

  const modelo = [...grupo.children].map((n) => n.cloneNode(true));   // items originales

  let caraPal = 0;       // cara cuya palabra se está mostrando
  let visible = false;   // la cinta está abierta (o abriéndose)
  let pausada = false;   // congelada por ir al footer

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
    img.decode ? img.decode().catch(() => {}) : Promise.resolve()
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

    const S = C.palabra.salida;
    const E = C.palabra.entrada;

    // las palabras suben y desaparecen; con todo invisible se reconstruye el bucle
    // (así el reinicio de la animación no se nota) y las nuevas entran desde abajo
    gsap.to(viejas, {
      yPercent: S.y,
      opacity: 0,
      duration: S.duracion,
      ease: S.ease,
      stagger: { each: S.stagger, from: 'start' },
      onComplete: () => {

        fijarPalabra(texto);
        construir();

        gsap.fromTo(
          pista.querySelectorAll('.cinta-palabra'),
          { yPercent: E.y, opacity: 0 },
          {
            yPercent: 0,
            opacity: 1,
            duration: E.duracion,
            ease: E.ease,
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
    pausada = false;
    pista.style.animationPlayState = '';
    cinta.style.opacity = '';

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
    pausada = false;
    pista.style.animationPlayState = '';

    if (!window.gsap) { cinta.style.clipPath = cerrada; return; }

    if (tween) tween.kill();

    tween = gsap.to(cinta, {
      clipPath: cerrada,
      duration: C.cierre.duracion,
      ease: C.cierre.ease
    });
  }

  /* hacia el footer: la cinta se congela donde está y se desvanece */
  function pausar() {

    if (!visible || pausada) return;

    pausada = true;
    pista.style.animationPlayState = 'paused';

    if (!window.gsap) { cinta.style.opacity = '0'; return; }

    if (tween) tween.kill();

    tween = gsap.to(cinta, {
      opacity: 0,
      duration: C.pausa.duracion,
      ease: C.pausa.ease
    });
  }

  /* vuelve del footer: reaparece y el bucle sigue desde donde estaba */
  function reanudar() {

    if (!pausada) return;

    pausada = false;
    pista.style.animationPlayState = 'running';

    if (!window.gsap) { cinta.style.opacity = ''; return; }

    if (tween) tween.kill();

    tween = gsap.to(cinta, {
      opacity: 1,
      duration: C.reanudar.duracion,
      ease: C.reanudar.ease,
      clearProps: 'opacity'
    });
  }

  /* el tubo terminó de aparecer: la cinta se abre (solo si estaba cerrada) */
  window.addEventListener('tubo:listo', (e) => {
    if (visible) return;
    mostrar(e.detail ? e.detail.cara : 0);
  });

  /* el tubo empieza a girar a otra cara: la palabra cambia a la vez */
  window.addEventListener('tubo:cara', (e) => {
    if (visible && !pausada && e.detail) cambiarPalabra(e.detail.cara);
  });

  /* navegación entre secciones */
  window.addEventListener('secciones:cambio', (e) => {

    if (!e.detail) return;

    const idx = e.detail.seccion;

    actualizarVisibilidad(idx);

    if (enTubo.has(idx)) {
      if (expandir.has(idx)) pausar();    // el plano cubre la pantalla: la cinta se congela debajo
      else reanudar();                    // vuelve de pausa (si estaba pausada)
    } else if (idx > ultimoTubo && visible) {
      pausar();                           // footer: se congela
    } else {
      ocultar();                          // antes del grupo: se cierra
    }
  });

  window.cintaInfinita = { mostrar, ocultar, pausar, reanudar, construir, cambiarPalabra };
}
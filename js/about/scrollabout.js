/* ===== Scroll por secciones — página About me =====
   Un gesto de scroll = un paso. Pasos (con 7 secciones):
     0  sección 1 (escena, cámara en su posición inicial)
     1  sección 1 con la cámara desplazada en Z
     2  sección 1 con la cámara aún más adentro
     3…8  secciones 2…7

   Todos los tiempos viven en js/about/animaciones.js (window.ANIM),
   que debe cargarse como script clásico ANTES de este módulo.

   API:
   scrollSecciones.ir(paso)
   evento 'secciones:cambio' → detail { paso, seccion, escena }
   evento 'reticula:marco-listo' → detail { seccion }   (el marco terminó de abrirse)
*/

const A = window.ANIM;

if (!A) {
  throw new Error('scrollabout.js: falta window.ANIM. Carga animaciones.js antes de este módulo.');
}

(function () {

  const CFG = {
    contenedor: '.contenedorproyectos',
    escenaEnPrimeraSeccion: true,
    ignorarTactilEn: '#escena3d.activo',   // solo se ignora el swipe cuando el visor está activo
    ocultarNavEn: [],

    /* bloqueos, umbrales, transicionesSinScroll, retardoSinScroll y pares */
    ...A.scroll,

    /* logo de la barra: el original (logoblanco.svg) se toma del propio HTML;
       desde la sección `desde` se usa el alternativo, y vuelve al original en la escena */
    logo: A.logo
  };

  function iniciar() {

    const cont = document.querySelector(CFG.contenedor);
    const secs = cont ? [...cont.querySelectorAll(':scope > section')] : [];

    if (!cont || !secs.length) return;

    /* ---- pasos ---- */

    const pasos = [{ seccion: 0, escena: 0 }];

    if (CFG.escenaEnPrimeraSeccion) {
      pasos.push({ seccion: 0, escena: 1 });
      pasos.push({ seccion: 0, escena: 2, auto: true });
    }

    for (let i = 1; i < secs.length; i++) {
      pasos.push({ seccion: i });
    }

    let paso = 0;
    let bloqueado = false;
    let ultimaRueda = 0;

    /* paso automático de la cámara (declaradas arriba para evitar TDZ) */
    let autoTimer = null;
    let autoArmado = false;

    if ('scrollRestoration' in history) {
      history.scrollRestoration = 'manual';
    }

    cont.scrollTop = 0;

    function desbloquear(ms) {

      const t0 = performance.now();

      setTimeout(function revisar() {

        const ahora = performance.now();

        if (
          ahora - ultimaRueda > CFG.silencioRueda ||
          ahora - t0 > ms + 1500
        ) {
          bloqueado = false;
        } else {
          setTimeout(revisar, 60);
        }

      }, ms);
    }

    function barraNav(seccionId) {

      const oculta = CFG.ocultarNavEn.includes(seccionId);

      if (window.gsap) {
        gsap.to('.barra_nav', {
          top: oculta ? '-5vh' : '0vh',
          opacity: oculta ? 0 : 1,
          duration: 0.8,
          ease: 'power2.inOut'
        });
      }
    }

    /* ---- logo de la barra ---- */

    /* ---- logo de la barra ---- */

    const logoEl = CFG.logo ? document.querySelector(CFG.logo.selector) : null;
    const logoOriginal = logoEl ? logoEl.getAttribute('src') : '';

    let logoActual = logoOriginal;
    let logoTimer = null;

    /* precarga todos los logos para que el cambio sea inmediato */
    if (logoEl) {
      [CFG.logo.alternativo, ...Object.values(CFG.logo.porSeccion || {})]
        .filter(Boolean)
        .forEach((url) => { const pre = new Image(); pre.src = url; });
    }

    /* qué logo corresponde a cada sección (porSeccion tiene prioridad) */
    function srcLogoPara(indiceSeccion) {

      const L = CFG.logo;

      if (L.porSeccion && L.porSeccion[indiceSeccion]) return L.porSeccion[indiceSeccion];

      return (indiceSeccion + 1 >= L.desde && L.alternativo) ? L.alternativo : logoOriginal;
    }

    function cambiarLogo(indiceSeccion) {

      if (!logoEl) return;

      const destino = srcLogoPara(indiceSeccion);

      if (destino === logoActual) return;

      logoActual = destino;

      clearTimeout(logoTimer);

      const d = CFG.logo.fade;

      logoEl.style.transition = 'opacity ' + d + 's ease';
      logoEl.style.opacity = '0';

      logoTimer = setTimeout(() => {
        logoEl.setAttribute('src', destino);
        logoEl.style.opacity = '1';
      }, d * 700);
    }

    /* clase nav-fondo en <body>: activa los colores de la barra definidos en el SCSS */
    function marcarNav(indiceSeccion) {
      const lista = (A.nav && A.nav.fondoEn) || [];
      document.body.classList.toggle('nav-fondo', lista.includes(indiceSeccion));
    }

    function ir(n) {

      let vuelta = false;

      if (n < paso && pasos[n] && pasos[n].auto) {
        n--;
        vuelta = true;
      }

      if (bloqueado || n < 0 || n >= pasos.length || n === paso) return;

      const prev = pasos[paso];
      const p = pasos[n];

      autoArmado = !!p.auto && n > paso;

      clearTimeout(autoTimer);

      paso = n;
      bloqueado = true;

      let ms = 0;

      if (p.seccion !== prev.seccion) {

        const par = Math.min(p.seccion, prev.seccion) + '-' + Math.max(p.seccion, prev.seccion);
        const sinScroll = CFG.transicionesSinScroll.includes(par);
        const cfgPar = (CFG.pares && CFG.pares[par]) || {};
        const textos = window.textosAnim;

        // los textos de la sección que se deja salen animados
        if (textos) textos.salir(secs[prev.seccion]);

        if (sinScroll) {

          // la retícula es fija: el contenido cambia sin desplazamiento visible
          const espera = cfgPar.espera !== undefined ? cfgPar.espera : CFG.retardoSinScroll;

          setTimeout(() => {
            secs[p.seccion].scrollIntoView({ behavior: 'instant' });
            if (textos) textos.entrar(secs[p.seccion]);
          }, espera);

          ms = espera + 600;

        } else {

          secs[p.seccion].scrollIntoView({ behavior: 'smooth' });
          if (textos) textos.entrar(secs[p.seccion]);

          ms = CFG.bloqueoSeccion;
        }

        // bloqueo mínimo del par (cubre la animación de la retícula / el tubo)
        ms = Math.max(ms, cfgPar.bloqueo || 0);
      }

      if (p.escena !== undefined) {

        if (vuelta) {

          if (window.pasilloCamara) {

            window.pasilloCamara.irAPaso(p.escena + 1, true);

            setTimeout(() => {

              if (pasos[paso] === p) {
                window.pasilloCamara.irAPaso(p.escena);
              }

            }, CFG.retardoVuelta);

          } else {
            window.__pasoEscena = p.escena;
          }

          ms = CFG.retardoVuelta + CFG.bloqueoEscena;

        } else if (window.pasilloCamara) {

          window.pasilloCamara.irAPaso(
            p.escena,
            p.seccion !== prev.seccion
          );

        } else {

          window.__pasoEscena = p.escena;

        }

        if (p.seccion === prev.seccion) {
          ms = CFG.bloqueoEscena;
        }
      }

      barraNav(secs[p.seccion].id);
      cambiarLogo(p.seccion);
      marcarNav(p.seccion);      // <- nueva

      window.dispatchEvent(
        new CustomEvent('secciones:cambio', {
          detail: {
            paso: n,
            seccion: p.seccion,
            escena: p.escena
          }
        })
      );

      desbloquear(ms);
    }

    /* ---- paso automático de la cámara ---- */

    window.addEventListener('escena:camara-lista', (e) => {

      const actual = pasos[paso];

      if (
        !autoArmado ||
        !actual ||
        !actual.auto ||
        e.detail.paso !== actual.escena
      ) return;

      autoArmado = false;

      clearTimeout(autoTimer);

      autoTimer = setTimeout(() => {

        if (pasos[paso] !== actual) return;

        bloqueado = false;
        ir(paso + 1);

      }, CFG.retardoAuto);

    });

    /* ---- rueda / trackpad ---- */

    window.addEventListener('wheel', (e) => {

      if (e.ctrlKey) return;

      if (
        e.target.closest &&
        e.target.closest('[data-seccion-scroll]')
      ) return;

      e.preventDefault();

      ultimaRueda = performance.now();

      if (Math.abs(e.deltaY) < CFG.umbralRueda) return;

      ir(paso + (e.deltaY > 0 ? 1 : -1));

    }, { passive: false });

    /* ---- táctil ---- */

    let startY = 0;
    let tactilValido = false;

    window.addEventListener('touchstart', (e) => {

      startY = e.touches[0].clientY;

      tactilValido = !(
        CFG.ignorarTactilEn &&
        e.target.closest &&
        e.target.closest(CFG.ignorarTactilEn)
      );

    }, { passive: true });

    window.addEventListener('touchend', (e) => {

      if (!tactilValido) return;

      const d = startY - e.changedTouches[0].clientY;

      if (d > CFG.umbralTactil) {
        ir(paso + 1);
      } else if (d < -CFG.umbralTactil) {
        ir(paso - 1);
      }

    }, { passive: true });

    /* ---- redimensionar ---- */

    window.addEventListener('resize', () => {

      cont.scrollTo({
        top: secs[pasos[paso].seccion].offsetTop,
        behavior: 'instant'
      });

    });

    window.scrollSecciones = {
      ir,
      get paso() { return paso; },
      get seccion() { return pasos[paso].seccion; },
      pasos
    };

  }

  /* =========================================================
     TEXTOS ANIMADOS

     Atributos data-* opcionales (todos con valor por defecto,
     definido en ANIM.textos):
       data-tipo            'letras' | 'palabras'
       data-velocidad       duración de cada letra/palabra (s)
       data-delay           espera antes de empezar (s)
       data-stagger         separación entre letras/palabras (s)
       data-distancia       desplazamiento inicial en Y (px)
       data-ease            cualquier ease de GSAP
       data-salida          (sin valor) el texto sale en reversa al dejar
                            la sección y vuelve a entrar al regresar
       data-delay-regreso   espera al volver a entrar (s)

     Elementos que solo aparecen con fundido (imágenes, contenedores):
       data-aparecer        activa el fundido
       data-duracion        duración del fundido (s)
       data-delay           espera antes de aparecer (s)
       data-distancia       sube desde abajo esos px mientras aparece
     ========================================================= */

  const TEXTO_DEFECTO = A.textos.defecto;

  function leerNumero(el, attr, defecto) {
    const v = parseFloat(el.getAttribute(attr));
    return Number.isFinite(v) ? v : defecto;
  }

  function textosAnimados() {

    const els = document.querySelectorAll('.animar-texto, [data-aparecer]');
    const hayGsap = window.gsap && window.SplitText;

    if (!hayGsap) {
      els.forEach((el) => {
        el.style.visibility = 'visible';
      });
      return;
    }

    gsap.registerPlugin(SplitText);

    /* un solo selector para salir y entrar (así no se desincronizan) */
    const SEL_SALIDA = '.animar-texto[data-salida], [data-aparecer][data-salida]';

    /* salida / regreso de los elementos con data-salida */
    window.textosAnim = {

      // anima en reversa los elementos con data-salida de una sección
      salir(raiz) {
        raiz.querySelectorAll(SEL_SALIDA).forEach((el) => {

          const t = el._texto;
          if (!t) return;

          el._salido = true;

          gsap.to(t.items, {
            y: t.distancia,
            opacity: 0,
            duration: t.salida || t.velocidad,
            ease: A.textos.salida.ease,
            stagger: { each: Math.min(t.stagger, A.textos.salida.staggerMax), from: 'end' },
            overwrite: true
          });
        });
      },

      // los vuelve a mostrar (solo los que habían salido)
      entrar(raiz) {
        raiz.querySelectorAll(SEL_SALIDA).forEach((el) => {

          const t = el._texto;
          if (!t || !el._salido) return;

          el._salido = false;

          gsap.to(t.items, {
            y: 0,
            opacity: 1,
            duration: t.velocidad,
            ease: t.ease,
            stagger: t.stagger,
            delay: leerNumero(el, 'data-delay-regreso', A.textos.regreso.delay),
            clearProps: 'transform,opacity',
            overwrite: true
          });
        });
      }
    };

    const obs = new IntersectionObserver((entries, o) => {

      entries.forEach((en) => {

        if (!en.isIntersecting) return;

        const el = en.target;

        o.unobserve(el);

        /* elementos que solo aparecen con fundido (imágenes, contenedores) */
        if (el.hasAttribute('data-aparecer')) {

          const dur = leerNumero(el, 'data-duracion', 1);
          const dly = leerNumero(el, 'data-delay', 0);
          const dist = leerNumero(el, 'data-distancia', 0);
          const easeA = el.getAttribute('data-ease') || 'power2.out';

          el.style.visibility = 'visible';

          el._texto = {
            items: [el],
            velocidad: dur,
            salida: Math.min(dur, 0.5),   // la salida es más rápida para no cortarse al cambiar de sección
            stagger: 0,
            distancia: dist,
            ease: easeA
          };

          gsap.fromTo(el,
            { y: dist, opacity: 0 },
            { y: 0, opacity: 1, duration: dur, delay: dly, ease: easeA, clearProps: 'transform,opacity' }
          );

          return;
        }

        const D = TEXTO_DEFECTO;

        const tipo = (el.getAttribute('data-tipo') || D.tipo).toLowerCase();
        const palabras = tipo === 'palabras';
        const velocidad = leerNumero(el, 'data-velocidad', D.velocidad);
        const delay = leerNumero(el, 'data-delay', D.delay);
        const stagger = leerNumero(el, 'data-stagger', D.stagger);
        const distancia = leerNumero(el, 'data-distancia', D.distancia);
        const ease = el.getAttribute('data-ease') || D.ease;

        if (el.splitText) el.splitText.revert();

        const split = new SplitText(el, {
          type: palabras ? 'words' : 'chars',
          charsClass: 'char'
        });

        el.splitText = split;
        el.style.visibility = 'visible';

        el._texto = {
          items: palabras ? split.words : split.chars,
          velocidad, stagger, distancia, ease
        };

        gsap.fromTo(
          palabras ? split.words : split.chars,
          { y: distancia, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            stagger,
            duration: velocidad,
            delay,
            ease,
            clearProps: 'transform,opacity'   // evita capas residuales (texto borroso)
          }
        );

      });

    }, {
      threshold: 0.1,
      rootMargin: '0px 0px -10% 0px'
    });

    els.forEach((el) => obs.observe(el));

  }

  const arrancar = () => {
    iniciar();
    textosAnimados();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', arrancar);
  } else {
    arrancar();
  }

})();


/* =========================================================
   RETÍCULA SVG — SISTEMA GEOMÉTRICO DINÁMICO

   El SVG es fijo (position: fixed, 100vw x 100vh) y vive
   fuera de las secciones. Estilo de los puntos (fill, stroke,
   stroke-width y r) se controla desde el SCSS (.punto-guia).
   ========================================================= */

const CONFIG_RETICULA = {

  color: '#0048ff',
  grosor: 1,

  margenLongitud: 1.05,

  // Posiciones iniciales.
  // Ángulo 0 = vertical.
  // Ángulo 90 = horizontal.

  lineas: {

    v1: {
      angulo: 0,
      desplazamiento: -0.99,
      referencia: 'ancho'
    },

    v2: {
      angulo: 0,
      desplazamiento: 0.99,
      referencia: 'ancho'
    },

    h1: {
      angulo: 90,
      desplazamiento: 0.99,
      referencia: 'alto'
    },

    h2: {
      angulo: 90,
      desplazamiento: -0.99,
      referencia: 'alto'
    }

  }

};

/* Comportamiento de cuerda de guitarra al cruzar el mouse */
const CONFIG_CUERDA = {
  modos: 4,            // armónicos simulados
  frecuencia: 3.5,     // Hz del modo fundamental (visual, no real)
  amortiguacion: 0.05, // más alto = se detiene antes
  sensibilidad: 0.02,  // amplitud por px/s de velocidad del mouse
  ampMin: 4,           // px
  ampMax: 40,          // px
  segmentos: 50
};


/* =========================================================
   CONSTRUCTOR DE LA RETÍCULA
   ========================================================= */

const reticula = (() => {

  const svg = document.querySelector('.reticula-svg');

  if (!svg) {
    console.warn('No se encontró el SVG de la retícula.');
    return null;
  }

  // el SVG es fijo y ocupa toda la pantalla: sirve de referencia de medidas
  const seccion = svg;

  const lineas = {

    verticales: [
      svg.querySelector('#linea-v1'),
      svg.querySelector('#linea-v2')
    ],

    horizontales: [
      svg.querySelector('#linea-h1'),
      svg.querySelector('#linea-h2')
    ]

  };

  const todasLasLineas = [
    ...lineas.verticales,
    ...lineas.horizontales
  ];

  const puntos = [
    svg.querySelector('#punto-1'),
    svg.querySelector('#punto-2'),
    svg.querySelector('#punto-3'),
    svg.querySelector('#punto-4')
  ];

  if (
    [...todasLasLineas, ...puntos].some(el => !el)
  ) {
    console.warn('Faltan elementos SVG de la retícula.');
    return null;
  }


  /* -----------------------------------------
     ESTADO GEOMÉTRICO
  ----------------------------------------- */

  const estado = {

    ancho: 0,
    alto: 0,
    longitud: 0,

    lineas: {

      v1: { ...CONFIG_RETICULA.lineas.v1 },
      v2: { ...CONFIG_RETICULA.lineas.v2 },
      h1: { ...CONFIG_RETICULA.lineas.h1 },
      h2: { ...CONFIG_RETICULA.lineas.h2 }

    }

  };


  /* -----------------------------------------
     CALCULAR TAMAÑO
  ----------------------------------------- */

  function actualizarDimensiones() {

    const rect = seccion.getBoundingClientRect();

    estado.ancho = rect.width;
    estado.alto = rect.height;

    if (!estado.ancho || !estado.alto) return false;

    const diagonal = Math.hypot(
      estado.ancho,
      estado.alto
    );

    estado.longitud =
      diagonal * CONFIG_RETICULA.margenLongitud;

    svg.setAttribute(
      'viewBox',
      `0 0 ${estado.ancho} ${estado.alto}`
    );

    return true;

  }


  /* -----------------------------------------
     GEOMETRÍA DE CADA LÍNEA

     Cada línea conserva su dimensión original
     como referencia durante toda la rotación.

     v1 / v2 = ancho
     h1 / h2 = alto
  ----------------------------------------- */

  function obtenerGeometria(linea) {

    const rad = linea.angulo * Math.PI / 180;

    const cx = estado.ancho / 2;
    const cy = estado.alto / 2;

    const dx = Math.sin(rad);
    const dy = Math.cos(rad);

    const nx = Math.cos(rad);
    const ny = -Math.sin(rad);

    const dimension = linea.referencia === 'alto'
      ? estado.alto
      : estado.ancho;

    const distancia =
      linea.desplazamiento * dimension;

    const px = cx + nx * distancia;
    const py = cy + ny * distancia;

    const mitad = estado.longitud / 2;

    return {

      x1: px - dx * mitad,
      y1: py - dy * mitad,

      x2: px + dx * mitad,
      y2: py + dy * mitad

    };

  }


  /* -----------------------------------------
     CUERDAS (vibración al cruzar el mouse)
  ----------------------------------------- */

  const cuerdas = {};

  ['v1', 'v2', 'h1', 'h2'].forEach((id) => {
    cuerdas[id] = {
      activa: false,
      t0: 0,
      t1: 0,
      modos: Array.from({ length: CONFIG_CUERDA.modos }, () => ({ a: 0, v: 0 }))
    };
  });

  /* tramo de la línea que cae dentro de la pantalla (Liang–Barsky) */
  function tramoVisible(g) {

    let t0 = 0, t1 = 1;

    const dx = g.x2 - g.x1;
    const dy = g.y2 - g.y1;

    const p = [-dx, dx, -dy, dy];
    const q = [g.x1, estado.ancho - g.x1, g.y1, estado.alto - g.y1];

    for (let i = 0; i < 4; i++) {

      if (p[i] === 0) {
        if (q[i] < 0) return null;
      } else {
        const r = q[i] / p[i];
        if (p[i] < 0) {
          if (r > t1) return null;
          if (r > t0) t0 = r;
        } else {
          if (r < t0) return null;
          if (r < t1) t1 = r;
        }
      }
    }

    return [t0, t1];
  }

  /* desplazamiento perpendicular de la cuerda en la posición s (0..1) */
  function desplazamiento(id, s) {

    const c = cuerdas[id];

    if (!c.activa || c.t1 <= c.t0) return 0;

    const u = (s - c.t0) / (c.t1 - c.t0);

    if (u < 0 || u > 1) return 0;

    let suma = 0;

    for (let n = 0; n < c.modos.length; n++) {
      suma += c.modos[n].a * Math.sin((n + 1) * Math.PI * u);
    }

    return suma;
  }

  /* "pulsar": reparte la altura del toque entre los modos */
  function pulsar(id, u0, altura) {

    const c = cuerdas[id];
    const N = c.modos.length;
    const u = Math.min(Math.max(u0, 0.1), 0.9);

    let norma = 0;

    for (let n = 1; n <= N; n++) {
      norma += Math.pow(Math.sin(n * Math.PI * u), 2) / (n * n);
    }

    if (norma < 1e-6) return;

    for (let n = 1; n <= N; n++) {
      c.modos[n - 1].a += altura * Math.sin(n * Math.PI * u) / (n * n) / norma;
    }

    c.activa = true;
    despertar();
  }

  /* física: oscilador amortiguado con solución exacta (estable a cualquier dt) */
  function pasoFisico(dt) {

    const K = CONFIG_CUERDA;

    Object.values(cuerdas).forEach((c) => {

      if (!c.activa) return;

      let energia = 0;

      c.modos.forEach((m, i) => {

        const n = i + 1;
        const w = 2 * Math.PI * K.frecuencia * n;
        const z = Math.min(K.amortiguacion * n, 0.9);
        const wd = w * Math.sqrt(1 - z * z);
        const e = Math.exp(-z * w * dt);
        const cs = Math.cos(wd * dt);
        const sn = Math.sin(wd * dt);

        const A0 = m.a;
        const B = (m.v + z * w * A0) / wd;

        m.a = e * (A0 * cs + B * sn);
        m.v = e * ((B * wd - z * w * A0) * cs - (A0 * wd + z * w * B) * sn);

        energia += Math.abs(m.a) + Math.abs(m.v) / w;
      });

      if (energia < 0.05) {
        c.modos.forEach((m) => { m.a = 0; m.v = 0; });
        c.activa = false;
      }
    });
  }

  /* bucle que solo corre mientras hay cuerdas vibrando */
  let raf = null;
  let tPrev = 0;

  function hayActivas() {
    return Object.values(cuerdas).some((c) => c.activa);
  }

  function bucle(t) {
    const dt = Math.min((t - tPrev) / 1000, 0.05);
    tPrev = t;
    pasoFisico(dt);
    render();
    raf = hayActivas() ? requestAnimationFrame(bucle) : null;
  }

  function despertar() {
    if (raf !== null) return;
    tPrev = performance.now();
    raf = requestAnimationFrame(bucle);
  }

  /* detección del cruce del mouse */
  let previo = null;

  window.addEventListener('pointermove', (e) => {

    if (e.pointerType !== 'mouse') return;

    // la retícula solo reacciona mientras es visible
    if (svg.dataset.activa === '0') {
      previo = null;
      return;
    }

    const r = seccion.getBoundingClientRect();
    const mx = e.clientX - r.left;
    const my = e.clientY - r.top;
    const ahora = performance.now();

    if (mx < 0 || my < 0 || mx > r.width || my > r.height) {
      previo = null;
      return;
    }

    if (previo) {

      const dtMs = Math.max(ahora - previo.t, 1);

      Object.keys(cuerdas).forEach((id) => {

        const g = obtenerGeometria(estado.lineas[id]);
        const rad = estado.lineas[id].angulo * Math.PI / 180;

        const nx = Math.cos(rad), ny = -Math.sin(rad);
        const dx = Math.sin(rad), dy = Math.cos(rad);

        const cx = (g.x1 + g.x2) / 2;
        const cy = (g.y1 + g.y2) / 2;

        const dAnt = (previo.x - cx) * nx + (previo.y - cy) * ny;
        const dAct = (mx - cx) * nx + (my - cy) * ny;

        if (dAnt * dAct >= 0) return;               // no cruzó

        const tr = tramoVisible(g);
        if (!tr) return;

        const s = ((mx - g.x1) * dx + (my - g.y1) * dy) / estado.longitud;
        const u0 = (s - tr[0]) / (tr[1] - tr[0]);

        if (u0 < 0 || u0 > 1) return;

        const vel = (dAct - dAnt) / dtMs * 1000;    // px/s en dirección de la normal
        const K = CONFIG_CUERDA;
        const amp = Math.sign(vel) *
          Math.min(Math.max(Math.abs(vel) * K.sensibilidad, K.ampMin), K.ampMax);

        pulsar(id, u0, amp);
      });
    }

    previo = { x: mx, y: my, t: ahora };
  });


  /* -----------------------------------------
     DIBUJAR LAS CUATRO LÍNEAS (como <path>)
  ----------------------------------------- */

  function dibujarLineas() {

    const referencias = [
      ['v1', lineas.verticales[0]],
      ['v2', lineas.verticales[1]],
      ['h1', lineas.horizontales[0]],
      ['h2', lineas.horizontales[1]]
    ];

    referencias.forEach(([id, el]) => {

      const linea = estado.lineas[id];
      const g = obtenerGeometria(linea);
      const c = cuerdas[id];
      const tr = tramoVisible(g);

      c.t0 = tr ? tr[0] : 0;
      c.t1 = tr ? tr[1] : 0;

      if (!c.activa || !tr) {
        el.setAttribute('d', `M${g.x1} ${g.y1}L${g.x2} ${g.y2}`);
        return;
      }

      const rad = linea.angulo * Math.PI / 180;
      const nx = Math.cos(rad), ny = -Math.sin(rad);
      const S = CONFIG_CUERDA.segmentos;

      const posiciones = [0];
      for (let i = 0; i <= S; i++) posiciones.push(tr[0] + (tr[1] - tr[0]) * i / S);
      posiciones.push(1);

      let d = '';

      posiciones.forEach((s, i) => {
        const o = desplazamiento(id, s);
        const x = g.x1 + (g.x2 - g.x1) * s + nx * o;
        const y = g.y1 + (g.y2 - g.y1) * s + ny * o;
        d += (i ? 'L' : 'M') + x.toFixed(2) + ' ' + y.toFixed(2);
      });

      el.setAttribute('d', d);
    });

  }


  /* -----------------------------------------
     CALCULAR INTERSECCIONES REALES

     Orden:
     v1-h1, v1-h2, v2-h1, v2-h2.
     Siguen a las cuerdas cuando vibran.
  ----------------------------------------- */

  function calcularIntersecciones() {

    const referencias = [
      ['v1', 'h1'],
      ['v1', 'h2'],
      ['v2', 'h1'],
      ['v2', 'h2']
    ];

    referencias.forEach(([idA, idB], i) => {

      const a = estado.lineas[idA];
      const b = estado.lineas[idB];

      const ga = obtenerGeometria(a);
      const gb = obtenerGeometria(b);

      const radA = a.angulo * Math.PI / 180;
      const radB = b.angulo * Math.PI / 180;

      const dxA = Math.sin(radA);
      const dyA = Math.cos(radA);

      const dxB = Math.sin(radB);
      const dyB = Math.cos(radB);

      const determinante =
        dxA * dyB - dyA * dxB;

      const punto = puntos[i];

      if (Math.abs(determinante) < 0.000001) {
        punto.style.opacity = 0;
        return;
      }

      const diferenciaX = gb.x1 - ga.x1;
      const diferenciaY = gb.y1 - ga.y1;

      const t = (
        diferenciaX * dyB -
        diferenciaY * dxB
      ) / determinante;

      let x = ga.x1 + t * dxA;
      let y = ga.y1 + t * dyA;

      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        punto.style.opacity = 0;
        return;
      }

      /* seguir la vibración de las cuerdas */
      const sA = t / estado.longitud;
      const sB = ((x - gb.x1) * dxB + (y - gb.y1) * dyB) / estado.longitud;

      const oA = desplazamiento(idA, sA);
      const oB = desplazamiento(idB, sB);

      x += Math.cos(radA) * oA + Math.cos(radB) * oB;
      y += -Math.sin(radA) * oA - Math.sin(radB) * oB;

      punto.setAttribute('cx', x);
      punto.setAttribute('cy', y);

      punto.style.opacity = 1;

    });

  }


  /* -----------------------------------------
     ANCLAS: elementos HTML pegados a una línea

     Atributos data-*:
       data-linea        v1 | v2 | h1 | h2   (requerido)
       data-posicion     fracción del alto de la pantalla a lo largo
                         de la línea (0 = centro)
       data-separacion   px de distancia a la línea (12)
       data-lado         derecha | izquierda (derecha)
       data-orientacion  legible | linea | fija (legible)
       data-giro         grados extra, positivos o negativos (0)
  ----------------------------------------- */

  const anclas = [...document.querySelectorAll('[data-linea]')];

  function actualizarAnclas() {

    anclas.forEach((el) => {

      const linea = estado.lineas[el.dataset.linea];
      if (!linea) return;

      const g = obtenerGeometria(linea);
      const px = (g.x1 + g.x2) / 2;
      const py = (g.y1 + g.y2) / 2;

      const rad = linea.angulo * Math.PI / 180;

      const dx = Math.sin(rad);
      const dy = Math.cos(rad);
      const nx = Math.cos(rad);
      const ny = -Math.sin(rad);

      const posicion = parseFloat(el.dataset.posicion);
      const separacion = parseFloat(el.dataset.separacion);
      const lado = el.dataset.lado === 'izquierda' ? -1 : 1;
      const giroExtra = parseFloat(el.dataset.giro) || 0;
      const modo = el.dataset.orientacion || 'legible';

      const along = (Number.isFinite(posicion) ? posicion : 0) * estado.alto;
      const gap = Number.isFinite(separacion) ? separacion : 12;

      const x = px + dx * along + nx * gap * lado;
      const y = py + dy * along + ny * gap * lado;

      /* ---- orientación ---- */

      let giro = 0;
      let volteado = false;

      if (modo !== 'fija') {

        giro = -linea.angulo;

        if (modo === 'legible') {

          // normaliza a [-180, 180)
          giro = ((giro % 360) + 540) % 360 - 180;

          // si quedaría de cabeza, lo voltea 180°
          if (giro > 90 || giro < -90) {
            giro += 180;
            volteado = true;
          }
        }
      }

      giro += giroExtra;

      // al voltear 180° el texto crece hacia el lado contrario,
      // se compensa para que siga pegado al mismo lado de la línea
      const tx = ((lado < 0) !== volteado) ? '-100%' : '0';
      const ty = volteado ? '-100%' : '0';

      el.style.transform =
        `translate(${Math.round(x)}px, ${Math.round(y)}px) rotate(${giro}deg) translate(${tx}, ${ty})`;

    });

  }


  /* -----------------------------------------
     RENDERIZAR TODA LA RETÍCULA
  ----------------------------------------- */

  function render() {

    dibujarLineas();
    calcularIntersecciones();
    actualizarAnclas();

  }


  /* -----------------------------------------
     INICIALIZACIÓN
  ----------------------------------------- */

  function dibujar() {

    if (!actualizarDimensiones()) return;

    render();

  }

  svg.querySelectorAll('.linea-guia').forEach(linea => {

    linea.style.fill = 'none';
    linea.style.stroke = CONFIG_RETICULA.color;
    linea.style.strokeWidth = CONFIG_RETICULA.grosor;

  });

  /* fill, stroke y r de los puntos: desde el SCSS (.punto-guia) */
  svg.querySelectorAll('.punto-guia').forEach(punto => {

    punto.style.opacity = 1;

  });

  dibujar();


  /* -----------------------------------------
     REDIMENSIONAMIENTO
  ----------------------------------------- */

  const observer = new ResizeObserver(() => {

    if (!window.__reticulaAnimando) {
      dibujar();
    }

  });

  observer.observe(seccion);

  window.addEventListener('resize', dibujar);


  return {

    svg,
    seccion,
    estado,
    lineas,
    puntos,
    observer,

    dibujar,
    render,
    actualizarDimensiones

  };

})();


/* =========================================================
   TIMELINE — RETÍCULA SVG GSAP
   Todos los tiempos vienen de ANIM.reticula
   ========================================================= */

window.__reticulaAnimando = false;

if (reticula && window.gsap) {

  const estado = reticula.estado;
  const R = A.reticula;

  let introFinal = null;       // estado de las líneas al terminar la intro
  let alTerminarIntro = null;  // acción pendiente si se baja a una sección con marco antes de que termine


  /* =====================================================
     CONFIGURACIÓN GENERAL
  ===================================================== */

  const CONFIG_ANIMACION = {

    delayInicio: 0,
    delayEntreAnimaciones: 0,
    duracion: 1,
    ease: R.ease

  };


  /* =====================================================
     CREAR TIMELINE (intro de la sección 2)
  ===================================================== */

  const tlReticula = gsap.timeline({

    paused: true,

    onStart: () => {

      window.__reticulaAnimando = true;

      reticula.observer.disconnect();

    },

    onUpdate: () => {
      reticula.render();
    },

    onComplete: () => {

      window.__reticulaAnimando = false;

      tlReticula.timeScale(1);
      reticula.actualizarDimensiones();
      reticula.render();

      reticula.observer.observe(reticula.seccion);

      // guarda el estado final para poder volver a él desde las secciones con marco
      introFinal = {};
      Object.entries(estado.lineas).forEach(([id, l]) => {
        introFinal[id] = { angulo: l.angulo, desplazamiento: l.desplazamiento };
      });

      if (alTerminarIntro) {
        const f = alTerminarIntro;
        alTerminarIntro = null;
        f();
      }
    }

  });


  /* =====================================================
     FUNCIÓN PARA AGREGAR UNA ANIMACIÓN
  ===================================================== */

  function agregarAnimacion({

    nombre,

    objetivos,

    duracion = CONFIG_ANIMACION.duracion,

    delay = CONFIG_ANIMACION.delayEntreAnimaciones,

    ease = CONFIG_ANIMACION.ease

  }) {

    const tiempoActual = tlReticula.duration();

    if (delay > 0) {

      tlReticula.to({}, {
        duration: delay
      }, tiempoActual);

    }

    const inicio = tiempoActual + delay;

    tlReticula.addLabel(nombre, inicio);

    Object.entries(objetivos).forEach(([id, propiedades]) => {

      tlReticula.to(
        estado.lineas[id],
        {

          angulo: propiedades.angulo,

          desplazamiento: propiedades.desplazamiento,

          duration: duracion,

          ease

        },
        inicio
      );

    });

    return tlReticula;

  }


  /* =====================================================
     DELAY INICIAL
  ===================================================== */

  tlReticula.to({}, {
    duration: CONFIG_ANIMACION.delayInicio
  }, 0);


  /* =====================================================
     ANIMACIONES DE LA INTRO (definidas en ANIM.reticula.intro)
  ===================================================== */
    /* ancho de la retícula en la sección 2 = ancho real del título + margen */
  const TITULO_INTRO = {
    selector: '#section_dos .title p:not(.ancla-linea)',
    margen: 100            // px entre el texto y cada línea vertical
  };

  function mitadTitulo() {
    const el = document.querySelector(TITULO_INTRO.selector);
    if (!el) return null;

    const rango = document.createRange();
    rango.selectNodeContents(el);                    // mide el texto, no la caja del párrafo

    const w = rango.getBoundingClientRect().width;
    if (!w) return null;

    return (w / 2 + TITULO_INTRO.margen) / (estado.ancho || window.innerWidth);
  }

  function margenActual() {
    const lista = R.margenIntro || [];
    return lista.find((m) => window.innerWidth <= m.hasta) || null;
  }

  R.intro.forEach((paso, i) => {

    let objetivos = paso.objetivos;

    if (i === R.intro.length - 1 && R.margenIntro) {     // último movimiento: define el tamaño final
      const sg = (id) => Math.sign(paso.objetivos[id].desplazamiento) || 1;
      const m = () => margenActual() || { v: Math.abs(paso.objetivos.v1.desplazamiento), h: Math.abs(paso.objetivos.h1.desplazamiento) };

      objetivos = {
        v1: { ...paso.objetivos.v1, desplazamiento: () => sg('v1') * m().v },
        v2: { ...paso.objetivos.v2, desplazamiento: () => sg('v2') * m().v },
        h1: { ...paso.objetivos.h1, desplazamiento: () => sg('h1') * m().h },
        h2: { ...paso.objetivos.h2, desplazamiento: () => sg('h2') * m().h }
      };
    }

    agregarAnimacion({
      nombre: 'an-0' + (i + 1),
      duracion: paso.duracion,
      delay: 0,
      ease: paso.ease || R.ease,
      objetivos
    });
  });


  /* =====================================================
     CONTROLES
  ===================================================== */

  window.tlReticula = tlReticula;
  window.reticula = reticula;


  /* =====================================================
     MARCO ALREDEDOR DE UNA CAJA (secciones 3, 4…)

     Cualquier sección que contenga una caja [data-marco]
     (o .contenido-central) recibe el marco de la retícula.
     Atributo opcional en la caja:
       data-marco-margen   px entre la caja y las líneas

     Al terminar de abrirse emite 'reticula:marco-listo'.
  ===================================================== */

  const CONFIG_MARCO = {
    selector: '[data-marco], .contenido-central',
    margen: R.margenMarco,
    espera: R.colapso.espera,
    colapso: R.colapso,
    apertura: R.apertura
  };

  const COLAPSO = {
    v1: { angulo: 0, desplazamiento: -0.05 },
    v2: { angulo: 0, desplazamiento: 0.05 },
    h1: { angulo: 90, desplazamiento: 0.05 },
    h2: { angulo: 90, desplazamiento: -0.05 }
  };

  /* valores de las líneas para dejar `margen` px alrededor de la caja de la sección idx */
  function calcularMarco(idx) {

    const sec = document.querySelectorAll('.contenedorproyectos > section')[idx];
    const caja = sec ? sec.querySelector(CONFIG_MARCO.selector) : null;

    if (!caja) {
      console.warn('No se encontró la caja del marco en la sección', idx);
      return null;
    }

    // medido contra su propia sección: no depende del scroll actual
    const base = sec.getBoundingClientRect();
    const r = caja.getBoundingClientRect();
    const mm = parseFloat(caja.dataset.marcoMargen);
    const m = Number.isFinite(mm) ? mm : CONFIG_MARCO.margen;
    const W = estado.ancho;
    const H = estado.alto;

    const izq = r.left - base.left - m;
    const der = r.right - base.left + m;
    const arr = r.top - base.top - m;
    const aba = r.bottom - base.top + m;

    return {
      v1: { angulo: 0, desplazamiento: (izq - W / 2) / W },
      v2: { angulo: 0, desplazamiento: (der - W / 2) / W },
      h1: { angulo: 90, desplazamiento: (H / 2 - arr) / H },
      h2: { angulo: 90, desplazamiento: (H / 2 - aba) / H }
    };
  }

  let tlSec = null;
  let marcoActual = null;   // índice de la sección cuyo marco está activo
  let seccionActual = 0;    // sección en la que está el usuario ahora mismo

  // índices de las secciones (≥ 2) que tienen una caja de marco
  const marcos = new Set(
    [...document.querySelectorAll('.contenedorproyectos > section')]
      .map((s, i) => (s.querySelector(CONFIG_MARCO.selector) ? i : -1))
      .filter((i) => i >= 2)
  );

  function nuevaTl() {
    if (tlSec) tlSec.kill();
    tlSec = gsap.timeline({ onUpdate: () => reticula.render() });
    return tlSec;
  }

  /* añade una fase: las 4 líneas animan a la vez, después de la anterior */
  function fase(tl, objetivos, { duracion, ease }, hueco = 0) {

    Object.entries(objetivos).forEach(([id, o], i) => {

      tl.to(
        estado.lineas[id],
        {
          angulo: o.angulo,
          desplazamiento: o.desplazamiento,
          duration: duracion,
          ease
        },
        i === 0 ? `+=${hueco}` : '<'
      );

    });
  }

  function irAMarco(idx) {

    const lanzar = () => {

      // el usuario ya abandonó esta sección: no se abre el marco
      if (seccionActual !== idx) return;

      reticula.actualizarDimensiones();

      const marco = calcularMarco(idx);
      const tl = nuevaTl();

      marcoActual = idx;

      fase(tl, COLAPSO, CONFIG_MARCO.colapso, CONFIG_MARCO.espera);

      if (marco) {
        fase(tl, marco, CONFIG_MARCO.apertura, CONFIG_MARCO.apertura.hueco);
      }

      // al terminar, se vuelve a medir con la sección ya visible y se ajusta al píxel
      tl.add(() => {

        reticula.actualizarDimensiones();

        const m2 = calcularMarco(idx);

        if (m2) {
          Object.entries(m2).forEach(([id, o]) => Object.assign(estado.lineas[id], o));
          reticula.render();
        }

        // el tubo (y todo lo que dependa del marco) arranca desde aquí
        window.dispatchEvent(
          new CustomEvent('reticula:marco-listo', { detail: { seccion: idx } })
        );
      });
    };

    // si la intro aún corre, la acelera y encadena el marco al terminar
    if (tlReticula.isActive() || window.__reticulaAnimando) {
      tlReticula.timeScale(R.aceleracionIntro);
      alTerminarIntro = lanzar;
    } else {
      lanzar();
    }
  }

  function volverAIntro() {

    // la intro todavía no terminó: se cancela el marco pendiente y sigue normal
    if (!introFinal) {
      alTerminarIntro = null;
      tlReticula.timeScale(1);
      return;
    }

    marcoActual = null;

    const tl = nuevaTl();

    fase(tl, COLAPSO, { duracion: R.volver.colapso, ease: R.ease }, CONFIG_MARCO.espera);
    fase(tl, introFinal, { duracion: R.volver.apertura, ease: R.ease }, R.volver.hueco);
  }

  /* si cambia el tamaño de la ventana con un marco activo, lo recalcula */
  window.addEventListener('resize', () => {

    const m = margenActual();

    if (!introFinal || !m || tlReticula.isActive() || window.__reticulaAnimando) return;

    const sg = (id) => Math.sign(introFinal[id].desplazamiento) || 1;

    introFinal.v1.desplazamiento = sg('v1') * m.v;
    introFinal.v2.desplazamiento = sg('v2') * m.v;
    introFinal.h1.desplazamiento = sg('h1') * m.h;
    introFinal.h2.desplazamiento = sg('h2') * m.h;

    if (seccionActual === 1 && marcoActual === null) {
      Object.keys(introFinal).forEach((id) => { estado.lineas[id].desplazamiento = introFinal[id].desplazamiento; });
      reticula.actualizarDimensiones();
      reticula.render();
    }
  });
    window.addEventListener('resize', () => {

    if (!introFinal || tlReticula.isActive() || window.__reticulaAnimando) return;

    const m = mitadTitulo();
    if (!m) return;

    introFinal.v1.desplazamiento = Math.sign(introFinal.v1.desplazamiento) * m;
    introFinal.v2.desplazamiento = Math.sign(introFinal.v2.desplazamiento) * m;

    // si estás viendo la sección 2, las líneas se ajustan en vivo
    if (seccionActual === 1 && marcoActual === null) {
      estado.lineas.v1.desplazamiento = introFinal.v1.desplazamiento;
      estado.lineas.v2.desplazamiento = introFinal.v2.desplazamiento;
      reticula.actualizarDimensiones();
      reticula.render();
    }
  });

  /* utilidades para depurar desde la consola */
  window.__marco = {
    calcularMarco,
    irAMarco,
    marcos,
    get actual() { return marcoActual; }
  };


  /* =====================================================
     CINTA INFINITA: las líneas horizontales van a los bordes
     de la cinta y luego toda la cuadrícula se desvanece.

     Se dispara con el evento 'tubo:listo' (el tubo ya apareció).
  ===================================================== */

  const CONFIG_CINTA = {
    selector: '[data-cinta]',
    margen: 0,                  // px entre el borde de la cinta y las líneas
    mover: R.cinta.mover,       // las horizontales viajan a los bordes de la cinta
    ocultar: R.cinta.ocultar    // tras llegar, la cuadrícula se desvanece
  };

  // índice de la sección que contiene la cinta (-1 si no hay)
  const idxCinta = [...document.querySelectorAll('.contenedorproyectos > section')]
    .findIndex((s) => s.querySelector(CONFIG_CINTA.selector));

  let cintaHecha = false;   // la cuadrícula ya terminó su ciclo en la sección de la cinta

  /* posición de las dos líneas horizontales para quedar sobre los bordes de la cinta */
  function calcularCinta(idx) {

    const sec = document.querySelectorAll('.contenedorproyectos > section')[idx];
    const caja = sec ? sec.querySelector(CONFIG_CINTA.selector) : null;

    if (!caja) return null;

    const base = sec.getBoundingClientRect();
    const r = caja.getBoundingClientRect();
    const m = CONFIG_CINTA.margen;
    const H = estado.alto;

    const arr = r.top - base.top - m;
    const aba = r.bottom - base.top + m;

    return {
      h1: { angulo: 90, desplazamiento: (H / 2 - arr) / H },
      h2: { angulo: 90, desplazamiento: (H / 2 - aba) / H }
    };
  }

  function irACinta() {

    if (idxCinta === -1 || cintaHecha || marcoActual !== idxCinta) return;

    reticula.actualizarDimensiones();

    const obj = calcularCinta(idxCinta);
    if (!obj) return;

    // si el marco todavía se está abriendo, la fase se encadena al final
    const tl = (tlSec && tlSec.isActive()) ? tlSec : nuevaTl();

    fase(tl, obj, CONFIG_CINTA.mover, 0);

    tl.to(reticula.svg, {
      opacity: 0,
      duration: CONFIG_CINTA.ocultar.duracion,
      ease: 'power1.inOut'
    }, `+=${CONFIG_CINTA.ocultar.espera}`);

    tl.add(() => {
      cintaHecha = true;
      reticula.svg.dataset.activa = '0';
    });
  }

  window.addEventListener('tubo:listo', irACinta);


  /* =====================================================
     VISIBILIDAD Y NAVEGACIÓN ENTRE SECCIONES
     (índices: 0 = escena, 1 = sección 2, 2+ = secciones con marco)
  ===================================================== */

  gsap.set(reticula.svg, { opacity: 0 });
  reticula.svg.dataset.activa = '0';

  let introReproducida = false;

  window.addEventListener('secciones:cambio', (e) => {

    const { seccion } = e.detail || {};
    const previa = seccionActual;

    seccionActual = seccion;

    if (seccion === previa) return;

    // al avanzar más allá de la cinta, la cuadrícula da por terminado su ciclo
    if (idxCinta !== -1 && seccion > idxCinta) {
      if (tlSec) tlSec.kill();
      marcoActual = null;
      cintaHecha = true;
    }

    // salir de la sección de la cinta antes de que la secuencia termine: se repite al volver
    if (previa === idxCinta && seccion !== idxCinta && !cintaHecha) {
      if (tlSec) tlSec.kill();
      marcoActual = null;
    }

    // al volver a una sección anterior a la cinta, la secuencia vuelve a ser posible
    if (idxCinta !== -1 && seccion < idxCinta) cintaHecha = false;

    // en la sección de la cinta la cuadrícula ya terminó su ciclo: no reaparece
    const visible = (seccion === 1 || (marcos.has(seccion) && !(seccion === idxCinta && cintaHecha)));

    reticula.svg.dataset.activa = visible ? '1' : '0';

    // al volver a una sección con marco desde una posterior, las líneas parten de la cruz
    // (así no se ve un destello de la posición anterior antes de que colapsen)
    if (visible && marcos.has(seccion) && seccion < previa) {
      if (tlSec) tlSec.kill();
      Object.entries(COLAPSO).forEach(([id, o]) => Object.assign(estado.lineas[id], o));
      reticula.render();
    }

    gsap.to(reticula.svg, {
      opacity: visible ? 1 : 0,
      duration: R.fade,
      overwrite: 'auto'
    });

    if (seccion === 1) {

      if (!introReproducida) {
        introReproducida = true;
        tlReticula.restart();
      } else if (marcoActual !== null) {
        volverAIntro();
      }

    } else if (marcos.has(seccion)) {

      if (marcoActual !== seccion && !(seccion === idxCinta && cintaHecha)) irAMarco(seccion);

    }
  });

}

/* =========================================================
   Párrafo anclado a una esquina de la retícula (sección 2)
   La esquina se elige por posición en pantalla, no por número de punto.
   data-esquina: "sup-izq" | "sup-der" | "inf-izq" | "inf-der"
   ========================================================= */
{
  const AJUSTE = {
    separacionX: 1.8,   // distancia horizontal al punto (vw)
    separacionY: 1.5,   // distancia vertical al punto (vw)
  };

  const svg = document.querySelector('.reticula-svg');
  const puntos = svg ? [...svg.querySelectorAll('.punto-guia')] : [];
  const parrafo = document.querySelector('[data-esquina].ancla-linea');
  const seccion = parrafo ? parrafo.closest('section') : null;

  if (svg && puntos.length >= 4 && parrafo && seccion) {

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
      if (x1 - x0 < 50 || y1 - y0 < 50) return null;   // retícula aún sin colocar
      return {
        'sup-izq': { x: x0, y: y0 }, 'sup-der': { x: x1, y: y0 },
        'inf-izq': { x: x0, y: y1 }, 'inf-der': { x: x1, y: y1 },
      };
    };

    const actualizar = () => {
      const e = esquinas();
      const p = e && e[parrafo.dataset.esquina];
      if (!p) return;

      const padre = (parrafo.offsetParent || document.body).getBoundingClientRect();
      const dx = (innerWidth * AJUSTE.separacionX) / 100;
      const dy = (innerWidth * AJUSTE.separacionY) / 100;
      const [vert, horiz] = parrafo.dataset.esquina.split('-');   // 'inf' | 'sup', 'der' | 'izq'

      // lado del punto donde queda el texto (si no se indica, se usa el de antes)
      const h = parrafo.dataset.h || (horiz === 'der' ? 'izq' : 'der');      // 'izq' | 'der'
      const v = parrafo.dataset.v || (vert === 'inf' ? 'abajo' : 'arriba');  // 'arriba' | 'abajo'

      if (h === 'izq') {            // el texto queda a la izquierda del punto
        parrafo.style.left = 'auto';
        parrafo.style.right = (padre.right - (p.x - dx)) + 'px';
        parrafo.style.textAlign = 'right';
      } else {                      // el texto queda a la derecha del punto
        parrafo.style.right = 'auto';
        parrafo.style.left = (p.x - padre.left + dx) + 'px';
        parrafo.style.textAlign = 'left';
      }

      if (v === 'abajo') {          // el texto queda debajo del punto
        parrafo.style.bottom = 'auto';
        parrafo.style.top = (p.y - padre.top + dy) + 'px';
      } else {                      // el texto queda encima del punto
        parrafo.style.top = 'auto';
        parrafo.style.bottom = (padre.bottom - (p.y - dy)) + 'px';
      }
    };

    // solo trabaja mientras la sección 2 está en pantalla
    let raf = 0;
    const bucle = () => { actualizar(); raf = requestAnimationFrame(bucle); };

    new IntersectionObserver(([en]) => {
      if (en.isIntersecting) { if (!raf) bucle(); }
      else { cancelAnimationFrame(raf); raf = 0; }
    }).observe(seccion);

    actualizar();
  }
}

/* =========================================================
   BARRA DE PROGRESO (#progress-bar)
   Cuenta cada paso: los de la cámara en la escena y las secciones
   ========================================================= */

(function () {

  const barra = document.getElementById('progress-bar');
  if (!barra) return;

  function totalPasos() {
    return window.scrollSecciones ? window.scrollSecciones.pasos.length : 1;
  }

  function actualizar(paso) {
    const total = totalPasos();
    barra.style.height = (total > 1 ? (paso / (total - 1)) * 100 : 0) + '%';
  }

  actualizar(0);

  window.addEventListener('secciones:cambio', (e) => {
    actualizar(e.detail.paso);
  });

})();
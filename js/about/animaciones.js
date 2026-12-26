/* =========================================================
   ANIMACIONES — CONFIGURACIÓN CENTRAL (página About me)

   Cargar como script CLÁSICO, antes de los módulos:
     <script src="../js/about/animaciones.js"></script>

   Todos los tiempos están en segundos, salvo los marcados (ms).
   Los índices de sección empiezan en 0:
     0 = sec 1 (escena)   1 = sec 2   2 = sec 3   3 = sec 4 (tubo cara 0)
     4 = sec 5            5 = sec 6   6 = sec 7   7 = sec 8 (cristal roto)
     8 = sec 9 (esferas)  9 = sec 10 (embudo)     10 = sec 11 (tubo de cristal)
     11 = sec 12 (monedas)                        12 = footer

   Los pares ('3-4') son siempre "menor-mayor" y valen en ambos sentidos.
   ========================================================= */

(function () {

  const ANIM = {

    /* ---------------------------------------------------
       1. SCROLL: ritmo del paso entre secciones
    --------------------------------------------------- */
    scroll: {

      bloqueoSeccion: 900,      // ms bloqueados tras un scroll con desplazamiento
      bloqueoEscena: 1400,      // ms bloqueados tras mover la cámara de la escena
      retardoVuelta: 600,       // ms (regreso en la escena)
      retardoAuto: 400,         // ms (paso automático de cámara)
      silencioRueda: 140,       // ms sin rueda para desbloquear
      umbralRueda: 10,
      umbralTactil: 50,

      /* pares que cambian de sección sin desplazamiento visible
         (el par '11-12' = sec 12 ↔ footer no está: ese sí se desplaza con scroll suave) */
      transicionesSinScroll: ['1-2', '2-3', '3-4', '4-5', '5-6', '6-7', '7-8', '8-9', '9-10', '10-11'],
      retardoSinScroll: 700,    // ms de espera por defecto (salen los textos)

      /* ajuste por par: espera = ms antes de saltar, bloqueo = ms mínimos
         sin aceptar otro gesto (debe cubrir la animación de la retícula/tubo) */
      pares: {
        '1-2': { espera: 700, bloqueo: 2400 },   // sec 2 ↔ sec 3 (abre/cierra marco)
        '2-3': { espera: 700, bloqueo: 2400 },   // sec 3 ↔ sec 4 (marco del tubo)
        '3-4': { espera: 0, bloqueo: 1400 },   // el tubo gira (1.2 s)
        '4-5': { espera: 0, bloqueo: 1400 },
        '5-6': { espera: 0, bloqueo: 1400 },
        '6-7': { espera: 0, bloqueo: 1500 },   // sec 7 ↔ sec 8 (el plano se expande / contrae)
        '7-8': { espera: 0, bloqueo: 2000 },   // sec 8 ↔ sec 9 (el cristal pasa a esferas)
        '8-9': { espera: 0, bloqueo: 2200 },   // sec 9 ↔ sec 10 (las esferas caen y sube el embudo)
        '9-10': { espera: 0, bloqueo: 2400 },  // sec 10 ↔ sec 11 (la cámara baja al tubo)
        '10-11': { espera: 0, bloqueo: 2400 }  // sec 11 ↔ sec 12 (la cámara baja al final del tubo)
      }
    },

    /* ---------------------------------------------------
       2. RETÍCULA (líneas)
    --------------------------------------------------- */
    reticula: {

      ease: 'power2.inOut',
      fade: 0.4,                // aparición / desaparición del SVG al cambiar de sección
      aceleracionIntro: 3,      // si se salta la intro, corre x3

      /* intro de la sección 2 (tres movimientos seguidos) */
      intro: [
        {
          duracion: 1, objetivos: {
            v1: { angulo: 0, desplazamiento: -0.05 },
            v2: { angulo: 0, desplazamiento: 0.05 },
            h1: { angulo: 90, desplazamiento: 0.05 },
            h2: { angulo: 90, desplazamiento: -0.05 }
          }
        },
        {
          duracion: 1.2, objetivos: {
            v1: { angulo: 90, desplazamiento: -0.167 },
            v2: { angulo: 90, desplazamiento: 0.167 },
            h1: { angulo: 180, desplazamiento: -0.334 },
            h2: { angulo: 180, desplazamiento: 0.334 }
          }
        },
        {
          duracion: 1.2, objetivos: {
            v1: { angulo: 180, desplazamiento: -0.3 },
            v2: { angulo: 180, desplazamiento: 0.3 },
            h1: { angulo: 270, desplazamiento: -0.27 },
            h2: { angulo: 270, desplazamiento: 0.27 }
          }
        }
      ],

      /* px entre el título de la sección 2 y las líneas
         x = a los lados · y = arriba y abajo
         se usa el primer corte cuyo `hasta` es mayor o igual al ancho de la ventana */
      margenIntro: [
        { hasta: 480,      x: 30,  y: 40 },
        { hasta: 768,      x: 30,  y: 40 },
        { hasta: 1024,     x: 60,  y: 60 },
        { hasta: Infinity, x: 100, y: 80 }
      ],

      /* marco alrededor de una caja (secciones 3 y 4) */
      margenMarco: 15,          // px entre líneas y caja
      colapso: { espera: 0.35, duracion: 1.4, ease: 'power2.inOut' },   // fase 1: se cierran en cruz
      apertura: { hueco: 0.15, duracion: 1.8, ease: 'power3.inOut' },   // fase 2: se abren al marco

      /* volver del marco a la intro (de la sec 3 a la sec 2) */
      volver: { colapso: 1.1, apertura: 1.8, hueco: 0.1 },

      /* líneas horizontales hacia la cinta y desvanecido de la cuadrícula */
      cinta: {
        mover: { duracion: 0.7, ease: 'power3.inOut' },
        ocultar: { espera: 0.3, duracion: 0.4 }
      }
    },

    /* ---------------------------------------------------
       3. TUBO
    --------------------------------------------------- */
    tubo: {

      /* entra cuando la retícula emite 'reticula:marco-listo'.
         respaldo = segundos máximos de espera si ese evento no llega */
      entrada: { duracion: 1.4, ease: 'power3.out', giro: 60, escala: 0.9, respaldo: 6 },

      /* sale al abandonar el grupo de secciones del tubo */
      salida: { duracion: 0.6, ease: 'power2.in', giro: -40, escala: 0.94 },

      /* giro de una cara a la siguiente */
      giro: { duracion: 1.2, ease: 'power3.inOut' },

      /* al pasar de la última cara al footer se pausa (conserva cara y giro);
         al volver, reanuda donde se quedó, sin repetir la entrada */
      pausa: { duracion: 0.4, ease: 'power2.inOut' },
      reanudar: { duracion: 0.4, ease: 'power2.out' },

      /* en las secciones con data-tubo-expandir, la cara actual crece hasta
         cubrir toda la pantalla (fondo). margen > 1 = sobra un poco en los bordes */
      fondo: {
        expandir: { duracion: 1.2, ease: 'power3.inOut' },
        contraer: { duracion: 0.9, ease: 'power3.inOut' },
        margen: 1.02
      }
    },

    /* ---------------------------------------------------
       4. CINTA INFINITA
    --------------------------------------------------- */
    cinta: {

      visiblesEn: [2, 3, 4, 5, 6],   // fuera de estas secciones: visibility hidden
      velocidad: 110,                // px por segundo

      apertura: { delay: 0.1, duracion: 0.9, ease: 'power3.inOut' },
      cierre: { duracion: 0.6, ease: 'power2.in', ocultarTras: 0.7 },   // ocultarTras en ms

      /* al ir al footer se congela (conserva palabra y posición); al volver, sigue donde estaba */
      pausa: { duracion: 0.4, ease: 'power2.inOut' },
      reanudar: { duracion: 0.4, ease: 'power2.out' },

      /* cambio de palabra al girar el tubo */
      palabra: {
        salida: { duracion: 0.35, ease: 'power2.in', stagger: 0.02, y: -160 },
        entrada: { duracion: 0.5, ease: 'power3.out', stagger: 0.02, y: 160 }
      }
    },

    /* ---------------------------------------------------
       5. TEXTOS Y LOGO
    --------------------------------------------------- */
    textos: {

      /* entrada por defecto (se puede pisar con data-* en el HTML) */
      defecto: { tipo: 'letras', velocidad: 0.3, delay: 0, stagger: 0.05, distancia: 30, ease: 'back.out(1.7)' },

      /* salida de los elementos con data-salida */
      salida: { ease: 'power2.in', staggerMax: 0.04 },
      regreso: { delay: 0.3 }          // espera por defecto al volver a entrar
    },

    logo: {
      selector: '.logo img',
      desde: 2,
      alternativo: '../src/img/logoazul.svg',
      fade: 0.25,
      porSeccion: {
        7: '../src/img/logoblanco.svg',    // sección 8 (fondo azul)
        8: '../src/img/logoazul.svg',      // sección 9 (fondo blanco)
        9: '../src/img/logoazul.svg',      // sección 10 (embudo, fondo claro)
        10: '../src/img/logoazul.svg',     // sección 11 (tubo)
        11: '../src/img/logoazul.svg',     // sección 12 (monedas)
        12: '../src/img/logoblanco.svg'    // footer
      }
    },

    nav: {
      fondoEn: [7, 8, 9, 10, 11, 12]   // secciones 8 a 12 + footer
    },

    /* ---------------------------------------------------
       6. CRISTAL ROTO + ESFERAS (secciones 8 y siguientes)
       Todo es opcional: lo que no pongas aquí usa los valores por defecto de cristalabout.js
       (la cantidad de esferas ya no se configura: hay una por cada fragmento del cristal;
        ajustes disponibles, por ejemplo: nube.colorFondo, nube.probCristal, fragmentos)
    --------------------------------------------------- */
    cristal: {}

  };


  /* ---------------------------------------------------
     TIEMPOS DERIVADOS (solo lectura, para ajustar los
     data-delay del HTML sin hacer cuentas)
  --------------------------------------------------- */
  const R = ANIM.reticula;

  ANIM.tiempos = {
    intro: R.intro.reduce((s, p) => s + p.duracion, 0),
    marco: R.colapso.espera + R.colapso.duracion + R.apertura.hueco + R.apertura.duracion
  };

  ANIM.resumen = function () {
    const T = ANIM.tiempos;
    console.table({
      'intro retícula (sec 2)': T.intro.toFixed(2) + ' s',
      'marco retícula (sec 3 / 4)': T.marco.toFixed(2) + ' s',
      'los textos de la sec 3 deberían entrar a partir de': (ANIM.scroll.pares['1-2'].espera / 1000 + T.marco).toFixed(2) + ' s'
    });
  };

  /* ---------------------------------------------------
     PAUSA DE ESCENAS EN EL PIE DE PÁGINA
  --------------------------------------------------- */
  const FOOTER = 12;

  window.conPausaEnFooter = function (alCambiar, { pausar, reanudar }) {
    let ultima = 0;
    let congelada = false;

    window.addEventListener('secciones:cambio', (e) => {
      const { seccion } = e.detail;

      if (seccion === FOOTER) {
        if (!congelada) { congelada = true; pausar(); }
        return; // la escena no se entera del footer
      }

      if (congelada) { congelada = false; reanudar(); }

      if (seccion === ultima) return; // al volver no repite la transición
      ultima = seccion;
      alCambiar(e);
    });
  };

  /* ---------------------------------------------------
     CENTRADO DE LA RETÍCULA CON EL TÍTULO (sección 2)
  --------------------------------------------------- */
  const peso = { v: 0 };   // 1 = corrección activa

  // se registra de inmediato para no perder el primer cambio de sección
  window.addEventListener('secciones:cambio', (e) => {
    const v = e.detail.seccion === 1 ? 1 : 0;
    if (window.gsap) {
      gsap.to(peso, { v, duration: 0.6, ease: 'power2.inOut', overwrite: true });
    } else {
      peso.v = v;
    }
  });

  // GSAP y los elementos se usan cuando la página ya cargó
  document.addEventListener('DOMContentLoaded', () => {
    const seccion = document.querySelector('#section_dos');
    const svg = document.querySelector('.reticula-svg');
    if (!seccion || !svg || !window.gsap) return;

    const titulo = seccion.querySelector('.title > p:first-child');
    const h1 = svg.querySelector('#linea-h1');
    const h2 = svg.querySelector('#linea-h2');
    const grupos = svg.querySelectorAll('.grupo-horizontal, .grupo-puntos');
    let activo = false;

    const centroLinea = (linea) => {
      const b = linea.getBBox();
      return b.y + b.height / 2;
    };

    gsap.ticker.add(() => {
      if (peso.v === 0 || !h1.getAttribute('d') || !h2.getAttribute('d')) {
        if (activo) {
          grupos.forEach(g => g.removeAttribute('transform'));
          activo = false;
        }
        return;
      }

      const m = svg.getScreenCTM();
      if (!m) return;

      // centro del título dentro de su sección (no le afecta el scroll)
      const t = titulo.getBoundingClientRect();
      const s = seccion.getBoundingClientRect();
      const centroTitulo = t.top - s.top + t.height / 2;

      // punto medio entre h1 y h2, en píxeles de pantalla
      const centroLineas = ((centroLinea(h1) + centroLinea(h2)) / 2) * m.d + m.f;

      const dy = (centroTitulo - centroLineas) * peso.v;

      grupos.forEach(g => g.setAttribute('transform', `translate(0 ${dy / m.d})`));
      activo = true;
    });
  });

  window.ANIM = ANIM;

})();
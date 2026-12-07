/* =========================================================
   PANEL DE AJUSTES (cristales + luz de la escena)
   Uso, en tuboabout.js:   import './panelCristal.js';
   Requiere window.tuboAbout.portales y ./utilesPortal.js
   ========================================================= */

import { aplicarCristales, aplicarLuces, CRISTALES, LUCES } from './utilesPortal.js';

/* Si tu alCargar YA pasa ajustes a aplicarCristales, cópialos aquí
   (por índice de escena) para que el panel parta de ellos.
   Ejemplo: { 0: { panel: { roughness: 0.22 } } } */
const INICIALES = {};

const CLAVE = 'panelCristal_v1';

// Copia de los valores de BASE (utilesPortal.js no la exporta)
const BASE = {
  transmission: 1, roughness: 0.1, thickness: 0.3, ior: 1.45,
  attenuationColor: '#cfdcff', attenuationDistance: 4, clearcoat: 0.5,
  envMapIntensity: 1.2, dispersion: 0, doble: false, color: '#ffffff',
  clearcoatRoughness: 0.08, aberracion: 0, desenfoque: 0, distorsion: 0,
  escalaDistorsion: 0.5, muestras: 6,
  rim: { color: '#ffffff', intensidad: 1, potencia: 2.5 },
  degradado: { arriba: '#ffffff', abajo: '#9db2ff', fuerza: 0 }
};

// [ruta, etiqueta, min, max, paso]  |  sin min = color o casilla
const CONTROLES = [
  ['roughness', 'Rugosidad', 0, 1, 0.01],
  ['transmission', 'Transmisión', 0, 1, 0.01],
  ['thickness', 'Grosor', 0, 2, 0.01],
  ['ior', 'Refracción (IOR)', 1, 2.33, 0.01],
  ['attenuationDistance', 'Distancia de tinte', 0.05, 6, 0.05],
  ['envMapIntensity', 'Reflejos', 0, 4, 0.05],
  ['clearcoat', 'Brillo superior', 0, 1, 0.01],
  ['clearcoatRoughness', 'Rugosidad del brillo', 0, 1, 0.01],
  ['dispersion', 'Dispersión', 0, 1, 0.01],
  ['aberracion', 'Aberración cromática', 0, 1, 0.01],
  ['desenfoque', 'Desenfoque', 0, 1, 0.01],
  ['distorsion', 'Distorsión', 0, 1, 0.01],
  ['escalaDistorsion', 'Escala distorsión', 0.05, 2, 0.05],
  ['muestras', 'Muestras (calidad)', 1, 12, 1],
  ['rim.intensidad', 'Borde: intensidad', 0, 4, 0.05],
  ['rim.potencia', 'Borde: potencia', 0.5, 6, 0.1],
  ['degradado.fuerza', 'Luz interna', 0, 1, 0.01],
  ['color', 'Color'],
  ['attenuationColor', 'Color del tinte'],
  ['rim.color', 'Color del borde'],
  ['degradado.arriba', 'Degradado arriba'],
  ['degradado.abajo', 'Degradado abajo'],
  ['doble', 'Doble cara']
];


// Vidrio muy transparente, basado en tu ejemplo de React
const CLARO = {
  color: '#ffffff', transmission: 1, roughness: 0, thickness: 0.15, ior: 1.5,
  attenuationDistance: 6, clearcoat: 1, clearcoatRoughness: 0.5, envMapIntensity: 1.6,
  aberracion: 0.6, desenfoque: 0.08, distorsion: 0, doble: true,
  rim: { intensidad: 0.6, potencia: 4 }, degradado: { fuerza: 0 }
};

/* ---------- utilidades ---------- */

const leer = (o, ruta) => ruta.split('.').reduce((a, k) => a?.[k], o);

function escribir(o, ruta, valor) {
  const partes = ruta.split('.');
  const ultima = partes.pop();
  partes.reduce((a, k) => (a[k] ??= {}), o)[ultima] = valor;
}

function mezclar(a = {}, b = {}) {
  const r = { ...a };
  for (const [k, v] of Object.entries(b)) {
    r[k] = v && typeof v === 'object' ? mezclar(r[k], v) : v;
  }
  return r;
}

function crear(tag, props = {}, ...hijos) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...hijos);
  return el;
}


/* ---------- estado ---------- */

let guardado = {};
try { guardado = JSON.parse(localStorage.getItem(CLAVE)) || {}; } catch { /* vacío */ }

let escena = 0;
let tipo = 'panel';

const originales = {};      // valores de luz/exposición antes de tocarlos
const aplicados = new Map(); // índice -> modelo que ya recibió lo guardado

const estado = (i = escena) => (guardado[i] ??= { cristal: {}, escena: {} });
const ajustes = (i) => mezclar(INICIALES[i], estado(i).cristal);
const portales = () => window.tuboAbout?.portales;

function guardar() {
  try { localStorage.setItem(CLAVE, JSON.stringify(guardado)); } catch { /* sin almacenamiento */ }
}


/* ---------- aplicar ---------- */

function redibujar(i, conCristales) {
  const p = portales();
  if (!p) return;

  const modelo = p.escenas[i]?.modelo;
  if (conCristales && modelo) {
    aplicarCristales(modelo, ajustes(i));
    if (estado(i).luces) aplicarLuces(modelo, estado(i).luces);
  }

  moverDirectas(i);
  p.aplicar(i);
  moverDirectas(i);
}

// Luces directas que ya existan en la escena de three.js
function directas(i) {
  let raiz = portales()?.escenas[i]?.modelo;
  const lista = [];
  if (!raiz) return lista;

  while (raiz.parent) raiz = raiz.parent;
  raiz.traverse((o) => { if (o.isDirectionalLight || o.isPointLight || o.isSpotLight) lista.push(o); });
  return lista;
}

function moverDirectas(i) {
  const movidas = estado(i).directas || {};
  directas(i).forEach((luz, n) => { if (movidas[n]) luz.position.fromArray(movidas[n]); });
}

let espera = null;
let pendienteCristal = false;

// Agrupa los movimientos del slider para no recrear materiales en cada píxel
function programar(conCristales) {
  pendienteCristal ||= conCristales;
  if (espera) return;

  const i = escena;
  espera = setTimeout(() => {
    redibujar(i, pendienteCristal);
    espera = null;
    pendienteCristal = false;
    guardar();
  }, 60);
}

// Parámetros numéricos de la escena: exposicion, entorno.*, luz.*
function rutasEscena(cfg) {
  const rutas = ['exposicion'];
  for (const grupo of ['entorno', 'luz']) {
    for (const [k, v] of Object.entries(cfg[grupo] || {})) {
      if (typeof v === 'number') rutas.push(`${grupo}.${k}`);
    }
  }
  return rutas;
}

// Espera a que carguen las escenas y repone lo guardado
function vigilar() {
  const p = portales();
  if (!p) return;

  let cambio = false;

  p.config.escenas.forEach((cfg, i) => {
    if (!originales[i]) {
      originales[i] = {};
      rutasEscena(cfg).forEach((r) => { originales[i][r] = leer(cfg, r); });
      cambio = true;
    }

    const modelo = p.escenas[i]?.modelo;
    if (!modelo || aplicados.get(i) === modelo) return;

    aplicados.set(i, modelo);
    Object.entries(estado(i).escena).forEach(([r, v]) => escribir(cfg, r, v));

    const hayCambios = Object.keys(estado(i).cristal).length || Object.keys(estado(i).escena).length
      || estado(i).luces || estado(i).directas;
    if (hayCambios) redibujar(i, true);
    cambio = true;
  });

  if (cambio) pintar();
}


/* ---------- interfaz ---------- */

const estilos = crear('style', { textContent: `
  #pc { position: fixed; top: 12px; right: 12px; z-index: 99999; width: 290px;
    max-height: calc(100vh - 24px); display: flex; flex-direction: column;
    background: rgba(255,255,255,.94); color: #14205c; border: 1px solid #cfd9ff;
    border-radius: 12px; box-shadow: 0 8px 30px rgba(30,50,160,.18);
    font: 12px/1.3 system-ui, sans-serif; cursor: auto; }
  #pc header { display: flex; justify-content: space-between; align-items: center; padding: 8px 12px; }
  #pc .cuerpo { overflow-y: auto; padding: 0 12px 12px; overscroll-behavior: contain; }
  #pc.cerrado .cuerpo { display: none; }
  #pc h4 { margin: 12px 0 6px; font-size: 11px; text-transform: uppercase; color: #3350ff; }
  #pc label { display: grid; grid-template-columns: 1fr 100px 36px; gap: 6px; align-items: center; margin: 4px 0; }
  #pc input[type=range] { width: 100%; accent-color: #3350ff; }
  #pc select, #pc button, #pc textarea { font: inherit; color: inherit; background: #eef2ff;
    border: 1px solid #cfd9ff; border-radius: 6px; padding: 5px 8px; }
  #pc select, #pc textarea { width: 100%; box-sizing: border-box; }
  #pc button { cursor: pointer; }
  #pc .botones { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
`});

const cuerpo = crear('div', { className: 'cuerpo' });
const plegar = crear('button', { textContent: '–', title: 'Plegar / abrir' });
const panel = crear('div', { id: 'pc' },
  crear('header', {}, crear('strong', { textContent: 'Ajustes de cristal' }), plegar),
  cuerpo
);

plegar.onclick = () => {
  plegar.textContent = panel.classList.toggle('cerrado') ? '+' : '–';
};

// Evita que el panel mueva el tubo o entre al portal
['pointerdown', 'pointerup', 'pointermove', 'mousedown', 'mouseup', 'click',
  'wheel', 'touchstart', 'touchmove', 'touchend', 'keydown']
  .forEach((ev) => panel.addEventListener(ev, (e) => e.stopPropagation()));

function fila(etiqueta, valor, [min, max, paso], alCambiar) {
  const salida = crear('output');
  let input;

  if (typeof valor === 'boolean') {
    input = crear('input', { type: 'checkbox', checked: valor });
    input.onchange = () => alCambiar(input.checked);
  } else if (typeof valor === 'string') {
    input = crear('input', { type: 'color', value: valor });
    input.oninput = () => alCambiar(input.value);
  } else {
    // min, max y step deben asignarse antes que value
    input = crear('input', { type: 'range', min, max, step: paso });
    input.value = valor;
    salida.textContent = valor;
    input.oninput = () => {
      salida.textContent = input.value;
      alCambiar(Number(input.value));
    };
  }

  return crear('label', {}, crear('span', { textContent: etiqueta }), input, salida);
}

function selector(opciones, actual, alCambiar) {
  const s = crear('select', {}, ...opciones.map(([value, textContent]) =>
    crear('option', { value, textContent })));
  s.value = actual;
  s.onchange = () => alCambiar(s.value);
  return s;
}

function boton(texto, accion) {
  return crear('button', { textContent: texto, onclick: accion });
}

function pintar() {
  const scroll = cuerpo.scrollTop;
  cuerpo.replaceChildren();

  const p = portales();
  if (!p) {
    cuerpo.append('Esperando a tuboAbout…');
    return;
  }

  const cfg = p.config.escenas[escena];

  cuerpo.append(
    crear('h4', { textContent: 'Escena' }),
    selector(p.config.escenas.map((_, i) => [i, `Escena ${i}`]), escena,
      (v) => { escena = Number(v); pintar(); })
  );

  if (!p.escenas[escena]?.modelo) cuerpo.append('El modelo aún está cargando…');

  rutasEscena(cfg).forEach((ruta) => {
    const v = leer(cfg, ruta) ?? 1;
    cuerpo.append(fila(ruta, v, [0, Math.max(4, v * 3), 0.05], (nuevo) => {
      escribir(cfg, ruta, nuevo);
      estado().escena[ruta] = nuevo;
      programar(false);
    }));
  });

  pintarLuces();

  cuerpo.append(
    crear('h4', { textContent: 'Cristal' }),
    selector(Object.keys(CRISTALES).map((k) => [k, k]), tipo,
      (v) => { tipo = v; pintar(); })
  );

  const valores = mezclar(mezclar(BASE, CRISTALES[tipo]), ajustes(escena)[tipo]);

  CONTROLES.forEach(([ruta, etiqueta, ...rango]) => {
    // Cada punto tiene su propio color: no se unifican desde aquí
    if (tipo === 'punto' && (ruta === 'color' || ruta === 'attenuationColor')) return;

    cuerpo.append(fila(etiqueta, leer(valores, ruta), rango, (nuevo) => {
      escribir((estado().cristal[tipo] ??= {}), ruta, nuevo);
      programar(true);
    }));
  });

  const texto = crear('textarea', { rows: 8, readOnly: true, hidden: true });

  cuerpo.append(
    crear('div', { className: 'botones' },
      boton('Preset cristal claro', () => {
        estado().cristal[tipo] = mezclar(estado().cristal[tipo], CLARO);
        // Cada punto conserva su color
        if (tipo === 'punto') delete estado().cristal[tipo].color;
        guardar();
        redibujar(escena, true);
        pintar();
      }),
      boton('Copiar código', async (e) => {
        texto.value = codigo();
        texto.hidden = false;
        try {
          await navigator.clipboard.writeText(texto.value);
          e.target.textContent = 'Copiado ✓';
        } catch {
          texto.select();
        }
      }),
      boton('Restablecer tipo', () => {
        delete estado().cristal[tipo];
        guardar();
        redibujar(escena, true);
        pintar();
      }),
      boton('Restablecer escena', () => {
        Object.keys(estado().escena).forEach((r) => escribir(cfg, r, originales[escena][r] ?? 1));
        delete guardado[escena];
        guardar();
        redibujar(escena, true);
        pintar();
      })
    ),
    texto
  );

  cuerpo.scrollTop = scroll;
}

let luzActual = 0;

function pintarLuces() {
  const lista = estado().luces || LUCES;
  const luz = lista[luzActual];

  cuerpo.append(
    crear('h4', { textContent: 'Luces de reflejo' }),
    selector(lista.map((l, n) => [n, l.nombre]), luzActual,
      (v) => { luzActual = Number(v); pintar(); })
  );

  [
    ['azimut', 'Girar (izq/der)', -180, 180, 1],
    ['elevacion', 'Altura', -90, 90, 1],
    ['ancho', 'Ancho', 2, 150, 1],
    ['alto', 'Alto', 2, 150, 1],
    ['intensidad', 'Intensidad', 0, 8, 0.1],
    ['color', 'Color']
  ].forEach(([k, etiqueta, ...rango]) => {
    cuerpo.append(fila(etiqueta, luz[k], rango, (nuevo) => {
      estado().luces ??= structuredClone(LUCES);
      estado().luces[luzActual][k] = nuevo;
      programar(true);
    }));
  });

  directas(escena).forEach((l, n) => {
    cuerpo.append(crear('h4', { textContent: `Luz directa ${n + 1} (${l.type})` }));

    ['x', 'y', 'z'].forEach((eje, k) => {
      const v = l.position.getComponent(k);
      const tope = Math.max(10, Math.ceil(Math.abs(v) * 2));

      cuerpo.append(fila(eje, Number(v.toFixed(1)), [-tope, tope, 0.1], (nuevo) => {
        l.position.setComponent(k, nuevo);
        (estado().directas ??= {})[n] = l.position.toArray();
        programar(false);
      }));
    });
  });
}

// Texto listo para pegar en la escena, en tuboabout.js
function codigo() {
  const cfg = portales().config.escenas[escena];
  const { luces, directas: movidas } = estado();
  const lineas = [
    `// Escena ${escena}`,
    'alCargar: ({ modelo }) => {',
    `aplicarCristales(modelo, ${JSON.stringify(ajustes(escena), null, 2)});`,
    ...(luces ? [`aplicarLuces(modelo, ${JSON.stringify(luces, null, 2)});`] : []),
    '},',
    ...(movidas ? [`// Posiciones de luces directas: ${JSON.stringify(movidas)}`] : [])
  ];

  const tocadas = new Set(Object.keys(estado().escena).map((r) => r.split('.')[0]));
  tocadas.forEach((k) => lineas.push(`${k}: ${JSON.stringify(cfg[k])},`));

  return lineas.join('\n');
}


/* ---------- arranque ---------- */

function iniciar() {
  document.head.append(estilos);
  document.body.append(panel);
  pintar();
  vigilar();
  setInterval(vigilar, 500);
}

if (document.body) iniciar();
else addEventListener('DOMContentLoaded', iniciar);
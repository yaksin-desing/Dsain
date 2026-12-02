/* =========================================================
   EMBUDO — perfil y colisión (sin dependencias: no importa three)

   El perfil sale del modelo de Blender (revolución alrededor del eje Y).
   Pares [radio, altura] en unidades de Blender; la altura 0 es el borde.

   crearEmbudo({ escala }) devuelve:
     perfil(sub)        → puntos [r, y] del cuerpo, cerrado (ya no se dibuja: solo colisión)
     R, yBorde, yPlano  → radio del borde, altura del borde y de la plataforma
     colisionar(p, v, rad, fy, rebote, friccion, st)
                        → empuja la esfera fuera de la pared y le quita la
                          velocidad que entra en ella. fy = altura del embudo.
                          st = objeto de la esfera: guarda st.enTubo cuando ya
                          cruzó el cuello (solo con tapon:false).

   Sección 11 (flujo continuo por el tubo):
     cerrarCuello(true|false) → cierra / abre el cuello con un tapón (las esferas
                                que están en el embudo esperan su turno)
     fondoAbierto(true|false) → quita / pone el disco del fondo del tubo
     puntoEje(d)              → punto {x, y} del eje del tubo a distancia d del cuello
                                (unidades de simulación; y relativa al embudo)
     yCuello, yFondo, rTubo, largoTubo → medidas del tubo en unidades de simulación

   Con tapon:false el cuello queda abierto: la esfera que cruza el plano del
   cuello pasa a moverse por dentro del tubo de cristal (la misma ruta del
   modelo) hasta apoyarse en la cámara de salida.
   ========================================================= */

export const PERFIL_EMBUDO = {

  exterior: [[0.70, -1.22], [1.00, -1.10], [1.45, -0.84], [1.85, -0.52], [2.13, -0.24],
             [2.27, -0.03], [2.27, 0.028], [2.258, 0.04], [2.122, 0.04]],

  interior: [[2.122, 0.04], [2.11, 0.028], [1.97, -0.14], [1.68, -0.43], [1.28, -0.71], [0.85, -0.93], [0.57, -1.02]],

  cuello: [[0.55, -1.10], [0.55, -1.22]],

  anillos: [
    { zc: -1.31, h: 0.17, ri: 0.56,  ro: 0.74 },
    { zc: -1.60, h: 0.15, ri: 0.585, ro: 0.725 }
  ],

  radioBorde: 2.27,
  radioHueco: 2.20,        // radio del agujero de la plataforma (queda bajo el borde)
  yBorde: 0.04,            // borde plano: al ras de la plataforma
  yMin: -1.25,             // por debajo de esto el cuerpo del embudo ya no interviene
  yPlano: 0.04,            // altura de la plataforma
  yTapon: -1.02,           // donde empieza el cuello
  rTapon: 0.57
};

/* Tubo de cristal: eje (x, y) del modelo (plano z = 0), radio interior y fondo */
export const TUBO = {
  ruta: [[0, -1.18], [0, -1.75], [0.09, -2.5], [0.10, -3.2], [-0.12, -3.95], [-0.55, -4.55],
         [-1.08, -5.18], [-1.52, -5.85], [-1.77, -6.6], [-1.85, -7.4], [-1.85, -8.1], [-1.85, -8.85]],
  prolongacion: [[-1.85, -9.4], [-1.85, -10.0]],   // sección de salida (recta)
  rInterior: 0.55,
  yCuello: -1.2,           // plano por el que entran
  rCuello: 0.55,
  yFondo: -10.0            // disco metálico de la salida: las esferas se apilan sobre él
};

/* Catmull-Rom uniforme (la misma curva con la que se modeló en Blender) */
function catmull(pts, sub) {

  const P = [pts[0], ...pts, pts[pts.length - 1]];
  const out = [];

  for (let k = 1; k < P.length - 2; k++) {

    const p0 = P[k - 1], p1 = P[k], p2 = P[k + 1], p3 = P[k + 2];

    for (let j = 0; j < sub; j++) {

      const t = j / sub, t2 = t * t, t3 = t2 * t;

      out.push([0, 1].map((c) => 0.5 * (
        2 * p1[c] +
        (-p0[c] + p2[c]) * t +
        (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 +
        (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3
      )));
    }
  }

  out.push(pts[pts.length - 1]);

  return out;
}

/* contorno cerrado del cuerpo: exterior ↑, interior ↓, cuello ↓ (y vuelve al inicio) */
function contorno(sub, e) {

  const P = PERFIL_EMBUDO;

  return [
    ...catmull(P.exterior, sub),
    ...catmull(P.interior, sub).slice(1),
    ...P.cuello
  ].map(([r, y]) => [r * e, y * e]);
}

function areaFirmada(pts) {

  let a = 0;

  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }

  return a / 2;
}

function segmento(ax, ay, bx, by, nx, ny) {

  const dx = bx - ax, dy = by - ay;
  const len = Math.hypot(dx, dy);

  if (len < 1e-9) return null;

  const tx = dx / len, ty = dy / len;

  /* normal explícita, o la que mira hacia afuera del sólido */
  if (nx === undefined) { nx = ty; ny = -tx; }

  return { ax, ay, tx, ty, len, nx, ny };
}

export function crearEmbudo({ escala = 1, tapon = true, plataforma = true, subColision = 5, subTubo = 8 } = {}) {

  const P = PERFIL_EMBUDO;
  const e = escala;

  /* ---- segmentos de colisión ---- */

  const cont = contorno(subColision, e);
  const signo = areaFirmada(cont) >= 0 ? 1 : -1;
  const segs = [];

  for (let i = 0; i < cont.length; i++) {

    const a = cont[i], b = cont[(i + 1) % cont.length];
    const s = segmento(a[0], a[1], b[0], b[1]);

    if (!s) continue;

    if (signo < 0) { s.nx = -s.nx; s.ny = -s.ny; }

    segs.push(s);
  }

  /* tapón: cierra el cuello. Con tapon:true está siempre; con tapon:false se puede
     poner y quitar con cerrarCuello() (sección 11: el montón del embudo espera su turno) */
  const tapSeg = segmento(0, P.yTapon * e, P.rTapon * e, P.yTapon * e, 0, 1);

  if (tapon && tapSeg) segs.push(tapSeg);

  function cerrarCuello(cerrado) {

    const i = segs.indexOf(tapSeg);

    if (cerrado && i < 0 && tapSeg) segs.push(tapSeg);
    else if (!cerrado && i >= 0 && !tapon) segs.splice(i, 1);
  }

  /* plataforma plana alrededor del embudo */
  if (plataforma) {
    const s = segmento(2.25 * e, P.yPlano * e, 400 * e, P.yPlano * e, 0, 1);
    if (s) segs.push(s);
  }

  const yMax = P.yBorde * e + 1e-3;
  const yMin = P.yMin * e;

  /* ---- eje del tubo (solo si el cuello está abierto) ---- */

  const abierto = !tapon;
  const tub = [];

  if (abierto) {

    const eje = [...catmull(TUBO.ruta, subTubo), ...TUBO.prolongacion].map(([x, y]) => [x * e, y * e]);

    for (let i = 0; i < eje.length - 1; i++) {
      const s = segmento(eje[i][0], eje[i][1], eje[i + 1][0], eje[i + 1][1], 0, 0);
      if (s) tub.push(s);
    }
  }

  /* longitud acumulada del eje: permite colocar esferas a una distancia dada del cuello */
  const acum = [];
  let largo = 0;

  for (const s of tub) {
    acum.push(largo);
    largo += s.len;
  }

  /* punto del eje a distancia d del cuello (unidades de simulación; y relativa al embudo) */
  function puntoEje(d) {

    if (!tub.length) return null;

    const dd = Math.max(0, Math.min(largo, d));

    let i = tub.length - 1;

    for (let k = 0; k < tub.length; k++) {
      if (dd <= acum[k] + tub[k].len) { i = k; break; }
    }

    const s = tub[i];
    const t = dd - acum[i];

    return { x: s.ax + s.tx * t, y: s.ay + s.ty * t };
  }

  const yCuello = TUBO.yCuello * e;
  const rCuello = TUBO.rCuello * e;
  const rTubo = TUBO.rInterior * e;
  const yFondo = TUBO.yFondo * e;

  /* con el fondo abierto (sección 11) las esferas salen por abajo en vez de apilarse */
  let sinFondo = false;

  function fondoAbierto(abierto2) {
    sinFondo = !!abierto2;
  }

  /* esfera dentro del tubo: se mantiene a menos de (radio interior − su radio) del eje */
  function dentroDelTubo(p, v, rad, yl, rebote, friccion) {

    let mejor = Infinity, ex = 0, ey = 0;

    for (let i = 0; i < tub.length; i++) {

      const s = tub[i];
      const dx = p.x - s.ax, dy = yl - s.ay;

      let t = dx * s.tx + dy * s.ty;
      if (t < 0) t = 0; else if (t > s.len) t = s.len;

      const qx = dx - s.tx * t;
      const qy = dy - s.ty * t;
      const d2 = qx * qx + qy * qy;

      if (d2 < mejor) { mejor = d2; ex = qx; ey = qy; }
    }

    const ez = p.z;
    const d = Math.sqrt(mejor + ez * ez);
    const lim = Math.max(0, rTubo - rad);

    let toco = false;

    if (d > lim && d > 1e-9) {

      const k = (d - lim) / d;

      p.x -= ex * k;
      p.y -= ey * k;
      p.z -= ez * k;

      const nx = ex / d, ny = ey / d, nz = ez / d;
      const vn = v.x * nx + v.y * ny + v.z * nz;

      if (vn > 0) {
        const j = (1 + (vn < 0.004 ? 0 : rebote * 0.5)) * vn;
        v.x -= j * nx; v.y -= j * ny; v.z -= j * nz;
      }

      /* roce suave: dentro del tubo resbalan, no se frenan */
      const f = 1 - (1 - friccion) * 0.15;
      v.x *= f; v.y *= f; v.z *= f;

      toco = true;
    }

    /* disco de la salida */
    if (!sinFondo && yl - rad < yFondo) {
      p.y += yFondo + rad - yl;
      if (v.y < 0) v.y = -v.y * rebote * 0.2;
      toco = true;
    }

    return toco;
  }

  /* ---- colisión esfera–embudo ----
     p, v: posición y velocidad de la esfera (con x, y, z). rad: radio.
     fy: altura del embudo en el mundo. rebote: 0..1. friccion: factor de v al tocar.
     st: objeto de la esfera (opcional); con cuello abierto guarda st.enTubo. */
  function colisionar(p, v, rad, fy, rebote, friccion, st) {

    const yl = p.y - fy;

    if (abierto && st) {

      if (st.enTubo) {

        /* vuelve a subir por encima del cuello: sale del tubo */
        if (yl > yCuello + 0.15 * e) st.enTubo = false;
        else return dentroDelTubo(p, v, rad, yl, rebote, friccion);

      } else if (yl < yCuello && Math.hypot(p.x, p.z) < rCuello) {

        /* el centro cruzó el plano del cuello por el hueco: ya está en el tubo */
        st.enTubo = true;
        return dentroDelTubo(p, v, rad, yl, rebote, friccion);
      }
    }

    if (yl - rad > yMax || yl + rad < yMin) return false;

    const rho = Math.hypot(p.x, p.z);

    let mejor = null, mejorD2 = Infinity, qx = 0, qy = 0;

    for (let i = 0; i < segs.length; i++) {

      const s = segs[i];

      /* la esfera a la que se le da paso atraviesa el tapón del cuello */
      if (s === tapSeg && st && st.pase) continue;

      const dx = rho - s.ax, dy = yl - s.ay;

      let t = dx * s.tx + dy * s.ty;
      if (t < 0) t = 0; else if (t > s.len) t = s.len;

      const ex = dx - s.tx * t;
      const ey = dy - s.ty * t;
      const d2 = ex * ex + ey * ey;

      if (d2 < mejorD2) { mejorD2 = d2; mejor = s; qx = ex; qy = ey; }
    }

    if (!mejor) return false;

    const d = Math.sqrt(mejorD2);
    const fuera = qx * mejor.nx + qy * mejor.ny >= 0;

    let nr, ny, pen;

    if (fuera) {

      if (d >= rad) return false;

      if (d > 1e-6) { nr = qx / d; ny = qy / d; }
      else { nr = mejor.nx; ny = mejor.ny; }

      pen = rad - d;

    } else {

      /* el centro quedó dentro del sólido: sale por la cara de la pared */
      nr = mejor.nx;
      ny = mejor.ny;
      pen = rad + d;
    }

    let ux = 1, uz = 0;

    if (rho > 1e-6) { ux = p.x / rho; uz = p.z / rho; }

    p.x += ux * nr * pen;
    p.z += uz * nr * pen;
    p.y += ny * pen;

    const vr = v.x * ux + v.z * uz;
    const vn = vr * nr + v.y * ny;

    if (vn < 0) {

      const r = -vn < 0.004 ? 0 : rebote;      // sin rebote en reposo
      const j = -(1 + r) * vn;

      v.x += j * nr * ux;
      v.z += j * nr * uz;
      v.y += j * ny;

      v.x *= friccion;
      v.y *= friccion;
      v.z *= friccion;
    }

    return true;
  }

  return {

    escala: e,
    R: P.radioBorde * e,
    radioHueco: P.radioHueco * e,
    yBorde: P.yBorde * e,
    yPlano: P.yPlano * e,
    anillos: P.anillos.map((a) => ({ zc: a.zc * e, h: a.h * e, ri: a.ri * e, ro: a.ro * e })),

    /* medidas del tubo (sección 11) */
    yCuello,
    yFondo,
    rTubo,
    largoTubo: largo,

    perfil: (sub = 10) => contorno(sub, e),

    segmentos: segs,
    eje: tub,
    abierto,

    colisionar,
    cerrarCuello,
    fondoAbierto,
    puntoEje
  };
}
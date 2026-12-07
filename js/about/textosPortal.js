import * as THREE from 'three';

/* =========================================================
   TEXTOS SOBRE LAS CARAS DEL TUBO
   Cada escena puede tener, en tuboabout.js:

   textos: {
     titulo: 'UX / UI',        // usa \n para dos líneas
     numero: '/01',
     descripcion: 'Texto corto',
     pie: 'Tu nombre',
     color: '#0a1670',
     fuente: 'system-ui',      // o el nombre de tu @font-face
     tamano: 1                 // 0.8 más pequeño, 1.2 más grande
   }
   ========================================================= */

function partirLineas(g, texto, anchoMax) {

  const lineas = [];

  String(texto).split('\n').forEach((parrafo) => {

    let actual = '';

    parrafo.split(' ').forEach((palabra) => {

      const prueba = actual ? `${actual} ${palabra}` : palabra;

      if (actual && g.measureText(prueba).width > anchoMax) {
        lineas.push(actual);
        actual = palabra;
      } else {
        actual = prueba;
      }
    });

    lineas.push(actual);
  });

  return lineas;
}

function pintar(canvas, textos, aspecto) {

  const H = 1400;
  const W = Math.max(1, Math.round(H * aspecto));

  canvas.width = W;
  canvas.height = H;

  const g = canvas.getContext('2d');
  const u = Math.min(W, H) * (textos.tamano ?? 1); // unidad de tamaño de letra
  const m = Math.min(W, H) * 0.08; // margen
  const familia = `"${textos.fuente || 'system-ui'}", system-ui, sans-serif`;
  const fuente = (peso, px) => { g.font = `${peso} ${px}px ${familia}`; };

  g.fillStyle = textos.color || '#0a1670';
  g.textBaseline = 'top';

  let anchoNumero = 0;

  if (textos.numero) {
    fuente(500, u * 0.06);
    g.textAlign = 'right';
    g.fillText(textos.numero, W - m, m);
    anchoNumero = g.measureText(textos.numero).width + m * 0.5;
  }

  g.textAlign = 'left';

  if (textos.titulo) {

    const lineas = String(textos.titulo).split('\n');
    const disponible = W - m * 2 - anchoNumero;
    let px = u * 0.15;

    fuente(700, px);

    // reduce la letra si el título no cabe
    const mayor = Math.max(...lineas.map((l) => g.measureText(l).width));
    if (mayor > disponible) px *= disponible / mayor;

    fuente(700, px);
    lineas.forEach((l, i) => g.fillText(l, m, m + i * px * 1.05));
  }

  g.textBaseline = 'bottom';

  let base = H - m;

  if (textos.pie) {
    fuente(600, u * 0.045);
    g.textAlign = 'right';
    g.fillText(textos.pie, W - m, base);
    base -= u * 0.085;
  }

  if (textos.descripcion) {

    const px = u * 0.05;

    fuente(400, px);
    g.textAlign = 'left';

    partirLineas(g, textos.descripcion, (W - m * 2) * 0.85)
      .reverse()
      .forEach((l, i) => g.fillText(l, m, base - i * px * 1.3));
  }
}

export function crearTextos({ caras, escenas, dibujar }) {

  const capas = caras.map(() => null);

  function crearCapa(cara) {

    const canvas = document.createElement('canvas');

    const textura = new THREE.CanvasTexture(canvas);
    textura.colorSpace = THREE.SRGBColorSpace;
    textura.anisotropy = 8;

    const malla = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        map: textura,
        transparent: true,
        depthWrite: false,
        toneMapped: false
      })
    );

    malla.position.z = 0.003; // apenas delante de la cara
    cara.add(malla); // hija de la cara: gira y se oculta con ella

    return { canvas, textura, malla, clave: '', fuente: '' };
  }

  // Llamar antes de dibujar. estado = estado del portal
  function actualizar(estado, escalaTubo) {

    caras.forEach((cara, i) => {

      const textos = escenas[i]?.textos;

      if (!textos || !cara.geometry.attributes.position) {
        if (capas[i]) capas[i].malla.visible = false;
        return;
      }

      const capa = capas[i] || (capas[i] = crearCapa(cara));

      if (!cara.geometry.boundingBox) cara.geometry.computeBoundingBox();

      const bb = cara.geometry.boundingBox;
      const ancho = bb.max.x - bb.min.x;
      const alto = bb.max.y - bb.min.y;

      const clave = JSON.stringify(textos) + (ancho / alto).toFixed(3);

      // solo se repinta si cambian los textos o la proporción de la cara
      if (clave !== capa.clave) {

        capa.clave = clave;
        capa.malla.scale.set(ancho, alto, 1);

        capa.textura.dispose(); // el canvas puede cambiar de tamaño
        pintar(capa.canvas, textos, ancho / alto);
        capa.textura.needsUpdate = true;
      }

      // fuente propia: repinta cuando termine de cargar
      if (textos.fuente && textos.fuente !== capa.fuente && document.fonts) {

        capa.fuente = textos.fuente;

        document.fonts.load(`700 40px "${textos.fuente}"`).then(() => {
          capa.clave = '';
          dibujar();
        }).catch(() => { });
      }

      // se desvanece al entrar al portal...
      const entrando = estado.activo === i
        ? 1 - THREE.MathUtils.clamp(estado.t / 0.4, 0, 1)
        : 1;

      // ...y cuando el tubo se expande como fondo (si no, saldría recortado)
      const expandido = textos.ocultarAlExpandir === false
        ? 1
        : 1 - THREE.MathUtils.clamp((escalaTubo - 1.02) / 0.3, 0, 1);

      capa.malla.material.opacity = entrando * expandido;
      capa.malla.visible = capa.malla.material.opacity > 0.001;
    });
  }

  return { actualizar };
}
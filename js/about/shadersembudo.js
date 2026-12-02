/* =========================================================
   SHADERS DEL EMBUDO / TUBO (sin dependencias: solo texto GLSL)

   · VIDRIO: cristal de los tubos. Transparente de verdad (no transmisión), así las
     esferas se ven por dentro. Fresnel + reflejo de un estudio con softboxes +
     borde azulado con dispersión.
   · CROMO: piezas metálicas. Reflejo de un estudio procedural (cielo lavanda,
     horizonte oscuro, suelo gris pizarra, softboxes laterales).

   Los colores se escriben ya en sRGB (el material usa toneMapped:false).
   ========================================================= */

export const VERTICE = /* glsl */ `
  varying vec3 vN;
  varying vec3 vP;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vP = wp.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

/* estudio compartido: dirección d (mundo) → color */
const ESTUDIO = /* glsl */ `
  float caja(float v, float a, float b, float s) {
    return smoothstep(a - s, a + s, v) * (1.0 - smoothstep(b - s, b + s, v));
  }

  vec3 estudio(vec3 d, float dureza) {

    float y = d.y;
    float s = mix(0.22, 0.04, dureza);

    /* cielo lavanda → blanco, horizonte, suelo gris pizarra */
    vec3 cielo  = mix(vec3(0.78, 0.81, 0.93), vec3(1.0), smoothstep(0.05, 0.95, y));
    vec3 suelo  = mix(vec3(0.24, 0.27, 0.40), vec3(0.58, 0.61, 0.74), smoothstep(-1.0, -0.05, y));
    vec3 c = mix(suelo, cielo, smoothstep(-0.05 - s * 0.3, 0.05 + s * 0.3, y));

    /* línea oscura justo bajo el horizonte (la que parte los aros en dos) */
    c *= 1.0 - 0.45 * exp(-pow((y + 0.10) / (0.05 + s * 0.4), 2.0));

    /* softbox superior */
    c += vec3(0.95, 0.97, 1.0) * caja(y, 0.55, 1.1, s) * 0.55;

    /* tiras verticales a izquierda y derecha */
    float ax = atan(d.x, d.z);
    float lat = caja(abs(ax), 1.0, 1.75, s) * caja(y, -0.25, 0.75, s * 1.5);
    c += vec3(0.92, 0.95, 1.0) * lat * 0.8;

    /* tira fina frontal baja (reflejo del suelo claro) */
    c += vec3(0.80, 0.86, 1.0) * caja(y, -0.55, -0.35, s) * 0.35;

    return c;
  }
`;

export const FRAGMENTO_VIDRIO = /* glsl */ `
  uniform vec3  uTinte;
  uniform vec3  uBorde;
  uniform float uOpacidad;
  uniform float uF0;
  uniform float uReflejo;
  uniform float uBordeOpacidad;

  varying vec3 vN;
  varying vec3 vP;

  ${ESTUDIO}

  void main() {

    vec3 V = normalize(cameraPosition - vP);
    vec3 N = normalize(vN);
    bool frente = gl_FrontFacing;
    if (!frente) N = -N;

    float c = clamp(dot(N, V), 0.0, 1.0);
    float f = uF0 + (1.0 - uF0) * pow(1.0 - c, 5.0);
    float borde = pow(1.0 - c, 2.4);

    vec3 R = reflect(-V, N);
    vec3 e = estudio(R, 0.55);

    /* cuerpo casi incoloro; hacia el borde se carga de azul claro */
    vec3 cuerpo = mix(uTinte, uBorde, borde);

    /* dispersión: franja rosada/azul en el borde */
    cuerpo += vec3(0.05, -0.01, 0.06) * borde * 0.6;

    float m = clamp(f * uReflejo + borde * 0.30, 0.0, 1.0);
    vec3 col = mix(cuerpo, e, m);

    float a = uOpacidad + borde * uBordeOpacidad + f * 0.55;
    if (!frente) a *= 0.75;

    gl_FragColor = vec4(col, clamp(a, 0.0, 0.94));
  }
`;

export const FRAGMENTO_CROMO = /* glsl */ `
  uniform vec3  uTinte;
  uniform float uBrillo;

  varying vec3 vN;
  varying vec3 vP;

  /* estudio del cromo: bandas horizontales nítidas (claro → pizarra → línea oscura →
     línea clara → pizarra → lavanda) y tiras verticales brillantes a los lados */
  float banda(float y, float a, float b, float w) {
    return smoothstep(a - w, a + w, y) * (1.0 - smoothstep(b - w, b + w, y));
  }

  vec3 estudioCromo(vec3 d) {

    float y = d.y;
    float w = 0.05;

    vec3 blanco   = vec3(0.98, 0.985, 1.00);
    vec3 lavanda  = vec3(0.80, 0.84, 0.95);
    vec3 acero    = vec3(0.52, 0.56, 0.72);
    vec3 pizarra  = vec3(0.27, 0.30, 0.45);
    vec3 marino   = vec3(0.13, 0.16, 0.32);

    vec3 c = mix(lavanda, vec3(0.70, 0.75, 0.90), smoothstep(-1.0, -0.6, y));   // suelo
    c = mix(c, pizarra, banda(y, -0.60, -0.30, w));
    c = mix(c, blanco,  banda(y, -0.30, -0.19, w));
    c = mix(c, marino,  banda(y, -0.19,  0.02, w));
    c = mix(c, acero,   banda(y,  0.02,  0.16, w * 2.0));
    c = mix(c, lavanda, banda(y,  0.16,  0.30, w * 2.0));
    c = mix(c, blanco,  smoothstep(0.30, 0.45, y));

    /* tiras verticales brillantes (softboxes laterales) */
    float ax = abs(atan(d.x, d.z));
    float lat = smoothstep(0.7, 1.3, ax) * (1.0 - smoothstep(1.9, 2.6, ax));
    c = mix(c, blanco, lat * 0.55 * smoothstep(-0.65, -0.3, y) * (1.0 - smoothstep(0.55, 0.8, y)));

    return c;
  }

  void main() {

    vec3 V = normalize(cameraPosition - vP);
    vec3 N = normalize(vN);
    if (!gl_FrontFacing) N = -N;

    vec3 R = reflect(-V, N);
    vec3 e = estudioCromo(R);

    float c = clamp(dot(N, V), 0.0, 1.0);

    /* metal: el reflejo manda; el borde (rasante) se aclara */
    vec3 col = e * uTinte * uBrillo;
    col = mix(col, vec3(0.97, 0.98, 1.0), pow(1.0 - c, 4.0) * 0.40);

    gl_FragColor = vec4(col, 1.0);
  }
`;
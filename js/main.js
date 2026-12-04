import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { computeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';

import { CharacterController, STAIR } from './character.js';
import { initJoystick } from './joystick.js';
import { MapaColisiones } from './colisiones.js';
import { Camaras } from './camaras.js';

// Rayos acelerados (BVH): la cámara comprueba cada fotograma si tiene una pared o el tablero delante
THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;
const DEPURAR = new URLSearchParams(location.search).has('colisiones');

// ---------- Loader UI ----------
const loaderEl = document.getElementById('loader');
const loaderFill = document.getElementById('loader-fill');
const loaderText = document.getElementById('loader-text');
const loaderPct = document.getElementById('loader-pct');
function setProgress(text, pct) {
  loaderText.textContent = text;
  if (pct != null) {
    const p = Math.round(pct);
    loaderFill.style.width = `${p}%`;
    loaderPct.textContent = `${p} %`;
  }
}

// ---------- Escena y Renderer ----------
const canvas = document.getElementById('canvas3d');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.94;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#d6d1c8');
scene.fog = new THREE.Fog('#d6d1c8', 30, 72);

// Entorno IBL limpio para reflejos realistas en galvanizado, vidrio y acero
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;

// Iluminación cálida de nave (referencia CAM1_final)
const hemi = new THREE.HemisphereLight('#f5f0e6', '#726c63', 0.82);
scene.add(hemi);

const sun = new THREE.DirectionalLight('#ffdfb8', 2.25);
sun.position.set(-15, 22, 10);
sun.target.position.set(1, 0, -3.5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -17, right: 17, top: 13, bottom: -13, near: 2, far: 65 });
sun.shadow.bias = -0.00035;
sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);

// Relleno suave desde lucernarios norte
const skylightFill = new THREE.DirectionalLight('#e8f1ff', 0.45);
skylightFill.position.set(8, 16, -12);
scene.add(skylightFill);

// ---------- Cámara ----------
const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.08, 180);

const camaras = new Camaras(camera, sun);

let character = null;
let naveRoot = null;
let mapa = null;
const clickableGround = [];
const clickableStair = [];
const joyInput = initJoystick();

// ---------- Carga de activos GLB (Draco + WebP) ----------
const draco = new DRACOLoader();
draco.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/');
const gltfLoader = new GLTFLoader().setDRACOLoader(draco);

function loadGLB(url, onPct) {
  return new Promise((resolve, reject) => {
    gltfLoader.load(
      url,
      resolve,
      (ev) => { if (ev.total) onPct(ev.loaded / ev.total); },
      reject,
    );
  });
}

const SIN_SOMBRA = /^(Cubierta|Lucernario|Muro_|Ventana_|Montante_|Correa_|Cercha_|Cruz_|Campanas|Suelo|Canalizacion|Puerta_seccional)/;

// ---------- Mapas de luz horneados en Blender (assets/luz). ?luz=0 muestra la luz en tiempo real ----------
const CON_LUZ = new URLSearchParams(location.search).get('luz') !== '0';

const materialSombra = () => new THREE.ShadowMaterial({
  opacity: 0.28, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
});

async function aplicarLuzHorneada(root) {
  // Misma curva de color que Blender (AgX): levanta las sombras como en los renders
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.15;
  const info = await (await fetch('assets/luz/luz.json')).json();
  const cargador = new THREE.TextureLoader();
  const mapas = {};
  await Promise.all(Object.keys(info).map(async (g) => {
    const t = await cargador.loadAsync(`assets/luz/${g}.webp`);
    t.flipY = false;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    mapas[g] = t;
  }));
  const sombras = [];
  root.traverse((grupo) => {
    const g = grupo.userData.lightmap;
    if (!g || !mapas[g]) return;
    // El mapa del suelo también lo usan las pintadas, pero en su segunda capa UV
    const canal = grupo.userData.lm_uv ?? 0;
    const clave = `${g}:${canal}`;
    if (!mapas[clave]) {
      mapas[clave] = mapas[g].clone();
      mapas[clave].channel = canal;
    }
    grupo.traverse((o) => {
      if (!o.isMesh) return;
      const m = o.material;
      o.material = new THREE.MeshBasicMaterial({
        name: m.name, color: m.color, map: m.map, side: m.side,
        transparent: m.transparent, opacity: m.opacity, alphaTest: m.alphaTest, depthWrite: m.depthWrite,
        lightMap: mapas[clave], lightMapIntensity: Math.PI * info[g].escala,
      });
      o.receiveShadow = false;
      if (g === 'suelo' && canal === 0) sombras.push(o);
    });
  });
  // La nave ya trae sus sombras horneadas: en tiempo real solo proyecta el personaje (y ver sombrasFijas)
  root.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  for (const o of sombras) {
    const capa = new THREE.Mesh(o.geometry, materialSombra());
    capa.receiveShadow = true;
    capa.raycast = () => {};
    o.add(capa);
  }
  // Capa igual sobre el tablero de la entreplanta (x 0,91…14,15 / z −9,5…−1), para quien camine arriba
  const tablero = new THREE.Mesh(new THREE.PlaneGeometry(13.24, 8.5).rotateX(-Math.PI / 2), materialSombra());
  tablero.position.set(7.53, STAIR.yMezz + 0.004, -5.25);
  tablero.receiveShadow = true;
  tablero.raycast = () => {};
  scene.add(tablero);
}

// El horneado apenas deja sombra a la entreplanta ni a la escalera, y la escalera parece flotar.
// Como no se mueven, su sombra se calcula una sola vez, en un mapa propio (luz de intensidad 0: no
// ilumina nada). Hay que llamarla antes de añadir el personaje, para que no quede estampado en ese mapa.
function sombrasFijas(root) {
  const zona = new THREE.Box3(new THREE.Vector3(-4.2, 0, -4.6), new THREE.Vector3(0.8, 6, -3.4));
  const caja = new THREE.Box3();
  const mallas = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (o.userData.lightmap === 'entreplanta') o.traverse((m) => { if (m.isMesh) mallas.push(m); });
    if (!o.isMesh || !/^(Galvanizado_mate|Peldano_chapa)/.test(o.material?.name || '')) return;
    if (caja.setFromObject(o).intersectsBox(zona)) mallas.push(o);
  });

  const luz = new THREE.DirectionalLight('#ffffff', 0);
  luz.target.position.set(4, 1.5, -6);
  luz.position.copy(sun.position).sub(sun.target.position).add(luz.target.position);
  luz.castShadow = true;
  luz.shadow.mapSize.set(3072, 3072);
  Object.assign(luz.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 2, far: 65 });
  luz.shadow.bias = sun.shadow.bias;
  luz.shadow.normalBias = sun.shadow.normalBias;
  luz.shadow.autoUpdate = false;
  luz.shadow.needsUpdate = true;
  scene.add(luz, luz.target);

  mallas.forEach((o) => { o.castShadow = true; });
  renderer.render(scene, camera);
  mallas.forEach((o) => { o.castShadow = false; });
}

// La cámara choca con muros, estructura, entreplanta, oficina (vidrio incluido), racks y suelo.
// La escalera, la barandilla, las plantas y los objetos pequeños no la frenan, para que no dé saltos.
const CAMARA_CHOCA = /^(LM_(muros|estructura|entreplanta|oficina|racks|almacen)|Suelo|Oficina_vidrio)/;
function prepararChoqueCamara(root) {
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh) return;
    let p = o;
    while (p && p !== root && !CAMARA_CHOCA.test(p.name)) p = p.parent;
    if (!p || p === root) return;
    o.geometry.computeBoundsTree();
    camaras.choque.push(o);
  });
}

// Puerta de vidrio de la oficina (x 2,49…2,51 / z −4,44…−3,56), encajada entre los montantes del marco
// (cara exterior en x 2,45; el de −Z con cara interior en z −4,42). Cuando el personaje se acerca por la
// entreplanta, primero sale 7,5 cm hacia fuera, librando el marco, y luego se desliza hacia −Z por
// delante del vidrio fijo, solo hasta dejar el pomo a 4 cm del montante (paso libre de 0,66 m). Al
// cerrar hace lo mismo al revés. El vinilo del muro oeste es un solo rectángulo
// que cruza la puerta: se parte en tres y el trozo central viaja con ella.
// El pomo (barra negra de 0,7 m) viene dentro de la malla fija de la oficina, en el canto −Z: se saca de
// ella, se lleva por simetría al canto +Z (el que cierra) y se cuelga de la puerta para que viaje con ella.
const PUERTA = {
  centro: new THREE.Vector3(2.5, 0, -4.0), z0: -4.44, z1: -3.56, abre: 1.8, apertura: 0,
  salida: 0.075,     // separación hacia fuera (−X)
  recorrido: 0.68,   // deslizamiento hacia −Z
  tSalida: 0.2,      // parte de la apertura que ocupa la salida
};
const POMO = new THREE.Box3(new THREE.Vector3(2.42, 5.45, -4.35), new THREE.Vector3(2.47, 6.2, -4.29));

function moverPomo(root, puerta) {
  const malla = root.getObjectByName('Oficina_paneles002');
  if (!malla?.geometry.index) return;
  malla.updateMatrixWorld(true);
  puerta.updateMatrixWorld(true);
  const g = malla.geometry, pos = g.attributes.position, idx = g.index;
  const v = new THREE.Vector3();
  const tris = triangulosDentro(malla, POMO);
  if (!tris.length) return;
  // Pieza nueva con los mismos atributos (UV de textura y de luz incluidos)
  const usados = [...new Set(tris.flatMap((t) => [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)]))];
  const nuevo = new Map(usados.map((i, n) => [i, n]));
  const pieza = new THREE.BufferGeometry();
  for (const [nombre, attr] of Object.entries(g.attributes)) {
    const a = new THREE.BufferAttribute(new Float32Array(usados.length * attr.itemSize), attr.itemSize, attr.normalized);
    usados.forEach((i, n) => { for (let c = 0; c < attr.itemSize; c++) a.setComponent(n, c, attr.getComponent(i, c)); });
    pieza.setAttribute(nombre, a);
  }
  // Simetría respecto al centro de la puerta en Z, llevada a ejes de la puerta (cambia el sentido de las caras)
  const zc = (PUERTA.z0 + PUERTA.z1) / 2;
  const p = pieza.attributes.position, nrm = pieza.attributes.normal;
  for (let n = 0; n < p.count; n++) {
    v.fromBufferAttribute(p, n).applyMatrix4(malla.matrixWorld);
    v.z = 2 * zc - v.z;
    puerta.worldToLocal(v);
    p.setXYZ(n, v.x, v.y, v.z);
    if (nrm) nrm.setZ(n, -nrm.getZ(n));
  }
  pieza.setIndex(tris.flatMap((t) => [nuevo.get(idx.getX(t)), nuevo.get(idx.getX(t + 2)), nuevo.get(idx.getX(t + 1))]));
  const pomo = new THREE.Mesh(pieza, malla.material);
  pomo.name = 'Oficina_puerta_pomo';
  puerta.add(pomo);
  anularTriangulos(malla, tris);
}

// Triángulos (posición en el índice) de una malla con los tres vértices dentro de la caja
function triangulosDentro(malla, caja) {
  const g = malla.geometry, pos = g.attributes.position, idx = g.index;
  if (!idx) return [];
  malla.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  const dentro = (i) => caja.containsPoint(v.fromBufferAttribute(pos, i).applyMatrix4(malla.matrixWorld));
  const tris = [];
  for (let t = 0; t < idx.count; t += 3) {
    if (dentro(idx.getX(t)) && dentro(idx.getX(t + 1)) && dentro(idx.getX(t + 2))) tris.push(t);
  }
  return tris;
}

function anularTriangulos(malla, tris) {
  const idx = malla.geometry.index;
  for (const t of tris) { const a = idx.getX(t); idx.setX(t + 1, a); idx.setX(t + 2, a); }
  idx.needsUpdate = true;
}

// Jardinera junto a la puerta, por dentro de la oficina (caja amarilla de 1,0 × 0,46 m con su tierra, en la
// malla fija de la oficina, y una palmera y dos helechos): se quita para dejar libre la entrada.
// En el bloque oficina.blend sigue estando; si se quita allí, esto deja de encontrar nada y no hace nada.
const JARDINERA_PUERTA = new THREE.Box3(new THREE.Vector3(2.55, 4.6, -3.75), new THREE.Vector3(3.65, 5.2, -3.15));
function quitarJardineraPuerta(root) {
  const oficina = root.getObjectByName('LM_oficina');
  oficina?.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh) return;
    const tris = triangulosDentro(o, JARDINERA_PUERTA);
    if (tris.length) anularTriangulos(o, tris);
  });
  const plantas = [];
  const centro = new THREE.Vector3();
  root.traverse((o) => {
    if (!o.isMesh || !/^(Palma|Helecho)/.test(o.name)) return;
    new THREE.Box3().setFromObject(o).getCenter(centro);
    centro.y = 4.9; // la base, a la altura de la jardinera
    if (JARDINERA_PUERTA.containsPoint(centro)) plantas.push(/^(Palma|Helecho)/.test(o.parent?.name) ? o.parent : o);
  });
  plantas.forEach((o) => o.removeFromParent());
  // Su sombra horneada en el suelo (x 2,5…3,5 / z −3,2…−3,6) se tapa con el suelo libre de 1,2 m más allá
  if (CON_LUZ) borrarSombraHorneada(root, { x0: 2.47, x1: 3.68, z0: -3.74, z1: -3.16, y: 4.678 }, 1.2);
}

// Tapa en el mapa de luz del suelo la sombra horneada de algo que el visor ha quitado: copia encima la luz
// de una franja de suelo libre desplazada "dx" en X (mismas Z, así conserva la sombra del pie del cristal).
// zona = { x0, x1, z0, z1, y } en metros; y = altura del piso.
function borrarSombraHorneada(root, zona, dx) {
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), q = new THREE.Vector3(), w = new THREE.Vector3();
  q.set((zona.x0 + zona.x1) / 2, zona.y, (zona.z0 + zona.z1) / 2);
  // Cara de arriba del piso: triángulo horizontal a la altura del piso que contiene el centro de la zona
  let suelo = null;
  root.traverse((o) => {
    if (suelo || !o.isMesh || !o.material?.lightMap || !o.geometry.attributes.uv1 || !o.geometry.index) return;
    const pos = o.geometry.attributes.position, idx = o.geometry.index;
    o.updateMatrixWorld(true);
    for (let t = 0; t < idx.count; t += 3) {
      a.fromBufferAttribute(pos, idx.getX(t)).applyMatrix4(o.matrixWorld);
      b.fromBufferAttribute(pos, idx.getX(t + 1)).applyMatrix4(o.matrixWorld);
      c.fromBufferAttribute(pos, idx.getX(t + 2)).applyMatrix4(o.matrixWorld);
      if (Math.abs(a.y - zona.y) > 0.005 || Math.abs(b.y - zona.y) > 0.005 || Math.abs(c.y - zona.y) > 0.005) continue;
      THREE.Triangle.getBarycoord(q, a, b, c, w);
      if (w.x >= 0 && w.y >= 0 && w.z >= 0) { suelo = { o, t }; return; }
    }
  });
  if (!suelo) return;
  const { o, t } = suelo;
  const idx = o.geometry.index, uv = o.geometry.attributes.uv1;
  const ia = idx.getX(t), ib = idx.getX(t + 1), ic = idx.getX(t + 2);
  const tex = o.material.lightMap, img = tex.image;
  const W = img.width, H = img.height;
  // UV de luz lineal sobre el plano del piso (flipY = false: v = fila de la imagen)
  const aPx = (x, z) => {
    q.set(x, zona.y, z);
    THREE.Triangle.getBarycoord(q, a, b, c, w);
    return [(w.x * uv.getX(ia) + w.y * uv.getX(ib) + w.z * uv.getX(ic)) * W, (w.x * uv.getY(ia) + w.y * uv.getY(ib) + w.z * uv.getY(ic)) * H];
  };
  const esq = [aPx(zona.x0, zona.z0), aPx(zona.x1, zona.z0), aPx(zona.x0, zona.z1), aPx(zona.x1, zona.z1)];
  const i0 = Math.floor(Math.min(...esq.map((e) => e[0]))), i1 = Math.ceil(Math.max(...esq.map((e) => e[0])));
  const j0 = Math.floor(Math.min(...esq.map((e) => e[1]))), j1 = Math.ceil(Math.max(...esq.map((e) => e[1])));
  const [di, dj] = [aPx(zona.x0 + dx, zona.z0)[0] - esq[0][0], aPx(zona.x0 + dx, zona.z0)[1] - esq[0][1]].map(Math.round);
  const lienzo = img instanceof HTMLCanvasElement ? img : Object.assign(document.createElement('canvas'), { width: W, height: H });
  const ctx = lienzo.getContext('2d', { willReadFrequently: true });
  if (lienzo !== img) ctx.drawImage(img, 0, 0);
  ctx.putImageData(ctx.getImageData(i0 + di, j0 + dj, i1 - i0 + 1, j1 - j0 + 1), i0, j0);
  tex.image = lienzo;   // las copias del mapa (otro canal UV) comparten la imagen
  tex.needsUpdate = true;
}

function prepararPuerta(root) {
  const puerta = root.getObjectByName('Oficina_puerta');
  const vinilo = root.getObjectByName('Vinilo_O');
  if (!puerta) return;
  PUERTA.obj = puerta;
  PUERTA.base = puerta.position.clone();
  moverPomo(root, puerta);
  if (!vinilo || vinilo.geometry.attributes.position.count !== 4) return;
  vinilo.updateMatrixWorld(true);
  const pos = vinilo.geometry.attributes.position, uv = vinilo.geometry.attributes.uv;
  const v = [...Array(4)].map((_, i) => ({
    p: new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(vinilo.matrixWorld),
    u: uv.getX(i), w: uv.getY(i),
  }));
  const zs = v.map((e) => e.p.z), za = Math.min(...zs), zb = Math.max(...zs);
  const ua = v.find((e) => e.p.z === za).u, ub = v.find((e) => e.p.z === zb).u;
  const ys = v.map((e) => e.p.y), ya = Math.min(...ys), yb = Math.max(...ys);
  const x = v[0].p.x;
  const tramo = (z0, z1) => {
    const u = (z) => ua + (ub - ua) * (z - za) / (zb - za);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([x, yb, z0, x, ya, z0, x, yb, z1, x, ya, z1], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([u(z0), 0, u(z0), 1, u(z1), 0, u(z1), 1], 2));
    g.setIndex([0, 1, 2, 2, 1, 3]);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, vinilo.material);
    m.name = 'Vinilo_O';
    return m;
  };
  vinilo.parent.add(tramo(za, PUERTA.z0), tramo(PUERTA.z1, zb));
  const enPuerta = tramo(PUERTA.z0, PUERTA.z1);
  enPuerta.position.sub(puerta.getWorldPosition(new THREE.Vector3()));
  puerta.add(enPuerta);
  vinilo.removeFromParent();
}

function moverPuerta(dt) {
  if (!PUERTA.obj || !character) return;
  const p = character.root.position;
  const cerca = character.level === 'mezzanine' && Math.hypot(p.x - PUERTA.centro.x, p.z - PUERTA.centro.z) < PUERTA.abre;
  PUERTA.apertura = THREE.MathUtils.clamp(PUERTA.apertura + (cerca ? dt : -dt) * 1.2, 0, 1);
  const suave = (t) => { t = THREE.MathUtils.clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const ts = PUERTA.tSalida;
  const fuera = suave(PUERTA.apertura / ts);                    // 1.º sale del marco
  const corre = suave((PUERTA.apertura - ts) / (1 - ts));       // 2.º se desliza
  PUERTA.obj.position.set(PUERTA.base.x - PUERTA.salida * fuera, PUERTA.base.y, PUERTA.base.z - PUERTA.recorrido * corre);
}

async function init() {
  try {
    let pNave = 0, pAsesor = 0;
    const upd = () => setProgress('Cargando nave y técnico 3D…', (pNave * 0.62 + pAsesor * 0.38) * 95);

    const [naveGltf, asesorGltf] = await Promise.all([
      loadGLB('assets/nave.glb', (p) => { pNave = p; upd(); }),
      loadGLB('assets/asesor.glb', (p) => { pAsesor = p; upd(); }),
    ]);

    setProgress('Preparando materiales e iluminación…', 98);

    // 1. Montar la nave y afinar materiales glTF
    naveRoot = naveGltf.scene;
    let leafMasterMat = null;

    // Primera pasada: localizar el material Hojas_vegetacion con textura para compartirlo con las plantas de la oficina
    naveRoot.traverse((o) => {
      if (o.isMesh && o.material?.name?.startsWith('Hojas_vegetacion') && o.material.map) {
        leafMasterMat = o.material;
      }
    });
    if (leafMasterMat) {
      leafMasterMat.transparent = false;
      leafMasterMat.alphaTest = 0.42;
      leafMasterMat.depthWrite = true;
      leafMasterMat.side = THREE.DoubleSide;
      leafMasterMat.roughness = 0.58;
    }

    naveRoot.traverse((o) => {
      if (!o.isMesh) return;
      const m = o.material;
      const mn = m?.name || '';

      if (mn === 'Peldano_chapa') {
        m.transparent = false;
        m.alphaTest = 0.45;
        m.depthWrite = true;
        m.side = THREE.DoubleSide;
        m.aoMapIntensity = 0.85;
        if (m.map) m.map.anisotropy = 8;
        if (m.normalMap) m.normalMap.anisotropy = 8;
      } else if (mn.startsWith('Hojas_vegetacion') && leafMasterMat) {
        o.material = leafMasterMat;
      } else if (mn === 'Hormigon_pulido') {
        m.aoMapIntensity = 0.85;
        m.roughness = 0.36;
        if (m.map) m.map.anisotropy = 8;
      } else if (mn === 'Galvanizado_mate') {
        if (m.map) m.map.anisotropy = 8;
      } else if (mn.startsWith('Vidrio')) {
        m.transparent = true;
        m.opacity = 0.16;
        m.roughness = 0.05;
        m.depthWrite = false;
      } else if (mn === 'LED_panel') {
        m.emissive = new THREE.Color('#ffffff');
        m.emissiveIntensity = 1.5;
      } else if (mn === 'Policarbonato') {
        m.emissive = new THREE.Color('#fff9ee');
        m.emissiveIntensity = 0.75;
      }

      const shell = SIN_SOMBRA.test(o.name) || (o.parent && SIN_SOMBRA.test(o.parent.name));
      o.castShadow = !shell;
      o.receiveShadow = true;

      // Registrar superficies clicables para navegación
      // La chapa de la pasarela se pisa como suelo; la de la escalera lleva a subir o bajar
      let enPasarela = false;
      for (let p = o; p; p = p.parent) if (p.name === 'Pasarela_9') enPasarela = true;
      if (o.name === 'Suelo' || mn === 'Hormigon_pulido' || mn === 'Gris_oscuro_suelo' || o.name.toLowerCase().includes('tablero')
        || (enPasarela && mn === 'Peldano_chapa')) {
        clickableGround.push(o);
      } else if (mn === 'Peldano_chapa' || (o.parent && o.parent.name.toLowerCase().includes('escalera'))) {
        clickableStair.push(o);
      }
    });

    if (CON_LUZ) await aplicarLuzHorneada(naveRoot);

    scene.add(naveRoot);
    if (CON_LUZ) sombrasFijas(naveRoot);

    // 2. Colisiones: zonas transitables sacadas de la geometría (antes de añadir el personaje)
    prepararPuerta(naveRoot);
    quitarJardineraPuerta(naveRoot);
    mapa = new MapaColisiones().construir(naveRoot);
    // La hoja abierta (con su pomo) queda por fuera del marco, delante del vidrio fijo
    mapa.bloquear('mezzanine', 2.34, 2.44, PUERTA.z0 - PUERTA.recorrido, PUERTA.z1 - PUERTA.recorrido);
    prepararChoqueCamara(naveRoot);
    if (DEPURAR) {
      console.info(`Mapa de colisiones: ${mapa.msConstruccion} ms`);
      scene.add(mapa.capaDepuracion('ground', 0.03), mapa.capaDepuracion('mezzanine', STAIR.yMezz + 0.06));
    }

    // 3. Montar personaje vendedor_senior
    character = new CharacterController(scene, asesorGltf, mapa);
    camaras.setCharacter(character);
    if (DEPURAR) window.visor = { scene, camera, character, mapa, camaras, renderer };

    // Posición inicial de cámara mirando al técnico y la escalera
    camaras.colocar(new THREE.Vector3(-8.6, 2.15, 2.3), character.root.position.clone().add(new THREE.Vector3(0, 1.35, 0)));

    // El navegador solo deja sonar la voz tras un toque: al entrar arranca la bienvenida
    setProgress('Listo', 100);
    const entrar = document.getElementById('btn-entrar');
    entrar.hidden = false;
    entrar.focus();
    entrar.addEventListener('click', () => {
      character.greetWelcome();
      entrar.blur();
      loaderEl.classList.add('is-done');
      document.body.classList.add('en-visor');
      setTimeout(() => { loaderEl.hidden = true; }, 380);
    }, { once: true });
  } catch (err) {
    console.error(err);
    setProgress('Error al cargar el showroom 3D: ' + (err?.message || err), 100);
  }
}


// ---------- Selector de cámara (Libre · 3ª · 1ª) ----------
const esTactil = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
const botonesCam = [...document.querySelectorAll('#cam-modos [data-modo]')];
const miraEl = document.getElementById('mira');
const avisoRaton = document.getElementById('aviso-raton');
const ratonCapturado = () => document.pointerLockElement === canvas;

function pintarModo(modo) {
  botonesCam.forEach((b) => {
    const on = b.dataset.modo === modo;
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  miraEl.hidden = modo !== 'primera';
  altEl.hidden = !(modo === 'libre' && esTactil);
  if (modo !== 'libre') altDron = 0;
  avisoRaton.hidden = !(modo === 'primera' && !esTactil && !ratonCapturado());
  if (modo !== 'primera' && ratonCapturado()) document.exitPointerLock();
}
camaras.onCambio = pintarModo;

// Dron en táctil: botones de subir y bajar (se mantienen pulsados)
const altEl = document.getElementById('dron-alt');
let altDron = 0;
altEl.querySelectorAll('[data-alt]').forEach((b) => {
  const fin = () => { altDron = 0; b.classList.remove('is-on'); };
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    b.setPointerCapture(e.pointerId);
    altDron = Number(b.dataset.alt);
    b.classList.add('is-on');
  });
  b.addEventListener('pointerup', fin);
  b.addEventListener('pointercancel', fin);
});
pintarModo(camaras.modo);
botonesCam.forEach((b) => b.addEventListener('click', () => { camaras.setModo(b.dataset.modo); b.blur(); }));
document.addEventListener('pointerlockchange', () => pintarModo(camaras.modo));

// ---------- Teclado: WASD / flechas para moverse, Espacio pausa en la escalera, V cambia de cámara ----------
const keys = new Set();
const ORDEN_CAM = ['tercera', 'primera', 'libre'];
window.addEventListener('keydown', (e) => {
  if (!loaderEl.hidden) return;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.code === 'Space' && !e.repeat && character) {
    character.togglePause();
    return;
  }
  if (e.code === 'KeyV' && !e.repeat) {
    camaras.setModo(ORDEN_CAM[(ORDEN_CAM.indexOf(camaras.modo) + 1) % ORDEN_CAM.length]);
    return;
  }
  keys.add(e.code);
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

// ---------- Ratón y tacto ----------
// Un dedo (o botón izquierdo): girar. Dos dedos: pellizco = zoom (en el dron, avanzar) y arrastre = mover el
// dron de lado o en altura. Botón derecho o Mayús + arrastre: lo mismo. Toque sin arrastre: caminar.
// 1ª persona con ratón: el primer clic captura el ratón (mirar como en un juego); Esc lo suelta.
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const punteros = new Map();   // pointerId -> { x, y }
let gesto = null;             // { x0, y0, multi, arrastre, desplazar, pinch, cx, cy }

const distPunteros = () => { const [a, b] = [...punteros.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
const centroPunteros = () => { const [a, b] = [...punteros.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener('pointerdown', (e) => {
  if (ratonCapturado()) {
    gesto = { x0: 0, y0: 0, multi: false, arrastre: false, capturado: true };
    return;
  }
  punteros.set(e.pointerId, { x: e.clientX, y: e.clientY });
  canvas.setPointerCapture(e.pointerId);
  if (punteros.size === 1) {
    gesto = { x0: e.clientX, y0: e.clientY, multi: false, arrastre: false, desplazar: e.button === 2 || e.shiftKey };
  } else if (punteros.size === 2 && gesto) {
    gesto.multi = true;
    gesto.pinch = distPunteros();
    ({ x: gesto.cx, y: gesto.cy } = centroPunteros());
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (ratonCapturado()) {
    camaras.girar(e.movementX, e.movementY, 0.55);
    return;
  }
  const p = punteros.get(e.pointerId);
  if (!p || !gesto) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX;
  p.y = e.clientY;
  if (punteros.size >= 2) {
    const d = distPunteros();
    if (d > 10 && gesto.pinch > 10) camaras.zoom(gesto.pinch / d);
    gesto.pinch = d;
    const c = centroPunteros();
    camaras.desplazar(c.x - gesto.cx, c.y - gesto.cy);
    gesto.cx = c.x;
    gesto.cy = c.y;
    return;
  }
  if (gesto.multi) return; // queda un dedo tras el pellizco: no girar de golpe
  if (Math.hypot(e.clientX - gesto.x0, e.clientY - gesto.y0) > 5) gesto.arrastre = true;
  if (!gesto.arrastre) return;
  if (gesto.desplazar) camaras.desplazar(dx, dy);
  else camaras.girar(dx, dy);
});

function finPuntero(e) {
  if (gesto?.capturado) {
    gesto = null;
    if (e.type === 'pointerup' && e.button === 0) tocar(0, 0);
    return;
  }
  if (!punteros.has(e.pointerId)) return;
  punteros.delete(e.pointerId);
  if (punteros.size || !gesto) return;
  const fue = gesto;
  gesto = null;
  if (e.type !== 'pointerup' || fue.multi || fue.arrastre || fue.desplazar) return;
  if (camaras.modo === 'primera' && !esTactil && e.pointerType === 'mouse') {
    canvas.requestPointerLock?.();
    return;
  }
  const r = canvas.getBoundingClientRect();
  tocar(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
}
canvas.addEventListener('pointerup', finPuntero);
canvas.addEventListener('pointercancel', finPuntero);

// Toque o clic en la escena (coordenadas normalizadas; en 1ª persona capturada, el centro de la pantalla)
function tocar(x, y) {
  if (!character) return;
  ndc.set(x, y);
  raycaster.setFromCamera(ndc, camera);

  // Cámara libre (dron): tocar no hace nada; el personaje se queda quieto
  if (camaras.modo === 'libre') return;

  // 1. ¿Clic sobre la escalera? -> subir o bajar automáticamente
  const stairHits = raycaster.intersectObjects(clickableStair, false);
  if (stairHits.length && stairHits[0].distance < 22) {
    if (character.level === 'ground') character.startClimbUp();
    else character.startClimbDown();
    return;
  }

  // 2. ¿Clic en el suelo o en el tablero de la entreplanta? -> caminar hasta allí por un camino libre.
  //    Si es la otra planta, primero sube o baja la escalera.
  const groundHits = raycaster.intersectObjects(clickableGround, false);
  const hit = groundHits.find((h) => Math.abs(h.point.y) < 0.65 || Math.abs(h.point.y - STAIR.yTop) < 0.65);
  if (hit) {
    const arriba = hit.point.y > 2;
    const punto = hit.point.clone();
    if (arriba === (character.level === 'mezzanine')) {
      character.walkTo(punto, { showRing: true });
    } else {
      character.showRing(punto);
      const luego = () => character.walkTo(punto, { showRing: true });
      if (arriba) character.startClimbUp(luego);
      else character.startClimbDown(luego);
    }
  }
}

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  camaras.zoom(Math.exp(e.deltaY * 0.0011));
}, { passive: false });

// ---------- Bucle principal ----------
const camFwd = new THREE.Vector3();
function getManualMoveInput() {
  let fwd = 0, right = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) fwd += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) fwd -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) right += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) right -= 1;
  if (Math.abs(joyInput.x) > 0.1 || Math.abs(joyInput.y) > 0.1) {
    right += joyInput.x;
    fwd += joyInput.y;
  }
  if (Math.abs(fwd) < 0.01 && Math.abs(right) < 0.01) return { vec: null, rawFwd: 0, rawRight: 0 };

  // Dirección relativa a hacia dónde mira la cámara en el plano XZ
  camaras.adelante(camFwd);
  const camRight = new THREE.Vector3(-camFwd.z, 0, camFwd.x);
  return {
    vec: camFwd.clone().multiplyScalar(fwd).addScaledVector(camRight, right),
    rawFwd: fwd,
    rawRight: right,
  };
}

function onResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', onResize);
onResize();

const clock = new THREE.Clock();

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.08);

  if (character) {
    const manual = getManualMoveInput();
    if (camaras.modo === 'libre') {
      // En cámara libre las teclas y el joystick pilotan el dron, no al personaje
      let sube = altDron;
      if (keys.has('KeyE') || keys.has('PageUp')) sube += 1;
      if (keys.has('KeyQ') || keys.has('PageDown')) sube -= 1;
      camaras.moverLibre(manual.rawFwd, manual.rawRight, THREE.MathUtils.clamp(sube, -1, 1),
        keys.has('ShiftLeft') || keys.has('ShiftRight'));
      character.update(dt, null, 0, 0);
    } else {
      character.update(dt, manual.vec, manual.rawFwd, manual.rawRight);
    }
    moverPuerta(dt);
    camaras.update(dt);
  }

  renderer.render(scene, camera);
});

init();

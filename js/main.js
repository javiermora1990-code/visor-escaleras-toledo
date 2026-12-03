import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

import { CharacterController, STAIR, WORKBENCH_SPOT, WALKWAY_SPOT } from './character.js';
import { HotspotsSystem, HOTSPOTS } from './hotspots.js';
import { UIController } from './ui.js';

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

// ---------- Cámara y controles ----------
const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.08, 180);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxPolarAngle = Math.PI * 0.492;
controls.minDistance = 0.4;
controls.maxDistance = 26;
controls.screenSpacePanning = true;

// Límites interiores de la nave (márgenes respecto a ±15 x ±10 y techo 10.66 m)
const NAVE_MIN = new THREE.Vector3(-14.5, 0.28, -9.5);
const NAVE_MAX = new THREE.Vector3(14.5, 9.75, 9.5);

let camMode = 'third'; // 'third' | 'first' | 'orbit'
let camAnim = null;    // animación suave de cámara para Vista Libre / Zoom de ficha

// Parámetros de cámara en 3ª persona (órbita interactiva alrededor del personaje, lado +Z mirando a escalera + oficina)
const tpState = {
  yaw: -0.62,            // cámara en -X/+Z mirando hacia +X/-Z (encuadre héroe con escalera, entreplanta y oficina)
  pitch: 0.16,           // elevación natural
  dist: 4.9,             // distancia zoom inicial
  smoothPos: new THREE.Vector3(-8.5, 2.2, 1.8),
  smoothLook: new THREE.Vector3(-4.2, 1.45, -3.0),
};
// Parámetros de mirada libre en 1ª persona
const fpState = {
  yawOffset: 0,
  pitch: -0.04,
};

let character = null;
let naveRoot = null;
const clickableGround = [];
const clickableStair = [];

// ---------- Sistemas UI y Hotspots ----------
const hotspots = new HotspotsSystem(scene, camera, (hs) => {
  ui.showInfo(hs);
  setCameraMode('orbit', false);
  flyCameraTo(hs.camPos, hs.camTgt, 46);
});

const ui = new UIController({
  onModeChange: (mode) => setCameraMode(mode, true),
  onToggleXRay: (on) => hotspots.setXRay(on),
  onStopSelect: (stop) => goToStop(stop),
  onInfoClose: () => hotspots.setActive(null),
  onReturnToTour: () => setCameraMode('third', true),
  onAction: (action) => handleAction(action),
});

function setCameraMode(mode, syncView = true) {
  camMode = mode;
  camAnim = null;
  ui.setModeUI(mode);
  controls.enabled = mode === 'orbit';
  if (character) {
    character.setModelVisible(mode !== 'first');
  }

  if (mode === 'first') {
    fpState.yawOffset = 0;
    fpState.pitch = -0.04;
    camera.fov = 62;
    camera.updateProjectionMatrix();
  } else {
    camera.fov = 48;
    camera.updateProjectionMatrix();
  }

  if (mode === 'third' && syncView && character) {
    // Alinear suavemente detrás de donde mira el personaje
    tpState.smoothPos.copy(camera.position);
    tpState.smoothLook.copy(character.root.position).add(new THREE.Vector3(0, 1.35, 0));
  }
}

function flyCameraTo(pos, tgt, fov = 48) {
  camAnim = {
    t: 0,
    p0: camera.position.clone(),
    p1: pos.clone(),
    t0: controls.target.clone(),
    t1: tgt.clone(),
    f0: camera.fov,
    f1: fov,
  };
}

function goToStop(stop) {
  if (!character) return;
  ui.closeInfo();
  switch (stop) {
    case 'general':
      setCameraMode('orbit', false);
      flyCameraTo(new THREE.Vector3(-8.5, 2.1, 3.6), new THREE.Vector3(-0.8, 2.3, -4.0), 48);
      break;
    case 'escalera':
      setCameraMode('third', true);
      tpState.yaw = -0.58;
      tpState.pitch = 0.16;
      tpState.dist = 4.8;
      if (character.level === 'mezzanine') {
        character.startClimbDown();
      } else {
        character.walkTo(STAIR.footPos, { showRing: false, endYaw: Math.PI / 2 });
      }
      break;
    case 'subir':
      if (camMode === 'orbit') setCameraMode('third', true);
      tpState.yaw = -0.45;
      tpState.pitch = 0.14;
      tpState.dist = 4.6;
      if (character.level === 'mezzanine') {
        character.startClimbDown();
      } else {
        character.startClimbUp();
      }
      break;
    case 'entreplanta':
      setCameraMode('orbit', false);
      flyCameraTo(new THREE.Vector3(2.2, 6.2, -2.5), new THREE.Vector3(-1.4, 3.8, -4.0), 50);
      break;
    case 'pasarela':
      setCameraMode('third', true);
      tpState.yaw = 0.65;
      tpState.dist = 4.0;
      if (character.level === 'mezzanine') {
        character.startClimbDown(() => character.walkTo(WALKWAY_SPOT, { showRing: false, endYaw: Math.PI }));
      } else {
        character.walkTo(WALKWAY_SPOT, { showRing: false, endYaw: Math.PI });
      }
      break;
    case 'mesa':
      setCameraMode('third', true);
      tpState.yaw = 0.25;
      tpState.dist = 3.4;
      character.goToWorkbenchAndShowPlans(() => ui.openPlans(0));
      break;
  }
}

function handleAction(action) {
  if (!character) return;
  if (action === 'climb_up') {
    ui.closeInfo();
    if (camMode === 'orbit') setCameraMode('third', true);
    tpState.yaw = -0.45;
    tpState.pitch = 0.14;
    character.startClimbUp();
  } else if (action === 'climb_down') {
    ui.closeInfo();
    if (camMode === 'orbit') setCameraMode('third', true);
    character.startClimbDown();
  } else if (action === 'climb_fp') {
    ui.closeInfo();
    setCameraMode('first', true);
    character.startClimbUp();
  } else if (action === 'open_plans') {
    ui.closeInfo();
    setCameraMode('third', true);
    character.goToWorkbenchAndShowPlans(() => ui.openPlans(0));
  } else if (action === 'open_plan_0') {
    ui.openPlans(0);
  } else if (action === 'open_calc') {
    ui.closeInfo();
    document.getElementById('calc-drawer').hidden = false;
  } else if (action === 'show_pasarela_info') {
    const hs = HOTSPOTS.find((h) => h.id === 'pasarela');
    if (hs) {
      hotspots.setActive(hs.id);
      ui.showInfo(hs);
    }
  }
}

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
  // La nave ya trae sus sombras horneadas: en tiempo real solo proyecta el personaje
  root.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  for (const o of sombras) {
    const capa = new THREE.Mesh(o.geometry, new THREE.ShadowMaterial({ opacity: 0.28, polygonOffset: true, polygonOffsetFactor: -1 }));
    capa.receiveShadow = true;
    capa.raycast = () => {};
    o.add(capa);
  }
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
      if (o.name === 'Suelo' || mn === 'Hormigon_pulido' || mn === 'Gris_oscuro_suelo' || o.name.toLowerCase().includes('tablero')) {
        clickableGround.push(o);
      }
      if (mn === 'Peldano_chapa' || (o.parent && o.parent.name.toLowerCase().includes('escalera'))) {
        clickableStair.push(o);
      }
    });

    if (CON_LUZ) await aplicarLuzHorneada(naveRoot);

    scene.add(naveRoot);
    hotspots.registerNaveMeshes(naveRoot);

    // 2. Montar personaje vendedor_senior
    character = new CharacterController(scene, asesorGltf);

    // Posición inicial de cámara mirando al técnico y la escalera
    camera.position.set(-8.6, 2.15, 2.3);
    controls.target.set(-3.2, 1.5, -3.5);
    tpState.smoothPos.copy(camera.position);
    tpState.smoothLook.copy(character.root.position).add(new THREE.Vector3(0, 1.35, 0));
    setCameraMode('third', false);

    // Saludo inicial al visitante
    setTimeout(() => character.greetWelcome(), 450);

    setProgress('Listo', 100);
    loaderEl.classList.add('is-done');
    setTimeout(() => { loaderEl.hidden = true; }, 380);
  } catch (err) {
    console.error(err);
    setProgress('Error al cargar el showroom 3D: ' + (err?.message || err), 100);
  }
}

// ---------- Entrada de teclado (WASD / Flechas / Espacio pausa) ----------
const keys = new Set();
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
    e.preventDefault();
  }
  if (e.code === 'Space' && !e.repeat && character) {
    character.togglePause();
    return;
  }
  keys.add(e.code);
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

// ---------- Interacción de ratón / tacto (orbitar en 3ª/1ª persona + clic en el suelo para caminar) ----------
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let pointerDown = null;
let draggingCam = false;

canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  pointerDown = { x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, id: e.pointerId };
  draggingCam = false;
  if (camMode !== 'orbit') {
    canvas.setPointerCapture(e.pointerId);
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (!pointerDown || e.pointerId !== pointerDown.id) return;
  const dx = e.clientX - pointerDown.lastX;
  const dy = e.clientY - pointerDown.lastY;
  pointerDown.lastX = e.clientX;
  pointerDown.lastY = e.clientY;

  if (Math.hypot(e.clientX - pointerDown.x, e.clientY - pointerDown.y) > 5) {
    draggingCam = true;
  }

  if (camMode === 'third' && draggingCam) {
    tpState.yaw -= dx * 0.0065;
    tpState.pitch = THREE.MathUtils.clamp(tpState.pitch + dy * 0.0055, -0.12, 1.05);
  } else if (camMode === 'first' && draggingCam) {
    fpState.yawOffset -= dx * 0.0055;
    fpState.pitch = THREE.MathUtils.clamp(fpState.pitch - dy * 0.0045, -0.75, 0.72);
  }
});

canvas.addEventListener('pointerup', (e) => {
  if (!pointerDown || e.pointerId !== pointerDown.id) return;
  const wasClick = !draggingCam && Math.hypot(e.clientX - pointerDown.x, e.clientY - pointerDown.y) <= 6;
  pointerDown = null;

  if (wasClick && character && (camMode === 'third' || camMode === 'first')) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);

    // 1. ¿Hizo clic sobre la escalera? -> subir o bajar automáticamente
    const stairHits = raycaster.intersectObjects(clickableStair, false);
    if (stairHits.length && stairHits[0].distance < 22) {
      if (character.level === 'ground') character.startClimbUp();
      else character.startClimbDown();
      return;
    }

    // 2. ¿Hizo clic en el suelo o en el tablero de la entreplanta? -> caminar hasta allí
    const groundHits = raycaster.intersectObjects(clickableGround, false);
    if (groundHits.length) {
      // Filtrar por el nivel actual del personaje
      const targetY = character.level === 'mezzanine' ? STAIR.yTop : 0;
      const hit = groundHits.find((h) => Math.abs(h.point.y - targetY) < 0.65);
      if (hit) {
        character.walkTo(hit.point, { showRing: true });
      }
    }
  }
});

canvas.addEventListener('wheel', (e) => {
  if (camMode === 'third') {
    e.preventDefault();
    tpState.dist = THREE.MathUtils.clamp(tpState.dist + e.deltaY * 0.0035, 2.2, 8.2);
  }
}, { passive: false });

controls.addEventListener('start', () => { camAnim = null; });

// ---------- Bucle principal ----------
function getManualMoveInput() {
  let fwd = 0, right = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) fwd += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) fwd -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) right += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) right -= 1;

  if (Math.abs(ui.joyInput.x) > 0.1 || Math.abs(ui.joyInput.y) > 0.1) {
    right += ui.joyInput.x;
    fwd += ui.joyInput.y;
  }
  if (Math.abs(fwd) < 0.01 && Math.abs(right) < 0.01) return { vec: null, rawFwd: 0 };

  // Dirección relativa a hacia dónde mira la cámara en el plano XZ
  const camFwd = new THREE.Vector3();
  camera.getWorldDirection(camFwd);
  camFwd.y = 0;
  if (camFwd.lengthSq() < 1e-4) camFwd.set(0, 0, -1);
  camFwd.normalize();
  const camRight = new THREE.Vector3(-camFwd.z, 0, camFwd.x);

  return {
    vec: camFwd.multiplyScalar(fwd).addScaledVector(camRight, right),
    rawFwd: fwd,
  };
}

function updateContextButton() {
  if (!character || character.isClimbing()) {
    ui.setContextAction(null, null);
    return;
  }
  const p = character.root.position;
  if (character.level === 'ground' && p.distanceTo(WORKBENCH_SPOT) < 2.2) {
    ui.setContextAction('Abrir los 6 planos técnicos', 'open_plans');
  } else if (character.level === 'ground' && p.distanceTo(WALKWAY_SPOT) < 2.0) {
    ui.setContextAction('Ver ficha Pasarela 9 peldaños (0°)', 'show_pasarela_info');
  } else {
    ui.setContextAction(null, null);
  }
}

function clampOrbitCamera() {
  controls.target.clamp(NAVE_MIN, NAVE_MAX);
  camera.position.clamp(NAVE_MIN, NAVE_MAX);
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
const desiredPos = new THREE.Vector3();
const desiredLook = new THREE.Vector3();

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.08);

  if (character) {
    const allowManual = camMode !== 'orbit' || character.mode === 'on_stairs';
    const manual = allowManual ? getManualMoveInput() : { vec: null, rawFwd: 0 };
    character.update(dt, manual.vec, manual.rawFwd);
    updateContextButton();

    const p = character.root.position;

    if (camMode === 'third') {
      const lookY = p.y + 1.42;
      desiredLook.set(p.x, lookY, p.z);
      const horiz = Math.cos(tpState.pitch) * tpState.dist;
      const vert = Math.sin(tpState.pitch) * tpState.dist;
      desiredPos.set(
        p.x + Math.sin(tpState.yaw) * horiz,
        lookY + vert + 0.2,
        p.z + Math.cos(tpState.yaw) * horiz,
      );
      desiredPos.clamp(NAVE_MIN, NAVE_MAX);

      const k = 1 - Math.exp(-dt * 7.5);
      tpState.smoothPos.lerp(desiredPos, k);
      tpState.smoothLook.lerp(desiredLook, k);
      camera.position.copy(tpState.smoothPos);
      camera.lookAt(tpState.smoothLook);
    } else if (camMode === 'first') {
      const eyeY = p.y + 1.68;
      const totalYaw = character.yaw + fpState.yawOffset;
      camera.position.set(p.x, eyeY, p.z);
      const lookDist = 3.0;
      const climbingUp = character.mode === 'climb_up' || (character.mode === 'on_stairs' && character.stairFacing > 0);
      const pitch = character.isClimbing()
        ? (climbingUp ? 0.22 : -0.35) + fpState.pitch
        : fpState.pitch;
      desiredLook.set(
        p.x + Math.sin(totalYaw) * Math.cos(pitch) * lookDist,
        eyeY + Math.sin(pitch) * lookDist,
        p.z + Math.cos(totalYaw) * Math.cos(pitch) * lookDist,
      );
      camera.lookAt(desiredLook);
    } else {
      if (camAnim) {
        camAnim.t = Math.min(1, camAnim.t + dt / 1.05);
        const k = camAnim.t < 0.5 ? 4 * camAnim.t ** 3 : 1 - (-2 * camAnim.t + 2) ** 3 / 2;
        camera.position.lerpVectors(camAnim.p0, camAnim.p1, k);
        controls.target.lerpVectors(camAnim.t0, camAnim.t1, k);
        camera.fov = camAnim.f0 + (camAnim.f1 - camAnim.f0) * k;
        camera.updateProjectionMatrix();
        if (camAnim.t >= 1) camAnim = null;
      }
      controls.update();
      clampOrbitCamera();
    }

    hotspots.update(p);
  }

  renderer.render(scene, camera);
});

init();

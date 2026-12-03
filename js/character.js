import * as THREE from 'three';

const WALK_CYCLE_DIST = 1.9297;               // avance de un ciclo de Caminar (lo imprime export_asesor_anim.py)
const WALK_TIME_SCALE = 1.0;
const STEP_SIZE = 0.222915;                   // paso exacto medido sobre los 21 peldaños (4.4583 / 20)
const STEP_COUNT = 21;
const CLIMB_SPAN = STEP_COUNT * STEP_SIZE;    // 4.681215 m exactos (Peldaño 0 suelo -> Peldaño 21)
const CLIMB_TIME_SCALE = 1.0;                 // cada ciclo de Subir/Bajar avanza 2 peldaños
const STAIR_START_PHASE = 0.30;               // u=0.30: pie izquierdo centrado plano en el peldaño, derecho en vuelo

// Coordenadas exactas medidas sobre los 21 peldaños reales de escena_12mas9.blend:
// Peldaño k: cx(k) = topZ(k) - 3.9855 | Peldano_01: cx=-3.7612, topZ=0.2243 | Peldano_21: cx=+0.6971, topZ=4.6826
// Centro geométrico del zapato = +0.0862 m delante de la raíz -> subir y bajar tienen distinto X de raíz.
export const STAIR = {
  z: -4.0,
  yBase: 0.0014,          // Peldaño virtual 0 (rasante del suelo)
  yTop: 4.6826,           // Rasante superior de Peldano_21
  yMezz: 4.6780,          // Rasante superior de EP_tablero (entreplanta)
  xStartUp: -4.0753,      // raíz en Peldaño 0 mirando +X (zapato centrado dentro de huella de 300 mm)
  xEndUp: 0.6059,         // raíz en Peldaño 21 mirando +X
  xStartDown: 0.7033,     // raíz en Peldaño 21 mirando -X (talón delante del vuelo del peldaño superior, 0 choque)
  xEndDown: -3.9779,      // raíz en Peldaño 0 mirando -X
  footPos: new THREE.Vector3(-4.58, 0, -4.0),
  topPos: new THREE.Vector3(1.38, 4.678, -4.0),
};

// Obstáculos 2D en planta baja [minX, maxX, minZ, maxZ]
const GROUND_OBSTACLES = [
  [-8.25, -5.35, -10.0, -8.95],  // Banco de trabajo
  [-8.85, -4.95, -7.55, -6.05],  // Pasarela de 9 peldaños
  [-4.15,  1.25, -4.68, -3.32],  // Huella lateral de la escalera
  [-5.35, -4.15, -9.85, -9.10],  // Banner Toledo
  [-15.0, -13.1, -10.0,  9.50],  // Racks muro oeste
  [-15.0,  15.0,   7.8, 10.00],  // Racks muro sur
  [ 2.10, 14.30, -9.60, -1.00],  // Zona racks y bancos bajo entreplanta
];

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export class CharacterController {
  constructor(scene, gltf) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.name = 'AsesorSenior';
    this.model = gltf.scene;
    this.root.add(this.model);

    // Ajuste fino de materiales del personaje para Three.js
    this.model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      const m = o.material;
      if (!m) return;
      const n = m.name || '';
      if (n.includes('short02') || n.includes('eyebrow') || n.includes('eyelashes')) {
        m.transparent = true;
        m.alphaTest = 0.22;
        m.depthWrite = true;
        m.side = THREE.DoubleSide;
      } else if (n.includes('Gafas_cristal')) {
        m.transparent = true;
        m.opacity = 0.14;
        m.roughness = 0.04;
        m.metalness = 0.1;
        m.depthWrite = false;
      } else if (n.includes('logo')) {
        m.transparent = true;
        m.alphaTest = 0.1;
        m.depthWrite = false;
      }
    });

    // Posición inicial elegante cerca del pie de la escalera mirando al visitante
    this.root.position.set(-5.7, 0, -2.0);
    this.yaw = Math.atan2(-2.5, 5.0);
    this.root.rotation.y = this.yaw;
    this.scene.add(this.root);

    // Animaciones
    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = {};
    for (const clip of gltf.animations) {
      this.actions[clip.name] = this.mixer.clipAction(clip);
    }
    this.currentAction = null;
    this.currentAnimName = '';

    // Velocidades (m/s a timeScale 1) sacadas de la duración real de cada ciclo, para que los pies no patinen
    const dur = (n) => this.actions[n].getClip().duration;
    this.walkSpeed = (WALK_CYCLE_DIST / dur('Caminar')) * WALK_TIME_SCALE;
    this.climbUpSpeed = ((2 * STEP_SIZE) / dur('Subir_escalera')) * CLIMB_TIME_SCALE;
    this.climbDownSpeed = ((2 * STEP_SIZE) / dur('Bajar_escalera')) * CLIMB_TIME_SCALE;

    // Voz de la bienvenida (sincronizada con la animación Saludo)
    this.voice = new Audio('assets/audio/Bienvenida_Alvaro.mp3');
    this.voice.preload = 'auto';

    // Estado de navegación
    this.level = 'ground'; // 'ground' | 'mezzanine'
    this.mode = 'idle';    // 'idle' | 'walk_to' | 'on_stairs' | 'climb_up' | 'climb_down' | 'action_once'
    this.targetPos = null;
    this.targetYaw = null;
    this.onArrive = null;
    this.stairS = 0;       // progreso en [0, CLIMB_SPAN] (0 = suelo, CLIMB_SPAN = peldaño 21)
    this.stairFacing = 1;  // +1 mirando arriba (+X), -1 mirando abajo (-X)
    this.stairStage = '';  // 'approach' | 'climb' | 'exit'
    this.exitHold = null;  // al salir de la escalera con la flecha pulsada: seguir recto hasta soltarla
    this.stairHold = null; // flechas mantenidas en la escalera y el sentido que se les dio al pulsarlas
    this.paused = false;   // pausa manual con barra espaciadora
    this.actionTimer = 0;
    this.actionDoneCb = null;

    // Aro indicador en el suelo al hacer clic
    this._createTargetRing();

    // Arrancar en reposo; la bienvenida la lanza el botón de entrada
    this.playAnim('Idle', { fade: 0 });
  }

  _createTargetRing() {
    const geo = new THREE.RingGeometry(0.18, 0.28, 32);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffd200,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ring = new THREE.Mesh(geo, mat);
    this.ring.visible = false;
    this.ringTime = 0;
    this.scene.add(this.ring);
  }

  showRing(pos) {
    this.ring.position.set(pos.x, pos.y + 0.025, pos.z);
    this.ring.visible = true;
    this.ringTime = 0;
  }

  playAnim(name, { fade = 0.22, loop = THREE.LoopRepeat, timeScale = 1.0, startPhase = 0 } = {}) {
    const next = this.actions[name];
    if (!next) return;
    if (name !== 'Saludo' && name !== 'Idle') this.voice.pause(); // al echar a andar, calla
    if (this.currentAnimName === name && loop === THREE.LoopRepeat) {
      next.timeScale = timeScale;
      return;
    }
    next.reset();
    next.setLoop(loop, loop === THREE.LoopOnce ? 1 : Infinity);
    next.clampWhenFinished = loop === THREE.LoopOnce;
    next.timeScale = timeScale;
    if (startPhase > 0) {
      const dur = next.getClip().duration || 1;
      next.time = (startPhase % 1) * dur;
    }
    next.enabled = true;
    next.play();
    if (this.currentAction && this.currentAction !== next && fade > 0) {
      this.currentAction.crossFadeTo(next, fade, true);
    } else if (this.currentAction && this.currentAction !== next) {
      this.currentAction.stop();
    }
    this.currentAction = next;
    this.currentAnimName = name;
  }

  playOnce(name, durationSec, onDone = null) {
    this.mode = 'action_once';
    this.targetPos = null;
    this.ring.visible = false;
    this.playAnim(name, { fade: 0.22, loop: THREE.LoopOnce, timeScale: 1.0 });
    this.actionTimer = durationSec;
    this.actionDoneCb = onDone;
  }

  greetWelcome() {
    this.voice.currentTime = 0;
    this.voice.play().catch(() => {});
    this.playOnce('Saludo', this.actions.Saludo.getClip().duration, () => {
      this.mode = 'idle';
      this.playAnim('Idle', { fade: 0.35 });
    });
  }

  walkTo(point, { showRing = true, endYaw = null, onArrive = null } = {}) {
    if (this.mode === 'climb_up' || this.mode === 'climb_down') return;
    const p = point.clone();
    p.y = this.level === 'mezzanine' ? STAIR.yMezz : 0;
    this._clampPosition(p, this.level);
    this.targetPos = p;
    this.targetYaw = endYaw;
    this.onArrive = onArrive;
    this.mode = 'walk_to';
    if (showRing) this.showRing(p);
  }

  startClimbUp(onDone = null) {
    this.ring.visible = false;
    this.onArrive = onDone;
    if (this.level === 'mezzanine') {
      // Ya está arriba: llevar al rellano junto a la escalera
      this.walkTo(STAIR.topPos, { showRing: false, endYaw: -Math.PI / 2, onArrive: onDone });
      return;
    }
    this.mode = 'climb_up';
    this.stairStage = 'approach';
    this.stairS = 0;
  }

  startClimbDown(onDone = null) {
    this.ring.visible = false;
    this.onArrive = onDone;
    if (this.level === 'ground') {
      this.walkTo(STAIR.footPos, { showRing: false, endYaw: Math.PI / 2, onArrive: onDone });
      return;
    }
    this.mode = 'climb_down';
    this.stairStage = 'approach';
    this.stairS = 0;
  }

  isClimbing() {
    return this.mode === 'on_stairs' || this.mode === 'climb_up' || this.mode === 'climb_down';
  }

  togglePause() {
    if (!this.isClimbing()) return false;
    this.paused = !this.paused;
    if (this.currentAction) {
      this.currentAction.timeScale = this.paused ? 0 : CLIMB_TIME_SCALE;
    }
    return this.paused;
  }

  enterStairsManual(fromTop = false) {
    this.ring.visible = false;
    this.targetPos = null;
    this.onArrive = null;
    this.paused = false;
    this.mode = 'on_stairs';
    this.stairHold = { keys: null, drive: fromTop ? -1 : 1 };
    if (fromTop) {
      this.stairFacing = -1;
      this.stairS = CLIMB_SPAN;
      this.yaw = -Math.PI / 2;
      this.root.rotation.y = this.yaw;
      this.root.position.set(STAIR.xStartDown, STAIR.yTop, STAIR.z);
      this.playAnim('Bajar_escalera', { fade: 0.14, timeScale: CLIMB_TIME_SCALE, startPhase: STAIR_START_PHASE });
      this._syncStairPhase('Bajar_escalera', 0);
    } else {
      this.stairFacing = 1;
      this.stairS = 0;
      this.yaw = Math.PI / 2;
      this.root.rotation.y = this.yaw;
      this.root.position.set(STAIR.xStartUp, STAIR.yBase, STAIR.z);
      this.playAnim('Subir_escalera', { fade: 0.14, timeScale: CLIMB_TIME_SCALE, startPhase: STAIR_START_PHASE });
      this._syncStairPhase('Subir_escalera', 0);
    }
  }

  _clampPosition(p, level) {
    if (level === 'mezzanine') {
      // Rellano frente a oficina (x: 1.08..2.25, z: -8.9..-1.15) o pasillo frontal (z: -1.45..-1.12)
      p.x = THREE.MathUtils.clamp(p.x, 1.08, 13.4);
      p.z = THREE.MathUtils.clamp(p.z, -8.9, -1.15);
      // Evitar atravesar los cristales de la oficina (x > 2.25 y z < -1.55)
      if (p.x > 2.25 && p.z < -1.55) {
        const dx = p.x - 2.25;
        const dz = -1.55 - p.z;
        if (dx < dz) p.x = 2.25;
        else p.z = -1.55;
      }
      p.y = STAIR.yMezz;
      return;
    }

    p.x = THREE.MathUtils.clamp(p.x, -12.9, 13.6);
    p.z = THREE.MathUtils.clamp(p.z, -9.05, 7.6);
    p.y = 0;

    // Empujar suavemente fuera de obstáculos AABB
    for (const [minX, maxX, minZ, maxZ] of GROUND_OBSTACLES) {
      if (p.x > minX && p.x < maxX && p.z > minZ && p.z < maxZ) {
        const dl = p.x - minX;
        const dr = maxX - p.x;
        const db = p.z - minZ;
        const df = maxZ - p.z;
        const m = Math.min(dl, dr, db, df);
        if (m === dl) p.x = minX;
        else if (m === dr) p.x = maxX;
        else if (m === db) p.z = minZ;
        else p.z = maxZ;
      }
    }
  }

  _turnToward(targetYaw, dt, speed = 7.5) {
    const diff = wrapAngle(targetYaw - this.yaw);
    const step = Math.sign(diff) * Math.min(Math.abs(diff), speed * dt);
    this.yaw = wrapAngle(this.yaw + step);
    this.root.rotation.y = this.yaw;
    return Math.abs(diff);
  }

  update(dt, manualDir = null, rawFwd = 0, rawRight = 0) {
    if (!manualDir) {
      this.stairHold = null;
      this.exitHold = null;
    }
    dt = Math.min(dt, 0.08);
    if (!this.paused) {
      this.mixer.update(dt);
    }

    // Animar el aro indicador
    if (this.ring.visible) {
      this.ringTime += dt;
      const s = 1 + 0.14 * Math.sin(this.ringTime * 6.0);
      this.ring.scale.set(s, 1, s);
    }

    // Si está en modo automático de escalera y el usuario pulsa flechas/WASD, pasar a control manual inmediato
    if ((this.mode === 'climb_up' || this.mode === 'climb_down') && this.stairStage === 'climb' && manualDir && manualDir.lengthSq() > 0.01) {
      this.paused = false;
      this.stairFacing = this.mode === 'climb_up' ? 1 : -1;
      if (this.mode === 'climb_down') {
        this.stairS = THREE.MathUtils.clamp(CLIMB_SPAN - this.stairS, 0, CLIMB_SPAN);
      }
      this.mode = 'on_stairs';
      this.onArrive = null;
      this.stairHold = null;
    }

    // Control manual directo sobre la escalera (flechas / WASD / joystick; soltar = pausa exacta en el peldaño)
    if (this.mode === 'on_stairs') {
      this._updateOnStairsManual(dt, manualDir, rawFwd, rawRight);
      return;
    }

    // Si hay entrada manual (WASD / flechas / joystick) en planta baja o entreplanta
    if (manualDir && manualDir.lengthSq() > 0.01 && !this.isClimbing()) {
      this.mode = 'idle';
      this.paused = false;
      this.targetPos = null;
      this.ring.visible = false;
      this.actionDoneCb = null;

      const moveSpeed = this.walkSpeed;
      const dir = manualDir.clone().normalize();
      if (this.exitHold) {
        if (this.exitHold.keys === this._keys(rawFwd, rawRight)) dir.set(this.exitHold.x, 0, 0);
        else this.exitHold = null;
      }
      const targetYaw = Math.atan2(dir.x, dir.z);
      this._turnToward(targetYaw, dt, 9.0);

      const nextX = this.root.position.x + dir.x * moveSpeed * dt;
      const nextZ = this.root.position.z + dir.z * moveSpeed * dt;

      // Detectar entrada directa a la escalera al caminar hacia ella con las flechas / WASD
      if (this.level === 'ground' && nextX >= -4.35 && nextX <= -3.75 && Math.abs(nextZ - STAIR.z) < 0.55 && dir.x > 0.22) {
        this.enterStairsManual(false);
        return;
      }
      if (this.level === 'mezzanine' && nextX <= 1.20 && Math.abs(nextZ - STAIR.z) < 0.55 && dir.x < -0.22) {
        this.enterStairsManual(true);
        return;
      }

      this.root.position.x = nextX;
      this.root.position.z = nextZ;
      this._clampPosition(this.root.position, this.level);
      this.playAnim('Caminar', { fade: 0.18, timeScale: WALK_TIME_SCALE });
      return;
    }

    if (this.mode === 'action_once') {
      this.actionTimer -= dt;
      if (this.actionTimer <= 0) {
        const cb = this.actionDoneCb;
        this.actionDoneCb = null;
        this.mode = 'idle';
        this.playAnim('Idle', { fade: 0.28 });
        if (cb) cb();
      }
      return;
    }

    if (this.mode === 'walk_to' && this.targetPos) {
      const dx = this.targetPos.x - this.root.position.x;
      const dz = this.targetPos.z - this.root.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.08) {
        this.root.position.x = this.targetPos.x;
        this.root.position.z = this.targetPos.z;
        this.ring.visible = false;
        if (this.targetYaw !== null) {
          const rem = this._turnToward(this.targetYaw, dt, 8.0);
          this.playAnim('Idle', { fade: 0.2 });
          if (rem < 0.08) {
            const cb = this.onArrive;
            this.mode = 'idle';
            this.targetPos = null;
            this.targetYaw = null;
            this.onArrive = null;
            if (cb) cb();
          }
        } else {
          const cb = this.onArrive;
          this.mode = 'idle';
          this.targetPos = null;
          this.onArrive = null;
          this.playAnim('Idle', { fade: 0.22 });
          if (cb) cb();
        }
      } else {
        const moveSpeed = this.walkSpeed;
        const step = Math.min(dist, moveSpeed * dt);
        this._turnToward(Math.atan2(dx, dz), dt, 9.0);
        this.root.position.x += (dx / dist) * step;
        this.root.position.z += (dz / dist) * step;
        this._clampPosition(this.root.position, this.level);
        this.playAnim('Caminar', { fade: 0.18, timeScale: WALK_TIME_SCALE });
      }
      return;
    }

    if (this.mode === 'climb_up') {
      if (!this.paused) this._updateClimbUp(dt);
      return;
    }

    if (this.mode === 'climb_down') {
      if (!this.paused) this._updateClimbDown(dt);
      return;
    }

    // Reposo
    if (this.currentAnimName !== 'Idle') {
      this.playAnim('Idle', { fade: 0.25 });
    }
  }

  _syncStairPhase(animName, sProgress) {
    const act = this.actions[animName];
    if (!act) return;
    const dur = act.getClip().duration || 1;
    const phase = ((STAIR_START_PHASE + sProgress / (2 * STEP_SIZE)) % 1.0 + 1.0) % 1.0;
    act.time = phase * dur;
    this.mixer.update(0);
  }

  _keys(rawFwd, rawRight) {
    const eje = (v) => (Math.abs(v) > 0.35 ? Math.sign(v) : 0);
    return `${eje(rawFwd)},${eje(rawRight)}`;
  }

  // Sentido en la escalera (+1 subir, -1 bajar, 0 nada). Se decide según la cámara al pulsar la flecha
  // y se mantiene mientras no se suelte: girar la cámara no da la vuelta al personaje.
  _stairDrive(manualDir, rawFwd, rawRight) {
    if (!manualDir || manualDir.lengthSq() <= 0.01) return 0;
    const eje = (v) => (Math.abs(v) > 0.35 ? Math.sign(v) : 0);
    const keys = this._keys(rawFwd, rawRight);
    const hold = this.stairHold;
    if (hold) {
      // Recién entrado en la escalera: adoptar las teclas que ya estaban pulsadas
      if (hold.keys === null) hold.keys = keys;
      const mismoAvance = eje(rawFwd) !== 0 && hold.keys.startsWith(`${eje(rawFwd)},`);
      if (hold.drive !== 0 && (hold.keys === keys || mismoAvance)) {
        hold.keys = keys;
        return hold.drive;
      }
    }
    const dir = manualDir.clone().normalize();
    let drive = 0;
    if (Math.abs(dir.x) > 0.22) drive = Math.sign(dir.x);
    else if (Math.abs(rawFwd) > 0.1) drive = Math.sign(rawFwd); // cámara de lado: arriba sube, abajo baja
    this.stairHold = { keys, drive };
    return drive;
  }

  _updateOnStairsManual(dt, manualDir, rawFwd = 0, rawRight = 0) {
    const drive = this._stairDrive(manualDir, rawFwd, rawRight);

    const animName = this.stairFacing > 0 ? 'Subir_escalera' : 'Bajar_escalera';

    // Sin teclas pulsadas o en pausa: congelar con exactitud en el peldaño actual
    if (drive === 0 || this.paused) {
      const act = this.actions[animName];
      if (act) act.timeScale = 0;
      const prog = this.stairFacing > 0 ? this.stairS : (CLIMB_SPAN - this.stairS);
      this._syncStairPhase(animName, prog);
      // Terminar el giro aunque se suelte a medias, para que cuerpo y animación coincidan
      this._turnToward(this.stairFacing > 0 ? Math.PI / 2 : -Math.PI / 2, dt, 12.0);
      return;
    }

    // Cambio de sentido en mitad de la escalera (subiendo <-> bajando)
    if (drive !== this.stairFacing) {
      this.stairFacing = drive;
      const nextAnim = this.stairFacing > 0 ? 'Subir_escalera' : 'Bajar_escalera';
      const nextProg = this.stairFacing > 0 ? this.stairS : (CLIMB_SPAN - this.stairS);
      const nextPhase = ((STAIR_START_PHASE + nextProg / (2 * STEP_SIZE)) % 1.0 + 1.0) % 1.0;
      this.playAnim(nextAnim, { fade: 0.16, timeScale: CLIMB_TIME_SCALE, startPhase: nextPhase });
    }

    const activeAnim = this.stairFacing > 0 ? 'Subir_escalera' : 'Bajar_escalera';
    const act = this.actions[activeAnim];
    if (act) act.timeScale = CLIMB_TIME_SCALE;

    const targetYaw = this.stairFacing > 0 ? Math.PI / 2 : -Math.PI / 2;
    this._turnToward(targetYaw, dt, 12.0);

    const speed = this.stairFacing > 0 ? this.climbUpSpeed : this.climbDownSpeed;
    this.stairS += drive * speed * dt;

    // Salida fluida hacia la entreplanta al llegar arriba
    if (this.stairS >= CLIMB_SPAN && drive > 0) {
      this.stairS = CLIMB_SPAN;
      this.level = 'mezzanine';
      this.mode = 'idle';
      this.exitHold = this.stairHold && { keys: this.stairHold.keys, x: 1 };
      this.root.position.set(1.16, STAIR.yMezz, STAIR.z);
      this.playAnim('Caminar', { fade: 0.16, timeScale: WALK_TIME_SCALE });
      return;
    }

    // Salida fluida hacia planta baja al llegar abajo
    if (this.stairS <= 0 && drive < 0) {
      this.stairS = 0;
      this.level = 'ground';
      this.mode = 'idle';
      this.exitHold = this.stairHold && { keys: this.stairHold.keys, x: -1 };
      this.root.position.set(-4.36, 0, STAIR.z);
      this.playAnim('Caminar', { fade: 0.16, timeScale: WALK_TIME_SCALE });
      return;
    }

    const desiredX = this.stairFacing > 0
      ? (STAIR.xStartUp + this.stairS)
      : (STAIR.xEndDown + this.stairS);
    const k = 1 - Math.exp(-dt * 16.0);
    this.root.position.x = THREE.MathUtils.lerp(this.root.position.x, desiredX, k);
    this.root.position.y = STAIR.yBase + this.stairS;
    this.root.position.z = THREE.MathUtils.lerp(this.root.position.z, STAIR.z, k);

    const prog = this.stairFacing > 0 ? this.stairS : (CLIMB_SPAN - this.stairS);
    this._syncStairPhase(activeAnim, prog);
  }

  _updateClimbUp(dt) {
    const pos = this.root.position;
    if (this.stairStage === 'approach') {
      const target = new THREE.Vector3(STAIR.xStartUp, 0, STAIR.z);
      const dx = target.x - pos.x;
      const dz = target.z - pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.05) {
        const spd = this.walkSpeed;
        this._turnToward(Math.atan2(dx, dz), dt, 9.0);
        pos.x += (dx / dist) * Math.min(dist, spd * dt);
        pos.z += (dz / dist) * Math.min(dist, spd * dt);
        this.playAnim('Caminar', { fade: 0.18, timeScale: WALK_TIME_SCALE });
      } else {
        pos.set(target.x, STAIR.yBase, target.z);
        const rem = this._turnToward(Math.PI / 2, dt, 10.0);
        if (rem < 0.05) {
          this.yaw = Math.PI / 2;
          this.root.rotation.y = this.yaw;
          this.stairStage = 'climb';
          this.stairS = 0;
          this.playAnim('Subir_escalera', { fade: 0.14, timeScale: CLIMB_TIME_SCALE, startPhase: STAIR_START_PHASE });
          this._syncStairPhase('Subir_escalera', 0);
        }
      }
    } else if (this.stairStage === 'climb') {
      this._turnToward(Math.PI / 2, dt, 12.0);
      this.playAnim('Subir_escalera', { fade: 0.14, timeScale: CLIMB_TIME_SCALE, startPhase: STAIR_START_PHASE });
      this.stairS += this.climbUpSpeed * dt;
      if (this.stairS >= CLIMB_SPAN) {
        this.stairS = CLIMB_SPAN;
        pos.set(STAIR.xEndUp, STAIR.yMezz, STAIR.z);
        this.level = 'mezzanine';
        this.stairStage = 'exit';
        this.playAnim('Caminar', { fade: 0.18, timeScale: WALK_TIME_SCALE });
      } else {
        pos.set(STAIR.xStartUp + this.stairS, STAIR.yBase + this.stairS, STAIR.z);
        this._syncStairPhase('Subir_escalera', this.stairS);
      }
    } else if (this.stairStage === 'exit') {
      const dx = STAIR.topPos.x - pos.x;
      const dz = STAIR.topPos.z - pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.05) {
        const spd = this.walkSpeed;
        this._turnToward(Math.atan2(dx, dz), dt, 9.0);
        pos.x += (dx / dist) * Math.min(dist, spd * dt);
        pos.z += (dz / dist) * Math.min(dist, spd * dt);
        pos.y = STAIR.yMezz;
        this.playAnim('Caminar', { fade: 0.18, timeScale: WALK_TIME_SCALE });
      } else {
        pos.copy(STAIR.topPos);
        const cb = this.onArrive;
        this.mode = 'idle';
        this.onArrive = null;
        this.playAnim('Idle', { fade: 0.25 });
        if (cb) cb();
      }
    }
  }

  _updateClimbDown(dt) {
    const pos = this.root.position;
    if (this.stairStage === 'approach') {
      const target = new THREE.Vector3(STAIR.xStartDown, STAIR.yMezz, STAIR.z);
      const dx = target.x - pos.x;
      const dz = target.z - pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.05) {
        const spd = this.walkSpeed;
        this._turnToward(Math.atan2(dx, dz), dt, 9.0);
        pos.x += (dx / dist) * Math.min(dist, spd * dt);
        pos.z += (dz / dist) * Math.min(dist, spd * dt);
        pos.y = STAIR.yMezz;
        this.playAnim('Caminar', { fade: 0.18, timeScale: WALK_TIME_SCALE });
      } else {
        pos.set(target.x, STAIR.yTop, target.z);
        const rem = this._turnToward(-Math.PI / 2, dt, 10.0);
        if (rem < 0.05) {
          this.yaw = -Math.PI / 2;
          this.root.rotation.y = this.yaw;
          this.stairStage = 'climb';
          this.stairS = 0;
          this.playAnim('Bajar_escalera', { fade: 0.14, timeScale: CLIMB_TIME_SCALE, startPhase: STAIR_START_PHASE });
          this._syncStairPhase('Bajar_escalera', 0);
        }
      }
    } else if (this.stairStage === 'climb') {
      this._turnToward(-Math.PI / 2, dt, 12.0);
      this.playAnim('Bajar_escalera', { fade: 0.14, timeScale: CLIMB_TIME_SCALE, startPhase: STAIR_START_PHASE });
      this.stairS += this.climbDownSpeed * dt;
      if (this.stairS >= CLIMB_SPAN) {
        this.stairS = CLIMB_SPAN;
        pos.set(STAIR.xEndDown, 0, STAIR.z);
        this.level = 'ground';
        this.stairStage = 'exit';
        this.playAnim('Caminar', { fade: 0.18, timeScale: WALK_TIME_SCALE });
      } else {
        pos.set(STAIR.xStartDown - this.stairS, STAIR.yTop - this.stairS, STAIR.z);
        this._syncStairPhase('Bajar_escalera', this.stairS);
      }
    } else if (this.stairStage === 'exit') {
      const dx = STAIR.footPos.x - pos.x;
      const dz = STAIR.footPos.z - pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.05) {
        const spd = this.walkSpeed;
        this._turnToward(Math.atan2(dx, dz), dt, 9.0);
        pos.x += (dx / dist) * Math.min(dist, spd * dt);
        pos.z += (dz / dist) * Math.min(dist, spd * dt);
        pos.y = 0;
        this.playAnim('Caminar', { fade: 0.18, timeScale: WALK_TIME_SCALE });
      } else {
        pos.copy(STAIR.footPos);
        const cb = this.onArrive;
        this.mode = 'idle';
        this.onArrive = null;
        this.playAnim('Idle', { fade: 0.25 });
        if (cb) cb();
      }
    }
  }
}

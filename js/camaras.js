import * as THREE from 'three';

// Tres cámaras: 'libre' (un dron que vuela con inercia dentro de la nave), 'tercera' (detrás del
// personaje) y 'primera' (en los ojos del personaje, que se vuelve invisible pero sigue dando sombra).
// Tercera y primera comparten el giro (yaw/pitch): al pasar de una a otra se mira hacia el mismo sitio.
// Convención: dir(yaw, pitch) apunta del punto de mira a la cámara; la cámara mira hacia −dir.

const NAVE_MIN = new THREE.Vector3(-14.5, 0.28, -9.5);
const NAVE_MAX = new THREE.Vector3(14.5, 9.75, 9.5);
const DRON_VEL = 3.2;        // m/s (×2,5 con Mayús)
const DRON_RADIO = 0.3;      // distancia mínima a muros, suelo, tablero…
const MARGEN_CAM = 0.28;
const CAPA_OCULTA = 1;      // capa que la cámara no ve, pero el sol sí (sombra del cuerpo en 1ª persona)
const T_TRANSICION = 0.55;  // s

const LIM = {
  tercera: { pitch: [-0.12, 1.05], dist: [1.6, 8.2] },
  primera: { pitch: [-1.25, 1.35] },
  libre: { pitch: [-1.45, 1.45] },
};

const suave = (t) => t * t * (3 - 2 * t);

export class Camaras {
  constructor(camera, sol) {
    this.camera = camera;
    this.choque = [];          // mallas que frenan la cámara (con BVH)
    this.character = null;
    this.modo = 'tercera';
    this.onCambio = null;      // (modo) => void

    this.yaw = -0.62;
    this.pitch = 0.16;
    this.dist = 4.9;           // tercera persona
    this.distCam = this.dist;  // distancia real tras chocar
    this.look = new THREE.Vector3(-4.2, 1.45, -3.0);

    // Dron: posición, giro, velocidad y la orden de las teclas/joystick (adelante, derecha, subir)
    this.libre = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), yaw: 0, pitch: 0, alabeo: 0,
      orden: { fwd: 0, right: 0, up: 0, rapido: false }, empuje: new THREE.Vector3() };
    this.ojos = new THREE.Vector3();
    this.ojosListos = false;

    this.transicion = null;    // { t, pos, quat }
    this.cuerpoOculto = false;
    sol.shadow.camera.layers.enable(CAPA_OCULTA);

    this.rayo = new THREE.Raycaster();
    this.rayo.firstHitOnly = true;
    this._v = { dir: new THREE.Vector3(), lado: new THREE.Vector3(), arriba: new THREE.Vector3(), o: new THREE.Vector3(),
      pos: new THREE.Vector3(), mira: new THREE.Vector3(), q: new THREE.Quaternion(), a: new THREE.Vector3(), b: new THREE.Vector3() };
  }

  setCharacter(character) {
    this.character = character;
    const m = character.model;
    // GLTFLoader quita los «:» de los nombres de hueso (mixamorig:LeftEye → mixamorigLeftEye)
    const hueso = (re) => { let h = null; m.traverse((o) => { if (!h && re.test(o.name)) h = o; }); return h; };
    this.ojoI = hueso(/LeftEye$/);
    this.ojoD = hueso(/RightEye$/);
    this.cabeza = hueso(/Head$/);
  }

  // Punto de partida (cámara de bienvenida mirando al personaje)
  colocar(pos, look) {
    this.camera.position.copy(pos);
    this.look.copy(look);
    this.camera.lookAt(look);
  }

  setModo(modo) {
    if (modo === this.modo || !LIM[modo]) return;
    const cam = this.camera;
    this.transicion = { t: 0, pos: cam.position.clone(), quat: cam.quaternion.clone() };
    const f = cam.getWorldDirection(this._v.a);
    if (modo === 'libre') {
      // El dron despega desde donde está la cámara, mirando hacia el mismo sitio
      const L = this.libre;
      L.pos.copy(cam.position).clamp(NAVE_MIN, NAVE_MAX);
      L.vel.set(0, 0, 0);
      L.empuje.set(0, 0, 0);
      L.alabeo = 0;
      L.yaw = Math.atan2(-f.x, -f.z);
      L.pitch = THREE.MathUtils.clamp(Math.asin(-f.y), ...LIM.libre.pitch);
      this.transicion = null;
    } else if (this.modo === 'libre') {
      this.yaw = this.libre.yaw;
      this.pitch = this.libre.pitch;
    }
    if (modo === 'tercera') {
      this.pitch = THREE.MathUtils.clamp(this.pitch, ...LIM.tercera.pitch);
      this.distCam = 0.6;   // se aleja desde la cabeza, sin atravesar paredes
    }
    if (modo === 'primera') {
      this.pitch = THREE.MathUtils.clamp(this.pitch, ...LIM.primera.pitch);
      this.ojosListos = false;
    }
    if (modo !== 'primera') this._ocultarCuerpo(false);
    this.modo = modo;
    this.onCambio?.(modo);
  }

  // Arrastre con un dedo o con el ratón (px). En 1ª persona con el ratón capturado llega el movimiento del ratón.
  girar(dx, dy, sens = 1) {
    if (this.modo === 'libre') {
      // El dron gira sobre sí mismo (mira alrededor), no alrededor de un punto
      const L = this.libre;
      L.yaw -= dx * 0.0042 * sens;
      L.pitch = THREE.MathUtils.clamp(L.pitch + dy * 0.0038 * sens, ...LIM.libre.pitch);
      return;
    }
    const k = this.modo === 'primera' ? 0.0042 : 0.0065;
    this.yaw -= dx * k * sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * (this.modo === 'primera' ? 0.0038 : 0.0055) * sens, ...LIM[this.modo].pitch);
  }

  // factor > 1 aleja, < 1 acerca (rueda o pellizco)
  zoom(factor) {
    if (this.modo === 'tercera') this.dist = THREE.MathUtils.clamp(this.dist * factor, ...LIM.tercera.dist);
    else if (this.modo === 'libre') {
      // Rueda o pellizco: un empujón hacia delante o hacia atrás en la dirección de la vista
      const f = this._vista(this.libre.yaw, this.libre.pitch, this._v.b);
      this.libre.vel.addScaledVector(f, THREE.MathUtils.clamp(Math.log(factor) * -14, -4, 4));
    }
  }

  // Dron: dos dedos o botón derecho arrastran la cámara de lado y en altura (como agarrar la escena)
  desplazar(dx, dy) {
    if (this.modo !== 'libre') return;
    const { lado, arriba } = this._v;
    lado.setFromMatrixColumn(this.camera.matrixWorld, 0);
    arriba.set(0, 1, 0);
    this.libre.empuje.addScaledVector(lado, -dx * 0.012).addScaledVector(arriba, dy * 0.012);
  }

  // Dirección horizontal de la vista (para caminar con teclado o joystick en tercera y primera)
  adelante(v) {
    return v.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  // Dron con teclado o joystick: adelante/atrás y lados en horizontal (según hacia dónde mira), subir/bajar aparte
  moverLibre(fwd, right, up, rapido = false) {
    Object.assign(this.libre.orden, { fwd, right, up, rapido });
  }

  // Dirección de la vista (hacia dónde mira la cámara)
  _vista(yaw, pitch, out) {
    return out.set(-Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
  }

  // Vuelo del dron: la velocidad sigue a la orden con inercia; contra un obstáculo resbala por su superficie
  _volar(dt) {
    const L = this.libre, o = L.orden, { a, b } = this._v;
    const fx = -Math.sin(L.yaw), fz = -Math.cos(L.yaw);
    const v = DRON_VEL * (o.rapido ? 2.5 : 1);
    a.set((fx * o.fwd - fz * o.right) * v, o.up * v * 0.7, (fz * o.fwd + fx * o.right) * v);
    const hayOrden = o.fwd || o.right || o.up;
    L.vel.lerp(a, 1 - Math.exp(-dt * (hayOrden ? 3.5 : 2.2)));
    if (L.vel.lengthSq() < 1e-6) L.vel.set(0, 0, 0);

    // Choque: hasta dos deslizamientos por fotograma
    let paso = L.vel.length() * dt;
    for (let i = 0; i < 2 && paso > 1e-5 && this.choque.length; i++) {
      b.copy(L.vel).normalize();
      this.rayo.set(L.pos, b);
      this.rayo.far = paso + DRON_RADIO;
      const h = this.rayo.intersectObjects(this.choque, false)[0];
      if (!h || !h.face) break;
      const n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
      if (n.dot(b) > 0) n.negate();
      L.vel.addScaledVector(n, -L.vel.dot(n));
      paso = L.vel.length() * dt;
    }
    // El arrastre con dos dedos o con el botón derecho mueve directamente, sin inercia
    L.pos.addScaledVector(L.vel, dt).add(L.empuje).clamp(NAVE_MIN, NAVE_MAX);
    L.empuje.set(0, 0, 0);

    // Alabeo: se inclina un poco hacia el lado al que se desplaza, como un dron
    const lateral = L.vel.x * -fz + L.vel.z * fx;
    L.alabeo = THREE.MathUtils.lerp(L.alabeo, THREE.MathUtils.clamp(-lateral * 0.035, -0.12, 0.12), 1 - Math.exp(-dt * 5));
  }

  _dir(yaw, pitch, out) {
    return out.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).normalize();
  }

  // Rayos desde el punto de mira hacia la cámara (centro y 4 esquinas del plano cercano): si algo se
  // interpone, la cámara se acerca.
  _distanciaLibre(look, dir, dist) {
    if (!this.choque.length) return dist;
    const { lado, arriba, o } = this._v;
    lado.crossVectors(dir, THREE.Object3D.DEFAULT_UP).normalize();
    arriba.crossVectors(lado, dir).normalize();
    let libre = dist;
    for (const [a, b] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      o.copy(look).addScaledVector(lado, a * 0.16).addScaledVector(arriba, b * 0.1);
      this.rayo.set(o, dir);
      this.rayo.far = dist + MARGEN_CAM;
      const h = this.rayo.intersectObjects(this.choque, false)[0];
      if (h) libre = Math.min(libre, h.distance - MARGEN_CAM);
    }
    return Math.max(0.35, libre);
  }

  _ocultarCuerpo(si) {
    if (!this.character || si === this.cuerpoOculto) return;
    this.cuerpoOculto = si;
    this.character.model.traverse((o) => { if (o.isMesh) o.layers.set(si ? CAPA_OCULTA : 0); });
  }

  update(dt) {
    const cam = this.camera, { dir, pos, mira } = this._v;
    const ch = this.character;

    if (this.modo === 'libre') {
      const L = this.libre;
      this._volar(dt);
      pos.copy(L.pos);
      mira.copy(L.pos).add(this._vista(L.yaw, L.pitch, dir));
    } else if (this.modo === 'tercera' && ch) {
      const p = ch.root.position;
      this.look.lerp(this._v.a.set(p.x, p.y + 1.42, p.z), 1 - Math.exp(-dt * 7.5));
      this._dir(this.yaw, this.pitch, dir);
      const tope = this._distanciaLibre(this.look, dir, this.dist);
      this.distCam = tope < this.distCam ? tope : THREE.MathUtils.lerp(this.distCam, tope, 1 - Math.exp(-dt * 3));
      pos.copy(this.look).addScaledVector(dir, this.distCam).clamp(NAVE_MIN, NAVE_MAX);
      mira.copy(this.look);
    } else if (this.modo === 'primera' && ch) {
      // Ojos: punto medio de los dos huesos de los ojos, tras la animación de este fotograma.
      // El balanceo de la cabeza se suaviza un poco (sobre todo en vertical) para no marear.
      ch.root.updateMatrixWorld(true);
      const e = this._v.a;
      if (this.ojoI && this.ojoD) e.copy(this.ojoI.getWorldPosition(e)).add(this.ojoD.getWorldPosition(this._v.b)).multiplyScalar(0.5);
      else if (this.cabeza) this.cabeza.getWorldPosition(e).y += 0.1;
      else e.copy(ch.root.position).y += 1.62;
      if (!this.ojosListos) { this.ojos.copy(e); this.ojosListos = true; }
      const kh = 1 - Math.exp(-dt * 22), kv = 1 - Math.exp(-dt * 9);
      this.ojos.x += (e.x - this.ojos.x) * kh;
      this.ojos.z += (e.z - this.ojos.z) * kh;
      this.ojos.y += (e.y - this.ojos.y) * kv;
      this._dir(this.yaw, this.pitch, dir);
      pos.copy(this.ojos);
      mira.copy(this.ojos).addScaledVector(dir, -1);
      this.look.copy(this.ojos);
    } else {
      return;
    }

    cam.position.copy(pos);
    cam.lookAt(mira);
    if (this.modo === 'libre') cam.rotateZ(this.libre.alabeo);

    // Paso suave entre cámaras: mezcla posición y orientación con la que había al cambiar
    if (this.transicion) {
      const tr = this.transicion;
      tr.t += dt / T_TRANSICION;
      if (tr.t >= 1) {
        this.transicion = null;
      } else {
        const s = suave(tr.t);
        this._v.q.copy(cam.quaternion);
        cam.position.lerpVectors(tr.pos, pos, s);
        cam.quaternion.slerpQuaternions(tr.quat, this._v.q, s);
      }
    }
    // En 1ª persona el cuerpo desaparece al final del acercamiento (su sombra sigue)
    if (this.modo === 'primera') this._ocultarCuerpo(!this.transicion || this.transicion.t > 0.7);
  }
}

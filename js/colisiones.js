import * as THREE from 'three';

// Mapa de colisiones sacado de la geometría real de la nave al cargarla.
// Para cada planta se corta la escena por una franja de altura (la del cuerpo) y se marca en una
// rejilla 2D todo lo que cae dentro. Luego se ensancha con el radio del personaje: el centro del
// personaje puede estar en cualquier celda libre. Sirve para caminar, para el clic (búsqueda de
// camino A*) y para dibujar las zonas en modo depuración (?colisiones).

const CELDA = 0.1;                 // m
const RADIO = 0.28;                // radio del personaje (m)
const X0 = -15, Z0 = -10;          // esquina de la nave (ejes del visor: Z = −Y de Blender)
const NX = 300, NZ = 200;          // 30 × 20 m

export const PLANTAS = {
  ground: { yMin: 0.08, yMax: 1.9 },
  mezzanine: {
    yMin: 4.678 + 0.08, yMax: 4.678 + 1.9,
    // Tablero de la entreplanta (x 0,905…14,15 / z −9,5…−1,0), con 20 cm de margen al canto sin barandilla
    suelo: { x0: 1.10, x1: 14.0, z0: -9.35, z1: -1.12 },
  },
};

// Superficies pisables por encima del suelo (planta baja): la chapa de la pasarela de 9 peldaños,
// plana y a 0,11 m. Sus caras por debajo de PELDANO_MAX cuentan como suelo (con su altura), no como
// obstáculo; las barandillas y lo que sobresalga sí bloquean.
const PISABLE = /^Pasarela_9/;
const PELDANO_MAX = 0.25;

// Objetos que no cuentan como obstáculo para caminar: la puerta de la oficina (se abre sola), los vinilos
// (van pegados al vidrio, y el de la puerta la cruza), las hojas de las plantas (las jardineras sí cuentan)…
const NO_BLOQUEA = /^(CAM\d|Oficina_puerta|Vinilo_|Palma_|Helecho_|Etiqueta_|Recepcion_marcas|Rotulo_|Zona_materiales|Lucernario|Campanas|EP_paneles_LED|Senales_|Alarma_)/;

function enPoligono(px, pz, pts) {
  // Polígono convexo (triángulo recortado): mismo signo en todas las aristas
  let signo = 0;
  for (let i = 0; i < pts.length; i += 2) {
    const ax = pts[i], az = pts[i + 1];
    const bx = pts[(i + 2) % pts.length], bz = pts[(i + 3) % pts.length];
    const c = (bx - ax) * (pz - az) - (bz - az) * (px - ax);
    if (Math.abs(c) < 1e-12) continue;
    const s = Math.sign(c);
    if (signo === 0) signo = s;
    else if (s !== signo) return false;
  }
  return true;
}

// Recorta el triángulo (9 floats, x y z) a yMin ≤ y ≤ yMax y devuelve el polígono en planta [x, z, x, z…]
function recortar(t, yMin, yMax) {
  let poli = [[t[0], t[1], t[2]], [t[3], t[4], t[5]], [t[6], t[7], t[8]]];
  for (const [lim, dentro] of [[yMin, (y) => y >= yMin], [yMax, (y) => y <= yMax]]) {
    const out = [];
    for (let i = 0; i < poli.length; i++) {
      const a = poli[i], b = poli[(i + 1) % poli.length];
      const ia = dentro(a[1]), ib = dentro(b[1]);
      if (ia) out.push(a);
      if (ia !== ib) {
        const k = (lim - a[1]) / (b[1] - a[1]);
        out.push([a[0] + (b[0] - a[0]) * k, lim, a[2] + (b[2] - a[2]) * k]);
      }
    }
    poli = out;
    if (!poli.length) return null;
  }
  const r = [];
  for (const p of poli) r.push(p[0], p[2]);
  return r;
}

class Monticulo {
  constructor() { this.n = []; this.f = []; }
  get size() { return this.n.length; }
  push(n, f) {
    const N = this.n, F = this.f;
    let i = N.length;
    N.push(n); F.push(f);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (F[p] <= f) break;
      N[i] = N[p]; F[i] = F[p]; i = p;
    }
    N[i] = n; F[i] = f;
  }
  pop() {
    const N = this.n, F = this.f;
    const top = N[0];
    const n = N.pop(), f = F.pop();
    if (N.length) {
      let i = 0;
      const len = N.length;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= len) break;
        if (c + 1 < len && F[c + 1] < F[c]) c++;
        if (F[c] >= f) break;
        N[i] = N[c]; F[i] = F[c]; i = c;
      }
      N[i] = n; F[i] = f;
    }
    return top;
  }
}

export class MapaColisiones {
  constructor() {
    this.bruto = {};    // ocupación de la geometría
    this.libre = {};    // 1 = el centro del personaje puede estar ahí
    this.suelo = new Float32Array(NX * NZ); // altura del suelo pisable en planta baja (0 = suelo de la nave)
  }

  construir(root) {
    const t0 = performance.now();
    for (const k of Object.keys(PLANTAS)) this.bruto[k] = new Uint8Array(NX * NZ);

    root.updateMatrixWorld(true);
    const m = new THREE.Matrix4();
    const mi = new THREE.Matrix4();
    const v = new THREE.Vector3();
    const tri = new Float64Array(9);
    let mundo = new Float32Array(0);

    root.traverse((o) => {
      if (!o.isMesh) return;
      let pisable = false;
      for (let p = o; p && p !== root; p = p.parent) {
        if (NO_BLOQUEA.test(p.name)) return;
        if (PISABLE.test(p.name)) pisable = true;
      }
      const g = o.geometry;
      const pos = g.attributes.position;
      if (!pos) return;
      const idx = g.index;
      const nTri = idx ? idx.count / 3 : pos.count / 3;
      const n = o.isInstancedMesh ? o.count : 1;
      if (mundo.length < pos.count * 3) mundo = new Float32Array(pos.count * 3);
      for (let inst = 0; inst < n; inst++) {
        m.copy(o.matrixWorld);
        if (o.isInstancedMesh) { o.getMatrixAt(inst, mi); m.multiply(mi); }
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(m);
          mundo[i * 3] = v.x; mundo[i * 3 + 1] = v.y; mundo[i * 3 + 2] = v.z;
        }
        for (let t = 0; t < nTri; t++) {
          // Caras anuladas por el visor (tres vértices iguales: jardinera quitada, sitio viejo del pomo)
          if (idx && idx.getX(t * 3) === idx.getX(t * 3 + 1) && idx.getX(t * 3) === idx.getX(t * 3 + 2)) continue;
          for (let c = 0; c < 3; c++) {
            const vi = idx ? idx.getX(t * 3 + c) : t * 3 + c;
            tri[c * 3] = mundo[vi * 3]; tri[c * 3 + 1] = mundo[vi * 3 + 1]; tri[c * 3 + 2] = mundo[vi * 3 + 2];
          }
          const yLo = Math.min(tri[1], tri[4], tri[7]);
          const yHi = Math.max(tri[1], tri[4], tri[7]);
          if (pisable && yHi <= PELDANO_MAX) {
            // Cara horizontal: se apunta su altura como suelo. Los cantos de la chapa no bloquean.
            if (yHi - yLo < 0.01) this._marcar(this.suelo, [tri[0], tri[2], tri[3], tri[5], tri[6], tri[8]], yHi);
            continue;
          }
          for (const [k, pl] of Object.entries(PLANTAS)) {
            if (yHi < pl.yMin || yLo > pl.yMax) continue;
            const poli = recortar(tri, pl.yMin, pl.yMax);
            if (poli) this._marcar(this.bruto[k], poli);
          }
        }
      }
    });

    for (const k of Object.keys(PLANTAS)) this.libre[k] = this._ensanchar(k);
    this._cerrarJuntas();
    this.msConstruccion = Math.round(performance.now() - t0);
    return this;
  }

  // Marca el polígono en la rejilla con "valor" (se queda el mayor de los que caigan en cada celda)
  _marcar(rej, pts, valor = 1) {
    let xa = Infinity, xb = -Infinity, za = Infinity, zb = -Infinity;
    for (let i = 0; i < pts.length; i += 2) {
      xa = Math.min(xa, pts[i]); xb = Math.max(xb, pts[i]);
      za = Math.min(za, pts[i + 1]); zb = Math.max(zb, pts[i + 1]);
    }
    if (xb < X0 || za > Z0 + NZ * CELDA || xa > X0 + NX * CELDA || zb < Z0) return;
    // Aristas (las caras verticales se proyectan como una línea)
    for (let i = 0; i < pts.length; i += 2) {
      const ax = pts[i], az = pts[i + 1];
      const bx = pts[(i + 2) % pts.length], bz = pts[(i + 3) % pts.length];
      const pasos = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / (CELDA * 0.5)));
      for (let s = 0; s <= pasos; s++) {
        const c = this._celda(ax + (bx - ax) * s / pasos, az + (bz - az) * s / pasos);
        if (c >= 0 && rej[c] < valor) rej[c] = valor;
      }
    }
    // Interior
    const i0 = Math.max(0, Math.floor((xa - X0) / CELDA)), i1 = Math.min(NX - 1, Math.floor((xb - X0) / CELDA));
    const j0 = Math.max(0, Math.floor((za - Z0) / CELDA)), j1 = Math.min(NZ - 1, Math.floor((zb - Z0) / CELDA));
    if (i1 - i0 < 1 && j1 - j0 < 1) return;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const c = j * NX + i;
        if (rej[c] < valor && enPoligono(X0 + (i + 0.5) * CELDA, Z0 + (j + 0.5) * CELDA, pts)) rej[c] = valor;
      }
    }
  }

  // Las juntas entre chapas (y el borde) quedan a altura 0: se rellenan con la vecina más alta (3 × 3)
  _cerrarJuntas() {
    const a = this.suelo, b = new Float32Array(a);
    for (let j = 1; j < NZ - 1; j++) {
      for (let i = 1; i < NX - 1; i++) {
        let mx = 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) mx = Math.max(mx, a[(j + dj) * NX + i + di]);
        b[j * NX + i] = mx;
      }
    }
    this.suelo = b;
  }

  _ensanchar(k) {
    const bruto = this.bruto[k];
    const libre = new Uint8Array(NX * NZ).fill(1);
    const r = Math.ceil(RADIO / CELDA);
    const disco = [];
    for (let dj = -r; dj <= r; dj++) {
      for (let di = -r; di <= r; di++) if (Math.hypot(di, dj) * CELDA <= RADIO) disco.push(di, dj);
    }
    for (let j = 0; j < NZ; j++) {
      for (let i = 0; i < NX; i++) {
        if (!bruto[j * NX + i]) continue;
        for (let d = 0; d < disco.length; d += 2) {
          const ii = i + disco[d], jj = j + disco[d + 1];
          if (ii >= 0 && jj >= 0 && ii < NX && jj < NZ) libre[jj * NX + ii] = 0;
        }
      }
    }
    // Fuera del suelo de la planta no se camina
    const s = PLANTAS[k].suelo;
    for (let j = 0; j < NZ; j++) {
      for (let i = 0; i < NX; i++) {
        const x = X0 + (i + 0.5) * CELDA, z = Z0 + (j + 0.5) * CELDA;
        const borde = i < 3 || j < 3 || i >= NX - 3 || j >= NZ - 3;
        if (borde || (s && (x < s.x0 || x > s.x1 || z < s.z0 || z > s.z1))) libre[j * NX + i] = 0;
      }
    }
    return libre;
  }

  _celda(x, z) {
    const i = Math.floor((x - X0) / CELDA), j = Math.floor((z - Z0) / CELDA);
    if (i < 0 || j < 0 || i >= NX || j >= NZ) return -1;
    return j * NX + i;
  }

  // Añade un obstáculo rectangular (p. ej. la puerta de la oficina abierta) y rehace las zonas libres
  bloquear(nivel, x0, x1, z0, z1) {
    for (let z = z0; z <= z1 + 1e-6; z += CELDA / 2) {
      for (let x = x0; x <= x1 + 1e-6; x += CELDA / 2) {
        const c = this._celda(Math.min(x, x1), Math.min(z, z1));
        if (c >= 0) this.bruto[nivel][c] = 1;
      }
    }
    this.libre[nivel] = this._ensanchar(nivel);
  }

  // Altura del suelo bajo el personaje (planta baja: 0 o la chapa de la pasarela)
  altura(nivel, x, z) {
    if (nivel === 'mezzanine') return 4.678;
    const c = this._celda(x, z);
    return c >= 0 ? this.suelo[c] : 0;
  }

  esLibre(nivel, x, z) {
    const c = this._celda(x, z);
    return c >= 0 && this.libre[nivel][c] === 1;
  }

  // Paso con deslizamiento: si el paso entero choca, prueba solo en X y solo en Z.
  // Si ya está dentro de una zona ocupada (p. ej. al salir de la escalera), no le impide salir.
  // Devuelve qué parte del paso pedido se ha recorrido (0 = parado contra el obstáculo, 1 = paso entero).
  mover(nivel, pos, nx, nz) {
    const dx = nx - pos.x, dz = nz - pos.z;
    const largo = Math.hypot(dx, dz) || 1;
    if (!this.esLibre(nivel, pos.x, pos.z) || this.esLibre(nivel, nx, nz)) { pos.x = nx; pos.z = nz; return 1; }
    if (this.esLibre(nivel, nx, pos.z)) { pos.x = nx; return Math.abs(dx) / largo; }
    if (this.esLibre(nivel, pos.x, nz)) { pos.z = nz; return Math.abs(dz) / largo; }
    return 0;
  }

  _visible(nivel, ax, az, bx, bz) {
    const pasos = Math.ceil(Math.hypot(bx - ax, bz - az) / (CELDA * 0.4));
    for (let s = 0; s <= pasos; s++) {
      if (!this.esLibre(nivel, ax + (bx - ax) * s / pasos, az + (bz - az) * s / pasos)) return false;
    }
    return true;
  }

  // Camino A* (8 vecinos) de "desde" a "hasta". Si el destino está ocupado o no se puede llegar,
  // lleva al punto alcanzable más cercano. Devuelve puntos de paso ya suavizados (sin el de salida).
  camino(nivel, desde, hasta) {
    const libre = this.libre[nivel];
    let ini = this._celda(desde.x, desde.z);
    const fin = this._celda(hasta.x, hasta.z);
    if (ini < 0 || fin < 0) return [];
    if (!libre[ini]) ini = this._libreCercana(libre, ini, 12);
    if (ini < 0) return [];

    const g = new Float32Array(NX * NZ).fill(Infinity);
    const de = new Int32Array(NX * NZ).fill(-1);
    const cerrado = new Uint8Array(NX * NZ);
    const fi = fin % NX, fj = (fin / NX) | 0;
    const h = (c) => {
      const dx = Math.abs((c % NX) - fi), dz = Math.abs(((c / NX) | 0) - fj);
      return Math.max(dx, dz) + 0.41421356 * Math.min(dx, dz);
    };
    const abierto = new Monticulo();
    g[ini] = 0;
    abierto.push(ini, h(ini));
    let mejor = ini, mejorH = h(ini);
    const VEC = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
    while (abierto.size) {
      const c = abierto.pop();
      if (cerrado[c]) continue;
      cerrado[c] = 1;
      const hc = h(c);
      if (hc < mejorH) { mejor = c; mejorH = hc; }
      if (c === fin) break;
      const ci = c % NX, cj = (c / NX) | 0;
      for (const [di, dj, coste] of VEC) {
        const ni = ci + di, nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= NX || nj >= NZ) continue;
        const n = nj * NX + ni;
        if (!libre[n] || cerrado[n]) continue;
        if (di && dj && (!libre[cj * NX + ni] || !libre[nj * NX + ci])) continue; // sin cortar esquinas
        const ng = g[c] + coste;
        if (ng < g[n]) { g[n] = ng; de[n] = c; abierto.push(n, ng + h(n)); }
      }
    }

    const llega = cerrado[fin] === 1;
    const celdas = [];
    for (let c = llega ? fin : mejor; c !== -1; c = de[c]) celdas.push(c);
    celdas.reverse();
    const pts = celdas.map((c) => new THREE.Vector3(X0 + ((c % NX) + 0.5) * CELDA, 0, Z0 + (((c / NX) | 0) + 0.5) * CELDA));
    if (llega) pts[pts.length - 1].set(hasta.x, 0, hasta.z);
    pts[0].set(desde.x, 0, desde.z);

    // Suavizar: saltar todos los puntos intermedios con línea de vista libre
    const out = [];
    let a = 0;
    while (a < pts.length - 1) {
      let b = pts.length - 1;
      while (b > a + 1 && !this._visible(nivel, pts[a].x, pts[a].z, pts[b].x, pts[b].z)) b--;
      out.push(pts[b]);
      a = b;
    }
    return out;
  }

  _libreCercana(libre, c, maxR) {
    const ci = c % NX, cj = (c / NX) | 0;
    for (let r = 1; r <= maxR; r++) {
      let mejor = -1, md = Infinity;
      for (let dj = -r; dj <= r; dj++) {
        for (let di = -r; di <= r; di++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
          const i = ci + di, j = cj + dj;
          if (i < 0 || j < 0 || i >= NX || j >= NZ || !libre[j * NX + i]) continue;
          const d = di * di + dj * dj;
          if (d < md) { md = d; mejor = j * NX + i; }
        }
      }
      if (mejor >= 0) return mejor;
    }
    return -1;
  }

  // Capa de depuración: rojo = obstáculo real, naranja = margen del personaje
  capaDepuracion(nivel, y) {
    const lienzo = document.createElement('canvas');
    lienzo.width = NX; lienzo.height = NZ;
    const ctx = lienzo.getContext('2d');
    const img = ctx.createImageData(NX, NZ);
    for (let c = 0; c < NX * NZ; c++) {
      const o = c * 4;
      if (this.bruto[nivel][c]) img.data.set([230, 30, 30, 170], o);
      else if (!this.libre[nivel][c]) img.data.set([255, 150, 0, 90], o);
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(lienzo);
    tex.magFilter = THREE.NearestFilter;
    tex.colorSpace = THREE.SRGBColorSpace;
    const plano = new THREE.Mesh(
      new THREE.PlaneGeometry(NX * CELDA, NZ * CELDA).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }),
    );
    // PlaneGeometry girado: v = 1 queda en −Z, igual que la fila 0 del lienzo
    plano.position.set(X0 + NX * CELDA / 2, y, Z0 + NZ * CELDA / 2);
    plano.renderOrder = 5;
    plano.raycast = () => {};
    return plano;
  }
}

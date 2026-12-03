import * as THREE from 'three';

// Puntos de interés reales calibrados sobre escena_12mas9 (coordenadas Three.js Y-up)
export const HOTSPOTS = [
  {
    id: 'peldano',
    num: '1',
    label: 'Peldaño antideslizante',
    tag: 'SEGURIDAD ANTIDESLIZANTE',
    title: 'Chapa perforada antideslizante',
    desc: 'Huella metálica con troquelado en relieve y perforaciones de drenaje en acero S235 JR galvanizado en caliente mate. Maximiza el agarre incluso en entornos industriales exigentes.',
    pos: new THREE.Vector3(-3.35, 0.85, -4.0),
    camPos: new THREE.Vector3(-4.15, 1.55, -2.55),
    camTgt: new THREE.Vector3(-3.25, 0.72, -4.0),
    specs: [
      ['Fondo de huella', '300 mm'],
      ['Ancho útil', '830 mm'],
      ['Acabado', 'Galvanizado en caliente'],
      ['Fijación', 'Tornillería M8 por peldaño'],
    ],
    cta: { label: 'Subir escalera (45°)', action: 'climb_up' },
  },
  {
    id: 'modulos',
    num: '2',
    label: 'Unión modular 12 + 9',
    tag: 'SISTEMA MODULAR',
    title: 'Configuración 21 peldaños (12 + 9)',
    desc: 'Escalera formada por dos tramos modulares ensamblados con pletinas y tornillería hexagonal ISO 4017 M12. Disponible en combinaciones de 6, 9, 12, 15, 18 y 21 peldaños.',
    pos: new THREE.Vector3(-1.35, 2.75, -4.0),
    camPos: new THREE.Vector3(-2.6, 3.1, -1.1),
    camTgt: new THREE.Vector3(-1.35, 2.65, -4.0),
    specs: [
      ['Referencia', 'PRT05-11-107-00'],
      ['Módulos', '12 + 9 peldaños (21 total)'],
      ['Inclinación', '45° (paso 222,7 mm)'],
      ['Uniones', '132 tornillos ISO 4017 M12'],
    ],
    cta: { label: 'Abrir calculador modular', action: 'open_calc' },
  },
  {
    id: 'barandilla',
    num: '3',
    label: 'Doble barandilla',
    tag: 'PROTECCIÓN COLECTIVA',
    title: 'Barandilla doble a ambos lados',
    desc: 'Equipada con pasamanos superior y barra intermedia rígida a ambos lados del tramo, garantizando sujeción ergonómica continua durante la subida y el descenso.',
    pos: new THREE.Vector3(-2.35, 2.55, -3.46),
    camPos: new THREE.Vector3(-4.6, 2.65, -1.2),
    camTgt: new THREE.Vector3(-2.15, 2.35, -3.7),
    specs: [
      ['Altura barandilla', '1.130 – 1.155 mm'],
      ['Configuración', 'Doble lado + barra intermedia'],
      ['Material', 'Acero S235 JR galvanizado'],
      ['Rodapié', 'Opcional según aplicación'],
    ],
    cta: { label: 'Probar subida en 1ª persona', action: 'climb_fp' },
  },
  {
    id: 'desembarco',
    num: '4',
    label: 'Desembarco entreplanta',
    tag: 'ANCLAJE SUPERIOR',
    title: 'Desembarco a 4,68 m en entreplanta',
    desc: 'Anclaje superior atornillado directamente al tablero estructural de la entreplanta, enrasado con el acceso a la oficina acristalada.',
    pos: new THREE.Vector3(0.95, 4.95, -4.0),
    camPos: new THREE.Vector3(2.15, 6.25, -2.35),
    camTgt: new THREE.Vector3(-0.3, 4.65, -4.0),
    specs: [
      ['Cota de desembarco', '4,68 m'],
      ['Apoyo inferior', 'Placas atornilladas en z = 0'],
      ['Apoyo superior', 'Perfil angular sobre losa'],
      ['Desnivel cubierto', 'Hasta 4,68 m en 1 tramo'],
    ],
    cta: { label: 'Subir hasta arriba', action: 'climb_up' },
  },
  {
    id: 'pasarela',
    num: '5',
    label: 'Pasarela 9 peldaños (0°)',
    tag: 'SISTEMA ARTICULADO',
    title: 'Pasarela horizontal B-1562-9 (0°)',
    desc: 'Módulo articulado de 9 peldaños en posición horizontal (0°). El mismo sistema puede configurarse como pasarela plana o como escalera inclinada hasta 60° adaptándose a taludes y zanjas.',
    pos: new THREE.Vector3(-6.9, 1.15, -6.8),
    camPos: new THREE.Vector3(-4.5, 2.1, -4.3),
    camTgt: new THREE.Vector3(-6.9, 0.7, -6.8),
    specs: [
      ['Modelo', 'B-1562-9 (0° a 60°)'],
      ['Longitud total', '2.980 mm (útil 2.830 mm)'],
      ['Ancho interior', '830 mm'],
      ['Barandilla', '1.155 mm · Rodapié opcional'],
    ],
    cta: { label: 'Ver plano de pasarela', action: 'open_plan_0' },
  },
  {
    id: 'mesa',
    num: '6',
    label: 'Planos técnicos (6)',
    tag: 'DOCUMENTACIÓN CAD',
    title: 'Mesa técnica · 6 planos reales',
    desc: 'Consulta las fichas técnicas acotadas de la pasarela 0°, escalera articulada a 60°, detalle de geometría 1:5, esquema de cargas y escaleras de talud (12 y 24 peldaños).',
    pos: new THREE.Vector3(-6.8, 1.25, -9.25),
    camPos: new THREE.Vector3(-6.8, 1.85, -7.2),
    camTgt: new THREE.Vector3(-6.8, 1.05, -9.45),
    specs: [
      ['Láminas disponibles', '6 planos técnicos A3'],
      ['Material especificado', 'Acero S235 JR galvanizado'],
      ['Formatos', 'Visor con zoom + descarga'],
      ['Asesoramiento', '+34 925 32 80 08'],
    ],
    cta: { label: 'Abrir visor de planos', action: 'open_plans' },
  },
];

// Líneas de cota 3D (modo Ingeniería / Rayos X)
const DIMS = [
  { a: [-4.02, 0.04, -3.28], b: [0.66, 0.04, -3.28], label: 'Desarrollo 4,68 m' },
  { a: [0.82, 0.04, -3.28], b: [0.82, 4.68, -3.28], label: 'Altura 4,68 m' },
  { a: [-4.02, 0.55, -3.32], b: [0.66, 5.23, -3.32], label: '45° · 21 peldaños (12 + 9)' },
  { a: [-4.16, 0.14, -4.42], b: [-4.16, 0.14, -3.58], label: 'Ancho útil 830 mm' },
  { a: [-8.39, 0.16, -6.08], b: [-5.41, 0.16, -6.08], label: 'Pasarela 2,98 m · 0°' },
];

export class HotspotsSystem {
  constructor(scene, camera, onSelect) {
    this.scene = scene;
    this.camera = camera;
    this.onSelect = onSelect;
    this.layer = document.getElementById('hotspots-layer');
    this.dimsLayer = document.getElementById('dims-layer');
    this.pins = [];
    this.dimBadges = [];
    this.dimsGroup = new THREE.Group();
    this.dimsGroup.visible = false;
    this.scene.add(this.dimsGroup);

    this.xrayActive = false;
    this.activeId = null;
    this.dimmedMaterials = new Map();
    this.productMeshes = new Set();
    this._tmp = new THREE.Vector3();

    this._buildPins();
    this._buildDimensions3D();
  }

  _buildPins() {
    this.layer.textContent = '';
    for (const hs of HOTSPOTS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hotspot-pin';
      btn.dataset.id = hs.id;
      btn.innerHTML = `<span class="hotspot-num">${hs.num}</span><span>${hs.label}</span>`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setActive(hs.id);
        this.onSelect(hs);
      });
      this.layer.appendChild(btn);
      this.pins.push({ hs, el: btn });
    }
  }

  _buildDimensions3D() {
    const lineMat = new THREE.LineBasicMaterial({
      color: 0xffd200,
      depthTest: false,
      transparent: true,
      opacity: 0.95,
    });
    const dotGeo = new THREE.SphereGeometry(0.045, 10, 8);
    const dotMat = new THREE.MeshBasicMaterial({ color: 0xffd200, depthTest: false });

    this.dimsLayer.textContent = '';
    for (const d of DIMS) {
      const va = new THREE.Vector3(...d.a);
      const vb = new THREE.Vector3(...d.b);
      const geo = new THREE.BufferGeometry().setFromPoints([va, vb]);
      const line = new THREE.Line(geo, lineMat);
      line.renderOrder = 10;
      this.dimsGroup.add(line);

      for (const p of [va, vb]) {
        const dot = new THREE.Mesh(dotGeo, dotMat);
        dot.position.copy(p);
        dot.renderOrder = 11;
        this.dimsGroup.add(dot);
      }

      const mid = va.clone().lerp(vb, 0.5);
      const badge = document.createElement('div');
      badge.className = 'dim-badge';
      badge.textContent = d.label;
      this.dimsLayer.appendChild(badge);
      this.dimBadges.push({ mid, el: badge });
    }
  }

  registerNaveMeshes(naveRoot) {
    // Identificar mallas de productos estrella (Escalera_12mas9 y Pasarela_9) para el modo Rayos X
    const isProductNode = (obj) => {
      let cur = obj;
      while (cur) {
        const n = (cur.name || '').toLowerCase();
        if (n.includes('escalera') || n.includes('pasarela') || n.includes('prt05') || n.includes('b-1562') || n.includes('tornill')) {
          return true;
        }
        cur = cur.parent;
      }
      return false;
    };

    naveRoot.traverse((o) => {
      if (!o.isMesh) return;
      const matName = o.material?.name || '';
      if (isProductNode(o) || matName === 'Peldano_chapa' || matName === 'Galvanizado_mate') {
        this.productMeshes.add(o);
      }
    });
    this.naveRoot = naveRoot;
  }

  setXRay(enabled) {
    this.xrayActive = enabled;
    this.dimsGroup.visible = enabled;
    this.dimsLayer.hidden = !enabled;
    this.setVisible(!enabled);

    if (!this.naveRoot) return;
    if (enabled) {
      this.naveRoot.traverse((o) => {
        if (!o.isMesh || !o.material) return;
        const m = o.material;
        if (this.productMeshes.has(o)) {
          if (!this.dimmedMaterials.has(m)) {
            this.dimmedMaterials.set(m, {
              color: m.color ? m.color.clone() : null,
              emissive: m.emissive ? m.emissive.clone() : null,
              emissiveIntensity: m.emissiveIntensity ?? 0,
              opacity: m.opacity,
              transparent: m.transparent,
            });
          }
          if (m.emissive) {
            m.emissive.set('#4a3d00');
            m.emissiveIntensity = 0.35;
          }
        } else if (m.name !== 'Hormigon_pulido' && !m.name.startsWith('Vidrio')) {
          if (!this.dimmedMaterials.has(m)) {
            this.dimmedMaterials.set(m, {
              color: m.color ? m.color.clone() : null,
              emissive: m.emissive ? m.emissive.clone() : null,
              emissiveIntensity: m.emissiveIntensity ?? 0,
              opacity: m.opacity,
              transparent: m.transparent,
            });
          }
          if (m.color) m.color.multiplyScalar(0.45);
        }
      });
    } else {
      for (const [m, orig] of this.dimmedMaterials.entries()) {
        if (orig.color && m.color) m.color.copy(orig.color);
        if (orig.emissive && m.emissive) m.emissive.copy(orig.emissive);
        if ('emissiveIntensity' in m) m.emissiveIntensity = orig.emissiveIntensity;
        m.opacity = orig.opacity;
        m.transparent = orig.transparent;
      }
      this.dimmedMaterials.clear();
    }
  }

  setActive(id) {
    this.activeId = id;
    for (const p of this.pins) {
      p.el.classList.toggle('is-active', p.hs.id === id);
    }
  }

  setVisible(visible) {
    this.layer.style.display = visible ? '' : 'none';
  }

  update(charPos) {
    const w = window.innerWidth;
    const h = window.innerHeight;

    for (const { hs, el } of this.pins) {
      this._tmp.copy(hs.pos).project(this.camera);
      const inFront = this._tmp.z < 1 && this._tmp.z > -1;
      const inView = inFront && Math.abs(this._tmp.x) < 1.05 && Math.abs(this._tmp.y) < 1.05;
      if (!inView) {
        el.style.display = 'none';
        continue;
      }
      el.style.display = 'flex';
      el.style.left = `${(this._tmp.x * 0.5 + 0.5) * w}px`;
      el.style.top = `${(-this._tmp.y * 0.5 + 0.5) * h}px`;

      const camDist = this.camera.position.distanceTo(hs.pos);
      const opacity = THREE.MathUtils.clamp(1.25 - camDist / 26, 0.35, 1);
      el.style.opacity = String(hs.id === this.activeId ? 1 : opacity.toFixed(2));

      if (charPos) {
        const dChar = charPos.distanceTo(hs.pos);
        el.classList.toggle('is-near', dChar < 3.4);
      }
    }

    if (this.xrayActive) {
      for (const { mid, el } of this.dimBadges) {
        this._tmp.copy(mid).project(this.camera);
        const visible = this._tmp.z < 1 && Math.abs(this._tmp.x) < 1.05 && Math.abs(this._tmp.y) < 1.05;
        el.style.display = visible ? 'block' : 'none';
        if (visible) {
          el.style.left = `${(this._tmp.x * 0.5 + 0.5) * w}px`;
          el.style.top = `${(-this._tmp.y * 0.5 + 0.5) * h}px`;
        }
      }
    }
  }
}

// Gestión de paneles: Visor de los 6 Planos reales, Calculador modular, Ficha técnica y Joystick táctil

export const PLANS = [
  {
    id: 0,
    title: 'Plano 1 · Pasarela horizontal 9 peldaños (0°)',
    sub: 'Longitud 2.980 mm · Ancho útil 830 mm · Barandilla 1.155 mm · Rodapié opcional',
    file: 'assets/planos/plano_1.png',
  },
  {
    id: 1,
    title: 'Plano 2 · Escalera articulada 9 peldaños (60°)',
    sub: 'Inclinación 60° · Barandilla 1.130–1.133 mm · Luz entre barras 280 / 336 mm',
    file: 'assets/planos/plano_2.png',
  },
  {
    id: 2,
    title: 'Plano 3 · Detalle geometría de peldaño (1:5)',
    sub: 'Altura 2.408 mm · Huella t = 300 mm · Contrahuella h = 272 mm · Acero S235 JR',
    file: 'assets/planos/plano_3.png',
  },
  {
    id: 3,
    title: 'Plano 4 · Paso de peldaños y esquema de cargas',
    sub: 'Paso longitudinal 315 mm · Larguero 2.780 mm · Distribución de cargas P',
    file: 'assets/planos/plano_4.png',
  },
  {
    id: 4,
    title: 'Plano 5 · Escalera de talud 24 peldaños (26°)',
    sub: 'Longitud 7.520 mm · Desarrollo 6.759 mm · Desnivel 3.297 mm · Ref. X-1562-24',
    file: 'assets/planos/plano_5.png',
  },
  {
    id: 5,
    title: 'Plano 6 · Escalera de talud 12 peldaños (45°)',
    sub: 'Desarrollo 2.743 mm · Desnivel 2.249–2.553 mm · Ref. X-1562-12 · Acero S235 JR',
    file: 'assets/planos/plano_6.png',
  },
];

// Catálogo modular real de Protecciones Toledo
const MODULAR_CATALOG = [
  { steps: 6,  combo: '6 peldaños (módulo único)', ref: 'PRT05-11-100' },
  { steps: 9,  combo: '9 peldaños (módulo único)', ref: 'B-1562-9' },
  { steps: 12, combo: '12 peldaños (6 + 6)',       ref: 'PRT05-11-104' },
  { steps: 15, combo: '15 peldaños (9 + 6)',       ref: 'PRT05-11-105' },
  { steps: 18, combo: '18 peldaños (9 + 9)',       ref: 'PRT05-11-106' },
  { steps: 21, combo: '21 peldaños (12 + 9)',      ref: 'PRT05-11-107' },
];

export class UIController {
  constructor(callbacks) {
    this.cb = callbacks;

    // Ficha técnica
    this.infoCard = document.getElementById('info-card');
    this.infoTag = document.getElementById('info-tag');
    this.infoTitle = document.getElementById('info-title');
    this.infoDesc = document.getElementById('info-desc');
    this.infoSpecs = document.getElementById('info-specs');
    this.infoAction = document.getElementById('info-action');
    this.currentCta = null;

    document.getElementById('info-close').onclick = () => this.closeInfo();
    document.getElementById('info-reset').onclick = () => {
      this.closeInfo();
      this.cb.onReturnToTour?.();
    };
    this.infoAction.onclick = () => {
      if (this.currentCta) this.cb.onAction?.(this.currentCta);
    };

    // Contexto flotante
    this.contextBar = document.getElementById('context-bar');
    this.contextBtn = document.getElementById('context-btn');
    this.contextAction = null;
    this.contextBtn.onclick = () => {
      if (this.contextAction) this.cb.onAction?.(this.contextAction);
    };

    // Botones superiores
    this.btnXray = document.getElementById('btn-xray');
    this.btnXray.onclick = () => {
      const next = this.btnXray.getAttribute('aria-pressed') !== 'true';
      this.btnXray.setAttribute('aria-pressed', String(next));
      this.cb.onToggleXRay?.(next);
    };
    document.getElementById('btn-plans').onclick = () => this.openPlans(0);

    // Modos de cámara
    this.modeBtns = [...document.querySelectorAll('.mode-btn')];
    this.modeBtns.forEach((b) => {
      b.onclick = () => this.cb.onModeChange?.(b.dataset.mode);
    });

    // Paradas rápidas
    this.stopBtns = [...document.querySelectorAll('.stop-btn')];
    this.stopBtns.forEach((b) => {
      b.onclick = () => {
        this.setActiveStop(b.dataset.stop);
        this.cb.onStopSelect?.(b.dataset.stop);
      };
    });

    this.hintPill = document.getElementById('hint-pill');

    this._initPlansModal();
    this._initCalculator();
    this._initJoystick();
  }

  setModeUI(mode) {
    this.modeBtns.forEach((b) => {
      const active = b.dataset.mode === mode;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-selected', String(active));
    });
    const hints = {
      third: 'Flechas / WASD para caminar y subir o bajar la escalera (suelta para pausar) · Arrastra para orbitar',
      first: 'Flechas / WASD para caminar y subir o bajar la escalera · Arrastra para mirar alrededor',
      orbit: 'Arrastra para orbitar · Rueda para zoom · Flechas controlan la escalera si estás en ella',
    };
    this.hintPill.textContent = hints[mode] || '';

    // Mostrar joystick solo en dispositivos táctiles cuando está en 3ª o 1ª persona
    const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    this.touchJoy.hidden = !(isTouch && (mode === 'third' || mode === 'first'));
  }

  setActiveStop(stopId) {
    this.stopBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.stop === stopId));
  }

  setContextAction(label, action) {
    if (!label) {
      this.contextBar.hidden = true;
      this.contextAction = null;
      return;
    }
    this.contextBtn.textContent = label;
    this.contextAction = action;
    this.contextBar.hidden = false;
  }

  showInfo(hs) {
    this.calcDrawer.hidden = true;
    this.infoTag.textContent = hs.tag;
    this.infoTitle.textContent = hs.title;
    this.infoDesc.textContent = hs.desc;
    this.infoSpecs.innerHTML = hs.specs.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
    if (hs.cta) {
      this.infoAction.textContent = hs.cta.label;
      this.infoAction.hidden = false;
      this.currentCta = hs.cta.action;
    } else {
      this.infoAction.hidden = true;
      this.currentCta = null;
    }
    this.infoCard.hidden = false;
  }

  closeInfo() {
    this.infoCard.hidden = true;
    this.cb.onInfoClose?.();
  }

  // ---------- Modal de 6 planos con zoom & pan ----------
  _initPlansModal() {
    this.plansModal = document.getElementById('plans-modal');
    this.plansList = document.getElementById('plans-list');
    this.planImg = document.getElementById('plan-img');
    this.planTitle = document.getElementById('plan-active-title');
    this.planSub = document.getElementById('plan-active-sub');
    this.planZoomPct = document.getElementById('plan-zoom-pct');
    this.planDownload = document.getElementById('plan-download');
    this.planViewport = document.getElementById('plan-viewport');

    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;

    this.plansList.textContent = '';
    PLANS.forEach((p, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'plan-item';
      btn.dataset.idx = idx;
      btn.innerHTML = `<strong>${p.title}</strong><span>${p.sub}</span>`;
      btn.onclick = () => this.selectPlan(idx);
      this.plansList.appendChild(btn);
    });

    const applyTransform = () => {
      this.planImg.style.transform = `translate(${this.panX}px, ${this.panY}px) scale(${this.zoom})`;
      this.planZoomPct.textContent = `${Math.round(this.zoom * 100)} %`;
    };
    this._applyPlanTransform = applyTransform;

    document.getElementById('plan-zoom-in').onclick = () => { this.zoom = Math.min(4, this.zoom * 1.25); applyTransform(); };
    document.getElementById('plan-zoom-out').onclick = () => { this.zoom = Math.max(0.75, this.zoom / 1.25); applyTransform(); };
    document.getElementById('plan-zoom-reset').onclick = () => { this.zoom = 1; this.panX = 0; this.panY = 0; applyTransform(); };
    document.getElementById('plans-close').onclick = () => { this.plansModal.hidden = true; };
    this.plansModal.addEventListener('click', (e) => { if (e.target === this.plansModal) this.plansModal.hidden = true; });

    this.planViewport.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom = Math.min(4.5, Math.max(0.75, this.zoom * (e.deltaY < 0 ? 1.14 : 0.88)));
      applyTransform();
    }, { passive: false });

    let drag = null;
    this.planViewport.addEventListener('pointerdown', (e) => {
      drag = { x: e.clientX - this.panX, y: e.clientY - this.panY };
      this.planViewport.setPointerCapture(e.pointerId);
    });
    this.planViewport.addEventListener('pointermove', (e) => {
      if (!drag) return;
      this.panX = e.clientX - drag.x;
      this.panY = e.clientY - drag.y;
      applyTransform();
    });
    this.planViewport.addEventListener('pointerup', () => { drag = null; });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.plansModal.hidden = true;
        this.calcDrawer.hidden = true;
        this.closeInfo();
      }
    });
  }

  openPlans(index = 0) {
    this.selectPlan(index);
    this.plansModal.hidden = false;
  }

  selectPlan(index) {
    const p = PLANS[index] || PLANS[0];
    this.planImg.src = p.file;
    this.planTitle.textContent = p.title;
    this.planSub.textContent = p.sub;
    this.planDownload.href = p.file;
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this._applyPlanTransform();
    [...this.plansList.children].forEach((el, i) => el.classList.toggle('is-active', i === index));
  }

  // ---------- Calculador modular ----------
  _initCalculator() {
    this.calcDrawer = document.getElementById('calc-drawer');
    this.calcSlider = document.getElementById('calc-height');
    this.calcVal = document.getElementById('calc-height-val');
    this.calcCombo = document.getElementById('calc-combo');
    this.calcSpecs = document.getElementById('calc-specs');
    this.calcMailto = document.getElementById('calc-mailto');
    this.calcAngle = 45;

    document.getElementById('btn-calc').onclick = () => {
      this.infoCard.hidden = true;
      this.calcDrawer.hidden = !this.calcDrawer.hidden;
    };
    document.getElementById('calc-close').onclick = () => { this.calcDrawer.hidden = true; };

    document.querySelectorAll('#calc-angle-group .seg-btn').forEach((btn) => {
      btn.onclick = () => {
        this.calcAngle = Number(btn.dataset.angle);
        document.querySelectorAll('#calc-angle-group .seg-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
        this._recalc();
      };
    });
    this.calcSlider.addEventListener('input', () => this._recalc());
    this._recalc();
  }

  _recalc() {
    const h = Number(this.calcSlider.value);
    this.calcVal.textContent = h.toFixed(2).replace('.', ',') + ' m';

    if (this.calcAngle === 0) {
      this.calcCombo.textContent = 'Pasarela horizontal 9 peldaños (0°)';
      this.calcSpecs.innerHTML = [
        ['Referencia', 'B-1562-9'],
        ['Longitud total', '2,98 m (útil 2,83 m)'],
        ['Ancho útil', '830 mm'],
        ['Barandilla doble', '1.155 mm · Rodapié opcional'],
      ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
      const body = encodeURIComponent('Hola, me gustaría solicitar presupuesto para la pasarela horizontal de 9 peldaños (B-1562-9) vista en el showroom 3D.');
      this.calcMailto.href = `mailto:info@proteccionestoledo.com?subject=${encodeURIComponent('Presupuesto Pasarela 9 peldaños (0°)')}&body=${body}`;
      return;
    }

    // Paso vertical real según ángulo: 45° -> 0.2227 m/peldaño; 60° -> 0.272 m/peldaño
    const stepH = this.calcAngle === 45 ? 0.2227 : 0.272;
    const rawSteps = Math.ceil(h / stepH);
    const match = MODULAR_CATALOG.find((c) => c.steps >= rawSteps) || MODULAR_CATALOG[MODULAR_CATALOG.length - 1];
    const realHeight = match.steps * stepH;
    const run = realHeight / Math.tan(this.calcAngle * Math.PI / 180);

    this.calcCombo.textContent = `${match.combo} · ${this.calcAngle}°`;
    this.calcSpecs.innerHTML = [
      ['Referencia base', match.ref],
      ['Desnivel cubierto', `${realHeight.toFixed(2).replace('.', ',')} m`],
      ['Desarrollo en planta', `${run.toFixed(2).replace('.', ',')} m`],
      ['Ancho útil / Material', '830 mm · S235 JR galv.'],
    ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');

    const subject = `Presupuesto Escalera ${match.combo} (${this.calcAngle}°)`;
    const body = `Hola Protecciones Toledo,\n\nHe probado el showroom 3D y necesito presupuesto para una escalera modular:\n- Altura aproximada a salvar: ${h.toFixed(2)} m\n- Inclinación preferida: ${this.calcAngle}°\n- Configuración sugerida: ${match.combo} (${match.ref})\n\nQuedo a la espera. Gracias.`;
    this.calcMailto.href = `mailto:info@proteccionestoledo.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  // ---------- Joystick táctil ----------
  _initJoystick() {
    this.touchJoy = document.getElementById('touch-joy');
    this.joyKnob = document.getElementById('joy-knob');
    this.joyInput = { x: 0, y: 0 };

    let pid = null;
    let cx = 0;
    let cy = 0;
    const maxR = 32;

    this.touchJoy.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      pid = e.pointerId;
      const rect = this.touchJoy.getBoundingClientRect();
      cx = rect.left + rect.width / 2;
      cy = rect.top + rect.height / 2;
      this.touchJoy.setPointerCapture(pid);
    });
    this.touchJoy.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pid) return;
      e.stopPropagation();
      let dx = e.clientX - cx;
      let dy = e.clientY - cy;
      const len = Math.hypot(dx, dy);
      if (len > maxR) {
        dx = (dx / len) * maxR;
        dy = (dy / len) * maxR;
      }
      this.joyKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      this.joyInput.x = dx / maxR;
      this.joyInput.y = -dy / maxR; // arriba = +1 adelante
    });
    const end = (e) => {
      if (e.pointerId !== pid) return;
      pid = null;
      this.joyKnob.style.transform = 'translate(-50%, -50%)';
      this.joyInput.x = 0;
      this.joyInput.y = 0;
    };
    this.touchJoy.addEventListener('pointerup', end);
    this.touchJoy.addEventListener('pointercancel', end);
  }
}

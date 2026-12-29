(() => {
  const eur = new Intl.NumberFormat('es-ES', {
    style: 'currency',
    currency: 'EUR',
  });

  // =========================================================
  // 1. SISTEMA ACCESIBLE DE TOOLTIPS DE AYUDA (?) — CLIC Y MÓVIL
  // =========================================================
  const popover = document.createElement('div');
  popover.className = 'tip-popover';
  popover.setAttribute('role', 'tooltip');
  popover.hidden = true;
  document.body.appendChild(popover);

  let activeTipBtn = null;

  function closeTip() {
    popover.hidden = true;
    if (activeTipBtn) {
      activeTipBtn.setAttribute('aria-expanded', 'false');
      activeTipBtn = null;
    }
  }

  function openTip(btn) {
    const text = btn.dataset.tip;
    if (!text) return;
    popover.textContent = text;
    popover.hidden = false;

    const rect = btn.getBoundingClientRect();
    const popW = Math.min(290, window.innerWidth - 24);
    popover.style.maxWidth = `${popW}px`;

    const popRect = popover.getBoundingClientRect();
    let left = rect.left + rect.width / 2 - popRect.width / 2;
    left = Math.max(12, Math.min(left, window.innerWidth - popRect.width - 12));

    let top = rect.bottom + 8 + window.scrollY;
    if (rect.bottom + popRect.height + 16 > window.innerHeight && rect.top > popRect.height + 16) {
      top = rect.top - popRect.height - 8 + window.scrollY;
    }

    popover.style.left = `${left}px`;
    popover.style.top = `${top}px`;
    btn.setAttribute('aria-expanded', 'true');
    activeTipBtn = btn;
  }

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.help-tip');
    if (btn) {
      e.preventDefault();
      e.stopPropagation();
      if (activeTipBtn === btn) closeTip();
      else openTip(btn);
      return;
    }
    if (!e.target.closest('.tip-popover')) closeTip();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeTip();
  });
  window.addEventListener('resize', closeTip);

  // =========================================================
  // 2. MOTOR FISCAL COMPARTIDO RETA 2027 (31,60%) + IRPF
  // =========================================================
  const RETA_RATE_2027 = 0.316;
  const TARIFA_PLANA_2027 = 89.6;
  const SOCIETARIO_MIN_BASE = 1500.32;

  const TRAMOS_RETA = [
    { id: 'R1', label: 'Hasta 670 €', max: 670.0, baseMin: 653.59 },
    { id: 'R2', label: '670,01 € – 900 €', max: 900.0, baseMin: 718.95 },
    { id: 'R3', label: '900,01 € – 1.166,70 €', max: 1166.7, baseMin: 849.67 },
    { id: 'G1', label: '1.166,71 € – 1.300 €', max: 1300.0, baseMin: 950.98 },
    { id: 'G2', label: '1.300,01 € – 1.500 €', max: 1500.0, baseMin: 960.78 },
    { id: 'G3', label: '1.500,01 € – 1.700 €', max: 1700.0, baseMin: 960.78 },
    { id: 'G4', label: '1.700,01 € – 1.850 €', max: 1850.0, baseMin: 1143.79 },
    { id: 'G5', label: '1.850,01 € – 2.030 €', max: 2030.0, baseMin: 1209.15 },
    { id: 'G6', label: '2.030,01 € – 2.330 €', max: 2330.0, baseMin: 1274.51 },
    { id: 'G7', label: '2.330,01 € – 2.760 €', max: 2760.0, baseMin: 1356.21 },
    { id: 'G8', label: '2.760,01 € – 3.190 €', max: 3190.0, baseMin: 1437.91 },
    { id: 'G9', label: '3.190,01 € – 3.620 €', max: 3620.0, baseMin: 1519.61 },
    { id: 'G10', label: '3.620,01 € – 4.050 €', max: 4050.0, baseMin: 1601.31 },
    { id: 'G11', label: '4.050,01 € – 6.000 €', max: 6000.0, baseMin: 1732.03 },
    { id: 'G12', label: 'Más de 6.000 €', max: Infinity, baseMin: 1928.1 },
  ];

  function cuotaEscalaIRPF(base) {
    const tramos = [
      [12450, 0.19],
      [20200, 0.24],
      [35200, 0.30],
      [60000, 0.37],
      [300000, 0.45],
      [Infinity, 0.47],
    ];
    let tax = 0;
    let prev = 0;
    for (const [lim, r] of tramos) {
      if (base > prev) {
        tax += (Math.min(base, lim) - prev) * r;
        prev = lim;
      } else break;
    }
    return tax;
  }

  function getTramoReta(rendMensualReta, tarifaPlana, societario) {
    const tramo = TRAMOS_RETA.find((t) => rendMensualReta <= t.max) || TRAMOS_RETA[TRAMOS_RETA.length - 1];
    const baseMin = societario ? Math.max(tramo.baseMin, SOCIETARIO_MIN_BASE) : tramo.baseMin;
    const cuotaNormal = baseMin * RETA_RATE_2027;
    const cuota = tarifaPlana ? TARIFA_PLANA_2027 : cuotaNormal;
    return { tramo, baseMin, cuota, cuotaNormal };
  }

  function calcForward(factBaseMes, gastosMes, cfg) {
    const ivaVenta = cfg.actividad === 'exento_iva' ? 0 : (cfg.ivaVenta ?? 21) / 100;
    const retRate = cfg.actividad === 'profesional' ? (cfg.nuevoProf ? 0.07 : 0.15) : 0;
    const pctB2b = cfg.pctB2b ?? (cfg.actividad === 'profesional' ? 100 : 0);

    const ivaRepMes = factBaseMes * ivaVenta;
    const ivaSopMes = gastosMes * 0.21;
    const reComprasMes = cfg.actividad === 'comercio_re' ? gastosMes * 0.052 : 0;

    let gastoDeducibleMes = gastosMes;
    let ivaIngresarMes = ivaRepMes - ivaSopMes;
    let ingresoIrpfMes = factBaseMes;

    if (cfg.actividad === 'exento_iva') {
      gastoDeducibleMes = gastosMes + ivaSopMes;
      ivaIngresarMes = 0;
    } else if (cfg.actividad === 'comercio_re') {
      gastoDeducibleMes = gastosMes + ivaSopMes + reComprasMes;
      ivaIngresarMes = 0;
      ingresoIrpfMes = factBaseMes + ivaRepMes;
    }

    const beneficioAntesCuota = Math.max(0, ingresoIrpfMes - gastoDeducibleMes);
    const deducSs = cfg.societario ? 0.03 : 0.07;
    const rendComputableReta = beneficioAntesCuota * (1 - deducSs);
    const reta = getTramoReta(rendComputableReta, cfg.tarifaPlana, cfg.societario);

    const rnPrevioAnual = Math.max(0, (beneficioAntesCuota - reta.cuota) * 12);
    const gastosDifIrpf = Math.min(2000, rnPrevioAnual * 0.05);
    const rnIrpfAnual = Math.max(0, rnPrevioAnual - gastosDifIrpf);

    let irpfAnualReal;
    if (cfg.pluriactividad && (cfg.marginalRate || 0) > 0) {
      irpfAnualReal = rnIrpfAnual * cfg.marginalRate;
    } else {
      irpfAnualReal = Math.max(0, cuotaEscalaIRPF(rnIrpfAnual) - cuotaEscalaIRPF(5550));
    }

    const irpfMesReal = irpfAnualReal / 12;
    const irpfTipoEfectivo = rnIrpfAnual > 0 ? (irpfAnualReal / rnIrpfAnual) * 100 : 0;

    const retFacturaMes = factBaseMes * (pctB2b / 100) * retRate;
    const obliga130 = cfg.actividad !== 'profesional' || pctB2b < 70;
    const mod130Mes = obliga130
      ? Math.max(0, (beneficioAntesCuota - reta.cuota) * 0.2 - retFacturaMes)
      : 0;

    const netoRealMes = beneficioAntesCuota - reta.cuota - irpfMesReal;
    const cajaBancoMes = factBaseMes + ivaRepMes - retFacturaMes;
    const huchaFiscalMes = Math.max(0, ivaIngresarMes) + Math.max(0, irpfMesReal - retFacturaMes);

    return {
      factBaseMes,
      cajaBancoMes,
      gastoDeducibleMes,
      tramo: reta.tramo,
      cuotaReta: reta.cuota,
      cuotaNormal: reta.cuotaNormal,
      irpfMesReal,
      irpfTipoEfectivo,
      ivaTrim: ivaIngresarMes * 3,
      mod130Trim: mod130Mes * 3,
      retFacturaMes,
      obliga130,
      huchaFiscalMes,
      netoRealMes,
    };
  }

  function solveForTargetNet(targetNet, gastosMes, cfg) {
    let lo = 0;
    let hi = (targetNet + gastosMes + 1000) * 3.5;
    for (let i = 0; i < 48; i++) {
      const mid = (lo + hi) / 2;
      const r = calcForward(mid, gastosMes, cfg);
      if (r.netoRealMes < targetNet) lo = mid;
      else hi = mid;
    }
    return calcForward((lo + hi) / 2, gastosMes, cfg);
  }

  function salariedNetAnnual2027(grossAnnual) {
    const ssRate = 0.0652;
    const ssAnn = Math.min(grossAnnual, 5101 * 12) * ssRate;
    const rnt = Math.max(0, grossAnnual - ssAnn);
    let red = 0;
    if (rnt <= 14852) red = 7302;
    else if (rnt <= 17673.52) red = 7302 - 1.75 * (rnt - 14852);
    else if (rnt <= 19747.5) red = Math.max(0, 2364.34 - 1.14 * (rnt - 17673.52));
    const baseRet = Math.max(0, rnt - 2000 - red);
    let cuotaBase = Math.max(0, cuotaEscalaIRPF(baseRet) - cuotaEscalaIRPF(5550));
    if (grossAnnual <= 18004) cuotaBase = Math.max(0, cuotaBase - 1033.58);
    else if (grossAnnual < 23171.89) {
      cuotaBase = Math.max(0, cuotaBase - Math.max(0, 1033.58 - 0.2 * (grossAnnual - 18004)));
    }
    const cuota =
      grossAnnual <= 15876
        ? 0
        : grossAnnual <= 35200
        ? Math.min(cuotaBase, 0.43 * (grossAnnual - 15876))
        : cuotaBase;
    return grossAnnual - ssAnn - cuota;
  }

  function solveSalariedGross(targetNetMonth) {
    const targetAnn = Math.max(0, targetNetMonth) * 12;
    let lo = targetAnn;
    let hi = targetAnn * 2.2 + 500;
    for (let i = 0; i < 42; i++) {
      const mid = (lo + hi) / 2;
      if (salariedNetAnnual2027(mid) < targetAnn) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  }

  // Cargar catálogo de 12 actividades
  async function loadActividades() {
    try {
      const r = await fetch('/static/actividades.json');
      return await r.json();
    } catch {
      return [];
    }
  }

  // =========================================================
  // 3. INICIALIZADOR PRINCIPAL SEGÚN LA PÁGINA ACTIVA
  // =========================================================
  loadActividades().then((actividades) => {
    const actMap = Object.fromEntries(actividades.map((a) => [a.id, a]));

    // ----- A) GUÍA PARA EMPEZAR (/guia-empezar-autonomo/) -----
    const guiaSelect = document.getElementById('guia-actividad-select');
    if (guiaSelect && actividades.length) {
      const metaIn = document.getElementById('guia-meta-neto');
      const gasIn = document.getElementById('guia-gastos');

      function applyGuidePreset() {
        const act = actMap[guiaSelect.value] || actividades[0];
        gasIn.value = act.gastos_tipicos;
        renderGuide();
      }

      function renderGuide() {
        const act = actMap[guiaSelect.value] || actividades[0];
        const netoObj = Math.max(100, parseFloat(metaIn.value) || 1500);
        const gastos = Math.max(0, parseFloat(gasIn.value) || 0);
        const dias = act.dias_mes || 22;

        document.getElementById('guia-epigrafe').textContent = act.epigrafe_ref;
        document.getElementById('guia-iva').textContent =
          act.regimen === 'exento_iva'
            ? 'Exento (0%)'
            : act.regimen === 'comercio_re'
            ? `${act.iva_venta}% (Recargo de Equivalencia, sin Mod. 303)`
            : `${act.iva_venta}%`;
        document.getElementById('guia-gastos-clave').textContent = act.gastos_clave;
        document.getElementById('guia-aviso').textContent = act.aviso_clave;

        const baseCfg = {
          actividad: act.regimen,
          ivaVenta: act.iva_venta,
          societario: false,
          nuevoProf: true,
          pluriactividad: act.es_pluriactividad,
          marginalRate: act.es_pluriactividad ? 0.3 : 0,
        };

        const y1Target = solveForTargetNet(netoObj, gastos, { ...baseCfg, tarifaPlana: true });
        const y1Eq = solveForTargetNet(0, gastos, { ...baseCfg, tarifaPlana: true });
        const y2Target = solveForTargetNet(netoObj, gastos, { ...baseCfg, tarifaPlana: false });

        document.getElementById('guia-fact-dia').textContent = `${eur.format(y1Target.factBaseMes / dias)}/día`;
        document.getElementById('guia-fact-mes-y1').textContent = `${eur.format(y1Target.factBaseMes)}/mes`;
        document.getElementById('guia-y1-mes').textContent = `${eur.format(y1Target.factBaseMes)}/mes`;
        document.getElementById('guia-y1-eq').textContent =
          `Mínimo cubrir costes: ${eur.format(y1Eq.factBaseMes / dias)}/día (${dias} d/mes)`;
        document.getElementById('guia-y2-mes').textContent = `${eur.format(y2Target.factBaseMes)}/mes`;
        document.getElementById('guia-y2-cuota').textContent =
          `Cuota RETA tramo ${y2Target.tramo.id}: ${eur.format(y2Target.cuotaReta)}/mes`;
        document.getElementById('guia-hucha').textContent = `${eur.format(y1Target.huchaFiscalMes)}/mes`;

        const q = new URLSearchParams({ act: act.id, neto: netoObj, g: gastos });
        document.getElementById('guia-to-planner').href = `/planificador-diario-autonomo/?${q.toString()}`;
      }

      guiaSelect.addEventListener('change', applyGuidePreset);
      metaIn.addEventListener('input', renderGuide);
      gasIn.addEventListener('input', renderGuide);
      applyGuidePreset();
    }

    // ----- B) PLANIFICADOR DIARIO DESCARGABLE (/planificador-diario-autonomo/) -----
    const planForm = document.getElementById('planner-form');
    if (planForm && actividades.length) {
      const actSel = document.getElementById('plan-actividad');
      const netoIn = document.getElementById('plan-neto');
      const gasIn = document.getElementById('plan-gastos');
      const diasIn = document.getElementById('plan-dias-mes');
      const ticketIn = document.getElementById('plan-ticket');
      const tpIn = document.getElementById('plan-tp');
      const socIn = document.getElementById('plan-soc');
      const pluriWrap = document.getElementById('plan-pluri-wrap');
      const margIn = document.getElementById('plan-marginal');

      let lastPlanData = null;

      function applyPlannerPreset(keepQueryValues = false) {
        const act = actMap[actSel.value] || actividades[0];
        if (!keepQueryValues) {
          gasIn.value = act.gastos_tipicos;
          diasIn.value = act.dias_mes;
          ticketIn.value = act.ticket_medio;
        }
        document.getElementById('plan-unidad-lbl').textContent = act.unidad;
        document.getElementById('pl-unit-text').textContent = act.unidad;
        document.getElementById('plan-act-note').textContent = act.aviso_clave;
        pluriWrap.hidden = !act.es_pluriactividad;
        renderPlan();
      }

      function renderPlan() {
        const act = actMap[actSel.value] || actividades[0];
        const netoObj = Math.max(100, parseFloat(netoIn.value) || 1800);
        const gastos = Math.max(0, parseFloat(gasIn.value) || 0);
        const dias = Math.max(1, Math.min(31, parseInt(diasIn.value, 10) || 22));
        const ticket = Math.max(1, parseFloat(ticketIn.value) || 50);

        const cfg = {
          actividad: act.regimen,
          ivaVenta: act.iva_venta,
          tarifaPlana: tpIn.checked,
          societario: socIn.checked,
          nuevoProf: tpIn.checked,
          pluriactividad: act.es_pluriactividad,
          marginalRate: (parseFloat(margIn.value) || 30) / 100,
        };

        const eq = solveForTargetNet(0, gastos, cfg);
        const target = solveForTargetNet(netoObj, gastos, cfg);
        const y2 = solveForTargetNet(netoObj, gastos, { ...cfg, tarifaPlana: false });

        const targetDay = target.factBaseMes / dias;
        const targetWeek = target.factBaseMes / 4;
        const beDay = eq.factBaseMes / dias;
        const vaultDay = target.huchaFiscalMes / dias;
        const netDay = Math.max(0, target.netoRealMes) / dias;

        const targetUnitsDay = targetDay / ticket;
        const beUnitsDay = beDay / ticket;
        const daysToBe = targetDay > 0 ? Math.min(dias, eq.factBaseMes / targetDay) : dias;

        document.getElementById('pl-target-day').textContent = `${eur.format(targetDay)}/día`;
        document.getElementById('pl-target-units').textContent = targetUnitsDay.toFixed(1);
        document.getElementById('pl-target-week').textContent = `${eur.format(targetWeek)}/semana`;

        document.getElementById('pl-be-day').textContent = `${eur.format(beDay)}/día`;
        document.getElementById('pl-be-month').textContent =
          `${eur.format(eq.factBaseMes)}/mes · ${beUnitsDay.toFixed(1)} ${act.unidad}/día`;

        document.getElementById('pl-target-month').textContent = `${eur.format(target.factBaseMes)}/mes`;
        document.getElementById('pl-target-tramo').textContent =
          `Tramo ${target.tramo.id} · Cuota: ${eur.format(target.cuotaReta)}/mes`;

        document.getElementById('pl-vault-day').textContent = `${eur.format(vaultDay)}/día`;
        document.getElementById('pl-vault-month').textContent = eur.format(target.huchaFiscalMes);
        document.getElementById('pl-vault-trim').textContent = eur.format(target.huchaFiscalMes * 3);

        document.getElementById('pl-days-to-be').textContent = `${daysToBe.toFixed(1)} de ${dias} días`;
        document.getElementById('pl-y2-day').textContent = `${eur.format(y2.factBaseMes / dias)}/día`;
        document.getElementById('pl-y2-cuota').textContent = `${eur.format(y2.cuotaReta)}/mes (Tramo ${y2.tramo.id})`;
        document.getElementById('pl-net-day').textContent = `${eur.format(netDay)}/día`;

        // Tabla de 4 semanas
        const tbody = document.getElementById('plan-weekly-tbody');
        tbody.innerHTML = [1, 2, 3, 4]
          .map(
            (w) => `<tr>
              <td><strong>Semana ${w}</strong></td>
              <td class="mono">${eur.format(eq.factBaseMes / 4)}</td>
              <td class="mono"><strong>${eur.format(target.factBaseMes / 4)}</strong></td>
              <td class="mono">${eur.format(target.huchaFiscalMes / 4)}</td>
              <td class="mono">${eur.format(netoObj / 4)}</td>
            </tr>`
          )
          .join('');

        document.getElementById('plan-print-title').textContent = `Plan de Rentabilidad: ${act.nombre}`;
        document.getElementById('plan-print-meta').textContent =
          `Fecha: ${new Date().toLocaleDateString('es-ES')} · ${dias} días/mes · Objetivo neto: ${eur.format(netoObj)}/mes · Gastos: ${eur.format(gastos)}/mes · Tarifa Plana: ${tpIn.checked ? 'Sí' : 'No'}`;

        lastPlanData = { act, netoObj, gastos, dias, ticket, eq, target, y2, targetDay, beDay, vaultDay, netDay, targetUnitsDay };
      }

      // Generador real de Excel/CSV con UTF-8 BOM y separador ";" (Excel España)
      document.getElementById('btn-download-csv').addEventListener('click', () => {
        if (!lastPlanData) return;
        const d = lastPlanData;
        const fmt = (n) => n.toFixed(2).replace('.', ',');
        const rows = [
          ['PLAN DIARIO DE RENTABILIDAD AUTONOMO 2027 - autonomos.utilhoy.com.es'],
          ['Fecha generacion', new Date().toLocaleDateString('es-ES')],
          ['Actividad', d.act.nombre],
          ['Epigrafe IAE orientativo', d.act.epigrafe_ref],
          ['Dias laborables al mes', d.dias],
          ['Gastos fijos mensuales (sin IVA)', fmt(d.gastos)],
          ['Objetivo neto mensual deseado', fmt(d.netoObj)],
          [],
          ['RESUMEN DE METAS (BASE SIN IVA)', 'DIARIO (EUR)', 'SEMANAL (EUR)', 'MENSUAL (EUR)'],
          ['Punto de Equilibrio (0 EUR ganancia - cubrir gastos y cuota)', fmt(d.beDay), fmt(d.eq.factBaseMes / 4), fmt(d.eq.factBaseMes)],
          ['Facturacion Objetivo Rentable', fmt(d.targetDay), fmt(d.target.factBaseMes / 4), fmt(d.target.factBaseMes)],
          ['Hucha Fiscal (apartar para Hacienda)', fmt(d.vaultDay), fmt(d.target.huchaFiscalMes / 4), fmt(d.target.huchaFiscalMes)],
          ['Cuota Autonomos 2027 (Tramo ' + d.target.tramo.id + ')', fmt(d.target.cuotaReta / d.dias), fmt(d.target.cuotaReta / 4), fmt(d.target.cuotaReta)],
          ['Ganancia Neta Limpia Estimada', fmt(d.netDay), fmt(d.netoObj / 4), fmt(d.netoObj)],
          ['Referencia Ano 2 sin Tarifa Plana (facturacion)', fmt(d.y2.factBaseMes / d.dias), fmt(d.y2.factBaseMes / 4), fmt(d.y2.factBaseMes)],
          ['Unidades (' + d.act.unidad + ') necesarias al dia', d.targetUnitsDay.toFixed(1).replace('.', ','), '', ''],
          [],
          ['SEGUIMIENTO DIARIO DEL MES (RELLENA TU FACTURACION REAL)'],
          ['Dia', 'Meta Diaria (EUR)', 'Facturado Real (EUR)', 'Apartar Hucha Fiscal (EUR)', 'Diferencia vs Meta'],
        ];

        for (let i = 1; i <= d.dias; i++) {
          rows.push([`Dia ${i}`, fmt(d.targetDay), '', fmt(d.vaultDay), '']);
        }

        const csvContent =
          '\uFEFF' +
          rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `plan-autonomo-${d.act.id}-2027.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      });

      document.getElementById('btn-plan-pdf').addEventListener('click', () => window.print());

      // Leer parámetros si viene desde la Guía
      const q = new URLSearchParams(window.location.search);
      const hasQuery = q.has('act') || q.has('neto') || q.has('g');
      if (q.has('act') && actMap[q.get('act')]) actSel.value = q.get('act');
      if (q.has('neto')) netoIn.value = q.get('neto');
      if (q.has('g')) gasIn.value = q.get('g');

      actSel.addEventListener('change', () => applyPlannerPreset(false));
      planForm.addEventListener('submit', (e) => { e.preventDefault(); renderPlan(); });
      planForm.addEventListener('input', renderPlan);
      planForm.addEventListener('change', renderPlan);

      applyPlannerPreset(hasQuery);
    }

    // ----- C) SIMULADORES Y FACTURA (herramienta.html) -----
    const form = document.getElementById('autonomo-form');
    if (!form) return;

    const toolType = form.dataset.toolType;

    if (toolType === 'factura') {
      const dirIn = document.getElementById('inv-dir');
      const amtIn = document.getElementById('inv-amount');
      const amtLbl = document.getElementById('inv-amount-label');
      const amtHelp = document.getElementById('inv-amount-help');
      const ivaIn = document.getElementById('inv-iva');
      const irpfIn = document.getElementById('inv-irpf');
      const reIn = document.getElementById('inv-re');

      function calcInvoice() {
        const err = document.getElementById('form-error');
        err.textContent = '';
        const val = parseFloat(amtIn.value);
        if (isNaN(val) || val <= 0) {
          err.textContent = 'Introduce un importe positivo.';
          return;
        }
        const ivaPct = parseFloat(ivaIn.value) || 0;
        const irpfPct = parseFloat(irpfIn.value) || 0;
        const rePct = parseFloat(reIn.value) || 0;
        const factor = 1 + ivaPct / 100 + rePct / 100 - irpfPct / 100;
        const base = dirIn.value === 'base_to_total' ? val : val / factor;
        const ivaEur = base * (ivaPct / 100);
        const reEur = base * (rePct / 100);
        const irpfEur = base * (irpfPct / 100);
        const total = base + ivaEur + reEur - irpfEur;

        document.getElementById('inv-out-total').textContent = eur.format(total);
        document.getElementById('inv-out-base-sub').textContent = eur.format(base);
        document.getElementById('inv-out-base').textContent = eur.format(base);
        document.getElementById('inv-lbl-iva').textContent = `${ivaPct}%`;
        document.getElementById('inv-out-iva').textContent = `+${eur.format(ivaEur)}`;
        document.getElementById('inv-row-re').hidden = rePct <= 0;
        document.getElementById('inv-lbl-re').textContent = `${rePct}%`;
        document.getElementById('inv-out-re').textContent = `+${eur.format(reEur)}`;
        document.getElementById('inv-lbl-irpf').textContent = `${irpfPct}%`;
        document.getElementById('inv-out-irpf').textContent = `-${eur.format(irpfEur)}`;
        document.getElementById('inv-out-final').textContent = eur.format(total);
        document.getElementById('inv-vault-iva').textContent = eur.format(ivaEur + reEur);
        document.getElementById('inv-out-irpf-note').textContent = eur.format(irpfEur);
      }

      document.querySelectorAll('[data-inv-dir]').forEach((btn) => {
        btn.addEventListener('click', () => {
          dirIn.value = btn.dataset.invDir;
          document.querySelectorAll('[data-inv-dir]').forEach((b) =>
            b.classList.toggle('is-active', b === btn)
          );
          amtLbl.textContent =
            dirIn.value === 'base_to_total'
              ? 'Base imponible de la factura (€)'
              : 'Total cerrado a cobrar al cliente (€)';
          amtHelp.textContent =
            dirIn.value === 'base_to_total'
              ? 'Importe del servicio o producto antes de sumar IVA o restar IRPF.'
              : 'Desglosamos automáticamente la Base Imponible exacta.';
          calcInvoice();
        });
      });

      document.getElementById('btn-pdf').addEventListener('click', () => window.print());
      document.getElementById('btn-share').addEventListener('click', async () => {
        const q = new URLSearchParams({
          d: dirIn.value, a: amtIn.value, iva: ivaIn.value, irpf: irpfIn.value, re: reIn.value,
        });
        const url = `${window.location.origin}${window.location.pathname}?${q.toString()}`;
        try {
          await navigator.clipboard.writeText(url);
          document.getElementById('share-msg').textContent = 'Enlace de factura copiado.';
        } catch {
          document.getElementById('share-msg').textContent = url;
        }
      });

      form.addEventListener('submit', (e) => { e.preventDefault(); calcInvoice(); });
      form.addEventListener('input', calcInvoice);
      form.addEventListener('change', calcInvoice);
      calcInvoice();
      return;
    }

    // Simulador económico principal con las 12 actividades
    const presetSel = document.getElementById('activity-preset');
    const actBanner = document.getElementById('activity-tip-banner');
    const actIn = document.getElementById('act-input');
    const ivaVentaIn = document.getElementById('iva-venta-input');
    const dirIn = document.getElementById('dir-input');
    const amtIn = document.getElementById('main-amount');
    const amtLbl = document.getElementById('main-amount-label');
    const amtHelp = document.getElementById('main-amount-help');
    const gastosIn = document.getElementById('gastos-mes');
    const tpChk = document.getElementById('chk-tarifa-plana');
    const socChk = document.getElementById('chk-societario');
    const nuevoProfChk = document.getElementById('chk-nuevo-prof');
    const pluriChk = document.getElementById('chk-pluriactividad');
    const pluriWrap = document.getElementById('sim-pluri-wrap');
    const margIn = document.getElementById('sim-marginal');
    const wrapNuevoProf = document.getElementById('wrap-nuevo-prof');
    const b2bWrap = document.getElementById('b2b-wrap');
    const pctB2bIn = document.getElementById('pct-b2b');
    const pctB2bVal = document.getElementById('pct-b2b-val');
    const horasSemIn = document.getElementById('horas-facturables-sem');
    const semanasAnioIn = document.getElementById('semanas-anio');

    const tbody = document.getElementById('reta-tbody');
    if (tbody) {
      tbody.innerHTML = TRAMOS_RETA.map((t) => {
        const cuota = (t.baseMin * RETA_RATE_2027).toFixed(2).replace('.', ',');
        return `<tr data-tramo-id="${t.id}">
          <td class="mono">${t.id}</td>
          <td>${t.label}</td>
          <td class="mono">${t.baseMin.toFixed(2).replace('.', ',')} €</td>
          <td class="mono">${cuota} €/mes</td>
        </tr>`;
      }).join('');
    }

    function syncActivityUI() {
      const act = actIn.value;
      document.querySelectorAll('[data-act]').forEach((b) =>
        b.classList.toggle('is-active', b.dataset.act === act)
      );
      const isProf = act === 'profesional';
      wrapNuevoProf.hidden = !isProf;
      b2bWrap.hidden = !isProf;
      pluriWrap.hidden = !pluriChk.checked;
    }

    function syncDirUI() {
      const dir = dirIn.value;
      document.querySelectorAll('[data-dir]').forEach((b) =>
        b.classList.toggle('is-active', b.dataset.dir === dir)
      );
      amtLbl.textContent =
        dir === 'inverso' ? 'Objetivo neto limpio al mes (€)' : 'Facturación mensual media (€ sin IVA)';
      amtHelp.textContent =
        dir === 'inverso'
          ? 'Dinero libre en tu bolsillo tras gastos, cuota e impuestos.'
          : 'Suma de tus bases imponibles facturadas en un mes normal.';
    }

    if (presetSel) {
      presetSel.addEventListener('change', () => {
        const act = actMap[presetSel.value];
        if (!act) {
          actBanner.hidden = true;
          ivaVentaIn.value = '21';
          calcular();
          return;
        }
        actIn.value = act.regimen;
        ivaVentaIn.value = String(act.iva_venta);
        gastosIn.value = act.gastos_tipicos;
        pluriChk.checked = Boolean(act.es_pluriactividad);
        actBanner.textContent = `${act.epigrafe_ref} · ${act.aviso_clave}`;
        actBanner.hidden = false;
        syncActivityUI();
        calcular();
      });
    }

    function calcular() {
      const err = document.getElementById('form-error');
      err.textContent = '';
      const val = parseFloat(amtIn.value);
      const gastos = Math.max(0, parseFloat(gastosIn.value) || 0);
      if (isNaN(val) || val <= 0) {
        err.textContent = 'Introduce un importe positivo.';
        return;
      }

      const cfg = {
        actividad: actIn.value,
        ivaVenta: parseFloat(ivaVentaIn.value) || 21,
        tarifaPlana: tpChk.checked,
        societario: socChk.checked,
        nuevoProf: nuevoProfChk.checked,
        pluriactividad: pluriChk.checked,
        marginalRate: (parseFloat(margIn.value) || 30) / 100,
        pctB2b: parseFloat(pctB2bIn.value) || 0,
      };
      pctB2bVal.textContent = `${cfg.pctB2b}%`;
      pluriWrap.hidden = !cfg.pluriactividad;

      const res =
        dirIn.value === 'inverso'
          ? solveForTargetNet(val, gastos, cfg)
          : calcForward(val, gastos, cfg);

      const netoSeguro = Math.max(0, res.netoRealMes);
      const eyebrow = document.getElementById('res-eyebrow');
      const big = document.getElementById('res-big');

      if (toolType === 'cuota' && dirIn.value === 'directo') {
        eyebrow.textContent = cfg.tarifaPlana
          ? 'Tu cuota mensual 2027 (Tarifa Plana + MEI)'
          : `Tu cuota mínima mensual 2027 (Tramo ${res.tramo.id})`;
        big.textContent = `${eur.format(res.cuotaReta)}/mes`;
      } else if (toolType === 'trimestre' && dirIn.value === 'directo') {
        eyebrow.textContent = 'Liquidación trimestral estimada (303 + 130)';
        big.textContent = eur.format(Math.max(0, res.ivaTrim) + res.mod130Trim);
      } else if (dirIn.value === 'inverso') {
        eyebrow.textContent = 'Debes facturar al mes (base sin IVA)';
        big.textContent = eur.format(res.factBaseMes);
      } else {
        eyebrow.textContent = 'Neto real limpio para tu bolsillo';
        big.textContent = `${eur.format(netoSeguro)}/mes`;
      }

      document.getElementById('res-sub-neto').textContent = `${eur.format(netoSeguro)}/mes`;
      document.getElementById('res-sub-tramo').textContent = cfg.tarifaPlana
        ? `${res.tramo.id} (T. Plana)`
        : res.tramo.id;

      const totalSplit = Math.max(0.01, netoSeguro + res.irpfMesReal + res.cuotaReta + res.gastoDeducibleMes);
      const pNeto = (netoSeguro / totalSplit) * 100;
      const pIrpf = (res.irpfMesReal / totalSplit) * 100;
      const pReta = (res.cuotaReta / totalSplit) * 100;
      const pGas = Math.max(0, 100 - pNeto - pIrpf - pReta);

      const c1 = pNeto;
      const c2 = c1 + pIrpf;
      const c3 = c2 + pReta;
      document.getElementById('donut-ring').style.background =
        `conic-gradient(var(--lime) 0 ${c1.toFixed(1)}%, var(--terracotta) ${c1.toFixed(1)}% ${c2.toFixed(1)}%, var(--amber) ${c2.toFixed(1)}% ${c3.toFixed(1)}%, #8BA098 ${c3.toFixed(1)}% 100%)`;

      document.getElementById('donut-center-pct').textContent = `${Math.round(pNeto)}%`;
      document.getElementById('leg-neto').textContent = `${pNeto.toFixed(0)}%`;
      document.getElementById('leg-irpf').textContent = `${pIrpf.toFixed(0)}%`;
      document.getElementById('leg-reta').textContent = `${pReta.toFixed(0)}%`;
      document.getElementById('leg-gas').textContent = `${pGas.toFixed(0)}%`;

      document.getElementById('vault-mes').textContent = `${eur.format(res.huchaFiscalMes)}/mes`;
      document.getElementById('vault-trim').textContent = eur.format(res.huchaFiscalMes * 3);

      document.getElementById('out-fact-base').textContent = eur.format(res.factBaseMes);
      document.getElementById('out-fact-caja').textContent = eur.format(res.cajaBancoMes);
      document.getElementById('out-gastos').textContent = `-${eur.format(res.gastoDeducibleMes)}`;
      document.getElementById('out-tramo-badge').textContent = cfg.tarifaPlana
        ? 'Tarifa Plana'
        : cfg.societario
        ? 'Societario'
        : `Tramo ${res.tramo.id}`;
      document.getElementById('out-cuota-reta').textContent = `-${eur.format(res.cuotaReta)}`;
      document.getElementById('out-irpf-tipo').textContent = cfg.pluriactividad
        ? `${(cfg.marginalRate * 100).toFixed(0)}% marginal`
        : `${res.irpfTipoEfectivo.toFixed(1)}% est.`;
      document.getElementById('out-irpf-mes').textContent = `-${eur.format(res.irpfMesReal)}`;
      document.getElementById('out-neto-mes').textContent = eur.format(netoSeguro);

      document.getElementById('out-iva-trim').textContent =
        cfg.actividad === 'comercio_re' || cfg.actividad === 'exento_iva'
          ? 'Exento / No 303'
          : eur.format(res.ivaTrim);
      document.getElementById('out-mod130-trim').textContent = res.obliga130
        ? eur.format(res.mod130Trim)
        : 'Exento (>70% ret.)';

      const noteEl = document.getElementById('out-regime-note');
      if (cfg.pluriactividad) {
        noteEl.textContent = `Pluriactividad activa: el beneficio se calcula al ${(cfg.marginalRate * 100).toFixed(0)}% marginal sobre tu nómina actual.`;
      } else if (cfg.actividad === 'profesional' && !res.obliga130) {
        noteEl.textContent = `Tus clientes te retienen ${eur.format(res.retFacturaMes)}/mes en factura: estás exento del Modelo 130 trimestral.`;
      } else if (cfg.actividad === 'comercio_re') {
        noteEl.textContent = 'Recargo de Equivalencia: no presentas Modelo 303 y tus compras incluyen +21% IVA + 5,2% recargo.';
      } else if (cfg.actividad === 'exento_iva') {
        noteEl.textContent = 'Actividad exenta de IVA (0%): el IVA de tus gastos se deduce como mayor gasto en IRPF.';
      } else {
        noteEl.textContent = `IVA de ventas al ${cfg.ivaVenta}% + Modelo 130 trimestral. Tu cuota sin Tarifa Plana sería ${eur.format(res.cuotaNormal)}/mes (Tramo ${res.tramo.id}).`;
      }

      if (horasSemIn && semanasAnioIn) {
        const hSem = Math.max(1, parseFloat(horasSemIn.value) || 25);
        const semAnio = Math.max(1, parseFloat(semanasAnioIn.value) || 45);
        const horasAnio = hSem * semAnio;
        const factAnual = res.factBaseMes * 12;
        const tarifaHora = factAnual / horasAnio;
        document.getElementById('out-tarifa-hora').textContent = `${eur.format(tarifaHora)}/h`;
        document.getElementById('out-tarifa-dia').textContent = `${eur.format(tarifaHora * 8)}/día`;
        document.getElementById('out-horas-anio').textContent =
          `Sobre ${horasAnio.toLocaleString('es-ES')} horas facturables/año (${eur.format(factAnual)}/año).`;
      }

      if (toolType === 'comparador') {
        const grossSalAnual = solveSalariedGross(netoSeguro);
        document.getElementById('out-sal-bruto-anual').textContent = `${eur.format(grossSalAnual)} brutos/año`;
        document.getElementById('out-sal-bruto-mes').textContent =
          `Equivalente a ${eur.format(grossSalAnual / 12)}/mes brutos en 12 pagas.`;
        document.getElementById('out-sal-link').href =
          `https://laboral.utilhoy.com.es/calculadora-sueldo-neto-2027/?m=bruto_anual&a=${Math.round(grossSalAnual)}&p=12`;
      }

      document.querySelectorAll('#reta-tbody tr').forEach((tr) => {
        tr.classList.toggle('tramo-activo', tr.dataset.tramoId === res.tramo.id);
      });
    }

    document.querySelectorAll('[data-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        actIn.value = btn.dataset.act;
        if (presetSel) presetSel.value = 'custom';
        if (actBanner) actBanner.hidden = true;
        ivaVentaIn.value = btn.dataset.act === 'exento_iva' ? '0' : '21';
        syncActivityUI();
        calcular();
      });
    });

    document.querySelectorAll('[data-dir]').forEach((btn) => {
      btn.addEventListener('click', () => {
        dirIn.value = btn.dataset.dir;
        syncDirUI();
        calcular();
      });
    });

    document.getElementById('btn-pdf').addEventListener('click', () => window.print());
    document.getElementById('btn-share').addEventListener('click', async () => {
      const q = new URLSearchParams({
        act: actIn.value, dir: dirIn.value, a: amtIn.value, g: gastosIn.value,
        tp: tpChk.checked ? '1' : '0', soc: socChk.checked ? '1' : '0',
      });
      const url = `${window.location.origin}${window.location.pathname}?${q.toString()}`;
      try {
        await navigator.clipboard.writeText(url);
        document.getElementById('share-msg').textContent = 'Enlace copiado con tus datos.';
      } catch {
        document.getElementById('share-msg').textContent = url;
      }
    });

    form.addEventListener('submit', (e) => { e.preventDefault(); calcular(); });
    form.addEventListener('input', calcular);
    form.addEventListener('change', calcular);

    syncActivityUI();
    syncDirUI();
    calcular();
  });
})();

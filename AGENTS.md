# AGENTS.md — AutónomosHoy (`https://autonomos.utilhoy.com.es/`)

## Propósito y público
Suite fiscal y de rentabilidad para autónomos en España (`es-ES`): facturación objetivo desde neto, 15 tramos RETA 2027, simulador de trimestre (303 + 130), tarifa hora, factura directa/inversa, comparador autónomo vs. asalariado, guía paso a paso y planificador diario descargable (PDF + Excel/CSV).

## Stack y estructura
- SSG Python 3.12 + Jinja2 (`build.py` -> `dist/`) + Vanilla JS (`static/app.js`).
- Datos: `datos/herramientas.json` (6 calculadoras) y `datos/actividades.json` (12 perfiles reales por oficio).
- Plantillas: `plantillas/base.html`, `index.html`, `herramienta.html`, `guia.html`, `planificador.html`.
- Despliegue: solo en `push` a `main` -> `/var/www/autonomos.utilhoy.com.es/`.

## Identidad visual (intocable)
- «Atelier Geométrico»: fondo lino-salvia `#EEF3EE`, verde bosque `#0B3B2E`, acento lima `#C7F26B`, bóveda biselada terracota `#C8553D` (Hucha Fiscal), tarjetas hoja asimétricas, cápsulas y anillo donut en vivo.

## Reglas fiscales y técnicas intocables
- **RETA 2027:** 15 tramos oficiales al **31,60%** (incluye MEI 1,00%); Tarifa Plana estatal `~89,60 €/mes`; cuota mínima societario `~474,10 €/mes`; deducción gastos difícil justificación RETA `7%` (`3%` societario).
- **IRPF Estimación Directa Simplificada:** 5% difícil justificación (máx. 2.000 €/año); en **pluriactividad**, aplicar tipo marginal sobre la nómina.
- **4 regímenes fiscales:** Profesional B2B (exento Modelo 130 si >=70% con retención), Empresarial (IVA + 130), Comercio minorista en Recargo de Equivalencia (sin 303, +5,2% compras) y Exento de IVA (IVA gastos deducible en IRPF).
- Mantener exportador CSV con BOM UTF-8 y separador `;` (compatible con Excel España) y los tooltips interactivos `?` accesibles en móvil.

## Roles disponibles
Consulta `.agents/seo.md`, `.agents/desarrollo.md`, `.agents/estilos.md`, `.agents/test.md` y `.agents/especialista.md`.

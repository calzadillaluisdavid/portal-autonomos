"""Suite de verificación y blindaje de regresión para AutónomosHoy (2027).

Cubre:
1. Integridad de datos en datos/herramientas.json (6 calculadoras) y datos/actividades.json (12 actividades).
2. Compilación con build.py y verificación de artefactos en dist/ (9 páginas, robots.txt, sitemap.xml).
3. Auditoría HTML/SEO/JSON-LD de todas las páginas compiladas en dist/.
4. Validación del motor fiscal RETA 2027 (31,60%), IRPF, 4 regímenes, pluriactividad,
   punto de equilibrio del planificador y casos límite ejecutando static/app.js en Node.
"""

from __future__ import annotations

import importlib.util
import json
import re
import subprocess
import sys
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path

import pytest

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "datos"
HERRAMIENTAS_FILE = DATA_DIR / "herramientas.json"
ACTIVIDADES_FILE = DATA_DIR / "actividades.json"
APP_JS_FILE = ROOT_DIR / "static" / "app.js"
BUILD_SCRIPT = ROOT_DIR / "build.py"
DIST_DIR = ROOT_DIR / "dist"
BASE_URL = "https://autonomos.utilhoy.com.es"

REGIMENES_VALIDOS = {"profesional", "empresarial", "comercio_re", "exento_iva"}
TIPOS_HERRAMIENTA_VALIDOS = {
    "inverso",
    "cuota",
    "trimestre",
    "tarifa_hora",
    "factura",
    "comparador",
}

EXPECTED_TRAMOS_RETA_2027 = [
    ("R1", 670.0, 653.59),
    ("R2", 900.0, 718.95),
    ("R3", 1166.7, 849.67),
    ("G1", 1300.0, 950.98),
    ("G2", 1500.0, 960.78),
    ("G3", 1700.0, 960.78),
    ("G4", 1850.0, 1143.79),
    ("G5", 2030.0, 1209.15),
    ("G6", 2330.0, 1274.51),
    ("G7", 2760.0, 1356.21),
    ("G8", 3190.0, 1437.91),
    ("G9", 3620.0, 1519.61),
    ("G10", 4050.0, 1601.31),
    ("G11", 6000.0, 1732.03),
    ("G12", None, 1928.10),  # Infinity se serializa a null en JSON
]


class SEOHTMLParser(HTMLParser):
    """Parser ligero stdlib para auditar estructura SEO y bloques JSON-LD."""

    def __init__(self) -> None:
        super().__init__()
        self.h1_list: list[str] = []
        self.titles: list[str] = []
        self.meta_descriptions: list[str] = []
        self.canonicals: list[str] = []
        self.jsonld_blocks: list[str] = []

        self._in_h1 = False
        self._h1_buf: list[str] = []
        self._in_title = False
        self._title_buf: list[str] = []
        self._in_jsonld = False
        self._jsonld_buf: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attr_map = {k.lower(): (v or "") for k, v in attrs}
        t = tag.lower()
        if t == "h1":
            self._in_h1 = True
            self._h1_buf = []
        elif t == "title":
            self._in_title = True
            self._title_buf = []
        elif t == "meta" and attr_map.get("name", "").lower() == "description":
            self.meta_descriptions.append(attr_map.get("content", "").strip())
        elif t == "link" and "canonical" in attr_map.get("rel", "").lower().split():
            self.canonicals.append(attr_map.get("href", "").strip())
        elif t == "script" and attr_map.get("type", "").lower() == "application/ld+json":
            self._in_jsonld = True
            self._jsonld_buf = []

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t == "h1" and self._in_h1:
            self.h1_list.append("".join(self._h1_buf).strip())
            self._in_h1 = False
        elif t == "title" and self._in_title:
            self.titles.append("".join(self._title_buf).strip())
            self._in_title = False
        elif t == "script" and self._in_jsonld:
            self.jsonld_blocks.append("".join(self._jsonld_buf).strip())
            self._in_jsonld = False

    def handle_data(self, data: str) -> None:
        if self._in_h1:
            self._h1_buf.append(data)
        if self._in_title:
            self._title_buf.append(data)
        if self._in_jsonld:
            self._jsonld_buf.append(data)


def _run_app_js_harness(expression: str) -> dict | list:
    """Carga static/app.js en un contexto Node vm sin modificar el archivo de producción."""
    harness = r"""
const fs = require('fs');
const vm = require('vm');

const appPath = process.argv[1];
const expr = process.argv[2];
const source = fs.readFileSync(appPath, 'utf8');
const anchor = 'loadActividades().then(';
if (!source.includes(anchor)) {
  throw new Error('No se encontró el ancla esperada en static/app.js');
}

const exportSnippet = `
globalThis.__ENGINE__ = {
  RETA_RATE_2027,
  TARIFA_PLANA_2027,
  SOCIETARIO_MIN_BASE,
  TRAMOS_RETA,
  cuotaEscalaIRPF,
  getTramoReta,
  calcForward,
  solveForTargetNet,
  salariedNetAnnual2027,
  solveSalariedGross,
};
`;

const instrumented = source.replace(anchor, exportSnippet + '\n  ' + anchor);

const noop = () => {};
const makeEl = () => ({
  className: '',
  hidden: true,
  textContent: '',
  style: {},
  dataset: {},
  setAttribute: noop,
  addEventListener: noop,
  getBoundingClientRect: () => ({ left: 0, top: 0, bottom: 0, width: 0, height: 0 }),
});

const sandbox = {
  Intl,
  Math,
  Number,
  String,
  Boolean,
  Array,
  Object,
  Date,
  URLSearchParams,
  Infinity,
  NaN,
  isNaN,
  parseFloat,
  parseInt,
  console,
  document: {
    createElement: makeEl,
    body: { appendChild: noop },
    addEventListener: noop,
    getElementById: () => null,
    querySelectorAll: () => [],
  },
  window: {
    innerWidth: 1280,
    innerHeight: 800,
    scrollY: 0,
    location: { origin: 'https://autonomos.utilhoy.com.es', pathname: '/', search: '' },
    addEventListener: noop,
    print: noop,
  },
  fetch: () => Promise.resolve({ json: () => Promise.resolve([]) }),
};
sandbox.globalThis = sandbox;

vm.runInNewContext(instrumented, sandbox, { filename: 'static/app.js' });

const engine = sandbox.__ENGINE__;
const fn = new Function('engine', `return (${expr});`);
const result = fn(engine);
process.stdout.write(JSON.stringify(result));
"""
    proc = subprocess.run(
        ["node", "-e", harness, str(APP_JS_FILE), expression],
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    )
    assert proc.returncode == 0, f"Fallo al ejecutar Node sobre static/app.js:\n{proc.stderr}"
    return json.loads(proc.stdout)


@pytest.fixture(scope="session")
def herramientas() -> list[dict]:
    return json.loads(HERRAMIENTAS_FILE.read_text(encoding="utf-8"))


@pytest.fixture(scope="session")
def actividades() -> list[dict]:
    return json.loads(ACTIVIDADES_FILE.read_text(encoding="utf-8"))


def _resolve_build_python() -> str:
    """Devuelve el intérprete con Jinja2 (el actual en CI o el .venv local si existe)."""
    if importlib.util.find_spec("jinja2") is not None:
        return sys.executable
    for candidate in (
        ROOT_DIR / ".venv" / "Scripts" / "python.exe",
        ROOT_DIR / ".venv" / "bin" / "python",
    ):
        if candidate.is_file():
            return str(candidate)
    return sys.executable


@pytest.fixture(scope="session")
def built_dist() -> Path:
    proc = subprocess.run(
        [_resolve_build_python(), str(BUILD_SCRIPT)],
        cwd=ROOT_DIR,
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    )
    assert proc.returncode == 0, f"build.py falló:\nSTDOUT: {proc.stdout}\nSTDERR: {proc.stderr}"
    assert DIST_DIR.is_dir()
    return DIST_DIR


# ============================================================================
# 1. INTEGRIDAD DE DATOS (datos/herramientas.json y datos/actividades.json)
# ============================================================================


def test_herramientas_json_valido_y_completo(herramientas: list[dict]) -> None:
    assert isinstance(herramientas, list)
    assert len(herramientas) == 6, f"Se esperaban 6 calculadoras, hay {len(herramientas)}"

    required_str_fields = (
        "slug",
        "titulo_seo",
        "meta_desc",
        "h1",
        "etiqueta",
        "subtitulo",
        "tipo_herramienta",
        "actividad_defecto",
        "resumen_corto",
        "nota_fiscal",
    )

    slugs: list[str] = []
    tipos: set[str] = set()

    for idx, item in enumerate(herramientas):
        assert isinstance(item, dict), f"Elemento {idx} de herramientas.json no es objeto"
        for field in required_str_fields:
            assert field in item, f"Falta '{field}' en herramientas[{idx}]"
            assert isinstance(item[field], str) and item[field].strip(), (
                f"Campo '{field}' vacío o inválido en {item.get('slug', idx)}"
            )

        assert re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", item["slug"]), (
            f"Slug no válido para URL: {item['slug']}"
        )
        slugs.append(item["slug"])

        assert item["tipo_herramienta"] in TIPOS_HERRAMIENTA_VALIDOS
        tipos.add(item["tipo_herramienta"])

        assert item["actividad_defecto"] in REGIMENES_VALIDOS
        assert isinstance(item["importe_defecto"], (int, float)) and item["importe_defecto"] > 0
        assert isinstance(item["gastos_defecto"], (int, float)) and item["gastos_defecto"] >= 0

        faqs = item.get("faqs")
        assert isinstance(faqs, list) and len(faqs) >= 1, f"Sin FAQs en {item['slug']}"
        for faq in faqs:
            assert isinstance(faq.get("pregunta"), str) and faq["pregunta"].strip()
            assert isinstance(faq.get("respuesta"), str) and faq["respuesta"].strip()

    assert len(slugs) == len(set(slugs)), f"Slugs duplicados en herramientas.json: {slugs}"
    assert tipos == TIPOS_HERRAMIENTA_VALIDOS


def test_actividades_json_valido_y_completo(actividades: list[dict]) -> None:
    assert isinstance(actividades, list)
    assert len(actividades) == 12, f"Se esperaban 12 actividades, hay {len(actividades)}"

    required_str_fields = (
        "id",
        "nombre",
        "regimen",
        "unidad",
        "epigrafe_ref",
        "gastos_clave",
        "aviso_clave",
    )

    ids: list[str] = []
    regimenes_presentes: set[str] = set()

    for idx, act in enumerate(actividades):
        assert isinstance(act, dict), f"Elemento {idx} de actividades.json no es objeto"
        for field in required_str_fields:
            assert field in act, f"Falta '{field}' en actividades[{idx}]"
            assert isinstance(act[field], str) and act[field].strip(), (
                f"Campo '{field}' vacío o inválido en {act.get('id', idx)}"
            )

        assert re.fullmatch(r"[a-z0-9_]+", act["id"]), f"ID inválido: {act['id']}"
        ids.append(act["id"])

        assert act["regimen"] in REGIMENES_VALIDOS
        regimenes_presentes.add(act["regimen"])

        assert act["iva_venta"] in {0, 4, 10, 21}
        if act["regimen"] == "exento_iva":
            assert act["iva_venta"] == 0, f"Actividad exenta {act['id']} debe tener iva_venta=0"

        assert isinstance(act["gastos_tipicos"], (int, float)) and act["gastos_tipicos"] >= 0
        assert isinstance(act["ticket_medio"], (int, float)) and act["ticket_medio"] > 0
        assert isinstance(act["dias_mes"], int) and 1 <= act["dias_mes"] <= 31
        assert isinstance(act["modulos_posible"], bool)
        assert isinstance(act["es_pluriactividad"], bool)

    assert len(ids) == len(set(ids)), f"IDs duplicados en actividades.json: {ids}"
    assert regimenes_presentes == REGIMENES_VALIDOS, (
        f"Los 4 regímenes deben estar cubiertos, encontrados: {regimenes_presentes}"
    )
    assert any(a["es_pluriactividad"] for a in actividades), (
        "Debe existir al menos una actividad de pluriactividad"
    )


# ============================================================================
# 2. BUILD (build.py) Y ARTEFACTOS GENERADOS EN dist/
# ============================================================================


def test_build_genera_todas_las_rutas_y_estaticos(
    built_dist: Path, herramientas: list[dict], actividades: list[dict]
) -> None:
    expected_files = [
        built_dist / "index.html",
        built_dist / "guia-empezar-autonomo" / "index.html",
        built_dist / "planificador-diario-autonomo" / "index.html",
        built_dist / "robots.txt",
        built_dist / "sitemap.xml",
        built_dist / "static" / "app.js",
        built_dist / "static" / "styles.css",
        built_dist / "static" / "actividades.json",
    ]
    for item in herramientas:
        expected_files.append(built_dist / item["slug"] / "index.html")

    for path in expected_files:
        assert path.is_file(), f"Falta archivo esperado en dist/: {path}"
        assert path.stat().st_size > 0, f"Archivo vacío en dist/: {path}"

    dist_actividades = json.loads(
        (built_dist / "static" / "actividades.json").read_text(encoding="utf-8")
    )
    assert len(dist_actividades) == len(actividades) == 12


def test_robots_txt_valido(built_dist: Path) -> None:
    robots = (built_dist / "robots.txt").read_text(encoding="utf-8")
    assert "User-agent: *" in robots
    assert "Allow: /" in robots
    assert f"Sitemap: {BASE_URL}/sitemap.xml" in robots


def test_sitemap_xml_valido_con_9_urls(built_dist: Path, herramientas: list[dict]) -> None:
    sitemap_text = (built_dist / "sitemap.xml").read_text(encoding="utf-8")
    root = ET.fromstring(sitemap_text)
    ns = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}

    urls = root.findall("sm:url", ns)
    assert len(urls) == 9, f"sitemap.xml debe contener exactamente 9 URLs, contiene {len(urls)}"

    locs: list[str] = []
    for url_el in urls:
        loc_el = url_el.find("sm:loc", ns)
        lastmod_el = url_el.find("sm:lastmod", ns)
        priority_el = url_el.find("sm:priority", ns)
        assert loc_el is not None and loc_el.text
        assert lastmod_el is not None and re.fullmatch(r"\d{4}-\d{2}-\d{2}", lastmod_el.text)
        assert priority_el is not None and priority_el.text in {"0.9", "1.0"}
        locs.append(loc_el.text)

    expected_locs = [
        f"{BASE_URL}/",
        f"{BASE_URL}/guia-empezar-autonomo/",
        f"{BASE_URL}/planificador-diario-autonomo/",
        *[f"{BASE_URL}/{h['slug']}/" for h in herramientas],
    ]
    assert len(locs) == len(set(locs)), "URLs duplicadas en sitemap.xml"
    assert set(locs) == set(expected_locs)


# ============================================================================
# 3. VERIFICACIÓN HTML / SEO / JSON-LD EN dist/
# ============================================================================


def test_html_seo_y_jsonld_en_todas_las_paginas(
    built_dist: Path, herramientas: list[dict]
) -> None:
    html_files = sorted(built_dist.rglob("*.html"))
    assert len(html_files) == 9, f"Se esperaban 9 archivos HTML en dist/, hay {len(html_files)}"

    herramientas_by_slug = {h["slug"]: h for h in herramientas}

    for html_path in html_files:
        rel = html_path.relative_to(built_dist).as_posix()
        parser = SEOHTMLParser()
        parser.feed(html_path.read_text(encoding="utf-8"))

        assert len(parser.h1_list) == 1 and parser.h1_list[0], (
            f"{rel}: se esperaba exactamente 1 <h1> no vacío, encontrados {parser.h1_list}"
        )
        assert len(parser.titles) == 1 and parser.titles[0], (
            f"{rel}: se esperaba exactamente 1 <title> no vacío"
        )
        assert len(parser.meta_descriptions) == 1 and parser.meta_descriptions[0], (
            f"{rel}: falta <meta name='description'> o está vacío"
        )
        assert len(parser.canonicals) == 1, f"{rel}: falta <link rel='canonical'> único"

        expected_canonical = (
            f"{BASE_URL}/" if rel == "index.html" else f"{BASE_URL}/{rel.removesuffix('index.html')}"
        )
        assert parser.canonicals[0] == expected_canonical, (
            f"{rel}: canonical '{parser.canonicals[0]}' != '{expected_canonical}'"
        )

        parsed_schemas: list[dict] = []
        for raw_jsonld in parser.jsonld_blocks:
            data = json.loads(raw_jsonld)
            assert isinstance(data, dict), f"{rel}: JSON-LD debe ser un objeto JSON"
            assert data.get("@context") == "https://schema.org"
            assert data.get("@type"), f"{rel}: JSON-LD sin @type"
            parsed_schemas.append(data)

        if rel == "guia-empezar-autonomo/index.html":
            howto = [s for s in parsed_schemas if s.get("@type") == "HowTo"]
            assert len(howto) == 1, "La guía debe incluir JSON-LD HowTo"
            assert len(howto[0].get("step", [])) >= 4
        elif rel.endswith("/index.html") and rel.split("/")[0] in herramientas_by_slug:
            slug = rel.split("/")[0]
            faq_schemas = [s for s in parsed_schemas if s.get("@type") == "FAQPage"]
            assert len(faq_schemas) == 1, f"{rel}: debe incluir JSON-LD FAQPage"
            assert len(faq_schemas[0].get("mainEntity", [])) == len(herramientas_by_slug[slug]["faqs"])


# ============================================================================
# 4. MOTOR FISCAL EN static/app.js (RETA 2027, IRPF, 4 REGÍMENES, PLANIFICADOR)
# ============================================================================


def test_app_js_sintaxis_y_exportador_csv() -> None:
    proc = subprocess.run(
        ["node", "--check", str(APP_JS_FILE)],
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    )
    assert proc.returncode == 0, f"Error de sintaxis en static/app.js:\n{proc.stderr}"

    js_source = APP_JS_FILE.read_text(encoding="utf-8")
    assert r"'\uFEFF'" in js_source, "El exportador CSV debe mantener BOM UTF-8 (\\uFEFF)"
    assert ".join(';')" in js_source, "El exportador CSV debe usar separador ';' para Excel España"


def test_constantes_y_15_tramos_reta_2027_y_saltos() -> None:
    res = _run_app_js_harness(
        """({
            rate: engine.RETA_RATE_2027,
            tarifaPlana: engine.TARIFA_PLANA_2027,
            socMinBase: engine.SOCIETARIO_MIN_BASE,
            tramos: engine.TRAMOS_RETA,
            checks: {
                neg: engine.getTramoReta(-500, false, false),
                zero: engine.getTramoReta(0, false, false),
                r1_top: engine.getTramoReta(670.0, false, false),
                r2_start: engine.getTramoReta(670.01, false, false),
                r3_top: engine.getTramoReta(1166.7, false, false),
                g1_start: engine.getTramoReta(1166.71, false, false),
                g11_top: engine.getTramoReta(6000.0, false, false),
                g12_start: engine.getTramoReta(6000.01, false, false),
                g12_high: engine.getTramoReta(50000, false, false),
                tp_active: engine.getTramoReta(2500, true, false),
                soc_low: engine.getTramoReta(500, false, true),
                soc_high: engine.getTramoReta(7000, false, true),
            }
        })"""
    )

    assert res["rate"] == pytest.approx(0.316, abs=1e-6)
    assert res["tarifaPlana"] == pytest.approx(89.60, abs=0.01)
    assert res["socMinBase"] * res["rate"] == pytest.approx(474.10, abs=0.01)

    tramos = res["tramos"]
    assert len(tramos) == 15
    for actual, (exp_id, exp_max, exp_base) in zip(tramos, EXPECTED_TRAMOS_RETA_2027):
        assert actual["id"] == exp_id
        assert actual["max"] == exp_max
        assert actual["baseMin"] == pytest.approx(exp_base, abs=0.01)

    # Cuotas extremas: R1 ~206,53 € y G12 ~609,28 €
    assert res["checks"]["r1_top"]["cuota"] == pytest.approx(206.53, abs=0.01)
    assert res["checks"]["g12_start"]["cuota"] == pytest.approx(609.28, abs=0.01)

    # Saltos de tramo y valores límite
    assert res["checks"]["neg"]["tramo"]["id"] == "R1"
    assert res["checks"]["zero"]["tramo"]["id"] == "R1"
    assert res["checks"]["r1_top"]["tramo"]["id"] == "R1"
    assert res["checks"]["r2_start"]["tramo"]["id"] == "R2"
    assert res["checks"]["r3_top"]["tramo"]["id"] == "R3"
    assert res["checks"]["g1_start"]["tramo"]["id"] == "G1"
    assert res["checks"]["g11_top"]["tramo"]["id"] == "G11"
    assert res["checks"]["g12_start"]["tramo"]["id"] == "G12"
    assert res["checks"]["g12_high"]["tramo"]["id"] == "G12"

    # Tarifa Plana (~89,60 €) y Societario (mín. ~474,10 €, superior en G12 ~609,28 €)
    assert res["checks"]["tp_active"]["cuota"] == pytest.approx(89.60, abs=0.01)
    assert res["checks"]["tp_active"]["cuotaNormal"] == pytest.approx(1356.21 * 0.316, abs=0.01)
    assert res["checks"]["soc_low"]["cuota"] == pytest.approx(474.10, abs=0.01)
    assert res["checks"]["soc_high"]["cuota"] == pytest.approx(609.28, abs=0.01)


def test_cuatro_regimenes_fiscales_y_deducciones() -> None:
    res = _run_app_js_harness(
        """({
            prof_b2b_100: engine.calcForward(3000, 300, {
                actividad: 'profesional', ivaVenta: 21, pctB2b: 100,
                nuevoProf: false, tarifaPlana: false, societario: false,
            }),
            prof_b2b_70_nuevo: engine.calcForward(3000, 300, {
                actividad: 'profesional', ivaVenta: 21, pctB2b: 70,
                nuevoProf: true, tarifaPlana: false, societario: false,
            }),
            prof_b2b_65: engine.calcForward(3000, 300, {
                actividad: 'profesional', ivaVenta: 21, pctB2b: 65,
                nuevoProf: false, tarifaPlana: false, societario: false,
            }),
            empresarial_21: engine.calcForward(3000, 500, {
                actividad: 'empresarial', ivaVenta: 21,
                tarifaPlana: false, societario: false,
            }),
            empresarial_10: engine.calcForward(3000, 500, {
                actividad: 'empresarial', ivaVenta: 10,
                tarifaPlana: false, societario: false,
            }),
            comercio_re: engine.calcForward(3000, 1000, {
                actividad: 'comercio_re', ivaVenta: 21,
                tarifaPlana: false, societario: false,
            }),
            exento_iva: engine.calcForward(3000, 400, {
                actividad: 'exento_iva', ivaVenta: 0,
                tarifaPlana: false, societario: false,
            }),
            deduc_reta_general: engine.calcForward(1650, 300, {
                actividad: 'empresarial', ivaVenta: 21,
                tarifaPlana: false, societario: false,
            }),
            deduc_reta_soc: engine.calcForward(1650, 300, {
                actividad: 'empresarial', ivaVenta: 21,
                tarifaPlana: false, societario: true,
            }),
        })"""
    )

    # 1. Profesional B2B: exento Mod. 130 si >=70% con retención (15% general / 7% nuevo)
    p100 = res["prof_b2b_100"]
    assert p100["obliga130"] is False
    assert p100["mod130Trim"] == 0
    assert p100["retFacturaMes"] == pytest.approx(3000 * 0.15, abs=0.01)
    assert p100["ivaTrim"] == pytest.approx((3000 * 0.21 - 300 * 0.21) * 3, abs=0.01)

    p70 = res["prof_b2b_70_nuevo"]
    assert p70["obliga130"] is False
    assert p70["mod130Trim"] == 0
    assert p70["retFacturaMes"] == pytest.approx(3000 * 0.70 * 0.07, abs=0.01)

    p65 = res["prof_b2b_65"]
    assert p65["obliga130"] is True
    assert p65["mod130Trim"] > 0

    # 2. Empresarial: IVA 303 + Modelo 130 (20% beneficio neto trimestral), sin retención
    e21 = res["empresarial_21"]
    assert e21["obliga130"] is True
    assert e21["retFacturaMes"] == 0
    assert e21["ivaTrim"] == pytest.approx((3000 * 0.21 - 500 * 0.21) * 3, abs=0.01)
    assert e21["mod130Trim"] == pytest.approx((2500 - e21["cuotaReta"]) * 0.20 * 3, abs=0.01)

    e10 = res["empresarial_10"]
    assert e10["ivaTrim"] == pytest.approx((3000 * 0.10 - 500 * 0.21) * 3, abs=0.01)

    # 3. Comercio minorista en Recargo de Equivalencia: sin 303, +5,2% compras, IVA en IRPF
    re_res = res["comercio_re"]
    assert re_res["ivaTrim"] == 0
    assert re_res["obliga130"] is True
    assert re_res["gastoDeducibleMes"] == pytest.approx(1000 * (1 + 0.21 + 0.052), abs=0.01)
    beneficio_re = 3000 * 1.21 - re_res["gastoDeducibleMes"]
    assert re_res["netoRealMes"] + re_res["cuotaReta"] + re_res["irpfMesReal"] == pytest.approx(
        beneficio_re, abs=0.01
    )

    # 4. Exento de IVA: sin 303, sin IVA en ventas, IVA de gastos deducible en IRPF
    ex = res["exento_iva"]
    assert ex["ivaTrim"] == 0
    assert ex["cajaBancoMes"] == pytest.approx(3000.0, abs=0.01)
    assert ex["gastoDeducibleMes"] == pytest.approx(400 * 1.21, abs=0.01)

    # 5. Deducción gastos difícil justificación RETA: 7% general vs 3% societario
    # Con beneficio 1.350 €: 1350*0.93 = 1255,50 (G1) vs 1350*0.97 = 1309,50 (G2)
    assert res["deduc_reta_general"]["tramo"]["id"] == "G1"
    assert res["deduc_reta_soc"]["tramo"]["id"] == "G2"
    assert res["deduc_reta_soc"]["cuotaReta"] == pytest.approx(474.10, abs=0.01)


def test_pluriactividad_y_tope_dificil_justificacion_irpf() -> None:
    res = _run_app_js_harness(
        """({
            normal_bajo: engine.calcForward(1200, 100, {
                actividad: 'profesional', ivaVenta: 21, pctB2b: 100,
                tarifaPlana: true, pluriactividad: false,
            }),
            pluri_30_bajo: engine.calcForward(1200, 100, {
                actividad: 'profesional', ivaVenta: 21, pctB2b: 100,
                tarifaPlana: true, pluriactividad: true, marginalRate: 0.30,
            }),
            pluri_30_alto: engine.calcForward(6000, 500, {
                actividad: 'empresarial', ivaVenta: 21,
                tarifaPlana: true, pluriactividad: true, marginalRate: 0.30,
            }),
        })"""
    )

    normal = res["normal_bajo"]
    pluri_bajo = res["pluri_30_bajo"]
    assert pluri_bajo["irpfTipoEfectivo"] == pytest.approx(30.0, abs=0.01)
    assert pluri_bajo["irpfMesReal"] > normal["irpfMesReal"]

    # Bajo tope (<2.000 €/año): se aplica 5% exacto de gastos difícil justificación
    rn_previo_bajo = (1200 - 100 - 89.60) * 12
    esperado_irpf_bajo = (rn_previo_bajo * 0.95) * 0.30 / 12
    assert pluri_bajo["irpfMesReal"] == pytest.approx(esperado_irpf_bajo, abs=0.01)

    # Sobre tope (>40.000 €/año de rendimiento previo): la deducción queda topada en 2.000 €/año
    pluri_alto = res["pluri_30_alto"]
    rn_previo_alto = (6000 - 500 - 89.60) * 12
    assert rn_previo_alto * 0.05 > 2000.0
    esperado_irpf_alto = (rn_previo_alto - 2000.0) * 0.30 / 12
    assert pluri_alto["irpfMesReal"] == pytest.approx(esperado_irpf_alto, abs=0.01)


def test_punto_equilibrio_planificador_en_las_12_actividades(actividades: list[dict]) -> None:
    actividades_json = json.dumps(actividades, ensure_ascii=False)
    res = _run_app_js_harness(
        f"""(() => {{
            const acts = {actividades_json};
            return acts.map((act) => {{
                const cfgY1 = {{
                    actividad: act.regimen,
                    ivaVenta: act.iva_venta,
                    tarifaPlana: true,
                    societario: false,
                    nuevoProf: true,
                    pluriactividad: act.es_pluriactividad,
                    marginalRate: act.es_pluriactividad ? 0.30 : 0,
                }};
                const cfgY2 = {{ ...cfgY1, tarifaPlana: false }};
                const eq = engine.solveForTargetNet(0, act.gastos_tipicos, cfgY1);
                const targetY1 = engine.solveForTargetNet(1800, act.gastos_tipicos, cfgY1);
                const targetY2 = engine.solveForTargetNet(1800, act.gastos_tipicos, cfgY2);
                return {{
                    id: act.id,
                    eqFact: eq.factBaseMes,
                    eqNet: eq.netoRealMes,
                    y1Fact: targetY1.factBaseMes,
                    y1Net: targetY1.netoRealMes,
                    y2Fact: targetY2.factBaseMes,
                    y2Net: targetY2.netoRealMes,
                }};
            }});
        }})()"""
    )

    assert len(res) == 12
    for row in res:
        assert row["eqFact"] > 0, f"{row['id']}: punto de equilibrio debe ser > 0"
        assert row["eqNet"] == pytest.approx(0.0, abs=0.05), (
            f"{row['id']}: neto en punto de equilibrio debe ser ~0 €, dio {row['eqNet']}"
        )
        assert row["y1Net"] == pytest.approx(1800.0, abs=0.05), (
            f"{row['id']}: neto objetivo Año 1 debe converger a 1.800 €, dio {row['y1Net']}"
        )
        assert row["y2Net"] == pytest.approx(1800.0, abs=0.05), (
            f"{row['id']}: neto objetivo Año 2 debe converger a 1.800 €, dio {row['y2Net']}"
        )
        assert row["y1Fact"] > row["eqFact"], f"{row['id']}: meta Año 1 debe superar equilibrio"
        assert row["y2Fact"] > row["y1Fact"], (
            f"{row['id']}: meta Año 2 sin Tarifa Plana debe superar meta Año 1"
        )


def test_comparador_asalariado_y_casos_limite() -> None:
    res = _run_app_js_harness(
        """({
            fact_cero: engine.calcForward(0, 300, {
                actividad: 'empresarial', ivaVenta: 21, tarifaPlana: false, societario: false,
            }),
            gastos_mayores: engine.calcForward(400, 1200, {
                actividad: 'profesional', ivaVenta: 21, pctB2b: 100, tarifaPlana: false,
            }),
            ingresos_altos: engine.calcForward(15000, 1000, {
                actividad: 'profesional', ivaVenta: 21, pctB2b: 100, tarifaPlana: false,
            }),
            sal_gross_1925: engine.solveSalariedGross(1925),
            sal_net_check: engine.salariedNetAnnual2027(engine.solveSalariedGross(1925)) / 12,
            sal_zero: engine.salariedNetAnnual2027(0),
        })"""
    )

    # Facturación 0 y gastos > facturación: sin NaN, IRPF 0, Mod. 130 0, tramo R1
    for key in ("fact_cero", "gastos_mayores"):
        case = res[key]
        assert case["tramo"]["id"] == "R1"
        assert case["irpfMesReal"] == 0
        assert case["mod130Trim"] == 0
        assert case["huchaFiscalMes"] >= 0
        assert case["netoRealMes"] < 0  # Se paga cuota RETA sin beneficio

    # Ingresos muy altos -> tope G12 (~609,28 €) y tipo efectivo IRPF razonable (<47%)
    alto = res["ingresos_altos"]
    assert alto["tramo"]["id"] == "G12"
    assert alto["cuotaReta"] == pytest.approx(609.28, abs=0.01)
    assert 20.0 < alto["irpfTipoEfectivo"] < 47.0
    assert alto["netoRealMes"] > 0

    # Equivalencia asalariado 2027
    assert 28000 <= res["sal_gross_1925"] <= 33000
    assert res["sal_net_check"] == pytest.approx(1925.0, abs=1.0)
    assert res["sal_zero"] == 0

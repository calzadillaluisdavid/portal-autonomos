# AutónomosHoy (`autonomos.utilhoy.com.es`)

Suite estática de calculadoras fiscales y de rentabilidad para autónomos en España (actualizada a RETA 2027 al 31,60% con MEI 1%, 4 regímenes de actividad, hucha fiscal trimestral y comparador autónomo vs. asalariado).

## Desarrollo local
```bash
pip install -r requirements.txt
python build.py
python -m http.server 8003 --directory dist

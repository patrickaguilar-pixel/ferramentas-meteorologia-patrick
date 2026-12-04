#!/usr/bin/env python3
"""Reservatórios (EM TESTE): chuva prevista de outros modelos, no MESMO formato do reservatorios/gfs/<ciclo>/gfs.json,
para a página poder trocar a fonte (GFS, ECMWF, AIFS, MONAN, WRF) sem mudar o resto.

  ecmwf    ECMWF IFS 0,25° (dados abertos)        até 360 h  -> 24 h, 3 dias, 5 dias, Week 1, Week 2
  ecmwf01  ECMWF IFS 0,1° (~9 km, dados abertos)  até 360 h  -> idem
  aifs     ECMWF AIFS 0,25° (IA, dados abertos)   até 360 h  -> idem
  monan    MONAN 10 km (CPTEC/INPE)               até 264 h  -> até a Week 1 (sem Week 2)
  wrf      WRF 7 km (CPTEC/INPE)                  até 168 h  -> até a Week 1 (sem Week 2)

Períodos (iguais aos do GFS dos Reservatórios, contados desde a rodada 00Z):
  24h = 0–24 h · day3 = 0–72 h · day5 = 0–120 h · week1 = 0–168 h · week2 = 168–336 h
Todos os modelos trazem a chuva acumulada desde 0 h: cada período é a diferença entre dois acumulados
(só 5 a 6 horários por modelo, baixados por byte-range).

A leitura de cada fonte (índices, byte-range, conferências do GRIB e do NetCDF/HDF5 do MONAN) é a MESMA do
Curto Prazo (scripts/baixar_curto_prazo.py, importado daqui); só o recorte (o dos Reservatórios) e os horários mudam.

Saída: reservatorios/modelos/<modelo>.json  (versao 1, como o gfs.json; grade com as listas lat/lon;
       valores em mm inteiros para o arquivo ficar pequeno; classes começam em 10 mm)
       reservatorios/modelos/status.json   (resultado da última tentativa de cada modelo)

Uso: python3 -I scripts/baixar_reservatorios_modelos.py reservatorios/modelos
     REPROCESSAR=1 refaz a rodada mais recente; MODELOS=ecmwf,monan roda só esses.
"""
import importlib.util
import json
import os
import sys
import tempfile
import time
from datetime import datetime, timedelta, timezone

AQUI = os.path.dirname(os.path.abspath(__file__))
_spec = importlib.util.spec_from_file_location("baixar_curto_prazo", os.path.join(AQUI, "baixar_curto_prazo.py"))
cp = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(cp)

# recorte dos Reservatórios (o mesmo do GFS: lon -52,5 a -38,5; lat -13 a -24,5)
cp.CAIXA = {"oeste": -52.5, "leste": -38.5, "norte": -13.0, "sul": -24.5}

PRODUTOS = {"24h": (0, 24), "day3": (0, 72), "day5": (0, 120), "week1": (0, 168), "week2": (168, 336)}
LIMITE_MM = {"24h": 600, "day3": 1200, "day5": 1600, "week1": 2000, "week2": 2000}
TOL_MM = 0.5


def obter_aifs(run, h, tmp):
    dados, linha = cp.ecmwf_baixar(run, h, "0p25", "aifs-single")
    return cp._grib(dados, h, tmp, linha)


MODELOS = {
    "ecmwf": {"nome": "ECMWF IFS 0,25°", "atraso": 8.5, "obter": cp.obter_ecmwf("0p25"), "fim": 336,
              "fonte": "ECMWF IFS 0,25° — dados abertos (data.ecmwf.int, CC BY 4.0), tp por byte-range"},
    "ecmwf01": {"nome": "ECMWF IFS 0,1°", "atraso": 10.5, "obter": cp.obter_ecmwf("0p1"), "fim": 336,
                "fonte": "ECMWF IFS 0,1° (~9 km) — dados abertos (data.ecmwf.int, CC BY 4.0), tp por byte-range"},
    "aifs": {"nome": "ECMWF AIFS 0,25° (IA)", "atraso": 8.0, "obter": obter_aifs, "fim": 336,
             "fonte": "ECMWF AIFS Single 0,25° (modelo de IA) — dados abertos (data.ecmwf.int, CC BY 4.0), tp por byte-range"},
    "monan": {"nome": "MONAN 10 km", "atraso": 9.0, "obter": cp.obter_monan, "fim": 168,
              "fonte": "CPTEC/INPE MONAN 10 km (pós-processado em 0,1°) — dataserver, rainc + rainnc por byte-range"},
    "wrf": {"nome": "WRF 7 km", "atraso": 4.0, "obter": cp.obter_wrf, "fim": 168,
            "fonte": "CPTEC/INPE WRF 7 km (ams_07km) — dataserver, APCP por byte-range"},
}


def log(*a):
    print(*a, flush=True)


def processar(modelo, data, destino):
    spec = MODELOS[modelo]
    run = datetime(data.year, data.month, data.day, 0, tzinfo=timezone.utc)
    prods = {k: v for k, v in PRODUTOS.items() if v[1] <= spec["fim"]}
    horas = sorted({h for a, b in prods.values() for h in (a, b) if h > 0})
    acum, arquivos, grade = {}, [], None
    with tempfile.TemporaryDirectory() as tmp:
        for h in sorted(horas, reverse=True):          # o último horário primeiro: se não saiu, nem continua
            g, m, reg, _ = spec["obter"](run, h, tmp)
            arquivos.append(reg)
            if grade is None:
                grade = g
            elif g != grade:
                raise ValueError(f"grade diferente em f{h:03d}")
            acum[h] = m
            time.sleep(cp.PAUSA_S)
    for a, b in zip(horas, horas[1:]):                  # acumulado desde 0 h não diminui
        pior = max(x - y for la, lb in zip(acum[a], acum[b]) for x, y in zip(la, lb))
        if pior > TOL_MM:
            raise ValueError(f"acumulado f{a:03d} maior que f{b:03d} em {pior:.1f} mm: dado inconsistente")
    zeros = [[0.0] * grade["nlon"] for _ in range(grade["nlat"])]
    produtos = {}
    for k, (a, b) in prods.items():
        ini = acum[a] if a else zeros
        mm = [[int(round(max(0.0, y - x))) for x, y in zip(la, lb)] for la, lb in zip(ini, acum[b])]
        mx = max(max(l) for l in mm)
        if mx > LIMITE_MM[k]:
            raise ValueError(f"{k}: máximo {mx} mm acima do limite físico")
        produtos[k] = {"de_h": a, "ate_h": b, "max_mm": mx, "mm": mm}
    lat = [round(grade["lat0"] - i * grade["dlat"], 4) for i in range(grade["nlat"])]
    lon = [round(grade["lon0"] + i * grade["dlon"], 4) for i in range(grade["nlon"])]
    saida = {
        "versao": 1, "teste": True, "modelo": spec["nome"], "chave": modelo, "fonte": spec["fonte"],
        "ciclo": "00", "data_ciclo": f"{data:%Y-%m-%d}", "rodada_utc": run.strftime("%Y-%m-%dT%H:%MZ"),
        "baixado_em": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "unidade": "mm (inteiros)",
        "grade": {"resolucao_graus": grade["dlat"], "lat": lat, "lon": lon},
        "produtos": produtos, "sem": [k for k in PRODUTOS if k not in prods],
        "arquivos": sorted(arquivos, key=lambda x: x["h"]),
    }
    os.makedirs(destino, exist_ok=True)
    final = os.path.join(destino, f"{modelo}.json")
    with open(final + ".tmp", "w", encoding="utf-8") as f:
        json.dump(saida, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(final + ".tmp", final)
    log(f"  gravado {final} ({os.path.getsize(final) / 1024:.0f} KB); grade {len(lat)}x{len(lon)}; máximos: "
        + ", ".join(f"{k} {v['max_mm']} mm" for k, v in produtos.items()))


def data_atual(destino, modelo):
    try:
        with open(os.path.join(destino, f"{modelo}.json"), encoding="utf-8") as f:
            return json.load(f).get("data_ciclo")
    except (OSError, ValueError):
        return None


def main():
    destino = sys.argv[1] if len(sys.argv) > 1 else "reservatorios/modelos"
    reprocessar = os.environ.get("REPROCESSAR") == "1"
    escolha = [m.strip() for m in os.environ.get("MODELOS", "").split(",") if m.strip()] or list(MODELOS)
    for m in escolha:
        if m not in MODELOS:
            raise SystemExit(f"modelo desconhecido: {m}")
    try:
        with open(os.path.join(destino, "status.json"), encoding="utf-8") as f:
            anterior = json.load(f)
    except (OSError, ValueError):
        anterior = {}
    agora = datetime.now(timezone.utc)
    status, erros = {}, 0
    for modelo in MODELOS:
        if modelo not in escolha:
            if modelo in anterior:
                status[modelo] = anterior[modelo]
            continue
        log(f"{MODELOS[modelo]['nome']}:")
        hoje = agora.date()
        for data in (hoje, hoje - timedelta(days=1)):
            run = datetime(data.year, data.month, data.day, tzinfo=timezone.utc)
            if agora < run + timedelta(hours=MODELOS[modelo]["atraso"]):
                continue
            atual = data_atual(destino, modelo)
            if atual and atual >= f"{data:%Y-%m-%d}" and not reprocessar:
                log(f"  rodada {data} 00Z já está gravada")
                status[modelo] = anterior.get(modelo) or {"resultado": "ok", "rodada": f"{data:%Y-%m-%d}"}
                break
            try:
                processar(modelo, data, destino)
                status[modelo] = {"resultado": "ok", "rodada": f"{data:%Y-%m-%d}",
                                  "em": agora.strftime("%Y-%m-%dT%H:%MZ")}
                break
            except cp.Indisponivel as e:
                log(f"  rodada {data} ainda não publicada: {e}")
                status[modelo] = {"resultado": "aguardando publicação", "rodada": f"{data:%Y-%m-%d}",
                                  "em": agora.strftime("%Y-%m-%dT%H:%MZ")}
                if atual and atual >= f"{data - timedelta(days=1):%Y-%m-%d}":
                    break
            except Exception as e:      # um modelo com problema não derruba os outros
                erros += 1
                log(f"  ERRO: {e}")
                status[modelo] = {"resultado": "erro", "detalhe": str(e)[:300], "rodada": f"{data:%Y-%m-%d}",
                                  "em": agora.strftime("%Y-%m-%dT%H:%MZ")}
                break
    os.makedirs(destino, exist_ok=True)
    novo = json.dumps(status, ensure_ascii=False, indent=1, sort_keys=True)
    caminho = os.path.join(destino, "status.json")
    velho = open(caminho, encoding="utf-8").read() if os.path.exists(caminho) else ""
    if novo != velho:
        with open(caminho, "w", encoding="utf-8") as f:
            f.write(novo)
    return 1 if erros else 0


if __name__ == "__main__":
    sys.exit(main())

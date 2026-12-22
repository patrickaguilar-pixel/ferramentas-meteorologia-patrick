#!/usr/bin/env python3
"""Diagnóstico (só leitura) das fontes de TEMPERATURA a 2 m para a aba Altas temperaturas (22/12/2026).
Imprime no log: variáveis de temperatura no .inv do WRF 7 km (CPTEC), frequência dos arquivos,
chaves GRIB da T2/TMAX; e o acesso ao GFS 0,25° na AWS (índice .idx com TMP/TMAX a 2 m) e no NOMADS.
"""
import sys
from datetime import datetime, timedelta, timezone
sys.path.insert(0, "scripts/teste")
from diagnostico_curto_prazo import req, titulo, grib_info

WRF = "https://dataserver.cptec.inpe.br/dataserver_modelos/wrf/ams_07km/brutos"


def wrf(run):
    titulo(f"WRF 7 km {run:%Y-%m-%d %H}Z: temperatura")
    for h in (0, 1, 2, 3, 4, 5, 6, 12, 23, 24, 27, 48, 72, 96, 120, 144, 156, 168, 169):
        nome = f"WRF_cpt_07KM_{run:%Y%m%d%H}_{run + timedelta(hours=h):%Y%m%d%H}"
        url = f"{WRF}/{run:%Y/%m/%d/%H}/{nome}"
        try:
            st, hd, txt = req(url + ".inv", limite=2 * 1024 * 1024)
            ls = txt.decode("latin-1").splitlines()
            t = [l for l in ls if any(k in l.upper() for k in (":TMP:2 M", "TMAX", "MAXT", "T2", "TMIN", "MINT", ":TMP:SURFACE"))]
            print(f"f{h:03d}: {len(ls)} linhas; temperatura: {t[:8]}")
            if h in (3, 24) and t:
                alvo = [i for i, l in enumerate(ls) if ":TMP:2 m above ground:" in l] + [i for i, l in enumerate(ls) if "TMAX" in l.upper() or "MAXT" in l.upper()]
                for i in alvo[:3]:
                    a, b = int(ls[i].split(":")[1]), int(ls[i + 1].split(":")[1]) - 1
                    st, hd, dados = req(url + ".grib2", (a, b))
                    print(f"  trecho {ls[i][:90]} -> HTTP {st}, {len(dados)} bytes")
                    grib_info(dados)
        except Exception as e:
            print(f"f{h:03d}: {e}")


def gfs(run):
    titulo(f"GFS 0,25° {run:%Y-%m-%d %H}Z (AWS e NOMADS)")
    for base in ("https://noaa-gfs-bdp-pds.s3.amazonaws.com", "https://nomads.ncep.noaa.gov/pub/data/nccf/com/gfs/prod"):
        for f in (3, 6, 240, 384):
            u = f"{base}/gfs.{run:%Y%m%d}/{run:%H}/atmos/gfs.t{run:%H}z.pgrb2.0p25.f{f:03d}"
            try:
                st, hd, txt = req(u + ".idx", limite=2 * 1024 * 1024)
                ls = txt.decode().splitlines()
                t = [l for l in ls if ":TMP:2 m above ground:" in l or ":TMAX:2 m above ground:" in l]
                print(f"{base.split('/')[2]} f{f:03d}: {t}")
                if f == 6 and "amazonaws" in base:
                    for l in t:
                        i = ls.index(l); a, b = int(l.split(":")[1]), int(ls[i + 1].split(":")[1]) - 1
                        st, hd, dados = req(u, (a, b)); print(f"  {l[:60]} HTTP {st} {len(dados)} B"); grib_info(dados)
            except Exception as e:
                print(f"{base.split('/')[2]} f{f:03d}: {e}")


def ecmwf(run):
    import json
    for res, suf in (("0p25", "-oper-fc"), ("0p1", "-oper-fc-sfc")):
        titulo(f"ECMWF IFS {res} {run:%Y-%m-%d %H}Z: temperatura a 2 m")
        for h in (0, 3, 6, 9, 141, 144, 147, 150, 156, 354, 360):
            base = f"https://data.ecmwf.int/forecasts/{run:%Y%m%d}/{run:%H}z/ifs/{res}/oper/{run:%Y%m%d%H}0000-{h}h{suf}"
            try:
                st, hd, txt = req(base + ".index", limite=4 * 1024 * 1024)
                regs = [json.loads(l) for l in txt.decode().splitlines() if l.strip()]
                t = [(r.get("param"), r.get("levtype"), r.get("step"), r.get("_length")) for r in regs if "2t" in str(r.get("param"))]
                print(f"f{h:03d}: {t}")
                if h in (6, 150) and res == "0p25":
                    for r in regs:
                        if str(r.get("param")).startswith("mx2t") or r.get("param") == "2t":
                            o, n = int(r["_offset"]), int(r["_length"])
                            st, hd, dados = req(base + ".grib2", (o, o + n - 1))
                            print(f"  {r.get('param')} HTTP {st} {len(dados)} B"); grib_info(dados)
            except Exception as e:
                print(f"f{h:03d}: {e}")


def main():
    agora = datetime.now(timezone.utc)
    d = agora.date() if agora.hour >= 10 else agora.date() - timedelta(days=1)
    import os
    for c in ((0, 12) if os.environ.get("SO_ECMWF") != "1" else ()):
        try:
            wrf(datetime(d.year, d.month, d.day, c, tzinfo=timezone.utc))
        except Exception as e:
            print("ERRO wrf", c, e)
    import os
    if os.environ.get("SO_ECMWF") == "1":
        for c in (0, 6):
            try:
                ecmwf(datetime(d.year, d.month, d.day, c, tzinfo=timezone.utc))
            except Exception as e:
                print("ERRO ecmwf", c, e)
        return
    try:
        gfs(datetime(d.year, d.month, d.day, 0, tzinfo=timezone.utc))
    except Exception as e:
        print("ERRO gfs", e)


if __name__ == "__main__":
    main()

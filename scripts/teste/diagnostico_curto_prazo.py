#!/usr/bin/env python3
"""Diagnóstico (só leitura, não grava nada no repositório) das fontes novas do Curto Prazo.

Roda no GitHub Actions (workflow diagnostico-curto-prazo.yml, só manual) e imprime no log:
  1. ECMWF IFS open data: índice (.index) do 00Z, linha da 'tp' nos passos 12…108 h,
     chaves GRIB da mensagem 'tp' (0p25 e 0,1° — testa os dois nomes de pasta), espelhos.
  2. WRF 7 km (CPTEC): se existe o f108 (4º dia).
  3. MONAN 10 km (CPTEC): tamanho, formato e estrutura (variáveis de chuva, grade, blocos)
     lendo só o cabeçalho por byte-range.
"""
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.request
from datetime import datetime, timedelta, timezone

UA = "SIMGE-IGAM ferramentas-meteorologia (diagnostico; dados publicos)"


def req(url, rng=None, metodo="GET", limite=60 * 1024 * 1024):
    h = {"User-Agent": UA}
    if rng:
        h["Range"] = f"bytes={rng[0]}-{rng[1]}"
    r = urllib.request.urlopen(urllib.request.Request(url, headers=h, method=metodo), timeout=120)
    dados = b"" if metodo == "HEAD" else r.read(limite + 1)
    return r.status, dict(r.headers), dados


def titulo(t):
    print("\n" + "=" * 8, t, "=" * 8, flush=True)


def grib_info(dados):
    with tempfile.NamedTemporaryFile(suffix=".grib2", delete=False) as f:
        f.write(dados)
        cam = f.name
    chaves = ("shortName,paramId,units,discipline,parameterCategory,parameterNumber,typeOfStatisticalProcessing,"
              "stepUnits,startStep,endStep,stepRange,gridType,Ni,Nj,iDirectionIncrementInDegrees,"
              "latitudeOfFirstGridPointInDegrees,longitudeOfFirstGridPointInDegrees,"
              "latitudeOfLastGridPointInDegrees,longitudeOfLastGridPointInDegrees,packingType,bitsPerValue")
    r = subprocess.run(["grib_ls", "-j", "-p", chaves, cam], capture_output=True, text=True)
    print(r.stdout[:3000] or r.stderr[:1000])
    t0 = time.time()
    r = subprocess.run(["grib_get_data", "-F", "%.5f", cam], capture_output=True, text=True)
    linhas = r.stdout.splitlines()
    print(f"grib_get_data: {len(linhas)} linhas em {time.time() - t0:.1f} s; exemplo: {linhas[1:3]}")
    os.unlink(cam)


def ecmwf(data):
    titulo(f"ECMWF IFS {data:%Y-%m-%d} 00Z")
    bases = {
        "data.ecmwf.int": "https://data.ecmwf.int/forecasts",
        "aws": "https://ecmwf-forecasts.s3.eu-central-1.amazonaws.com",
        "google": "https://storage.googleapis.com/ecmwf-open-data",
    }
    nomes = {"0p25": "-oper-fc", "0p1": "-oper-fc-sfc", "0p10": "-oper-fc-sfc"}
    for host, base in bases.items():
        for res, suf in nomes.items():
            pasta = f"{base}/{data:%Y%m%d}/00z/ifs/{res}/oper"
            for passo in (12, 108):
                url = f"{pasta}/{data:%Y%m%d}000000-{passo}h{suf}.index"
                try:
                    st, hd, txt = req(url, limite=5 * 1024 * 1024)
                except Exception as e:
                    print(f"[{host} {res} {passo}h] índice: {e}")
                    continue
                linhas = [json.loads(l) for l in txt.decode().splitlines() if l.strip()]
                tp = [l for l in linhas if l.get("param") == "tp"]
                print(f"[{host} {res} {passo}h] índice OK ({len(linhas)} mensagens); tp: {tp}")
                if tp and passo == 108 and host in ("data.ecmwf.int", "aws"):
                    g = url[:-len(".index")] + ".grib2"
                    o, n = tp[0]["_offset"], tp[0]["_length"]
                    t0 = time.time()
                    st, hd, dados = req(g, (o, o + n - 1))
                    print(f"  GRIB tp: HTTP {st}, Content-Range {hd.get('Content-Range')}, {len(dados)} bytes em {time.time() - t0:.1f} s")
                    grib_info(dados)


def wrf(data):
    titulo(f"WRF 7 km {data:%Y-%m-%d} 00Z: horizontes")
    run = datetime(data.year, data.month, data.day, 0, tzinfo=timezone.utc)
    for h in (84, 96, 108, 120):
        nome = f"WRF_cpt_07KM_{run:%Y%m%d%H}_{run + timedelta(hours=h):%Y%m%d%H}"
        url = f"https://dataserver.cptec.inpe.br/dataserver_modelos/wrf/ams_07km/brutos/{run:%Y/%m/%d/%H}/{nome}.inv"
        try:
            st, hd, txt = req(url, limite=2 * 1024 * 1024)
            ap = [l for l in txt.decode("latin-1").splitlines() if ":APCP:" in l]
            print(f"f{h:03d}: OK; APCP: {ap[:3]}")
        except Exception as e:
            print(f"f{h:03d}: {e}")


def monan(data):
    titulo(f"MONAN 10 km {data:%Y-%m-%d} 00Z")
    run = datetime(data.year, data.month, data.day, 0, tzinfo=timezone.utc)
    nome = f"MONAN_DIAG_G_POS_GFS_{run:%Y%m%d%H}_{run + timedelta(hours=12):%Y%m%d%H}.00.00.x5898242L55.nc"
    url = f"https://dataserver.cptec.inpe.br/dataserver_modelos/monan/10km/brutos/{run:%Y/%m/%d/%H}/{nome}"
    try:
        st, hd, _ = req(url, metodo="HEAD")
        print(f"HEAD: {st}; tamanho {hd.get('Content-Length')}; Accept-Ranges {hd.get('Accept-Ranges')}")
        st, hd, ini = req(url, (0, 15))
        print(f"início do arquivo: {ini!r} (HTTP {st}, {hd.get('Content-Range')})")
    except Exception as e:
        print("MONAN:", e)
        return
    try:
        import fsspec
        import h5py
        import numpy as np
    except ImportError as e:
        print("sem h5py/fsspec:", e)
        return
    t0 = time.time()
    fs = fsspec.filesystem("http", headers={"User-Agent": UA})
    with fs.open(url, "rb", block_size=4 * 1024 * 1024, cache_type="blockcache") as f, h5py.File(f, "r") as h:
        print(f"aberto em {time.time() - t0:.1f} s; atributos globais: {dict(list(h.attrs.items())[:8])}")
        for k in h.keys():
            d = h[k]
            if hasattr(d, "shape") and (len(d.shape) <= 3 or k in ("rainc", "rainnc", "precip")):
                print(f"  {k}: shape {d.shape}, dtype {d.dtype}, chunks {d.chunks}, compressão {d.compression} {d.compression_opts}, "
                      f"attrs {dict((a, (v.decode() if isinstance(v, bytes) else v)) for a, v in list(d.attrs.items())[:6] if a != 'DIMENSION_LIST')}")
        for nome_lat in ("latitude", "lat"):
            if nome_lat in h:
                la = h[nome_lat][:]
                print(f"  {nome_lat}: {la[:3]} … {la[-3:]} ({la.size})")
        for nome_lon in ("longitude", "lon"):
            if nome_lon in h:
                lo = h[nome_lon][:]
                print(f"  {nome_lon}: {lo[:3]} … {lo[-3:]} ({lo.size})")
        for v in ("rainc", "rainnc", "precip"):
            if v in h:
                d = h[v]
                t1 = time.time()
                try:
                    if "latitude" in h and "longitude" in h:
                        la, lo = h["latitude"][:], h["longitude"][:]
                        lo2 = np.where(lo > 180, lo - 360, lo)
                        iy = np.where((la <= -13.5) & (la >= -23.5))[0]
                        ix = np.where((lo2 >= -52) & (lo2 <= -39))[0]
                        sl = (slice(None),) * (d.ndim - 2) + (slice(iy.min(), iy.max() + 1), slice(ix.min(), ix.max() + 1))
                        a = d[sl]
                        print(f"  {v} recorte MG: shape {a.shape}, min {np.nanmin(a):.2f} max {np.nanmax(a):.2f} em {time.time() - t1:.1f} s")
                except Exception as e:
                    print(f"  {v}: erro no recorte: {e}")
    print(f"total MONAN {time.time() - t0:.1f} s")


def listar(url):
    import re as _re
    st, hd, t = req(url, limite=4 * 1024 * 1024)
    t = t.decode("latin-1")
    nomes = [n for n in _re.findall(r'href="([^"?/][^"]*)"', t) if not n.startswith(("http", "/", "?"))]
    linhas = []
    for n in nomes:
        m = _re.search(_re.escape(n) + r'".*?</a>\s*</td>\s*<td[^>]*>([^<]*)</td>\s*<td[^>]*>([^<]*)</td>', t, _re.S)
        linhas.append((n, (m.group(1).strip() + " " + m.group(2).strip()) if m else ""))
    return linhas


def explorar(base, prof=0):
    """Desce pela pasta mais recente (ano/mês/dia/hora) e lista o que há no fim."""
    try:
        ent = listar(base)
    except Exception as e:
        print(f"{base}: {e}")
        return None
    pastas = [n for n, _ in ent if n.endswith("/")]
    arqs = [(n, i) for n, i in ent if not n.endswith("/")]
    print(f"{base}: {len(pastas)} pastas {[p for p in pastas][-6:]}; {len(arqs)} arquivos")
    if arqs:
        for n, i in arqs[:12] + ([("…", "")] if len(arqs) > 24 else []) + arqs[-12:] if len(arqs) > 24 else arqs:
            print("   ", n, i)
        return base, [n for n, _ in arqs]
    if pastas and prof < 6:
        # a mais recente com rodada 00 se houver
        alvo = sorted(pastas)[-1]
        if prof == 3 and "00/" in pastas:
            alvo = "00/"
        return explorar(base + alvo, prof + 1)
    return None


def monan_estrutura(url):
    import fsspec, h5py, numpy as np
    t0 = time.time()
    st, hd, ini = req(url, (0, 15))
    print(f"  {url.rsplit('/', 1)[1]}: início {ini[:8]!r}, Content-Range {hd.get('Content-Range') or hd.get('content-range')}")
    fs = fsspec.filesystem("http", headers={"User-Agent": UA})
    with fs.open(url, "rb", block_size=2 * 1024 * 1024, cache_type="blockcache") as f, h5py.File(f, "r") as h:
        for k in h.keys():
            d = h[k]
            if not hasattr(d, "shape"):
                continue
            if len(d.shape) <= 1 or k in ("rainc", "rainnc", "precip", "prec", "rain", "APCP", "tp", "t2m"):
                un = d.attrs.get("units", b"")
                un = un.decode() if isinstance(un, bytes) else un
                print(f"    {k}: shape {d.shape} dtype {d.dtype} chunks {d.chunks} compressão {d.compression} units {un!r}")
        for nl in ("latitude", "lat"):
            if nl in h:
                la = h[nl][:]; print(f"    {nl}: {la[:2]} … {la[-2:]} ({la.size})")
        for nl in ("longitude", "lon"):
            if nl in h:
                lo = h[nl][:]; print(f"    {nl}: {lo[:2]} … {lo[-2:]} ({lo.size})")
        print("    variáveis:", [k for k in h.keys()][:60])
    print(f"  ({time.time() - t0:.1f} s)")


def monan_outras():
    titulo("MONAN: outras resoluções")
    for res in ("03km", "05km"):
        r = explorar(f"https://dataserver.cptec.inpe.br/dataserver_modelos/monan/{res}/")
        if not r:
            continue
        pasta, arqs = r
        ncs = [a for a in arqs if a.endswith(".nc")]
        alvo = [a for a in ncs if "_" in a]
        if alvo:
            # o arquivo de ~12 h (se houver) e o primeiro
            esc = sorted(alvo)[min(4, len(alvo) - 1)]
            try:
                monan_estrutura(pasta + esc)
            except Exception as e:
                print("  estrutura:", e)
        else:
            for a in arqs[:3]:
                print("  (não .nc)", a)


def horizontes():
    titulo("Horizontes para os Reservatórios (até 336 h)")
    agora = datetime.now(timezone.utc)
    d = agora.date() if agora.hour >= 11 else agora.date() - timedelta(days=1)
    for modelo, res, suf in (("ifs", "0p25", "-oper-fc"), ("ifs", "0p1", "-oper-fc-sfc"), ("aifs-single", "0p25", "-oper-fc"),
                             ("aifs-single", "0p25", "-oper-fc-sfc")):
        for h in (168, 240, 336, 360):
            url = f"https://data.ecmwf.int/forecasts/{d:%Y%m%d}/00z/{modelo}/{res}/oper/{d:%Y%m%d}000000-{h}h{suf}.index"
            try:
                st, hd, t = req(url, limite=4 * 1024 * 1024)
                regs = [json.loads(l) for l in t.decode().splitlines() if l.strip()]
                tp = [r for r in regs if r.get("param") in ("tp", "tprate", "cp", "lsp")]
                print(f"{modelo} {res}{suf} {h}h: OK ({len(regs)} msgs) precip: {tp}")
                if tp and h == 336 and modelo == "aifs-single":
                    g = url[:-len(".index")] + ".grib2"
                    o, n = tp[0]["_offset"], tp[0]["_length"]
                    st, hd, dados = req(g, (o, o + n - 1))
                    grib_info(dados)
            except Exception as e:
                print(f"{modelo} {res}{suf} {h}h: {e}")
    run = datetime(d.year, d.month, d.day, tzinfo=timezone.utc)
    for h in (132, 144, 168):
        nome = f"WRF_cpt_07KM_{run:%Y%m%d%H}_{run + timedelta(hours=h):%Y%m%d%H}"
        url = f"https://dataserver.cptec.inpe.br/dataserver_modelos/wrf/ams_07km/brutos/{run:%Y/%m/%d/%H}/{nome}.inv"
        try:
            req(url, limite=2 * 1024 * 1024); print(f"WRF f{h:03d}: OK")
        except Exception as e:
            print(f"WRF f{h:03d}: {e}")
    for h in (240, 264, 288):
        nome = f"MONAN_DIAG_G_POS_GFS_{run:%Y%m%d%H}_{run + timedelta(hours=h):%Y%m%d%H}.00.00.x5898242L55.nc"
        url = f"https://dataserver.cptec.inpe.br/dataserver_modelos/monan/10km/brutos/{run:%Y/%m/%d/%H}/{nome}"
        try:
            st, hd, _ = req(url, (0, 15)); print(f"MONAN f{h:03d}: HTTP {st}")
        except Exception as e:
            print(f"MONAN f{h:03d}: {e}")


def main():
    if os.environ.get("SO_HORIZONTES") == "1":
        horizontes()
        return 0
    if os.environ.get("SO_MONAN_OUTRAS") == "1":
        monan_outras()
        return 0
    agora = datetime.now(timezone.utc)
    d = agora.date() if agora.hour >= 9 else agora.date() - timedelta(days=1)
    for f in (ecmwf, wrf, monan):
        try:
            f(d)
        except Exception as e:
            print(f"ERRO em {f.__name__}: {e}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

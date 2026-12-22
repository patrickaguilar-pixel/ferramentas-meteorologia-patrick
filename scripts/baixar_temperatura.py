#!/usr/bin/env python3
"""Coletor da TEMPERATURA MÁXIMA diária prevista (GFS 0,25° e WRF 7 km) para a aba "Altas temperaturas"
da ferramenta Umidade Mínima (22/12/2026). Segue o kit da equipe (Kit_Altas_Temperaturas_SIMGE):

Dia local = UTC-3: abre às 03Z e fecha às 03Z do dia seguinte. Só entram dias locais COMPLETOS.

GFS 0,25° (NOAA/NCEP, bucket público noaa-gfs-bdp-pds na AWS), rodadas 00, 06, 12 e 18Z:
  - só as mensagens "TMP:2 m above ground" e "TMAX:2 m above ground" de cada passo de 3 h, por byte-range
    a partir do índice .idx (como o gfs_tmax.py do kit);
  - Tmax do dia = máximo entre as amostras TMP de 3 h dentro do dia (a do instante final não entra) e os
    TMAX cujo intervalo cabe inteiro no dia; a cobertura em horas desses intervalos fica registrada;
  - recorte lat -24 a -13, lon -52 a -38 (45 x 57), o mesmo do kit;
  - a rodada só é usada quando o f384 já está publicado (rodada completa).
WRF 7 km (CPTEC/INPE, ams_07km), só a rodada 00Z (a única publicada):
  - o arquivo é horário e não traz TMAX: Tmax do dia = máximo das 24 amostras horárias de T2 (TMP a 2 m)
    das 03Z às 02Z, sem lacunas (como o tmax_por_amostras do kit); dia com alguma hora faltando não entra;
  - mesmo recorte e grade da UR da Umidade Mínima (143 x 186, 0,07°).

Cuidados (os mesmos dos outros coletores):
  - cada trecho tem de ser um GRIB2 completo ("GRIB" ... "7777"), com resposta 206 e o tamanho pedido;
  - ecCodes confere parâmetro (0/0/0 instantâneo ou 0/0/4 máximo), 2 m acima do solo, rodada (data e hora),
    horizonte exato e, no TMAX, o início do intervalo; unidade K;
  - grade regular igual à das normais (normais_tmax_gfs.json / normais_tmax_wrf.json);
  - valores finitos entre -60 e 65 °C; campo constante é recusado;
  - grava em arquivo temporário e troca de uma vez; o índice só muda quando há rodada nova ou o estado muda.

Saída em umidade-minima/dados/temperatura/:
  indice.json                  rodadas disponíveis de cada modelo (as mais novas primeiro) e o estado
  gfs_AAAAMMDDHH.json          Tmax diária (milésimos de °C, uint16 em base64, ver CODIFICACAO)
  wrf_AAAAMMDDHH.json          idem
A normal climatológica e o desvio são calculados na página (normais do INMET por IDW, pré-calculadas
na grade de cada modelo por scripts/gerar_normais_tmax.py, um arquivo por modelo e mês).

Uso: python3 -I scripts/baixar_temperatura.py umidade-minima/dados/temperatura
     REPROCESSAR=1 refaz a rodada mais recente de cada modelo.
"""
import base64
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import numpy as np

UA = "SIMGE-IGAM ferramentas-meteorologia (GitHub Actions; dados publicos GFS/NOAA e WRF/CPTEC)"
GFS_BASE = "https://noaa-gfs-bdp-pds.s3.amazonaws.com"
WRF_BASE = "https://dataserver.cptec.inpe.br/dataserver_modelos/wrf/ams_07km/brutos"
GFS_HMAX = 384
GFS_ATRASO_H = 3.5          # antes disso nem tenta (a rodada sai aos poucos)
WRF_ATRASO_H = 7.0          # o WRF sai aos poucos; só usa a rodada depois disso
MANTER = {"gfs": 4, "wrf": 3}          # rodadas guardadas de cada modelo
NOVAS_POR_EXECUCAO = {"gfs": 2, "wrf": 1}
PRAZO_S = 35 * 60           # não começa rodada nova depois disso (o workflow tem 50 min)
T_MIN, T_MAX = -60.0, 65.0
CAIXA_WRF = {"oeste": -52.0, "leste": -39.0, "norte": -13.5, "sul": -23.5}   # igual à Umidade Mínima
CAIXA_GFS = {"oeste": -52.0, "leste": -38.0, "norte": -13.0, "sul": -24.0}   # igual ao kit
GRIB_MAX = 8 * 1024 * 1024
IDX_MAX = 2 * 1024 * 1024
INICIO = time.time()


class Indisponivel(Exception):
    """A rodada (ou parte dela) ainda não está publicada."""


def log(*a):
    print(*a, flush=True)


def abrir(url, rng=None, metodo="GET"):
    h = {"User-Agent": UA}
    if rng:
        h["Range"] = f"bytes={rng[0]}-{rng[1]}"
    return urllib.request.urlopen(urllib.request.Request(url, headers=h, method=metodo), timeout=90)


def pegar(url, rng=None, limite=GRIB_MAX):
    """GET com 3 tentativas; 404 vira Indisponivel."""
    for i in range(3):
        try:
            with abrir(url, rng) as r:
                dados = r.read(limite + 1)
                if len(dados) > limite:
                    raise ValueError(f"resposta maior que o limite: {url}")
                return r.status, dados
        except urllib.error.HTTPError as e:
            if e.code == 404:
                raise Indisponivel(f"não publicado: {url.rsplit('/', 1)[-1]}")
            if i == 2:
                raise
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError):
            if i == 2:
                raise
        time.sleep(2 ** (i + 1))


def existe(url):
    try:
        pegar(url, limite=IDX_MAX)
        return True
    except Indisponivel:
        return False


def trecho(url, inicio, fim):
    st, b = pegar(url, (inicio, fim))
    if st != 206 or len(b) != fim - inicio + 1 or b[:4] != b"GRIB" or b[-4:] != b"7777":
        raise ValueError(f"trecho GRIB inválido (HTTP {st}, {len(b)} bytes): {url.rsplit('/', 1)[-1]}")
    return b


def executar(args, timeout=300):
    r = subprocess.run(args, capture_output=True, text=True, timeout=timeout)
    if r.returncode != 0:
        raise RuntimeError(f"{args[0]} falhou: {r.stderr.strip()[:300]}")
    return r.stdout


# ---------------------------------------------------------------- leitura do GRIB
CHAVES = ("count,discipline,parameterCategory,parameterNumber,typeOfStatisticalProcessing,typeOfLevel,level,"
          "stepUnits,startStep,endStep,dataDate,dataTime,gridType,Ni,Nj")


def ler_mensagens(caminho, run, f, caixa, grade_ref):
    """Devolve {'TMP': matriz, 'TMAX': (inicio, matriz)} do arquivo (1 ou 2 mensagens), recortado e conferido."""
    info = json.loads(executar(["grib_ls", "-j", "-p", CHAVES, caminho]))
    msgs = info.get("messages", []) if isinstance(info, dict) else info
    out = {}
    for m in msgs:
        if isinstance(m, list):
            m = {d["key"]: d["value"] for d in m}
        par = (str(m.get("discipline")), str(m.get("parameterCategory")), str(m.get("parameterNumber")))
        if str(m.get("typeOfLevel")) != "heightAboveGround" or str(m.get("level")) != "2":
            raise ValueError(f"f{f:03d}: mensagem fora de 2 m ({m.get('typeOfLevel')} {m.get('level')})")
        if str(m.get("stepUnits", "h")) not in ("h", "1"):
            raise ValueError(f"f{f:03d}: unidade de tempo inesperada ({m.get('stepUnits')})")
        if str(m.get("dataDate")) != f"{run:%Y%m%d}" or int(m.get("dataTime", -1)) != run.hour * 100:
            raise ValueError(f"f{f:03d}: rodada errada no GRIB ({m.get('dataDate')} {m.get('dataTime')})")
        if int(m.get("endStep", -1)) != f:
            raise ValueError(f"f{f:03d}: horizonte errado no GRIB ({m.get('endStep')})")
        if m.get("gridType") != "regular_ll":
            raise ValueError(f"f{f:03d}: grade '{m.get('gridType')}' não suportada")
        if par == ("0", "0", "0"):
            chave = "TMP"
        elif par == ("0", "0", "4") and str(m.get("typeOfStatisticalProcessing")) == "2":
            chave = "TMAX"
        else:
            raise ValueError(f"f{f:03d}: parâmetro inesperado {par}")
        txt = executar(["grib_get_data", "-w", f"count={m['count']}", "-F", "%.4f", caminho])
        z = recortar(txt, int(m["Ni"]) * int(m["Nj"]), caixa, grade_ref, f)
        out[chave] = (int(m["startStep"]), z) if chave == "TMAX" else z
    return out


def recortar(txt, total, caixa, g, f):
    if txt.lstrip()[:1].isalpha():                     # cabeçalho "Latitude Longitude Value"
        txt = txt.split("\n", 1)[1] if "\n" in txt else ""
    a = np.fromstring(txt, sep=" ")
    if a.size % 3:
        raise ValueError(f"f{f:03d}: saída do grib_get_data inesperada")
    a = a.reshape(-1, 3)
    if len(a) != total:
        raise ValueError(f"f{f:03d}: número de pontos inesperado ({len(a)} em vez de {total})")
    la, lo, v = a[:, 0], (a[:, 1] + 180) % 360 - 180, a[:, 2]
    ok = (lo >= caixa["oeste"] - 1e-6) & (lo <= caixa["leste"] + 1e-6) & (la >= caixa["sul"] - 1e-6) & (la <= caixa["norte"] + 1e-6)
    la, lo, v = la[ok], lo[ok], v[ok]
    iy = np.rint((g["lat0"] - la) / g["dlat"]).astype(int)
    ix = np.rint((lo - g["lon0"]) / g["dlon"]).astype(int)
    if (np.abs(g["lat0"] - g["dlat"] * iy - la).max() > 0.002 or np.abs(g["lon0"] + g["dlon"] * ix - lo).max() > 0.002
            or iy.min() != 0 or ix.min() != 0 or iy.max() != g["nlat"] - 1 or ix.max() != g["nlon"] - 1 or len(v) != g["nlat"] * g["nlon"]):
        raise ValueError(f"f{f:03d}: a grade do recorte não é a das normais ({len(v)} pontos)")
    z = np.full((g["nlat"], g["nlon"]), np.nan)
    z[iy, ix] = v - 273.15
    if not np.isfinite(z).all():
        raise ValueError(f"f{f:03d}: grade com pontos faltando ou valor não numérico")
    if z.min() < T_MIN or z.max() > T_MAX:
        raise ValueError(f"f{f:03d}: temperatura fora do limite físico ({z.min():.1f} a {z.max():.1f} °C); confira a unidade")
    if z.max() - z.min() < 0.01:
        raise ValueError(f"f{f:03d}: campo constante")
    return z


VERSAO = 2
CODIFICACAO = "uint16 little-endian em base64: valor = (°C + 10) x 1000 (milésimos), 65535 = sem dado; linhas do norte para o sul"


def b64(m):
    """Milésimos de °C (a mesma precisão do GRIB): os limiares dão o mesmo resultado do kit."""
    a = np.round((np.asarray(m, float) + 10.0) * 1000)
    ok = np.isfinite(a)
    if ((a[ok] < 0) | (a[ok] > 65534)).any():
        raise ValueError("Tmax fora da faixa que o arquivo guarda (-10 a 55,5 °C)")
    return base64.b64encode(np.where(ok, a, 65535).astype("<u2").tobytes()).decode()


def gravar_json(cam, obj):
    with open(cam + ".tmp", "w", encoding="utf-8") as fh:
        json.dump(obj, fh, ensure_ascii=False, separators=(",", ":"))
    os.replace(cam + ".tmp", cam)


def dias_completos(run, hmax, passo, ultimo):
    """Datas locais (início às 03Z) cujos passos usados (h0 … h0+ultimo) cabem em 0..hmax e caem no passo do modelo."""
    d = (run - timedelta(hours=3)).date()
    out = []
    while True:
        ini = datetime(d.year, d.month, d.day, 3, tzinfo=timezone.utc)
        h0 = int((ini - run).total_seconds() // 3600)
        if h0 >= 0 and h0 % passo == 0:
            if h0 + ultimo > hmax:
                break
            out.append((d, h0))
        d += timedelta(days=1)
        if len(out) > 20 or (ini - run).days > 20:
            break
    return out


# ---------------------------------------------------------------- GFS
def gfs_url(run, f):
    return f"{GFS_BASE}/gfs.{run:%Y%m%d}/{run:%H}/atmos/gfs.t{run:%H}z.pgrb2.0p25.f{f:03d}"


def gfs_passo(run, f, grade, pasta):
    u = gfs_url(run, f)
    _, idx = pegar(u + ".idx", limite=IDX_MAX)
    ls = idx.decode("latin-1").splitlines()
    partes = []
    for j, l in enumerate(ls):
        if ":TMP:2 m above ground:" not in l and ":TMAX:2 m above ground:" not in l:
            continue
        if j + 1 == len(ls):
            raise ValueError(f"f{f:03d}: a mensagem é a última do índice")
        partes.append(trecho(u, int(l.split(":")[1]), int(ls[j + 1].split(":")[1]) - 1))
    if not partes:
        raise ValueError(f"f{f:03d}: índice sem TMP/TMAX a 2 m")
    cam = os.path.join(pasta, f"f{f:03d}.grib2")
    with open(cam, "wb") as fh:
        fh.write(b"".join(partes))
    q = ler_mensagens(cam, run, f, CAIXA_GFS, grade)
    os.unlink(cam)
    if "TMP" not in q or (f > 0 and "TMAX" not in q):
        raise ValueError(f"f{f:03d}: faltou TMP ou TMAX a 2 m")
    return f, q


def gfs_processar(run, grade):
    dias = dias_completos(run, GFS_HMAX, 3, 24)   # o TMAX que termina às 03Z do dia seguinte entra
    if not dias:
        raise ValueError("nenhum dia local completo no horizonte")
    fs = sorted({f for _, h0 in dias for f in range(h0, h0 + 25, 3)})
    log(f"GFS {run:%Y-%m-%d %H}Z: {len(dias)} dias ({dias[0][0]} a {dias[-1][0]}), {len(fs)} passos…")
    with tempfile.TemporaryDirectory() as pasta, ThreadPoolExecutor(max_workers=6) as ex:
        dados = dict(ex.map(lambda f: gfs_passo(run, f, grade, pasta), fs))
    tmax, cob = [], []
    for d, h0 in dias:   # igual ao gfs_tmax.py do kit
        h1, arr, intervalos = h0 + 24, [], []
        for f in range(h0, h1 + 1, 3):
            q = dados[f]
            if f < h1:
                arr.append(q["TMP"])
            if "TMAX" in q and h0 <= q["TMAX"][0] < f:
                arr.append(q["TMAX"][1])
                intervalos.append((q["TMAX"][0], f))
        tmax.append(np.max(arr, axis=0))
        cob.append(len({h for i, j in intervalos for h in range(i, j)}))
    return [d.isoformat() for d, _ in dias], tmax, {"cobertura_tmax_h": cob}


# ---------------------------------------------------------------- WRF
def wrf_url(run, h):
    nome = f"WRF_cpt_07KM_{run:%Y%m%d%H}_{run + timedelta(hours=h):%Y%m%d%H}"
    return f"{WRF_BASE}/{run:%Y/%m/%d/%H}/{nome}"


def wrf_passo(run, h, grade, pasta):
    u = wrf_url(run, h)
    _, inv = pegar(u + ".inv", limite=IDX_MAX)
    ls = inv.decode("latin-1").splitlines()
    alvo = f":TMP:2 m above ground:{'anl' if h == 0 else f'{h} hour fcst'}:"
    achou = [j for j, l in enumerate(ls) if alvo in l]
    if len(achou) != 1 or achou[0] + 1 >= len(ls):
        raise ValueError(f"WRF f{h:03d}: esperava 1 linha '{alvo}' no .inv (achou {len(achou)})")
    j = achou[0]
    b = trecho(u + ".grib2", int(ls[j].split(":")[1]), int(ls[j + 1].split(":")[1]) - 1)
    cam = os.path.join(pasta, f"h{h:03d}.grib2")
    with open(cam, "wb") as fh:
        fh.write(b)
    q = ler_mensagens(cam, run, h, CAIXA_WRF, grade)
    os.unlink(cam)
    if "TMP" not in q:
        raise ValueError(f"WRF f{h:03d}: sem TMP a 2 m")
    return h, q["TMP"]


def wrf_horizonte(run):
    """Último horizonte publicado (o arquivo é horário): procura de 24 em 24 h e refina."""
    if not existe(wrf_url(run, 27) + ".inv"):
        raise Indisponivel("primeiro dia local ainda não publicado")
    h = 27
    while h + 24 <= 400 and existe(wrf_url(run, h + 24) + ".inv"):
        h += 24
    while existe(wrf_url(run, h + 1) + ".inv"):
        h += 1
    return h


def wrf_processar(run, grade):
    hmax = wrf_horizonte(run)
    dias = dias_completos(run, hmax, 1, 23)        # 24 amostras: h0 … h0+23
    if not dias:
        raise Indisponivel("nenhum dia local completo publicado")
    hs = sorted({h for _, h0 in dias for h in range(h0, h0 + 24)})
    log(f"WRF {run:%Y-%m-%d %H}Z: horizonte {hmax} h, {len(dias)} dias ({dias[0][0]} a {dias[-1][0]}), {len(hs)} horas…")
    with tempfile.TemporaryDirectory() as pasta, ThreadPoolExecutor(max_workers=3) as ex:
        dados = dict(ex.map(lambda h: wrf_passo(run, h, grade, pasta), hs))
    tmax = [np.max([dados[h] for h in range(h0, h0 + 24)], axis=0) for _, h0 in dias]   # 03Z às 02Z, sem lacunas
    return [d.isoformat() for d, _ in dias], tmax, {"amostras_por_dia": 24, "horizonte_h": hmax}


# ---------------------------------------------------------------- rodadas e índice
FONTES = {
    "gfs": {"nome": "GFS", "fonte": "NOAA/NCEP GFS 0,25° (bucket público noaa-gfs-bdp-pds, AWS)",
            "metodo": "Tmax do dia local (03Z às 03Z) = máximo das amostras TMP 2 m de 3 h e dos TMAX 2 m com intervalo inteiro no dia (kit SIMGE)",
            "ciclos": (0, 6, 12, 18), "processar": gfs_processar},
    "wrf": {"nome": "WRF", "fonte": "CPTEC/INPE WRF 7 km (ams_07km), dataserver",
            "metodo": "Tmax do dia local (03Z às 02Z) = máximo das 24 amostras horárias de T2 (TMP 2 m), sem lacunas (kit SIMGE)",
            "ciclos": (0,), "processar": wrf_processar},
}


def rodada_publicada(modelo, run):
    if modelo == "gfs":
        return existe(gfs_url(run, GFS_HMAX) + ".idx")
    return True   # o WRF é conferido arquivo a arquivo


def ler_json(cam):
    try:
        with open(cam, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return None


def processar_modelo(modelo, destino, indice, agora, reprocessar):
    F = FONTES[modelo]
    normais = ler_json(os.path.join(destino, f"normais_tmax_{modelo}_01.json"))
    if not normais:
        raise RuntimeError(f"faltam as normais_tmax_{modelo}_MM.json")
    grade = normais["grade"]
    # versão 2 (milésimos de °C); arquivos antigos ou apagados são refeitos
    lista = [r for r in indice.get(modelo, []) if r.get("versao") == VERSAO and os.path.exists(os.path.join(destino, r["arquivo"]))]
    for r in indice.get(modelo, []):
        if r not in lista:
            try:
                os.unlink(os.path.join(destino, r["arquivo"]))
            except OSError:
                pass
    tem = {r["rodada_utc"] for r in lista}
    cands = []
    for k in range(0, 4 * 24, 6):
        t = agora - timedelta(hours=k)
        for c in F["ciclos"]:
            run = datetime(t.year, t.month, t.day, c, tzinfo=timezone.utc)
            atraso = GFS_ATRASO_H if modelo == "gfs" else WRF_ATRASO_H
            if run + timedelta(hours=atraso) <= agora and run not in cands:
                cands.append(run)
    cands = sorted(cands, reverse=True)[:MANTER[modelo]]
    st, novas = {"resultado": "sem rodada nova"}, 0
    for i, run in enumerate(cands):
        chave = f"{run:%Y-%m-%dT%H:%MZ}"
        if chave in tem and not (reprocessar and i == 0):
            r0 = next(r for r in lista if r["rodada_utc"] == chave)
            # WRF publicado em partes: se já há mais horas do que as usadas, refaz (só a rodada mais nova)
            if not (modelo == "wrf" and i == 0 and r0.get("horizonte_h") and existe(wrf_url(run, r0["horizonte_h"] + 1) + ".inv")):
                continue
            log(f"WRF {chave}: há horas novas depois de {r0['horizonte_h']} h; refazendo.")
        if novas >= NOVAS_POR_EXECUCAO[modelo] or time.time() - INICIO > PRAZO_S:
            log(f"{F['nome']}: {chave} fica para a próxima execução.")
            continue
        try:
            if not rodada_publicada(modelo, run):
                raise Indisponivel("rodada ainda incompleta no servidor")
            t0 = time.time()
            datas, tmax, extra = F["processar"](run, grade)
            arq = f"{modelo}_{run:%Y%m%d%H}.json"
            obj = {"versao": VERSAO, "modelo": F["nome"], "rodada_utc": chave, "fonte": F["fonte"], "metodo": F["metodo"],
                   "variavel": "Temperatura máxima diária a 2 m (°C), dia local UTC-3", "codificacao": CODIFICACAO,
                   "baixado_em": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "grade": grade, "datas": datas,
                   "tmax": [b64(m) for m in tmax],
                   "faixa": [[round(float(np.nanmin(m)), 1), round(float(np.nanmax(m)), 1)] for m in tmax]}
            obj.update(extra)
            gravar_json(os.path.join(destino, arq), obj)
            lista = [r for r in lista if r["rodada_utc"] != chave] + [dict({"rodada_utc": chave, "arquivo": arq, "datas": datas, "versao": VERSAO}, **({"horizonte_h": extra["horizonte_h"]} if "horizonte_h" in extra else {}))]
            novas += 1
            st = {"resultado": "ok", "rodada": chave}
            log(f"{F['nome']} {chave}: ok em {time.time() - t0:.0f} s ({len(datas)} dias).")
        except Indisponivel as e:
            log(f"{F['nome']} {chave}: ainda não disponível ({e}).")
            if st["resultado"] != "ok":
                st = {"resultado": "aguardando publicação", "rodada": chave, "detalhe": str(e)[:200]}
        except Exception as e:   # mantém o que já existe
            log(f"{F['nome']} {chave}: ERRO {e}")
            st = {"resultado": "erro", "rodada": chave, "detalhe": str(e)[:400]}
    lista.sort(key=lambda r: r["rodada_utc"], reverse=True)
    manter, sobra = lista[:MANTER[modelo]], lista[MANTER[modelo]:]
    for r in sobra:
        try:
            os.unlink(os.path.join(destino, r["arquivo"]))
        except OSError:
            pass
    return manter, st


def main():
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    destino = sys.argv[1]
    os.makedirs(destino, exist_ok=True)
    agora = datetime.now(timezone.utc)
    cam = os.path.join(destino, "indice.json")
    antigo = ler_json(cam) or {}
    novo = {"versao": VERSAO, "status": {}}
    erro = False
    for modelo in ("gfs", "wrf"):
        try:
            lista, st = processar_modelo(modelo, destino, antigo, agora, os.environ.get("REPROCESSAR") == "1")
        except Exception as e:
            log(f"{modelo}: ERRO GERAL {e}")
            lista, st = antigo.get(modelo, []), {"resultado": "erro", "detalhe": str(e)[:400]}
        erro = erro or st["resultado"] == "erro"
        novo[modelo] = lista
        novo["status"][modelo] = dict(st, em=agora.strftime("%Y-%m-%dT%H:%MZ"))
    sem_hora = lambda j: json.dumps({k: v for k, v in j.items() if k != "status"} | {"st": {m: {kk: vv for kk, vv in s.items() if kk != "em"} for m, s in j.get("status", {}).items()}}, sort_keys=True)
    if sem_hora(antigo) != sem_hora(novo):
        gravar_json(cam, novo)
        log("indice.json atualizado.")
    else:
        log("Nada mudou no índice.")
    return 1 if erro else 0


if __name__ == "__main__":
    sys.exit(main())

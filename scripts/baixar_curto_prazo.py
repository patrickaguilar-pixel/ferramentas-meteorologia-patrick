#!/usr/bin/env python3
"""Curto Prazo: baixa a chuva prevista de 5 modelos e grava, para cada um, um JSON com a MESMA
estrutura (curto-prazo/dados/<gfs|wrf|ecmwf|ecmwf01|monan>.json).

  gfs      GFS 0,25° (NOAA/NCEP)                 NOMADS, filtro oficial (só APCP e só o recorte de MG)
  wrf      WRF 7 km (CPTEC/INPE)                 dataserver, inventário .inv + byte-range
  ecmwf    ECMWF IFS 0,25° (dados abertos)       data.ecmwf.int, índice .index + byte-range  (04/12/2026)
  ecmwf01  ECMWF IFS 0,1° (~9 km, dados abertos) data.ecmwf.int, pasta ifs/0p1, arquivo -sfc  (04/12/2026)
  monan    MONAN 10 km (CPTEC/INPE)              dataserver, NetCDF-4/HDF5 global de 5,1 GB por horário;
           lê só o bloco de MG de rainc + rainnc por byte-range (~6 MB por horário)        (04/12/2026)

Janela (igual à validade dos mapas: "VÁLIDO: 9h DD/MM às 9h DD/MM, hora local")
  Rodada 00Z do dia D.  12Z = 9h em Brasília.
    24h = 12Z D -> 12Z D+1   (f036 - f012)
    48h = 12Z D -> 12Z D+2   (f060 - f012)
    72h = 12Z D -> 12Z D+3   (f084 - f012)
    96h = 12Z D -> 12Z D+4   (f108 - f012)   (4º dia, 04/12/2026)
    ... e assim por diante, de 24 em 24 h, até o último dia INTEIRO que o modelo alcança (15/12/2026):
    GFS 15 dias (f372 de 384) · ECMWF 0,25° e 0,1° 14 dias (f348 de 360) · MONAN 10 dias (f252 de 264) ·
    WRF 6 dias (f156 de 168).
  Os 4 primeiros dias são obrigatórios. Do 5º em diante, se um horário ainda não saiu ou falhou numa
  conferência, o arquivo é gravado até o último dia bom ("dias" < "dias_max") e a próxima execução
  tenta completar a mesma rodada.
  Todos os modelos trazem a chuva acumulada desde o início da rodada; a chuva da janela é a
  diferença entre dois acumulados. Qualquer intervalo de dias (ex.: do dia 2 ao dia 4) sai da
  diferença entre dois destes acumulados, na página.
  Unidades: APCP (GFS, WRF) em kg m-2 = mm; tp do ECMWF em metros (x 1000); MONAN em mm.

Estrutura do JSON (igual para todos os modelos; versao 3 = com "dias" e "dias_max")
  versao, modelo, fonte, ciclo, data_ciclo, rodada_utc, baixado_em, unidade "mm", janela, dias, dias_max,
  grade {lat0 (norte), lon0 (oeste), dlat, dlon (graus, positivos), nlat, nlon}  -> regular, linhas do norte para o sul
  produtos {"24h"|"48h"|...|"<24 x dias>h": {de_utc, ate_utc, inicio_local, fim_local, max_mm, mm: [[...], ...]}}
  arquivos [{h, bytes, sha256}]   (MONAN: bytes lidos e sha256 do recorte)

Cuidados
  - Só os endereços de cada modelo; redirecionamento para fora é recusado; byte-range exige 206
    e Content-Range exato (nunca baixa o arquivo inteiro).
  - GRIB2 completo ("GRIB" ... "7777"); ecCodes confere o parâmetro (APCP 0/1/8 ou tp 0/1/193 do ECMWF,
    acumulado), a unidade e que o período é exatamente 0-XX h.
  - MONAN: confere unidade "mm", grade regular de 0,1°, latitudes crescentes, valor de preenchimento.
  - Grade regular e igual em todos os horários do modelo; valores finitos, sem negativos, limites
    físicos; cada acumulado >= o anterior; o acumulado desde 0 h nunca diminui.
  - Um modelo que falhar não afeta os outros; o JSON anterior continua até chegar uma rodada nova válida.
  - Grava em arquivo temporário e troca de uma vez (a página nunca vê um JSON pela metade).
  - curto-prazo/dados/status.json registra o resultado da última tentativa de cada modelo.

Uso: python3 -I scripts/baixar_curto_prazo.py curto-prazo/dados
     REPROCESSAR=1 refaz a rodada mais recente mesmo que já exista.
     MODELOS=gfs,ecmwf  roda só esses (padrão: todos).
"""
import hashlib
import importlib.util
import io
import json
import math
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

AQUI = os.path.dirname(os.path.abspath(__file__))
UA = "SIMGE-IGAM ferramentas-meteorologia (GitHub Actions; dados publicos GFS/NOMADS, WRF e MONAN/CPTEC, ECMWF open data)"
CICLO = "00"
H0 = 12                                        # início da janela: 12Z (9h em Brasília)
DIAS_MIN = 4                                   # dias obrigatórios; os seguintes entram se estiverem bons
# recorte comum a todos os modelos (MG inteira com ~0,5° de folga para a interpolação nas bordas)
CAIXA = {"oeste": -52.0, "leste": -39.0, "norte": -13.5, "sul": -23.5}
def limite_janela(n):                          # limite físico do acumulado de n dias
    return [600.0, 1000.0, 1500.0, 2000.0][n - 1] if n <= 4 else 2000.0 + 250.0 * (n - 4)
LIMITE_ACUM_MM = 5000.0
TOL_MM = 0.3                                   # queda tolerada do acumulado entre dois dias (arredondamento do GRIB)
TOL_LONGO_MM = 1.0                             # do 5º dia em diante: o passo de compactação cresce com o acumulado global
BRT = timezone(timedelta(hours=-3))           # Brasília (sem horário de verão desde 2019)

GFS_HOST = "nomads.ncep.noaa.gov"
GFS_FILTRO = "https://nomads.ncep.noaa.gov/cgi-bin/filter_gfs_0p25.pl"
GFS_REGIAO = {"leftlon": "307.5", "rightlon": "321.5", "toplat": "-13", "bottomlat": "-24.5"}
GFS_TAM_MAX = 2 * 1024 * 1024
GFS_ATRASO_H = 4.0

WRF_HOST = "dataserver.cptec.inpe.br"
WRF_BASE = "https://dataserver.cptec.inpe.br/dataserver_modelos/wrf/ams_07km/brutos"
WRF_TAM_MAX = 40 * 1024 * 1024                # uma mensagem APCP da América do Sul a 7 km tem poucos MB
WRF_INV_MAX = 2 * 1024 * 1024
WRF_ATRASO_H = 3.0

ECMWF_HOST = "data.ecmwf.int"
ECMWF_BASE = "https://data.ecmwf.int/forecasts"
ECMWF_TAM_MAX = 24 * 1024 * 1024              # tp global: ~0,6 MB (0,25°) e ~2,4 MB (0,1°)
ECMWF_IDX_MAX = 2 * 1024 * 1024
ECMWF_ATRASO_H = {"0p25": 7.0, "0p1": 9.0}    # o 0,1° sai ~2 h depois do 0,25°

MONAN_HOST = "dataserver.cptec.inpe.br"
MONAN_BASE = "https://dataserver.cptec.inpe.br/dataserver_modelos/monan/10km/brutos"
MONAN_BLOCO = 1024 * 1024
MONAN_LIMITE = 96 * 1024 * 1024               # nunca lê mais que isto de um arquivo de 5,1 GB
MONAN_ATRASO_H = 9.0
PAUSA_S = 1.5


class Indisponivel(Exception):
    """O arquivo da rodada ainda não está publicado."""


def log(*a):
    print(*a, flush=True)


# ---------------------------------------------------------------- rede
def _abrir(url, host, cabecalhos=None, metodo="GET"):
    p = urllib.parse.urlparse(url)
    if p.scheme != "https" or p.netloc != host:
        raise ValueError(f"endereço recusado: {url}")
    req = urllib.request.Request(url, headers={"User-Agent": UA, **(cabecalhos or {})}, method=metodo)
    r = urllib.request.urlopen(req, timeout=120)
    final = urllib.parse.urlparse(r.geturl())
    if final.scheme != "https" or final.netloc != host:
        r.close()
        raise ValueError(f"redirecionamento para fora de {host} recusado: {r.geturl()}")
    return r


def _tentar(func, descricao):
    ultimo = None
    for t in range(3):
        try:
            return func()
        except Indisponivel:
            raise
        except urllib.error.HTTPError as e:
            if e.code == 404:
                raise Indisponivel(f"{descricao}: HTTP 404")
            ultimo = e
        except ValueError as e:
            if "recusad" in str(e) or "206" in str(e) or "limite" in str(e):
                raise
            ultimo = e
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as e:
            ultimo = e
        time.sleep(5 + 10 * t)
    raise RuntimeError(f"{descricao}: falha depois de 3 tentativas: {ultimo}")


def checar_grib(dados, limite):
    if len(dados) > limite:
        raise ValueError("mensagem maior que o limite")
    if dados[:4] != b"GRIB":
        raise ValueError("o trecho baixado não começa com 'GRIB'")
    if dados[-4:] != b"7777":
        raise ValueError("GRIB incompleto (sem o fim '7777')")
    if dados[7] != 2:
        raise ValueError("não é GRIB edição 2")


# ---------------------------------------------------------------- leitura (ecCodes)
def executar(args, timeout=300):
    r = subprocess.run(args, capture_output=True, text=True, timeout=timeout)
    if r.returncode != 0:
        raise RuntimeError(f"{args[0]} falhou: {r.stderr.strip()[:300]}")
    return r.stdout


FATOR_H = {"m": 1 / 60, "0": 1 / 60, "h": 1, "1": 1, "D": 24, "d": 24, "2": 24, "3h": 3, "10": 3, "6h": 6, "11": 6, "12h": 12, "12": 12}


# parâmetros de chuva aceitos (disciplina, categoria, número, processamento estatístico) e o fator para mm
PRECIP = {("0", "1", "8", "1"): "APCP (OMM)", ("0", "1", "193", "1"): "tp (ECMWF)", ("0", "1", "52", "1"): "tp (kg m-2)"}
FATOR_UNIDADE = {"kg m**-2": 1.0, "kg m-2": 1.0, "kg/m2": 1.0, "mm": 1.0, "m": 1000.0}


def ler_apcp(caminho, inicio_h, fim_h):
    """Lê a chuva acumulada de 'inicio_h' a 'fim_h' horas (APCP do GFS/WRF ou tp do ECMWF) e devolve
    (grade, matriz em mm) já recortada na CAIXA."""
    chaves = ("count,shortName,discipline,parameterCategory,parameterNumber,typeOfStatisticalProcessing,"
              "stepUnits,startStep,endStep,gridType,Ni,Nj,units")
    info = json.loads(executar(["grib_ls", "-j", "-p", chaves, caminho]))
    msgs = info.get("messages", []) if isinstance(info, dict) else info
    achou, vistos = None, []
    for m in msgs:
        if isinstance(m, list):
            m = {d["key"]: d["value"] for d in m}
        chave = (str(m.get("discipline")), str(m.get("parameterCategory")), str(m.get("parameterNumber")),
                 str(m.get("typeOfStatisticalProcessing")))
        if chave not in PRECIP and not (str(m.get("shortName")) == "tp" and chave[3] == "1"):
            continue
        u = str(m.get("stepUnits", "h"))
        if u not in FATOR_H:
            raise ValueError(f"unidade de tempo desconhecida: {u}")
        ini, fim = float(m["startStep"]) * FATOR_H[u], float(m["endStep"]) * FATOR_H[u]
        vistos.append((ini, fim))
        if abs(ini - inicio_h) < 1e-6 and abs(fim - fim_h) < 1e-6:
            achou = m
    if achou is None:
        raise ValueError(f"chuva acumulada {inicio_h}-{fim_h} h não encontrada (períodos no arquivo: {vistos})")
    if achou.get("gridType") != "regular_ll":
        raise ValueError(f"grade '{achou.get('gridType')}' não suportada (esperado regular_ll)")
    unidade = str(achou.get("units", ""))
    if unidade not in FATOR_UNIDADE:
        raise ValueError(f"unidade da chuva desconhecida: {unidade!r}")
    fator = FATOR_UNIDADE[unidade]
    ni, nj = int(achou["Ni"]), int(achou["Nj"])
    # leitura em fluxo: a grade global de 0,1° tem 6,5 milhões de pontos
    proc = subprocess.Popen(["grib_get_data", "-w", f"count={achou['count']}", "-F", "%.7g", caminho],
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    pts, total = [], 0
    for linha in proc.stdout:
        p = linha.split()
        if len(p) != 3 or p[0][:1].isalpha():
            continue
        total += 1
        la, lo = float(p[0]), float(p[1])
        if lo > 180:
            lo -= 360
        if CAIXA["oeste"] - 1e-6 <= lo <= CAIXA["leste"] + 1e-6 and CAIXA["sul"] - 1e-6 <= la <= CAIXA["norte"] + 1e-6:
            pts.append((la, lo, float(p[2]) * fator))
    err = proc.stderr.read()
    if proc.wait(timeout=600) != 0:
        raise RuntimeError(f"grib_get_data falhou: {err.strip()[:300]}")
    if total != ni * nj:
        raise ValueError(f"número de pontos inesperado ({total} em vez de {ni}x{nj})")
    if not pts:
        raise ValueError("nenhum ponto da grade dentro do recorte de MG")
    return montar(pts)


def montar(pts):
    la = sorted({round(p[0], 4) for p in pts}, reverse=True)
    lo = sorted({round(p[1], 4) for p in pts})
    if len(la) * len(lo) != len(pts):
        raise ValueError("grade irregular dentro do recorte")
    def passo(seq):
        d = [abs(seq[i + 1] - seq[i]) for i in range(len(seq) - 1)]
        med = sum(d) / len(d)
        if any(abs(x - med) > max(0.002, med * 0.02) for x in d):
            raise ValueError("espaçamento da grade não é uniforme")
        return med
    dlat, dlon = passo(la), passo(lo)
    ia = {v: i for i, v in enumerate(la)}
    io = {v: i for i, v in enumerate(lo)}
    m = [[None] * len(lo) for _ in la]
    for a, o, v in pts:
        if not math.isfinite(v):
            raise ValueError("valor não numérico na grade")
        if v < -0.05 or v > LIMITE_ACUM_MM:
            raise ValueError(f"valor fora do limite físico: {v}")
        m[ia[round(a, 4)]][io[round(o, 4)]] = round(max(0.0, v), 3)
    if any(x is None for linha in m for x in linha):
        raise ValueError("grade com pontos faltando")
    grade = {"lat0": la[0], "lon0": lo[0], "dlat": round(dlat, 6), "dlon": round(dlon, 6), "nlat": len(la), "nlon": len(lo)}
    return grade, m


# ---------------------------------------------------------------- GFS
def gfs_baixar(data, h):
    q = {"dir": f"/gfs.{data:%Y%m%d}/{CICLO}/atmos", "file": f"gfs.t{CICLO}z.pgrb2.0p25.f{h:03d}",
         "var_APCP": "on", "lev_surface": "on", "subregion": "", **GFS_REGIAO}
    url = GFS_FILTRO + "?" + urllib.parse.urlencode(q)
    def f():
        with _abrir(url, GFS_HOST) as r:
            dados = r.read(GFS_TAM_MAX + 1)
        if dados[:4] != b"GRIB":
            txt = dados[:400].decode("latin-1", "replace").lower()
            if any(s in txt for s in ("not present", "not available", "no such", "does not exist")):
                raise Indisponivel(f"GFS f{h:03d}: {txt.strip()[:120]}")
        checar_grib(dados, GFS_TAM_MAX)
        return dados
    return _tentar(f, f"GFS f{h:03d}")


# ---------------------------------------------------------------- WRF
def wrf_nome(run, h):
    return f"WRF_cpt_07KM_{run:%Y%m%d%H}_{run + timedelta(hours=h):%Y%m%d%H}"


def wrf_pasta(run):
    return f"{WRF_BASE}/{run:%Y}/{run:%m}/{run:%d}/{run:%H}"


def parse_inv(texto):
    regs = []
    for ln in texto.splitlines():
        p = ln.strip().split(":")
        if len(p) < 6:
            continue
        try:
            num, off = int(p[0]), int(p[1])
        except ValueError:
            continue
        regs.append({"num": num, "offset": off, "var": p[3].strip(), "nivel": p[4].strip(),
                     "periodo": ":".join(p[5:]).strip(), "linha": ln.strip()})
    return regs


def periodo_horas(txt):
    """'0-12 hour acc fcst' -> (0, 12); '0-1 day acc fcst' -> (0, 24); senão None."""
    m = re.search(r"(\d+)\s*-\s*(\d+)\s*(hour|day|min)\s+acc", txt.lower())
    if not m:
        return None
    f = {"hour": 1, "day": 24, "min": 1 / 60}[m.group(3)]
    return int(m.group(1)) * f, int(m.group(2)) * f


def wrf_baixar(run, h):
    pasta, base = wrf_pasta(run), wrf_nome(run, h)
    url_inv, url_grib = f"{pasta}/{base}.inv", f"{pasta}/{base}.grib2"
    def ler_inv():
        with _abrir(url_inv, WRF_HOST) as r:
            t = r.read(WRF_INV_MAX + 1)
        if len(t) > WRF_INV_MAX:
            raise ValueError("inventário maior que o limite")
        return t.decode("latin-1")
    regs = parse_inv(_tentar(ler_inv, f"WRF f{h:03d} .inv"))
    if not regs:
        raise ValueError(f"WRF f{h:03d}: inventário vazio ou em formato desconhecido")
    cand = [r for r in regs if r["var"].upper() == "APCP" and r["nivel"].lower() == "surface"
            and periodo_horas(r["periodo"]) == (0, h)]
    if len(cand) != 1:
        apcp = [r["linha"] for r in regs if r["var"].upper() == "APCP"]
        raise ValueError(f"WRF f{h:03d}: esperava 1 APCP:surface 0-{h} h acumulada no .inv, achei {len(cand)} (linhas APCP: {apcp[:4]})")
    alvo = cand[0]
    offs = sorted({r["offset"] for r in regs})
    prox = [o for o in offs if o > alvo["offset"]]
    if prox:
        fim = prox[0] - 1
    else:
        def tam():
            with _abrir(url_grib, WRF_HOST, metodo="HEAD") as r:
                n = r.headers.get("Content-Length")
            if not n:
                raise ValueError("servidor não informou o tamanho do GRIB")
            return int(n) - 1
        fim = _tentar(tam, f"WRF f{h:03d} HEAD")
    ini = alvo["offset"]
    if fim < ini or fim - ini + 1 > WRF_TAM_MAX:
        raise ValueError(f"WRF f{h:03d}: trecho {ini}-{fim} fora do limite")
    def f():
        with _abrir(url_grib, WRF_HOST, {"Range": f"bytes={ini}-{fim}"}) as r:
            if r.status != 206:
                raise ValueError(f"servidor respondeu {r.status} em vez de 206 (byte-range): não baixo o arquivo inteiro")
            cr = r.headers.get("Content-Range", "")
            if not cr.startswith(f"bytes {ini}-{fim}/"):
                raise ValueError(f"Content-Range inesperado: {cr!r} (esperado bytes {ini}-{fim}/…; não aceito por segurança — 206)")
            dados = r.read(WRF_TAM_MAX + 1)
        if len(dados) != fim - ini + 1:
            raise ValueError(f"tamanho recebido {len(dados)} diferente do pedido {fim - ini + 1}")
        checar_grib(dados, WRF_TAM_MAX)
        return dados
    return _tentar(f, f"WRF f{h:03d} GRIB"), alvo["linha"]


# ---------------------------------------------------------------- ECMWF IFS (dados abertos)
def baixar_trecho(url, host, ini, fim, limite, descricao):
    """Baixa só os bytes ini..fim (inclusive). Exige 206 e Content-Range exato."""
    if fim < ini or fim - ini + 1 > limite:
        raise ValueError(f"{descricao}: trecho {ini}-{fim} fora do limite")
    def f():
        with _abrir(url, host, {"Range": f"bytes={ini}-{fim}"}) as r:
            if r.status != 206:
                raise ValueError(f"servidor respondeu {r.status} em vez de 206 (byte-range): não baixo o arquivo inteiro")
            cr = r.headers.get("Content-Range", "")
            if not cr.startswith(f"bytes {ini}-{fim}/"):
                raise ValueError(f"Content-Range inesperado: {cr!r} (esperado bytes {ini}-{fim}/…; não aceito por segurança — 206)")
            dados = r.read(limite + 1)
        if len(dados) != fim - ini + 1:
            raise ValueError(f"tamanho recebido {len(dados)} diferente do pedido {fim - ini + 1}")
        return dados
    return _tentar(f, descricao)


def ecmwf_baixar(run, h, res, modelo="ifs"):
    """IFS (ou AIFS, modelo='aifs-single') 00Z: lê o índice (.index, uma linha JSON por mensagem) e baixa só a
    mensagem 'tp' do passo h."""
    if modelo not in ("ifs", "aifs-single"):
        raise ValueError(f"modelo do ECMWF desconhecido: {modelo}")
    suf = "-oper-fc" if res == "0p25" else "-oper-fc-sfc"      # no 0,1° superfície e níveis vêm em arquivos separados
    base = f"{ECMWF_BASE}/{run:%Y%m%d}/{run:%H}z/{modelo}/{res}/oper/{run:%Y%m%d%H}0000-{h}h{suf}"
    def ler_idx():
        with _abrir(base + ".index", ECMWF_HOST) as r:
            t = r.read(ECMWF_IDX_MAX + 1)
        if len(t) > ECMWF_IDX_MAX:
            raise ValueError("índice maior que o limite")
        return t.decode("utf-8")
    regs = []
    for ln in _tentar(ler_idx, f"ECMWF {modelo} {res} f{h:03d} .index").splitlines():
        if ln.strip():
            try:
                regs.append(json.loads(ln))
            except ValueError:
                raise ValueError(f"ECMWF {res} f{h:03d}: linha do índice ilegível: {ln[:120]!r}")
    cand = [r for r in regs if r.get("param") == "tp" and r.get("levtype") == "sfc" and str(r.get("step")) == str(h)
            and r.get("type") == "fc" and r.get("stream") == "oper" and r.get("date") == f"{run:%Y%m%d}"
            and r.get("time") == f"{run:%H}00"]
    if len(cand) != 1:
        raise ValueError(f"ECMWF {res} f{h:03d}: esperava 1 'tp' no índice, achei {len(cand)}")
    o, n = int(cand[0]["_offset"]), int(cand[0]["_length"])
    dados = baixar_trecho(base + ".grib2", ECMWF_HOST, o, o + n - 1, ECMWF_TAM_MAX, f"ECMWF {res} f{h:03d} GRIB")
    checar_grib(dados, ECMWF_TAM_MAX)
    return dados, f"f{h:03d}: tp offset {o} tamanho {n}"


# ---------------------------------------------------------------- MONAN 10 km (CPTEC/INPE)
class ArquivoRemoto(io.RawIOBase):
    """Arquivo HTTP lido por pedaços (byte-range), para o h5py abrir só o que precisa.
    Blocos de 1 MB guardados em memória; nunca lê mais que MONAN_LIMITE."""

    def __init__(self, url, host, limite=None, bloco=None):
        super().__init__()
        self.url, self.host = url, host
        self.limite, self.bloco = limite or MONAN_LIMITE, bloco or MONAN_BLOCO
        self.pos, self.lidos, self.cache = 0, 0, {}
        def tam():
            with _abrir(url, host, {"Range": "bytes=0-0"}) as r:
                if r.status != 206:
                    raise ValueError(f"servidor respondeu {r.status} em vez de 206 (byte-range)")
                cr = r.headers.get("Content-Range", "")
                m = re.fullmatch(r"bytes 0-0/(\d+)", cr.strip())
                if not m:
                    raise ValueError(f"Content-Range inesperado: {cr!r} (206)")
                r.read(2)
                return int(m.group(1))
        self.tamanho = _tentar(tam, "MONAN tamanho")

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, off, whence=0):
        self.pos = off if whence == 0 else self.pos + off if whence == 1 else self.tamanho + off
        return self.pos

    def _bloco(self, k):
        if k not in self.cache:
            ini = k * self.bloco
            fim = min(ini + self.bloco, self.tamanho) - 1
            if self.lidos + (fim - ini + 1) > self.limite:
                raise ValueError(f"MONAN: leitura passaria de {self.limite // 1048576} MB (estrutura do arquivo mudou?)")
            self.cache[k] = baixar_trecho(self.url, self.host, ini, fim, self.bloco, f"MONAN bloco {k}")
            self.lidos += fim - ini + 1
        return self.cache[k]

    def readinto(self, b):
        n = min(len(b), max(0, self.tamanho - self.pos))
        feito = 0
        while feito < n:
            k, off = divmod(self.pos + feito, self.bloco)
            pedaco = self._bloco(k)[off:off + n - feito]
            b[feito:feito + len(pedaco)] = pedaco
            feito += len(pedaco)
        self.pos += n
        return n


def monan_ler(run, h):
    """Soma rainc + rainnc (mm, acumulados desde o início da rodada) no recorte de MG.
    Devolve (grade, matriz, registro de arquivo)."""
    import h5py            # python3-h5py (apt), só para o MONAN
    import numpy as np
    nome = f"MONAN_DIAG_G_POS_GFS_{run:%Y%m%d%H}_{run + timedelta(hours=h):%Y%m%d%H}.00.00.x5898242L55.nc"
    url = f"{MONAN_BASE}/{run:%Y/%m/%d/%H}/{nome}"
    raw = ArquivoRemoto(url, MONAN_HOST)
    with h5py.File(raw, "r") as f:
        for v in ("latitude", "longitude", "rainc", "rainnc"):
            if v not in f:
                raise ValueError(f"MONAN f{h:03d}: variável '{v}' ausente")
        la = np.asarray(f["latitude"][:], dtype="float64")
        lo = np.asarray(f["longitude"][:], dtype="float64")
        for nome_v, eixo in (("latitude", la), ("longitude", lo)):
            d = np.diff(eixo)
            if eixo.ndim != 1 or eixo.size < 100 or not np.all(np.abs(d - d.mean()) < 1e-3) or d.mean() <= 0:
                raise ValueError(f"MONAN f{h:03d}: {nome_v} não é regular e crescente")
        lo = np.where(lo > 180, lo - 360, lo)
        iy = np.where((la >= CAIXA["sul"] - 1e-3) & (la <= CAIXA["norte"] + 1e-3))[0]
        ix = np.where((lo >= CAIXA["oeste"] - 1e-3) & (lo <= CAIXA["leste"] + 1e-3))[0]
        if iy.size < 10 or ix.size < 10 or np.any(np.diff(iy) != 1) or np.any(np.diff(ix) != 1):
            raise ValueError(f"MONAN f{h:03d}: recorte de MG inválido")
        tot = None
        for v in ("rainc", "rainnc"):
            d = f[v]
            un = d.attrs.get("units", b"")
            un = un.decode() if isinstance(un, bytes) else str(un)
            if un.strip() != "mm":
                raise ValueError(f"MONAN f{h:03d}: unidade de {v} é {un!r} (esperado mm)")
            if d.ndim != 3 or d.shape[0] != 1 or d.shape[1:] != (la.size, lo.size):
                raise ValueError(f"MONAN f{h:03d}: {v} com dimensões {d.shape}")
            a = np.asarray(d[0, iy[0]:iy[-1] + 1, ix[0]:ix[-1] + 1], dtype="float64")
            if not np.all(np.isfinite(a)) or np.any(np.abs(a) > 1e20):
                raise ValueError(f"MONAN f{h:03d}: {v} com valor ausente (preenchimento) em MG")
            tot = a if tot is None else tot + a
    pts = [(float(la[iy[0] + y]), float(lo[ix[0] + x]), float(tot[y, x])) for y in range(tot.shape[0]) for x in range(tot.shape[1])]
    g, m = montar([(round(a, 4), round(o, 4), v) for a, o, v in pts])
    reg = {"h": h, "bytes": raw.lidos, "sha256": hashlib.sha256(np.ascontiguousarray(tot, dtype="<f4").tobytes()).hexdigest()}
    return g, m, reg


# ---------------------------------------------------------------- modelos
# chave do JSON: nome, dias (dias inteiros, 9h às 9h, que cabem no horizonte do modelo), fonte (texto do JSON), atraso mínimo depois das 00Z para começar a tentar, e como obter
# a chuva acumulada 0-h (grade, matriz em mm, registro do arquivo, linha do inventário ou None)
def _grib(dados, h, tmp, linha=None):
    cam = os.path.join(tmp, f"f{h:03d}.grib2")
    with open(cam, "wb") as f:
        f.write(dados)
    g, m = ler_apcp(cam, 0, h)
    return g, m, {"h": h, "bytes": len(dados), "sha256": hashlib.sha256(dados).hexdigest()}, linha


def obter_gfs(run, h, tmp):
    return _grib(gfs_baixar(run.date(), h), h, tmp)


def obter_wrf(run, h, tmp):
    dados, linha = wrf_baixar(run, h)
    return _grib(dados, h, tmp, linha)


def obter_ecmwf(res):
    def obter(run, h, tmp):
        dados, linha = ecmwf_baixar(run, h, res)
        return _grib(dados, h, tmp, linha)
    return obter


def obter_monan(run, h, tmp):
    g, m, reg = monan_ler(run, h)
    return g, m, reg, None


MODELOS = {
    "gfs": {"nome": "GFS", "dias": 15, "atraso": GFS_ATRASO_H, "obter": obter_gfs,
            "fonte": "NOAA/NCEP GFS 0,25° — NOMADS (filter_gfs_0p25), APCP"},
    "wrf": {"nome": "WRF", "dias": 6, "atraso": WRF_ATRASO_H, "obter": obter_wrf,
            "fonte": "CPTEC/INPE WRF 7 km (ams_07km) — dataserver, APCP por byte-range"},
    "ecmwf": {"nome": "ECMWF", "dias": 14, "atraso": ECMWF_ATRASO_H["0p25"], "obter": obter_ecmwf("0p25"),
              "fonte": "ECMWF IFS 0,25° — dados abertos (data.ecmwf.int, CC BY 4.0), tp por byte-range"},
    "ecmwf01": {"nome": "ECMWF 0,1°", "dias": 14, "atraso": ECMWF_ATRASO_H["0p1"], "obter": obter_ecmwf("0p1"),
                "fonte": "ECMWF IFS 0,1° (~9 km) — dados abertos (data.ecmwf.int, CC BY 4.0), tp por byte-range"},
    "monan": {"nome": "MONAN", "dias": 10, "atraso": MONAN_ATRASO_H, "obter": obter_monan,
              "fonte": "CPTEC/INPE MONAN 10 km (pós-processado em 0,1°) — dataserver, rainc + rainnc por byte-range"},
}


# ---------------------------------------------------------------- processamento comum
def conferir_passo(acum, h):
    """O acumulado desde 0 h não pode diminuir de um horário para o seguinte."""
    a = h - 24
    if a not in acum:
        return
    pior = max(x - y for la, lb in zip(acum[a], acum[h]) for x, y in zip(la, lb))
    if pior > 0.1:
        log(f"  f{a:03d} -> f{h:03d}: maior queda do acumulado {pior:.2f} mm")
    if pior > (TOL_MM if h <= H0 + 24 * DIAS_MIN else TOL_LONGO_MM):
        raise ValueError(f"acumulado f{a:03d} maior que f{h:03d} em {pior:.1f} mm: dado inconsistente")


def processar(modelo, data, destino, dias_ja=0):
    """Baixa a rodada e grava o JSON. Devolve (dias gravados, motivo de ter parado antes do máximo ou "").
    dias_ja: dias que o JSON desta mesma rodada já tem (só regrava se ganhar algum dia)."""
    spec = MODELOS[modelo]
    run = datetime(data.year, data.month, data.day, int(CICLO), tzinfo=timezone.utc)
    acum, arquivos, grade, inv, motivo = {}, [], None, [], ""
    fim_min = H0 + 24 * DIAS_MIN
    with tempfile.TemporaryDirectory() as tmp:
        def pegar(h):
            nonlocal grade
            g, m, reg, linha = spec["obter"](run, h, tmp)
            if grade is not None and g != grade:
                raise ValueError(f"grade diferente em f{h:03d}: {g} x {grade}")
            acum[h] = m
            try:
                conferir_passo(acum, h)
                if h + 24 in acum:
                    conferir_passo(acum, h + 24)
            except ValueError:
                del acum[h]
                raise
            grade = g
            arquivos.append(reg)
            if linha:
                inv.append(linha if linha.startswith("f") else f"f{h:03d}: {linha}")
            time.sleep(PAUSA_S)
        # dias obrigatórios: o último primeiro (se não saiu, nem continua); qualquer falha interrompe a rodada
        for h in range(fim_min, H0 - 1, -24):
            pegar(h)
        # dias seguintes: para no primeiro que faltar ou falhar, sem perder os anteriores
        for n in range(DIAS_MIN + 1, spec["dias"] + 1):
            h = H0 + 24 * n
            try:
                pegar(h)
                mx = max(y - x for la, lb in zip(acum[H0], acum[h]) for x, y in zip(la, lb))
                if mx > limite_janela(n):
                    del acum[h]
                    raise ValueError(f"{24 * n}h: máximo {mx:.1f} mm acima do limite físico")
            except Indisponivel as e:
                motivo = f"dia {n} (f{h:03d}) ainda não publicado: {e}"
                break
            except Exception as e:
                motivo = f"dia {n} (f{h:03d}) recusado: {e}"
                break
    if motivo:
        log(f"  {motivo}")
    dias = max(n for n in range(DIAS_MIN, spec["dias"] + 1) if H0 + 24 * n in acum)
    if dias <= dias_ja:
        log(f"  sem dia novo (o arquivo já tem {dias_ja} de {spec['dias']} dias).")
        return dias_ja, motivo
    produtos, antes = {}, None
    for n in range(1, dias + 1):
        a, b, k = H0, H0 + 24 * n, f"{24 * n}h"
        mm = [[round(max(0.0, y - x), 1) for x, y in zip(la, lb)] for la, lb in zip(acum[a], acum[b])]
        if antes:      # o total nunca diminui: a pequena queda do arredondamento (já conferida acima) é retirada
            mm = [[max(x, y) for x, y in zip(la, lb)] for la, lb in zip(antes, mm)]
        antes = mm
        mx = max(max(l) for l in mm)
        if mx > limite_janela(n):
            raise ValueError(f"{k}: máximo {mx:.1f} mm acima do limite físico")
        de, ate = run + timedelta(hours=a), run + timedelta(hours=b)
        produtos[k] = {"de_utc": de.strftime("%Y-%m-%dT%H:%MZ"), "ate_utc": ate.strftime("%Y-%m-%dT%H:%MZ"),
                       "inicio_local": de.astimezone(BRT).strftime("%Y-%m-%dT%H:%M-03:00"),
                       "fim_local": ate.astimezone(BRT).strftime("%Y-%m-%dT%H:%M-03:00"),
                       "max_mm": round(mx, 1), "mm": mm}
    usados = {H0 + 24 * n for n in range(0, dias + 1)}
    arquivos = [r for r in arquivos if r["h"] in usados]
    saida = {
        "versao": 3,
        "modelo": spec["nome"],
        "fonte": spec["fonte"],
        "ciclo": CICLO,
        "data_ciclo": f"{data:%Y-%m-%d}",
        "rodada_utc": run.strftime("%Y-%m-%dT%H:%MZ"),
        "baixado_em": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "unidade": "mm",
        "janela": "9h às 9h, hora local (12Z–12Z); chuva da janela = acumulado(0–fim) − acumulado(0–12 h)",
        "dias": dias,
        "dias_max": spec["dias"],
        "grade": grade,
        "produtos": produtos,
        "arquivos": sorted(arquivos, key=lambda x: x["h"]),
    }
    if inv:
        saida["inventario"] = sorted(inv)
    os.makedirs(destino, exist_ok=True)
    final = os.path.join(destino, f"{modelo}.json")
    tmpf = final + ".tmp"
    with open(tmpf, "w", encoding="utf-8") as f:
        json.dump(saida, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmpf, final)
    log(f"  gravado {final} ({os.path.getsize(final) / 1024:.0f} KB); grade {grade['nlat']}x{grade['nlon']} "
        f"(passo {grade['dlat']}°); {dias} de {spec['dias']} dias; máximos: " + ", ".join(f"{k} {v['max_mm']} mm" for k, v in produtos.items()))
    return dias, motivo


def data_atual(destino, modelo):
    """(data da rodada, nº de dias) do JSON que já existe, ou (None, 0)."""
    try:
        with open(os.path.join(destino, f"{modelo}.json"), encoding="utf-8") as f:
            j = json.load(f)
    except (OSError, ValueError):
        return None, 0
    n = 0
    while f"{24 * (n + 1)}h" in j.get("produtos", {}):
        n += 1
    return (j.get("data_ciclo"), n) if n >= DIAS_MIN else (None, 0)


def gravar_status(destino, status):
    cam = os.path.join(destino, "status.json")
    try:
        with open(cam, encoding="utf-8") as f:
            antigo = json.load(f)
    except (OSError, ValueError):
        antigo = {}
    sem_hora = lambda s: {k: {kk: vv for kk, vv in v.items() if kk != "em"} for k, v in s.items()}
    if sem_hora(antigo) == sem_hora(status):
        return
    os.makedirs(destino, exist_ok=True)
    with open(cam + ".tmp", "w", encoding="utf-8") as f:
        json.dump(status, f, ensure_ascii=False, indent=1)
    os.replace(cam + ".tmp", cam)


def main():
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    destino = sys.argv[1]
    agora = datetime.now(timezone.utc)
    status, erros = {}, 0
    try:
        with open(os.path.join(destino, "status.json"), encoding="utf-8") as f:
            anterior = json.load(f)
    except (OSError, ValueError):
        anterior = {}
    escolha = [m.strip() for m in os.environ.get("MODELOS", "").split(",") if m.strip()] or list(MODELOS)
    for m in escolha:
        if m not in MODELOS:
            raise SystemExit(f"modelo desconhecido: {m}")
    for modelo in MODELOS:
        if modelo not in escolha:
            if modelo in anterior:
                status[modelo] = anterior[modelo]
            continue
        atraso = MODELOS[modelo]["atraso"]
        atual, dias_ja = (None, 0) if os.environ.get("REPROCESSAR") == "1" else data_atual(destino, modelo)
        dias_max = MODELOS[modelo]["dias"]
        st = {"resultado": "sem rodada nova", "em": agora.strftime("%Y-%m-%dT%H:%MZ")}
        for d in (agora.date(), agora.date() - timedelta(days=1)):
            mesma = bool(atual) and atual == f"{d:%Y-%m-%d}"
            if atual and (atual > f"{d:%Y-%m-%d}" or (mesma and dias_ja >= dias_max)):
                log(f"{modelo.upper()}: já temos a rodada de {atual} ({dias_ja} dias).")
                st = {"resultado": "ok", "rodada": atual, "dias": dias_ja, "dias_max": dias_max, "em": st["em"]}
                break
            if agora < datetime(d.year, d.month, d.day, int(CICLO), tzinfo=timezone.utc) + timedelta(hours=atraso):
                continue
            log(f"{modelo.upper()}: tentando a rodada 00Z de {d:%Y-%m-%d}…")
            try:
                dias, motivo = processar(modelo, d, destino, dias_ja if mesma else 0)
                st = {"resultado": "ok", "rodada": f"{d:%Y-%m-%d}", "dias": dias, "dias_max": dias_max, "em": st["em"]}
                if motivo:
                    st["detalhe"] = motivo[:300]
                break
            except Indisponivel as e:
                log(f"  ainda não disponível ({e}).")
                st = {"resultado": "aguardando publicação", "rodada": f"{d:%Y-%m-%d}", "detalhe": str(e)[:300], "em": st["em"]}
            except Exception as e:   # mantém o JSON anterior deste modelo
                erros += 1
                log(f"  ERRO: {e}")
                st = {"resultado": "erro", "rodada": f"{d:%Y-%m-%d}", "detalhe": str(e)[:500], "em": st["em"]}
                break
        status[modelo] = st
    gravar_status(destino, status)
    return 1 if erros else 0


if __name__ == "__main__":
    sys.exit(main())

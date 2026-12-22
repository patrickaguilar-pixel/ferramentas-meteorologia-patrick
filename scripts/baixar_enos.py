#!/usr/bin/env python3
"""Boletim mensal — ENOS e tendência C3S: baixa as fontes públicas e grava mapas-climaticos/enos/.

O que baixa (só estes endereços; redirecionamento para outro site é recusado)
  1. Niño 3.4 (TSM e anomalia mensal) ... CPC/NOAA  https://www.cpc.ncep.noaa.gov/data/indices/sstoi.indices  (desde 1982)
     antes de 1982 (só eventos antigos): os valores da planilha da equipe (referencia_planilha.json), que não mudam mais
  2. IOS (SOI padronizado) .............. CPC/NOAA  https://www.cpc.ncep.noaa.gov/data/indices/soi
     (é a mesma série que a NCEI mostra em ncei.noaa.gov/access/monitoring/enso/soi — a página cita este arquivo).
     O arquivo tem mais de um bloco (anomalia e padronizado): usa o bloco que bate com a planilha de referência.
  3. Probabilidades por intensidade ..... CPC/NOAA  https://www.cpc.ncep.noaa.gov/products/analysis_monitoring/enso/roni/strengths/
     (tabela da página + a figura do próprio CPC, para comparação)
  4. Pluma de previsão do IRI ........... IRI       https://ensoforecast.iri.columbia.edu/figure4_plot/AAAA/MM
  5. Tendência C3S multi-system, 1 mês, anomalia média do conjunto, América do Sul (area13):
     T2m (c3s_seasonal_spatial_mm_2mtm_1m) e precipitação (c3s_seasonal_spatial_mm_rain_1m),
     referência = mês da rodada mais recente, validade = os 3 meses seguintes.
     API oficial de gráficos do ECMWF: https://charts.ecmwf.int/opencharts-api/v1/products/<produto>/?...

O que grava (em <destino>, normalmente mapas-climaticos/enos)
  enos.json ........ séries, tabela de probabilidades, nomes das imagens, datas das fontes e a CONFERÊNCIA automática
  status.json ...... resultado da última tentativa de cada fonte (só é regravado quando muda)
  iri_pluma.png, cpc_prob.png, c3s/t2m_1.png ... t2m_3.png, c3s/prec_1.png ... prec_3.png

Conferência automática (vai em enos.json -> conferencia: [{nivel: ok|aviso|erro, item, msg}])
  - cada fonte: chegou? está no mês esperado? (aviso se a última atualização tem mais de ~35 dias)
  - séries contra a planilha de referência (referencia_planilha.json, boletim de outubro/2026) e contra a versão
    anterior deste arquivo: valores antigos que mudaram aparecem como aviso (o CPC revisa os últimos meses)
  - probabilidades: cada trimestre soma 100 (±1 por arredondamento)
  - figuras: arquivo PNG válido, tamanho razoável
  A página da ferramenta mostra esses selos; nada é bloqueado aqui — quem decide é a equipe na revisão.

Se uma fonte falhar, mantém o que já existia e registra o erro. Grava em arquivo temporário e troca de uma vez.
Uso: python3 -I scripts/baixar_enos.py mapas-climaticos/enos
"""
import hashlib
import html.parser
import json
import os
import re
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

UA = "SIMGE-IGAM-boletim-mensal/1.0 (painel de testes; +https://patrickaguilar-pixel.github.io/ferramentas-meteorologia-patrick/)"
HOSTS = {"www.cpc.ncep.noaa.gov", "cpc.ncep.noaa.gov", "ensoforecast.iri.columbia.edu", "iri.columbia.edu", "charts.ecmwf.int"}

URL_SSTOI = "https://www.cpc.ncep.noaa.gov/data/indices/sstoi.indices"
URL_SOI = "https://www.cpc.ncep.noaa.gov/data/indices/soi"
URL_PROB = "https://www.cpc.ncep.noaa.gov/products/analysis_monitoring/enso/roni/strengths/"
URL_PROB_IMG = "https://www.cpc.ncep.noaa.gov/archives/enso/roni/images/{ano}/enso-strengths-probs-current.png"
URL_IRI_PAG = "https://iri.columbia.edu/our-expertise/climate/forecasts/enso/current/"
URL_IRI_IMG = "https://ensoforecast.iri.columbia.edu/figure4_plot/{ano}/{mes}"
URL_C3S = "https://charts.ecmwf.int/opencharts-api/v1/products/{prod}/?base_time={base}&valid_time={valid}&type=ensm&area=area13"
C3S_PROD = {"t2m": "c3s_seasonal_spatial_mm_2mtm_1m", "prec": "c3s_seasonal_spatial_mm_rain_1m"}

# colunas da tabela do CPC, da mais fria para a mais quente (mesma ordem da aba "Prob ENOS" da planilha)
CATEGORIAS = ["La Niña Muito Forte", "La Niña Forte", "La Niña Moderado", "La Niña Fraco", "Neutro",
              "El Niño Fraco", "El Niño Moderado", "El Niño Forte", "El Niño Muito Forte"]
ESTACOES = ["DJF", "JFM", "FMA", "MAM", "AMJ", "MJJ", "JJA", "JAS", "ASO", "SON", "OND", "NDJ"]
MESES_EN = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]

LIMITE = 15 * 1024 * 1024


def agora():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def abrir(url, tentativas=3):
    """GET só nos hosts permitidos; recusa redirecionamento para fora. Devolve bytes."""
    ult = None
    for i in range(tentativas):
        try:
            if urllib.parse.urlparse(url).netloc not in HOSTS:
                raise ValueError(f"endereço recusado: {url}")
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
            with urllib.request.urlopen(req, timeout=90) as r:
                final = urllib.parse.urlparse(r.geturl()).netloc
                if final not in HOSTS:
                    raise ValueError(f"redirecionamento para fora recusado: {r.geturl()}")
                dados = r.read(LIMITE + 1)
                if len(dados) > LIMITE:
                    raise ValueError("arquivo grande demais")
                return dados
        except Exception as e:  # noqa: BLE001 — registra e tenta de novo
            ult = e
            time.sleep(4 * (i + 1))
    raise RuntimeError(f"{url}: {ult}")


def eh_png(b):
    return b[:8] == b"\x89PNG\r\n\x1a\n"


def eh_imagem(b):
    return eh_png(b) or b[:3] == b"GIF" or b[:3] == b"\xff\xd8\xff"


def sha(b):
    return hashlib.sha256(b).hexdigest()


# ---------------------------------------------------------------- 1. Niño 3.4
def ler_sstoi(texto):
    """YR MON NINO1+2 ANOM NINO3 ANOM NINO4 ANOM NINO3.4 ANOM -> [[ano, mes, tsm34, anom34], ...]"""
    linhas = [l.split() for l in texto.splitlines() if l.strip()]
    cab = linhas[0]
    if cab[:2] != ["YR", "MON"] or len(cab) != 10:
        raise ValueError(f"cabeçalho inesperado no sstoi.indices: {' '.join(cab)}")
    out = []
    for c in linhas[1:]:
        if len(c) != 10:
            continue
        a, m = int(c[0]), int(c[1])
        t, an = float(c[8]), float(c[9])
        if not (1950 <= a <= 2100 and 1 <= m <= 12 and 20 < t < 35 and -6 < an < 6):
            raise ValueError(f"valor fora do esperado no sstoi.indices: {' '.join(c)}")
        out.append([a, m, round(t, 2), round(an, 2)])
    if len(out) < 400:
        raise ValueError("série do Niño 3.4 curta demais")
    return out


# ---------------------------------------------------------------- 2. IOS
def ler_soi(texto, ref=None):
    """Arquivo 'soi' do CPC: blocos de linhas "ANO + 12 valores" (anomalia e padronizado).
    Escolhe o bloco que mais bate com a planilha de referência (o IOS da NCEI/planilha é o padronizado);
    sem referência, fica com o último bloco. Devolve (serie, descricao_do_bloco)."""
    blocos, atual, cab, ult_texto = [], None, "", ""
    for l in texto.splitlines():
        m = re.match(r"^\s*(\d{4})\s+(.*)$", l)
        vals = re.findall(r"-?\d+\.\d+", m.group(2)) if m else []
        if m and len(vals) == 12:
            if atual is None:
                atual = {"cab": cab or ult_texto, "linhas": []}
                blocos.append(atual)
            ano = int(m.group(1))
            for k, v in enumerate(vals):
                x = float(v)
                if x <= -99:  # -999.9 = sem dado
                    continue
                if not -15 < x < 15:
                    raise ValueError(f"IOS fora do esperado: {ano}/{k + 1} = {x}")
                atual["linhas"].append([ano, k + 1, round(x, 1)])
        else:
            if atual is not None:
                atual = None
                cab = ""
            if l.strip() and not re.match(r"^\s*YEAR", l, re.I):
                ult_texto = " ".join(l.split())
                cab = (cab + " / " + ult_texto) if cab else ult_texto   # todo o texto entre um bloco e o seguinte
    blocos = [b for b in blocos if len(b["linhas"]) >= 600]
    if not blocos:
        raise ValueError("nenhum bloco de dados reconhecido no arquivo soi")
    escolhido = blocos[-1]
    padr = [b for b in blocos if "STANDARDIZED" in b["cab"].upper()]
    if padr:
        escolhido = padr[0]   # é o bloco que a NCEI publica
    elif ref:
        d = {(r[0], r[1]): r[2] for r in ref}
        def nota(bl):
            com = [r for r in bl["linhas"] if (r[0], r[1]) in d]
            return sum(abs(r[2] - d[(r[0], r[1])]) <= 0.05 for r in com) / max(1, len(com))
        escolhido = max(blocos, key=nota)
    return escolhido["linhas"], f"bloco {blocos.index(escolhido) + 1} de {len(blocos)} ({escolhido['cab'][-70:]})"


# ---------------------------------------------------------------- 3. probabilidades
class Tabela(html.parser.HTMLParser):
    def __init__(self):
        super().__init__()
        self.linhas, self._lin, self._cel, self._em = [], None, None, False
        self.texto = []

    def handle_starttag(self, tag, attrs):
        if tag == "tr":
            self._lin = []
        elif tag in ("td", "th") and self._lin is not None:
            self._cel = []

    def handle_endtag(self, tag):
        if tag in ("td", "th") and self._cel is not None and self._lin is not None:
            self._lin.append(" ".join(" ".join(self._cel).split()))
            self._cel = None
        elif tag == "tr" and self._lin is not None:
            if self._lin:
                self.linhas.append(self._lin)
            self._lin = None

    def handle_data(self, d):
        self.texto.append(d)
        if self._cel is not None:
            self._cel.append(d)


def ler_prob(pagina):
    p = Tabela()
    p.feed(pagina)
    texto = " ".join(" ".join(p.texto).split())
    m = re.search(r"Issued:?\s*([A-Z][a-z]+)\s+(\d{4})", texto)
    emissao = None
    if m and m.group(1).lower() in MESES_EN:
        emissao = [int(m.group(2)), MESES_EN.index(m.group(1).lower()) + 1]
    tab = []
    for lin in p.linhas:
        if len(lin) < 10:
            continue
        est = lin[0].split()[0].upper() if lin[0] else ""
        if est not in ESTACOES:
            continue
        try:
            vals = [int(round(float(v.replace("%", "").replace("<1", "0").strip()))) for v in lin[-9:]]
        except ValueError:
            continue
        tab.append({"estacao": est, "p": vals})
    if len(tab) < 6:
        raise ValueError(f"tabela de probabilidades não reconhecida ({len(tab)} linhas)")
    return emissao, tab


# ---------------------------------------------------------------- 4. IRI
def baixar_iri(hoje):
    """Pluma do IRI (figure4_plot/AAAA/MM). O servidor devolve a pluma mais recente também para um mês ainda não
    publicado; por isso a edição real é o mês MAIS ANTIGO entre os que devolvem exatamente a mesma imagem."""
    meses = []
    try:
        pag = abrir(URL_IRI_PAG).decode("utf-8", "replace")
        meses += [(int(a), int(m)) for a, m in re.findall(r"ensoforecast\.iri\.columbia\.edu/figure4_plot/(\d{4})/(\d{1,2})", pag)]
    except Exception:  # noqa: BLE001 — cai no padrão do endereço
        pass
    a, m = hoje.year, hoje.month
    for _ in range(4):
        meses.append((a, m))
        a, m = (a, m - 1) if m > 1 else (a - 1, 12)
    imgs, vistos = {}, []
    for a, m in sorted(set(meses), reverse=True)[:4]:
        try:
            b = abrir(URL_IRI_IMG.format(ano=a, mes=m), tentativas=1)
            if eh_imagem(b) and len(b) > 20000:
                imgs[(a, m)] = b
            else:
                vistos.append(f"{a}/{m}: não é imagem")
        except Exception as e:  # noqa: BLE001
            vistos.append(f"{a}/{m}: {e}")
    if not imgs:
        raise RuntimeError("pluma do IRI não encontrada (" + "; ".join(vistos) + ")")
    ordem = sorted(imgs, reverse=True)
    mais_nova = imgs[ordem[0]]
    edicao = ordem[0]
    for k in ordem[1:]:
        if imgs[k] == mais_nova:
            edicao = k
        else:
            break
    return edicao, mais_nova


# ---------------------------------------------------------------- 5. C3S
def mais_meses(a, m, n):
    t = a * 12 + (m - 1) + n
    return t // 12, t % 12 + 1


def c3s_url(prod, base, valid):
    q = lambda a, m: urllib.parse.quote(f"{a:04d}-{m:02d}-01T00:00:00Z", safe="")
    return URL_C3S.format(prod=prod, base=q(*base), valid=q(*valid))


def baixar_c3s(hoje):
    """Rodada mais recente disponível (mês atual ou anterior) e os 3 meses de validade seguintes, para T2m e precipitação."""
    erros = []
    for volta in (0, 1):
        base = mais_meses(hoje.year, hoje.month, -volta)
        figs = {}
        try:
            for var, prod in C3S_PROD.items():
                for k in (1, 2, 3):
                    valid = mais_meses(base[0], base[1], k)
                    meta = json.loads(abrir(c3s_url(prod, base, valid)).decode("utf-8"))
                    href = meta["data"]["link"]["href"]
                    b = abrir(href)
                    if not eh_png(b) or len(b) < 20000:
                        raise ValueError(f"{var} {valid}: imagem inválida")
                    figs[f"{var}_{k}"] = {"valido": f"{valid[0]:04d}-{valid[1]:02d}", "bytes": b}
            return base, figs
        except Exception as e:  # noqa: BLE001
            erros.append(f"rodada {base[0]}-{base[1]:02d}: {e}")
    raise RuntimeError("C3S: " + "; ".join(erros))


# ---------------------------------------------------------------- conferência
def mes_txt(a, m):
    return f"{a:04d}-{m:02d}"


def comparar(nome, nova, antiga, chave_val, tol, nivel_dif="aviso", max_list=6):
    """Compara séries [[ano, mes, ..., valor]]. Devolve (n_comparados, diferenças)."""
    d = {(r[0], r[1]): r[chave_val] for r in antiga}
    difs = []
    n = 0
    for r in nova:
        k = (r[0], r[1])
        if k in d:
            n += 1
            if abs(r[chave_val] - d[k]) > tol:
                difs.append(f"{mes_txt(*k)}: {d[k]:+.2f} → {r[chave_val]:+.2f}")
    return n, difs


def conferir(dados, anterior, ref, hoje):
    C = []
    add = lambda nivel, item, msg: C.append({"nivel": nivel, "item": item, "msg": msg})
    esperado = mais_meses(hoje.year, hoje.month, -1)  # mês que já deveria estar nas séries

    for chave, nome, col, tol, refk in (("nino34", "Niño 3.4", 3, 0.015, "nino34_anom"), ("ios", "IOS", 2, 0.05, "ios")):
        s = dados["series"].get(chave)
        if not s:
            add("erro", nome, "Série não disponível.")
            continue
        ult = (s[-1][0], s[-1][1])
        if ult >= esperado:
            add("ok", nome, f"Último mês: {mes_txt(*ult)}.")
        else:
            add("aviso", nome, f"Último mês é {mes_txt(*ult)}; o esperado já seria {mes_txt(*esperado)} (a fonte pode ainda não ter atualizado).")
        # contra a planilha de referência (só meses antigos, que não deveriam mudar)
        if ref and ref.get(refk):
            desde = tuple(int(x) for x in (ref.get("comparar_desde", {}).get(refk) or "1900-01").split("-"))
            rr = [[r[0], r[1], r[2]] for r in ref[refk] if (r[0], r[1]) >= desde]
            nova = [[r[0], r[1], r[col]] for r in s]
            n, difs = comparar(nome, nova, rr, 2, tol)
            if not n:
                add("erro", nome, "Nenhum mês em comum com a planilha de referência — formato da fonte mudou?")
            elif not difs:
                add("ok", nome, f"Confere com a planilha de referência nos {n} meses em comum (desde {mes_txt(*desde)}).")
            elif len(difs) <= 6:
                add("aviso", nome, f"{len(difs)} de {n} meses diferem da planilha de referência (revisão da fonte?): " + "; ".join(difs))
            else:
                add("erro", nome, f"{len(difs)} de {n} meses diferem da planilha de referência — verifique antes de usar. Ex.: " + "; ".join(difs[:6]))
        # contra a versão anterior deste arquivo
        if anterior and anterior.get("series", {}).get(chave):
            n, difs = comparar(nome, [[r[0], r[1], r[col]] for r in s], [[r[0], r[1], r[col]] for r in anterior["series"][chave]], 2, tol)
            if difs:
                add("aviso", nome, f"Mudou em relação ao download anterior: " + "; ".join(difs[:6]) + (" …" if len(difs) > 6 else ""))

    pr = dados.get("prob")
    if not pr:
        add("erro", "Probabilidades CPC", "Tabela não disponível.")
    else:
        somas = [(l["estacao"], sum(l["p"])) for l in pr["tabela"]]
        ruins = [f"{e}={s}" for e, s in somas if abs(s - 100) > 1]
        add("erro" if ruins else "ok", "Probabilidades CPC", ("Trimestres que não somam 100%: " + ", ".join(ruins)) if ruins else f"{len(somas)} trimestres, todos somam 100%.")
        em = pr.get("emissao")
        if em:
            atraso = (hoje.year * 12 + hoje.month) - (em[0] * 12 + em[1])
            add("ok" if atraso <= 1 else "aviso", "Probabilidades CPC", f"Emissão: {mes_txt(*em)}" + ("" if atraso <= 1 else " — mais de um mês sem atualização."))
        else:
            add("aviso", "Probabilidades CPC", "Não achei a data de emissão na página.")
        primeira = pr["tabela"][0]["estacao"]
        if em and ESTACOES.index(primeira) != (em[1] - 1) % 12:
            add("aviso", "Probabilidades CPC", f"Primeiro trimestre ({primeira}) não é o esperado para a emissão {mes_txt(*em)}.")

    for chave, nome in (("iri", "Pluma do IRI"), ("c3s", "Tendência C3S")):
        f = dados.get(chave)
        if not f:
            add("erro", nome, "Figura não disponível.")
        else:
            add("ok", nome, f.get("resumo", "Baixada."))
    return C


# ---------------------------------------------------------------- principal
def gravar_atomico(caminho, b):
    os.makedirs(os.path.dirname(caminho) or ".", exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(caminho) or ".")
    with os.fdopen(fd, "wb") as f:
        f.write(b)
    os.replace(tmp, caminho)


def gravar_se_mudou(caminho, b):
    if os.path.exists(caminho) and open(caminho, "rb").read() == b:
        return False
    gravar_atomico(caminho, b)
    return True


def main():
    destino = sys.argv[1] if len(sys.argv) > 1 else "mapas-climaticos/enos"
    hoje = datetime.now(timezone.utc)
    cam = lambda *p: os.path.join(destino, *p)
    anterior = json.load(open(cam("enos.json"), encoding="utf-8")) if os.path.exists(cam("enos.json")) else None
    ref = json.load(open(cam("referencia_planilha.json"), encoding="utf-8")) if os.path.exists(cam("referencia_planilha.json")) else None
    dados = json.loads(json.dumps(anterior)) if anterior else {"series": {}, "fontes": {}}
    dados.setdefault("series", {})
    dados.setdefault("fontes", {})
    status = {}

    def fonte(chave, url, ok, resumo, b=None):
        f = {"url": url, "ok": ok, "resumo": resumo}
        if b is not None:
            f["sha256"] = sha(b)
        anterior_f = dados["fontes"].get(chave, {})
        if ok and anterior_f.get("sha256") == f.get("sha256"):
            f["baixado_em"] = anterior_f.get("baixado_em")  # nada mudou: mantém a data (evita commit à toa)
        elif ok:
            f["baixado_em"] = agora()
        else:
            f["baixado_em"] = anterior_f.get("baixado_em")
            f["sha256"] = anterior_f.get("sha256")
        dados["fontes"][chave] = f
        status[chave] = {"ok": ok, "resumo": resumo}

    # 1. Niño 3.4 (sstoi.indices do CPC desde 1982; antes disso, os valores da planilha da equipe)
    try:
        b = abrir(URL_SSTOI)
        s = ler_sstoi(b.decode("ascii", "replace"))
        inicio = (s[0][0], s[0][1])
        antes = [[a, m, None, v] for a, m, v in (ref or {}).get("nino34_anom", []) if (a, m) < inicio]
        msg_antes = f"; antes de {mes_txt(*inicio)}: planilha da equipe ({len(antes)} meses)" if antes else ""
        dados["series"]["nino34"] = antes + s
        dados["series"]["nino34_origem"] = {"sstoi_desde": mes_txt(*inicio), "planilha_ate": mes_txt(*antes[-1][:2]) if antes else None}
        fonte("nino34", URL_SSTOI, True, f"{len(s)} meses do sstoi.indices, até {mes_txt(s[-1][0], s[-1][1])}" + msg_antes, b)
    except Exception as e:  # noqa: BLE001
        fonte("nino34", URL_SSTOI, False, f"falhou: {e}")
    # 2. IOS
    try:
        b = abrir(URL_SOI)
        s, bloco = ler_soi(b.decode("latin-1", "replace"), ref.get("ios") if ref else None)
        dados["series"]["ios"] = s
        fonte("ios", URL_SOI, True, f"{len(s)} meses, até {mes_txt(s[-1][0], s[-1][1])}; {bloco}", b)
    except Exception as e:  # noqa: BLE001
        fonte("ios", URL_SOI, False, f"falhou: {e}")
    # 3. probabilidades (+ figura do CPC para comparação)
    try:
        b = abrir(URL_PROB)
        em, tab = ler_prob(b.decode("utf-8", "replace"))
        dados["prob"] = {"emissao": em, "categorias": CATEGORIAS, "tabela": tab}
        fonte("prob", URL_PROB, True, f"emissão {mes_txt(*em) if em else '?'}, {len(tab)} trimestres", json.dumps(dados["prob"]).encode())
        try:
            ano_img = em[0] if em else hoje.year
            img = abrir(URL_PROB_IMG.format(ano=ano_img), tentativas=2)
            if eh_png(img):
                gravar_se_mudou(cam("cpc_prob.png"), img)
                dados["prob"]["figura_cpc"] = "cpc_prob.png"
        except Exception:  # noqa: BLE001 — figura do CPC é só para comparação
            pass
    except Exception as e:  # noqa: BLE001
        fonte("prob", URL_PROB, False, f"falhou: {e}")
    # 4. IRI
    try:
        (a, m), b = baixar_iri(hoje)
        gravar_se_mudou(cam("iri_pluma.png"), b)
        dados["iri"] = {"arquivo": "iri_pluma.png", "emissao": [a, m], "resumo": f"Edição {mes_txt(a, m)} (mês identificado pela própria imagem; confira no título da figura)."}
        fonte("iri", URL_IRI_IMG.format(ano=a, mes=m), True, f"emissão {mes_txt(a, m)}", b)
    except Exception as e:  # noqa: BLE001
        fonte("iri", URL_IRI_PAG, False, f"falhou: {e}")
    # 5. C3S
    try:
        base, figs = baixar_c3s(hoje)
        lista = {}
        h = hashlib.sha256()
        for k, v in sorted(figs.items()):
            gravar_se_mudou(cam("c3s", k + ".png"), v["bytes"])
            lista[k] = {"arquivo": f"c3s/{k}.png", "valido": v["valido"]}
            h.update(v["bytes"])
        dados["c3s"] = {"referencia": mes_txt(*base), "area": "América do Sul", "tipo": "Anomalia média do conjunto (ensemble mean)",
                        "figuras": lista, "resumo": f"Rodada {mes_txt(*base)}, válida para {', '.join(lista[f't2m_{k}']['valido'] for k in (1, 2, 3))}."}
        fonte("c3s", "https://charts.ecmwf.int/opencharts-api/v1/products/", True, f"rodada {mes_txt(*base)}", h.digest())
    except Exception as e:  # noqa: BLE001
        fonte("c3s", "https://charts.ecmwf.int/opencharts-api/v1/products/", False, f"falhou: {e}")

    dados["versao"] = 1
    dados["fonte_descricao"] = "Baixado por scripts/baixar_enos.py (GitHub Actions). Conferência automática em 'conferencia'."
    dados["conferencia"] = conferir(dados, anterior, ref, hoje)

    # só regrava enos.json se o conteúdo mudou (ignora a hora da conferência)
    novo = json.dumps(dados, ensure_ascii=False, separators=(",", ":"), sort_keys=True).encode("utf-8")
    if anterior is None or novo != json.dumps(anterior, ensure_ascii=False, separators=(",", ":"), sort_keys=True).encode("utf-8"):
        dados["atualizado_em"] = agora()
        gravar_atomico(cam("enos.json"), json.dumps(dados, ensure_ascii=False, separators=(",", ":"), sort_keys=True).encode("utf-8"))
        print("enos.json atualizado")
    else:
        print("enos.json sem mudança")
    st = json.dumps(status, ensure_ascii=False, indent=1, sort_keys=True).encode("utf-8")
    gravar_se_mudou(cam("status.json"), st)
    for k, v in status.items():
        print(f"  {k:7} {'OK ' if v['ok'] else 'ERRO'} {v['resumo']}")
    for c in dados["conferencia"]:
        print(f"  [{c['nivel']:5}] {c['item']}: {c['msg']}")
    # falha o job só se TODAS as fontes falharam (aí é problema de rede/ambiente)
    if not any(v["ok"] for v in status.values()):
        sys.exit(1)


if __name__ == "__main__":
    main()

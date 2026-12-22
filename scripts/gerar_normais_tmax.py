#!/usr/bin/env python3
"""Gera umidade-minima/dados/temperatura/normais_tmax_<gfs|wrf>_<MM>.json, um por modelo e mês (roda uma vez, fora do GitHub Actions).

Normais mensais da temperatura máxima do INMET 1991-2020 interpoladas por IDW nos pontos da grade
de cada modelo, com o MESMO método do kit da equipe (produto_temperatura.py, 22/12/2026):
  - planilhas TMAX e ESTAÇÕES unidas pelo 'Código'; estações em lat -24 a -13 e lon -52 a -38;
  - IDW potência 2, 12 vizinhos, distância aproximada em km (lon * 111,2 * cos 18,5°, lat * 111,2),
    piso de 0,01 km; direto nos pontos da grade do modelo (sem interpolar o modelo).
Grades (linhas do norte para o sul):
  - GFS 0,25°: lat -13 a -24, lon -52 a -38 (45 x 57), o mesmo recorte do kit;
  - WRF 7 km: o mesmo recorte da Umidade Mínima (lat0 -13,521, lon0 -51,964, 0,07°, 143 x 186);
  - ECMWF 0,25° (igual ao GFS) e ECMWF 0,1° (lat -13 a -24, lon -52 a -38, 111 x 141).
Valores em float32 little-endian em base64 (linha a linha, do norte para o sul): o desvio e os limiares dão
o mesmo resultado do kit (com centésimos, pontos a menos de 0,005 °C do limiar mudavam de lado).

Uso: python3 scripts/gerar_normais_tmax.py scripts/dados_inmet umidade-minima/dados/temperatura
"""
import base64
import json
import sys

import numpy as np
import pandas as pd
from scipy.spatial import cKDTree

MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
GRADES = {
    "gfs": {"lat0": -13.0, "lon0": -52.0, "dlat": 0.25, "dlon": 0.25, "nlat": 45, "nlon": 57},
    "wrf": {"lat0": -13.521, "lon0": -51.964, "dlat": 0.07, "dlon": 0.07, "nlat": 143, "nlon": 186},
    "ecmwf": {"lat0": -13.0, "lon0": -52.0, "dlat": 0.25, "dlon": 0.25, "nlat": 45, "nlon": 57},
    "ecmwf01": {"lat0": -13.0, "lon0": -52.0, "dlat": 0.1, "dlon": 0.1, "nlat": 111, "nlon": 141},
}


def ler_normais(base):   # igual ao kit
    t = pd.read_excel(f'{base}/Normal-Climatologica-TMAX.xlsx', header=2)
    e = pd.read_excel(f'{base}/Normal-Climatologica-ESTAÇÕES.xlsx', header=2)
    for df in (t, e):
        df.columns = df.columns.str.strip()
        df['Código'] = pd.to_numeric(df['Código'], errors='coerce')
        df.dropna(subset=['Código'], inplace=True)
    s = t.merge(e[['Código', 'Latitude', 'Longitude']], on='Código', validate='many_to_one')
    for col in ['Latitude', 'Longitude', *MESES]:
        s[col] = pd.to_numeric(s[col], errors='coerce')
    return s[s.Latitude.between(-24, -13) & s.Longitude.between(-52, -38)].copy()


def normal_idw(estacoes, lat, lon, mes, k=12, potencia=2):   # igual ao kit
    s = estacoes.dropna(subset=[MESES[mes - 1], 'Latitude', 'Longitude'])
    if len(s) < k:
        raise ValueError(f'Mês {mes}: menos de {k} estações válidas.')

    def proj(x, y):
        return np.column_stack([np.asarray(x).ravel() * 111.2 * np.cos(np.deg2rad(18.5)), np.asarray(y).ravel() * 111.2])
    dist, idx = cKDTree(proj(s.Longitude, s.Latitude)).query(proj(lon, lat), k=k)
    w = 1 / np.maximum(dist, 0.01) ** potencia
    values = s[MESES[mes - 1]].to_numpy()[idx]
    return ((values * w).sum(axis=1) / w.sum(axis=1)).reshape(lat.shape), s


def b64(m):
    a = np.asarray(m, dtype='<f4')
    if not np.isfinite(a).all() or a.min() < -10 or a.max() > 50:
        raise ValueError('normal fora da faixa')
    return base64.b64encode(a.tobytes()).decode()


def main():
    base, pasta = sys.argv[1], sys.argv[2]
    s = ler_normais(base)
    comum = {"versao": 1, "fonte": "INMET, Normais Climatológicas do Brasil 1991-2020 (temperatura máxima mensal)",
           "metodo": "IDW potência 2, 12 vizinhos, distância aproximada em km (cos 18,5°), estações em lat -24 a -13 e lon -52 a -38; igual ao produto_temperatura.py do kit",
           "unidade": "°C, float32 little-endian em base64, linhas do norte para o sul",
           "estacoes": []}
    for m in range(1, 13):
        v = s.dropna(subset=[MESES[m - 1], 'Latitude', 'Longitude'])
        comum["estacoes"].append({"mes": m, "dominio": int(len(v)), "mg": int((v['UF'].astype(str).str.strip() == 'MG').sum())})
    for nome, g in GRADES.items():
        lat = g["lat0"] - g["dlat"] * np.arange(g["nlat"])
        lon = g["lon0"] + g["dlon"] * np.arange(g["nlon"])
        LON, LAT = np.meshgrid(lon, lat)
        for m in range(1, 13):
            n, _ = normal_idw(s, LAT, LON, m)
            out = dict(comum, modelo=nome, mes=m, grade=g, normal=b64(n))
            saida = f"{pasta}/normais_tmax_{nome}_{m:02d}.json"
            with open(saida, "w", encoding="utf-8") as f:
                json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
        print("gravado", nome, comum["estacoes"][11])


if __name__ == "__main__":
    main()

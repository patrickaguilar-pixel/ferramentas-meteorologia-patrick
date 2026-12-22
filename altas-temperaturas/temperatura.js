/*
 * Altas Temperaturas v0.3 (22/12/2026, Patrick/Claude), a partir do kit da equipe
 * (Kit_Altas_Temperaturas_SIMGE: gfs_tmax.py, produto_temperatura.py, LEIA-ME e exemplo_sintese.png).
 *
 * - Modelo (GFS 0,25° ou WRF 7 km), rodada (as guardadas pelo robô) e período (dias locais completos, UTC-3).
 * - Mapas diários da Tmax e do desvio em relação à normal mensal do INMET 1991-2020 (IDW, 12 vizinhos, igual ao kit).
 * - Síntese: maior Tmax, maior desvio, nº de dias com Tmax ≥ limiar e nº de dias com desvio ≥ limiar
 *   (limiares editáveis; padrão 35 °C e +5 °C). Ponto com algum dia sem dado fica sem valor na síntese (como no kit).
 * - Legendas fixas do kit (Tmax 16 a 44 °C e desvio −8 a +14 °C, com extensões); dias em classes inteiras de 0 a N.
 * - Isolinhas: Tmax a cada 2 °C; desvio em −4, −2, 0, 2, 5, 8, 10 e 12 °C (do kit).
 * - Valores em pontos espalhados por Minas (no estilo dos rótulos das isolinhas): todos os mapas, só os de dias ou nenhum.
 * v0.2 (22/12/2026): ECMWF IFS 0,25° e 0,1° (dados abertos) e valores nos mapas.
 * v0.3 (22/12/2026): ferramenta própria (altas-temperaturas/); antes era uma aba da Umidade Mínima.
 * - Exportação: PNG do mapa aberto (layout A4 da plataforma), prancha 2 × 2 da síntese (PNG) e CSV das mesorregiões.
 * Lê altas-temperaturas/dados/ (gerado pelo GitHub Actions: scripts/baixar_temperatura.py).
 * Usa as mesorregiões da Umidade Mínima (umidade-minima/meso.js) e as cidades da Chuva (chuva/data/cidades.js).
 */
(function () {
  'use strict';
  const DIR = (window.BASE_DADOS || '../') + 'altas-temperaturas/dados/';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, c = 1) => (v == null || !isFinite(v)) ? '—' : v.toFixed(c).replace('.', ',').replace(/^-/, '−');
  const sinal = (v, c = 0) => (v == null || !isFinite(v)) ? '—' : (v > 0 ? '+' : '') + num(v, c);
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const MODELOS = {
    gfs: { nome: 'GFS', longo: 'GFS 0,25° (NOAA/NCEP)', credito: 'GFS 0,25°/NOAA', fonte: 'NOAA/NCEP' },
    ecmwf: { nome: 'ECMWF', longo: 'ECMWF IFS 0,25° (dados abertos)', credito: 'ECMWF IFS 0,25° (CC BY 4.0)', fonte: 'ECMWF' },
    ecmwf01: { nome: 'ECMWF01', longo: 'ECMWF IFS 0,1° (dados abertos)', credito: 'ECMWF IFS 0,1° (CC BY 4.0)', fonte: 'ECMWF' },
    wrf: { nome: 'WRF', longo: 'WRF 7 km (CPTEC/INPE)', credito: 'WRF 7 km/CPTEC/INPE', fonte: 'CPTEC/INPE' }
  };
  const ORDEM_MODELOS = ['gfs', 'ecmwf', 'ecmwf01', 'wrf'];

  /* ---------------- escalas do kit (legendas fixas) ---------------- */
  function escala(lim, cores, fmt, un) {
    if (cores.length !== lim.length + 1) throw new Error('escala inconsistente');
    const labels = cores.map((_, i) => i === 0 ? `< ${fmt(lim[0])} ${un}` : i === lim.length ? `≥ ${fmt(lim[lim.length - 1])} ${un}` : `${fmt(lim[i - 1])} a ${fmt(lim[i])} ${un}`);
    return { lim, cores, labels };
  }
  const fmtInt = v => String(v).replace('-', '−');
  const fmtSin = v => v > 0 ? '+' + v : fmtInt(v);
  const ESC_TMAX = escala([16, 20, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44],
    ['#223a74', '#385599', '#6b8dc5', '#98cbee', '#c8e5f0', '#f2edb0', '#fbd48e', '#f9ae61', '#ed803d', '#dd4e35', '#b92c31', '#8b2037', '#55183c', '#35102a'], fmtInt, '°C');
  const ESC_DESV = escala([-8, -6, -4, -2, 0, 2, 4, 5, 6, 8, 10, 12, 14],
    ['#1c2f66', '#2c4990', '#4c7fbe', '#8fb9dc', '#d4e6ef', '#f3efdb', '#ffd687', '#f5a04c', '#eb683b', '#c83537', '#a8243b', '#772044', '#431743', '#2a0c2a'], fmtSin, '°C');
  const COR_DIAS = ['#fae8bb', '#f9d48b', '#f8b66b', '#f29a55', '#e97244', '#d95738', '#be333b', '#a5293a', '#86213b', '#581a36'];
  function escDias(n) {   // classes inteiras 0 … n (cinza no zero; de amarelo a vinho até n)
    const hex = h => [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16));
    const cor = t => {
      const p = t * (COR_DIAS.length - 1), i = Math.min(COR_DIAS.length - 2, Math.floor(p)), f = p - i, a = hex(COR_DIAS[i]), b = hex(COR_DIAS[i + 1]);
      return '#' + a.map((x, k) => Math.round(x + (b[k] - x) * f).toString(16).padStart(2, '0')).join('');
    };
    const cores = ['#eef0f2']; for (let k = 1; k <= n; k++) cores.push(n === 1 ? COR_DIAS[COR_DIAS.length - 1] : cor((k - 1) / (n - 1)));
    const lim = []; for (let k = 1; k <= n; k++) lim.push(k - 0.5);
    return { lim, cores, labels: cores.map((_, k) => `${k} dia${k === 1 ? '' : 's'}`) };
  }
  const ISO = {
    kit: { nome: 'Padrão do kit (Tmax a cada 2 °C; desvio −4 … +12)', tmax: [16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44], desv: [-4, -2, 0, 2, 5, 8, 10, 12] },
    menos: { nome: 'Menos linhas (Tmax a cada 4 °C; desvio 0, +5, +10)', tmax: [16, 20, 24, 28, 32, 36, 40, 44], desv: [0, 5, 10] },
    nenhuma: { nome: 'Nenhuma', tmax: [], desv: [] }
  };
  const VALORES = { todos: 'Em todos os mapas', dias: 'Só nos mapas de dias', nenhum: 'Nenhum' };
  const VISTAS = {
    sint: 'Síntese do período (4 mapas)',
    pico_t: 'Síntese · Maior Tmax',
    pico_d: 'Síntese · Maior desvio da normal',
    dias_t: 'Síntese · Nº de dias com Tmax ≥ limiar',
    dias_d: 'Síntese · Nº de dias com desvio ≥ limiar',
    dia_t: 'Dia a dia · Tmax',
    dia_d: 'Dia a dia · Desvio da normal'
  };

  const S = { indice: null, normais: {}, rodadas: {}, modelo: 'gfs', rodada: null, ini: null, fim: null, limT: 35, limD: 5,
    vista: 'sint', dia: 0, iso: lerLocal('tpIso', 'kit'), valores: lerLocal('tpValores', 'todos'), calc: null, cache: {}, carregando: false };
  function lerLocal(k, d) { try { return localStorage.getItem(k) || d; } catch (e) { return d; } }
  function gravarLocal(k, v) { try { localStorage.setItem(k, v); } catch (e) { } }

  /* ---------------- leitura ---------------- */
  async function baixarJson(nome) {
    const r = await fetch(DIR + nome, { cache: 'no-cache' });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(nome + ': HTTP ' + r.status);
    return r.json();
  }
  function bytes(b64, n, tam, nome) {
    const bin = atob(b64);
    if (bin.length !== tam * n) throw new Error(nome + ': tamanho do campo não bate com a grade');
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return new DataView(u.buffer);
  }
  function decTmax(b64, n, nome) {   // uint16: (°C + 10) x 1000; 65535 = sem dado
    const dv = bytes(b64, n, 2, nome), out = new Float64Array(n);
    for (let i = 0; i < n; i++) { const v = dv.getUint16(2 * i, true); out[i] = v === 65535 ? NaN : v / 1000 - 10; }
    return out;
  }
  function decNormal(b64, n, nome) {   // float32
    const dv = bytes(b64, n, 4, nome), out = new Float64Array(n);
    for (let i = 0; i < n; i++) out[i] = dv.getFloat32(4 * i, true);
    return out;
  }
  function gradeOk(g) {
    return g && [g.lat0, g.lon0, g.dlat, g.dlon, g.nlat, g.nlon].every(v => typeof v === 'number' && isFinite(v)) &&
      g.dlat > 0 && g.dlon > 0 && g.nlat > 2 && g.nlon > 2 && g.lon0 <= -51.3 && g.lon0 + g.dlon * (g.nlon - 1) >= -39.6 && g.lat0 >= -14 && g.lat0 - g.dlat * (g.nlat - 1) <= -23;
  }
  const mesmaGrade = (a, b) => ['lat0', 'lon0', 'dlat', 'dlon', 'nlat', 'nlon'].every(k => Math.abs(a[k] - b[k]) < 1e-6);
  async function normal(modelo, mes) {   // um arquivo por modelo e mês
    const k = modelo + '_' + String(mes).padStart(2, '0');
    if (S.normais[k]) return S.normais[k];
    const j = await baixarJson(`normais_tmax_${k}.json`);
    if (!j) throw new Error(`faltam as normais do INMET de ${MESES[mes - 1]} para o ${MODELOS[modelo].nome}`);
    if (!gradeOk(j.grade) || j.mes !== mes || typeof j.normal !== 'string') throw new Error('arquivo de normais inválido');
    j.campo = decNormal(j.normal, j.grade.nlat * j.grade.nlon, 'normal de ' + MESES[mes - 1]);
    return (S.normais[k] = j);
  }
  async function rodada(modelo, arq) {
    const k = modelo + '/' + arq;
    if (S.rodadas[k]) return S.rodadas[k];
    const j = await baixarJson(arq);
    if (!j) throw new Error('arquivo da rodada não encontrado (' + arq + '); recarregue a lista');
    if (j.versao !== 2 || !gradeOk(j.grade) || !Array.isArray(j.datas) || !Array.isArray(j.tmax) || j.datas.length !== j.tmax.length || !j.datas.length) throw new Error('arquivo da rodada inválido ou de versão antiga; clique em Recarregar rodadas');
    const n = j.grade.nlat * j.grade.nlon;
    j.campos = j.tmax.map((b, i) => {
      const c = decTmax(b, n, 'Tmax de ' + j.datas[i]);
      for (const v of c) if (isFinite(v) && (v < -60 || v > 65)) throw new Error('Tmax fora da faixa plausível em ' + j.datas[i]);
      return c;
    });
    for (let i = 1; i < j.datas.length; i++) if (dia(j.datas[i]) - dia(j.datas[i - 1]) !== 864e5) throw new Error('datas da rodada não são consecutivas');
    return (S.rodadas[k] = j);
  }
  const dia = iso => Date.parse(iso + 'T12:00:00Z');
  const dataBR = iso => { const p = String(iso || '').slice(0, 10).split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : '—'; };
  const ddmm = iso => { const p = String(iso).slice(0, 10).split('-'); return p[2] + '/' + p[1]; };
  const rodadaTxt = r => `${ddmm(r)} ${r.slice(11, 13)}Z`;
  const periodoTxt = (a, b) => a === b ? dataBR(a) : (a.slice(0, 4) === b.slice(0, 4) ? `${ddmm(a)} a ${dataBR(b)}` : `${dataBR(a)} a ${dataBR(b)}`);

  async function carregarIndice() {
    const b = $('tpLoad'); b.disabled = true; st('Carregando a lista de rodadas…');
    try {
      S.indice = await baixarJson('indice.json');
      if (!S.indice) { st('<strong>Ainda não há dados de temperatura.</strong> O processo automático ainda não gravou nenhuma rodada.', 'aviso'); limpar(); return; }
      const tem = m => Array.isArray(S.indice[m]) && S.indice[m].length;
      [...$('tpModelo').options].forEach(o => { o.disabled = !tem(o.value); });   // modelo sem rodada ainda: aparece, mas não dá para escolher
      if (!tem(S.modelo)) S.modelo = ORDEM_MODELOS.find(tem) || S.modelo;
      $('tpModelo').value = S.modelo;
      S.rodada = null;
      preencherRodadas();
      await abrirRodada();
    } catch (e) { st(`<span class="warn">${esc(e.message)}</span>`, 'erro'); limpar(); }
    finally { b.disabled = false; }
  }
  function preencherRodadas() {
    const l = (S.indice && S.indice[S.modelo]) || [];
    $('tpRodada').innerHTML = l.length ? l.map(r => `<option value="${esc(r.arquivo)}">${rodadaTxt(r.rodada_utc)} · ${r.datas.length} dias (${ddmm(r.datas[0])} a ${ddmm(r.datas[r.datas.length - 1])})</option>`).join('')
      : '<option value="">Nenhuma rodada disponível</option>';
    $('tpRodada').disabled = !l.length;
    if (l.length) { S.rodada = l[0].arquivo; $('tpRodada').value = S.rodada; } else S.rodada = null;
  }
  async function abrirRodada() {
    if (!S.rodada) { st(`Nenhuma rodada do ${MODELOS[S.modelo].nome} disponível ainda. ${detalheStatus()}`, 'aviso'); limpar(); return; }
    S.carregando = true; st(`Carregando ${MODELOS[S.modelo].nome}…`);
    try {
      const R = await rodada(S.modelo, S.rodada);
      const meses = [...new Set(R.datas.map(d => +d.slice(5, 7)))];
      const Ns = await Promise.all(meses.map(m => normal(S.modelo, m)));
      Ns.forEach(N => { if (!mesmaGrade(N.grade, R.grade)) throw new Error('a grade da rodada não é a das normais'); });
      S.R = R; S.N = { estacoes: Ns[0].estacoes, campos: {} };
      Ns.forEach((N, i) => { S.N.campos[meses[i]] = N.campo; });
      const nDias = R.datas.length, padrao = Math.min(nDias, 10);
      const opts = R.datas.map((d, i) => `<option value="${i}">${dataBR(d)}</option>`).join('');
      $('tpIni').innerHTML = opts; $('tpFim').innerHTML = opts;
      $('tpIni').value = '0'; $('tpFim').value = String(padrao - 1);
      S.ini = 0; S.fim = padrao - 1; S.dia = 0;
      [$('tpIni'), $('tpFim')].forEach(e => e.disabled = false);
      calcular();
      statusRodada();
    } catch (e) { st(`<span class="warn">${esc(e.message)}</span>`, 'erro'); limpar(); }
    finally { S.carregando = false; }
  }
  function detalheStatus() {
    const s = S.indice && S.indice.status && S.indice.status[S.modelo];
    if (!s) return '';
    if (s.resultado === 'aguardando publicação') return `(aguardando a rodada ${rodadaTxt(s.rodada)} ser publicada).`;
    if (s.resultado === 'erro') return `Última tentativa com erro: ${esc(s.detalhe || '')}`;
    return '';
  }
  function statusRodada() {
    const R = S.R, M = MODELOS[S.modelo], idx = (S.indice[S.modelo] || []).findIndex(r => r.arquivo === S.rodada);
    const idade = (Date.now() - Date.parse(R.rodada_utc.replace('Z', ':00Z'))) / 36e5;
    const atrasada = idade > ({ gfs: 30, ecmwf: 36, ecmwf01: 42 }[S.modelo] || 48);
    const cob = Array.isArray(R.cobertura_tmax_h) ? R.cobertura_tmax_h.slice(S.ini, S.fim + 1) : null;
    const ms = [...new Set(R.datas.slice(S.ini, S.fim + 1).map(d => +d.slice(5, 7)))];
    const est = ms.map(m => (S.N.estacoes || []).find(e => e.mes === m)).filter(Boolean).map(e => `${MESES[e.mes - 1]}, ${e.dominio} estações no domínio e ${e.mg} em MG`).join('; ');
    st(`<strong>${esc(M.longo)}</strong>, rodada ${rodadaTxt(R.rodada_utc)} · baixado em ${dataHoraBR(R.baixado_em)}.` +
      `<ul class="urList"><li>Período: <strong>${periodoTxt(R.datas[S.ini], R.datas[S.fim])}</strong> (${S.fim - S.ini + 1} dia${S.fim > S.ini ? 's' : ''}; dia local das 0h às 24h, UTC−3).</li>` +
      `<li>Maior Tmax em Minas no período: <strong>${num(S.calc.extremo.v)} °C</strong> (${esc(S.calc.extremo.meso)}, ${ddmm(S.calc.extremo.data)}).</li>` +
      (est ? `<li>Normal mensal do INMET 1991-2020 (${est}).</li>` : '') +
      (cob && cob.length ? `<li>${S.modelo === 'gfs' ? 'GFS: os intervalos de TMAX' : 'ECMWF: os intervalos de máxima (mx2t)'} cobrem ${Math.min(...cob)}${Math.min(...cob) !== Math.max(...cob) ? ' a ' + Math.max(...cob) : ''} h de cada dia (o resto vem das amostras de ${S.modelo === 'gfs' ? '3 h' : '3 h, ou 6 h depois de 6 dias'}).</li>` : '') +
      (R.amostras_por_dia ? `<li>WRF: máximo de ${R.amostras_por_dia} amostras horárias por dia.</li>` : '') +
      (idx > 0 ? '<li>Esta não é a rodada mais recente da lista.</li>' : '') +
      (atrasada ? `<li class="warn">Atenção: rodada de ${Math.round(idade)} h atrás. ${detalheStatus()}</li>` : '') +
      (!atrasada && S.indice.status && S.indice.status[S.modelo] && S.indice.status[S.modelo].resultado === 'erro' ? `<li class="warn">O robô teve erro na última tentativa (os dados mostrados continuam válidos). ${detalheStatus()}</li>` : '') + '</ul>', atrasada ? 'aviso' : '');
  }
  const dataHoraBR = iso => { const d = new Date(iso); return isNaN(d) ? '—' : d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: 'numeric', minute: '2-digit' }); };
  function st(h, tipo) { const e = $('tpStatus'); e.innerHTML = h; e.className = 'stbox' + (tipo ? ' ' + tipo : ''); }
  function limpar() { S.R = null; S.calc = null; S.cache = {}; [$('tpIni'), $('tpFim')].forEach(e => { e.innerHTML = ''; e.disabled = true; }); desenhar(); }

  /* ---------------- cálculo (núcleo do kit: produto_temperatura.produtos) ---------------- */
  function mesRef() { return S.R ? +S.R.datas[S.ini].slice(5, 7) : 12; }
  function calcular() {
    const R = S.R, N = S.N, n = R.grade.nlat * R.grade.nlon, dias = [];
    for (let i = S.ini; i <= S.fim; i++) {
      const t = R.campos[i], nm = N.campos[+R.datas[i].slice(5, 7)], d = new Float64Array(n);
      for (let k = 0; k < n; k++) d[k] = t[k] - nm[k];
      dias.push({ data: R.datas[i], t, d, mes: +R.datas[i].slice(5, 7) });
    }
    const pt = new Float64Array(n), pd = new Float64Array(n), dt = new Float64Array(n), dd = new Float64Array(n), qt = new Int16Array(n), qd = new Int16Array(n);
    for (let k = 0; k < n; k++) {
      let a = -Infinity, b = -Infinity, ca = 0, cb = 0, ok = true, ia = -1, ib = -1;
      for (let j = 0; j < dias.length; j++) {
        const t = dias[j].t[k], d = dias[j].d[k];
        if (!isFinite(t) || !isFinite(d)) { ok = false; break; }
        if (t > a) { a = t; ia = j; } if (d > b) { b = d; ib = j; }
        if (t >= S.limT) ca++; if (d >= S.limD) cb++;
      }
      pt[k] = ok ? a : NaN; pd[k] = ok ? b : NaN; dt[k] = ok ? ca : NaN; dd[k] = ok ? cb : NaN; qt[k] = ok ? ia : -1; qd[k] = ok ? ib : -1;
    }
    S.calc = { dias, pico_t: pt, pico_d: pd, dias_t: dt, dias_d: dd, quando_t: qt, quando_d: qd, n: dias.length };
    S.cache = {};
    S.calc.meso = estatMeso();
    S.calc.extremo = S.calc.meso.reduce((x, y) => (isFinite(y.picoT) && !(y.picoT <= x.v)) ? { v: y.picoT, meso: y.nome, data: y.quandoT } : x, { v: -Infinity, meso: '—', data: '' });
    if (S.dia > S.fim - S.ini) S.dia = 0;
    $('tpDia').innerHTML = dias.map((d, i) => `<option value="${i}">${dataBR(d.data)}</option>`).join('');
    $('tpDia').value = String(S.dia);
    desenhar();
  }

  /* ---------------- grade de desenho (0,025°, como a aba de umidade) ---------------- */
  const W = { A: 0.025, E: -0.025, C: -52.0, F: -13.5 };
  const GW = Math.round((-38.9 - W.C) / W.A) + 1, GH = Math.round((W.F + 24.0) / -W.E) + 1;
  function amostra(m, g, lon, lat, perto) {
    let fx = (lon - g.lon0) / g.dlon, fy = (g.lat0 - lat) / g.dlat;
    fx = Math.max(0, Math.min(g.nlon - 1.000001, fx)); fy = Math.max(0, Math.min(g.nlat - 1.000001, fy));
    if (perto) return m[Math.round(fy) * g.nlon + Math.round(fx)];
    const x = Math.floor(fx), y = Math.floor(fy), tx = fx - x, ty = fy - y, i = y * g.nlon + x;
    const a = m[i], b = m[i + 1], c = m[i + g.nlon], d = m[i + g.nlon + 1];
    if (!(isFinite(a) && isFinite(b) && isFinite(c) && isFinite(d))) return m[Math.round(fy) * g.nlon + Math.round(fx)];
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  }
  function campoExib(chave, m, perto) {
    if (S.cache[chave]) return S.cache[chave];
    const g = S.R.grade, val = new Float32Array(GW * GH);
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) val[y * GW + x] = amostra(m, g, W.C + W.A * x, W.F + W.E * y, perto);
    return (S.cache[chave] = val);
  }
  function classe(v, lim) { let c = 0; while (c < lim.length && v >= lim[c]) c++; return c; }
  const BX = { x0: Math.floor((-51.4 - W.C) / W.A), x1: Math.ceil((-39.5 - W.C) / W.A), y0: Math.floor((-13.9 - W.F) / W.E), y1: Math.ceil((-23.2 - W.F) / W.E) };
  function areas(val, esc) {   // trechos seguidos da mesma faixa viram retângulos (mesmo método da aba de umidade)
    const polys = esc.cores.map(() => []);
    const cl = (x, y) => { if (x < 0 || x >= GW || y < 0 || y >= GH) return -1; const v = val[y * GW + x]; return isFinite(v) ? classe(v, esc.lim) : -1; };
    for (let y = BX.y0; y <= BX.y1; y++) {
      const top = W.F + W.E * (y - 0.5), bot = W.F + W.E * (y + 0.5);
      let x = BX.x0;
      while (x <= BX.x1) {
        const c = cl(x, y); let xe = x;
        while (xe + 1 <= BX.x1 && cl(xe + 1, y) === c) xe++;
        if (c >= 0) { const l = W.C + W.A * (x - 0.5), r = W.C + W.A * (xe + 0.5); polys[c].push([[[l, top], [r, top], [r, bot], [l, bot], [l, top]]]); }
        x = xe + 1;
      }
    }
    return polys.map((pp, i) => pp.length ? { geometry: { type: 'MultiPolygon', coordinates: pp }, fill: esc.cores[i], strokeWidth: 0.15 } : null).filter(Boolean);
  }

  /* ---------------- isolinhas (marching squares; rótulos como na aba de umidade) ---------------- */
  // 22/12/2026 (pedido do Patrick): números sem contorno; a cor sai da cor da legenda onde o número fica:
  // faixa escura -> branco, faixa clara -> preto. Brilho percebido (0,299 R + 0,587 G + 0,114 B), corte em 0,5
  // (mesma conta dos Reservatórios). No rótulo da isolinha vale a mais escura das duas faixas que a linha separa.
  const NUM = { claro: '#ffffff', escuro: '#1a1a1a', corte: 0.5 };
  const ROT_ISO = { tam: 3.3, folga: 0.7 };
  function brilho(hex) { const c = [1, 3, 5].map(i => parseInt(hex.substr(i, 2), 16)); return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255; }
  const corNoFundo = hex => brilho(hex) < NUM.corte ? NUM.claro : NUM.escuro;
  const MM_GRAU = 18.61;
  function andar(ln, k, dir, dist) {
    let acc = 0;
    for (let i = k; dir < 0 ? i > 0 : i < ln.length - 1; i += dir) {
      const a = ln[i], b = ln[i + dir], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (acc + d >= dist) { const t = d ? (dist - acc) / d : 0; return { i: dir < 0 ? i - 1 : i, p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] }; }
      acc += d;
    }
    return null;
  }
  function isolinhas(val, niveis, rotulo, esc) {
    const v = (x, y) => val[y * GW + x], ll = (x, y) => [W.C + W.A * x, W.F + W.E * y];
    const linhas = [], rotulos = [], usados = [];
    const T = { 1: [['l', 't']], 2: [['t', 'r']], 3: [['l', 'r']], 4: [['r', 'b']], 5: [['l', 't'], ['r', 'b']], 6: [['t', 'b']], 7: [['l', 'b']],
      8: [['b', 'l']], 9: [['b', 't']], 10: [['t', 'r'], ['b', 'l']], 11: [['b', 'r']], 12: [['r', 'l']], 13: [['r', 't']], 14: [['t', 'l']] };
    for (const nv of niveis) {
      const segs = [];
      for (let y = BX.y0; y < BX.y1; y++) for (let x = BX.x0; x < BX.x1; x++) {
        const a = v(x, y), b = v(x + 1, y), c = v(x + 1, y + 1), d = v(x, y + 1);
        if (!(isFinite(a) && isFinite(b) && isFinite(c) && isFinite(d))) continue;
        const idx = (a >= nv) | ((b >= nv) << 1) | ((c >= nv) << 2) | ((d >= nv) << 3);
        if (idx === 0 || idx === 15) continue;
        const ed = {
          t: () => ({ k: `h${x},${y}`, p: ll(x + (nv - a) / (b - a), y) }),
          r: () => ({ k: `v${x + 1},${y}`, p: ll(x + 1, y + (nv - b) / (c - b)) }),
          b: () => ({ k: `h${x},${y + 1}`, p: ll(x + (nv - d) / (c - d), y + 1) }),
          l: () => ({ k: `v${x},${y}`, p: ll(x, y + (nv - a) / (d - a)) })
        };
        T[idx].forEach(([p, q]) => segs.push([ed[p](), ed[q]()]));
      }
      const porPonta = new Map(); segs.forEach((s, i) => s.forEach(e => { if (!porPonta.has(e.k)) porPonta.set(e.k, []); porPonta.get(e.k).push(i); }));
      const usado = new Uint8Array(segs.length), texto = rotulo(nv);
      const cb = esc.cores[classe(nv - 1e-6, esc.lim)], cc = esc.cores[classe(nv, esc.lim)];
      const corRot = corNoFundo(brilho(cb) < brilho(cc) ? cb : cc);   // a mais escura das duas faixas
      for (let i = 0; i < segs.length; i++) {
        if (usado[i]) continue;
        usado[i] = 1;
        const pts = [segs[i][0], segs[i][1]];
        const crescer = fim => {
          for (;;) {
            const e = fim ? pts[pts.length - 1] : pts[0];
            const j = (porPonta.get(e.k) || []).find(k => !usado[k]);
            if (j == null) return;
            usado[j] = 1;
            const prox = segs[j][0].k === e.k ? segs[j][1] : segs[j][0];
            if (fim) pts.push(prox); else pts.unshift(prox);
          }
        };
        crescer(true); crescer(false);
        const ln = pts.map(e => e.p), cortes = [];
        if (ln.length >= 60) {
          const meio = Math.floor(ln.length / 2), cand = [meio];
          for (let k = 40; meio - k >= 20 || meio + k < ln.length - 20; k += 40) { if (meio - k >= 20) cand.push(meio - k); if (meio + k < ln.length - 20) cand.push(meio + k); }
          const aceitos = [];
          for (const k of cand) {
            if (aceitos.some(j => Math.abs(j - k) < 200)) continue;
            const [lo, la] = ln[k];
            if (![[0, 0], [0.18, 0], [-0.18, 0], [0, 0.12], [0, -0.12]].every(([p, q]) => dentroMG(lo + p, la + q)) || usados.some(([p, q]) => Math.hypot(p - lo, q - la) < 0.8)
                || pertoDivisa(lo, la, 0.15) || cidades().some(c => Math.abs(c.lon - lo) < 0.55 && la > c.lat - 0.32 && la < c.lat + 0.2)) continue;
            const meiaVao = (texto.length * 0.556 * ROT_ISO.tam / 2 + ROT_ISO.folga) / MM_GRAU;
            const ini = andar(ln, k, -1, meiaVao), fim = andar(ln, k, 1, meiaVao);
            if (!ini || !fim) continue;
            const p = ln[Math.max(0, k - 4)], q = ln[Math.min(ln.length - 1, k + 4)];
            let ang = Math.atan2(-(q[1] - p[1]), q[0] - p[0]) * 180 / Math.PI;
            if (ang > 90) ang -= 180; else if (ang < -90) ang += 180;
            usados.push([lo, la]); aceitos.push(k); cortes.push({ ini, fim });
            rotulos.push({ lon: lo, lat: la, texto, angulo: +ang.toFixed(1), tamanho: ROT_ISO.tam, cor: corRot, opacidade: 1, halo: false });
          }
        }
        cortes.sort((a, b) => a.ini.i - b.ini.i);
        let de = { i: 0, p: ln[0] };
        for (const c of cortes) {
          if (c.ini.i < de.i) continue;
          linhas.push([de.p, ...ln.slice(de.i + 1, c.ini.i + 1), c.ini.p]);
          de = c.fim;
        }
        linhas.push([de.p, ...ln.slice(de.i + 1)]);
      }
    }
    return { linhas, rotulos };
  }

  /* ---------------- valores em pontos (mesmo estilo dos rótulos das isolinhas, sempre na horizontal) ---------------- */
  const VAL = { tam: 3.5, passoLon: 1.3, passoLat: 1.05 };
  let PONTOS = null;
  function pontosValores() {   // malha intercalada dentro de MG, longe das divisas e do nome das cidades (fixa: calculada uma vez)
    if (PONTOS) return PONTOS;
    const out = [];
    for (let i = 0, lat = -14.45; lat >= -22.85; lat -= VAL.passoLat, i++) {
      for (let lon = -51.1 + (i % 2 ? VAL.passoLon / 2 : 0); lon <= -39.6; lon += VAL.passoLon) {
        if (![[0, 0], [0.2, 0], [-0.2, 0], [0, 0.13], [0, -0.13]].every(([p, q]) => dentroMG(lon + p, lat + q))) continue;
        if (pertoDivisa(lon, lat, 0.12)) continue;
        if (cidades().some(c => Math.abs(c.lon - lon) < 0.5 && lat > c.lat - 0.3 && lat < c.lat + 0.18)) continue;
        out.push([+lon.toFixed(3), +lat.toFixed(3)]);
      }
    }
    return (PONTOS = out);
  }
  function valoresPontos(campo, esc, fmt, perto, evitar) {
    const g = S.R.grade, out = [];
    for (const [lon, lat] of pontosValores()) {
      if ((evitar || []).some(r => Math.abs(r.lon - lon) < 0.45 && Math.abs(r.lat - lat) < 0.25)) continue;   // não cobre o rótulo de uma isolinha
      const v = amostra(campo, g, lon, lat, perto);
      if (!isFinite(v)) continue;
      out.push({ lon, lat, texto: fmt(v), angulo: 0, tamanho: VAL.tam, cor: corNoFundo(esc.cores[classe(v, esc.lim)]), opacidade: 1, halo: false });
    }
    return out;
  }

  /* ---------------- mesorregiões e cidades ---------------- */
  const MESOS = () => (window.MESO_UR ? window.MESO_UR.features : []);
  function dentro(lon, lat, geom) {
    const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
    let ins = false;
    for (const poly of polys) for (const ring of poly) {
      for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) {
        const [xi, yi] = ring[i], [xk, yk] = ring[k];
        if ((yi > lat) !== (yk > lat) && lon < (xk - xi) * (lat - yi) / (yk - yi) + xi) ins = !ins;
      }
    }
    return ins;
  }
  function pertoDivisa(lon, lat, d) {
    for (const f of MESOS()) for (const poly of (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates)) for (const ring of poly) {
      for (let i = 1; i < ring.length; i++) {
        const [x1, y1] = ring[i - 1], [x2, y2] = ring[i], dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy;
        const t = L ? Math.max(0, Math.min(1, ((lon - x1) * dx + (lat - y1) * dy) / L)) : 0;
        if (Math.hypot(lon - x1 - t * dx, lat - y1 - t * dy) < d) return true;
      }
    }
    return false;
  }
  function dentroMG(lon, lat) { return MESOS().some(f => dentro(lon, lat, f.geometry)); }
  let CID = null;
  function cidades() {
    if (CID) return CID;
    const fs = (window.CIDADES && window.CIDADES.features) || [];
    return (CID = fs.map(f => ({ nome: f.properties.NM_LOCAL_1 || f.properties.NM_MUNICIP || '', lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }))
      .filter(c => c.nome && isFinite(c.lon) && isFinite(c.lat)));
  }
  const CEL_MESO = {};
  function celulasMeso(g) {   // centros das células do modelo dentro de cada mesorregião (como sugere o kit)
    const ch = [g.lat0, g.lon0, g.dlat, g.nlat, g.nlon].join(',');
    if (CEL_MESO[ch]) return CEL_MESO[ch];
    return (CEL_MESO[ch] = MESOS().map(f => {
      const pts = []; (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).forEach(p => p[0].forEach(c => pts.push(c)));
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      const ix0 = Math.max(0, Math.floor((Math.min(...xs) - g.lon0) / g.dlon)), ix1 = Math.min(g.nlon - 1, Math.ceil((Math.max(...xs) - g.lon0) / g.dlon));
      const iy0 = Math.max(0, Math.floor((g.lat0 - Math.max(...ys)) / g.dlat)), iy1 = Math.min(g.nlat - 1, Math.ceil((g.lat0 - Math.min(...ys)) / g.dlat));
      const cel = [];
      for (let y = iy0; y <= iy1; y++) for (let x = ix0; x <= ix1; x++) if (dentro(g.lon0 + g.dlon * x, g.lat0 - g.dlat * y, f.geometry)) cel.push(y * g.nlon + x);
      if (!cel.length) {   // mesorregião menor que a célula: usa a célula mais próxima do centro
        const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
        cel.push(Math.round((g.lat0 - cy) / g.dlat) * g.nlon + Math.round((cx - g.lon0) / g.dlon));
      }
      return { nome: f.properties.name, cel };
    }));
  }
  function estatMeso() {
    const C = S.calc;
    return celulasMeso(S.R.grade).map(({ nome, cel }) => {
      let picoT = -Infinity, picoD = -Infinity, iT = -1, iD = -1, maxDT = -Infinity, maxDD = -Infinity, comT = 0, comD = 0, val = 0;
      for (const i of cel) {
        if (!isFinite(C.pico_t[i])) continue;
        val++;
        if (C.pico_t[i] > picoT) { picoT = C.pico_t[i]; iT = C.quando_t[i]; }
        if (C.pico_d[i] > picoD) { picoD = C.pico_d[i]; iD = C.quando_d[i]; }
        if (C.dias_t[i] > maxDT) maxDT = C.dias_t[i];
        if (C.dias_d[i] > maxDD) maxDD = C.dias_d[i];
        if (C.dias_t[i] > 0) comT++; if (C.dias_d[i] > 0) comD++;
      }
      return { nome, celulas: cel.length, validas: val, picoT: val ? picoT : NaN, quandoT: iT >= 0 ? C.dias[iT].data : '', picoD: val ? picoD : NaN, quandoD: iD >= 0 ? C.dias[iD].data : '',
        maxDT: val ? maxDT : NaN, maxDD: val ? maxDD : NaN, fracT: val ? comT / val : NaN, fracD: val ? comD / val : NaN };
    });
  }

  /* ---------------- mapas ---------------- */
  const limTxt = () => num(S.limT, S.limT % 1 ? 1 : 0);
  const limDTxt = () => (S.limD > 0 ? '+' : '') + num(S.limD, S.limD % 1 ? 1 : 0);
  function mesesTxt() {
    const ms = [...new Set(S.calc.dias.map(d => d.mes))];
    return ms.map(m => MESES[m - 1]).join(' e ');
  }
  function opMapa(tipo, iDia) {
    const C = S.calc, R = S.R, M = MODELOS[S.modelo], per = periodoTxt(C.dias[0].data, C.dias[C.n - 1].data);
    const iso = ISO[S.iso] || ISO.kit;
    let campo, esc, titulo, val, niveis = [], rot = v => fmtInt(v), chave, perto = false, validade = `VÁLIDO: ${per} (dia local)`;
    if (tipo === 'pico_t') { campo = C.pico_t; esc = ESC_TMAX; titulo = `Maior temperatura máxima prevista no período (°C) - ${per}`; niveis = iso.tmax; }
    else if (tipo === 'pico_d') { campo = C.pico_d; esc = ESC_DESV; titulo = `Maior desvio da Tmax em relação à normal de ${mesesTxt()} (°C) - ${per}`; niveis = iso.desv; rot = fmtSin; }
    else if (tipo === 'dias_t') { campo = C.dias_t; esc = escDias(C.n); titulo = `Nº de dias com Tmax ≥ ${limTxt()} °C - ${per}`; perto = true; }
    else if (tipo === 'dias_d') { campo = C.dias_d; esc = escDias(C.n); titulo = `Nº de dias com desvio da Tmax ≥ ${limDTxt()} °C - ${per}`; perto = true; }
    else {
      const d = C.dias[iDia]; validade = `VÁLIDO: ${dataBR(d.data)} (dia local)`;
      if (tipo === 'dia_t') { campo = d.t; esc = ESC_TMAX; titulo = `Temperatura máxima prevista (°C) - ${dataBR(d.data)}`; niveis = iso.tmax; }
      else { campo = d.d; esc = ESC_DESV; titulo = `Desvio da Tmax em relação à normal de ${MESES[d.mes - 1]} (°C) - ${dataBR(d.data)}`; niveis = iso.desv; rot = fmtSin; }
    }
    chave = tipo + (tipo.startsWith('dia_') ? iDia : '') + '|' + S.limT + '|' + S.limD;
    val = campoExib(chave, campo, perto);
    const op = {
      titulo, textoValidade: validade,
      credito: `Fonte de dados: ${M.credito} (rodada ${rodadaTxt(R.rodada_utc)}); normais INMET 1991-2020 - SIMGE/IGAM, ${R.datas[0].slice(0, 4)}`,
      fundo: '', areas: areas(val, esc),
      legenda: esc.labels.map((l, i) => ({ fill: esc.cores[i], label: l })),
      cidades: $('tpCidades').checked ? cidades() : []
    };
    if (niveis.length) {
      const ck = 'iso|' + chave + '|' + S.iso;
      const I = S.cache[ck] || (S.cache[ck] = isolinhas(val, niveis, rot, esc));
      op.isolinhas = [{ linhas: I.linhas, stroke: '#2b2b2b', width: 0.18, opacity: 0.6 }];
      op.rotulosIso = I.rotulos;
    }
    const ehDias = tipo === 'dias_t' || tipo === 'dias_d';
    if (S.valores === 'todos' || (S.valores === 'dias' && ehDias)) {
      const fmt = ehDias ? v => String(Math.round(v)) : (esc === ESC_DESV ? v => sinal(Math.round(v) || 0) : v => String(Math.round(v)));
      op.rotulosIso = (op.rotulosIso || []).concat(valoresPontos(campo, esc, fmt, perto, op.rotulosIso));
    }
    return op;
  }
  function vistaAtual() { return S.vista === 'sint' ? null : S.vista; }
  function img(op) { const i = new Image(); i.alt = op.titulo; i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(LayoutMapa.svg(op)); return i; }
  function desenhar() {
    const el = $('tpMapa'), ok = !!(S.calc && window.LayoutMapa);
    $('tpDiaBox').hidden = !(S.vista === 'dia_t' || S.vista === 'dia_d');
    $('tpPng').disabled = !ok || S.vista === 'sint';
    ['tpPrancha', 'tpCsv', 'previewBtn'].forEach(id => $(id).disabled = !ok);
    $('tpPngDica').hidden = !(ok && S.vista === 'sint');
    tabela();
    if (!S.calc) { el.className = 'folha-mapa'; el.innerHTML = '<div class="vazio">Sem dados para desenhar o mapa.</div>'; return; }
    if (!window.LayoutMapa) { el.innerHTML = '<div class="vazio">Não foi possível carregar o layout do mapa. Recarregue a página.</div>'; return; }
    el.innerHTML = '';
    if (S.vista === 'sint') {
      el.className = 'tpGrade';
      ['pico_t', 'pico_d', 'dias_t', 'dias_d'].forEach(t => {
        const b = document.createElement('div'); b.className = 'tpMini folha-mapa';
        b.appendChild(img(opMapa(t)));
        el.appendChild(b);
      });
    } else {
      el.className = 'folha-mapa';
      el.appendChild(img(opMapa(S.vista, S.dia)));
    }
  }

  /* ---------------- prévia: todos os mapas em ordem, com rolagem ---------------- */
  function previa() {
    if (!S.calc) return;
    const daily = S.vista === 'dia_t' || S.vista === 'dia_d';
    const lista = daily ? S.calc.dias.map((d, i) => [S.vista, i]) : ['pico_t', 'pico_d', 'dias_t', 'dias_d'].map(t => [t, 0]);
    let m = $('tpPreviaTela');
    if (!m) {
      m = document.createElement('div'); m.id = 'tpPreviaTela'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-label', 'Prévia dos mapas');
      m.innerHTML = '<div class="tpPvCaixa"><div class="tpPvTopo"><span data-titulo></span><button type="button" data-fechar class="btn">Fechar</button></div><div class="tpPvLista" data-lista></div></div>';
      m.addEventListener('click', e => { if (e.target === m || e.target.hasAttribute('data-fechar')) fecharPrevia(); });
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && m.style.display === 'flex') fecharPrevia(); });
      document.body.appendChild(m);
    }
    m.querySelector('[data-titulo]').textContent = daily ? `Prévia: ${VISTAS[S.vista].replace('Dia a dia · ', '')}, dia a dia (${lista.length} mapas)` : 'Prévia: síntese do período (4 mapas)';
    const caixa = m.querySelector('[data-lista]'); caixa.innerHTML = '';
    lista.forEach(([t, i], k) => {
      const f = document.createElement('figure'), op = opMapa(t, i);
      f.appendChild(img(op));
      const c = document.createElement('figcaption'); c.textContent = `${k + 1} de ${lista.length} · ${op.titulo}`; f.appendChild(c);
      caixa.appendChild(f);
    });
    m.style.display = 'flex'; caixa.scrollTop = 0; document.body.style.overflow = 'hidden';
    m.querySelector('[data-fechar]').focus();
  }
  function fecharPrevia() { const m = $('tpPreviaTela'); if (m) m.style.display = 'none'; document.body.style.overflow = ''; }

  /* ---------------- tabela ---------------- */
  function tabela() {
    const C = S.calc;
    $('tpMesoHead').innerHTML = `<tr><th rowspan="2">Mesorregião</th><th colspan="2" class="c">Maior Tmax</th><th colspan="2" class="c">Maior desvio da normal</th>` +
      `<th colspan="2" class="c">Dias com Tmax ≥ ${S.calc ? limTxt() : '35'} °C</th><th colspan="2" class="c">Dias com desvio ≥ ${S.calc ? limDTxt() : '+5'} °C</th></tr>` +
      '<tr><th class="c">°C</th><th class="c">Dia</th><th class="c">°C</th><th class="c">Dia</th><th class="c">Máximo</th><th class="c">% da área</th><th class="c">Máximo</th><th class="c">% da área</th></tr>';
    if (!C) { $('tpMesoBody').innerHTML = '<tr><td colspan="9" class="small">Sem dados.</td></tr>'; return; }
    const dn = escDias(C.n);
    const sw = (v, e) => isFinite(v) ? `<span class="sw" style="background:${e.cores[classe(v, e.lim)]}"></span>` : '';
    const pc = v => isFinite(v) ? Math.round(v * 100) + ' %' : '—';
    $('tpMesoBody').innerHTML = C.meso.map(m => `<tr><td>${esc(m.nome)}</td><td class="c">${sw(m.picoT, ESC_TMAX)}${num(m.picoT)}</td><td class="c">${m.quandoT ? ddmm(m.quandoT) : '—'}</td>` +
      `<td class="c">${sw(m.picoD, ESC_DESV)}${sinal(m.picoD, 1)}</td><td class="c">${m.quandoD ? ddmm(m.quandoD) : '—'}</td>` +
      `<td class="c">${sw(m.maxDT, dn)}${isFinite(m.maxDT) ? m.maxDT : '—'}</td><td class="c">${pc(m.fracT)}</td><td class="c">${sw(m.maxDD, dn)}${isFinite(m.maxDD) ? m.maxDD : '—'}</td><td class="c">${pc(m.fracD)}</td></tr>`).join('');
  }

  /* ---------------- arquivos (saem pela ponte: OPÇÕES DE SALVAMENTO) ---------------- */
  function baixar(nome, blob) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }
  const tag = () => `${S.calc.dias[0].data.replace(/-/g, '')}_a_${S.calc.dias[S.calc.n - 1].data.replace(/-/g, '')}_${MODELOS[S.modelo].nome}_${S.R.rodada_utc.slice(0, 13).replace(/[-T]/g, '')}Z`;
  const NOMES_ARQ = { pico_t: 'MaiorTmax', pico_d: 'MaiorDesvio', dias_t: 'DiasTmax', dias_d: 'DiasDesvio', dia_t: 'Tmax', dia_d: 'Desvio' };
  async function ocupado(id, txt, fn) {
    const b = $(id), t = b.textContent; b.disabled = true; b.textContent = txt;
    try { await fn(); } catch (e) { st($('tpStatus').innerHTML + `<div class="warn">Não foi possível gerar o arquivo: ${esc(e.message)}</div>`); }
    finally { b.textContent = t; desenhar(); }
  }
  function png() {
    const v = vistaAtual(); if (!v || !S.calc) return;
    return ocupado('tpPng', 'Gerando PNG…', async () => {
      const nome = v.startsWith('dia_') ? `${NOMES_ARQ[v]}_${S.calc.dias[S.dia].data.replace(/-/g, '')}_${MODELOS[S.modelo].nome}_${S.R.rodada_utc.slice(0, 13).replace(/[-T]/g, '')}Z` : `${NOMES_ARQ[v]}_${tag()}`;
      baixar(`AltasTemperaturas_${nome}.png`, await LayoutMapa.png(opMapa(v, S.dia)));
    });
  }
  function prancha() {
    if (!S.calc) return;
    return ocupado('tpPrancha', 'Gerando prancha…', async () => {
      const cs = [];
      for (const t of ['pico_t', 'pico_d', 'dias_t', 'dias_d']) cs.push(await LayoutMapa.canvas(opMapa(t), 150));
      const w = cs[0].width, h = cs[0].height, topo = 230, base = 170, m = 20;
      const c = document.createElement('canvas'); c.width = 2 * w + 3 * m; c.height = topo + 2 * h + m + base;
      const x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
      x.fillStyle = '#16324f'; x.font = '700 70px Barlow, Arial, sans-serif'; x.fillText('Altas temperaturas | Síntese do período', m + 10, 95);
      x.fillStyle = '#3d5166'; x.font = '500 42px Barlow, Arial, sans-serif';
      const C = S.calc, est = S.N.estacoes && S.N.estacoes[mesRef() - 1];
      x.fillText(`${periodoTxt(C.dias[0].data, C.dias[C.n - 1].data)} • ${MODELOS[S.modelo].nome} ${rodadaTxt(S.R.rodada_utc)} • Normal mensal INMET 1991–2020 • Limiares: Tmax ≥ ${limTxt()} °C e desvio ≥ ${limDTxt()} °C`, m + 10, 170);
      cs.forEach((k, i) => x.drawImage(k, m + (i % 2) * (w + m), topo + Math.floor(i / 2) * (h + m)));
      x.fillStyle = '#4a5a6a'; x.font = '400 30px Barlow, Arial, sans-serif';
      const y0 = topo + 2 * h + m + 45;
      x.fillText(`Tmax diária estimada no dia local (UTC−3). Normais mensais por IDW (12 vizinhos${est ? `; ${est.dominio} estações no domínio, ${est.mg} em MG` : ''}). Sem ajuste de altitude ou de viés do modelo.`, m + 10, y0);
      x.fillText('Indicadores de apoio à análise: não caracterizam onda de calor nem determinam aviso por si só. Fontes: ' + MODELOS[S.modelo].fonte + ', INMET, IBGE. SIMGE/IGAM.', m + 10, y0 + 48);
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      baixar(`AltasTemperaturas_Sintese_${tag()}.png`, blob);
    });
  }
  function csv() {
    if (!S.calc) return;
    const C = S.calc;
    const ls = [['Mesorregião', 'Maior Tmax (°C)', 'Dia da maior Tmax', 'Maior desvio da normal (°C)', 'Dia do maior desvio', `Máximo de dias com Tmax >= ${limTxt()} °C`, '% da área com 1 dia ou mais',
      `Máximo de dias com desvio >= ${limDTxt()} °C`, '% da área com 1 dia ou mais', 'Células do modelo']]
      .concat(C.meso.map(m => [m.nome, num(m.picoT, 1), m.quandoT ? dataBR(m.quandoT) : '', num(m.picoD, 1), m.quandoD ? dataBR(m.quandoD) : '', isFinite(m.maxDT) ? m.maxDT : '',
        isFinite(m.fracT) ? Math.round(m.fracT * 100) : '', isFinite(m.maxDD) ? m.maxDD : '', isFinite(m.fracD) ? Math.round(m.fracD * 100) : '', m.validas]));
    ls.push([]); ls.push([`Modelo: ${MODELOS[S.modelo].longo}; rodada ${S.R.rodada_utc}; período ${periodoTxt(C.dias[0].data, C.dias[C.n - 1].data)} (dia local, UTC-3); normal mensal INMET 1991-2020 por IDW.`]);
    const txt = '\ufeff' + ls.map(l => l.map(v => /[;"\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : v).join(';')).join('\r\n');
    baixar(`AltasTemperaturas_mesorregioes_${tag()}.csv`, new Blob([txt], { type: 'text/csv;charset=utf-8' }));
  }

  /* ---------------- tela ---------------- */
  function lerLimiar(id, padrao, min, max) {
    const v = parseFloat(String($(id).value).replace(',', '.'));
    if (!isFinite(v) || v < min || v > max) { $(id).value = String(padrao).replace('.', ','); return padrao; }
    return v;
  }
  function iniciar() {
    if (!$('abaTemp')) return;
    $('tpLoad').addEventListener('click', () => { S.indice = null; S.rodadas = {}; carregarIndice(); });
    $('tpModelo').addEventListener('change', e => { S.modelo = e.target.value; preencherRodadas(); abrirRodada(); });
    $('tpRodada').addEventListener('change', e => { S.rodada = e.target.value; abrirRodada(); });
    const periodo = e => {   // início depois do fim: o outro campo acompanha o que foi mudado
      let a = +$('tpIni').value, b = +$('tpFim').value;
      if (b < a) { if (e && e.target === $('tpIni')) b = a; else a = b; $('tpIni').value = a; $('tpFim').value = b; }
      S.ini = a; S.fim = b; calcular(); statusRodada();
    };
    $('tpIni').addEventListener('change', periodo); $('tpFim').addEventListener('change', periodo);
    const limiares = () => { S.limT = lerLimiar('tpLimT', 35, 0, 50); S.limD = lerLimiar('tpLimD', 5, -10, 20); if (S.R) calcular(); };
    $('tpLimT').addEventListener('change', limiares); $('tpLimD').addEventListener('change', limiares);
    $('tpVista').innerHTML = Object.keys(VISTAS).map(k => `<option value="${k}">${VISTAS[k]}</option>`).join('');
    $('tpVista').addEventListener('change', e => { S.vista = e.target.value; desenhar(); });
    $('tpDia').addEventListener('change', e => { S.dia = +e.target.value; desenhar(); });
    $('tpIso').innerHTML = Object.keys(ISO).map(k => `<option value="${k}"${k === S.iso ? ' selected' : ''}>${ISO[k].nome}</option>`).join('');
    $('tpIso').addEventListener('change', e => { S.iso = e.target.value; gravarLocal('tpIso', S.iso); desenhar(); });
    $('tpCidades').addEventListener('change', desenhar);
    $('tpValores').innerHTML = Object.keys(VALORES).map(k => `<option value="${k}"${k === S.valores ? ' selected' : ''}>${VALORES[k]}</option>`).join('');
    $('tpValores').addEventListener('change', e => { S.valores = e.target.value; gravarLocal('tpValores', S.valores); desenhar(); });
    $('tpPng').addEventListener('click', png);
    $('tpPrancha').addEventListener('click', prancha);
    $('tpCsv').addEventListener('click', csv);
    $('previewBtn').addEventListener('click', previa);
    desenhar();
    carregarIndice();
  }
  window.AltasTemperaturas = { _S: S, opMapa: (t, d) => S.calc ? opMapa(t, d || 0) : null, calcular: () => S.R && calcular(), ESC_TMAX, ESC_DESV, escDias };   // para conferência no console
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();

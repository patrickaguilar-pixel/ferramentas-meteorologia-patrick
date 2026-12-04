/*
 * Curto Prazo v0.3 (04/12/2026): ECMWF IFS 0,25° e 0,1° e MONAN 10 km, além de GFS e WRF; 4º dia (96 h);
 *   visão "Intervalo" (escolher o dia inicial e o final, ex.: aviso de 05 a 08); comparar quaisquer 2 modelos;
 *   título do mapa com as datas (o modelo fica só nos créditos).
 * Curto Prazo v0.2 (06/11/2026): vista "Por dia" (Dia 1, Dia 2, Dia 3 separados) além do "Acumulado" (24/48/72 h).
 * Curto Prazo v0.1 (06/11/2026) — chuva prevista 24 h / 48 h / 72 h, GFS e WRF (CPTEC), SIMGE/IGAM
 *
 * Lê curto-prazo/dados/<modelo>.json (gerados pelo GitHub Actions, scripts/baixar_curto_prazo.py) e usa a
 * MESMA rotina para todos os modelos:
 *   - janela 09h às 09h, hora local (12Z–12Z) da rodada 00Z;
 *   - o JSON traz os acumulados desde as 09h do dia da rodada (24, 48, 72 e 96 h). Qualquer período de
 *     dias inteiros sai da diferença entre dois acumulados: do dia a ao dia b = acum(b) − acum(a − 1);
 *   - os dias são DATAS: se um modelo estiver numa rodada anterior, o mesmo dia é lido mais adiante na
 *     rodada dele (enquanto couber nos 4 dias), e a tela avisa;
 *   - grade de exibição comum de 0,05° (interpolação bilinear na grade de cada modelo);
 *   - mesma escala (12 faixas) e mesmo layout de mapa (assets/layout-mapa.js);
 *   - mesorregiões: faixa predominante e maior faixa local na grade comum + máximo em mm;
 *   - 25 cidades: interpolação bilinear na grade original de cada modelo.
 */
(function () {
  'use strict';
  /* ---------------- escala (mesma das 12 faixas; trocar aqui muda tudo) ---------------- */
  const ESCALA = {
    nome: '12 faixas',
    lim: [10, 20, 30, 40, 50, 60, 70, 80, 100, 150, 200],
    labels: ['0 - 10', '10 - 20', '20 - 30', '30 - 40', '40 - 50', '50 - 60', '60 - 70', '70 - 80', '80 - 100', '100 - 150', '150 - 200', '> 200'],
    cores: ['#f7fbff', '#e1eff7', '#c3dff0', '#9ecce5', '#74b5d7', '#4c9bc8', '#2b7eb6', '#16629a', '#0a4b7c', '#063a62', '#042a45', '#021b2e']
  };
  if (ESCALA.labels.length !== ESCALA.cores.length || ESCALA.lim.length !== ESCALA.labels.length - 1) throw new Error('escala inconsistente');
  // ordem dos botões e das colunas das tabelas
  const MODELOS = {
    // fonte: partes do crédito do mapa, uma por linha (o layout quebra em " · ")
    gfs: { nome: 'GFS', curto: 'GFS', sub: '0,25°', fonte: ['Modelo GFS 0,25° - NCEP/NOAA'], res: '0,25° (~27 km)' },
    ecmwf: { nome: 'ECMWF', curto: 'ECMWF', sub: '0,25°', fonte: ['Modelo ECMWF IFS 0,25°', 'Dados abertos ECMWF - CC BY 4.0'], res: '0,25° (~27 km)' },
    ecmwf01: { nome: 'ECMWF 0,1°', curto: 'ECMWF', sub: '0,1°', fonte: ['Modelo ECMWF IFS 0,1° (~9 km)', 'Dados abertos ECMWF - CC BY 4.0'], res: '0,1° (~9 km)' },
    monan: { nome: 'MONAN', curto: 'MONAN', sub: '10 km', fonte: ['Modelo MONAN 10 km - CPTEC/INPE'], res: '10 km' },
    wrf: { nome: 'WRF', curto: 'WRF', sub: '7 km', fonte: ['Modelo WRF 7 km - CPTEC/INPE'], res: '7 km' }
  };
  const IDS = Object.keys(MODELOS);
  const NDIAS = 4;                                  // 09h D a 09h D+4
  const ACUM = ['24h', '48h', '72h', '96h'];        // acumulados no JSON (dia 1 a n)
  const DIR = (window.BASE_DADOS || '../') + 'curto-prazo/dados/';
  const GRADE_EXIB = { A: 0.05, E: -0.05, C: -52.0, F: -13.5 };   // mesma grade de 0,05° usada no GFS de Reservatórios
  const MEM = 'curtoPrazo.v3';
  const S = { dados: {}, status: null, modo: 'dia', per: [1, 1], vista: 'gfs', cmp: ['gfs', 'wrf'], base: null, exib: {}, ops: {} };
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, c = 1) => (v == null || !isFinite(v)) ? '—' : v.toFixed(c).replace('.', ',');

  /* ---------------- leitura e conferência dos JSON ---------------- */
  function validar(j, m) {
    const erro = t => { throw new Error(MODELOS[m].nome + ': ' + t); };
    if (!j || typeof j !== 'object') erro('arquivo vazio');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(j.data_ciclo || ''))) erro('data da rodada inválida');
    const g = j.grade;
    if (!g || ![g.lat0, g.lon0, g.dlat, g.dlon, g.nlat, g.nlon].every(v => typeof v === 'number' && isFinite(v))) erro('grade inválida');
    if (!(g.dlat > 0 && g.dlat < 1 && g.dlon > 0 && g.dlon < 1 && g.nlat > 2 && g.nlon > 2 && g.nlat < 2000 && g.nlon < 2000)) erro('grade fora do esperado');
    if (g.lon0 > -45 || g.lon0 + g.dlon * (g.nlon - 1) < -42 || g.lat0 < -17 || g.lat0 - g.dlat * (g.nlat - 1) > -20) erro('recorte não cobre Minas Gerais');
    if (!j.produtos) erro('sem produtos');
    let n = 0;   // quantos dias seguidos o arquivo traz (JSON antigo: 3; novo: 4)
    for (const p of ACUM) {
      const pr = j.produtos[p];
      if (!pr) break;
      if (!Array.isArray(pr.mm) || pr.mm.length !== g.nlat) erro(p + ': matriz com número de linhas errado');
      for (const l of pr.mm) {
        if (!Array.isArray(l) || l.length !== g.nlon) erro(p + ': matriz com número de colunas errado');
        for (const v of l) if (typeof v !== 'number' || !isFinite(v) || v < 0 || v > 2000) erro(p + ': valor fora do limite');
      }
      n++;
    }
    if (n < 3) erro('faltam os acumulados de 24, 48 e 72 h');
    j._ndias = n;
    return j;
  }
  async function baixarJson(nome) {
    const r = await fetch(DIR + nome, { cache: 'no-cache' });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(nome + ': HTTP ' + r.status);
    return r.json();
  }
  async function carregar() {
    const b = $('cpLoad'); b.disabled = true; setStatus('Carregando os dados dos modelos…');
    S.dados = {}; S.exib = {};
    const msgs = [];
    try { S.status = await baixarJson('status.json'); } catch (e) { S.status = null; }
    await Promise.all(IDS.map(async m => {
      try {
        const j = await baixarJson(m + '.json');
        if (!j) { msgs.push(`<li><strong>${MODELOS[m].nome}:</strong> ainda não há dados ${detalheStatus(m)}</li>`); return; }
        S.dados[m] = validar(j, m);
        S.exib[m] = {};
      } catch (e) { msgs.push(`<li class="warn">${esc(e.message)}</li>`); }
    }));
    b.disabled = false;
    const ok = IDS.filter(m => S.dados[m]);
    if (!ok.length) { S.base = null; setStatus('<strong>Nenhum modelo disponível.</strong><ul class="cpList">' + msgs.join('') + '</ul>'); desenhar(); return; }
    S.base = ok.map(m => S.dados[m].data_ciclo).sort().pop();   // dia 1 = rodada mais recente
    const linhas = ok.map(m => {
      const j = S.dados[m], off = desloc(m);
      const atras = off > 0 ? ` <span class="warn">— rodada de ${off} dia${off > 1 ? 's' : ''} antes: cobre até o dia ${j._ndias - off}</span>` : '';
      const sem4 = j._ndias < NDIAS ? ' <span class="warn">— arquivo ainda sem o 4º dia</span>' : '';
      return `<li><strong>${MODELOS[m].nome}</strong> (${MODELOS[m].res}): rodada ${dataBR(j.data_ciclo)} ${esc(j.ciclo)}Z · baixado em ${dataHoraBR(j.baixado_em)} · máx. ${ACUM.slice(0, j._ndias).map(p => `${p} ${num(j.produtos[p].max_mm)} mm`).join(' · ')}${atras}${sem4}</li>`;
    });
    setStatus(`<strong>Dados carregados.</strong> Dia 1 = ${dataBR(S.base)} (09h) a ${ddmm(somaDias(S.base, 1))} (09h), hora local; rodada 00Z.<ul class="cpList">` + linhas.concat(msgs).join('') + '</ul>');
    if (S.vista !== 'cmp' && !S.dados[S.vista]) S.vista = ok[0];
    desenhar();
  }
  function detalheStatus(m) {
    const s = S.status && S.status[m];
    if (!s) return '(o processo automático ainda não rodou para este modelo).';
    if (s.resultado === 'aguardando publicação') return `(aguardando a rodada de ${dataBR(s.rodada)} ser publicada).`;
    if (s.resultado === 'erro') return `— última tentativa com erro: ${esc(s.detalhe || '')}`;
    return '';
  }
  function setStatus(h) { $('cpStatus').innerHTML = h; }
  function dataBR(iso) { const p = String(iso || '').slice(0, 10).split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : '—'; }
  function dataHoraBR(iso) { const d = new Date(iso); return isNaN(d) ? '—' : d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); }
  function ddmm(iso) { const p = String(iso).slice(0, 10).split('-'); return p[2] + '/' + p[1]; }
  function somaDias(iso, n) { const d = new Date(String(iso).slice(0, 10) + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function difDias(a, b) { return Math.round((Date.parse(a + 'T12:00:00Z') - Date.parse(b + 'T12:00:00Z')) / 864e5); }

  /* ---------------- períodos: [a, b] = do início do dia a (09h) ao fim do dia b (09h) ---------------- */
  const chave = p => p[0] + '-' + p[1];
  function desloc(m) { return S.base && S.dados[m] ? difDias(S.base, S.dados[m].data_ciclo) : 0; }   // dias que a rodada do modelo está atrás
  function inicioDia(a) { return somaDias(S.base, a - 1); }   // data (09h) em que o dia a começa
  function periodos() {   // botões do modo atual
    if (S.modo === 'dia') return [1, 2, 3, 4].map(k => [k, k]);
    if (S.modo === 'acum') return [1, 2, 3, 4].map(k => [1, k]);
    return [S.per];
  }
  function rotulo(p, curto) {
    if (!S.base) return S.modo === 'acum' ? (24 * p[1]) + ' h' : 'Dia ' + p[0];
    if (p[0] === p[1] && S.modo !== 'acum') return curto ? 'Dia ' + p[0] : `Dia ${p[0]} · ${ddmm(inicioDia(p[0]))}`;
    if (S.modo === 'acum' && p[0] === 1) return (24 * p[1]) + ' h';
    return `${ddmm(inicioDia(p[0]))} a ${ddmm(inicioDia(p[1] + 1))}`;
  }
  function botaoPer(p) {   // duas linhas: "Dia 1" / "04/12" ou "48 h" / "até 06/12"
    if (!S.base) return S.modo === 'acum' ? `${24 * p[1]} h` : `Dia ${p[0]}`;
    if (S.modo === 'acum') return `${24 * p[1]} h<small>até ${ddmm(inicioDia(p[1] + 1))}</small>`;
    return `Dia ${p[0]}<small>${ddmm(inicioDia(p[0]))}</small>`;
  }
  function disponivel(m, p) { const j = S.dados[m]; if (!j) return false; const o = desloc(m); return p[0] + o >= 1 && p[1] + o <= j._ndias; }
  function motivo(m, p) {
    const j = S.dados[m];
    if (!j) return `${MODELOS[m].nome}: sem dados ${detalheStatus(m)}`;
    const o = desloc(m);
    if (o > 0) return `${MODELOS[m].nome}: a rodada disponível (${dataBR(j.data_ciclo)}) só cobre até ${ddmm(somaDias(j.data_ciclo, j._ndias))} 09h.`;
    return `${MODELOS[m].nome}: o arquivo ainda não tem o 4º dia (chega na próxima coleta).`;
  }
  // chuva do período na grade do modelo (mm): acum(b) − acum(a − 1), na rodada do próprio modelo
  function matriz(m, p) {
    const j = S.dados[m], k = 'mm:' + chave(p);
    if (j[k]) return j[k];
    const o = desloc(m), a = p[0] + o, b = p[1] + o;
    const fim = j.produtos[ACUM[b - 1]].mm, ini = a > 1 ? j.produtos[ACUM[a - 2]].mm : null;
    const mm = ini ? fim.map((l, i) => l.map((v, c) => Math.max(0, Math.round((v - ini[i][c]) * 10) / 10))) : fim;
    let mx = 0; for (const l of mm) for (const v of l) if (v > mx) mx = v;
    j[k] = mm; j['max:' + chave(p)] = mx;
    return mm;
  }
  function maximo(m, p) { matriz(m, p); return S.dados[m]['max:' + chave(p)]; }

  /* ---------------- rotina comum a todos os modelos ---------------- */
  function valor(j, mm, lon, lat) {   // bilinear na grade do modelo (linhas do norte para o sul)
    const g = j.grade;
    let fx = (lon - g.lon0) / g.dlon, fy = (g.lat0 - lat) / g.dlat;
    fx = Math.max(0, Math.min(g.nlon - 1.000001, fx)); fy = Math.max(0, Math.min(g.nlat - 1.000001, fy));
    const x = Math.floor(fx), y = Math.floor(fy), tx = fx - x, ty = fy - y;
    return (mm[y][x] * (1 - tx) + mm[y][x + 1] * tx) * (1 - ty) + (mm[y + 1][x] * (1 - tx) + mm[y + 1][x + 1] * tx) * ty;
  }
  const valorEm = (m, p, lon, lat) => valor(S.dados[m], matriz(m, p), lon, lat);
  function classe(v) { let c = 0; while (c < ESCALA.lim.length && v >= ESCALA.lim[c]) c++; return c; }
  function exibicao(m, p) {   // grade comum de 0,05°: valor e classe por célula
    const k = chave(p);
    if (S.exib[m][k]) return S.exib[m][k];
    const W = GRADE_EXIB, gw = Math.round((-38.9 - W.C) / W.A) + 1, gh = Math.round((W.F - (-24.0)) / -W.E) + 1;
    const val = new Float32Array(gw * gh), cls = new Uint8Array(gw * gh), j = S.dados[m], mm = matriz(m, p);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const v = valor(j, mm, W.C + W.A * x, W.F + W.E * y); val[y * gw + x] = v; cls[y * gw + x] = classe(v);
    }
    return (S.exib[m][k] = { val, cls, gw, gh });
  }
  function areas(m, p) {   // trechos seguidos da mesma faixa viram retângulos (mesmo método de Reservatórios)
    const E = exibicao(m, p), W = GRADE_EXIB;
    const x0 = Math.floor((-51.4 - W.C) / W.A), x1 = Math.ceil((-39.5 - W.C) / W.A);
    const y0 = Math.floor((-13.9 - W.F) / W.E), y1 = Math.ceil((-23.2 - W.F) / W.E);
    const polys = ESCALA.labels.map(() => []);
    const cl = (x, y) => (x < 0 || x >= E.gw || y < 0 || y >= E.gh) ? 0 : E.cls[y * E.gw + x];
    for (let y = y0; y <= y1; y++) {
      const top = W.F + W.E * (y - 0.5), bot = W.F + W.E * (y + 0.5);
      let x = x0;
      while (x <= x1) {
        const c = cl(x, y); let xe = x;
        while (xe + 1 <= x1 && cl(xe + 1, y) === c) xe++;
        const l = W.C + W.A * (x - 0.5), r = W.C + W.A * (xe + 0.5);
        polys[c].push([[[l, top], [r, top], [r, bot], [l, bot], [l, top]]]);
        x = xe + 1;
      }
    }
    return polys.map((pp, i) => pp.length ? { geometry: { type: 'MultiPolygon', coordinates: pp }, fill: ESCALA.cores[i], strokeWidth: 0.15 } : null).filter(Boolean);
  }
  function dentro(lon, lat, geom) {
    const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
    let ins = false;
    for (const poly of polys) for (const ring of poly) {   // par-ímpar: buracos funcionam sozinhos
      for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) {
        const [xi, yi] = ring[i], [xk, yk] = ring[k];
        if ((yi > lat) !== (yk > lat) && lon < (xk - xi) * (lat - yi) / (yk - yi) + xi) ins = !ins;
      }
    }
    return ins;
  }
  let MASCARAS = null;   // células da grade comum dentro de cada mesorregião (calculado uma vez)
  function mascaras() {
    if (MASCARAS) return MASCARAS;
    const W = GRADE_EXIB, gw = Math.round((-38.9 - W.C) / W.A) + 1;
    MASCARAS = (window.MESO_CP ? window.MESO_CP.features : []).map(f => {
      const pts = []; (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).forEach(p => p[0].forEach(c => pts.push(c)));
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      const ix0 = Math.floor((Math.min(...xs) - W.C) / W.A), ix1 = Math.ceil((Math.max(...xs) - W.C) / W.A);
      const iy0 = Math.floor((Math.max(...ys) - W.F) / W.E), iy1 = Math.ceil((Math.min(...ys) - W.F) / W.E);
      const cel = [];
      for (let y = iy0; y <= iy1; y++) for (let x = ix0; x <= ix1; x++) if (dentro(W.C + W.A * x, W.F + W.E * y, f.geometry)) cel.push(y * gw + x);
      return { nome: f.properties.name, cel };
    });
    return MASCARAS;
  }
  function estatMeso(m, p) {
    const E = exibicao(m, p);
    return mascaras().map(({ nome, cel }) => {
      const cont = new Array(ESCALA.labels.length).fill(0); let mx = 0, cmax = 0;
      for (const i of cel) { const c = E.cls[i]; cont[c]++; if (c > cmax) cmax = c; if (E.val[i] > mx) mx = E.val[i]; }
      let moda = 0; for (let i = 1; i < cont.length; i++) if (cont[i] > cont[moda]) moda = i;
      return { nome, moda, cmax, mx, n: cel.length };
    });
  }
  function cidades() {
    const fs = (window.CIDADES && window.CIDADES.features) || [];
    return fs.map(f => ({ nome: f.properties.NM_LOCAL_1 || f.properties.NM_MUNICIP || '', lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }))
      .filter(c => c.nome && isFinite(c.lon) && isFinite(c.lat)).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }

  /* ---------------- mapas ---------------- */
  // título: datas do período (o modelo fica nos créditos). Um dia: a data do dia; mais de um: "05/12 a 08/12/2026".
  function tituloDatas(p) {
    const ini = inicioDia(p[0]), fim = inicioDia(p[1] + 1);
    if (p[0] === p[1]) return dataBR(ini);
    return ini.slice(0, 4) === fim.slice(0, 4) ? `${ddmm(ini)} a ${dataBR(fim)}` : `${dataBR(ini)} a ${dataBR(fim)}`;
  }
  function validade(p) { return `VÁLIDO: 09h ${ddmm(inicioDia(p[0]))} às 09h ${ddmm(inicioDia(p[1] + 1))}, hora local`; }
  function opMapa(m, p) {
    const j = S.dados[m], ano = String(j.data_ciclo).slice(0, 4);
    return {
      titulo: `Previsão de Chuva - ${tituloDatas(p)}`,
      textoValidade: validade(p),
      credito: MODELOS[m].fonte.concat(`Rodada de ${dataBR(j.data_ciclo)}, 00Z`).join(' · ') + ` - SIMGE/IGAM, ${ano}`,
      fundo: '',
      areas: areas(m, p),
      legenda: ESCALA.labels.map((l, i) => ({ fill: ESCALA.cores[i], label: l + ' mm' })),
      cidades: $('cpCidades').checked ? cidades().map(c => ({ nome: c.nome, lon: c.lon, lat: c.lat })) : []
    };
  }
  function previa(el, m, p) {
    if (!disponivel(m, p)) { el.innerHTML = `<div class="vazio">${esc(motivo(m, p))}</div>`; return; }
    if (!window.LayoutMapa) { el.innerHTML = '<div class="vazio">Não foi possível carregar o layout do mapa. Recarregue a página.</div>'; return; }
    const op = opMapa(m, p); S.ops[m] = op;
    const img = new Image(); img.alt = op.titulo + ' · ' + MODELOS[m].nome;
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(LayoutMapa.svg(op));
    el.innerHTML = ''; el.appendChild(img);
  }
  const mapasDaTela = () => S.vista === 'cmp' ? S.cmp.slice() : [S.vista];
  function opcoesIntervalo() {
    const ini = $('cpIni'), fim = $('cpFim');
    const d = k => S.base ? ddmm(inicioDia(k)) : 'dia ' + k;
    ini.innerHTML = [1, 2, 3, 4].map(k => `<option value="${k}"${k === S.per[0] ? ' selected' : ''}>${d(k)} (09h)</option>`).join('');
    fim.innerHTML = [1, 2, 3, 4].filter(k => k >= S.per[0]).map(k => `<option value="${k}"${k === S.per[1] ? ' selected' : ''}>${d(k + 1)} (09h)</option>`).join('');
  }
  function desenhar() {
    document.querySelectorAll('[data-modo]').forEach(b => b.classList.toggle('on', b.dataset.modo === S.modo));
    const iv = S.modo === 'int';
    $('cpPeriodoBox').hidden = iv; $('cpIntervaloBox').hidden = !iv;
    if (iv) opcoesIntervalo();
    else $('cpPeriodo').innerHTML = periodos().map(p => `<button type="button" data-per="${chave(p)}" class="${chave(p) === chave(S.per) ? 'on' : ''}">${botaoPer(p)}</button>`).join('');
    $('cpPeriodoRot').textContent = S.modo === 'dia' ? 'Dia (09h às 09h)' : 'Acumulado desde as 09h do dia 1';
    $('cpTabModo').textContent = $('cpTabModo2').textContent = descPeriodo(S.per);
    document.querySelectorAll('#cpVistas [data-vista]').forEach(b => { b.classList.toggle('on', b.dataset.vista === S.vista); b.classList.toggle('semdado', Object.keys(S.dados).length > 0 && !S.dados[b.dataset.vista]); });
    $('cpCmpBtn').classList.toggle('on', S.vista === 'cmp'); $('cpCmpBtn').setAttribute('aria-pressed', S.vista === 'cmp');
    const dois = S.vista === 'cmp';
    $('cpCmpBox').hidden = !dois;
    $('cpCmpA').value = S.cmp[0]; $('cpCmpB').value = S.cmp[1];
    $('cpMapas').className = dois ? 'mapas dual' : 'mapas';
    $('cpMapaB').style.display = dois ? '' : 'none';
    const tem = Object.keys(S.dados).length > 0, ms = mapasDaTela();
    if (!tem) { $('cpMapaA').innerHTML = '<div class="vazio">Clique em <strong>Carregar dados</strong>.</div>'; }
    else { previa($('cpMapaA'), ms[0], S.per); if (dois) previa($('cpMapaB'), ms[1], S.per); }
    $('cpPngA').disabled = !(tem && disponivel(ms[0], S.per)); $('cpPngB').disabled = !(tem && dois && disponivel(ms[1], S.per));
    $('cpPngA').textContent = dois ? `Baixar PNG do ${MODELOS[ms[0]].nome}` : 'Baixar PNG'; $('cpPngB').hidden = !dois;
    $('cpPngB').textContent = `Baixar PNG do ${MODELOS[ms[1] || 'wrf'].nome}`;
    $('previewBtn').disabled = !ms.some(m => tem && disponivel(m, S.per));
    tabelas();
    guardar();
  }
  function descPeriodo(p) {
    if (!S.base) return '';
    return (p[0] === p[1] ? `do dia ${p[0]}` : `de ${p[1] - p[0] + 1} dias`) + ` (09h ${ddmm(inicioDia(p[0]))} às 09h ${ddmm(inicioDia(p[1] + 1))}, hora local)`;
  }

  /* ---------------- tabelas: o período escolhido, uma coluna por modelo ---------------- */
  function tabelas() {
    const ms = IDS.filter(m => S.dados[m]), p = S.per;
    const cel = (m, f) => disponivel(m, p) ? f() : `<td class="c small" title="${esc(motivo(m, p))}">—</td>`;
    $('cpMesoHead').innerHTML = '<tr><th>Mesorregião</th>' + ms.map(m => `<th class="c">${MODELOS[m].nome}</th>`).join('') + '</tr>';
    const est = {}; for (const m of ms) if (disponivel(m, p)) est[m] = estatMeso(m, p);
    const nomes = mascaras().map(x => x.nome);
    $('cpMesoBody').innerHTML = !ms.length ? '<tr><td class="small">Sem dados.</td></tr>' :
      nomes.map((n, i) => '<tr><td>' + esc(n) + '</td>' + ms.map(m => cel(m, () => {
        const e = est[m][i];
        return `<td class="c"><span class="sw" style="background:${ESCALA.cores[e.moda]}"></span>${ESCALA.labels[e.moda]}<div class="small">até ${ESCALA.labels[e.cmax]} · máx ${num(e.mx, 0)} mm</div></td>`;
      })).join('') + '</tr>').join('');
    $('cpCidHead').innerHTML = '<tr><th>Cidade</th>' + ms.map(m => `<th class="c">${MODELOS[m].nome} (mm)</th>`).join('') + '</tr>';
    $('cpCidBody').innerHTML = !ms.length ? '<tr><td class="small">Sem dados.</td></tr>' :
      cidades().map(c => '<tr><td>' + esc(c.nome) + '</td>' + ms.map(m => cel(m, () => {
        const v = valorEm(m, p, c.lon, c.lat);
        return `<td class="c"><span class="sw" style="background:${ESCALA.cores[classe(v)]}"></span>${num(v)}</td>`;
      })).join('') + '</tr>').join('');
    $('cpCsvMeso').disabled = $('cpCsvCid').disabled = !ms.length;
  }

  /* ---------------- arquivos ---------------- */
  function baixar(nome, blob) {
    // com a ponte (assets/ponte-drive.js), este clique é interceptado e o arquivo vai para o PC e o Drive (OPÇÕES DE SALVAMENTO)
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }
  const nomeArq = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '');
  function rodadaTag() { return String(S.base || '').replace(/-/g, ''); }
  function perTag(p) { return p[0] === p[1] ? `dia${p[0]}_${ddmm(inicioDia(p[0])).replace('/', '-')}` : `${ddmm(inicioDia(p[0])).replace('/', '-')}_a_${ddmm(inicioDia(p[1] + 1)).replace('/', '-')}`; }
  async function png(qual) {
    const m = mapasDaTela()[qual], b = qual ? $('cpPngB') : $('cpPngA'), txt = b.textContent;
    if (!disponivel(m, S.per)) return;
    b.disabled = true; b.textContent = 'Gerando PNG…';
    try { baixar(`CurtoPrazo_${nomeArq(MODELOS[m].nome)}_${perTag(S.per)}_${rodadaTag()}_00Z.png`, await LayoutMapa.png(opMapa(m, S.per))); }
    catch (e) { alertaStatus('Não foi possível gerar o PNG: ' + e.message); }
    finally { b.disabled = false; b.textContent = txt; }
  }
  function alertaStatus(t) { setStatus($('cpStatus').innerHTML + `<div class="warn">${esc(t)}</div>`); }
  function csv(linhas) { return new Blob(['﻿' + linhas.map(l => l.map(v => /[;"\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : v).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }); }
  // CSV: todos os modelos; em Por dia e Acumulado, os 4 períodos do modo; em Intervalo, o intervalo escolhido
  const periodosCsv = () => S.modo === 'int' ? [S.per] : periodos();
  const rotCsv = p => p[0] === p[1] ? `Dia ${p[0]} ${ddmm(inicioDia(p[0]))}` : `${ddmm(inicioDia(p[0]))} a ${ddmm(inicioDia(p[1] + 1))}`;
  function csvMeso() {
    const ms = IDS.filter(m => S.dados[m]), PS = periodosCsv();
    const cab = ['Mesorregião']; PS.forEach(p => ms.forEach(m => cab.push(`${MODELOS[m].nome} ${rotCsv(p)} predominante`, `${MODELOS[m].nome} ${rotCsv(p)} maior local`, `${MODELOS[m].nome} ${rotCsv(p)} máximo mm`)));
    const est = {}; ms.forEach(m => { est[m] = {}; PS.forEach(p => { if (disponivel(m, p)) est[m][chave(p)] = estatMeso(m, p); }); });
    const ls = [cab].concat(mascaras().map((x, i) => { const l = [x.nome]; PS.forEach(p => ms.forEach(m => { const e = est[m][chave(p)]; if (e) l.push(ESCALA.labels[e[i].moda], ESCALA.labels[e[i].cmax], num(e[i].mx)); else l.push('', '', ''); })); return l; }));
    baixar(`CurtoPrazo_mesorregioes_${S.modo === 'dia' ? 'por_dia' : S.modo === 'acum' ? 'acumulado' : perTag(S.per)}_${rodadaTag()}_00Z.csv`, csv(ls));
  }
  function csvCid() {
    const ms = IDS.filter(m => S.dados[m]), PS = periodosCsv();
    const cab = ['Cidade', 'Longitude', 'Latitude']; PS.forEach(p => ms.forEach(m => cab.push(`${MODELOS[m].nome} ${rotCsv(p)} (mm)`)));
    const ls = [cab].concat(cidades().map(c => { const l = [c.nome, num(c.lon, 5), num(c.lat, 5)]; PS.forEach(p => ms.forEach(m => l.push(disponivel(m, p) ? num(valorEm(m, p, c.lon, c.lat)) : ''))); return l; }));
    baixar(`CurtoPrazo_cidades_${S.modo === 'dia' ? 'por_dia' : S.modo === 'acum' ? 'acumulado' : perTag(S.per)}_${rodadaTag()}_00Z.csv`, csv(ls));
  }

  /* ---------------- escolhas lembradas neste navegador ---------------- */
  function guardar() { try { localStorage.setItem(MEM, JSON.stringify({ modo: S.modo, per: S.per, vista: S.vista, cmp: S.cmp })); } catch (e) { } }
  function lembrar() {
    try {
      const o = JSON.parse(localStorage.getItem(MEM) || 'null'); if (!o) return;
      if (['dia', 'acum', 'int'].includes(o.modo)) S.modo = o.modo;
      if (Array.isArray(o.per) && o.per.length === 2 && o.per.every(k => k >= 1 && k <= NDIAS) && o.per[0] <= o.per[1]) S.per = o.per;
      if (o.vista === 'cmp' || IDS.includes(o.vista)) S.vista = o.vista;
      if (Array.isArray(o.cmp) && o.cmp.length === 2 && o.cmp.every(m => IDS.includes(m))) S.cmp = o.cmp;
      if (S.modo === 'dia' && S.per[0] !== S.per[1]) S.per = [S.per[0], S.per[0]];
      if (S.modo === 'acum' && S.per[0] !== 1) S.per = [1, S.per[1]];
    } catch (e) { }
  }

  /* ---------------- início ---------------- */
  function iniciar() {
    const opts = IDS.map(m => `<option value="${m}">${MODELOS[m].nome}</option>`).join('');
    $('cpCmpA').innerHTML = $('cpCmpB').innerHTML = opts;
    $('cpVistas').innerHTML = IDS.map(m => `<button type="button" data-vista="${m}" title="${esc(MODELOS[m].nome + ' · ' + MODELOS[m].res)}">${MODELOS[m].curto}<small>${MODELOS[m].sub}</small></button>`).join('');
    $('cpCmpBtn').addEventListener('click', () => { S.vista = S.vista === 'cmp' ? (S.dados[S.cmp[0]] ? S.cmp[0] : IDS.find(m => S.dados[m]) || 'gfs') : 'cmp'; desenhar(); });
    lembrar();
    $('cpPeriodo').addEventListener('click', e => { const b = e.target.closest('[data-per]'); if (b) { S.per = b.dataset.per.split('-').map(Number); desenhar(); } });
    document.querySelectorAll('[data-modo]').forEach(b => b.addEventListener('click', () => {
      if (S.modo === b.dataset.modo) return;
      S.modo = b.dataset.modo;
      if (S.modo === 'dia') S.per = [S.per[0], S.per[0]];
      else if (S.modo === 'acum') S.per = [1, S.per[1]];
      desenhar();
    }));
    $('cpIni').addEventListener('change', () => { const a = +$('cpIni').value; S.per = [a, Math.max(a, S.per[1])]; desenhar(); });
    $('cpFim').addEventListener('change', () => { S.per = [S.per[0], +$('cpFim').value]; desenhar(); });
    $('cpVistas').addEventListener('click', e => { const b = e.target.closest('[data-vista]'); if (b) { S.vista = b.dataset.vista; desenhar(); } });
    $('cpCmpA').addEventListener('change', () => { S.cmp[0] = $('cpCmpA').value; desenhar(); });
    $('cpCmpB').addEventListener('change', () => { S.cmp[1] = $('cpCmpB').value; desenhar(); });
    $('cpLoad').addEventListener('click', carregar);
    $('cpCidades').addEventListener('change', desenhar);
    $('cpPngA').addEventListener('click', () => png(0));
    $('cpPngB').addEventListener('click', () => png(1));
    $('previewBtn').addEventListener('click', () => {   // no Comparar, os dois mapas na mesma janela
      const ok = mapasDaTela().filter(m => disponivel(m, S.per));
      if (!ok.length) return;
      LayoutMapa.previa(opMapa(ok[0], S.per)).then(() => {
        const f = document.querySelector('#layoutMapaPrevia [data-folha]');
        ok.slice(1).forEach(m => { const d = document.createElement('div'); d.style.marginTop = '12px'; d.innerHTML = LayoutMapa.svg(opMapa(m, S.per)); const sv = d.querySelector('svg'); sv.setAttribute('width', '100%'); sv.removeAttribute('height'); f.appendChild(d); });
      }).catch(() => { });
    });
    $('cpCsvMeso').addEventListener('click', csvMeso);
    $('cpCsvCid').addEventListener('click', csvCid);
    $('cpEscala').textContent = ESCALA.nome + ': ' + ESCALA.labels.join(' · ') + ' mm';
    desenhar();
    carregar();
  }
  window.CurtoPrazo = { ESCALA, MODELOS, classe, matriz, valorEm, estatMeso: (m, p) => estatMeso(m, p), opMapa, _S: S };   // para conferência no console
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();

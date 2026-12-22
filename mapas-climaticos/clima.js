/*
 * Mapas Climáticos — aba 3 "Dados climáticos" (v0.1, 16/12/2026) — SIMGE/IGAM
 * Boletim meteorológico mensal: figuras do ENOS (Niño 3.4 + IOS, eventos fortes, probabilidades do CPC),
 * pluma do IRI, tendência C3S (T2m e precipitação, 1 mês) e tabela-resumo, com os selos da conferência automática.
 *
 * Os dados vêm de mapas-climaticos/enos/enos.json, gravado todo dia pelo GitHub Actions (scripts/baixar_enos.py).
 * Esta aba é montada por este arquivo (o app.js o carrega): o HTML do Apps Script não precisa mudar.
 * Tudo que é texto da figura (títulos, legenda, eventos, mês de referência) é editável e fica guardado neste navegador.
 * Segurança: nenhum texto de arquivo entra como HTML (tudo passa por esc()); nada é enviado para fora.
 */
(function () {
  'use strict';
  if (window.MapasClimaticosClima) return;
  var BASE = window.BASE_DADOS || '../';
  var DIR = BASE + 'mapas-climaticos/enos/';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  var MES3 = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
  var EST_PT = { DJF: 'Dez-Jan-Fev', JFM: 'Jan-Fev-Mar', FMA: 'Fev-Mar-Abr', MAM: 'Mar-Abr-Mai', AMJ: 'Abr-Mai-Jun', MJJ: 'Mai-Jun-Jul', JJA: 'Jun-Jul-Ago', JAS: 'Jul-Ago-Set', ASO: 'Ago-Set-Out', SON: 'Set-Out-Nov', OND: 'Out-Nov-Dez', NDJ: 'Nov-Dez-Jan' };
  var EST_PT_SIGLA = { DJF: 'DJF', JFM: 'JFM', FMA: 'FMA', MAM: 'MAM', AMJ: 'AMJ', MJJ: 'MJJ', JJA: 'JJA', JAS: 'JAS', ASO: 'ASO', SON: 'SON', OND: 'OND', NDJ: 'NDJ' };
  var fmt = function (v, c, sinal) { if (v == null || !isFinite(v)) return '—'; var s = Number(v).toFixed(c == null ? 1 : c).replace('.', ','); return sinal && v > 0 ? '+' + s : s; };
  var FONTE = '"Barlow", "Segoe UI", Arial, sans-serif';

  // categorias do CPC (ordem da fonte: mais fria -> mais quente) e a ordem/cores da figura do boletim
  var CAT_FONTE = ['La Niña Muito Forte', 'La Niña Forte', 'La Niña Moderado', 'La Niña Fraco', 'Neutro', 'El Niño Fraco', 'El Niño Moderado', 'El Niño Forte', 'El Niño Muito Forte'];
  var CAT_FIG = [
    { n: 'El Niño Fraco', i: 5, cor: '#f8cbad' }, { n: 'El Niño Moderado', i: 6, cor: '#e8853a' }, { n: 'El Niño Forte', i: 7, cor: '#ff1a1a' }, { n: 'El Niño Muito Forte', i: 8, cor: '#a50f15' },
    { n: 'Neutro', i: 4, cor: '#a6a6a6' },
    { n: 'La Niña Fraco', i: 3, cor: '#9dc3e6' }, { n: 'La Niña Moderado', i: 2, cor: '#3a9fb0' }, { n: 'La Niña Forte', i: 1, cor: '#1f4e79' }, { n: 'La Niña Muito Forte', i: 0, cor: '#0b1f3a' }
  ];
  var COR_EVENTO = { '1982/1983': '#8fb04a', '1997/1998': '#f0a05a', '2015/2016': '#e30613', '2023/2024': '#111111', '1972/1973': '#7b5ea7', '1991/1992': '#2b8cbe', '1957/1958': '#9e9e9e', '1965/1966': '#c51b8a', '1987/1988': '#5aae61', '2009/2010': '#8c6d31' };
  var COR_ATUAL = '#f2e200';

  var S = { d: null, erro: null, cfg: null, logos: {}, cache: {} };
  var CFG_PADRAO = {
    ref: '',                                   // 'AAAA-MM' (vazio = último mês com Niño 3.4 e IOS)
    inicio4: '2015-01',
    eventos: ['1982/1983', '1997/1998', '2015/2016', '2023/2024'],
    atual: '',                                 // vazio = (ano da referência − 1)/(ano da referência)
    tit4: 'ANOMALIAS DA TSM NA REGIÃO NIÑO 3.4 E ÍNDICE DE OSCILAÇÃO SUL (IOS)',
    tit5: 'EVOLUÇÃO TEMPORAL DOS EL NIÑOS FORTES\nE SITUAÇÃO ATUAL NA REGIÃO NIÑO 3.4',
    tit6: 'PREVISÃO OFICIAL DE ENOS – CPC/NOAA',
    sub6: 'PROBABILIDADE DE ANOMALIAS DE TSM SUPERIORES A 0,5°C, 1,5°C, >2,0°C\nE INFERIORES A -0,5°C, -1,5°C, <-2,0°C.',
    leg4a: 'Anomalia da TSM na região Niño 3.4 (°C)', leg4b: 'Índice de Oscilação Sul (IOS)',
    fonte: 'Fonte: CPC/NOAA. Elaboração: SIMGE/IGAM.',
    barras6: 'lado',                           // 'lado' (como no boletim) ou 'empilhadas'
    zeros6: false
  };
  function carregarCfg() { var c = {}; try { c = JSON.parse(localStorage.getItem('mcClimaCfg') || '{}') || {}; } catch (e) { } S.cfg = Object.assign({}, CFG_PADRAO, c); }
  function guardarCfg() { try { localStorage.setItem('mcClimaCfg', JSON.stringify(S.cfg)); } catch (e) { } }

  /* ---------------- montagem da aba (botão + painel) ---------------- */
  function montar() {
    var nav = document.querySelector('nav.tabs');
    if (!nav || $('abaClimaBtn')) return false;
    var b = document.createElement('button');
    b.setAttribute('role', 'tab'); b.id = 'abaClimaBtn'; b.type = 'button'; b.setAttribute('aria-selected', 'false');
    b.textContent = '3 · Dados climáticos';
    nav.appendChild(b);
    var st = document.createElement('style');
    st.textContent = [
      '.clima-fig{display:block;width:100%;height:auto;border:1px solid var(--line);border-radius:8px;background:#fff}',
      '.clima-grid3{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}',
      '.clima-grid3 figure{margin:0}.clima-grid3 figcaption{font-size:12.5px;color:var(--muted);margin:4px 0 6px}',
      '.clima-grid3 img{display:block;width:100%;height:auto;border:1px solid var(--line);border-radius:6px;background:#fff}',
      '.selos{display:grid;gap:5px;margin:0;padding:0;list-style:none}',
      '.selos li{display:grid;grid-template-columns:auto 1fr;gap:8px;align-items:start;font-size:13px;line-height:1.35}',
      '.selo-ok{background:#dcf3e6;color:#16663a}.selo-aviso{background:#fff1d6;color:#8a4b00}.selo-erro{background:#fde2e0;color:#a3221b}',
      '.clima-h{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.clima-acoes{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}',
      '.clima-txt{width:100%;min-height:86px;font:inherit;font-size:13.5px;line-height:1.4;padding:7px 9px;border:1px solid var(--line);border-radius:8px;resize:vertical}',
      '.clima-cfg{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:8px 14px}',
      '.clima-cfg label{font-size:13px;display:grid;gap:3px}',
      '.clima-ev{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:13px}',
      '#abaClima .panel.full{grid-column:1/-1}',
      '@media (max-width:900px){.clima-grid3{grid-template-columns:1fr}}'
    ].join('\n');
    document.head.appendChild(st);
    var m = document.createElement('main');
    m.className = 'tool'; m.id = 'abaClima'; m.hidden = true;
    m.innerHTML = [
      '<section class="panel">',
      ' <header><h2>Conferência automática</h2><p class="lede" id="clLede">Resultado da verificação das fontes, feita pelo GitHub a cada download.</p></header>',
      ' <div class="secbody"><div id="clStatus" class="stbox">Carregando os dados do boletim…</div><ul class="selos" id="clSelos"></ul>',
      ' <p class="hint">Verde: conferido. Amarelo: verifique antes de publicar. Vermelho: não bate — não use sem conferir na fonte.</p></div>',
      ' <details class="sec" open><summary>Ajustes das figuras <small>editáveis, ficam neste navegador</small></summary><div class="secbody">',
      '  <div class="clima-cfg">',
      '   <label>Mês de referência <select id="clRef" class="field"></select></label>',
      '   <label>Figura 4 começa em <input id="clIni4" class="field" type="month"></label>',
      '   <label>Evento atual (Figura 5) <input id="clAtual" class="field" type="text" placeholder="ex.: 2025/2026" maxlength="9"></label>',
      '   <label>Barras da Figura 6 <select id="clBarras" class="field"><option value="lado">Lado a lado (como no boletim)</option><option value="empilhadas">Empilhadas</option></select></label>',
      '  </div>',
      '  <p class="sublbl" style="margin-top:10px">Eventos históricos da Figura 5</p><div class="clima-ev" id="clEventos"></div>',
      '  <div class="clima-cfg" style="margin-top:10px">',
      '   <label>Título da Figura 4 <input id="clTit4" class="field" type="text"></label>',
      '   <label>Título da Figura 5 (use | para quebrar linha) <input id="clTit5" class="field" type="text"></label>',
      '   <label>Título da Figura 6 <input id="clTit6" class="field" type="text"></label>',
      '   <label>Subtítulo da Figura 6 (use | para quebrar linha) <input id="clSub6" class="field" type="text"></label>',
      '   <label>Legenda da TSM (Fig. 4) <input id="clLeg4a" class="field" type="text"></label>',
      '   <label>Legenda do IOS (Fig. 4) <input id="clLeg4b" class="field" type="text"></label>',
      '   <label>Fonte (rodapé das figuras) <input id="clFonte" class="field" type="text"></label>',
      '   <label class="checks" style="align-self:end"><span><input id="clZeros" type="checkbox"> Mostrar os 0% na Figura 6</span></label>',
      '  </div>',
      '  <div class="clima-acoes"><button id="clPadrao" class="btn small" type="button">Voltar ao padrão</button></div>',
      ' </div></details>',
      '</section>',
      '<section class="panel">',
      ' <header class="row"><div><h2>Tabela-resumo do ENOS</h2><p class="lede">Principais indicadores, com o período de referência e a data de cada fonte.</p></div></header>',
      ' <div class="scroll"><table class="mtab"><thead><tr><th>Indicador</th><th class="num">Valor</th><th>Período</th><th>Fonte · atualização</th></tr></thead><tbody id="clResumo"></tbody></table></div>',
      ' <div class="secbody"><div class="clima-acoes"><button id="clCopiar" class="btn small" type="button">Copiar tabela</button><button id="clCsv" class="btn small" type="button">CSV</button></div></div>',
      '</section>',
      figPainel('4', 'Figura 4 · Niño 3.4 e IOS', 'Anomalias da TSM na região Niño 3.4 e valores do Índice de Oscilação Sul (IOS).'),
      figPainel('5', 'Figura 5 · Eventos fortes de El Niño', 'Evolução das anomalias da TSM nos El Niños fortes e a situação atual.'),
      figPainel('6', 'Figura 6 · Probabilidades oficiais – CPC/NOAA', 'Probabilidade por intensidade e trimestre móvel.'),
      '<section class="panel full"><header class="row"><div class="clima-h"><h2>Figura 7 · Pluma do IRI</h2><span id="clSelo7"></span></div><div class="r"><button id="clPng7" class="btn small" type="button" disabled>PNG</button></div></header>',
      ' <div class="secbody"><p class="lede" id="clIriLede">Imagem do IRI/Universidade Columbia, como publicada.</p><img id="clIri" class="clima-fig" alt="Pluma de previsão do ENOS (IRI)" style="max-width:900px"></div></section>',
      '<section class="panel full"><header class="row"><div class="clima-h"><h2>Figuras 8 e 9 · Tendência C3S (1 mês)</h2><span id="clSelo8"></span></div><div class="r"><button id="clZipC3s" class="btn small" type="button" disabled>Baixar as 6 imagens</button></div></header>',
      ' <div class="secbody"><p class="lede" id="clC3sLede">C3S multi-system, anomalia média do conjunto, América do Sul.</p>',
      ' <p class="sublbl">Temperatura média a 2 m (°C)</p><div class="clima-grid3" id="clT2m"></div>',
      ' <p class="sublbl" style="margin-top:12px">Precipitação (mm)</p><div class="clima-grid3" id="clPrec"></div></div></section>'
    ].join('');
    var ref = $('abaMapas') || document.querySelector('main.tool:last-of-type');
    ref.parentNode.insertBefore(m, ref.nextSibling);
    return true;
  }
  function figPainel(n, titulo, lede) {
    return '<section class="panel full"><header class="row"><div class="clima-h"><h2>' + titulo + '</h2><span id="clSelo' + n + '"></span></div>' +
      '<div class="r"><button id="clPng' + n + '" class="btn small primary" type="button" disabled>PNG</button></div></header>' +
      '<div class="secbody"><p class="lede">' + lede + '</p><canvas id="clFig' + n + '" class="clima-fig"></canvas>' +
      '<p class="sublbl" style="margin-top:10px">Texto sugerido (edite à vontade)</p><textarea id="clTxt' + n + '" class="clima-txt"></textarea>' +
      '<div class="clima-acoes"><button class="btn small" type="button" data-copiar="clTxt' + n + '">Copiar texto</button><button class="btn small" type="button" data-refazer="' + n + '">Refazer o texto a partir dos dados</button></div></div></section>';
  }

  /* ---------------- abas: integra com as duas que já existem ---------------- */
  function abrir(sim) {
    $('abaClima').hidden = !sim;
    $('abaClimaBtn').setAttribute('aria-selected', String(sim));
    if (sim) {
      ['abaConf', 'abaMapas'].forEach(function (id) { if ($(id)) $(id).hidden = true; });
      ['abaConfBtn', 'abaMapasBtn'].forEach(function (id) { if ($(id)) $(id).setAttribute('aria-selected', 'false'); });
      if ($('previewBtn')) $('previewBtn').disabled = true;
      if (!S.d && !S.erro) carregar(); else desenharTudo();
    }
  }

  /* ---------------- dados ---------------- */
  function carregar() {
    fetch(DIR + 'enos.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (d) { S.d = d; preencherCfg(); desenharTudo(); })
      .catch(function (e) { S.erro = e; $('clStatus').className = 'stbox erro'; $('clStatus').textContent = 'Não consegui ler os dados do boletim (' + e.message + '). Recarregue a página; se continuar, veja a aba Actions do GitHub ("Dados do Boletim Mensal").'; });
    logosProntos().then(function () { if (S.d) desenharFiguras(); });
  }
  var _logos = null;
  function logosProntos() {
    if (_logos) return _logos;
    _logos = Promise.all(['simge', 'igam'].map(function (k) {
      return new Promise(function (ok) { var im = new Image(); im.crossOrigin = 'anonymous'; im.onload = function () { S.logos[k] = im; ok(); }; im.onerror = function () { ok(); }; im.src = BASE + 'assets/logo_' + k + '.png'; });
    }));
    return _logos;
  }
  function serie(chave, col) { return ((S.d && S.d.series && S.d.series[chave]) || []).map(function (r) { return { a: r[0], m: r[1], v: r[col] }; }); }
  function mesNum(a, m) { return a * 12 + m - 1; }
  function deNum(t) { return { a: Math.floor(t / 12), m: t % 12 + 1 }; }
  function txtMes(a, m) { return a + '-' + (m < 10 ? '0' : '') + m; }
  function refPadrao() {
    var n = serie('nino34', 3), i = serie('ios', 2);
    if (!n.length) return null;
    var ult = mesNum(n[n.length - 1].a, n[n.length - 1].m);
    if (i.length) ult = Math.min(ult, mesNum(i[i.length - 1].a, i[i.length - 1].m));
    return deNum(ult);
  }
  function refAtual() {
    var p = S.cfg.ref && /^\d{4}-\d{2}$/.test(S.cfg.ref) ? { a: +S.cfg.ref.slice(0, 4), m: +S.cfg.ref.slice(5) } : refPadrao();
    return p;
  }
  function atualEvento(ref) { return S.cfg.atual && /^\d{4}\/\d{4}$/.test(S.cfg.atual) ? S.cfg.atual : (ref.a - 1) + '/' + ref.a; }
  function eventoSerie(nome, ate) {
    var y = +nome.slice(0, 4), n = serie('nino34', 3), d = {};
    n.forEach(function (r) { d[mesNum(r.a, r.m)] = r.v; });
    var out = [];
    for (var k = 0; k < 24; k++) {
      var t = mesNum(y, 1) + k;
      out.push(ate != null && t > ate ? null : (d[t] == null ? null : d[t]));
    }
    return out;
  }
  function fonteData(k) {
    var f = S.d && S.d.fontes && S.d.fontes[k];
    if (!f || !f.baixado_em) return '—';
    var dt = new Date(f.baixado_em);
    return isNaN(dt) ? f.baixado_em : dt.toLocaleDateString('pt-BR');
  }

  /* ---------------- ajustes ---------------- */
  function preencherCfg() {
    var n = serie('nino34', 3); if (!n.length) return;
    var p = refPadrao(), opts = [];
    for (var t = mesNum(p.a, p.m), k = 0; k < 18; k++, t--) { var q = deNum(t); opts.push('<option value="' + txtMes(q.a, q.m) + '">' + MESES[q.m - 1] + '/' + q.a + (k === 0 ? ' (último disponível)' : '') + '</option>'); }
    $('clRef').innerHTML = '<option value="">Automático (último mês com Niño 3.4 e IOS)</option>' + opts.join('');
    $('clRef').value = S.cfg.ref || '';
    $('clIni4').value = S.cfg.inicio4; $('clAtual').value = S.cfg.atual; $('clBarras').value = S.cfg.barras6;
    $('clTit4').value = S.cfg.tit4; $('clTit5').value = S.cfg.tit5.replace(/\n/g, ' | '); $('clTit6').value = S.cfg.tit6;
    $('clSub6').value = S.cfg.sub6.replace(/\n/g, ' | '); $('clLeg4a').value = S.cfg.leg4a; $('clLeg4b').value = S.cfg.leg4b; $('clFonte').value = S.cfg.fonte;
    $('clZeros').checked = !!S.cfg.zeros6;
    var anos = {}; n.forEach(function (r) { anos[r.a] = 1; });
    var lista = Object.keys(anos).map(Number).filter(function (a) { return anos[a + 1]; }).map(function (a) { return a + '/' + (a + 1); });
    var fortes = ['1957/1958', '1965/1966', '1972/1973', '1982/1983', '1987/1988', '1991/1992', '1997/1998', '2009/2010', '2015/2016', '2023/2024'];
    var mostrar = fortes.filter(function (e) { return lista.indexOf(e) >= 0; });
    S.cfg.eventos.forEach(function (e) { if (mostrar.indexOf(e) < 0) mostrar.push(e); });
    $('clEventos').innerHTML = mostrar.map(function (e) { return '<label><input type="checkbox" data-ev="' + esc(e) + '"' + (S.cfg.eventos.indexOf(e) >= 0 ? ' checked' : '') + '> ' + esc(e) + '</label>'; }).join('');
  }
  function lerCfg() {
    S.cfg.ref = $('clRef').value; S.cfg.inicio4 = $('clIni4').value || CFG_PADRAO.inicio4; S.cfg.atual = $('clAtual').value.trim();
    S.cfg.barras6 = $('clBarras').value; S.cfg.tit4 = $('clTit4').value; S.cfg.tit5 = $('clTit5').value.split('|').map(function (s) { return s.trim(); }).join('\n');
    S.cfg.tit6 = $('clTit6').value; S.cfg.sub6 = $('clSub6').value.split('|').map(function (s) { return s.trim(); }).join('\n');
    S.cfg.leg4a = $('clLeg4a').value; S.cfg.leg4b = $('clLeg4b').value; S.cfg.fonte = $('clFonte').value; S.cfg.zeros6 = $('clZeros').checked;
    S.cfg.eventos = Array.prototype.map.call(document.querySelectorAll('#clEventos input:checked'), function (i) { return i.getAttribute('data-ev'); });
    guardarCfg(); desenharTudo(true);
  }

  /* ---------------- conferência (selos) ---------------- */
  var ITENS_FIG = { '4': ['Niño 3.4', 'IOS'], '5': ['Niño 3.4'], '6': ['Probabilidades CPC'], '7': ['Pluma do IRI'], '8': ['Tendência C3S'] };
  var PESO = { ok: 0, aviso: 1, erro: 2 };
  function nivelDe(itens) {
    var c = (S.d && S.d.conferencia) || [], n = -1;
    c.forEach(function (x) { if (itens.indexOf(x.item) >= 0) n = Math.max(n, PESO[x.nivel] || 0); });
    return n < 0 ? 'erro' : ['ok', 'aviso', 'erro'][n];
  }
  function chip(nivel) { var t = { ok: 'Conferido', aviso: 'Verificar', erro: 'Não bate' }[nivel]; return '<span class="chip selo-' + nivel + '">' + t + '</span>'; }
  function selos() {
    var c = (S.d && S.d.conferencia) || [];
    var pior = c.reduce(function (p, x) { return Math.max(p, PESO[x.nivel] || 0); }, 0);
    var at = S.d.atualizado_em ? new Date(S.d.atualizado_em).toLocaleString('pt-BR') : '—';
    $('clStatus').className = 'stbox' + (pior === 2 ? ' erro' : pior === 1 ? ' aviso' : ' ok');
    $('clStatus').innerHTML = (pior === 0 ? '<strong>Tudo conferido.</strong> ' : pior === 1 ? '<strong>Há itens para verificar.</strong> ' : '<strong>Há itens que não batem.</strong> ') + 'Dados atualizados em ' + esc(at) + '.';
    $('clSelos').innerHTML = c.map(function (x) { return '<li>' + chip(x.nivel) + '<span><b>' + esc(x.item) + ':</b> ' + esc(x.msg) + '</span></li>'; }).join('');
    Object.keys(ITENS_FIG).forEach(function (f) { var el = $('clSelo' + f); if (el) el.innerHTML = chip(nivelDe(ITENS_FIG[f])); });
  }

  /* ---------------- canvas: utilidades ---------------- */
  function tela(id, w, h) { var c = $(id); c.width = w; c.height = h; var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.textBaseline = 'alphabetic'; return g; }
  function texto(g, s, x, y, tam, peso, cor, al) { g.font = (peso || 400) + ' ' + tam + 'px ' + FONTE; g.fillStyle = cor || '#111'; g.textAlign = al || 'left'; g.fillText(s, x, y); }
  function logos(g, w, y, alt) {
    var s = S.logos.simge, i = S.logos.igam;
    if (s) { var ws = alt * s.width / s.height; g.drawImage(s, 30, y, ws, alt); }
    if (i) { var wi = alt * i.width / i.height; g.drawImage(i, w - 30 - wi, y, wi, alt); }
  }
  function eixoY(g, x0, y0, x1, y1, min, max, passo, fy, rot, lado) {
    g.strokeStyle = '#d9dee5'; g.lineWidth = 1.5;
    for (var v = Math.ceil(min / passo) * passo; v <= max + 1e-9; v += passo) {
      var y = fy(v);
      g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();
      texto(g, fmt(v, passo < 1 ? 1 : 0), lado === 'dir' ? x1 + 12 : x0 - 12, y + 9, 26, 400, '#333', lado === 'dir' ? 'left' : 'right');
    }
    if (rot) { g.save(); g.translate(lado === 'dir' ? x1 + 90 : x0 - 82, (y0 + y1) / 2); g.rotate(-Math.PI / 2); texto(g, rot, 0, 0, 28, 700, '#111', 'center'); g.restore(); }
  }
  function linhasTitulo(s) { return String(s || '').split('\n').filter(function (l) { return l.trim(); }); }

  /* ---------------- Figura 4: Niño 3.4 (área) + IOS (barras) ---------------- */
  function fig4(ref) {
    var W = 2600, H = 1250, g = tela('clFig4', W, H);
    var ini = /^\d{4}-\d{2}$/.test(S.cfg.inicio4) ? mesNum(+S.cfg.inicio4.slice(0, 4), +S.cfg.inicio4.slice(5)) : mesNum(2015, 1);
    var fim = mesNum(ref.a, ref.m);
    var n = {}, i = {};
    serie('nino34', 3).forEach(function (r) { n[mesNum(r.a, r.m)] = r.v; });
    serie('ios', 2).forEach(function (r) { i[mesNum(r.a, r.m)] = r.v; });
    var vals = []; for (var t = ini; t <= fim; t++) { if (n[t] != null) vals.push(n[t]); if (i[t] != null) vals.push(i[t]); }
    var min = Math.min(-3, Math.floor(Math.min.apply(null, vals.concat([0])))), max = Math.max(3, Math.ceil(Math.max.apply(null, vals.concat([0]))));
    logos(g, W, 26, 110);
    linhasTitulo(S.cfg.tit4).forEach(function (l, k) { texto(g, l, W / 2, 70 + k * 44, 38, 700, '#111', 'center'); });
    texto(g, MESES[deNum(ini).m - 1] + '/' + deNum(ini).a + ' a ' + MESES[ref.m - 1] + '/' + ref.a, W / 2, 70 + linhasTitulo(S.cfg.tit4).length * 44, 30, 600, '#333', 'center');
    var x0 = 170, x1 = W - 170, y0 = 210, y1 = H - 210;
    var fx = function (t) { return x0 + (t - ini + 0.5) * (x1 - x0) / (fim - ini + 1); };
    var fy = function (v) { return y0 + (max - v) * (y1 - y0) / (max - min); };
    eixoY(g, x0, y0, x1, y1, min, max, 1, fy, 'Anomalia da TSM (°C)', 'esq');
    eixoY(g, x0, y0, x1, y1, min, max, 1, fy, 'IOS', 'dir');
    // área do Niño 3.4: vermelho acima de zero, azul abaixo
    var pts = []; for (t = ini; t <= fim; t++) if (n[t] != null) pts.push([fx(t), fy(n[t])]);
    if (pts.length) {
      [['#e31a1c', y0, fy(0)], ['#2c7fb8', fy(0), y1]].forEach(function (c) {
        g.save(); g.beginPath(); g.rect(x0, c[1], x1 - x0, c[2] - c[1]); g.clip();
        g.beginPath(); g.moveTo(pts[0][0], fy(0)); pts.forEach(function (p) { g.lineTo(p[0], p[1]); }); g.lineTo(pts[pts.length - 1][0], fy(0)); g.closePath();
        g.fillStyle = c[0]; g.globalAlpha = 0.92; g.fill(); g.restore();
      });
    }
    // barras do IOS
    var bw = Math.max(3, (x1 - x0) / (fim - ini + 1) * 0.62);
    g.lineWidth = 2; g.strokeStyle = '#111'; g.fillStyle = '#fff';
    for (t = ini; t <= fim; t++) if (i[t] != null) { var y = fy(i[t]), yz = fy(0); g.fillRect(fx(t) - bw / 2, Math.min(y, yz), bw, Math.abs(yz - y)); g.strokeRect(fx(t) - bw / 2, Math.min(y, yz), bw, Math.abs(yz - y)); }
    // eixo zero e anos
    g.strokeStyle = '#111'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(x0, fy(0)); g.lineTo(x1, fy(0)); g.stroke();
    g.strokeStyle = '#555'; g.lineWidth = 2; g.strokeRect(x0, y0, x1 - x0, y1 - y0);
    for (t = ini; t <= fim; t++) { var q = deNum(t); if (q.m === 1) { g.beginPath(); g.moveTo(fx(t) - (x1 - x0) / (fim - ini + 1) / 2, y1); g.lineTo(fx(t) - (x1 - x0) / (fim - ini + 1) / 2, y1 + 12); g.stroke(); texto(g, String(q.a), fx(t + 5.5), y1 + 44, 27, 600, '#222', 'center'); } }
    // último valor
    if (n[fim] != null) texto(g, fmt(n[fim], 2, true) + ' °C', fx(fim) - 6, fy(n[fim]) - 14, 26, 700, '#b10026', 'right');
    // legenda
    var ly = H - 92; g.fillStyle = '#e31a1c'; g.fillRect(W / 2 - 640, ly - 24, 28, 28); g.fillStyle = '#2c7fb8'; g.fillRect(W / 2 - 610, ly - 24, 28, 28);
    texto(g, S.cfg.leg4a, W / 2 - 570, ly, 28, 500, '#111');
    g.fillStyle = '#fff'; g.strokeStyle = '#111'; g.lineWidth = 2.5; g.fillRect(W / 2 + 150, ly - 24, 22, 28); g.strokeRect(W / 2 + 150, ly - 24, 22, 28);
    texto(g, S.cfg.leg4b, W / 2 + 186, ly, 28, 500, '#111');
    texto(g, S.cfg.fonte, W - 40, H - 30, 24, 600, '#333', 'right');
  }

  /* ---------------- Figura 5: eventos fortes ---------------- */
  function fig5(ref) {
    var W = 2000, H = 1300, g = tela('clFig5', W, H);
    var fim = mesNum(ref.a, ref.m), atual = atualEvento(ref);
    var series = S.cfg.eventos.filter(function (e) { return e !== atual; }).map(function (e) { return { nome: e, v: eventoSerie(e), cor: COR_EVENTO[e] || '#777', lw: e === '2015/2016' ? 7 : 4 }; });
    series.push({ nome: atual, v: eventoSerie(atual, fim), cor: COR_ATUAL, lw: 7, atual: true });
    var todos = []; series.forEach(function (s) { s.v.forEach(function (v) { if (v != null) todos.push(v); }); });
    var min = Math.min(-3, Math.floor(Math.min.apply(null, todos.concat([0])))), max = Math.max(4, Math.ceil(Math.max.apply(null, todos.concat([0]))));
    logos(g, W, 24, 100);
    var tl = linhasTitulo(S.cfg.tit5).concat(['Atualização ' + MESES[ref.m - 1] + ' de ' + ref.a]);
    tl.forEach(function (l, k) { texto(g, l, W / 2, 62 + k * 44, k < tl.length - 1 ? 38 : 34, 700, '#111', 'center'); });
    var x0 = 190, x1 = W - 380, y0 = 90 + tl.length * 44, y1 = H - 150;
    var fx = function (k) { return x0 + k * (x1 - x0) / 23; };
    var fy = function (v) { return y0 + (max - v) * (y1 - y0) / (max - min); };
    eixoY(g, x0, y0, x1, y1, min, max, 1, fy, 'ANOMALIAS TSM (°C)', 'esq');
    g.strokeStyle = '#555'; g.lineWidth = 2; g.strokeRect(x0, y0, x1 - x0, y1 - y0);
    for (var k = 0; k < 24; k += 2) texto(g, String(k % 12 + 1), fx(k), y1 + 40, 26, 500, '#222', 'center');
    texto(g, 'Meses', (x0 + x1) / 2, y1 + 86, 28, 700, '#111', 'center');
    series.forEach(function (s) {
      g.strokeStyle = s.atual ? '#c9b800' : s.cor; g.lineWidth = s.lw + (s.atual ? 3 : 0); g.lineJoin = 'round'; g.beginPath(); var on = false;
      s.v.forEach(function (v, k) { if (v == null) { on = false; return; } if (!on) { g.moveTo(fx(k), fy(v)); on = true; } else g.lineTo(fx(k), fy(v)); });
      g.stroke();
      if (s.atual) { g.strokeStyle = s.cor; g.lineWidth = s.lw; g.beginPath(); on = false; s.v.forEach(function (v, k) { if (v == null) { on = false; return; } if (!on) { g.moveTo(fx(k), fy(v)); on = true; } else g.lineTo(fx(k), fy(v)); }); g.stroke(); }
    });
    var at = series[series.length - 1], ki = -1; at.v.forEach(function (v, k) { if (v != null) ki = k; });
    if (ki >= 0) { g.fillStyle = '#c9b800'; g.beginPath(); g.arc(fx(ki), fy(at.v[ki]), 10, 0, 7); g.fill(); texto(g, fmt(at.v[ki], 2, true) + ' °C', fx(ki) + 18, fy(at.v[ki]) - 12, 28, 700, '#7a6d00'); }
    series.forEach(function (s, j) {
      var y = y0 + 120 + j * 62;
      g.strokeStyle = s.atual ? '#c9b800' : s.cor; g.lineWidth = s.lw + (s.atual ? 3 : 0); g.beginPath(); g.moveTo(x1 + 40, y); g.lineTo(x1 + 110, y); g.stroke();
      if (s.atual) { g.strokeStyle = s.cor; g.lineWidth = s.lw; g.beginPath(); g.moveTo(x1 + 40, y); g.lineTo(x1 + 110, y); g.stroke(); }
      texto(g, s.nome + (s.atual ? ' (atual)' : ''), x1 + 124, y + 9, 27, s.atual ? 700 : 500, '#111');
    });
    texto(g, S.cfg.fonte, W - 40, H - 28, 24, 600, '#333', 'right');
  }

  /* ---------------- Figura 6: probabilidades CPC ---------------- */
  function fig6() {
    var W = 2400, H = 1300, g = tela('clFig6', W, H), pr = S.d.prob;
    if (!pr || !pr.tabela || !pr.tabela.length) { texto(g, 'Probabilidades do CPC indisponíveis.', W / 2, H / 2, 40, 600, '#a3221b', 'center'); return; }
    logos(g, W, 22, 100);
    var em = pr.emissao ? MESES[pr.emissao[1] - 1] + ' de ' + pr.emissao[0] : '';
    texto(g, S.cfg.tit6, W / 2, 60, 38, 700, '#111', 'center');
    texto(g, 'Índice NIÑO 3.4 Relativo' + (em ? ' - Atualização em ' + em : ''), W / 2, 104, 32, 700, '#111', 'center');
    var sub = linhasTitulo(S.cfg.sub6); sub.forEach(function (l, k) { texto(g, l, W / 2, 150 + k * 36, 27, 700, '#333', 'center'); });
    var x0 = 150, x1 = W - 470, y0 = 170 + sub.length * 36 + 20, y1 = H - 150;
    var tab = pr.tabela, nE = tab.length, emp = S.cfg.barras6 === 'empilhadas';
    var fy = function (v) { return y1 - v * (y1 - y0) / 100; };
    eixoY(g, x0, y0, x1, y1, 0, 100, 10, fy, 'PROBABILIDADE (%)', 'esq');
    var gw = (x1 - x0) / nE, bw = emp ? gw * 0.5 : gw * 0.86 / CAT_FIG.length;
    tab.forEach(function (lin, e) {
      var gx = x0 + e * gw, acc = 0;
      CAT_FIG.forEach(function (c, j) {
        var v = lin.p[c.i] || 0;
        g.fillStyle = c.cor;
        if (emp) { if (v) { g.fillRect(gx + gw * 0.25, fy(acc + v), bw, fy(acc) - fy(acc + v)); if (v >= 6) texto(g, String(v), gx + gw / 2, (fy(acc) + fy(acc + v)) / 2 + 9, 24, 700, c.i >= 1 && c.i <= 3 || c.i === 8 ? '#fff' : '#111', 'center'); } acc += v; }
        else {
          var bx = gx + gw * 0.07 + j * bw;
          if (v) g.fillRect(bx, fy(v), bw - 1, fy(0) - fy(v));
          if (v || S.cfg.zeros6) texto(g, String(v), bx + bw / 2, fy(v) - 8, 22, 700, '#222', 'center');
        }
      });
      texto(g, EST_PT_SIGLA[lin.estacao] || lin.estacao, gx + gw / 2, y1 + 40, 27, 700, '#222', 'center');
    });
    g.strokeStyle = '#555'; g.lineWidth = 2; g.strokeRect(x0, y0, x1 - x0, y1 - y0);
    texto(g, 'MÉDIA MÓVEL 3 MESES', (x0 + x1) / 2, y1 + 88, 27, 700, '#111', 'center');
    CAT_FIG.forEach(function (c, j) { var y = y0 + 40 + j * 64; g.fillStyle = c.cor; g.fillRect(x1 + 40, y - 26, 38, 32); texto(g, c.n, x1 + 92, y, 29, 500, '#111'); });
    texto(g, 'Fonte: CPC/NOAA. Elaboração: SIMGE/IGAM.', W - 40, H - 28, 24, 600, '#333', 'right');
  }

  /* ---------------- textos sugeridos ---------------- */
  function textos(ref, forcar) {
    var n = {}, i = {}; serie('nino34', 3).forEach(function (r) { n[mesNum(r.a, r.m)] = r.v; }); serie('ios', 2).forEach(function (r) { i[mesNum(r.a, r.m)] = r.v; });
    var t = mesNum(ref.a, ref.m), mesTxt = MESES[ref.m - 1].toLowerCase() + '/' + ref.a, vN = n[t], vI = i[t], vN0 = n[t - 1];
    var ini = deNum(/^\d{4}-\d{2}$/.test(S.cfg.inicio4) ? mesNum(+S.cfg.inicio4.slice(0, 4), +S.cfg.inicio4.slice(5)) : mesNum(2015, 1));
    var fase = vN >= 0.5 ? 'El Niño' : vN <= -0.5 ? 'La Niña' : 'neutralidade';
    var tend = vN0 == null ? '' : vN - vN0 > 0.1 ? 'a intensificação das anomalias ' + (vN >= 0 ? 'positivas' : 'negativas') + ' da TSM' : vN0 - vN > 0.1 ? 'o enfraquecimento das anomalias ' + (vN0 >= 0 ? 'positivas' : 'negativas') + ' da TSM' : 'a manutenção das anomalias ' + (vN >= 0 ? 'positivas' : 'negativas') + ' da TSM';
    var t4 = 'A Figura 4 apresenta as anomalias da Temperatura da Superfície do Mar (TSM) na região Niño 3.4 e do Índice de Oscilação Sul (IOS), entre ' + MESES[ini.m - 1].toLowerCase() + ' de ' + ini.a + ' e ' + MESES[ref.m - 1].toLowerCase() + ' de ' + ref.a + '. Na última atualização (' + mesTxt + '), observa-se ' + (tend || 'anomalia de ' + fmt(vN, 2, true) + ' °C') + ' (' + fmt(vN, 2, true) + ' °C), acompanhada pelo IOS ' + (vI < 0 ? 'negativo' : 'positivo') + ' (' + fmt(vI, 1) + '), indicando ' + (fase === 'neutralidade' ? 'condições de neutralidade.' : 'a permanência das condições de ' + fase + '.');
    var atual = atualEvento(ref), k = t - mesNum(+atual.slice(0, 4), 1), maxHist = null, evs = S.cfg.eventos.filter(function (e) { return e !== atual; });
    evs.forEach(function (e) { var v = eventoSerie(e)[k]; if (v != null && (maxHist == null || v > maxHist)) maxHist = v; });
    var comp = maxHist == null ? '' : vN > maxHist ? ', com valores superiores aos registrados no mesmo mês dos eventos históricos apresentados' : vN < maxHist ? ', ainda abaixo do maior valor registrado no mesmo mês dos eventos históricos apresentados (' + fmt(maxHist, 2, true) + ' °C)' : '';
    var t5 = 'A Figura 5 apresenta a evolução das anomalias da Temperatura da Superfície do Mar (TSM) na Região Niño 3.4, comparando os eventos fortes de El Niño (' + evs.map(function (e) { return e.slice(0, 5) + e.slice(7); }).join(', ').replace(/, ([^,]*)$/, ' e $1') + ') com a situação atual. Em ' + MESES[ref.m - 1].toLowerCase() + ' de ' + ref.a + ', a anomalia atingiu ' + fmt(vN, 2, true) + ' °C' + comp + '.';
    var pr = S.d.prob, t6 = '';
    if (pr && pr.tabela && pr.tabela.length) {
      var em = pr.emissao ? MESES[pr.emissao[1] - 1].toLowerCase() + ' de ' + pr.emissao[0] : '';
      var partes = pr.tabela.slice(0, 3).map(function (l, k) {
        var mx = 0; for (var j = 1; j < 9; j++) if (l.p[j] > l.p[mx]) mx = j;
        return '<b>' + l.p[mx] + '%</b> de ' + CAT_FONTE[mx] + ' em ' + rotEst(l.estacao, pr.emissao, k);
      });
      t6 = 'A previsão oficial do CPC/NOAA (Figura 6)' + (em ? ', atualizada em ' + em : '') + ', indica ' + partes.join('; ') + '.';
      t6 = t6.replace(/<\/?b>/g, '');
    }
    [['4', t4], ['5', t5], ['6', t6]].forEach(function (p) { var el = $('clTxt' + p[0]); if (forcar === p[0] || forcar === true || !el.value || el.dataset.auto === '1') { el.value = p[1]; el.dataset.auto = '1'; } });
  }
  function rotEst(est, em, k) {
    // o k-ésimo trimestre da tabela começa no mês anterior ao da emissão (emissão de dez -> NDJ, de nov -> OND)
    if (!em) return EST_PT[est] || est;
    var t = mesNum(em[0], em[1]) - 1 + (k || 0), a = deNum(t), b = deNum(t + 2);
    return (EST_PT[est] || est) + '/' + (a.a !== b.a ? a.a + '-' + b.a : a.a);
  }

  /* ---------------- tabela-resumo ---------------- */
  var LINHAS_RESUMO = [];
  function resumo(ref) {
    var n = serie('nino34', 3), i = serie('ios', 2), t = mesNum(ref.a, ref.m);
    var nv = n.filter(function (r) { return mesNum(r.a, r.m) === t; })[0], iv = i.filter(function (r) { return mesNum(r.a, r.m) === t; })[0];
    var L = [];
    L.push(['Anomalia da TSM Niño 3.4', nv ? fmt(nv.v, 2, true) + ' °C' : '—', MESES[ref.m - 1] + '/' + ref.a, 'CPC/NOAA (sstoi.indices) · ' + fonteData('nino34')]);
    L.push(['Índice de Oscilação Sul (IOS)', iv ? fmt(iv.v, 1) : '—', MESES[ref.m - 1] + '/' + ref.a, 'CPC/NOAA (soi), a mesma da NCEI · ' + fonteData('ios')]);
    var pr = S.d.prob;
    if (pr && pr.tabela) pr.tabela.slice(0, 3).forEach(function (l, k) {
      var mx = 0; for (var j = 1; j < 9; j++) if (l.p[j] > l.p[mx]) mx = j;
      var en = l.p[5] + l.p[6] + l.p[7] + l.p[8], ln = l.p[0] + l.p[1] + l.p[2] + l.p[3];
      L.push(['Probabilidade · ' + rotEst(l.estacao, pr.emissao, k), l.p[mx] + '% ' + CAT_FONTE[mx], 'El Niño ' + en + '% · Neutro ' + l.p[4] + '% · La Niña ' + ln + '%', 'CPC/NOAA, emissão ' + (pr.emissao ? MESES[pr.emissao[1] - 1] + '/' + pr.emissao[0] : '?') + ' · ' + fonteData('prob')]);
    });
    if (S.d.iri) L.push(['Pluma do IRI', 'figura', 'Emissão ' + MESES[S.d.iri.emissao[1] - 1] + '/' + S.d.iri.emissao[0], 'IRI/Columbia · ' + fonteData('iri')]);
    if (S.d.c3s) L.push(['Tendência C3S (1 mês)', '6 mapas', 'Rodada ' + S.d.c3s.referencia + ' · válida ' + ['t2m_1', 't2m_2', 't2m_3'].map(function (k) { return S.d.c3s.figuras[k] && S.d.c3s.figuras[k].valido; }).join(', '), 'C3S/Copernicus · ' + fonteData('c3s')]);
    LINHAS_RESUMO = L;
    $('clResumo').innerHTML = L.map(function (l) { return '<tr><td>' + esc(l[0]) + '</td><td class="num"><b>' + esc(l[1]) + '</b></td><td>' + esc(l[2]) + '</td><td class="small">' + esc(l[3]) + '</td></tr>'; }).join('');
  }

  /* ---------------- imagens (IRI e C3S) ---------------- */
  function imagens() {
    var iri = S.d.iri;
    if (iri) { $('clIri').src = DIR + iri.arquivo + '?v=' + encodeURIComponent((S.d.fontes.iri || {}).sha256 || ''); $('clIriLede').textContent = 'Imagem do IRI/Universidade Columbia, emissão ' + MESES[iri.emissao[1] - 1] + '/' + iri.emissao[0] + ', como publicada.'; $('clPng7').disabled = false; }
    var c = S.d.c3s;
    if (c && c.figuras) {
      $('clC3sLede').textContent = 'C3S multi-system, anomalia média do conjunto, América do Sul. Rodada (reference time) ' + c.referencia + '.';
      var v = encodeURIComponent((S.d.fontes.c3s || {}).sha256 || '');
      [['t2m', 'clT2m'], ['prec', 'clPrec']].forEach(function (p) {
        $(p[1]).innerHTML = [1, 2, 3].map(function (k) {
          var f = c.figuras[p[0] + '_' + k]; if (!f) return '<figure><div class="vazio">indisponível</div></figure>';
          var mm = +f.valido.slice(5); return '<figure><figcaption>' + esc(MESES[mm - 1] + '/' + f.valido.slice(0, 4)) + '</figcaption><img alt="C3S ' + esc(p[0]) + ' ' + esc(f.valido) + '" src="' + esc(DIR + f.arquivo + '?v=' + v) + '"></figure>';
        }).join('');
      });
      $('clZipC3s').disabled = false;
    }
  }

  /* ---------------- downloads ---------------- */
  function nomeRef() { var r = refAtual(); return MES3[r.m - 1] + '_' + r.a; }
  function baixarBlob(blob, nome) { var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500); }
  function pngCanvas(n, nome) { $('clFig' + n).toBlob(function (b) { if (b) baixarBlob(b, nome + '_' + nomeRef() + '.png'); }, 'image/png'); }
  function baixarUrl(url, nome) { return fetch(url, { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.blob(); }).then(function (b) { baixarBlob(b, nome); }); }

  /* ---------------- desenho ---------------- */
  function desenharFiguras() {
    var ref = refAtual(); if (!ref) return;
    try { fig4(ref); } catch (e) { console.error(e); }
    try { fig5(ref); } catch (e) { console.error(e); }
    try { fig6(); } catch (e) { console.error(e); }
  }
  function desenharTudo(cfgMudou) {
    if (!S.d) return;
    var ref = refAtual();
    selos();
    if (!ref) { $('clStatus').className = 'stbox erro'; $('clStatus').textContent = 'Os dados do Niño 3.4 ainda não chegaram.'; return; }
    desenharFiguras(); resumo(ref); textos(ref, cfgMudou ? false : undefined); imagens();
    ['4', '5', '6'].forEach(function (n) { $('clPng' + n).disabled = false; });
  }

  /* ---------------- eventos ---------------- */
  function ligar() {
    $('abaClimaBtn').addEventListener('click', function () { abrir(true); });
    ['abaConfBtn', 'abaMapasBtn'].forEach(function (id) { if ($(id)) $(id).addEventListener('click', function () { abrir(false); }); });
    ['clRef', 'clIni4', 'clAtual', 'clBarras', 'clTit4', 'clTit5', 'clTit6', 'clSub6', 'clLeg4a', 'clLeg4b', 'clFonte', 'clZeros'].forEach(function (id) { $(id).addEventListener('change', lerCfg); });
    $('clEventos').addEventListener('change', lerCfg);
    $('clPadrao').addEventListener('click', function () { S.cfg = Object.assign({}, CFG_PADRAO); guardarCfg(); preencherCfg(); desenharTudo(true); });
    ['4', '5', '6'].forEach(function (n) { $('clTxt' + n).addEventListener('input', function () { this.dataset.auto = '0'; }); });
    $('abaClima').addEventListener('click', function (e) {
      var c = e.target.closest('[data-copiar]'), r = e.target.closest('[data-refazer]');
      if (c) { var t = $(c.getAttribute('data-copiar')); t.select(); try { navigator.clipboard.writeText(t.value); } catch (er) { document.execCommand('copy'); } c.textContent = 'Copiado'; setTimeout(function () { c.textContent = 'Copiar texto'; }, 1500); }
      if (r && S.d) { var ref = refAtual(); $('clTxt' + r.getAttribute('data-refazer')).dataset.auto = '1'; textos(ref, r.getAttribute('data-refazer')); }
    });
    $('clPng4').addEventListener('click', function () { pngCanvas('4', 'Fig4_Nino34_IOS'); });
    $('clPng5').addEventListener('click', function () { pngCanvas('5', 'Fig5_ElNino_fortes'); });
    $('clPng6').addEventListener('click', function () { pngCanvas('6', 'Fig6_Prob_ENOS_CPC'); });
    $('clPng7').addEventListener('click', function () { if (S.d.iri) baixarUrl(DIR + S.d.iri.arquivo + '?t=' + Date.now(), 'Fig7_Pluma_IRI_' + nomeRef() + '.png'); });
    $('clZipC3s').addEventListener('click', function () {
      var c = S.d.c3s; if (!c) return;
      Object.keys(c.figuras).sort().reduce(function (p, k) {
        var f = c.figuras[k], nome = (k.indexOf('t2m') === 0 ? 'Fig8_C3S_T2m_' : 'Fig9_C3S_Prec_') + MES3[+f.valido.slice(5) - 1] + '_' + f.valido.slice(0, 4) + '.png';
        return p.then(function () { return baixarUrl(DIR + f.arquivo + '?t=' + Date.now(), nome); });
      }, Promise.resolve());
    });
    $('clCopiar').addEventListener('click', function () {
      var t = [['Indicador', 'Valor', 'Período', 'Fonte · atualização']].concat(LINHAS_RESUMO).map(function (l) { return l.join('\t'); }).join('\n');
      try { navigator.clipboard.writeText(t); } catch (e) { }
      $('clCopiar').textContent = 'Copiada'; setTimeout(function () { $('clCopiar').textContent = 'Copiar tabela'; }, 1500);
    });
    $('clCsv').addEventListener('click', function () {
      var q = function (s) { s = String(s); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
      var t = '﻿' + [['Indicador', 'Valor', 'Período', 'Fonte · atualização']].concat(LINHAS_RESUMO).map(function (l) { return l.map(q).join(';'); }).join('\r\n');
      baixarBlob(new Blob([t], { type: 'text/csv;charset=utf-8' }), 'Resumo_ENOS_' + nomeRef() + '.csv');
    });
  }

  function iniciar() {
    carregarCfg(); if (!montar()) return; ligar();
    // rajadas e umidade (INMET) e a aba do boletim em PDF: arquivos próprios
    ['mapas-climaticos/clima-inmet.js', 'mapas-climaticos/boletim.js'].forEach(function (src) {
      var s = document.createElement('script'); s.src = BASE + src + '?v=' + encodeURIComponent(window.VERSAO_APP || ''); s.setAttribute('data-src', src); document.body.appendChild(s);
    });
  }
  /** Usado pela aba 4: põe as figuras do ENOS no mês do boletim ('AAAA-MM'). Só muda se esse mês existir nas séries. */
  function definirRef(v) {
    if (!S.d) return Promise.resolve(false);
    var ok = serie('nino34', 3).some(function (r) { return txtMes(r.a, r.m) === v; });
    if (!ok || S.cfg.ref === v) return Promise.resolve(ok);
    S.cfg.ref = v; guardarCfg(); if ($('clRef')) $('clRef').value = v; desenharTudo(true); return Promise.resolve(true);
  }
  function garantirDados() {
    var dados = S.d ? Promise.resolve(S.d) : fetch(DIR + 'enos.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) { S.d = d; preencherCfg(); return d; });
    return Promise.all([dados, logosProntos()]).then(function () { desenharTudo(); return S.d; });
  }
  window.MapasClimaticosClima = { _S: S, abrir: abrir, rotEst: rotEst, definirRef: definirRef, garantirDados: garantirDados };   // para conferência no console
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();

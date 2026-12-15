/*
 * Reservatórios / Tendência — aba "Relatório (PDF)" (v1, 14/12/2026, Patrick/Claude; pedido da Josielli em 09/12).
 * Monta os dois documentos da equipe no modelo dos .docx (Open Sans, A4 retrato, cabeçalho e rodapé dos modelos):
 *   - Tendência Quinzenal de Precipitação (segundas): capa com período, edição, elaboração e APRESENTAÇÃO;
 *     pág. 2 com a Figura 1 (Week 1) e o texto da semana 1; pág. 3 com a Figura 2 (Week 2) e o texto da semana 2.
 *   - Previsão Reservatórios Minas Gerais (quintas): capa com APRESENTAÇÃO e a tabela dos 17 reservatórios;
 *     pág. 2 com o mapa (Figura 1).
 * Os mapas e as tabelas vêm da própria ferramenta: do modo Automático (GFS/outros modelos ou CPC) ou do Manual (desenho).
 * Os textos de cada semana têm um rascunho automático (faixa predominante e maior faixa de cada mesorregião), sempre editável.
 * A prévia (canvas) e o PDF (jsPDF) saem do mesmo cálculo de posições, como no relatório da Umidade Mínima.
 * Número da edição: sugerido pela semana (Tendência 10 = semana de 14/12/2026; Reservatórios 41 = quinta 17/12/2026),
 * editável; o último número usado fica guardado neste navegador e passa a ser a nova base.
 * Depende de: window.RESERV_API (app.js), window.ReservManual (manual.js, opcional), window.LayoutMapa,
 * reservatorios/modelo-relatorio.js, previsao/modelo/modelo-boletim.js (fontes) e previsao/lib/jspdf.umd.min.js (carregados ao abrir a aba).
 */
(function () {
  'use strict';
  var API = window.RESERV_API;
  if (!API || document.getElementById('relRes')) return;
  var BASE = window.BASE_DADOS || '../';
  var VER = ((document.currentScript && document.currentScript.src || '').match(/[?&]v=([^&]+)/) || [])[1] || 'r1';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var PT = 25.4 / 72, PAG = { w: 210, h: 297 };
  var MEM = 'reserv-relatorio-v1';
  var LINK_PREV = 'https://simge.mg.gov.br/previsoes-do-tempo', LINK_ARQ = 'https://simge.mg.gov.br/previs%C3%B5es';

  /* ======================= os dois produtos ======================= */
  var PROD = {
    tend: {
      nome: 'Tendência Quinzenal', dia: 'segundas', capa: 'tendCapa', pag: 'tendPag', base: { ed: 10, ref: '2026-12-14' },
      titulo: 'Tendência Quinzenal de Precipitação', arq: 'Tendencia_Quinzenal_Precipitacao',
      apresentacao: [
        'O documento é atualizado semanalmente nas segundas-feiras, com base no resultado da rodada atual do modelo GFS, com a previsão de chuva acumulada nas próximas duas semanas. O objetivo é fornecer um prognóstico para um intervalo de tempo mais distante, de modo a promover maior tempo de ação diante da probabilidade de grandes acumulados de chuva.',
        'Devido à dinâmica da atmosfera e às limitações dos modelos numéricos de previsão do tempo, as informações constantes neste documento devem ser consideradas como uma tendência, uma vez que a acurácia das previsões diminui significativamente com o aumento da antecedência — especialmente após 72 horas. Por isso, resultados mais precisos são geralmente obtidos por meio das previsões diárias, que utilizam dados mais atualizados e permitem um acompanhamento mais fiel da evolução das condições atmosféricas.',
        'Para acessar a previsão de tempo e de tempo severo, atualizadas diariamente, [[CLIQUE AQUI|' + LINK_PREV + ']].',
        'O documento com a previsão e os avisos para 24h e a tendência para 72h se encontra no menu Previsões, Arquivo Previsões ou [[CLIQUE AQUI|' + LINK_ARQ + ']].'
      ]
    },
    res: {
      nome: 'Reservatórios', dia: 'quintas', capa: 'resCapa', pag: 'resPag', base: { ed: 41, ref: '2026-12-17' },
      titulo: 'Previsão Reservatórios Minas Gerais', arq: 'Previsao_Reservatorios_MG',
      apresentacao: [
        'O documento é atualizado semanalmente nas quintas-feiras, com base no resultado da rodada atual do modelo GFS, com a tendência de chuva acumulada na próxima semana. É importante lembrar que, devido à dinâmica da atmosfera e às limitações dos modelos de tempo utilizados, as informações constantes no documento são consideradas como tendência devido à grande antecedência de previsão, que a partir de 72 horas decai em acurácia. Para acessar a previsão de tempo e de tempo severo, atualizadas diariamente, [[CLIQUE AQUI|' + LINK_PREV + ']].'
      ]
    }
  };

  /* ======================= datas ======================= */
  var MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  function partes(iso) { var p = String(iso || '').split('-'); return p.length === 3 ? { a: +p[0], m: +p[1], d: +p[2], dd: p[2], mm: p[1] } : null; }
  function hojeIso() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function extenso(iso) { var p = partes(iso); return p ? p.dd + ' de ' + MESES[p.m - 1] + ' de ' + p.a : '—'; }
  function periodoExtenso(de, ate) {   // "09 a 22 de dezembro de 2026" / "28 de dezembro de 2026 a 10 de janeiro de 2027"
    var a = partes(de), b = partes(ate); if (!a || !b) return '—';
    if (a.a !== b.a) return extenso(de) + ' a ' + extenso(ate);
    if (a.m !== b.m) return a.dd + ' de ' + MESES[a.m - 1] + ' a ' + b.dd + ' de ' + MESES[b.m - 1] + ' de ' + b.a;
    return a.dd + ' a ' + b.dd + ' de ' + MESES[b.m - 1] + ' de ' + b.a;
  }
  function periodoCurto(de, ate) { var a = partes(de), b = partes(ate); if (!a || !b) return '—'; return a.m === b.m ? a.dd + ' a ' + b.dd + '/' + b.mm : a.dd + '/' + a.mm + ' a ' + b.dd + '/' + b.mm; }
  function diasEntre(a, b) { return Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86400000); }
  function segundaDa(iso) { var d = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10))), w = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - w); return d.toISOString().slice(0, 10); }
  function temporada(iso) { var p = partes(iso) || partes(hojeIso()); return p.m >= 7 ? 'Período Chuvoso ' + p.a + '/' + (p.a + 1) : 'Período Chuvoso ' + (p.a - 1) + '/' + p.a; }

  /* ======================= memória (só conveniência deste navegador) ======================= */
  var EST = { prod: 'tend', origem: {}, textos: {}, ed: {}, temporada: {}, fonte: '' };
  try { var g = JSON.parse(localStorage.getItem(MEM) || 'null'); if (g && typeof g === 'object') Object.keys(EST).forEach(function (k) { if (g[k] != null) EST[k] = g[k]; }); } catch (e) { }
  function gravar() { try { localStorage.setItem(MEM, JSON.stringify(EST)); } catch (e) { } }
  function edicaoSugerida(prod, elab) {
    var b = (EST.ed[prod] && EST.ed[prod].ref) ? EST.ed[prod] : PROD[prod].base;
    var sem = Math.round(diasEntre(segundaDa(b.ref), segundaDa(elab || hojeIso())) / 7);
    return Math.max(1, b.ed + sem);
  }

  /* ======================= de onde vêm os mapas ======================= */
  var MAN = function () { return window.ReservManual; };
  function modoAtual() { var m = MAN(); return m && m.modo && m.modo() === 'manual' ? 'manual' : 'auto'; }
  function origem(prod) { return EST.origem[prod] || modoAtual(); }
  function labelDe(l) { return String(l == null ? '' : l); }
  // devolve { ok, falta, mapas:[{op, de, ate}], meso:[[{nome, pred, maior, predL, maiorL}]] , linhas:[{nome,sig,faixa}] }
  function dadosAuto(prod) {
    var A = API.APP(), op = API.mapOp || function () { return null; };
    if (prod === 'tend') {
      var w = A.weekly || {};
      if (!w.proc1 || !op('wk1Canvas')) return { ok: false, falta: 'Gere a Week 1 e a Week 2 na aba “Tendência · Week 1 + Week 2” (Buscar dados).' };
      if (!w.proc2 || !op('wk2Canvas')) return { ok: false, falta: 'A Week 2 não foi gerada (o modelo escolhido não chega a 14 dias). Use o GFS ou as imagens do CPC.' };
      var lab = w.labels || [];
      var conv = function (st) { return (st || []).map(function (s) { return { nome: s.name, pred: s.mode, maior: s.maxCls, predL: labelDe(lab[s.mode]), maiorL: labelDe(lab[s.maxCls]) }; }); };
      return { ok: true, mapas: [{ op: op('wk1Canvas'), de: API.datas('wk1Start'), ate: API.datas('wk1End') }, { op: op('wk2Canvas'), de: API.datas('wk2Start'), ate: API.datas('wk2End') }], meso: [conv(w.m1), conv(w.m2)] };
    }
    var r = A.reserv || {};
    if (!r.rows || !op('resCanvas')) return { ok: false, falta: 'Gere o mapa na aba “Reservatórios · Week 1” (Buscar dados).' };
    return { ok: true, mapas: [{ op: op('resCanvas'), de: API.datas('resStart'), ate: API.datas('resEnd') }], linhas: r.rows.map(function (x) { return { nome: x[0], sig: x[1], faixa: labelDe(x[2]) }; }) };
  }
  function dadosManual(prod) {
    var m = MAN();
    if (!m || !m.preparar) return Promise.resolve({ ok: false, falta: 'O modo Manual não está disponível nesta página.' });
    return m.preparar().then(function () {
      var ids = prod === 'tend' ? ['w1', 'w2'] : ['reserv'];
      var vazios = ids.filter(function (id) { return !m.nAreas(id); });
      if (vazios.length) return { ok: false, falta: 'No modo Manual, desenhe ou importe as áreas de ' + (prod === 'tend' ? (vazios.length > 1 ? 'Week 1 e Week 2' : vazios[0] === 'w1' ? 'Week 1' : 'Week 2') + ' (sub-aba Tendência)' : 'Reservatórios · Week 1') + '.' };
      var mapas = ids.map(function (id) { var d = m.datas(id); return { op: m.opMapa(id), de: d.de, ate: d.ate }; });
      if (prod === 'tend') return { ok: true, mapas: mapas, meso: ids.map(function (id) { return m.meso(id).map(function (s) { return { nome: s.nome, pred: s.pred, maior: s.maior, predL: m.nomeRank(id, s.pred), maiorL: m.nomeRank(id, s.maior) }; }); }) };
      return { ok: true, mapas: mapas, linhas: m.linhas('reserv').map(function (l) { return { nome: l.nome, sig: l.sig, faixa: m.nomeRank('reserv', l.rank) }; }) };
    });
  }
  function dados(prod) { return origem(prod) === 'manual' ? dadosManual(prod) : Promise.resolve(dadosAuto(prod)); }

  /* ======================= texto automático de cada semana ======================= */
  var MESO_NOME = {
    'TRIÂNGULO': ['Triângulo Mineiro', 'o'], 'NOROESTE': ['Noroeste', 'o'], 'NORTE': ['Norte', 'o'], 'JEQUITINHONHA': ['Jequitinhonha', 'o'],
    'VALE DO MUCURI': ['Vale do Mucuri', 'o'], 'CENTRAL': ['Central Mineira', 'a'], 'METROPOLITANA': ['Região Metropolitana', 'a'],
    'VALE DO RIO DOCE': ['Vale do Rio Doce', 'o'], 'OESTE': ['Oeste', 'o'], 'SUL DE MINAS': ['Sul de Minas', 'o'],
    'CAMPO DAS VERTENTES': ['Campo das Vertentes', 'o'], 'ZONA DA MATA': ['Zona da Mata', 'a']
  };
  var ORDEM = ['SUL DE MINAS', 'OESTE', 'CAMPO DAS VERTENTES', 'METROPOLITANA', 'ZONA DA MATA', 'CENTRAL', 'TRIÂNGULO', 'NOROESTE', 'VALE DO RIO DOCE', 'NORTE', 'JEQUITINHONHA', 'VALE DO MUCURI'];
  function chaveMeso(n) { n = String(n || '').toUpperCase().trim(); return MESO_NOME[n] ? n : Object.keys(MESO_NOME).filter(function (k) { return n.indexOf(k) >= 0; })[0] || n; }
  function nomeMeso(n) { var k = chaveMeso(n); return MESO_NOME[k] ? MESO_NOME[k][0] : String(n); }
  function lista(xs) { return xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' e ' + xs[xs.length - 1]; }
  function ordenar(ms) { return ms.slice().sort(function (a, b) { var i = ORDEM.indexOf(chaveMeso(a.nome)), j = ORDEM.indexOf(chaveMeso(b.nome)); return (i < 0 ? 99 : i) - (j < 0 ? 99 : j); }); }
  function lugar(ms, prep) {   // "no Sul de Minas e Oeste", "na Zona da Mata e Central Mineira"
    var o = ordenar(ms), k = chaveMeso(o[0].nome), art = MESO_NOME[k] ? MESO_NOME[k][1] : 'o';
    var pre = prep === 'em' ? (art === 'a' ? 'na ' : 'no ') : prep === 'para' ? 'para ' + art + ' ' : (art === 'a' ? 'da ' : 'do ');
    return pre + lista(o.map(function (m) { return nomeMeso(m.nome); }));
  }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function faixaTexto(l) {   // "80 - 100" → "entre 80 e 100 mm"; "> 200" → "acima de 200 mm"; base da Tendência → "abaixo de 20 mm"
    l = String(l || '').trim(); var m;
    if ((m = /(-?[\d.,]+)\s*(?:-|–|a)\s*([\d.,]+)/.exec(l))) return 'entre ' + m[1] + ' e ' + m[2] + ' mm';
    if ((m = /(?:>|acima de)\s*([\d.,]+)/i.exec(l))) return 'acima de ' + m[1] + ' mm';
    if ((m = /(?:<|abaixo de)\s*([\d.,]+)/i.exec(l))) return 'abaixo de ' + m[1] + ' mm';
    if (/n[ãa]o significativa|sem previs/i.test(l)) return 'abaixo de 20 mm';
    return l.toLowerCase();
  }
  function textoSemana(n, de, ate, st, anterior) {
    if (!st || !st.length) return '';
    var ord = n === 1 ? 'primeira' : 'segunda', intro = 'Na ' + ord + ' semana (' + periodoCurto(de, ate) + ')';
    var grupos = {}, ks = [];
    st.forEach(function (s) { var k = s.pred; if (!grupos[k]) { grupos[k] = []; ks.push(k); } grupos[k].push(s); });
    ks.sort(function (a, b) { return b - a; });
    var lab = function (k) { return faixaTexto(grupos[k][0].predL); };
    var maxMaior = Math.max.apply(null, st.map(function (s) { return s.maior; }));
    var picos = st.filter(function (s) { return s.maior === maxMaior; });
    var picoL = picos.length ? faixaTexto(picos[0].maiorL) : '';
    var frases = [];
    if (ks.length === 1) {
      var t = intro + ', os acumulados de precipitação ficam, em geral, ' + lab(ks[0]) + ' em todo o estado';
      if (maxMaior > ks[0]) t += ', podendo alcançar localmente ' + picoL + ' ' + lugar(picos, 'em');
      return t + '.';
    }
    var topo = grupos[ks[0]];
    var mantem = anterior && anterior.length && topo.some(function (s) { return anterior.indexOf(chaveMeso(s.nome)) >= 0; });
    var t0 = intro + (mantem ? ', a tendência é de manutenção dos maiores acumulados ' + lugar(topo, 'em') : ', os maiores acumulados de precipitação são previstos ' + lugar(topo, 'em')) + ', com volumes ' + lab(ks[0]);
    if (maxMaior > ks[0]) {
      var nosPicos = picos.filter(function (s) { return topo.indexOf(s) >= 0; });
      var onde = nosPicos.length ? nosPicos : picos;
      t0 += ', podendo alcançar localmente ' + picoL + (onde.length === topo.length && nosPicos.length === topo.length ? '' : ' ' + lugar(onde, 'em'));
    }
    frases.push(t0 + '.');
    var meio = ks.slice(1, -1), modelos = [
      function (ms, l) { return cap(lugar(ms, 'em')) + ', os totais variam ' + l; },
      function (ms, l) { return cap(lugar(ms, 'em')) + ' são esperados volumes ' + l; },
      function (ms, l) { return cap(lugar(ms, 'em')) + ', os acumulados ficam, em geral, ' + l; }
    ];
    for (var i = 0; i < meio.length; i += 2) {
      var a = modelos[(i / 2) % 3](grupos[meio[i]], lab(meio[i]));
      if (i + 1 < meio.length) a += ', enquanto ' + lugar(grupos[meio[i + 1]], 'em') + ((i / 2) % 3 === 1 ? ' os totais ficam ' : ' são esperados volumes ') + lab(meio[i + 1]);
      frases.push(a + '.');
    }
    var fim = grupos[ks[ks.length - 1]];
    frases.push('Já ' + lugar(fim, 'em') + ', são previstos os menores volumes, em geral ' + lab(ks[ks.length - 1]) + '.');
    return frases.join(' ');
  }
  function textosAutomaticos(d) {
    var t1 = textoSemana(1, d.mapas[0].de, d.mapas[0].ate, d.meso[0]);
    var k0 = d.meso[0].length ? Math.max.apply(null, d.meso[0].map(function (s) { return s.pred; })) : null;
    var topo1 = d.meso[0].filter(function (s) { return s.pred === k0; }).map(function (s) { return chaveMeso(s.nome); });
    var t2 = textoSemana(2, d.mapas[1].de, d.mapas[1].ate, d.meso[1], topo1);
    return [t1, t2];
  }

  /* ======================= fontes, jsPDF e imagens ======================= */
  function script(src) {
    return new Promise(function (ok, falha) {
      var s = document.createElement('script'); s.src = src; s.async = false;
      s.onload = ok; s.onerror = function () { falha(new Error('Não carregou ' + src)); };
      document.head.appendChild(s);
    });
  }
  var pronto = null, MED = null;
  function preparar() {
    if (pronto) return pronto;
    pronto = Promise.all([
      window.MODELO_RELATORIO_RES ? 1 : script(BASE + 'reservatorios/modelo-relatorio.js?v=' + VER),
      window.MODELO_BOLETIM ? 1 : script(BASE + 'previsao/modelo/modelo-boletim.js?v=' + VER),
      (window.jspdf && window.jspdf.jsPDF) ? 1 : script(BASE + 'previsao/lib/jspdf.umd.min.js?v=' + VER),
      window.LayoutMapa ? 1 : script(BASE + 'assets/layout-mapa.js?v=' + VER)
    ]).then(function () {
      var F = window.MODELO_BOLETIM.fontes;
      return Promise.all([['regular', '400'], ['bold', '700']].map(function (f) {
        var bin = atob(F[f[0]]), u = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        var ff = new FontFace('RelResOpenSans', u.buffer, { weight: f[1] }); document.fonts.add(ff); return ff.load();
      }));
    }).then(function () { MED = novoDoc(); });
    pronto.catch(function () { pronto = null; });
    return pronto;
  }
  function novoDoc() {
    var F = window.MODELO_BOLETIM.fontes, d = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    d.addFileToVFS('OpenSans-Regular.ttf', F.regular); d.addFont('OpenSans-Regular.ttf', 'OpenSans', 'normal');
    d.addFileToVFS('OpenSans-Bold.ttf', F.bold); d.addFont('OpenSans-Bold.ttf', 'OpenSans', 'bold');
    return d;
  }
  function fonte(doc, f, pt) { doc.setFont('OpenSans', f === 'B' ? 'bold' : 'normal'); doc.setFontSize(pt); }
  function larg(txt, f, pt) { fonte(MED, f, pt); return MED.getTextWidth(txt); }

  /* ======================= texto: **negrito**, [[link|url]] e quebra justificada ======================= */
  var AZUL = '#1155cc';
  function blocos(par, fBase) {   // palavras com fonte, cor e link; pedaços sem espaço entre si formam um bloco
    var out = [], neg = false;
    par.split(/(\*\*|\[\[[^\]]+\]\])/).forEach(function (p) {
      if (!p) return;
      if (p === '**') { neg = !neg; return; }
      var lk = /^\[\[([^|\]]+)\|([^\]]+)\]\]$/.exec(p);
      var txt = lk ? lk[1] : p, extra = lk ? { f: 'B', cor: AZUL, url: lk[2], sub: true } : { f: neg ? 'B' : (fBase || 'R') };
      txt.split(/(\s+)/).forEach(function (w) {
        if (!w) return;
        if (/^\s+$/.test(w)) { out.push({ esp: true }); return; }
        out.push({ t: w, f: extra.f, cor: extra.cor, url: extra.url, sub: extra.sub });
      });
    });
    var bs = [], at = null;
    out.forEach(function (w) { if (w.esp) { at = null; return; } if (!at) { at = { partes: [] }; bs.push(at); } at.partes.push(w); });
    return bs;
  }
  // devolve o y da próxima linha; alin: 'j' (justificado), 'c' (centro), 'l' (esquerda); recuo: 1ª linha
  function quebrar(par, x, y, w, pt, lh, itens, o) {
    o = o || {};
    var bs = blocos(par, o.f);
    bs.forEach(function (b) { b.w = b.partes.reduce(function (s, p) { p.w = larg(p.t, p.f, pt); return s + p.w; }, 0); });
    var esp = larg(' ', 'R', pt), linhas = [], lin = [], lw = 0, rec = o.recuo || 0;
    bs.forEach(function (b) {
      var lim = w - (linhas.length ? 0 : rec), nw = lin.length ? lw + esp + b.w : b.w;
      if (lin.length && nw > lim) { linhas.push(lin); lin = [b]; lw = b.w; } else { lin.push(b); lw = nw; }
    });
    if (lin.length) linhas.push(lin);
    linhas.forEach(function (ln, i) {
      var x0 = x + (i ? 0 : rec), lw2 = w - (i ? 0 : rec);
      var soma = ln.reduce(function (s, b) { return s + b.w; }, 0), ult = i === linhas.length - 1;
      var gap = (o.alin === 'j' && !ult && ln.length > 1) ? (lw2 - soma) / (ln.length - 1) : esp;
      var tot = soma + esp * (ln.length - 1), cx = o.alin === 'c' ? x + (w - tot) / 2 : x0;
      ln.forEach(function (b) {
        var px = cx;
        b.partes.forEach(function (p) {
          itens.push({ k: 't', s: p.t, f: p.f, pt: pt, x: px, y: y, cor: p.cor });
          if (p.sub) {   // sublinhado contínuo entre as palavras do mesmo link ("CLIQUE AQUI")
            var ul = null; for (var q = itens.length - 1; q >= Math.max(0, itens.length - 4); q--) if (itens[q].k === 'l' && itens[q].url === p.url && itens[q].y === y + 0.45) { ul = itens[q]; break; }
            if (ul && px - ul.x2 < esp * 1.5 + gap) ul.x2 = px + p.w; else itens.push({ k: 'l', x1: px, x2: px + p.w, y: y + 0.45, cor: p.cor, w: 0.25, url: p.url });
          }
          if (p.url) itens.push({ k: 'a', x: px, y: y - pt * PT * 0.8, w: p.w, h: pt * PT * 1.05, url: p.url });
          px += p.w;
        });
        cx += b.w + gap;
      });
      y += lh;
    });
    return y;
  }

  /* ======================= páginas ======================= */
  var MX = 30, TW = 150, FIM = 266;   // margens do modelo (3 cm), largura do texto e limite acima do rodapé
  function cabecalho(it, R, capa) {
    var c = R[capa];
    if (/Capa$/.test(capa)) it.push({ k: 'i', src: c.src, x: 0.17, y: 0, w: 212.1, h: 212.1 * c.px[1] / c.px[0] });
    else it.push({ k: 'i', src: c.src, x: -0.18, y: 0, w: 210.1, h: 210.1 * c.px[1] / c.px[0] });
    var r = R.rodape; it.push({ k: 'i', src: r.src, x: 0, y: PAG.h - 210 * r.px[1] / r.px[0], w: 210, h: 210 * r.px[1] / r.px[0] });
  }
  function centro(it, s, f, pt, y, cor) { it.push({ k: 't', s: s, f: f, pt: pt, x: (PAG.w - larg(s, f, pt)) / 2, y: y, cor: cor }); }
  function capa(P, d, it) {
    centro(it, 'Período de Referência: ' + d.periodo, 'B', 12, 57.6);
    centro(it, 'Edição: ' + d.edicao + (d.temporada ? ' - ' + d.temporada : ''), 'R', 12, 65.0);
    centro(it, 'Elaboração: ' + extenso(d.elab), 'R', 12, 71.4);
    it.push({ k: 'l', x1: MX, x2: MX + TW, y: 74.6, cor: '#8a8a8a', w: 0.35 });
    centro(it, 'APRESENTAÇÃO', 'B', 12, 88.3);
  }
  function figura(it, src, x, y, w, h) {
    if (src) it.push({ k: 'i', src: src, x: x, y: y, w: w, h: h, borda: true });
    else it.push({ k: 'r', x: x, y: y, w: w, h: h, txt: 'Mapa indisponível' });
  }
  function legendaFig(it, rot, resto, pt, y, alin) {   // "Figura 1 –" em negrito + texto normal
    return quebrar('**' + rot + '** ' + resto, MX, y, TW, pt, pt * PT * 1.36, it, { alin: alin || 'c' });
  }
  function montarTend(d) {
    var R = window.MODELO_RELATORIO_RES, P = PROD.tend, pags = [], aviso = '';
    var p1 = []; cabecalho(p1, R, P.capa); capa(P, d, p1);
    var y = 102.2, LH = 6.33;
    P.apresentacao.forEach(function (par, i) { if (i) y += LH; y = quebrar(par.replace('do modelo GFS', 'do modelo ' + (d.modelo || 'GFS')), MX, y, TW, 12, LH, p1, { alin: 'j' }); });
    pags.push(p1);
    var MW = 150, MH = MW * 210 / 297;
    [0, 1].forEach(function (k) {
      var it = []; cabecalho(it, R, P.pag);
      var y0 = 25.3;
      if (k === 0) { centro(it, 'TENDÊNCIA DE PRECIPITAÇÃO', 'B', 12, 28.1); y0 = 30.4; }
      figura(it, d.figs[k], MX, y0, MW, MH);
      var yl = legendaFig(it, 'Figura ' + (k + 1) + ' –', 'Previsão da Precipitação Acumulada para a Semana ' + (k + 1), 10, y0 + MH + 4.9);
      var yt = yl - 10 * PT * 1.36 + 10.9;
      String(d.textos[k] || '').split(/\n\s*\n/).map(function (s) { return s.replace(/\s*\n\s*/g, ' ').trim(); }).filter(Boolean).forEach(function (par, i) {
        if (i) yt += LH; yt = quebrar(par, MX, yt, TW, 12, LH, it, { alin: 'j' });
      });
      if (yt - LH > FIM) aviso = 'O texto da Semana ' + (k + 1) + ' não cabe na página. Encurte o texto.';
      pags.push(it);
    });
    return { paginas: pags, aviso: aviso };
  }
  function montarRes(d) {
    var R = window.MODELO_RELATORIO_RES, P = PROD.res, pags = [], aviso = '';
    var p1 = []; cabecalho(p1, R, P.capa); capa(P, d, p1);
    var LH = 5.78, y = quebrar(P.apresentacao[0].replace('do modelo GFS', 'do modelo ' + (d.modelo || 'GFS')), MX, 103.2, TW, 12, LH, p1, { alin: 'j', recuo: 12.7 });
    var yh = y - LH + 14.7;
    p1.push({ k: 't', s: 'TENDÊNCIA DE PRECIPITAÇÃO (mm) NOS PRÓXIMOS 7 DIAS', f: 'B', pt: 12, x: MX, y: yh });
    var yT = tabelaRes(p1, d.linhas, yh + 10.6);
    if (yT > FIM) aviso = 'A tabela passou do limite da página.';
    pags.push(p1);
    var p2 = []; cabecalho(p2, R, P.pag);
    var MW = 167, MH = MW * 210 / 297, mx = (PAG.w - MW) / 2;
    figura(p2, d.figs[0], mx, 34, MW, MH);
    legendaFig(p2, 'Figura 1:', 'Tendência de chuvas (mm) nos reservatórios de Minas Gerais. Fonte: ' + (d.fonte || '—'), 9, 34 + MH + 9.5);
    pags.push(p2);
    return { paginas: pags, aviso: aviso };
  }
  // duas tabelas lado a lado (9 + 8 reservatórios), como no modelo: cabeçalho #12547a, linhas alternadas #e5f2f8
  function tabelaRes(it, linhas, y0) {
    var metade = Math.ceil(linhas.length / 2), cols = [38, 15, 19], xs = [MX, MX + 78];
    var fim = y0;
    [linhas.slice(0, metade), linhas.slice(metade)].forEach(function (ls, t) {
      var x = xs[t], y = y0, W = cols[0] + cols[1] + cols[2], hc = 8.6;
      it.push({ k: 'r', x: x, y: y, w: W, h: hc, fill: '#12547a' });
      var cy = y + hc / 2 + 1.25;
      it.push({ k: 't', s: 'Reservatório', f: 'B', pt: 10, x: x + 1.9, y: cy, cor: '#ffffff' });
      it.push({ k: 't', s: 'Abrev.', f: 'B', pt: 10, x: x + cols[0] + (cols[1] - larg('Abrev.', 'B', 10)) / 2, y: cy, cor: '#ffffff' });
      var xp = x + cols[0] + cols[1];
      it.push({ k: 't', s: 'Precip.', f: 'B', pt: 10, x: xp + (cols[2] - larg('Precip.', 'B', 10)) / 2, y: y + 3.9, cor: '#ffffff' });
      it.push({ k: 't', s: '(mm)', f: 'B', pt: 8, x: xp + (cols[2] - larg('(mm)', 'B', 8)) / 2, y: y + 7.1, cor: '#ffffff' });
      y += hc;
      ls.forEach(function (l, i) {
        var nm = [], tmp = [];
        quebrar(l.nome, 0, 0, cols[0] - 3.2, 10, 4.3, tmp, { alin: 'l' });
        var nlin = 1 + tmp.filter(function (o) { return o.k === 't'; }).reduce(function (s, o) { return Math.max(s, Math.round(o.y / 4.3)); }, 0);
        var h = 5.45 + (nlin - 1) * 4.3;
        if (i % 2 === 0) it.push({ k: 'r', x: x, y: y, w: W, h: h, fill: '#e5f2f8' });
        var by = y + (h - (nlin - 1) * 4.3) / 2 + 1.3;
        tmp.forEach(function (o) { if (o.k === 't') { o.x += x + 1.9; o.y += by; nm.push(o); } });
        nm.forEach(function (o) { it.push(o); });
        var mid = y + h / 2 + 1.3;
        it.push({ k: 't', s: l.sig, f: 'R', pt: 10, x: x + cols[0] + (cols[1] - larg(l.sig, 'R', 10)) / 2, y: mid });
        var pf = 10; while (pf > 6 && larg(l.faixa, 'R', pf) > cols[2] - 1.2) pf -= 0.5;   // rótulo longo: letra menor, sem invadir a coluna
        it.push({ k: 't', s: l.faixa, f: 'R', pt: pf, x: xp + (cols[2] - larg(l.faixa, 'R', pf)) / 2, y: mid });
        y += h;
      });
      fim = Math.max(fim, y);
    });
    return fim;
  }

  /* ======================= desenho: canvas (prévia) e PDF ======================= */
  var imgs = {};
  function imagem(src) {
    if (!imgs[src]) imgs[src] = new Promise(function (ok, falha) { var im = new Image(); im.onload = function () { ok(im); }; im.onerror = falha; im.src = src; });
    return imgs[src];
  }
  function hexRgb(h) { h = String(h || '#000000').replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
  function noCanvas(cv, it) {
    var esc2 = cv.width / PAG.w, g = cv.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.setTransform(esc2, 0, 0, esc2, 0, 0);
    var fontes = it.filter(function (o) { return o.k === 'i'; });
    return Promise.all(fontes.map(function (o) { return imagem(o.src).catch(function () { return null; }); })).then(function (ims) {
      var n = 0;
      it.forEach(function (o) {
        if (o.k === 'i') { var im = ims[n++]; if (im) g.drawImage(im, o.x, o.y, o.w, o.h); if (o.borda) { g.strokeStyle = '#c9d3dd'; g.lineWidth = 0.2; g.strokeRect(o.x, o.y, o.w, o.h); } }
        else if (o.k === 't') { g.font = (o.f === 'B' ? '700 ' : '400 ') + (o.pt * PT) + 'px RelResOpenSans'; g.fillStyle = o.cor || '#000'; g.textBaseline = 'alphabetic'; g.fillText(o.s, o.x, o.y); }
        else if (o.k === 'l') { g.strokeStyle = o.cor || '#000'; g.lineWidth = Math.max(o.w, 0.15); g.beginPath(); g.moveTo(o.x1, o.y); g.lineTo(o.x2, o.y); g.stroke(); }
        else if (o.k === 'r') {
          g.fillStyle = o.fill || '#f3f6f9'; g.fillRect(o.x, o.y, o.w, o.h);
          if (o.txt) { g.fillStyle = '#7a8b96'; g.font = '400 ' + (10 * PT) + 'px RelResOpenSans'; g.textAlign = 'center'; g.fillText(o.txt, o.x + o.w / 2, o.y + o.h / 2); g.textAlign = 'left'; }
        }
      });
    });
  }
  function emPdf(pags, titulo) {
    var d = novoDoc();
    pags.forEach(function (it, n) {
      if (n) d.addPage('a4', 'portrait');
      it.forEach(function (o) {
        if (o.k === 'i') { d.addImage(o.src, /^data:image\/png/.test(o.src) ? 'PNG' : 'JPEG', o.x, o.y, o.w, o.h, undefined, 'FAST'); if (o.borda) { d.setDrawColor(201, 211, 221); d.setLineWidth(0.2); d.rect(o.x, o.y, o.w, o.h); } }
        else if (o.k === 't') { fonte(d, o.f, o.pt); var c = hexRgb(o.cor); d.setTextColor(c[0], c[1], c[2]); d.text(o.s, o.x, o.y); }
        else if (o.k === 'l') { var cl = hexRgb(o.cor); d.setDrawColor(cl[0], cl[1], cl[2]); d.setLineWidth(o.w); d.line(o.x1, o.y, o.x2, o.y); }
        else if (o.k === 'r') { var cf = hexRgb(o.fill || '#f3f6f9'); d.setFillColor(cf[0], cf[1], cf[2]); d.rect(o.x, o.y, o.w, o.h, 'F'); }
        else if (o.k === 'a') d.link(o.x, o.y, o.w, o.h, { url: o.url });
      });
    });
    d.setProperties({ title: titulo, subject: titulo + ' - SIMGE/IGAM', creator: 'Ferramentas de Meteorologia SIMGE/IGAM' });
    return d.output('blob');
  }

  /* ======================= mapas em JPEG (mesmo layout dos PNG da ferramenta) ======================= */
  var CACHE_MAPA = {};
  function chaveOp(op) {
    if (!op) return '';
    return [op.titulo, op.textoValidade, op.credito, (op.areas || []).length, (op.areas || []).map(function (a) { return a.fill; }).join(''), op.imagem ? String(op.imagem.length || op.imagem.width || 1) : 0,
      (op.isolinhas || []).length, (op.pontos || []).length, (op.cidades || []).length, (op.legenda || []).map(function (l) { return l.label; }).join('|')].join('#');
  }
  function mapaJpeg(op) {
    if (!op || !window.LayoutMapa) return Promise.resolve('');
    var k = chaveOp(op);
    if (CACHE_MAPA[k]) return CACHE_MAPA[k];
    if (Object.keys(CACHE_MAPA).length > 6) CACHE_MAPA = {};
    CACHE_MAPA[k] = LayoutMapa.canvas(op, 200).then(function (c) { return c.toDataURL('image/jpeg', 0.9); });
    CACHE_MAPA[k].catch(function () { delete CACHE_MAPA[k]; });
    return CACHE_MAPA[k];
  }
  function faixaTabela(l) {   // como no modelo: "25 - 30", "> 200"
    l = String(l || '').replace(/\s*mm\s*$/i, '').trim();
    if (/n[ãa]o significativa|sem previs/i.test(l)) return '< 20';
    l = l.replace(/^acima de\s*/i, '> ').replace(/^abaixo de\s*/i, '< ');
    return l.replace(/\s*[–-]\s*/, ' - ');
  }
  function fonteDoMapa(op) { var m = /Fonte de dados:\s*(.*?)\s*-\s*SIMGE\/IGAM/i.exec(op && op.credito || ''); return m ? m[1] : 'GFS/NCEP/NOAA'; }

  /* ======================= tela ======================= */
  var PROD_ATUAL = PROD[EST.prod] ? EST.prod : 'tend', DADOS = null, armado = 0;
  function st(t, c) { var e = $('rpStatus'); if (e) { e.className = 'status' + (c ? ' rp-' + c : ''); e.innerHTML = t; } }
  // 15/12/2026: a chave leva a fonte e a rodada do mapa: trocar o modelo não deixa o texto de um modelo com o mapa de outro
  function chaveTextos(d) { return d && d.mapas ? d.mapas.map(function (m) { return (m.de || '') + '_' + (m.ate || ''); }).join('|') + '|' + origem('tend') + (origem('tend') === 'auto' ? '|' + d.mapas.map(function (m) { return (m.op && m.op.credito || '') + (m.op && m.op.textoValidade || ''); }).join('|') : '') : ''; }
  // textos já escritos para outros mapas (ex.: outro modelo) ficam guardados e voltam quando o mapa voltar
  function guardarTextos() { var T = EST.textos.tend; if (!T || !T.chave) return; var h = (EST.textos.antes || []).filter(function (x) { return x.chave !== T.chave; }); h.unshift(T); EST.textos.antes = h.slice(0, 8); }
  // "modelo GFS" da APRESENTAÇÃO conforme o mapa (modo Automático); as imagens do CPC são do GFS e o Manual mantém o texto do modelo
  function modeloDoMapa(prod) {
    if (origem(prod) === 'manual' || !API) return 'GFS';
    var A = API.APP(), x = prod === 'tend' ? (A.weekly || {}).proc1 : (A.reserv || {}).proc, M = x && x.gfs && API.MODELOS_RES[x.modelo];
    return M ? M.sub.replace(/^Modelo /, '') : 'GFS';
  }
  function camposDoc(prod, d) {
    var elab = $('rpElab').value || hojeIso();
    return {
      periodo: periodoExtenso(d.mapas[0].de, d.mapas[d.mapas.length - 1].ate),
      edicao: ('0' + (parseInt($('rpEd').value, 10) || edicaoSugerida(prod, elab))).slice(-2),
      temporada: $('rpTemp').value.trim(), elab: elab, modelo: modeloDoMapa(prod)
    };
  }
  function preencherCampos() {
    var p = PROD_ATUAL, elab = $('rpElab').value || hojeIso();
    $('rpElab').value = elab;
    $('rpEd').value = edicaoSugerida(p, elab);
    $('rpTemp').value = EST.temporada[p] || temporada(elab);
    document.querySelectorAll('#rpProd button').forEach(function (b) { var on = b.dataset.p === p; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); });
    document.querySelectorAll('#rpOrigem button').forEach(function (b) { var on = b.dataset.o === origem(p); b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); });
    $('rpBlocoTend').hidden = p !== 'tend'; $('rpBlocoRes').hidden = p !== 'res';
    $('rpPdfTend').hidden = p !== 'tend'; $('rpPdfRes').hidden = p !== 'res';
    $('rpTitulo').textContent = PROD[p].titulo;
    $('rpQuando').textContent = 'Enviado às ' + PROD[p].dia + ' · ' + (p === 'tend' ? 'Week 1 + Week 2, um texto para cada semana' : 'Week 1: mapa e tabela dos 17 reservatórios');
  }
  // carrega mapas/tabelas, preenche os textos (rascunho automático na 1ª vez de cada período) e desenha a prévia
  var fila = 0;
  function previa() {
    var n = ++fila, p = PROD_ATUAL;
    return preparar().then(function () { return dados(p); }).then(function (d) {
      if (n !== fila) return;
      DADOS = d;
      $('rpOrigemInfo').innerHTML = d.ok ? '<b>' + (origem(p) === 'manual' ? 'Modo Manual' : 'Modo Automático') + ':</b> ' + esc(d.mapas.map(function (m, i) { return (p === 'tend' ? 'Week ' + (i + 1) + ' ' : '') + periodoCurto(m.de, m.ate) + '/' + (m.ate || '').slice(0, 4); }).join(' · ')) : esc(d.falta);
      $('rpOrigemInfo').className = 'small rpInfo' + (d.ok ? '' : ' rp-aviso');
      if (!d.ok) { desenharVazio(); $('rpPdfTend').disabled = $('rpPdfRes').disabled = true; st(esc(d.falta), 'aviso'); return; }
      if (p === 'tend') {
        var k = chaveTextos(d), T = EST.textos.tend || {};
        if (T.chave !== k) { guardarTextos(); T = (EST.textos.antes || []).filter(function (x) { return x.chave === k; })[0] || {}; if (T.chave) { EST.textos.tend = T; gravar(); } }
        if (T.chave !== k || (!T.t1 && !T.t2)) { var a = textosAutomaticos(d); EST.textos.tend = { chave: k, t1: a[0], t2: a[1] }; gravar(); }
        $('rpTxt1').value = EST.textos.tend.t1 || ''; $('rpTxt2').value = EST.textos.tend.t2 || '';
        $('rpSem1').textContent = 'Semana 1 (' + periodoCurto(d.mapas[0].de, d.mapas[0].ate) + ')';
        $('rpSem2').textContent = 'Semana 2 (' + periodoCurto(d.mapas[1].de, d.mapas[1].ate) + ')';
      } else {
        var fk = fonteDoMapa(d.mapas[0].op);
        if (!$('rpFonte').value || $('rpFonte').dataset.auto === '1') { $('rpFonte').value = fk; $('rpFonte').dataset.auto = '1'; }
      }
      return desenhar(n);
    }).catch(function (e) { console.error(e); st('Não foi possível montar o relatório: ' + esc(e && e.message || e), 'erro'); });
  }
  function montarAtual() {
    var p = PROD_ATUAL, d = DADOS;
    return Promise.all(d.mapas.map(function (m) { return mapaJpeg(m.op); })).then(function (figs) {
      var c = camposDoc(p, d); c.figs = figs;
      if (p === 'tend') { c.textos = [$('rpTxt1').value, $('rpTxt2').value]; return montarTend(c); }
      c.linhas = d.linhas.map(function (l) { return { nome: l.nome, sig: l.sig, faixa: faixaTabela(l.faixa) }; }); c.fonte = $('rpFonte').value.trim(); return montarRes(c);
    });
  }
  function desenhar(n) {
    st('Montando a prévia…', 'lendo');
    return montarAtual().then(function (doc) {
      if (n && n !== fila) return;
      var box = $('rpPrev'), cvs = box.querySelectorAll('canvas');
      if (cvs.length !== doc.paginas.length) {
        box.innerHTML = doc.paginas.map(function (x, i) { return '<div class="rpPag"><span>Página ' + (i + 1) + '</span><canvas width="1050" height="1485"></canvas></div>'; }).join('');
        cvs = box.querySelectorAll('canvas');
      }
      return Promise.all(doc.paginas.map(function (it, i) { return noCanvas(cvs[i], it); })).then(function () {
        $('rpPdfTend').disabled = $('rpPdfRes').disabled = false;
        if (doc.aviso) st(doc.aviso, 'aviso'); else st('Prévia atualizada (' + doc.paginas.length + ' páginas A4). O PDF sai igual a esta prévia.', 'ok');
      });
    });
  }
  function desenharVazio() { $('rpPrev').innerHTML = '<div class="rpVazio">A prévia aparece aqui quando os mapas estiverem gerados.</div>'; }
  var tm = 0;
  function depois() { clearTimeout(tm); tm = setTimeout(function () { guardarCampos(); if (DADOS && DADOS.ok) desenhar(++fila); }, 350); }
  function guardarCampos() {
    var p = PROD_ATUAL;
    EST.temporada[p] = $('rpTemp').value.trim();
    if (p === 'tend' && EST.textos.tend) { EST.textos.tend.t1 = $('rpTxt1').value; EST.textos.tend.t2 = $('rpTxt2').value; }
    gravar();
  }
  function baixar(nome, blob) { var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000); }
  function gerarPdf(prod, b) {
    if (prod !== PROD_ATUAL) { escolherProd(prod); }
    var t = b.textContent; b.disabled = true; b.textContent = 'Gerando PDF…';
    return preparar().then(function () { return dados(prod); }).then(function (d) {
      if (!d.ok) throw new Error(d.falta);
      DADOS = d; return montarAtual();
    }).then(function (doc) {
      var c = camposDoc(prod, DADOS), p = partes(c.elab);
      var nome = PROD[prod].arq + '_' + c.edicao + '_' + p.dd + p.mm + String(p.a).slice(-2) + '.pdf';
      baixar(nome, emPdf(doc.paginas, PROD[prod].titulo + ' - Edição ' + c.edicao));
      EST.ed[prod] = { ed: parseInt(c.edicao, 10), ref: c.elab }; guardarCampos();
      st('PDF gerado: <b>' + esc(nome) + '</b>' + (doc.aviso ? ' — atenção: ' + esc(doc.aviso) : ''), doc.aviso ? 'aviso' : 'ok');
    }).catch(function (e) { st('Não foi possível gerar o PDF: ' + esc(e && e.message || e), 'erro'); })
      .then(function () { b.disabled = false; b.textContent = t; });
  }
  function escolherProd(p) { PROD_ATUAL = p; EST.prod = p; gravar(); preencherCampos(); previa(); }
  function regerarTextos() {
    if (!DADOS || !DADOS.ok || PROD_ATUAL !== 'tend') { st('Gere os mapas da Week 1 e da Week 2 primeiro.', 'aviso'); return; }
    var tem = $('rpTxt1').value.trim() || $('rpTxt2').value.trim();
    if (tem && Date.now() - armado > 4000) { armado = Date.now(); st('Os dois textos serão substituídos pelo rascunho automático. Clique de novo em “Refazer os textos a partir dos mapas” para confirmar.', 'aviso'); return; }
    armado = 0;
    var a = textosAutomaticos(DADOS); $('rpTxt1').value = a[0]; $('rpTxt2').value = a[1];
    EST.textos.tend = { chave: chaveTextos(DADOS), t1: a[0], t2: a[1] }; gravar(); desenhar(++fila);
  }

  /* ======================= montagem da aba ======================= */
  function abrir() {
    document.querySelectorAll('.tabs .tab').forEach(function (x) { x.classList.remove('active'); });
    document.querySelectorAll('.panel').forEach(function (x) { x.classList.remove('active'); });
    $('rpTabBtn').classList.add('active'); $('relRes').classList.add('active');
    try { sessionStorage.setItem('reservRelAberta', '1'); } catch (e) { }
    preencherCampos(); previa();
  }
  function estilo() {
    var s = document.createElement('style');
    s.textContent =
      '.tab.rpTab{border-style:dashed}.tab.rpTab.active{border-style:solid}' +
      '#relRes .rpGrid{display:grid;grid-template-columns:minmax(330px,430px) 1fr;gap:16px;align-items:start}' +
      '#relRes .rpSeg{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px}' +
      '#relRes .rpSeg button{flex:1 1 160px;text-align:left;border:1px solid var(--line);background:#fff;border-radius:11px;padding:9px 12px;cursor:pointer;color:var(--text)}' +
      '#relRes .rpSeg button b{display:block;font-size:14px}#relRes .rpSeg button span{display:block;font-size:12px;color:var(--muted);margin-top:2px}' +
      '#relRes .rpSeg button.active{border-color:var(--accent);background:var(--accent-bg);box-shadow:inset 0 0 0 1px var(--accent)}#relRes .rpSeg button.active b{color:var(--accent)}' +
      '#relRes .rpSeg.mini button{flex:1 1 120px;padding:7px 10px}#relRes .rpSeg.mini button b{font-size:13px}' +
      '#relRes label{display:block;font-size:12px;font-weight:700;color:#33445c;margin:10px 0 4px}' +
      '#relRes input[type=text],#relRes input[type=date],#relRes input[type=number],#relRes textarea{width:100%;border:1px solid var(--line);border-radius:9px;padding:8px 10px;font:14px Arial,Helvetica,sans-serif;color:var(--text);background:#fff}' +
      '#relRes textarea{min-height:170px;line-height:1.45;resize:vertical}' +
      '#relRes .rpLinha{display:grid;grid-template-columns:90px 1fr;gap:8px}#relRes .rpLinha2{display:grid;grid-template-columns:1fr 1fr;gap:8px}' +
      '#relRes .rpInfo{margin:2px 0 4px;padding:8px 10px;border-radius:9px;background:#f7f9fc;border:1px solid var(--line)}' +
      '#relRes .rp-aviso{background:#fff8e6;border-color:#f0c75e;color:#5c3500}#relRes .status.rp-ok{background:#eef8f3;border-color:#a8d5bf;color:#14513f}#relRes .status.rp-erro{background:#fdeeee;border-color:#f0b4b4;color:#7a1f1f}' +
      '#relRes .rpBtns{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}#relRes .rpBtns button{padding:10px 14px;border-radius:10px;font-weight:700;cursor:pointer;border:0}' +
      '#relRes .rpPrev{display:flex;flex-direction:column;gap:14px;align-items:center;background:#e9eef4;border-radius:12px;padding:14px;max-height:calc(100vh - 190px);overflow:auto}' +
      '#relRes .rpPag{width:100%;max-width:640px}#relRes .rpPag span{display:block;font-size:11px;color:var(--muted);margin:0 0 4px}' +
      '#relRes .rpPag canvas{width:100%;height:auto;display:block;background:#fff;box-shadow:0 2px 10px rgba(15,42,74,.18)}' +
      '#relRes .rpVazio{padding:60px 20px;color:var(--muted);font-size:13px;text-align:center}' +
      '#relRes .rpSobre{font-size:12px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--accent)}' +
      '#relRes [hidden]{display:none!important}' +
      '@media(max-width:1100px){#relRes .rpGrid{grid-template-columns:1fr}}';
    document.head.appendChild(s);
  }
  function montar() {
    var tabs = document.querySelector('.tabs'), main = document.querySelector('main');
    if (!tabs || !main || $('relRes')) return;
    estilo();
    var bt = document.createElement('button'); bt.type = 'button'; bt.className = 'tab rpTab'; bt.id = 'rpTabBtn'; bt.dataset.tab = 'relRes'; bt.textContent = 'Relatório (PDF)';
    tabs.appendChild(bt);
    bt.addEventListener('click', abrir);
    var sec = document.createElement('section'); sec.id = 'relRes'; sec.className = 'panel';
    sec.innerHTML =
      '<div class="rpGrid"><aside class="card">' +
      '<div class="rpSobre">Relatório em PDF</div><h2 id="rpTitulo" style="margin:2px 0 2px"></h2><div class="small" id="rpQuando"></div>' +
      '<label>Documento</label><div class="rpSeg" id="rpProd" role="group" aria-label="Documento">' +
      '<button type="button" data-p="tend"><b>Tendência Quinzenal</b><span>segundas · Week 1 + Week 2</span></button>' +
      '<button type="button" data-p="res"><b>Reservatórios</b><span>quintas · Week 1</span></button></div>' +
      '<label>Mapas e tabelas de</label><div class="rpSeg mini" id="rpOrigem" role="group" aria-label="Origem dos mapas">' +
      '<button type="button" data-o="auto"><b>Automático</b><span>modelo ou CPC</span></button>' +
      '<button type="button" data-o="manual"><b>Manual</b><span>desenho do meteorologista</span></button></div>' +
      '<div id="rpOrigemInfo" class="small rpInfo"></div>' +
      '<div class="rpLinha"><div><label for="rpEd">Edição</label><input type="number" id="rpEd" min="1" max="999"></div><div><label for="rpTemp">Complemento da edição</label><input type="text" id="rpTemp"></div></div>' +
      '<div class="rpLinha2"><div><label for="rpElab">Elaboração</label><input type="date" id="rpElab"></div><div></div></div>' +
      '<div class="small">O período de referência vem das datas dos mapas. A edição é sugerida pela semana; confira antes de enviar.</div>' +
      '<div id="rpBlocoTend"><label for="rpTxt1" id="rpSem1">Semana 1</label><textarea id="rpTxt1" spellcheck="true"></textarea>' +
      '<label for="rpTxt2" id="rpSem2">Semana 2</label><textarea id="rpTxt2" spellcheck="true"></textarea>' +
      '<div class="small" style="margin-top:6px">Rascunho escrito a partir da faixa predominante e da maior faixa de cada mesorregião (tabela da aba Tendência). Edite à vontade; o texto fica guardado neste navegador. Separe parágrafos com uma linha em branco.</div>' +
      '<div class="rpBtns"><button type="button" class="ghost" id="rpRegerar">Refazer os textos a partir dos mapas</button></div></div>' +
      '<div id="rpBlocoRes"><label for="rpFonte">Fonte (legenda da Figura 1)</label><input type="text" id="rpFonte">' +
      '<div class="small" style="margin-top:6px">A tabela usa a faixa de cada reservatório do mapa da Week 1 (a mesma da aba Reservatórios).</div></div>' +
      '<div class="rpBtns"><button type="button" class="primary" id="rpPdfTend" disabled>Baixar PDF · Tendência Quinzenal</button><button type="button" class="primary" id="rpPdfRes" disabled>Baixar PDF · Reservatórios</button></div>' +
      '<div id="rpStatus" class="status">Abrindo…</div>' +
      '</aside><div class="card"><h2>Prévia</h2><div id="rpPrev" class="rpPrev"></div></div></div>';
    main.appendChild(sec);
    $('rpProd').addEventListener('click', function (e) { var b = e.target.closest('[data-p]'); if (b && b.dataset.p !== PROD_ATUAL) escolherProd(b.dataset.p); });
    $('rpOrigem').addEventListener('click', function (e) { var b = e.target.closest('[data-o]'); if (!b) return; EST.origem[PROD_ATUAL] = b.dataset.o; gravar(); preencherCampos(); previa(); });
    $('rpElab').addEventListener('change', function () { $('rpEd').value = edicaoSugerida(PROD_ATUAL, $('rpElab').value); $('rpTemp').value = EST.temporada[PROD_ATUAL] || temporada($('rpElab').value); depois(); });
    ['rpEd', 'rpTemp', 'rpTxt1', 'rpTxt2'].forEach(function (id) { $(id).addEventListener('input', depois); });
    $('rpFonte').addEventListener('input', function () { $('rpFonte').dataset.auto = '0'; depois(); });
    $('rpRegerar').addEventListener('click', regerarTextos);
    $('rpPdfTend').addEventListener('click', function (e) { gerarPdf('tend', e.currentTarget); });
    $('rpPdfRes').addEventListener('click', function (e) { gerarPdf('res', e.currentTarget); });
    preencherCampos(); desenharVazio();
    var aberta = false; try { aberta = sessionStorage.getItem('reservRelAberta') === '1'; } catch (e) { }
    tabs.addEventListener('click', function (e) { var t = e.target.closest('.tab'); if (t && t !== bt) { try { sessionStorage.removeItem('reservRelAberta'); } catch (x) { } } });
    if (aberta) setTimeout(abrir, 300);
  }
  window.addEventListener('reservDados', function () { var s = $('relRes'); if (s && s.classList.contains('active')) previa(); });   // trocou a fonte com a aba aberta
  window.ReservRelatorio = {   // conferência no console e nos testes
    previa: previa, dados: dados, textos: function () { return DADOS && DADOS.ok && DADOS.meso ? textosAutomaticos(DADOS) : null; },
    textoSemana: textoSemana, edicao: edicaoSugerida, escolher: escolherProd, montar: function () { return montarAtual(); }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montar); else montar();
})();

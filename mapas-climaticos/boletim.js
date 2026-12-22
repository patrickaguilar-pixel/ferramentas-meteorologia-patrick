/*
 * Mapas Climáticos — aba 4 "Boletim (PDF)" (v0.1, 16/12/2026) — SIMGE/IGAM
 * Monta o Boletim Meteorológico Mensal (13 páginas, 960 × 540 pt, layout do boletim de outubro/2026).
 * Cada página é desenhada num canvas — a prévia é exatamente o que vai para o PDF (jsPDF, uma imagem por página).
 *
 * De onde vem cada coisa
 *   págs. 2–3  mapas da aba 2 (LayoutMapa.png, método IDW oficial) — ou uma imagem enviada aqui
 *   págs. 4–5  gráficos de rajadas e umidade da aba 3 (clima-inmet.js)
 *   pág. 6     alertas do mês: função boletimAlertasMes do Apps Script (aba Alertas do Diário de Operação)
 *   págs. 7–9  figuras 4, 5, 6 e pluma do IRI da aba 3 (os textos vêm dos "Textos sugeridos" de lá)
 *   págs. 10–11 mapas C3S da aba 3
 *   pág. 12    síntese: mapas esquemáticos por mesorregião (escolhidos aqui) + ENOS automático
 *   pág. 13    referências (editáveis; os links ficam clicáveis no PDF)
 * Tudo que é texto é editável e fica guardado neste navegador, por mês. **negrito** vira negrito.
 * Segurança: nada vem como HTML (esc()); nada é enviado para fora (o PDF sai pelo OPÇÕES DE SALVAMENTO).
 */
(function () {
  'use strict';
  if (window.MapasClimaticosBoletim) return;
  var BASE = window.BASE_DADOS || '../';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  var MES3 = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
  var dd = function (n) { return (n < 10 ? '0' : '') + n; };
  var FONTE = '"Barlow", "Segoe UI", Arial, sans-serif';
  var K = 2, PW = 960 * K, PH = 540 * K;          // canvas em 2 px por ponto
  var AZUL = '#0b8fd8', NAVY = '#1f3b57';

  var S = { ref: null, img: {}, env: {}, txt: {}, cfg: {}, alertas: null, aviso: {}, jspdf: null };

  /* ---------------- recursos ---------------- */
  function carregarImg(src) { return new Promise(function (ok) { var i = new Image(); i.crossOrigin = 'anonymous'; i.onload = function () { ok(i); }; i.onerror = function () { ok(null); }; i.src = src; }); }
  function carregarScript(src) { return new Promise(function (ok, er) { var s = document.createElement('script'); s.src = BASE + src; s.onload = ok; s.onerror = function () { er(new Error('não carregou ' + src)); }; document.body.appendChild(s); }); }
  var FIXOS = { capa: 'mapas-climaticos/boletim/capa_fundo.jpg', icone: 'mapas-climaticos/boletim/icone_cabecalho.png', rodape: 'mapas-climaticos/boletim/rodape_logos.png', igam: 'assets/logo_igam.png' };
  function fixos() { return Promise.all(Object.keys(FIXOS).map(function (k) { return S.img['_' + k] ? 0 : carregarImg(BASE + FIXOS[k]).then(function (i) { S.img['_' + k] = i; }); })); }

  /* ---------------- texto ---------------- */
  function fonte(g, tam, peso, ital) { g.font = (ital ? 'italic ' : '') + (peso || 400) + ' ' + (tam * K) + 'px ' + FONTE; }
  function t(g, s, x, y, tam, peso, cor, al) { fonte(g, tam, peso); g.fillStyle = cor || '#111'; g.textAlign = al || 'left'; g.textBaseline = 'alphabetic'; g.fillText(s, x * K, y * K); }
  /** Parágrafos com **negrito**, quebra de linha automática; justificado se just. Devolve a altura usada (pt). */
  function bloco(g, texto, x, y, w, tam, op) {
    op = op || {}; var lh = tam * (op.lh || 1.32), cor = op.cor || '#111', yy = y;
    String(texto || '').split(/\n/).forEach(function (par, ip) {
      if (!par.trim()) { yy += lh * 0.6; return; }
      var tok = []; par.split(/(\*\*[^*]+\*\*)/).forEach(function (p) { var b = /^\*\*.*\*\*$/.test(p); (b ? p.slice(2, -2) : p).split(/(\s+)/).forEach(function (w0) { if (w0) tok.push({ s: w0, b: b }); }); });
      var linhas = [], lin = [], larg = 0;
      var med = function (tk) { fonte(g, tam, tk.b ? 700 : (op.peso || 400)); return g.measureText(tk.s).width / K; };
      tok.forEach(function (tk) { var m = med(tk); if (/^\s+$/.test(tk.s) && !lin.length) return; if (larg + m > w && lin.length && !/^\s+$/.test(tk.s)) { linhas.push(lin); lin = []; larg = 0; } if (/^\s+$/.test(tk.s) && !lin.length) return; lin.push({ s: tk.s, b: tk.b, m: m }); larg += m; });
      if (lin.length) linhas.push(lin);
      linhas.forEach(function (L, il) {
        while (L.length && /^\s+$/.test(L[L.length - 1].s)) L.pop();
        var tot = L.reduce(function (a, b) { return a + b.m; }, 0), esp = L.filter(function (z) { return /^\s+$/.test(z.s); }).length;
        var extra = op.just && il < linhas.length - 1 && esp ? (w - tot) / esp : 0, xx = x;
        if (op.al === 'center') xx = x + (w - tot) / 2;
        L.forEach(function (z) { if (/^\s+$/.test(z.s)) { xx += z.m + extra; return; } fonte(g, tam, z.b ? 700 : (op.peso || 400)); g.fillStyle = cor; g.textAlign = 'left'; g.fillText(z.s, xx * K, (yy + tam) * K); xx += z.m; });
        yy += lh;
      });
      if (ip >= 0) yy += lh * 0.25;
    });
    return yy - y;
  }
  function caixaImg(g, im, x, y, w, h, op) {
    op = op || {};
    if (!im) { g.fillStyle = '#f3f5f8'; g.fillRect(x * K, y * K, w * K, h * K); g.strokeStyle = '#c7cfda'; g.setLineDash([8, 6]); g.lineWidth = 2; g.strokeRect(x * K, y * K, w * K, h * K); g.setLineDash([]); t(g, op.vazio || 'imagem pendente', x + w / 2, y + h / 2, 11, 600, '#9aa3af', 'center'); return; }
    var iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height, s = Math.min(w / iw, h / ih), dw = iw * s, dh = ih * s;
    var dx = x + (w - dw) / 2, dy = op.topo ? y : y + (h - dh) / 2;
    g.imageSmoothingQuality = 'high'; g.drawImage(im, dx * K, dy * K, dw * K, dh * K);
    if (op.borda) { g.strokeStyle = '#d5dbe3'; g.lineWidth = 2; g.strokeRect(dx * K, dy * K, dw * K, dh * K); }
  }

  /* ---------------- moldura das páginas ---------------- */
  function moldura(g, n, secao, titulo, sub) {
    g.fillStyle = '#fff'; g.fillRect(0, 0, PW, PH);
    var ic = S.img._icone; if (ic) g.drawImage(ic, 0, 0, 72 * K, 72 * 248 / 410 * K * 1.0); else { g.fillStyle = AZUL; g.fillRect(0, 0, 70 * K, 42 * K); }
    t(g, 'BOLETIM METEOROLÓGICO MENSAL', 86, 22, 17, 700, AZUL);
    t(g, 'Sistema de Meteorologia e Recursos Hídricos de Minas Gerais – SIMGE', 86, 38, 10, 400, AZUL);
    var ig = S.img._igam; if (ig) caixaImg(g, ig, 830, 12, 110, 32);
    g.fillStyle = '#dfe6ee'; g.fillRect(20 * K, 47 * K, 920 * K, 1.5 * K);
    if (secao) t(g, secao, 22, 63, 9, 700, '#0b72b8');
    if (titulo) t(g, titulo, 22, 82, 15, 700, NAVY);
    if (sub) t(g, sub, 22, 98, 9, 700, '#555');
    g.fillStyle = '#dfe6ee'; g.fillRect(20 * K, 500 * K, 920 * K, 1 * K);
    var rd = S.img._rodape; if (rd) caixaImg(g, rd, 170, 503, 400, 36);
    t(g, rotuloMes() + ' | ' + dd(n), 935, 524, 8, 400, '#555', 'right');
  }
  function legenda(g, rot, resto, x, y, w, tam) { return bloco(g, '**' + rot + '** ' + resto, x, y, w, tam || 8.5, { cor: '#111' }); }
  function rotuloMes() { return S.ref ? MES3[S.ref.m - 1] + '/' + S.ref.a : ''; }
  function mesAno(min) { if (!S.ref) return ''; var m = MESES[S.ref.m - 1]; return (min ? m.toLowerCase() : m) + ' de ' + S.ref.a; }

  /* ---------------- páginas ---------------- */
  var PAGINAS = [
    { n: 1, nome: 'Capa', campos: [['capa1', 'Linha da capa'], ['capa2', 'Elaboração e referência']], des: function (g) {
      g.fillStyle = '#fff'; g.fillRect(0, 0, PW, PH);
      var c = S.img._capa; if (c) g.drawImage(c, 0, 0, PW, 485 * K);
      ['Boletim', 'Meteorológico', 'Mensal'].forEach(function (l, i) { t(g, l, 142, 208 + i * 50, 38, 700, '#17375e'); });
      t(g, txt('capa1'), 142, 358, 10, 700, '#17375e'); t(g, txt('capa2'), 142, 374, 9.5, 400, '#333');
      var rd = S.img._rodape; if (rd) caixaImg(g, rd, 50, 487, 500, 45);
      t(g, 'simge.mg.gov.br', 905, 515, 10, 400, '#333', 'right');
    } },
    { n: 2, nome: 'Precipitação', campos: [['p2a', 'Texto (a) climatologia'], ['p2b', 'Texto (b) acumulado'], ['p2c', 'Texto (c) anomalia'], ['p2leg', 'Legenda da figura']], imgs: [['p_clima', 'Climatologia de precipitação'], ['p_prec', 'Acumulado de precipitação'], ['p_aprec', 'Anomalia de precipitação']],
      des: function (g) { tres(g, 2, 'Precipitação', ['p_clima', 'p_prec', 'p_aprec'], ['p2a', 'p2b', 'p2c'], 'Figura 1:', 'p2leg'); } },
    { n: 3, nome: 'Temperatura do ar', campos: [['p3a', 'Texto (a) mínima'], ['p3b', 'Texto (b) máxima'], ['p3c', 'Texto (c) anomalia'], ['p3leg', 'Legenda da figura']], imgs: [['p_tmin', 'Temperatura mínima absoluta'], ['p_tmax', 'Temperatura máxima absoluta'], ['p_atmed', 'Anomalia de temperatura média']],
      des: function (g) { tres(g, 3, 'Temperatura do ar', ['p_tmin', 'p_tmax', 'p_atmed'], ['p3a', 'p3b', 'p3c'], 'Figura 2:', 'p3leg'); } },
    { n: 4, nome: 'Rajadas de vento', campos: [['p4leg', 'Legenda do gráfico']], imgs: [['raj', 'Gráfico das rajadas (aba 3)']], des: function (g) {
      moldura(g, 4, '01 / DIAGNÓSTICO OBSERVADO', 'Rajadas de vento');
      bloco(g, '**Gráfico 1:** ' + txt('p4leg'), 90, 100, 800, 10.5, { al: 'center' });
      caixaImg(g, img('raj'), 40, 122, 880, 370, { vazio: 'busque os dados do INMET na aba 3' });
    } },
    { n: 5, nome: 'Umidade relativa', campos: [['p5leg', 'Legenda do gráfico']], imgs: [['ur', 'Gráfico da umidade (aba 3)']], des: function (g) {
      moldura(g, 5, '01 / DIAGNÓSTICO OBSERVADO', 'Umidade relativa do ar');
      bloco(g, '**Gráfico 2:** ' + txt('p5leg'), 90, 100, 800, 10.5, { al: 'center' });
      caixaImg(g, img('ur'), 40, 122, 880, 370, { vazio: 'busque os dados do INMET na aba 3' });
    } },
    { n: 6, nome: 'Alertas meteorológicos', campos: [['p6', 'Texto'], ['p6leg', 'Legenda da figura']], imgs: [['alertas', 'Mapa de alertas por município']], des: function (g) {
      moldura(g, 6, '01 / DIAGNÓSTICO OBSERVADO', 'Alertas meteorológicos');
      bloco(g, txt('p6'), 30, 120, 330, 12, { just: true });
      caixaImg(g, img('alertas'), 380, 70, 560, 380, { vazio: 'clique em “Buscar alertas do mês”' });
      bloco(g, '**Figura 3:** ' + txt('p6leg'), 380, 458, 560, 8.5);
    } },
    { n: 7, nome: 'Niño 3.4 e IOS', campos: [['p7', 'Texto'], ['p7leg', 'Legenda da figura']], imgs: [['fig4', 'Figura 4 (aba 3)']], des: function (g) {
      moldura(g, 7, '02 / CONTEXTO CLIMÁTICO', 'CONDIÇÕES OBSERVADAS NIÑO 3.4 E IOS');
      caixaImg(g, img('fig4'), 30, 92, 900, 318);
      bloco(g, '**Figura 4:** ' + txt('p7leg'), 30, 414, 900, 8.5);
      bloco(g, txt('p7'), 30, 432, 900, 11, { just: true });
    } },
    { n: 8, nome: 'Eventos fortes de El Niño', campos: [['p8', 'Texto'], ['p8leg', 'Legenda da figura']], imgs: [['fig5', 'Figura 5 (aba 3)']], des: function (g) {
      moldura(g, 8, '02 / CONTEXTO CLIMÁTICO', 'Evolução de eventos fortes de El Niño');
      caixaImg(g, img('fig5'), 20, 100, 520, 340);
      bloco(g, '**Figura 5:** ' + txt('p8leg'), 20, 446, 540, 8.5);
      bloco(g, txt('p8'), 575, 110, 360, 12.5, { just: true });
    } },
    { n: 9, nome: 'Previsão do ENOS', campos: [['p9', 'Texto'], ['p9leg1', 'Legenda da Figura 6'], ['p9leg2', 'Legenda da Figura 7']], imgs: [['fig6', 'Figura 6 (aba 3)'], ['iri', 'Pluma do IRI (aba 3)']], des: function (g) {
      moldura(g, 9, '03 / TENDÊNCIA CLIMÁTICA', 'Previsão do ENOS');
      t(g, 'Probabilidades oficiais – CPC/NOAA', 25, 118, 10.5, 700, '#111'); t(g, 'Modelos dinâmicos e estatísticos – IRI', 500, 118, 10.5, 700, '#111');
      caixaImg(g, img('fig6'), 25, 126, 440, 235); caixaImg(g, img('iri'), 500, 126, 440, 235);
      bloco(g, '**Figura 6:** ' + txt('p9leg1'), 30, 366, 430, 8.5); bloco(g, '**Figura 7:** ' + txt('p9leg2'), 505, 366, 430, 8.5);
      bloco(g, txt('p9'), 25, 410, 910, 11, { just: true });
    } },
    { n: 10, nome: 'Tendência de temperatura', campos: [['p10', 'Texto'], ['p10leg', 'Legenda da figura']], imgs: [['c3s_t2m_1', 'C3S T2m mês 1'], ['c3s_t2m_2', 'C3S T2m mês 2'], ['c3s_t2m_3', 'C3S T2m mês 3']], des: function (g) {
      moldura(g, 10, '03 / TENDÊNCIA CLIMÁTICA', 'Tendência de temperatura'); c3s(g, 't2m', 'p10', 'Figura 8:', 'p10leg');
    } },
    { n: 11, nome: 'Tendência de precipitação', campos: [['p11', 'Texto'], ['p11leg', 'Legenda da figura']], imgs: [['c3s_prec_1', 'C3S precipitação mês 1'], ['c3s_prec_2', 'C3S precipitação mês 2'], ['c3s_prec_3', 'C3S precipitação mês 3']], des: function (g) {
      moldura(g, 11, '03 / TENDÊNCIA CLIMÁTICA', 'Tendência de precipitação'); c3s(g, 'prec', 'p11', 'Figura 9:', 'p11leg');
    } },
    { n: 12, nome: 'Síntese', campos: [['s_tT', 'Temperatura: subtítulo'], ['s_tC1', 'Temperatura: classe 1 (cor forte)'], ['s_tC2', 'Temperatura: classe 2 (cor clara)'], ['s_pT', 'Precipitação: subtítulo'], ['s_pC1', 'Precipitação: classe 1 (abaixo)'], ['s_pC2', 'Precipitação: classe 2 (média)'], ['s_pC3', 'Precipitação: classe 3 (acima)'], ['s_iri', 'Nota do IRI'], ['s_faixaR', 'Faixa: rótulo'], ['s_faixa', 'Faixa: texto'], ['s_dc1', 'Defesa Civil: médio e longo prazo'], ['s_dc2', 'Defesa Civil: dia a dia'], ['s_fonte', 'Rodapé']], sintese: true,
      des: function (g) { sintese(g); } },
    { n: 13, nome: 'Referências', campos: [['refs', 'Referências (uma por linha: nome | endereço)']], des: function (g) {
      moldura(g, 13, '05 / REFERÊNCIAS', 'Fontes e bases de dados', 'Fontes e links de referência');
      S.links = [];
      txt('refs').split(/\n/).filter(function (l) { return l.trim(); }).forEach(function (l, i) {
        var p = l.split('|'), y = 135 + i * 40; t(g, (p[0] || '').trim(), 32, y, 11, 700, '#111');
        var u = (p[1] || '').trim(); if (u) { t(g, u, 230, y, 10, 400, '#0b6aa8'); fonte(g, 10, 400); var w = g.measureText(u).width / K; g.fillStyle = '#0b6aa8'; g.fillRect(230 * K, (y + 2) * K, w * K, 0.8 * K); S.links.push({ x: 230, y: y - 10, w: w, h: 14, url: u }); }
      });
      t(g, 'simge.mg.gov.br', 765, 385, 22, 700, '#555', 'right');
    } }
  ];
  function tres(g, n, titulo, imgs, txts, fig, leg) {
    moldura(g, n, '01 / DIAGNÓSTICO OBSERVADO', titulo, mesAno() + ' • Minas Gerais');
    imgs.forEach(function (k, i) { caixaImg(g, img(k), 25 + i * 305, 112, 298, 211, { borda: true, vazio: 'gere na aba 2 ou envie a imagem' }); });
    bloco(g, '**' + fig + '** ' + txt(leg), 25, 327, 910, 8.5);
    txts.forEach(function (k, i) { bloco(g, txt(k), 30 + i * 305, 348, 285, 11, { just: true }); });
  }
  function c3s(g, v, kt, fig, leg) {
    bloco(g, txt(kt), 25, 92, 910, 11, { just: true });
    var c = (S.d && S.d.c3s && S.d.c3s.figuras) || {};
    [1, 2, 3].forEach(function (k, i) {
      var f = c[v + '_' + k]; if (f) t(g, MESES[+f.valido.slice(5) - 1] + '/' + f.valido.slice(0, 4), 25 + i * 305 + 149, 146, 10, 700, '#333', 'center');
      caixaImg(g, img('c3s_' + v + '_' + k), 25 + i * 305, 152, 298, 300);
    });
    bloco(g, '**' + fig + '** ' + txt(leg), 25, 462, 910, 8.5);
  }

  /* ---------------- síntese (página 12) ---------------- */
  var CORES_T = ['#0a84e0', '#a9d8f5'], CORES_P = ['#f6c94a', '#d6d6d6', '#1186e0'];
  function mesoMapa(g, x, y, w, h, classes, cores) {
    var meso = window.MESO_MC; if (!meso) return;
    var bb = [180, 90, -180, -90]; meso.features.forEach(function (f) { var ps = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates; ps.forEach(function (p) { p[0].forEach(function (q) { bb[0] = Math.min(bb[0], q[0]); bb[1] = Math.min(bb[1], q[1]); bb[2] = Math.max(bb[2], q[0]); bb[3] = Math.max(bb[3], q[1]); }); }); });
    var kx = Math.cos((bb[1] + bb[3]) / 2 * Math.PI / 180), s = Math.min(w / ((bb[2] - bb[0]) * kx), h / (bb[3] - bb[1])), ox = x + (w - (bb[2] - bb[0]) * kx * s) / 2, oy = y + (h - (bb[3] - bb[1]) * s) / 2;
    meso.features.forEach(function (f) {
      var c = classes[f.properties.name]; g.fillStyle = c == null || c < 0 ? '#e1e3e6' : cores[c]; g.strokeStyle = '#fff'; g.lineWidth = 1.5 * K;
      var ps = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      ps.forEach(function (p) { g.beginPath(); p[0].forEach(function (q, i) { var X = (ox + (q[0] - bb[0]) * kx * s) * K, Y = (oy + (bb[3] - q[1]) * s) * K; if (i) g.lineTo(X, Y); else g.moveTo(X, Y); }); g.closePath(); g.fill(); g.stroke(); });
    });
  }
  function cartao(g, x, y, w, h) { g.fillStyle = '#f0f1f3'; g.beginPath(); if (g.roundRect) g.roundRect(x * K, y * K, w * K, h * K, 8 * K); else g.rect(x * K, y * K, w * K, h * K); g.fill(); }
  function sintese(g) {
    moldura(g, 12, '04 / SÍNTESE');
    t(g, 'Tendência climática', 132, 84, 15, 700, '#111'); t(g, 'Minas Gerais · Boletim Meteorológico Mensal IGAM/SIMGE', 132, 97, 7.5, 400, '#333');
    g.fillStyle = AZUL; g.beginPath(); if (g.roundRect) g.roundRect(785 * K, 72 * K, 75 * K, 22 * K, 11 * K); else g.rect(785 * K, 72 * K, 75 * K, 22 * K); g.fill(); t(g, rotuloMes(), 822.5, 87, 10, 700, '#fff', 'center');
    // temperatura
    cartao(g, 132, 105, 245, 190); t(g, 'Temperatura do ar', 140, 121, 10, 700, '#111'); t(g, txt('s_tT'), 140, 132, 7, 400, '#333');
    mesoMapa(g, 145, 138, 220, 108, S.cfg.sinT || {}, CORES_T);
    [['s_tC1', 0], ['s_tC2', 1]].forEach(function (c, i) { g.fillStyle = CORES_T[c[1]]; g.fillRect(142 * K, (254 + i * 15) * K, 8 * K, 8 * K); bloco(g, txt(c[0]), 155, 252 + i * 15, 215, 7); });
    // precipitação
    cartao(g, 385, 105, 162, 190); t(g, 'Precipitação', 393, 121, 10, 700, '#111'); t(g, txt('s_pT'), 393, 132, 7, 400, '#333');
    mesoMapa(g, 392, 138, 148, 108, S.cfg.sinP || {}, CORES_P);
    [['s_pC1', 0], ['s_pC2', 1], ['s_pC3', 2]].forEach(function (c, i) { g.fillStyle = CORES_P[c[1]]; g.fillRect((392 + i * 50) * K, 252 * K, 48 * K, 24 * K); bloco(g, txt(c[0]), 393 + i * 50, 254, 46, 6.5, { al: 'center', peso: 600, cor: c[1] === 2 ? '#fff' : '#222' }); });
    // ENOS
    cartao(g, 555, 105, 280, 190); t(g, 'Condições oceânicas (ENOS)', 563, 121, 10, 700, '#111');
    var pr = S.d && S.d.prob, CAT = ['La Niña Muito Forte', 'La Niña Forte', 'La Niña Moderado', 'La Niña Fraco', 'Neutro', 'El Niño Fraco', 'El Niño Moderado', 'El Niño Forte', 'El Niño Muito Forte'];
    if (pr && pr.tabela) {
      var l0 = pr.tabela[0], mx = 0; for (var j = 1; j < 9; j++) if (l0.p[j] > l0.p[mx]) mx = j;
      t(g, 'Probabilidade de ' + CAT[mx].replace(/^El Niño/, 'El Niño').toLowerCase().replace('el niño', 'El Niño').replace('la niña', 'La Niña') + ', por trimestre', 563, 132, 7, 400, '#333');
      pr.tabela.slice(0, 3).forEach(function (l, i) {
        var y = 142 + i * 34, v = l.p[mx]; t(g, rotEst(l.estacao, pr.emissao, i), 563, y + 7, 7.5, 700, '#111');
        g.fillStyle = '#fff'; g.fillRect(563 * K, (y + 11) * K, 262 * K, 15 * K); g.fillStyle = AZUL; g.fillRect(563 * K, (y + 11) * K, 262 * v / 100 * K, 15 * K); t(g, v + '%', 568, y + 22, 9, 700, '#fff');
      });
    }
    g.fillStyle = '#fbd85a'; g.fillRect(563 * K, 252 * K, 262 * K, 36 * K); bloco(g, txt('s_iri'), 568, 255, 252, 7);
    // faixa e Defesa Civil
    cartao(g, 132, 302, 703, 20); g.fillStyle = AZUL; g.beginPath(); if (g.roundRect) g.roundRect(138 * K, 305 * K, 70 * K, 14 * K, 7 * K); g.fill(); t(g, txt('s_faixaR'), 173, 315, 7, 700, '#fff', 'center');
    bloco(g, txt('s_faixa'), 215, 307, 610, 7.5);
    t(g, 'Recomendação para a Defesa Civil', 132, 342, 10, 700, '#111');
    g.fillStyle = '#e1e3e6'; g.fillRect(132 * K, 350 * K, 340 * K, 26 * K); bloco(g, txt('s_dc1'), 137, 352, 330, 7);
    g.fillStyle = '#fbd85a'; g.fillRect(480 * K, 350 * K, 355 * K, 26 * K); bloco(g, txt('s_dc2'), 485, 352, 345, 7);
    bloco(g, txt('s_fonte'), 132, 384, 700, 6.5, { cor: '#333' });
  }
  function rotEst(est, em, k) {
    var EST = { DJF: 'Dez-Jan-Fev', JFM: 'Jan-Fev-Mar', FMA: 'Fev-Mar-Abr', MAM: 'Mar-Abr-Mai', AMJ: 'Abr-Mai-Jun', MJJ: 'Mai-Jun-Jul', JJA: 'Jun-Jul-Ago', JAS: 'Jul-Ago-Set', ASO: 'Ago-Set-Out', SON: 'Set-Out-Nov', OND: 'Out-Nov-Dez', NDJ: 'Nov-Dez-Jan' };
    if (!em) return EST[est] || est; var tt = em[0] * 12 + em[1] - 2 + (k || 0), a = Math.floor(tt / 12), b = Math.floor((tt + 2) / 12);
    return (EST[est] || est) + '/' + (a !== b ? a + '–' + b : a);
  }

  /* ---------------- dados das outras abas ---------------- */
  function img(k) { return S.env[k] || S.img[k] || null; }
  function txt(k) { return S.txt[k] != null ? S.txt[k] : (PADRAO()[k] || ''); }
  function triRef() {
    var c = S.d && S.d.c3s && S.d.c3s.figuras; if (!c || !c.t2m_1) return '';
    var ms = [1, 2, 3].map(function (k) { return c['t2m_' + k] && c['t2m_' + k].valido; }).filter(Boolean);
    var letras = ms.map(function (v) { return 'JFMAMJJASOND'[+v.slice(5) - 1]; }).join(''), a0 = ms[0].slice(0, 4), a1 = ms[ms.length - 1].slice(0, 4);
    return letras + ' ' + (a0 === a1 ? a0 : a0 + '/' + a1);
  }
  function edicao() { if (!S.ref) return 1; return Math.max(1, (S.ref.a * 12 + S.ref.m) - (2026 * 12 + 10) + 1); }
  function PADRAO() {
    var m = S.ref ? MESES[S.ref.m - 1] : '', mm = m.toLowerCase(), a = S.ref ? S.ref.a : '';
    var hoje = new Date(), elab = hoje.getDate() + ' de ' + MESES[hoje.getMonth()].toLowerCase() + ' de ' + hoje.getFullYear();
    var tC = function (n) { var e = $('clTxt' + n); return e ? e.value : ''; };
    var c = S.d && S.d.c3s && S.d.c3s.figuras, vm = function (k) { var f = c && c['t2m_' + k]; return f ? MESES[+f.valido.slice(5) - 1].toLowerCase() + ' de ' + f.valido.slice(0, 4) : ''; };
    var per = c ? vm(1) + ' a ' + vm(3) : '[período]';
    var al = S.alertas, p6 = '[Busque os alertas do mês.]';
    if (al && al.ok) {
      var meso = {}; al.porMunicipio.forEach(function (x) { meso[x.meso] = (meso[x.meso] || 0) + x.n; });
      var top = Object.keys(meso).sort(function (x, y) { return meso[y] - meso[x]; }).slice(0, 2), maxMun = al.porMunicipio[0] ? al.porMunicipio[0].n : 0;
      var tipos = Object.keys(al.porTipo).sort(function (x, y) { return al.porTipo[y] - al.porTipo[x]; }).map(function (x) { return x.toLowerCase(); });
      p6 = 'Em ' + mm + ' de ' + a + ', houve previsão de tempo severo em [preencher] dias, sendo [preencher] com nível 1 e [preencher] com nível 2. Foram emitidos **' + al.linhas.toLocaleString('pt-BR') + ' alertas meteorológicos**, relacionados a ' + tipos.join(', ').replace(/, ([^,]*)$/, ' e $1') + '.\n\nA maior concentração ocorreu ' + (top.length ? 'no ' + top.join(' e no ') : '') + ', com até ' + maxMun + ' alertas por município.';
    }
    return {
      capa1: 'Observado e Tendência Climática • ' + m + ' de ' + a + ' • Edição ' + dd(edicao()),
      capa2: 'Elaboração: ' + elab + '  |  Referência: Trimestre ' + (triRef() || '[preencher]'),
      p2a: '[Descreva a climatologia de ' + mm + '.]', p2b: '[Descreva o acumulado observado.]', p2c: '[Descreva a anomalia.]',
      p2leg: 'Distribuição espacial: (a) da Climatologia da precipitação mensal para ' + mm + '; (b) acumulado da precipitação em ' + mm + '; (c) Anomalia de precipitação em ' + mm + '.',
      p3a: '[Descreva a mínima absoluta.]', p3b: '[Descreva a máxima absoluta.]', p3c: '[Descreva a anomalia de temperatura média.]',
      p3leg: 'Distribuição espacial: (a) da Temperatura Mínima absoluta em ' + mm + '; (b) Temperatura Máxima absoluta em ' + mm + '; (c) Anomalia de temperatura média mensal em ' + mm + '.',
      p4leg: 'As 20 maiores rajadas de vento (km/h) registradas no mês de ' + m + ' de ' + a + ' em Minas Gerais',
      p5leg: 'Os 20 menores índices de umidade relativa do ar (%) no mês de ' + m + ' de ' + a + ' em Minas Gerais',
      p6: p6, p6leg: 'Distribuição espacial de Emissão de Alertas Meteorológicos no mês de ' + mm + ' em Minas Gerais.',
      p7: tC(4) || '[Texto da Figura 4 — aba 3.]', p7leg: 'Anomalias da Temperatura da Superfície do Mar (TSM) na região Niño 3.4 e valores do Índice de Oscilação Sul (IOS). Fonte: CPC/NOAA. Elaboração: SIMGE/IGAM.',
      p8: tC(5) || '[Texto da Figura 5 — aba 3.]', p8leg: 'Evolução Temporal das Anomalias da TSM em Anos de El Niños Fortes e a situação atual, na Região Niño 3.4. Atualizado: até ' + mm + '/' + a + '. Fonte: CPC/NOAA. Elaboração: SIMGE/IGAM.',
      p9: (tC(6) || '[Texto da Figura 6 — aba 3.]') + ' Os modelos do IRI (Figura 7) [complete com a tendência da pluma].',
      p9leg1: 'Probabilidade de Anomalias de TSM, na Região Niño 3.4. Fonte: CPC/NOAA. Elaboração: SIMGE/IGAM.', p9leg2: 'Previsões de ENOS, na Região Niño 3.4. Fonte: IRI/Universidade Columbia/NOAA.',
      p10: 'A Figura 8 apresenta a previsão de anomalias da temperatura média a 2 metros para ' + per + '. Em Minas Gerais, [descreva].',
      p10leg: 'Previsão de Anomalias de Temperatura Média (°C) a 2 m na América do Sul, para ' + per + '. Fonte: C3S/Copernicus.',
      p11: 'A Figura 9 apresenta a previsão de anomalias de precipitação para ' + per + '. Em Minas Gerais, [descreva].',
      p11leg: 'Previsão de anomalias de Precipitação (mm) na América do Sul para ' + per + '. Fonte: C3S/Copernicus.',
      s_tT: 'Anomalia: acima da média climatológica', s_tC1: '**Acima de +2 °C** em grande parte do estado', s_tC2: '**+1 a +2 °C** em áreas do Sul e Sudeste mineiro',
      s_pT: 'Anomalia por região', s_pC1: 'abaixo da média', s_pC2: 'próxima da média', s_pC3: 'acima da média',
      s_iri: '**Modelos do IRI:** [resuma a pluma].', s_faixaR: 'A partir de [mês]', s_faixa: '[Tendência principal do trimestre.]',
      s_dc1: '**Médio e longo prazo:** basear as ações preventivas nas normais climatológicas de precipitação, pela baixa confiabilidade das previsões sazonais de chuva.',
      s_dc2: '**Dia a dia:** acompanhar previsões de tempo severo, avisos e alertas do SIMGE/IGAM e acionar as ações conforme os prognósticos de curtíssimo e curto prazo.',
      s_fonte: 'Fonte: Boletim Meteorológico Mensal, IGAM/SIMGE, ' + (S.ref ? MES3[S.ref.m - 1] + '/' + S.ref.a : '') + '. Mapas esquemáticos: limites das regiões aproximados.',
      refs: ['INMET — estações | https://tempo.inmet.gov.br/TabelaEstacoes/A001', 'NOAA/NCEI — IOS | https://www.ncei.noaa.gov/access/monitoring/enso/soi', 'CPC/NOAA — Niño 3.4 | https://www.cpc.ncep.noaa.gov/data/indices/sstoi.indices', 'IRI — previsão ENOS | https://iri.columbia.edu/our-expertise/climate/forecasts/enso/current/', 'CPC/NOAA — ENOS | https://www.cpc.ncep.noaa.gov/products/analysis_monitoring/enso/roni/strengths/', 'C3S/Copernicus | https://climate.copernicus.eu/charts/packages/c3s_seasonal/'].join('\n')
    };
  }
  function puxarFiguras() {
    S.d = (window.MapasClimaticosClima && MapasClimaticosClima._S && MapasClimaticosClima._S.d) || S.d;
    ['raj', 'ur'].forEach(function (k) { var c = $('rkFig_' + k); S.img[k] = c && c.width > 300 && !$('rkPainel_' + k).hidden ? c : null; });
    ['4', '5', '6'].forEach(function (n) { var c = $('clFig' + n); S.img['fig' + n] = c && c.width > 300 ? c : null; });
    var D = BASE + 'mapas-climaticos/enos/', v = function (k) { return encodeURIComponent(((S.d && S.d.fontes && S.d.fontes[k]) || {}).sha256 || ''); }, ps = [];
    if (S.d && S.d.iri) ps.push(carregarImg(D + S.d.iri.arquivo + '?v=' + v('iri')).then(function (i) { S.img.iri = i; }));
    if (S.d && S.d.c3s) Object.keys(S.d.c3s.figuras).forEach(function (k) { ps.push(carregarImg(D + S.d.c3s.figuras[k].arquivo + '?v=' + v('c3s')).then(function (i) { S.img['c3s_' + k] = i; })); });
    return Promise.all(ps);
  }
  function mapasAba2() {
    var M = window.MapasClimaticos, L = window.LayoutMapa, prods = ['clima', 'prec', 'aprec', 'tmin', 'tmax', 'atmed'], feitos = [], falta = [];
    if (!M || !L) return Promise.resolve({ feitos: feitos, falta: prods });
    return prods.reduce(function (p, k) {
      return p.then(function () {
        var pr = M.prontoProduto(k); if (!pr.ok || !M.calcular(k)) { falta.push(k); return; }
        return L.png(M.opMapa(k, 'idw')).then(function (blob) { return createImageBitmap(blob); }).then(function (bmp) { S.img['p_' + k] = bmp; feitos.push(k); }).catch(function () { falta.push(k); });
      });
    }, Promise.resolve()).then(function () { return { feitos: feitos, falta: falta }; });
  }

  /* ---------------- alertas (pág. 6) ---------------- */
  function buscarAlertas() {
    if (!S.ref) return;
    if (!(window.google && google.script && google.script.run)) { avisar('A busca dos alertas só funciona dentro do app (Apps Script). Aqui, envie a imagem do mapa na página 6.', 'aviso'); return; }
    if (typeof google.script.run.boletimAlertasMes !== 'function') { avisar('A versão publicada do app ainda não tem a função ' + 'boletimAlertasMes' + '. No Apps Script: Implantar › Gerenciar implantações › lápis na implantação usada pelo site › Versão: Nova versão › Implantar. Depois recarregue com Ctrl+Shift+R.', 'erro'); return; }
    avisar('Buscando os alertas de ' + mesAno(true) + '…');
    google.script.run.withSuccessHandler(function (r) {
      S.alertas = r; if (!r || !r.ok) return avisar('Não consegui ler os alertas.', 'erro');
      mapaAlertas(); delete S.txt.p6; guardarTxt(); preencherCampos(); redesenhar();
      avisar(r.linhas.toLocaleString('pt-BR') + ' alertas (linhas município × alerta) de ' + r.alertas.toLocaleString('pt-BR') + ' emissões, em ' + r.porMunicipio.length + ' municípios' + (r.excluidas ? '; ' + r.excluidas + ' excluídos ficaram de fora' : '') + '.', 'ok');
    }).withFailureHandler(function (e) { avisar('Erro ao buscar os alertas: ' + (e && e.message || e) + '. Se a função boletimAlertasMes ainda não existe, cole o Boletim.gs no Apps Script.', 'erro'); }).boletimAlertasMes(S.ref.a + dd(S.ref.m));
  }
  var CLASSES_AL = [[1, 5, '#fff3b0'], [6, 10, '#fdd36a'], [11, 15, '#fb9a3c'], [16, 20, '#e8582c'], [21, 1e9, '#b4161b']];
  function mapaAlertas() {
    var mun = window.MUNICIPIOS_MG; if (!mun || !S.alertas) return;
    var cont = {}, sa = function (s) { return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(); };
    S.alertas.porMunicipio.forEach(function (x) { cont[sa(x.municipio)] = x.n; });
    var c = document.createElement('canvas'), W = 1700, H = 1150; c.width = W; c.height = H; var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    var bb = [180, 90, -180, -90]; mun.features.forEach(function (f) { var ps = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates; ps.forEach(function (p) { p[0].forEach(function (q) { bb[0] = Math.min(bb[0], q[0]); bb[1] = Math.min(bb[1], q[1]); bb[2] = Math.max(bb[2], q[0]); bb[3] = Math.max(bb[3], q[1]); }); }); });
    var x0 = 30, y0 = 30, w = 1300, h = 1090, kx = Math.cos((bb[1] + bb[3]) / 2 * Math.PI / 180), s = Math.min(w / ((bb[2] - bb[0]) * kx), h / (bb[3] - bb[1])), ox = x0 + (w - (bb[2] - bb[0]) * kx * s) / 2, oy = y0 + (h - (bb[3] - bb[1]) * s) / 2;
    mun.features.forEach(function (f) {
      var n = cont[sa(f.properties.nome)] || 0, cor = '#eef0f3'; CLASSES_AL.forEach(function (k) { if (n >= k[0] && n <= k[1]) cor = k[2]; });
      g.fillStyle = cor; g.strokeStyle = '#ffffff'; g.lineWidth = 0.8;
      var ps = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      ps.forEach(function (p) { g.beginPath(); p[0].forEach(function (q, i) { var X = ox + (q[0] - bb[0]) * kx * s, Y = oy + (bb[3] - q[1]) * s; if (i) g.lineTo(X, Y); else g.moveTo(X, Y); }); g.closePath(); g.fill(); g.stroke(); });
    });
    if (window.MESO_MC) { g.strokeStyle = '#6b7480'; g.lineWidth = 2; MESO_MC.features.forEach(function (f) { var ps = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates; ps.forEach(function (p) { g.beginPath(); p[0].forEach(function (q, i) { var X = ox + (q[0] - bb[0]) * kx * s, Y = oy + (bb[3] - q[1]) * s; if (i) g.lineTo(X, Y); else g.moveTo(X, Y); }); g.closePath(); g.stroke(); }); }); }
    g.font = '700 34px ' + FONTE; g.fillStyle = '#111'; g.textAlign = 'left'; g.fillText('Alertas por município', 1330, 480);
    [[0, 0, '#eef0f3']].concat(CLASSES_AL).forEach(function (k, i) { var y = 510 + i * 56; g.fillStyle = k[2]; g.fillRect(1330, y, 46, 38); g.strokeStyle = '#999'; g.lineWidth = 1; g.strokeRect(1330, y, 46, 38); g.fillStyle = '#111'; g.font = '500 30px ' + FONTE; g.fillText(i === 0 ? 'Sem alerta' : k[1] > 1e8 ? 'Mais de ' + (k[0] - 1) : k[0] + ' a ' + k[1], 1392, y + 29); });
    S.img.alertas = c;
  }

  /* ---------------- tela ---------------- */
  function avisar(msg, cls) { var e = $('bolStatus'); if (!e) return; e.className = 'stbox' + (cls ? ' ' + cls : ''); e.textContent = msg; }
  function montar() {
    var nav = document.querySelector('nav.tabs'); if (!nav || $('abaBolBtn')) return false;
    var b = document.createElement('button'); b.setAttribute('role', 'tab'); b.id = 'abaBolBtn'; b.type = 'button'; b.setAttribute('aria-selected', 'false'); b.textContent = '4 · Boletim (PDF)'; nav.appendChild(b);
    var st = document.createElement('style');
    st.textContent = '#abaBol .pg{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(280px,1fr);gap:14px;align-items:start}#abaBol canvas.prev{width:100%;height:auto;border:1px solid var(--line);border-radius:6px;box-shadow:0 1px 4px rgba(0,0,0,.08);background:#fff}' +
      '#abaBol .campos{display:grid;gap:8px}#abaBol .campos label{display:grid;gap:3px;font-size:12.5px}#abaBol textarea{width:100%;min-height:60px;font:inherit;font-size:13px;padding:6px 8px;border:1px solid var(--line);border-radius:7px;resize:vertical}' +
      '#abaBol .slot-img{display:flex;gap:6px;align-items:center;flex-wrap:wrap;font-size:12.5px}#abaBol .pend{color:#a1580b;font-weight:600}#abaBol .okk{color:#16663a;font-weight:600}#abaBol .meso-sel{display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;font-size:12px}#abaBol .meso-sel select{font-size:12px;min-height:26px}';
    document.head.appendChild(st);
    var m = document.createElement('main'); m.className = 'tool'; m.id = 'abaBol'; m.hidden = true;
    m.innerHTML = '<section class="panel full"><header class="row"><div><h2>Boletim Meteorológico Mensal</h2><p class="lede">13 páginas, no layout do boletim de outubro/2026. A prévia é o próprio PDF. Edite os textos à direita de cada página.</p></div>' +
      '<div class="r"><button id="bolPdf" class="btn primary" type="button" disabled>PDF do boletim</button></div></header>' +
      '<div class="secbody"><div class="clima-cfg"><label>Mês do boletim <input id="bolMes" class="field" type="month"></label>' +
      '<label style="align-self:end"><button id="bolAtualizar" class="btn" type="button">Puxar os dados das abas 2 e 3</button></label>' +
      '<label style="align-self:end"><button id="bolAlertas" class="btn" type="button">Buscar alertas do mês</button></label>' +
      '<label style="align-self:end"><button id="bolLimpar" class="btn small" type="button">Refazer todos os textos</button></label></div>' +
      '<div id="bolStatus" class="stbox" style="margin-top:8px">Escolha o mês e clique em “Puxar os dados das abas 2 e 3”.</div><ul class="selos" id="bolPend" style="margin-top:8px"></ul></div></section>' +
      PAGINAS.map(function (p) {
        return '<section class="panel full" id="bolPg' + p.n + '"><header class="row"><div class="clima-h"><h2>' + dd(p.n) + ' · ' + esc(p.nome) + '</h2><span id="bolSelo' + p.n + '"></span></div></header>' +
          '<div class="secbody pg"><canvas class="prev" id="bolCv' + p.n + '"></canvas><div class="campos">' +
          (p.imgs || []).map(function (im) { return '<div class="slot-img"><b>' + esc(im[1]) + ':</b> <span id="bolSt_' + im[0] + '"></span> <label class="btn small" style="cursor:pointer">Trocar imagem<input type="file" accept="image/*" data-img="' + im[0] + '" hidden></label> <button type="button" class="btn small" data-volta="' + im[0] + '" hidden>Usar a automática</button></div>'; }).join('') +
          (p.sintese ? '<p class="sublbl">Temperatura por mesorregião</p><div class="meso-sel" id="bolSinT"></div><p class="sublbl">Precipitação por mesorregião</p><div class="meso-sel" id="bolSinP"></div>' : '') +
          p.campos.map(function (c) { return '<label>' + esc(c[1]) + '<textarea data-txt="' + c[0] + '"></textarea></label>'; }).join('') +
          '</div></div></section>';
      }).join('');
    var ref = $('abaClima') || document.querySelector('main.tool:last-of-type'); ref.parentNode.insertBefore(m, ref.nextSibling);
    return true;
  }
  function sinteseSel() {
    if (!window.MESO_MC) return;
    var nomes = MESO_MC.features.map(function (f) { return f.properties.name; });
    var op = function (lst, v) { return lst.map(function (o, i) { return '<option value="' + (i - 1) + '"' + (String(v) === String(i - 1) ? ' selected' : '') + '>' + esc(o) + '</option>'; }).join(''); };
    $('bolSinT').innerHTML = nomes.map(function (n) { return '<label>' + esc(n) + '<select data-sin="T" data-meso="' + esc(n) + '">' + op(['—', 'classe 1 (forte)', 'classe 2 (clara)'], (S.cfg.sinT || {})[n] == null ? -1 : S.cfg.sinT[n]) + '</select></label>'; }).join('');
    $('bolSinP').innerHTML = nomes.map(function (n) { return '<label>' + esc(n) + '<select data-sin="P" data-meso="' + esc(n) + '">' + op(['—', 'abaixo', 'média', 'acima'], (S.cfg.sinP || {})[n] == null ? -1 : S.cfg.sinP[n]) + '</select></label>'; }).join('');
  }
  function chaveMes() { return 'bol:' + (S.ref ? S.ref.a + dd(S.ref.m) : ''); }
  function guardarTxt() { try { localStorage.setItem(chaveMes(), JSON.stringify({ txt: S.txt, cfg: S.cfg })); } catch (e) { } }
  function lerTxt() { try { var g = JSON.parse(localStorage.getItem(chaveMes()) || 'null') || {}; S.txt = g.txt || {}; S.cfg = g.cfg || {}; } catch (e) { S.txt = {}; S.cfg = {}; } }
  function preencherCampos() { document.querySelectorAll('#abaBol [data-txt]').forEach(function (el) { var k = el.getAttribute('data-txt'); if (document.activeElement !== el) el.value = txt(k); }); }
  function redesenhar(so) {
    var pend = [];
    PAGINAS.forEach(function (p) {
      if (so && so !== p.n) return;
      var c = $('bolCv' + p.n); c.width = PW; c.height = PH; var g = c.getContext('2d');
      try { p.des(g); } catch (e) { console.error(e); }
      var falta = (p.imgs || []).filter(function (i) { return !img(i[0]); }).map(function (i) { return i[1]; });
      var marc = p.campos.filter(function (cp) { return /\[[^\]]*\]/.test(txt(cp[0])); }).map(function (cp) { return cp[1]; });
      (p.imgs || []).forEach(function (i) { var e = $('bolSt_' + i[0]); if (e) e.innerHTML = img(i[0]) ? '<span class="okk">' + (S.env[i[0]] ? 'enviada' : 'automática') + '</span>' : '<span class="pend">pendente</span>'; var vb = document.querySelector('[data-volta="' + i[0] + '"]'); if (vb) vb.hidden = !S.env[i[0]]; });
      var nivel = falta.length ? 'erro' : marc.length ? 'aviso' : 'ok';
      $('bolSelo' + p.n).innerHTML = '<span class="chip selo-' + nivel + '">' + ({ ok: 'Pronta', aviso: 'Texto a completar', erro: 'Falta imagem' })[nivel] + '</span>';
      if (falta.length) S.aviso[p.n] = 'Pág. ' + p.n + ' (' + p.nome + '): falta ' + falta.join(', ') + '.'; else if (marc.length) S.aviso[p.n] = 'Pág. ' + p.n + ' (' + p.nome + '): complete o que está entre [colchetes] em ' + marc.join(', ') + '.'; else delete S.aviso[p.n];
    });
    Object.keys(S.aviso).forEach(function (k) { pend.push(S.aviso[k]); });
    $('bolPend').innerHTML = pend.length ? pend.map(function (p) { return '<li><span class="chip selo-aviso">Verificar</span><span>' + esc(p) + '</span></li>'; }).join('') : '<li><span class="chip selo-ok">Pronto</span><span>Todas as páginas têm imagem e texto. Revise e gere o PDF.</span></li>';
    $('bolPdf').disabled = !S.ref;
  }
  function atualizar() {
    var v = $('bolMes').value; if (!/^\d{4}-\d{2}$/.test(v)) return avisar('Escolha o mês do boletim.', 'erro');
    S.ref = { a: +v.slice(0, 4), m: +v.slice(5) }; lerTxt(); sinteseSel();
    avisar('Puxando figuras e mapas…');
    var C = window.MapasClimaticosClima, v2 = S.ref.a + '-' + dd(S.ref.m);
    var prep = C && C.garantirDados ? C.garantirDados().then(function () { return C.definirRef(v2); }) : Promise.resolve(true);
    return prep.then(function (okRef) { S.refOk = okRef; return fixos(); }).then(puxarFiguras).then(mapasAba2).then(function (r) {
      preencherCampos(); redesenhar();
      var nomes = { clima: 'climatologia', prec: 'acumulado', aprec: 'anomalia de chuva', tmin: 'mínima', tmax: 'máxima', atmed: 'anomalia de Tméd' };
      avisar('Figuras atualizadas.' + (S.refOk === false ? ' Atenção: o Niño 3.4 de ' + mesAno(true) + ' ainda não está nas séries; as figuras 4 e 5 ficaram no último mês disponível.' : '') + (r.falta.length ? ' Mapas da aba 2 ainda não prontos: ' + r.falta.map(function (k) { return nomes[k]; }).join(', ') + ' (confira os arquivos do mês na aba 1, ou envie as imagens nas páginas 2 e 3).' : ' Mapas da aba 2: todos.'), r.falta.length ? 'aviso' : 'ok');
    });
  }
  function pdf() {
    if (!S.ref) return;
    var pend = Object.keys(S.aviso).length;
    if (pend && !confirm('Há ' + pend + ' página(s) com pendências (veja a lista no alto). Gerar o PDF assim mesmo?')) return;
    $('bolPdf').disabled = true; $('bolPdf').textContent = 'Gerando PDF…';
    (window.jspdf ? Promise.resolve() : carregarScript('previsao/lib/jspdf.umd.min.js')).then(function () {
      redesenhar();
      var doc = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'pt', format: [960, 540], compress: true });
      PAGINAS.forEach(function (p, i) {
        if (i) doc.addPage([960, 540], 'landscape');
        doc.addImage($('bolCv' + p.n).toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 960, 540, undefined, 'FAST');
        if (p.n === 13) (S.links || []).forEach(function (l) { doc.link(l.x, l.y, l.w, l.h, { url: l.url }); });
      });
      doc.setProperties({ title: 'Boletim Meteorológico Mensal — ' + mesAno() + ' — Edição ' + dd(edicao()), author: 'SIMGE/IGAM', subject: 'Observado e Tendência Climática' });
      var blob = doc.output('blob'), a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = 'Boletim_Meteorologico_Mensal_' + MES3[S.ref.m - 1] + '_' + S.ref.a + '_Ed' + dd(edicao()) + '.pdf';
      document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    }).catch(function (e) { avisar('Não foi possível gerar o PDF: ' + e.message, 'erro'); })
      .then(function () { $('bolPdf').disabled = false; $('bolPdf').textContent = 'PDF do boletim'; });
  }
  function abrir(sim) {
    $('abaBol').hidden = !sim; $('abaBolBtn').setAttribute('aria-selected', String(sim));
    if (sim) {
      ['abaConf', 'abaMapas', 'abaClima'].forEach(function (id) { if ($(id)) $(id).hidden = true; });
      ['abaConfBtn', 'abaMapasBtn', 'abaClimaBtn'].forEach(function (id) { if ($(id)) $(id).setAttribute('aria-selected', 'false'); });
      if ($('previewBtn')) $('previewBtn').disabled = true;
      if (!$('bolMes').value) {
        var rk = window.MapasClimaticosRanking && MapasClimaticosRanking.estado().ref, h = new Date(), an = new Date(h.getFullYear(), h.getMonth() - 1, 1);
        $('bolMes').value = rk ? rk.a + '-' + dd(rk.m) : an.getFullYear() + '-' + dd(an.getMonth() + 1);
      }
      if (!window.MUNICIPIOS_MG) { var s = document.createElement('script'); s.src = BASE + 'alertas/data/municipios.js'; document.body.appendChild(s); }
      atualizar();
    }
  }
  function ligar() {
    $('abaBolBtn').addEventListener('click', function () { abrir(true); });
    ['abaConfBtn', 'abaMapasBtn', 'abaClimaBtn'].forEach(function (id) { if ($(id)) $(id).addEventListener('click', function () { abrir(false); }); });
    $('bolAtualizar').addEventListener('click', atualizar);
    $('bolMes').addEventListener('change', atualizar);
    $('bolAlertas').addEventListener('click', buscarAlertas);
    $('bolLimpar').addEventListener('click', function () { if (!confirm('Apagar as edições de texto deste mês e voltar aos textos automáticos?')) return; S.txt = {}; guardarTxt(); preencherCampos(); redesenhar(); });
    $('bolPdf').addEventListener('click', pdf);
    var tm = null;
    $('abaBol').addEventListener('input', function (e) {
      var k = e.target.getAttribute('data-txt'); if (!k) return; S.txt[k] = e.target.value; guardarTxt();
      var pg = e.target.closest('section').id.replace('bolPg', ''); clearTimeout(tm); tm = setTimeout(function () { redesenhar(+pg); redesenhar(); }, 250);
    });
    $('abaBol').addEventListener('change', function (e) {
      var f = e.target.getAttribute('data-img');
      if (f && e.target.files && e.target.files[0]) { createImageBitmap(e.target.files[0]).then(function (b) { S.env[f] = b; redesenhar(); }); e.target.value = ''; }
      var sn = e.target.getAttribute('data-sin');
      if (sn) { var k = 'sin' + sn; S.cfg[k] = S.cfg[k] || {}; S.cfg[k][e.target.getAttribute('data-meso')] = +e.target.value; guardarTxt(); redesenhar(12); redesenhar(); }
    });
    $('abaBol').addEventListener('click', function (e) { var v = e.target.closest('[data-volta]'); if (v) { delete S.env[v.getAttribute('data-volta')]; redesenhar(); } });
  }
  function iniciar() { if (!montar()) return; ligar(); }
  window.MapasClimaticosBoletim = { _S: S, redesenhar: redesenhar, atualizar: atualizar };
  if (window.MapasClimaticosClima) MapasClimaticosClima.aoMudarRanking = function () { if ($('abaBol') && !$('abaBol').hidden) { puxarFiguras().then(function () { redesenhar(); }); } };
  iniciar();
})();

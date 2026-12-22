/*
 * Mapas Climáticos — aba 3, parte "Rajadas e umidade" (v0.1, 16/12/2026) — SIMGE/IGAM
 * Tela do boletim mensal para as 20 maiores rajadas (km/h) e os 20 menores valores de umidade relativa (%) de MG.
 * Os números saem de mapas-climaticos/inmet.js (testado contra o boletim de outubro/2026).
 * Dados: botão "Buscar no Drive" (função boletimInmetZip do Apps Script, pasta dados/bruto) ou o zip arrastado aqui.
 * Editável: retirar registros, escolher quem entra num empate na última posição, textos da figura.
 * Segurança: nada do arquivo entra como HTML (esc()); nada é enviado para fora.
 */
(function () {
  'use strict';
  if (window.MapasClimaticosRanking) return;
  var BASE = window.BASE_DADOS || '../';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  var MES3 = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
  var FONTE = '"Barlow", "Segoe UI", Arial, sans-serif';
  var N = 20;
  var S = { res: null, ref: null, arq: null, ret: { raj: {}, ur: {} }, esc: { raj: [], ur: [] }, sel: { raj: null, ur: null }, carregando: false };
  var dd = function (n) { return (n < 10 ? '0' : '') + n; };
  var fmtV = function (tipo, v) { return tipo === 'raj' ? Number(v).toFixed(2).replace('.', ',') : String(Math.round(v)) + '%'; };

  function carregarScript(src) {
    return new Promise(function (ok, erro) {
      if (document.querySelector('script[data-src="' + src + '"]')) return ok();
      var s = document.createElement('script'); s.src = BASE + src + '?v=' + encodeURIComponent(window.VERSAO_APP || ''); s.setAttribute('data-src', src);
      s.onload = function () { ok(); }; s.onerror = function () { erro(new Error('não carregou ' + src)); }; document.body.appendChild(s);
    });
  }
  function dependencias() {
    return Promise.all([window.MapasClimaticosInmet ? 0 : carregarScript('mapas-climaticos/inmet.js'), window.MUNICIPIOS_MG ? 0 : carregarScript('alertas/data/municipios.js')]);
  }

  /* ---------------- montagem ---------------- */
  function montar() {
    var aba = $('abaClima'); if (!aba || $('rkSec')) return false;
    var st = document.createElement('style');
    st.textContent = '.rk-tab td,.rk-tab th{font-size:12.5px}.rk-tab tr.ret td{opacity:.45;text-decoration:line-through}.rk-tab tr.av td{background:color-mix(in srgb,#ffb703 10%,transparent)}' +
      '.rk-emp{border:1px dashed #d9a400;border-radius:9px;padding:8px 10px;margin:8px 0;background:#fffaf0;font-size:13px}.rk-emp label{display:inline-flex;gap:5px;margin:3px 12px 3px 0}';
    document.head.appendChild(st);
    var html = [
      '<section class="panel full" id="rkSec">',
      ' <header class="row"><div><h2>Rajadas de vento e umidade relativa · estações do INMET</h2><p class="lede">O zip mensal das estações automáticas (AAAAMM_automatica_inmet.zip), da pasta dados/bruto do Drive.</p></div></header>',
      ' <div class="secbody">',
      '  <div class="clima-cfg">',
      '   <label>Mês <input id="rkMes" class="field" type="month"></label>',
      '   <label style="align-self:end"><button id="rkDrive" class="btn primary" type="button">Buscar no Drive</button></label>',
      '  </div>',
      '  <label class="drop" id="rkDrop" tabindex="0" style="margin-top:8px"><input id="rkArq" type="file" accept=".zip,.csv" multiple><b>ou arraste aqui</b> o zip do INMET (ou os CSV das estações)</label>',
      '  <div id="rkStatus" class="stbox" style="margin-top:8px">Escolha o mês e busque os dados.</div>',
      '  <details class="sec" id="rkConfBox" hidden><summary>Conferência dos dados <small id="rkConfRes"></small></summary><div class="secbody" id="rkConf"></div></details>',
      ' </div>',
      '</section>',
      painel('raj', 'Gráfico 1 · As 20 maiores rajadas de vento (km/h)'),
      painel('ur', 'Gráfico 2 · Os 20 menores índices de umidade relativa do ar (%)')
    ].join('');
    var resumo = $('clResumo').closest('section');
    resumo.insertAdjacentHTML('afterend', html);
    return true;
  }
  function painel(t, tit) {
    return '<section class="panel full" id="rkPainel_' + t + '" hidden><header class="row"><div class="clima-h"><h2>' + tit + '</h2><span id="rkSelo_' + t + '"></span></div>' +
      '<div class="r"><button id="rkPng_' + t + '" class="btn small primary" type="button" disabled>PNG</button><button id="rkCsv_' + t + '" class="btn small" type="button" disabled>CSV</button></div></header>' +
      '<div class="secbody"><canvas id="rkFig_' + t + '" class="clima-fig"></canvas>' +
      (t === 'ur' ? '<div class="clima-cfg" style="margin-top:8px"><label>Faixa de alerta (texto do selo) <input id="rkFaixa" class="field" type="text" value="Estado de Alerta · 12% a 20%"></label><label>Nota abaixo do selo <input id="rkNota" class="field" type="text" value="Conforme os critérios de classificação usualmente associados às recomendações da Organização Mundial da Saúde (OMS)."></label></div>' : '') +
      '<div id="rkEmp_' + t + '"></div>' +
      '<p class="sublbl" style="margin-top:10px">Registros do ranking <span class="hint">— desmarque “entra” para retirar um registro; o próximo da lista sobe.</span></p>' +
      '<div class="scroll"><table class="mtab rk-tab"><thead><tr><th>#</th><th>Entra</th><th>Estação</th><th>Município</th><th class="num">' + (t === 'raj' ? 'Rajada (km/h)' : 'UR mín. (%)') + '</th><th>Data</th><th>Hora (Brasília)</th><th class="num">' + (t === 'raj' ? 'Maior rajada das vizinhas' : 'Menor UR das vizinhas') + '</th><th>Aviso</th></tr></thead><tbody id="rkTab_' + t + '"></tbody></table></div>' +
      '</div></section>';
  }

  /* ---------------- dados ---------------- */
  function refDoCampo() { var v = $('rkMes').value; return /^\d{4}-\d{2}$/.test(v) ? { a: +v.slice(0, 4), m: +v.slice(5) } : null; }
  function status(cls, html) { $('rkStatus').className = 'stbox' + (cls ? ' ' + cls : ''); $('rkStatus').innerHTML = html; }
  function b64(s) { var bin = atob(s), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; }
  function buscarDrive() {
    var ref = refDoCampo(); if (!ref) return status('erro', 'Escolha o mês.');
    if (!(window.google && google.script && google.script.run)) return status('aviso', 'A busca no Drive só funciona dentro do app (Apps Script). Aqui, arraste o zip.');
    var mes = ref.a + dd(ref.m);
    if (typeof google.script.run.boletimInmetZip !== 'function') return status('erro', 'A versão publicada do app ainda não tem a função ' + 'boletimInmetZip' + '. No Apps Script: Implantar › Gerenciar implantações › lápis na implantação usada pelo site › Versão: Nova versão › Implantar. Depois recarregue com Ctrl+Shift+R.');
    status('', 'Buscando <b>' + esc(mes) + '_automatica_inmet.zip</b> no Drive…'); $('rkDrive').disabled = true;
    google.script.run.withSuccessHandler(function (r) {
      $('rkDrive').disabled = false;
      if (!r || !r.ok) return status('erro', esc((r && r.msg) || 'Não achei o arquivo no Drive.'));
      S.arq = { nome: r.nome, onde: 'Drive · ' + r.onde, atualizado: r.atualizado, url: r.url };
      lerBuffer(b64(r.base64), r.nome);
    }).withFailureHandler(function (e) { $('rkDrive').disabled = false; status('erro', 'Erro ao buscar no Drive: ' + esc(e && e.message || e) + '. Se a função boletimInmetZip ainda não existe no Apps Script, cole o arquivo Boletim.gs. Enquanto isso, arraste o zip.'); }).boletimInmetZip(mes);
  }
  function lerArquivos(files) {
    files = Array.prototype.slice.call(files || []); if (!files.length) return;
    var zip = files.filter(function (f) { return /\.zip$/i.test(f.name); })[0];
    S.arq = { nome: zip ? zip.name : files.length + ' CSV', onde: 'arquivo deste computador' };
    if (zip) return zip.arrayBuffer().then(function (b) { lerBuffer(b, zip.name); });
    Promise.all(files.filter(function (f) { return /\.csv$/i.test(f.name); }).map(function (f) { return f.arrayBuffer().then(function (b) { return { nome: f.name, bytes: new Uint8Array(b) }; }); }))
      .then(function (lst) { processar(lst); });
  }
  function lerBuffer(buf, nome) {
    status('', 'Abrindo ' + esc(nome) + '…');
    dependencias().then(function () { return MapasClimaticosInmet.lerZip(buf); }).then(processar)
      .catch(function (e) { status('erro', 'Não consegui abrir o arquivo: ' + esc(e.message || e)); });
  }
  function processar(arqs) {
    dependencias().then(function () {
      var I = MapasClimaticosInmet, est = [], erros = [];
      arqs.filter(function (f) { return /\.csv$/i.test(f.nome); }).forEach(function (f) {
        try { est.push(I.lerCsv(new TextDecoder('latin1').decode(f.bytes), f.nome.split('/').pop())); } catch (e) { erros.push(e.message); }
      });
      if (!est.length) return status('erro', 'Nenhum CSV de estação no arquivo.');
      var ref = refDoCampo();
      if (!ref) { var m = (arqs[0].nome.match(/(\d{4})-(\d{2})-\d{2}_\d{4}-\d{2}-\d{2}\.csv$/) || []); if (m[1]) { ref = { a: +m[1], m: +m[2] }; $('rkMes').value = m[1] + '-' + m[2]; } }
      if (!ref) return status('erro', 'Escolha o mês.');
      S.ref = ref; S.res = I.processar(est, ref, window.MUNICIPIOS_MG); S.erros = erros;
      var k = 'rk:' + ref.a + dd(ref.m);
      try { var g = JSON.parse(localStorage.getItem(k) || 'null'); if (g) { S.ret = g.ret || S.ret; S.esc = g.esc || S.esc; } else { S.ret = { raj: {}, ur: {} }; S.esc = { raj: [], ur: [] }; } } catch (e) { }
      tudo();
    });
  }
  function guardar() { if (!S.ref) return; try { localStorage.setItem('rk:' + S.ref.a + dd(S.ref.m), JSON.stringify({ ret: S.ret, esc: S.esc })); } catch (e) { } }

  /* ---------------- conferência e ranking ---------------- */
  function conferencia() {
    var c = S.res.conf, pct = function (x) { return Math.round(x * 100) + '%'; };
    var itens = [
      ['ok', c.arquivos + ' arquivos; ' + c.mg + ' estações em Minas Gerais (' + c.fora + ' fora de MG ficaram de fora' + (c.semCoord ? '; ' + c.semCoord + ' sem coordenada' : '') + ').'],
      [c.duplicadas ? 'aviso' : 'ok', c.duplicadas ? c.duplicadas + ' linhas repetidas (mesma estação, data e hora) foram retiradas.' : 'Nenhuma linha repetida.'],
      [c.invalidos.raj + c.invalidos.ur ? 'aviso' : 'ok', (c.invalidos.raj + c.invalidos.ur) ? 'Valores impossíveis retirados: ' + c.invalidos.raj + ' de rajada, ' + c.invalidos.ur + ' de umidade.' : 'Nenhum valor impossível.'],
      [c.inconsistentes ? 'aviso' : 'ok', c.inconsistentes ? c.inconsistentes + ' horas com rajada menor que a velocidade média foram retiradas.' : 'Nenhuma rajada menor que o vento médio.'],
      [c.estFalhas.length ? 'aviso' : 'ok', c.estFalhas.length ? 'Estações com 20% ou mais de horas sem dado (rajada / umidade): ' + c.estFalhas.map(function (e) { return e.rotulo + ' ' + pct(e.raj) + ' / ' + pct(e.ur); }).join('; ') + '.' : 'Nenhuma estação com muitas falhas.'],
      [c.travadas.length ? 'aviso' : 'ok', c.travadas.length ? 'Umidade igual por 12 h ou mais (sensor travado?): ' + c.travadas.map(function (e) { return e.rotulo + ' (' + e.horas + ' h)'; }).join('; ') + '. Esses registros aparecem com aviso se chegarem ao ranking.' : 'Nenhuma umidade travada.']
    ];
    if (S.erros && S.erros.length) itens.push(['erro', S.erros.length + ' arquivos não foram lidos: ' + S.erros.slice(0, 3).join('; ')]);
    $('rkConf').innerHTML = '<ul class="selos">' + itens.map(function (x) { return '<li><span class="chip selo-' + x[0] + '">' + ({ ok: 'Conferido', aviso: 'Verificar', erro: 'Não bate' })[x[0]] + '</span><span>' + esc(x[1]) + '</span></li>'; }).join('') + '</ul>';
    var pior = itens.some(function (x) { return x[0] === 'erro'; }) ? 'erro' : itens.some(function (x) { return x[0] === 'aviso'; }) ? 'aviso' : 'ok';
    $('rkConfRes').textContent = ({ ok: 'tudo conferido', aviso: 'há itens para verificar', erro: 'há erros' })[pior];
    $('rkConfBox').hidden = false;
  }
  function tabela(t) {
    var I = MapasClimaticosInmet, regs = S.res[t], sel = I.selecionar(regs, N, S.ret[t], S.esc[t]); S.sel[t] = sel;
    var dentro = {}; sel.lista.forEach(function (r) { dentro[I.chave(r)] = 1; });
    var mostrar = regs.slice(0, 40), ult = mostrar.length ? mostrar[mostrar.length - 1] : null;
    regs.forEach(function (r) { if (S.ret[t][I.chave(r)] && mostrar.indexOf(r) < 0) mostrar.push(r); });
    var pos = 0;
    $('rkTab_' + t).innerHTML = mostrar.map(function (r) {
      var k = I.chave(r), ret = !!S.ret[t][k], ent = !!dentro[k];
      if (ent) pos++;
      return '<tr class="' + (ret ? 'ret' : '') + (r.aviso ? ' av' : '') + '"><td>' + (ent ? pos : '') + '</td><td><input type="checkbox" data-rk="' + t + '" data-k="' + esc(k) + '"' + (ret ? '' : ' checked') + '></td>' +
        '<td>' + esc(r.rotulo) + ' <span class="small">' + esc(r.codigo) + '</span></td><td>' + esc(r.municipio) + '</td><td class="num"><b>' + esc(fmtV(t, r.v)) + '</b></td>' +
        '<td>' + dd(r.dia) + '/' + dd(S.ref.m) + '/' + S.ref.a + '</td><td>' + dd(r.h) + 'h</td><td class="num">' + esc(t === 'raj' ? (r.vizMax != null ? fmtV('raj', r.vizMax) : '—') : (r.vizMin != null ? r.vizMin + '%' : '—')) + '</td>' +
        '<td class="small">' + esc(r.aviso || (ent ? '' : (ret ? 'retirado' : 'fora dos 20'))) + '</td></tr>';
    }).join('');
    var e = sel.empate, box = $('rkEmp_' + t);
    if (!e) { box.innerHTML = ''; } else {
      box.innerHTML = '<div class="rk-emp"><b>Empate na última posição:</b> ' + e.candidatos.length + ' registros com ' + esc(fmtV(t, e.valor)) + ' para ' + e.vagas + ' vaga(s). ' +
        (e.manual ? 'Escolha feita à mão.' : 'Entraram os mais antigos (data e hora); marque outros se precisar.') + '<br>' +
        e.candidatos.map(function (r) { var k = I.chave(r); return '<label><input type="checkbox" data-emp="' + t + '" data-k="' + esc(k) + '"' + (e.escolhidos.indexOf(k) >= 0 ? ' checked' : '') + '> ' + esc(r.rotulo + ' ' + dd(r.dia) + '/' + dd(S.ref.m) + ' ' + dd(r.h) + 'h') + '</label>'; }).join('') +
        ' <button type="button" class="btn small" data-emp-padrao="' + t + '">Voltar ao padrão (mais antigos)</button></div>';
    }
    var av = sel.lista.filter(function (r) { return r.aviso; }).length;
    $('rkSelo_' + t).innerHTML = '<span class="chip selo-' + (av ? 'aviso' : 'ok') + '">' + (av ? av + ' com aviso' : 'Conferido') + '</span>' + (e ? ' <span class="chip selo-aviso">Empate</span>' : '');
  }

  /* ---------------- figura (barras + mapa de MG) ---------------- */
  function tx(g, s, x, y, tam, peso, cor, al) { g.font = (peso || 400) + ' ' + tam + 'px ' + FONTE; g.fillStyle = cor || '#111'; g.textAlign = al || 'left'; g.fillText(s, x, y); }
  function figura(t) {
    var c = $('rkFig_' + t), W = 2800, H = 1500; c.width = W; c.height = H;
    var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    var L = S.sel[t].lista; if (!L.length) { tx(g, 'Sem registros.', W / 2, H / 2, 40, 600, '#a3221b', 'center'); return; }
    var AZ = '#1a9be0';
    // barras
    var x0 = 520, x1 = 1330, y0 = 40, y1 = H - 120, n = L.length, bh = (y1 - y0) / n;
    var vmax = t === 'raj' ? Math.max(100, Math.ceil(L[0].v / 20) * 20) : Math.max(12, Math.ceil(Math.max.apply(null, L.map(function (r) { return r.v; })) / 2) * 2 + 2);
    var passo = t === 'raj' ? 20 : 2, fx = function (v) { return x0 + v * (x1 - x0) / vmax; };
    g.strokeStyle = '#e3e7ee'; g.lineWidth = 2;
    for (var v = 0; v <= vmax + 1e-9; v += passo) { g.beginPath(); g.moveTo(fx(v), y0); g.lineTo(fx(v), y1); g.stroke(); tx(g, String(v), fx(v), y1 + 40, 26, 600, '#333', 'center'); }
    tx(g, t === 'raj' ? 'Rajada (km/h)' : 'Umidade relativa (%)', (x0 + x1) / 2, y1 + 86, 28, 700, '#333', 'center');
    L.forEach(function (r, i) {
      var y = y0 + i * bh, h = bh * 0.72;
      g.fillStyle = AZ; var w = fx(r.v) - x0; g.beginPath(); if (g.roundRect) g.roundRect(x0, y + (bh - h) / 2, w, h, 6); else g.rect(x0, y + (bh - h) / 2, w, h); g.fill();
      tx(g, r.rotulo, x0 - 150, y + bh / 2 + 9, 25, 700, '#222', 'right');
      tx(g, dd(r.dia) + '/' + dd(S.ref.m) + ' ' + dd(r.h) + 'h', x0 - 12, y + bh / 2 + 9, 25, 600, '#222', 'right');
      tx(g, fmtV(t, r.v), fx(r.v) + 10, y + bh / 2 + 9, 25, 700, '#222');
    });
    g.strokeStyle = '#333'; g.lineWidth = 2; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0, y1); g.stroke();
    // mapa de MG (mesorregiões)
    var meso = window.MESO_MC, bb = [180, 90, -180, -90];
    (meso.features || []).forEach(function (f) { var pols = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates; pols.forEach(function (p) { p[0].forEach(function (q) { bb[0] = Math.min(bb[0], q[0]); bb[1] = Math.min(bb[1], q[1]); bb[2] = Math.max(bb[2], q[0]); bb[3] = Math.max(bb[3], q[1]); }); }); });
    var mx0 = 1500, mx1 = W - 60, my0 = 60, my1 = t === 'ur' ? H - 330 : H - 60;
    var kx = Math.cos((bb[1] + bb[3]) / 2 * Math.PI / 180), esc_ = Math.min((mx1 - mx0) / ((bb[2] - bb[0]) * kx), (my1 - my0) / (bb[3] - bb[1]));
    var ox = mx0 + ((mx1 - mx0) - (bb[2] - bb[0]) * kx * esc_) / 2, oy = my0 + ((my1 - my0) - (bb[3] - bb[1]) * esc_) / 2;
    var P = function (lon, lat) { return [ox + (lon - bb[0]) * kx * esc_, oy + (bb[3] - lat) * esc_]; };
    g.fillStyle = '#e4e6ea'; g.strokeStyle = '#e4e6ea'; g.lineWidth = 2;
    (meso.features || []).forEach(function (f) { var pols = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates; pols.forEach(function (p) { g.beginPath(); p[0].forEach(function (q, i) { var a = P(q[0], q[1]); if (i) g.lineTo(a[0], a[1]); else g.moveTo(a[0], a[1]); }); g.closePath(); g.fill(); g.stroke(); }); });
    // pontos: uma vez por estação (no UR, com o menor valor)
    var est = {}; L.forEach(function (r) { var e = est[r.codigo]; if (!e || (t === 'ur' ? r.v < e.v : r.v > e.v)) est[r.codigo] = r; });
    var caixas = [], pts = Object.keys(est).map(function (k) { return est[k]; }).sort(function (a, b) { return b.lat - a.lat; });
    pts.forEach(function (r) { var p = P(r.lon, r.lat); r._p = p; caixas.push([p[0] - 14, p[1] - 14, p[0] + 14, p[1] + 14]); });   // os pontos também são obstáculos
    pts.forEach(function (r) {
      var p = r._p;
      g.fillStyle = AZ; g.strokeStyle = '#fff'; g.lineWidth = 4; g.beginPath(); g.arc(p[0], p[1], 12, 0, 7); g.fill(); g.stroke();
    });
    pts.forEach(function (r) {
      var p = r._p, rot = t === 'ur' ? r.rotulo + ' · ' + fmtV('ur', r.v) : r.rotulo;
      g.font = '700 26px ' + FONTE; var w = g.measureText(rot).width, h = 26;
      var opc = [[p[0] + 20, p[1] + 9], [p[0] - 20 - w, p[1] + 9], [p[0] - w / 2, p[1] - 22], [p[0] - w / 2, p[1] + 44],
                 [p[0] + 20, p[1] - 18], [p[0] + 20, p[1] + 36], [p[0] - 20 - w, p[1] - 18], [p[0] - 20 - w, p[1] + 36], [p[0] - w / 2, p[1] - 52], [p[0] - w / 2, p[1] + 74]];
      var bate = function (o) { return caixas.some(function (c) { return o[0] - 3 < c[2] && o[0] + w + 3 > c[0] && o[1] - h < c[3] && o[1] + 5 > c[1]; }); };
      var o = opc.filter(function (x) { return !bate(x) && x[0] > mx0 - 120 && x[0] + w < W - 10; })[0] || opc[0];
      caixas.push([o[0] - 3, o[1] - h, o[0] + w + 3, o[1] + 5]);
      if (Math.abs(o[1] - p[1]) > 40 || (o[0] > p[0] + 30 && o[0] - p[0] > 40)) { g.strokeStyle = '#8a94a3'; g.lineWidth = 2; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(o[0] + (o[0] > p[0] ? 0 : w), o[1] - 8); g.stroke(); }
      g.lineWidth = 7; g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineJoin = 'round'; g.strokeText(rot, o[0], o[1]);
      tx(g, rot, o[0], o[1], 26, 700, '#222', 'left');
    });
    if (t === 'ur') {
      var faixa = ($('rkFaixa') && $('rkFaixa').value) || '', nota = ($('rkNota') && $('rkNota').value) || '';
      if (faixa) { var yb = H - 270; g.fillStyle = '#ffd43b'; g.beginPath(); if (g.roundRect) g.roundRect(mx0, yb, 760, 70, 35); else g.rect(mx0, yb, 760, 70); g.fill(); tx(g, faixa, mx0 + 40, yb + 46, 32, 700, '#222'); }
      if (nota) { var palavras = nota.split(' '), linha = '', yy = H - 150; g.font = '400 27px ' + FONTE; palavras.forEach(function (p) { if (g.measureText(linha + p).width > W - mx0 - 60) { tx(g, linha, mx0, yy, 27, 400, '#222'); yy += 36; linha = ''; } linha += p + ' '; }); tx(g, linha, mx0, yy, 27, 400, '#222'); }
    }
  }

  /* ---------------- tudo ---------------- */
  function tudo() {
    var c = S.res.conf, a = S.arq || {};
    status('ok', '<b>' + esc(MESES[S.ref.m - 1] + '/' + S.ref.a) + '</b> · ' + esc(a.nome || '') + (a.onde ? ' (' + esc(a.onde) + (a.atualizado ? ', atualizado em ' + esc(a.atualizado) : '') + ')' : '') + ' · ' + c.mg + ' estações de MG.');
    conferencia();
    ['raj', 'ur'].forEach(function (t) { $('rkPainel_' + t).hidden = false; tabela(t); figura(t); $('rkPng_' + t).disabled = false; $('rkCsv_' + t).disabled = false; });
    if (window.MapasClimaticosClima && MapasClimaticosClima.aoMudarRanking) MapasClimaticosClima.aoMudarRanking();
  }
  function nomeArq(t, ext) { return (t === 'raj' ? 'Graf1_Rajadas_' : 'Graf2_Umidade_') + MES3[S.ref.m - 1] + '_' + S.ref.a + '.' + ext; }
  function baixar(blob, nome) { var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500); }
  function csv(t) {
    var q = function (s) { s = String(s); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    var L = [['Posição', 'Estação', 'Código', 'Município', 'Mesorregião', t === 'raj' ? 'Rajada (km/h)' : 'UR mínima (%)', 'Data', 'Hora (Brasília)', 'Aviso']];
    S.sel[t].lista.forEach(function (r, i) { L.push([i + 1, r.rotulo, r.codigo, r.municipio, r.meso || '', t === 'raj' ? r.v.toFixed(2).replace('.', ',') : r.v, dd(r.dia) + '/' + dd(S.ref.m) + '/' + S.ref.a, dd(r.h) + ':00', r.aviso || '']); });
    baixar(new Blob(['\ufeff' + L.map(function (l) { return l.map(q).join(';'); }).join('\r\n')], { type: 'text/csv;charset=utf-8' }), nomeArq(t, 'csv'));
  }
  function ligar() {
    var hoje = new Date(), ant = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1);
    $('rkMes').value = ant.getFullYear() + '-' + dd(ant.getMonth() + 1);
    $('rkDrive').addEventListener('click', buscarDrive);
    var inp = $('rkArq'), drop = $('rkDrop');
    inp.addEventListener('change', function () { lerArquivos(inp.files); inp.value = ''; });
    ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('on'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('on'); }); });
    drop.addEventListener('drop', function (e) { lerArquivos(e.dataTransfer && e.dataTransfer.files); });
    $('abaClima').addEventListener('change', function (e) {
      var a = e.target.closest('[data-rk]'), b = e.target.closest('[data-emp]');
      if (a) { var t = a.getAttribute('data-rk'), k = a.getAttribute('data-k'); if (a.checked) delete S.ret[t][k]; else S.ret[t][k] = 1; guardar(); tabela(t); figura(t); if (window.MapasClimaticosClima && MapasClimaticosClima.aoMudarRanking) MapasClimaticosClima.aoMudarRanking(); }
      if (b) { var t2 = b.getAttribute('data-emp'); S.esc[t2] = Array.prototype.map.call(document.querySelectorAll('[data-emp="' + t2 + '"]:checked'), function (x) { return x.getAttribute('data-k'); }); guardar(); tabela(t2); figura(t2); }
      if (e.target.id === 'rkFaixa' || e.target.id === 'rkNota') figura('ur');
    });
    $('abaClima').addEventListener('click', function (e) { var p = e.target.closest('[data-emp-padrao]'); if (p) { var t = p.getAttribute('data-emp-padrao'); S.esc[t] = []; guardar(); tabela(t); figura(t); } });
    ['raj', 'ur'].forEach(function (t) {
      $('rkPng_' + t).addEventListener('click', function () { $('rkFig_' + t).toBlob(function (b) { if (b) baixar(b, nomeArq(t, 'png')); }, 'image/png'); });
      $('rkCsv_' + t).addEventListener('click', function () { csv(t); });
    });
  }
  function iniciar() { if (!montar()) return; ligar(); }
  window.MapasClimaticosRanking = { _S: S, iniciar: iniciar, estado: function () { return S; } };
  iniciar();
})();

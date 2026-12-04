/*
 * Reservatórios · Desenho manual (EM TESTE, 04/12/2026, Patrick/Claude)
 *
 * Aba nova da ferramenta Reservatórios: o meteorologista monta o mapa de chuva prevista à mão.
 *   1. Ponto de partida (opcional):
 *        - "Puxar do modelo": as faixas do modelo carregado no topo (GFS, ECMWF, AIFS, MONAN, WRF) no período
 *          escolhido (Week 1, Week 2, 24 h, 3 dias, 5 dias) viram ÁREAS EDITÁVEIS;
 *        - "Puxar da Tendência (Chuva)": as áreas da Tendência desenhada na ferramenta Chuva (guardadas neste
 *          navegador pelo botão "Salvar neste navegador" de lá) ou de um arquivo .geojson;
 *        - ou começar em branco.
 *   2. Desenhar (cliques ou Pincel), editar o contorno, trocar a faixa ou apagar cada área. Em sobreposição, a
 *      faixa MAIOR prevalece (mesma regra da Chuva). Tudo é recortado no limite de Minas Gerais.
 *   3. Sai o mapa no layout padrão (com os reservatórios e as siglas) e a tabela da faixa em cada reservatório
 *      (PNG e CSV pelo OPÇÕES DE SALVAMENTO).
 *
 * Duas escalas: "Reservatórios" (as faixas da legenda em uso no topo) ou "Tendência" (as 5 faixas da Chuva).
 * Do modelo para áreas: classifica a chuva numa grade de 0,05° (a mesma interpolação bilinear dos mapas), contorna
 * cada faixa acumulada (área com chuva ≥ limite), tira pedaços menores que ~3 células e arredonda os degraus.
 * Usa só leitura de window.RESERV_API (app.js). Leaflet, Leaflet.draw, Turf e o Pincel são carregados ao abrir a aba.
 */
(function () {
  'use strict';
  var API = window.RESERV_API;
  if (!API || document.getElementById('manual')) return;
  var BASE = window.BASE_DADOS || '../';
  var V = ((document.currentScript && document.currentScript.src || '').match(/[?&]v=([^&]+)/) || [])[1] || '';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var MEM = 'reserv-manual-v1';

  /* ---------------- escalas ---------------- */
  var TEND = {   // as mesmas 5 faixas da Tendência da ferramenta Chuva (chuva/app-drive.js, LEVELS)
    ids: ['nao_significativa', 'baixo', 'medio', 'alto', 'muitoalto'],
    labels: ['Chuva Não Significativa', '20–40 mm', '40–60 mm', '60–80 mm', 'Acima de 80 mm'],
    cores: ['#A7E3F0', '#28E3F0', '#21ADF3', '#0E6DFA', '#191EB4'],
    bordas: ['#7CC3D3', '#20B7C0', '#178BC4', '#0B57C8', '#111579'],
    opac: [0.5, 0.6, 0.7, 0.8, 0.9],
    lim: [20, 40, 60, 80]
  };
  function escala() {
    if (S.escala === 'tend') return { nome: 'Tendência (5 faixas da Chuva)', labels: TEND.labels, cores: TEND.cores, bordas: TEND.bordas, opac: TEND.opac, lim: TEND.lim, fundo: false };
    var e = API.escala();
    return { nome: 'Reservatórios (' + e.labels.length + ' faixas, em mm)', labels: e.labels.map(function (l) { return l + ' mm'; }), cores: e.cores, bordas: e.cores, opac: e.cores.map(function () { return 1; }), lim: e.lim, fundo: true };
  }

  /* ---------------- estado ---------------- */
  var S = { escala: 'res', nivel: 0, areas: [], hist: [], sel: null, base: 'Desenho manual', aberto: false, lib: null };
  var seq = 1;
  function guardar() { try { localStorage.setItem(MEM, JSON.stringify({ escala: S.escala, areas: S.areas, base: S.base, de: $('mnDe').value, ate: $('mnAte').value, titulo: $('mnTitulo').value })); } catch (e) { } }
  function lembrar() {
    try {
      var o = JSON.parse(localStorage.getItem(MEM) || 'null'); if (!o) return;
      if (o.escala === 'tend' || o.escala === 'res') S.escala = o.escala;
      if (Array.isArray(o.areas)) S.areas = o.areas.filter(function (a) { return a && a.geom && typeof a.nivel === 'number'; });
      S.areas.forEach(function (a) { a.id = seq++; });
      if (o.base) S.base = String(o.base).slice(0, 120);
      if (o.de) $('mnDe').value = o.de; if (o.ate) $('mnAte').value = o.ate; if (o.titulo) $('mnTitulo').value = o.titulo;
    } catch (e) { }
  }
  function empilhar() { S.hist.push(JSON.stringify({ areas: S.areas, escala: S.escala, base: S.base })); if (S.hist.length > 40) S.hist.shift(); }
  function desfazer() {
    var h = S.hist.pop(); if (!h) { status('Nada para desfazer.'); return; }
    var o = JSON.parse(h); S.areas = o.areas; S.escala = o.escala; S.base = o.base; S.sel = null; tudo(); status('Desfeito.');
  }

  /* ---------------- geometria ---------------- */
  var MG = null;
  function mg() {
    if (MG) return MG;
    var T = window.turf, fs = API.MESO.features.map(function (f) { return T.feature(f.geometry); });
    MG = fs.length > 1 ? T.union(T.featureCollection(fs)) : fs[0];
    // folga de 20 km: Marimbondo, São Simão, Emborcação e outros ficam bem na divisa (no rio). O mapa final só mostra
    // Minas (o layout apaga o que está fora), mas a tabela precisa da área sobre o ponto do reservatório.
    try { var bf = T.buffer(MG, 20, { units: 'kilometers' }); if (bf && bf.geometry) MG = bf; } catch (e) { console.warn('folga de 20 km', e); }
    return MG;
  }
  // recorta em MG e devolve só polígonos simples (cada parte vira uma área)
  function recortar(geom, confiavel) {   // confiavel: contorno gerado aqui (não cruza sobre ele mesmo; pula o teste, caro em contornos grandes)
    var T = window.turf, out = [];
    try {
      var f = T.feature(geom);
      if (!confiavel && geom.type === 'Polygon' && T.kinks(f).features.length) { var u = T.unkinkPolygon(f).features; f = u.length > 1 ? T.union(T.featureCollection(u)) : u[0]; }
      var r = T.intersect(T.featureCollection([f, mg()]));
      if (!r) return [];
      var polys = r.geometry.type === 'Polygon' ? [r.geometry.coordinates] : r.geometry.coordinates;
      polys.forEach(function (p) { var g = { type: 'Polygon', coordinates: p }; if (T.area(g) > 2e6) out.push(g); });   // descarta lascas < 2 km²
    } catch (e) { console.warn('recorte', e); }
    return out;
  }
  function contem(geom, lon, lat) {
    var pt = [lon, lat], dentro = false;
    geom.coordinates.forEach(function (ring) {
      for (var i = 0, k = ring.length - 1; i < ring.length; k = i++) {
        var xi = ring[i][0], yi = ring[i][1], xk = ring[k][0], yk = ring[k][1];
        if ((yi > pt[1]) !== (yk > pt[1]) && pt[0] < (xk - xi) * (pt[1] - yi) / (yk - yi) + xi) dentro = !dentro;
      }
    });
    return dentro;
  }
  // faixa num ponto: a maior faixa entre as áreas que o contêm (sem área = a menor faixa)
  function faixaEm(lon, lat) {
    var n = -1;
    S.areas.forEach(function (a) { if (a.nivel > n && contem(a.geom, lon, lat)) n = a.nivel; });
    return n;
  }

  /* --- grade classificada -> polígonos (contorno das células, sem buracos pequenos, degraus arredondados) --- */
  var G = { x0: -51.15, y0: -14.15, d: 0.05, w: 228, h: 178 };   // cobre MG (lon -51,15 a -39,75; lat -14,15 a -23,05)
  function tracar(mask) {
    var W = G.w, H = G.h, prox = {};
    var m = function (x, y) { return x >= 0 && y >= 0 && x < W && y < H && mask[y * W + x] === 1; };
    var add = function (x1, y1, x2, y2) { var k = x1 + ',' + y1; (prox[k] = prox[k] || []).push([x2, y2]); };
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
      if (!m(x, y)) continue;   // horário na tela (y para baixo): a área fica sempre à direita de quem anda
      if (!m(x, y - 1)) add(x, y, x + 1, y);
      if (!m(x + 1, y)) add(x + 1, y, x + 1, y + 1);
      if (!m(x, y + 1)) add(x + 1, y + 1, x, y + 1);
      if (!m(x - 1, y)) add(x, y + 1, x, y);
    }
    var aneis = [];
    Object.keys(prox).forEach(function (k0) {
      while (prox[k0] && prox[k0].length) {
        var p0 = k0.split(',').map(Number), anel = [p0], atual = p0, dirAnt = null, guarda = 0;
        while (guarda++ < 200000) {
          var k = atual[0] + ',' + atual[1], ops = prox[k];
          if (!ops || !ops.length) break;
          var i = 0;
          if (ops.length > 1 && dirAnt) {   // vértice de cruzamento: vira à direita (separa células que só se tocam na quina)
            var melhor = -1, idx = 0;
            ops.forEach(function (o, j) { var d = [o[0] - atual[0], o[1] - atual[1]], cruz = dirAnt[0] * d[1] - dirAnt[1] * d[0]; var pr = cruz > 0 ? 2 : cruz === 0 ? 1 : 0; if (pr > melhor) { melhor = pr; idx = j; } });
            i = idx;
          }
          var nx = ops.splice(i, 1)[0];
          dirAnt = [nx[0] - atual[0], nx[1] - atual[1]];
          atual = nx;
          if (atual[0] === p0[0] && atual[1] === p0[1]) break;
          anel.push(atual);
        }
        if (anel.length >= 4) aneis.push(anel);
      }
    });
    return aneis;
  }
  function areaAnel(r) { var a = 0; for (var i = 0, k = r.length - 1; i < r.length; k = i++) a += (r[k][0] * r[i][1] - r[i][0] * r[k][1]); return a / 2; }
  function semColineares(r) {
    var o = [];
    for (var i = 0; i < r.length; i++) {
      var a = r[(i - 1 + r.length) % r.length], b = r[i], c = r[(i + 1) % r.length];
      if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) !== 0) o.push(b);
    }
    return o;
  }
  function chaikin(r, n) {
    for (var t = 0; t < n; t++) {
      var o = [];
      for (var i = 0; i < r.length; i++) { var a = r[i], b = r[(i + 1) % r.length]; o.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]], [0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]]); }
      r = o;
    }
    return r;
  }
  function paraLonLat(r) { return r.map(function (p) { return [+(G.x0 + p[0] * G.d).toFixed(5), +(G.y0 - p[1] * G.d).toFixed(5)]; }); }
  function fechar(r) { var o = r.slice(); o.push(o[0]); return o; }
  function pontoNoAnel(pt, r) { var d = false; for (var i = 0, k = r.length - 1; i < r.length; k = i++) { if ((r[i][1] > pt[1]) !== (r[k][1] > pt[1]) && pt[0] < (r[k][0] - r[i][0]) * (pt[1] - r[i][1]) / (r[k][1] - r[i][1]) + r[i][0]) d = !d; } return d; }
  function poligonosDaMascara(mask) {
    var MIN = 3;   // células: pedaços menores somem (ruído do modelo)
    var aneis = tracar(mask).map(semColineares).filter(function (r) { return r.length >= 4; });
    var ext = [], bur = [];
    aneis.forEach(function (r) { var a = areaAnel(r); if (Math.abs(a) < MIN) return; (a > 0 ? ext : bur).push(r); });   // na grade (y para baixo), externo = horário = área positiva
    var polys = ext.map(function (r) { return { ext: r, bur: [] }; });
    bur.forEach(function (b) {
      var dono = null, menor = Infinity;
      polys.forEach(function (p) { if (pontoNoAnel(b[0], p.ext)) { var a = Math.abs(areaAnel(p.ext)); if (a < menor) { menor = a; dono = p; } } });
      if (dono) dono.bur.push(b);
    });
    return polys.map(function (p) {
      var anel = function (r) { var ll = paraLonLat(chaikin(r, 2)); if (areaAnel(ll) < 0) ll.reverse(); return ll; };   // turf: externo anti-horário (lon/lat)
      var e = fechar(anel(p.ext)), bs = p.bur.map(function (b) { var ll = paraLonLat(chaikin(b, 2)); if (areaAnel(ll) > 0) ll.reverse(); return fechar(ll); });
      return { type: 'Polygon', coordinates: [e].concat(bs) };
    });
  }
  function doModelo(src, esc) {
    var W = G.w, H = G.h, cls = new Uint8Array(W * H);
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
      var v = API.gfsValor(src.gfs, G.x0 + (x + 0.5) * G.d, G.y0 - (y + 0.5) * G.d), c = 0;
      while (c < esc.lim.length && v >= esc.lim[c]) c++;
      cls[y * W + x] = c;
    }
    var areas = [];
    for (var n = esc.fundo ? 1 : 0; n < esc.labels.length; n++) {   // faixa n = onde a chuva é ≥ limite dela (a maior prevalece)
      var mask = new Uint8Array(W * H), tem = false;
      for (var i = 0; i < cls.length; i++) if (cls[i] >= n) { mask[i] = 1; tem = true; }
      if (!tem) continue;
      poligonosDaMascara(mask).forEach(function (g) { recortar(g, true).forEach(function (p) { areas.push({ id: seq++, nivel: n, geom: p }); }); });
    }
    return areas;
  }

  /* ---------------- Leaflet ---------------- */
  var map = null, camadas = null, desenho = null, pincel = null, editando = null, LYR = {};   // LYR: id da área -> camada (fora do estado, que é guardado em JSON)
  function carregarLibs() {
    if (S.lib) return S.lib;
    function css(h) { return new Promise(function (ok) { var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = h; l.onload = ok; l.onerror = ok; document.head.appendChild(l); }); }
    function js(src) { return new Promise(function (ok, no) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { no(new Error('não carregou ' + src)); }; document.head.appendChild(s); }); }
    var L0 = BASE + 'assets/lib/';
    S.lib = Promise.all([css(L0 + 'leaflet-1.9.4/leaflet.css'), css(L0 + 'leaflet.draw-1.0.4/leaflet.draw.css')])
      .then(function () { return window.L ? null : js(L0 + 'leaflet-1.9.4/leaflet.js'); })
      .then(function () { return window.L && window.L.Draw ? null : js(L0 + 'leaflet.draw-1.0.4/leaflet.draw.js'); })
      .then(function () { return window.turf ? null : js(L0 + 'turf-7.4.0/turf.min.js'); })
      .then(function () { return window.Pincel ? null : js(BASE + 'assets/pincel.js' + (V ? '?v=' + V : '')).catch(function () { }); });
    return S.lib;
  }
  function estilo(n, sel) {
    var e = escala();
    return { color: sel ? '#d40000' : e.bordas[n] || '#333', weight: sel ? 3 : 1.2, fillColor: e.cores[n] || '#ccc', fillOpacity: Math.min(0.85, (e.opac[n] || 1) * 0.75), dashArray: sel ? '6 4' : null };
  }
  function montarMapa() {
    if (map) return;
    map = L.map('mnMapa', { zoomControl: true, attributionControl: false, minZoom: 5, maxZoom: 12 });
    var meso = L.geoJSON(API.MESO, { interactive: false, style: { color: '#454545', weight: 1.1, fillOpacity: 0 } }).addTo(map);
    map.fitBounds(meso.getBounds(), { padding: [15, 15] });
    camadas = L.layerGroup().addTo(map);
    var pane = map.createPane('pontos'); pane.style.zIndex = 650; pane.style.pointerEvents = 'none';
    API.RESERVOIRS.forEach(function (r) {
      L.circleMarker([r[3], r[2]], { pane: 'pontos', radius: 4, color: '#1f2328', weight: 1, fillColor: '#fff', fillOpacity: 1, interactive: false })
        .bindTooltip(r[1], { permanent: true, direction: 'right', offset: [5, 0], className: 'mnSig' }).addTo(map);
    });
    map.on(L.Draw.Event.CREATED, function (e) {
      var g = e.layer.toGeoJSON().geometry, ps = recortar(g);
      if (!ps.length) { status('O desenho ficou fora de Minas Gerais e não foi adicionado.'); return; }
      empilhar(); ps.forEach(function (p) { S.areas.push({ id: seq++, nivel: S.nivel, geom: p }); });
      tudo(); status('Área criada (' + escala().labels[S.nivel] + '). Clique numa área para editar, trocar a faixa ou apagar; Ctrl+Z desfaz.');
    });
    if (window.Pincel) pincel = window.Pincel.ligar({ map: map, botaoDesenho: 'mnDraw', estilo: function () { return estilo(S.nivel); }, nivel: function () { return escala().labels[S.nivel]; }, status: status,
      antes: function () { if (desenho && desenho.enabled()) desenho.disable(); concluirEdicao(); } });
  }
  function desenharCamadas() {
    if (!map) return;
    camadas.clearLayers(); LYR = {};
    S.areas.slice().sort(function (a, b) { return a.nivel - b.nivel; }).forEach(function (a) {
      var lyr = L.geoJSON(a.geom, { style: estilo(a.nivel, S.sel === a.id) });
      lyr.on('click', function (ev) { L.DomEvent.stopPropagation(ev); if (pincel && pincel.ativo()) return; if (editando) return; S.sel = a.id; desenharCamadas(); painelSel(); });
      lyr.addTo(camadas); LYR[a.id] = lyr;
    });
  }
  function concluirEdicao() {
    if (!editando) return;
    var a = editando.a, pl = editando.pl;
    try { pl.editing.disable(); } catch (e) { }
    var g = pl.toGeoJSON().geometry; map.removeLayer(pl); editando = null;
    var ps = recortar(g);
    S.areas = S.areas.filter(function (x) { return x.id !== a.id; });
    ps.forEach(function (p, i) { S.areas.push({ id: i ? seq++ : a.id, nivel: a.nivel, geom: p }); });
    tudo(); status(ps.length ? 'Contorno atualizado.' : 'A área ficou fora de Minas e foi retirada.');
  }

  /* ---------------- ações ---------------- */
  function status(t) { var el = $('mnStatus'); if (el) el.innerHTML = t; }
  function niveis() {
    var e = escala();
    $('mnNiveis').innerHTML = e.labels.map(function (l, i) {
      return '<button type="button" data-n="' + i + '" class="' + (i === S.nivel ? 'on' : '') + '"><span class="sw" style="background:' + e.cores[i] + ';opacity:' + e.opac[i] + '"></span>' + esc(l) + '</button>';
    }).join('');
    $('mnEscala').value = S.escala;
  }
  function painelSel() {
    var a = S.areas.filter(function (x) { return x.id === S.sel; })[0], box = $('mnSel');
    if (!a) { box.hidden = true; return; }
    box.hidden = false;
    $('mnSelTxt').innerHTML = 'Área selecionada: <b>' + esc(escala().labels[a.nivel]) + '</b>';
  }
  function puxarModelo() {
    var api = API, per = $('mnPer').value, APP = api.APP();
    if (api.fonteDados() !== 'gfs') { status('<span class="warn">Para puxar do modelo, escolha no topo uma fonte com o dado bruto (GFS ou um modelo em teste) e clique em Buscar dados.</span>'); return; }
    var src = { week1: APP.weekly.w1 || APP.reserv.source, week2: APP.weekly.w2, '24h': APP.accum.a24, day3: APP.accum.a72, day5: APP.accum.a120 }[per];
    if (!src || !src.gfs) { status('<span class="warn">Esse período ainda não foi carregado (ou o modelo não chega até ele). Clique em “Buscar dados” no topo.</span>'); return; }
    if (S.areas.length && !$('mnSubst').checked) { status('<span class="warn">Já há áreas desenhadas. Marque “substituir as áreas atuais” para puxar de novo.</span>'); return; }
    empilhar();
    var t0 = performance.now(), M = api.MODELOS_RES[src.modelo || 'gfs'] || api.MODELOS_RES.gfs;
    S.areas = doModelo(src, escala()); S.sel = null;
    S.base = M.nome + ' · ' + ({ week1: 'Week 1', week2: 'Week 2', '24h': '24 h', day3: '3 dias', day5: '5 dias' }[per]);
    var d = { week1: ['wk1Start', 'wk1End'], week2: ['wk2Start', 'wk2End'], '24h': ['a24Start', 'a24End'], day3: ['a72Start', 'a72End'], day5: ['a120Start', 'a120End'] }[per];
    if (api.datas(d[0])) $('mnDe').value = api.datas(d[0]); if (api.datas(d[1])) $('mnAte').value = api.datas(d[1]);
    tudo();
    status('<b>' + S.areas.length + ' áreas</b> criadas a partir do ' + esc(S.base) + ' (' + Math.round(performance.now() - t0) + ' ms). Agora ajuste à mão: clique numa área para editar o contorno, trocar a faixa ou apagar.');
  }
  function puxarTendencia(feats, origem) {
    var ok = [], ign = 0;
    (feats || []).forEach(function (f) {
      var lv = f && f.properties && (f.properties.level != null ? f.properties.level : f.properties.nivel);
      var n = typeof lv === 'number' ? lv : TEND.ids.indexOf(String(lv));
      if (n < 0 || n > 4 || !f.geometry || !/Polygon/.test(f.geometry.type)) { ign++; return; }
      recortar(f.geometry).forEach(function (p) { ok.push({ id: seq++, nivel: n, geom: p }); });
    });
    if (!ok.length) { status('<span class="warn">Nenhuma área da Tendência encontrada' + (ign ? ' (' + ign + ' itens ignorados)' : '') + '.</span>'); return; }
    if (S.areas.length && !$('mnSubst').checked) { status('<span class="warn">Já há áreas desenhadas. Marque “substituir as áreas atuais” para puxar de novo.</span>'); return; }
    empilhar(); S.escala = 'tend'; S.nivel = 0; S.areas = ok; S.sel = null; S.base = origem; tudo();
    status('<b>' + ok.length + ' áreas</b> puxadas da ' + esc(origem) + '. Escala trocada para a da Tendência (5 faixas).' + (ign ? ' ' + ign + ' itens ignorados.' : ''));
  }
  function tudo() { niveis(); desenharCamadas(); painelSel(); guardar(); agendarMapa(); }

  /* ---------------- mapa final e tabela ---------------- */
  var tMapa = null;
  function agendarMapa() { clearTimeout(tMapa); tMapa = setTimeout(gerar, 500); }
  function ddmm(iso) { var p = String(iso || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] : ''; }
  function br(iso) { var p = String(iso || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : ''; }
  function tituloAuto() {
    var de = $('mnDe').value, ate = $('mnAte').value;
    if (!de || !ate) return 'Total Previsto de Precipitação';
    return 'Total Previsto de Precipitação - ' + (de.slice(0, 4) === ate.slice(0, 4) ? ddmm(de) + ' a ' + br(ate) : br(de) + ' a ' + br(ate));
  }
  function opMapa() {
    var e = escala(), areas = [], ano = ($('mnAte').value || new Date().toISOString()).slice(0, 4);
    if (e.fundo) areas.push({ geometry: { type: 'Polygon', coordinates: [[[-52, -13.5], [-38.9, -13.5], [-38.9, -24], [-52, -24], [-52, -13.5]]] }, fill: e.cores[0], strokeWidth: 0.1 });
    S.areas.slice().sort(function (a, b) { return a.nivel - b.nivel; }).forEach(function (a) {
      areas.push({ geometry: a.geom, fill: e.cores[a.nivel], opacity: e.opac[a.nivel] < 1 ? e.opac[a.nivel] : null, stroke: e.bordas[a.nivel], strokeWidth: 0.15 });
    });
    var usados = {}; S.areas.forEach(function (a) { usados[a.nivel] = 1; });
    var leg = e.labels.map(function (l, i) { return { fill: e.cores[i], opacity: e.opac[i] < 1 ? e.opac[i] : null, label: l, i: i }; })
      .filter(function (x) { return e.fundo || usados[x.i]; });
    if (!e.fundo) leg.reverse();
    return {
      titulo: ($('mnTitulo').value || '').trim() || tituloAuto(),
      textoValidade: S.base && S.base !== 'Desenho manual' ? 'Base: ' + S.base + ', ajustada pelo meteorologista' : 'Desenho do meteorologista',
      credito: 'Fonte de dados: análise do meteorologista' + (S.base && S.base !== 'Desenho manual' ? ' · Base: ' + S.base : '') + ' - SIMGE/IGAM, ' + ano,
      fundo: '',
      areas: areas,
      legenda: leg.map(function (x) { return { fill: x.fill, opacity: x.opacity, label: x.label }; }),
      cidades: $('mnCidades').checked ? API.cidadesPadrao().map(function (c) { return { nome: c[0], lon: c[1], lat: c[2], posicao: API.POS_CIDADE_RES[c[0]] }; }) : [],
      pontos: API.RESERVOIRS.map(function (r) { return { rotulo: r[1], lon: r[2], lat: r[3], lado: API.LADO_RES[r[1]] }; })
    };
  }
  function linhas() {
    var e = escala();
    return API.RESERVOIRS.map(function (r) { var n = faixaEm(r[2], r[3]); return [r[0], r[1], n < 0 ? (e.fundo ? e.labels[0] : '— (sem área)') : e.labels[n], r[2], r[3]]; });
  }
  function gerar() {
    if (!S.aberto || !window.LayoutMapa) return;
    try {
      var op = opMapa(), img = new Image();
      img.alt = op.titulo; img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(LayoutMapa.svg(op));
      $('mnPrevia').innerHTML = ''; $('mnPrevia').appendChild(img);
      $('mnTabela').innerHTML = linhas().map(function (l) { return '<tr><td>' + esc(l[0]) + '</td><td><strong>' + esc(l[1]) + '</strong></td><td>' + esc(l[2]) + '</td></tr>'; }).join('');
      $('mnPng').disabled = $('mnCsv').disabled = false;
    } catch (e) { console.error(e); status('<span class="warn">Não foi possível montar o mapa: ' + esc(e.message) + '</span>'); }
  }
  function baixar(nome, blob) { var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000); }
  function nomeBase() { return 'Reservatorios_manual_' + ($('mnDe').value || '').replace(/-/g, '') + '_a_' + ($('mnAte').value || '').replace(/-/g, ''); }
  function png() {
    var b = $('mnPng'), t = b.textContent; b.disabled = true; b.textContent = 'Gerando PNG…';
    LayoutMapa.png(opMapa()).then(function (blob) { baixar(nomeBase() + '.png', blob); })
      .catch(function (e) { status('<span class="warn">Não foi possível gerar o PNG: ' + esc(e.message) + '</span>'); })
      .then(function () { b.disabled = false; b.textContent = t; });
  }
  function csv() {
    var q = function (v) { v = String(v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var ls = [['Reservatório', 'Sigla', 'Faixa de chuva prevista', 'Longitude', 'Latitude']].concat(linhas().map(function (l) { return [l[0], l[1], l[2], l[3].toFixed(5).replace('.', ','), l[4].toFixed(5).replace('.', ',')]; }));
    ls.push([]); ls.push(['# ' + (($('mnTitulo').value || '').trim() || tituloAuto())]); ls.push(['# Base: ' + S.base + ' · escala: ' + escala().nome + ' · desenho do meteorologista (ferramenta em teste)']);
    baixar(nomeBase() + '.csv', new Blob(['﻿' + ls.map(function (l) { return l.map(q).join(';'); }).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  }

  /* ---------------- tela ---------------- */
  function montarAba() {
    var tabs = document.querySelector('.tabs'), main = document.querySelector('main');
    if (!tabs || !main) return;
    var bt = document.createElement('button'); bt.className = 'tab'; bt.dataset.tab = 'manual'; bt.innerHTML = 'Desenho manual <span class="mnTeste">teste</span>';
    tabs.appendChild(bt);
    bt.addEventListener('click', function () {
      document.querySelectorAll('.tab').forEach(function (x) { x.classList.remove('active'); });
      document.querySelectorAll('.panel').forEach(function (x) { x.classList.remove('active'); });
      bt.classList.add('active'); $('manual').classList.add('active'); abrir();
    });
    var st = document.createElement('style');
    st.textContent = '.tab .mnTeste{font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.04em;background:#e0a100;color:#fff;border-radius:999px;padding:1px 6px;margin-left:4px;vertical-align:1px}' +
      '#manual .mnGrid{display:grid;grid-template-columns:minmax(300px,380px) 1fr;gap:16px;align-items:start}@media(max-width:1000px){#manual .mnGrid{grid-template-columns:1fr}}' +
      '#manual #mnMapa{height:560px;border:1px solid var(--line);border-radius:10px;background:#fff}' +
      '#manual .mnNiv{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:6px 0 10px}#manual .mnNiv button{display:flex;align-items:center;gap:7px;justify-content:flex-start;background:#fff;border:1px solid var(--line);color:#25354a;font-size:12px;font-weight:700;padding:6px 8px;border-radius:8px;text-align:left}' +
      '#manual .mnNiv button.on{border-color:var(--accent);box-shadow:inset 0 0 0 2px var(--accent)}#manual .sw{width:16px;height:12px;border-radius:3px;border:1px solid rgba(0,0,0,.25);flex:none}' +
      '#manual .row2{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0}#manual .row2 button{font-size:12.5px}#manual h3{font-size:13px;margin:14px 0 4px}#manual .warn{color:#9a5b00}' +
      '#manual .mnAviso{border-left:3px solid #e0a100;background:rgba(224,161,0,.08);padding:7px 10px;border-radius:4px;font-size:12px;margin:8px 0}' +
      '#manual #mnSel{border:1px dashed #d40000;border-radius:8px;padding:8px;margin:8px 0}#manual .lmPrev img{width:100%;border:1px solid var(--line);border-radius:8px}' +
      '.leaflet-tooltip.mnSig{background:transparent;border:0;box-shadow:none;font-weight:800;font-size:11px;color:#1f2328;text-shadow:0 0 3px #fff,0 0 3px #fff,0 0 2px #fff;padding:0}.leaflet-tooltip.mnSig:before{display:none}' +
      '#manual label.mnArq{display:inline-flex;align-items:center;cursor:pointer;margin:0;border:1px solid var(--line);border-radius:9px;padding:8px 12px;font-size:12.5px;font-weight:700;background:#fff;color:#25354a}' +
      '#manual [hidden]{display:none!important}';
    document.head.appendChild(st);
    var sec = document.createElement('section'); sec.id = 'manual'; sec.className = 'panel';
    sec.innerHTML =
      '<div class="mnGrid"><aside class="card">' +
      '<h2>Desenho manual <span class="small">(teste)</span></h2>' +
      '<div class="mnAviso"><b>EM TESTE.</b> Monte o mapa à mão: comece pelo modelo ou pela Tendência da Chuva (ou em branco), ajuste as áreas e gere o mapa e a tabela dos reservatórios.</div>' +
      '<h3>1 · Ponto de partida</h3>' +
      '<label for="mnPer">Do modelo carregado no topo</label><div class="row2"><select id="mnPer"><option value="week1">Week 1</option><option value="week2">Week 2</option><option value="24h">24 h</option><option value="day3">3 dias</option><option value="day5">5 dias</option></select><button type="button" id="mnPuxarMod" class="primary">Puxar do modelo</button></div>' +
      '<div class="row2"><button type="button" id="mnPuxarTend">Puxar da Tendência (Chuva)</button><label class="mnArq" title="GeoJSON com as áreas (propriedade level: nao_significativa, baixo, medio, alto, muitoalto)">Abrir arquivo…<input type="file" id="mnArq" accept=".geojson,.json,application/geo+json,application/json" hidden></label></div>' +
      '<label class="check"><input type="checkbox" id="mnSubst"> substituir as áreas atuais ao puxar</label>' +
      '<h3>2 · Faixas e desenho</h3>' +
      '<label for="mnEscala">Escala</label><select id="mnEscala"><option value="res">Reservatórios (faixas da legenda em uso)</option><option value="tend">Tendência (5 faixas da Chuva)</option></select>' +
      '<div class="small" style="margin-top:6px">Faixa da próxima área:</div><div id="mnNiveis" class="mnNiv"></div>' +
      '<div class="row2"><button type="button" id="mnDraw" class="primary">Desenhar área</button><button type="button" id="mnDesfazer" title="Ctrl+Z">Desfazer</button><button type="button" id="mnLimpar" class="ghost">Limpar tudo</button></div>' +
      '<div id="mnSel" hidden><div id="mnSelTxt" class="small"></div><div class="row2"><button type="button" id="mnEditar">Editar contorno</button><button type="button" id="mnTrocar">Usar a faixa marcada</button><button type="button" id="mnApagar" class="ghost">Apagar área</button><button type="button" id="mnDesel" class="ghost">Fechar</button></div></div>' +
      '<div id="mnStatus" class="status small" style="margin-top:8px">Abra para começar.</div>' +
      '<h3>3 · Mapa</h3>' +
      '<div class="row2"><div><label for="mnDe">De</label><input type="date" id="mnDe"></div><div><label for="mnAte">Até</label><input type="date" id="mnAte"></div></div>' +
      '<label for="mnTitulo">Título (vazio = automático)</label><input type="text" id="mnTitulo" placeholder="Total Previsto de Precipitação - dd/mm a dd/mm/aaaa">' +
      '<label class="check"><input type="checkbox" id="mnCidades"> Cidades de referência</label>' +
      '<div class="row2" style="margin-top:8px"><button type="button" id="mnPng" class="primary" disabled>Baixar PNG</button><button type="button" id="mnCsv" disabled>Baixar CSV</button></div>' +
      '</aside><div>' +
      '<div class="card"><div class="prevTitle">Área de trabalho (clique numa área para editá-la)</div><div id="mnMapa"></div></div>' +
      '<div class="dual" style="margin-top:14px"><div class="card"><div class="prevTitle">Mapa final</div><div id="mnPrevia" class="lmPrev"></div></div>' +
      '<div class="card tableCard"><div class="prevTitle">Faixa em cada reservatório</div><div class="scroll"><table><thead><tr><th>Reservatório</th><th>Sigla</th><th>Faixa</th></tr></thead><tbody id="mnTabela"></tbody></table></div>' +
      '<div class="small" style="margin-top:6px">A faixa é a da maior área que contém o ponto do reservatório.</div></div></div>' +
      '</div></div>';
    main.appendChild(sec);
    lembrar();
    $('mnNiveis').addEventListener('click', function (e) { var b = e.target.closest('[data-n]'); if (b) { S.nivel = +b.dataset.n; niveis(); } });
    $('mnEscala').addEventListener('change', function () {
      var v = $('mnEscala').value;
      if (S.areas.length) { $('mnEscala').value = S.escala; status('<span class="warn">Para trocar a escala, limpe as áreas (as faixas das duas escalas não se correspondem).</span>'); return; }
      S.escala = v; S.nivel = 0; tudo();
    });
    $('mnPuxarMod').addEventListener('click', function () { carregarLibs().then(puxarModelo); });
    $('mnPuxarTend').addEventListener('click', function () {
      var arr = null; try { arr = JSON.parse(localStorage.getItem('simge-chuva-tend-v02-tendencia') || 'null'); } catch (e) { }
      if (!arr || !arr.length) { status('<span class="warn">Não há Tendência guardada neste navegador. Na ferramenta Chuva, aba Tendência, desenhe e clique em “Salvar neste navegador” (mesmo navegador), ou use “Abrir arquivo…”.</span>'); return; }
      puxarTendencia(arr, 'Tendência da ferramenta Chuva');
    });
    $('mnArq').addEventListener('change', function (e) {
      var f = e.target.files[0]; e.target.value = ''; if (!f) return;
      if (f.size > 8 * 1024 * 1024) { status('<span class="warn">Arquivo grande demais (máx. 8 MB).</span>'); return; }
      f.text().then(function (t) { var j = JSON.parse(t); puxarTendencia(j.type === 'FeatureCollection' ? j.features : Array.isArray(j) ? j : [j], 'arquivo ' + f.name); })
        .catch(function (err) { status('<span class="warn">Arquivo inválido: ' + esc(err.message) + '</span>'); });
    });
    $('mnDraw').addEventListener('click', function () { concluirEdicao(); if (desenho) desenho.disable(); desenho = new L.Draw.Polygon(map, { allowIntersection: false, showArea: false, shapeOptions: estilo(S.nivel) }); desenho.enable(); status('Desenhando ' + esc(escala().labels[S.nivel]) + ': clique nos pontos e dê duplo clique para fechar.'); });
    $('mnDesfazer').addEventListener('click', desfazer);
    $('mnLimpar').addEventListener('click', function () {
      if (!S.areas.length) return;
      if ($('mnLimpar').dataset.conf !== '1') { $('mnLimpar').dataset.conf = '1'; $('mnLimpar').textContent = 'Clique de novo para apagar tudo'; setTimeout(function () { $('mnLimpar').dataset.conf = ''; $('mnLimpar').textContent = 'Limpar tudo'; }, 3500); return; }
      $('mnLimpar').dataset.conf = ''; $('mnLimpar').textContent = 'Limpar tudo';
      empilhar(); S.areas = []; S.sel = null; S.base = 'Desenho manual'; tudo(); status('Áreas apagadas (Desfazer volta).');
    });
    $('mnEditar').addEventListener('click', function () {
      var a = S.areas.filter(function (x) { return x.id === S.sel; })[0]; if (!a) return;
      if (editando) { concluirEdicao(); return; }
      empilhar();
      var pl = L.polygon(a.geom.coordinates.map(function (r) { return r.slice(0, -1).map(function (c) { return [c[1], c[0]]; }); }), estilo(a.nivel, true)).addTo(map);
      if (LYR[a.id]) camadas.removeLayer(LYR[a.id]);
      pl.editing.enable(); editando = { a: a, pl: pl };
      $('mnEditar').textContent = 'Concluir edição'; status('Arraste os vértices. Clique em “Concluir edição” quando terminar.');
    });
    $('mnTrocar').addEventListener('click', function () { var a = S.areas.filter(function (x) { return x.id === S.sel; })[0]; if (!a || a.nivel === S.nivel) return; empilhar(); a.nivel = S.nivel; tudo(); status('Faixa trocada para ' + esc(escala().labels[S.nivel]) + '.'); });
    $('mnApagar').addEventListener('click', function () { if (!S.sel) return; empilhar(); S.areas = S.areas.filter(function (x) { return x.id !== S.sel; }); S.sel = null; tudo(); status('Área apagada (Desfazer volta).'); });
    $('mnDesel').addEventListener('click', function () { concluirEdicao(); S.sel = null; desenharCamadas(); painelSel(); });
    var orig = concluirEdicao;
    concluirEdicao = function () { orig(); var b = $('mnEditar'); if (b) b.textContent = 'Editar contorno'; };
    ['mnDe', 'mnAte', 'mnTitulo', 'mnCidades'].forEach(function (id) { $(id).addEventListener('input', function () { guardar(); agendarMapa(); }); $(id).addEventListener('change', function () { guardar(); agendarMapa(); }); });
    $('mnPng').addEventListener('click', png);
    $('mnCsv').addEventListener('click', csv);
    document.addEventListener('keydown', function (e) { if (!S.aberto || !$('manual').classList.contains('active')) return; if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !/INPUT|TEXTAREA|SELECT/.test((e.target || {}).tagName || '')) { e.preventDefault(); desfazer(); } });
    niveis();
  }
  function abrir() {
    if (!$('mnDe').value) { var d = API.datas('wk1Start') || API.datas('resStart'), a = API.datas('wk1End') || API.datas('resEnd'); if (d) $('mnDe').value = d; if (a) $('mnAte').value = a; }
    status('Carregando a área de trabalho…');
    carregarLibs().then(function () {
      montarMapa(); S.aberto = true; setTimeout(function () { map.invalidateSize(); }, 50);
      tudo();
      status(S.areas.length ? S.areas.length + ' áreas recuperadas deste navegador. Continue editando ou puxe de novo.' : 'Pronto. Puxe do modelo, da Tendência, ou escolha a faixa e desenhe.');
    }).catch(function (e) { status('<span class="warn">Não foi possível carregar o editor de mapas: ' + esc(e.message) + '</span>'); });
  }
  window.ReservManual = { _S: S, doModelo: doModelo, faixaEm: faixaEm, opMapa: opMapa };   // conferência no console
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montarAba); else montarAba();
})();

/*
 * Reservatórios · Tendência por arquivo (EM TESTE) — v3, 04/12/2026 (Patrick/Claude)
 *
 * v3 (pedido do Patrick: "melhor usar só a opção de subir o arquivo da Tendência, usando a imagem que ela gera"):
 *   - SAIU o desenho à mão (Leaflet, editor de áreas, Pincel). A aba só LÊ o PNG que a ferramenta Chuva gera
 *     (aba Tendência ou Chuva, botão PNG / OPÇÕES DE SALVAMENTO: "tendencia_AAAAMMDD.png", 3508 × 2480 px, 297 × 210 mm).
 *   - Leitura da imagem: o layout é o padrão (assets/layout-mapa.js), então a posição de cada lon/lat na folha é conhecida.
 *     Cada pixel de Minas é comparado com as 5 faixas da Tendência (mesmas cores e transparências) misturadas com os
 *     fundos possíveis (tom claro de Minas sem mapa base, branco, e as cores do OpenStreetMap). Linhas, nomes e outros
 *     pixels sem faixa reconhecível recebem a faixa dos vizinhos. Faixa com área desprezível (< 0,2 % de MG) é ruído.
 *   - Saída igual à de antes: mapa no layout padrão (as áreas lidas, reservatórios/barragens/município), tabela e CSV.
 *     Reservatórios e barragens: faixa no ponto; fora do contorno de Minas (na divisa), a maior faixa a até 20 km.
 *     Município: maior faixa e faixa predominante (por área).
 *   - Aceita PNG ou JPG, inclusive a cópia do Drive (com o carimbo AAAAMMDD-HHMMSS_ no nome). Confere o formato
 *     (proporção da folha A4 e o cabeçalho azul do layout) e avisa quando a leitura é incerta.
 * Usa só leitura de window.RESERV_API (app.js), GEO (previsao/data/geo.js) e LayoutMapa. Nada sai do navegador.
 */
(function () {
  'use strict';
  var API = window.RESERV_API;
  if (!API || document.getElementById('manual')) return;
  var BASE = window.BASE_DADOS || '../';
  var V = ((document.currentScript && document.currentScript.src || '').match(/[?&]v=([^&]+)/) || [])[1] || '';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var MEM = 'reserv-tend-arquivo-v3';
  var COR_NIVEL = { 3: '#d7191c', 2: '#fd8d3c', 1: '#ffd92f' };   // mesmas cores da aba Barragens
  var ANM = null, ANM_DATA = '', MUNS = null;

  // as mesmas 5 faixas da Tendência (chuva/app-drive.js, LEVELS)
  var LEVELS = [
    { id: 'nao_significativa', rank: 0, fill: '#A7E3F0', stroke: '#7CC3D3', label: 'Chuva Não Significativa', opacity: 0.5 },
    { id: 'baixo', rank: 1, fill: '#28E3F0', stroke: '#20B7C0', label: '20–40 mm', opacity: 0.6 },
    { id: 'medio', rank: 2, fill: '#21ADF3', stroke: '#178BC4', label: '40–60 mm', opacity: 0.7 },
    { id: 'alto', rank: 3, fill: '#0E6DFA', stroke: '#0B57C8', label: '60–80 mm', opacity: 0.8 },
    { id: 'muitoalto', rank: 4, fill: '#191EB4', stroke: '#111579', label: 'Acima de 80 mm', opacity: 0.9 }];
  var SEM_PREV = { fill: '#ecf4f5', label: 'Sem Previsão de Chuvas' };

  /* ---------------- geometria da folha (assets/layout-mapa.js) ---------------- */
  var FOLHA = { w: 297, h: 210 };
  var MAPX = 6.86137, MAPY = 19.8108;   // canto do mapa na folha, em mm (MAP.x, MAP.y do layout-mapa.js)
  var PPM = 8;                          // resolução da leitura: 8 px por mm (~200 dpi)
  // fundos sobre os quais as faixas podem estar: Minas sem mapa base, branco e as cores mais comuns do OpenStreetMap
  var FUNDOS = ['#ecf4f5', '#ffffff', '#f2efe9', '#f8f8f8', '#e0dfdf', '#d9d0c9', '#eef0d5', '#cdebb0', '#add19e', '#aed1a0', '#c8d7ab',
    '#def6c0', '#c8facc', '#aad3df', '#f7fabf', '#fcd6a4', '#f9b29c', '#e892a2', '#dddde8', '#ffffe5', '#f5dcba', '#ebdbe8', '#d6d99f', '#b5d0d0'];
  var TOL = 34;                         // distância de cor máxima (0–441) para aceitar um pixel

  var G = null;          // leitura atual: {W, H, lab (Int8: -2 fora de MG, 0 sem, 1..5 faixas), area[], incerto, nome, ...}
  var IMG_URL = '', OVERLAY = '', aberto = false, libs = null;

  function prod() { var el = $('mnProd'); return el ? el.value : 'reservatorios'; }
  function titulo1(t) { return String(t || '').toLowerCase().replace(/(^|[\s-])\S/g, function (m) { return m.toUpperCase(); }).replace(/ (De|Do|Da|Dos|Das|E) /g, function (m) { return m.toLowerCase(); })
    .replace(/\b(Ii|Iii|Iv|Vi|Vii|Viii|Ix|Xi|Xii|B\d+[a-z]?)\b/g, function (m) { return m.toUpperCase(); }); }
  function norm(t) { return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim(); }
  function munSel() { if (!MUNS) return null; var n = norm($('mnMun').value); return MUNS.features.filter(function (f) { return norm(f.properties.nome) === n; })[0] || null; }
  function barragensSel() {
    if (!ANM) return [];
    var nv = [3, 2, 1].filter(function (n) { return $('mnN' + n).checked; });
    return ANM.filter(function (b) { return b.uf === 'MG' && nv.indexOf(b.nivel) >= 0 && isFinite(b.lon) && isFinite(b.lat); });
  }
  function setStatus(t, tipo) { var el = $('mnStatus'); if (!el) return; el.innerHTML = t; el.className = 'status small' + (tipo ? ' mn-' + tipo : ''); }
  function rgb(h) { h = h.replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
  function nomeFaixa(lab) { return lab >= 1 ? LEVELS[lab - 1].label : SEM_PREV.label; }

  /* ---------------- leitura da imagem ---------------- */
  // cores esperadas: cada faixa (cor × opacidade) sobre cada fundo, o contorno das áreas (opaco) e o próprio fundo (= sem previsão)
  var ESPERADAS = (function () {
    var out = [];
    // branco puro NÃO é "sem previsão": é o contorno branco dos nomes e o ponto das cidades, que ficam por cima das áreas
    // (vira desconhecido e recebe a faixa dos vizinhos). Sob uma faixa, o branco do mapa base aparece misturado e é reconhecido.
    FUNDOS.forEach(function (f) { if (f !== '#ffffff') out.push({ c: rgb(f), lab: 0 }); });
    out.push({ c: [255, 255, 255], lab: -1 });
    LEVELS.forEach(function (l, i) {
      var F = rgb(l.fill), a = l.opacity;
      FUNDOS.forEach(function (f) { var B = rgb(f); out.push({ c: [0, 1, 2].map(function (k) { return a * F[k] + (1 - a) * B[k]; }), lab: i + 1 }); });
      out.push({ c: rgb(l.stroke), lab: i + 1 });
    });
    return out;
  })();
  // texto do mapa (nomes das cidades em azul-marinho, siglas dos estados, linhas pretas) e a borda suavizada dele com o
  // contorno branco: cores na reta entre a cor do texto e o branco. Na parte escura dessa reta (t ≤ 0,6) nenhuma faixa
  // fica a menos de ~48 de distância, então esses pixels viram desconhecidos (recebem a faixa dos vizinhos).
  var TEXTOS = ['#092b6a', '#1f2328', '#000000', '#2f3640', '#4d4d4d'].map(rgb);
  function ehTexto(r, g, b) {
    for (var i = 0; i < TEXTOS.length; i++) {
      var a = TEXTOS[i], ux = 255 - a[0], uy = 255 - a[1], uz = 255 - a[2], px = r - a[0], py = g - a[1], pz = b - a[2];
      var t = (px * ux + py * uy + pz * uz) / (ux * ux + uy * uy + uz * uz); if (t < 0) t = 0; if (t > 0.6) continue;
      var dx = px - t * ux, dy = py - t * uy, dz = pz - t * uz;
      if (dx * dx + dy * dy + dz * dz < 30 * 30) return true;
    }
    return false;
  }
  var cacheCor = new Map();
  function classe(r, g, b) {
    var key = (r >> 1) << 14 | (g >> 1) << 7 | (b >> 1), v = cacheCor.get(key);
    if (v !== undefined) return v;
    if (ehTexto(r, g, b)) { cacheCor.set(key, -1); return -1; }
    var best = -1, bd = 1e9;
    for (var i = 0; i < ESPERADAS.length; i++) {
      var c = ESPERADAS[i].c, dr = r - c[0], dg = g - c[1], db = b - c[2], d = dr * dr + dg * dg + db * db;
      if (d < bd) { bd = d; best = ESPERADAS[i].lab; }
    }
    v = bd <= TOL * TOL ? best : -1;
    cacheCor.set(key, v); return v;
  }
  function px(ctx, xmm, ymm, s) { var d = ctx.getImageData(Math.round(xmm * s) - 2, Math.round(ymm * s) - 2, 5, 5).data, m = [0, 0, 0]; for (var i = 0; i < d.length; i += 4) { m[0] += d[i]; m[1] += d[i + 1]; m[2] += d[i + 2]; } return m.map(function (x) { return x / 25; }); }
  function dist(a, b) { return Math.sqrt(Math.pow(a[0] - b[0], 2) + Math.pow(a[1] - b[1], 2) + Math.pow(a[2] - b[2], 2)); }
  function abrirImagem(file) {
    return new Promise(function (ok, no) {
      var u = URL.createObjectURL(file), im = new Image();
      im.onload = function () { ok({ im: im, url: u }); };
      im.onerror = function () { URL.revokeObjectURL(u); no(new Error('o navegador não conseguiu abrir a imagem')); };
      im.src = u;
    });
  }
  function ler(file) {
    if (!/^image\/(png|jpeg)$/.test(file.type) && !/\.(png|jpe?g)$/i.test(file.name)) return Promise.reject(new Error('use o PNG (ou JPG) do mapa da Tendência gerado na ferramenta Chuva'));
    if (file.size > 30 * 1024 * 1024) return Promise.reject(new Error('arquivo grande demais (máx. 30 MB)'));
    return abrirImagem(file).then(function (o) {
      var im = o.im, w = im.naturalWidth, h = im.naturalHeight, prop = (w / h) / (FOLHA.w / FOLHA.h);
      var falha = function (t) { URL.revokeObjectURL(o.url); throw new Error(t); };
      if (Math.abs(prop - 1) > 0.012) falha('a imagem tem ' + w + ' × ' + h + ' px; o mapa da Tendência é uma folha A4 deitada (3508 × 2480 px). Use o PNG baixado da ferramenta Chuva, sem cortar');
      if (w < 1200) falha('imagem pequena demais (' + w + ' px de largura). Use o PNG original (3508 px)');
      var s = w / FOLHA.w;
      // conferência do layout: faixa azul do cabeçalho e fundo claro da folha
      var cv0 = document.createElement('canvas'); cv0.width = w; cv0.height = h;
      var c0 = cv0.getContext('2d', { willReadFrequently: true }); c0.drawImage(im, 0, 0);
      if (dist(px(c0, 273.2, 7.0, s), [0, 108, 191]) > 70 || dist(px(c0, 2.2, 100, s), [247, 252, 255]) > 40)
        falha('a imagem não está no layout padrão dos mapas (cabeçalho azul e folha clara). Use o PNG do mapa da Tendência da ferramenta Chuva');
      cv0.width = cv0.height = 1;
      // recorte do mapa na resolução da leitura
      var MAPA = window.LayoutMapa.MAPA, W = Math.round(MAPA.wTotal * PPM), H = Math.round(MAPA.h * PPM);
      var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      var cx = cv.getContext('2d', { willReadFrequently: true }); cx.imageSmoothingQuality = 'high';
      cx.drawImage(im, MAPX * s, MAPY * s, MAPA.wTotal * s, MAPA.h * s, 0, 0, W, H);
      var dados = cx.getImageData(0, 0, W, H).data;
      // contorno de Minas (o mesmo caminho que recorta as áreas no layout)
      var cm = document.createElement('canvas'); cm.width = W; cm.height = H;
      var mx = cm.getContext('2d', { willReadFrequently: true }); mx.scale(PPM, PPM); mx.fillStyle = '#000'; mx.fill(new Path2D(GEO.mg), 'evenodd');
      var mask = mx.getImageData(0, 0, W, H).data;
      var lab = new Int8Array(W * H), n = W * H, nMG = 0, nInc = 0, i;
      for (i = 0; i < n; i++) {
        if (mask[i * 4 + 3] < 128) { lab[i] = -2; continue; }
        nMG++;
        var v = classe(dados[i * 4], dados[i * 4 + 1], dados[i * 4 + 2]);
        lab[i] = v; if (v < 0) nInc++;
      }
      if (!nMG) falha('não foi possível localizar Minas Gerais no mapa');
      // faixa com área desprezível = ruído (ex.: texto azul do mapa base)
      var cont = [0, 0, 0, 0, 0, 0];
      for (i = 0; i < n; i++) if (lab[i] >= 0) cont[lab[i]]++;
      for (var k = 1; k <= 5; k++) if (cont[k] < nMG * 0.002) for (i = 0; i < n; i++) if (lab[i] === k) { lab[i] = -1; nInc++; }
      afastar(lab, W, H, 2);
      preencher(lab, W, H);
      maioria(lab, W, H, 2);
      // manchas pequenas (< 12 mm² na folha, ~20 × 20 km) são ruído do mapa base ou de nomes: recebem a faixa em volta
      if (pequenas(lab, W, H, 12 * PPM * PPM)) preencher(lab, W, H);
      var area = [0, 0, 0, 0, 0, 0];
      for (i = 0; i < n; i++) if (lab[i] >= 0) area[lab[i]]++;
      // fundo: Minas sem mapa base (tom claro) ou mapa base da internet
      var semPx = 0, claro = 0, R = rgb('#ecf4f5');
      for (i = 0; i < n; i += 7) if (lab[i] === 0) { semPx++; if (dist([dados[i * 4], dados[i * 4 + 1], dados[i * 4 + 2]], R) < 10) claro++; }
      return { W: W, H: H, lab: lab, area: area.map(function (a) { return a / nMG; }), incerto: nInc / nMG, nome: file.name, w: w, h: h,
        osm: semPx > 50 && claro / semPx < 0.6, url: o.url };
    });
  }
  // a borda suavizada dos nomes e linhas (entre o texto e o contorno branco) parece cinza-claro, que é uma cor de fundo:
  // os pixels a até r px de um pixel desconhecido também viram desconhecidos, para a faixa vir de fora do nome
  function afastar(lab, W, H, r) {
    var a = new Uint8Array(W * H), b = new Uint8Array(W * H), x, y, k, i;
    for (i = 0; i < W * H; i++) a[i] = lab[i] === -1 ? 1 : 0;
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) { if (!a[y * W + x]) continue; for (k = -r; k <= r; k++) if (x + k >= 0 && x + k < W) b[y * W + x + k] = 1; }
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) { if (!b[y * W + x]) continue; for (k = -r; k <= r; k++) if (y + k >= 0 && y + k < H) a[(y + k) * W + x] = 1; }
    for (i = 0; i < W * H; i++) if (a[i] && lab[i] >= 0) lab[i] = -1;
  }
  function pequenas(lab, W, H, min) {
    var vis = new Uint8Array(W * H), fila = new Int32Array(W * H), mudou = false;
    for (var s0 = 0; s0 < W * H; s0++) {
      if (vis[s0] || lab[s0] < 0) continue;
      var v = lab[s0], ini = 0, fim = 0; fila[fim++] = s0; vis[s0] = 1;
      while (ini < fim) {
        var p = fila[ini++], x = p % W;
        if (x > 0 && !vis[p - 1] && lab[p - 1] === v) { vis[p - 1] = 1; fila[fim++] = p - 1; }
        if (x < W - 1 && !vis[p + 1] && lab[p + 1] === v) { vis[p + 1] = 1; fila[fim++] = p + 1; }
        if (p >= W && !vis[p - W] && lab[p - W] === v) { vis[p - W] = 1; fila[fim++] = p - W; }
        if (p < W * (H - 1) && !vis[p + W] && lab[p + W] === v) { vis[p + W] = 1; fila[fim++] = p + W; }
      }
      if (fim < min) { for (var i = 0; i < fim; i++) lab[fila[i]] = -1; mudou = true; }
    }
    return mudou;
  }
  // pixels sem faixa (linhas, nomes, contornos) recebem a faixa do vizinho mais próximo (busca em largura)
  function preencher(lab, W, H) {
    var fila = new Int32Array(W * H), ini = 0, fim = 0, i;
    for (i = 0; i < W * H; i++) if (lab[i] >= 0) fila[fim++] = i;
    while (ini < fim) {
      var p = fila[ini++], x = p % W, y = (p / W) | 0, v = lab[p];
      if (x > 0 && lab[p - 1] === -1) { lab[p - 1] = v; fila[fim++] = p - 1; }
      if (x < W - 1 && lab[p + 1] === -1) { lab[p + 1] = v; fila[fim++] = p + 1; }
      if (y > 0 && lab[p - W] === -1) { lab[p - W] = v; fila[fim++] = p - W; }
      if (y < H - 1 && lab[p + W] === -1) { lab[p + W] = v; fila[fim++] = p + W; }
    }
    for (i = 0; i < W * H; i++) if (lab[i] === -1) lab[i] = 0;
  }
  // filtro de maioria (janela 5 × 5) dentro de Minas: tira pontinhos soltos e serrilhado das bordas
  function maioria(lab, W, H, r) {
    var out = new Int8Array(lab), c = [0, 0, 0, 0, 0, 0];
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
      var p = y * W + x; if (lab[p] < 0) continue;
      c[0] = c[1] = c[2] = c[3] = c[4] = c[5] = 0;
      for (var dy = -r; dy <= r; dy++) { var yy = y + dy; if (yy < 0 || yy >= H) continue; for (var dx = -r; dx <= r; dx++) { var xx = x + dx; if (xx < 0 || xx >= W) continue; var v = lab[yy * W + xx]; if (v >= 0) c[v]++; } }
      var b = lab[p], bc = c[b]; for (var k = 0; k < 6; k++) if (c[k] > bc) { bc = c[k]; b = k; }
      out[p] = b;
    }
    lab.set(out);
  }
  // imagem das faixas lidas (cada faixa com a sua cor e transparência), do tamanho da moldura do mapa
  function overlay() {
    var cv = document.createElement('canvas'); cv.width = G.W; cv.height = G.H;
    var cx = cv.getContext('2d'), im = cx.createImageData(G.W, G.H), d = im.data;
    var cores = LEVELS.map(function (l) { return rgb(l.fill).concat([Math.round(l.opacity * 255)]); });
    for (var i = 0; i < G.W * G.H; i++) { var v = G.lab[i]; if (v >= 1) { var c = cores[v - 1]; d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; d[i * 4 + 3] = c[3]; } }
    cx.putImageData(im, 0, 0);
    return cv.toDataURL('image/png');
  }

  /* ---------------- faixa em cada ponto / município ---------------- */
  function grade(lon, lat) { var M = window.LayoutMapa.MAPA, K = M.wTotal / (M.xmax - M.xmin); return [(lon - M.xmin) * K * PPM, (M.ymax - lat) * K * PPM]; }
  function faixaEm(lon, lat) {
    var g = grade(lon, lat), x = Math.round(g[0]), y = Math.round(g[1]), W = G.W, H = G.H;
    if (x >= 0 && y >= 0 && x < W && y < H && G.lab[y * W + x] >= 0) return { lab: G.lab[y * W + x], perto: false };
    // fora do contorno de Minas (reservatório na divisa, no rio): a maior faixa a até 20 km
    var M = window.LayoutMapa.MAPA, K = M.wTotal / (M.xmax - M.xmin), ry = 20 / 111.32 * K * PPM, rx = ry / Math.cos(lat * Math.PI / 180), melhor = -1;
    for (var yy = Math.max(0, Math.floor(g[1] - ry)); yy <= Math.min(H - 1, Math.ceil(g[1] + ry)); yy++)
      for (var xx = Math.max(0, Math.floor(g[0] - rx)); xx <= Math.min(W - 1, Math.ceil(g[0] + rx)); xx++) {
        var ex = (xx - g[0]) / rx, ey = (yy - g[1]) / ry; if (ex * ex + ey * ey > 1) continue;
        var v = G.lab[yy * W + xx]; if (v > melhor) melhor = v;
      }
    return { lab: melhor, perto: melhor >= 0, fora: melhor < 0 };
  }
  function faixasMunicipio(m) {
    var cv = document.createElement('canvas'); cv.width = G.W; cv.height = G.H;
    var cx = cv.getContext('2d', { willReadFrequently: true }), p = new Path2D(), gm = m.geometry;
    (gm.type === 'Polygon' ? [gm.coordinates] : gm.coordinates).forEach(function (pol) { pol.forEach(function (anel) { anel.forEach(function (c, i) { var g = grade(c[0], c[1]); if (i) p.lineTo(g[0], g[1]); else p.moveTo(g[0], g[1]); }); p.closePath(); }); });
    cx.fillStyle = '#000'; cx.fill(p, 'evenodd');
    var a = cx.getImageData(0, 0, G.W, G.H).data, c = [0, 0, 0, 0, 0, 0], tot = 0;
    for (var i = 0; i < G.W * G.H; i++) if (a[i * 4 + 3] >= 128 && G.lab[i] >= 0) { c[G.lab[i]]++; tot++; }
    var maior = 0, pred = 0; for (var k = 0; k < 6; k++) { if (c[k] && k > maior) maior = k; if (c[k] > c[pred]) pred = k; }
    return { maior: maior, pred: pred, pct: tot ? Math.round(100 * c[pred] / tot) : 0, ok: tot > 0 };
  }
  function linhas() {
    if (!G) return [];
    var P = prod();
    if (P === 'municipio') {
      var m = munSel(); if (!m) return [];
      var r = faixasMunicipio(m);
      return [{ nome: titulo1(m.properties.nome), sig: '', faixa: nomeFaixa(r.maior), extra: nomeFaixa(r.pred), pct: r.pct, perto: false }];
    }
    var pts = P === 'barragens'
      ? barragensSel().map(function (b) { return { nome: b.nome, sig: titulo1(b.municipio), extra: 'N' + b.nivel, lon: b.lon, lat: b.lat }; })
      : API.RESERVOIRS.map(function (r) { return { nome: r[0], sig: r[1], lon: r[2], lat: r[3] }; });
    return pts.map(function (p) { var f = faixaEm(p.lon, p.lat); p.faixa = f.fora ? '—' : nomeFaixa(f.lab); p.perto = f.perto; return p; });
  }
  function cabecalho() {
    var P = prod();
    return P === 'municipio' ? ['Município', 'Maior faixa no município', 'Faixa predominante (área)']
      : P === 'barragens' ? ['Barragem', 'Município', 'Nível', 'Faixa'] : ['Reservatório', 'Sigla', 'Faixa'];
  }
  function celulas(l) {
    var P = prod(), dv = l.perto ? ' <span class="small" title="Fora do contorno de Minas (na divisa): faixa da área a até 20 km">· divisa</span>' : '';
    var sw = function (t) { var lv = LEVELS.filter(function (x) { return x.label === t; })[0]; return '<span class="mnSw" style="background:' + (lv ? lv.fill : SEM_PREV.fill) + (lv ? ';opacity:' + (0.4 + lv.opacity * 0.6) : '') + '"></span>' + esc(t); };
    if (P === 'municipio') return [esc(l.nome), sw(l.faixa), sw(l.extra) + ' <span class="small">(' + l.pct + '% da área)</span>'];
    if (P === 'barragens') return [esc(l.nome), esc(l.sig), '<strong>' + esc(l.extra) + '</strong>', sw(l.faixa) + dv];
    return [esc(l.nome), '<strong>' + esc(l.sig) + '</strong>', sw(l.faixa) + dv];
  }

  /* ---------------- mapa final ---------------- */
  function ddmm(iso) { var p = String(iso || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] : ''; }
  function br(iso) { var p = String(iso || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : ''; }
  function somaDias(iso, n) { var d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function tituloAuto() {
    var de = $('mnDe').value, ate = $('mnAte').value;
    var P = prod(), m = P === 'municipio' ? munSel() : null;
    var t = 'Tendência de Chuva' + (P === 'barragens' ? ' · Barragens' : m ? ' · ' + titulo1(m.properties.nome) : '');
    if (!de || !ate) return t;
    if (de === ate) return t + ' - ' + br(de);
    if (de.slice(0, 4) !== ate.slice(0, 4)) return t + ' - ' + br(de) + ' a ' + br(ate);
    if (de.slice(5, 7) !== ate.slice(5, 7)) return t + ' - ' + ddmm(de) + ' a ' + br(ate);
    return t + ' - ' + de.slice(8, 10) + ' a ' + br(ate);
  }
  function validade() {
    var de = $('mnDe').value, ate = $('mnAte').value;
    if (!de || !ate) return '';
    return 'VÁLIDO: 09h ' + ddmm(de) + ' às 09h ' + ddmm(somaDias(ate, 1)) + ', hora local';
  }
  function opMapa() {
    var ano = ($('mnAte').value || new Date().toISOString()).slice(0, 4);
    var leg = LEVELS.filter(function (l, i) { return G && G.area[i + 1] > 0; }).sort(function (a, b) { return b.rank - a.rank; })
      .map(function (l) { return { fill: l.fill, opacity: l.opacity, label: l.label }; });
    leg.push({ fill: SEM_PREV.fill, label: SEM_PREV.label });
    var fonte = ($('mnFonte').value || '').trim() || 'Tendência de Chuva', P = prod(), pontos = [], lagos = [];
    if (P === 'reservatorios' && $('mnReserv').checked) pontos = API.RESERVOIRS.map(function (r) { return { rotulo: r[1], lon: r[2], lat: r[3], lado: API.LADO_RES[r[1]] }; });
    if (P === 'barragens') {
      var bs = barragensSel(), usN = {};
      pontos = bs.map(function (b) { usN[b.nivel] = 1; return { rotulo: $('mnReserv').checked ? titulo1(b.nome.replace(/^barragem\s+/i, '')) : '', lon: b.lon, lat: b.lat, forma: 'losango', cor: COR_NIVEL[b.nivel], contorno: '#1a1a1a' }; });
      [3, 2, 1].forEach(function (n) { if (usN[n]) leg.push({ fill: COR_NIVEL[n], stroke: '#1a1a1a', forma: 'losango', label: 'Barragem nível ' + n }); });
    }
    if (P === 'municipio') { var mm = munSel(); if (mm) { lagos = [{ geometry: mm.geometry }]; leg.push({ fill: '#fff', stroke: '#c0392b', forma: 'contorno', label: titulo1(mm.properties.nome) }); } }
    return {
      titulo: ($('mnTitulo').value || '').trim() || tituloAuto(),
      validade: null, textoValidade: validade(),
      credito: 'Fonte de dados: ' + fonte + ' - SIMGE/IGAM, ' + ano,
      fundo: '', imagem: OVERLAY || undefined,
      legenda: leg,
      cidades: $('mnCidades').checked ? API.cidadesPadrao().map(function (c) { return { nome: c[0], lon: c[1], lat: c[2], posicao: API.POS_CIDADE_RES[c[0]] }; }) : [],
      pontos: pontos, lagos: lagos
    };
  }
  var tGer = null;
  function agendar() { clearTimeout(tGer); tGer = setTimeout(gerar, 300); }
  function gerar() {
    if (!aberto || !window.LayoutMapa) return;
    $('mnVazio').hidden = !!G; $('mnTrab').hidden = !G;
    $('mnPng').disabled = $('mnCsv').disabled = !G;
    if (!G) return;
    try {
      var op = opMapa(), img = new Image();
      img.alt = op.titulo; img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(LayoutMapa.svg(op));
      $('mnPrevia').innerHTML = ''; $('mnPrevia').appendChild(img);
      var ls = linhas();
      $('mnCab').innerHTML = '<tr>' + cabecalho().map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '</tr>';
      $('mnTabela').innerHTML = ls.length ? ls.map(function (l) { return '<tr>' + celulas(l).map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('')
        : '<tr><td colspan="4" class="small">' + (prod() === 'municipio' ? 'Escolha um município de Minas Gerais.' : prod() === 'barragens' ? (ANM ? 'Nenhuma barragem nos níveis marcados.' : 'Lista da ANM indisponível.') : '') + '</td></tr>';
    } catch (e) { console.error(e); setStatus('Não foi possível montar o mapa: ' + esc(e.message), 'erro'); }
  }
  function resumoLeitura() {
    var partes = LEVELS.map(function (l, i) { return { l: l, a: G.area[i + 1] }; }).filter(function (x) { return x.a > 0; }).reverse()
      .map(function (x) { return '<span class="mnChip"><span class="mnSw" style="background:' + x.l.fill + ';opacity:' + (0.4 + x.l.opacity * 0.6) + '"></span>' + esc(x.l.label) + ' <b>' + (x.a * 100).toFixed(x.a < 0.1 ? 1 : 0) + '%</b></span>'; });
    partes.push('<span class="mnChip"><span class="mnSw" style="background:' + SEM_PREV.fill + '"></span>' + SEM_PREV.label + ' <b>' + (G.area[0] * 100).toFixed(0) + '%</b></span>');
    $('mnFaixas').innerHTML = '<div class="small" style="margin-bottom:4px">Faixas lidas (% da área de Minas):</div>' + partes.join('');
    $('mnArqInfo').innerHTML = '<b>' + esc(G.nome) + '</b> · ' + G.w + ' × ' + G.h + ' px · ' + (G.osm ? 'com mapa de fundo' : 'sem mapa de fundo');
  }

  function baixar(nome, blob) { var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000); }
  function nomeBase() { var P = prod(), m = P === 'municipio' ? munSel() : null; return (P === 'barragens' ? 'Barragens' : m ? titulo1(m.properties.nome).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_') : 'Reservatorios') + '_tendencia_' + ($('mnDe').value || '').replace(/-/g, '') + '_a_' + ($('mnAte').value || '').replace(/-/g, ''); }
  function png() {
    var b = $('mnPng'), t = b.textContent; b.disabled = true; b.textContent = 'Gerando PNG…';
    LayoutMapa.png(opMapa()).then(function (blob) { baixar(nomeBase() + '.png', blob); })
      .catch(function (e) { setStatus('Não foi possível gerar o PNG: ' + esc(e.message), 'erro'); })
      .then(function () { b.disabled = false; b.textContent = t; });
  }
  function csv() {
    var q = function (v) { v = String(v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var P = prod(), ls;
    if (P === 'municipio') ls = [['Município', 'Maior faixa no município', 'Faixa predominante (área)', '% da área']].concat(linhas().map(function (l) { return [l.nome, l.faixa, l.extra, l.pct]; }));
    else ls = [(P === 'barragens' ? ['Barragem', 'Município', 'Nível'] : ['Reservatório', 'Sigla']).concat(['Faixa de chuva prevista', 'Observação', 'Longitude', 'Latitude'])].concat(linhas().map(function (l) {
      return (P === 'barragens' ? [l.nome, l.sig, l.extra] : [l.nome, l.sig]).concat([l.faixa, l.perto ? 'na divisa: faixa a até 20 km' : '', l.lon.toFixed(5).replace('.', ','), l.lat.toFixed(5).replace('.', ',')]); }));
    ls.push([]);
    ls.push(['# ' + (($('mnTitulo').value || '').trim() || tituloAuto())]);
    ls.push(['# ' + validade()]);
    ls.push(['# Fonte: ' + (($('mnFonte').value || '').trim() || 'Tendência de Chuva')]);
    ls.push(['# Lido do arquivo ' + G.nome + ' (ferramenta em teste)']);
    baixar(nomeBase() + '.csv', new Blob(['﻿' + ls.map(function (l) { return l.map(q).join(';'); }).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  }

  /* ---------------- guardar as escolhas neste navegador (não a imagem) ---------------- */
  function guardar() {
    try { localStorage.setItem(MEM, JSON.stringify({ titulo: $('mnTitulo').value, fonte: $('mnFonte').value, prod: prod(), mun: $('mnMun').value, nv: [3, 2, 1].filter(function (n) { return $('mnN' + n).checked; }), cid: $('mnCidades').checked, res: $('mnReserv').checked })); } catch (e) { }
  }
  function lembrar() {
    try {
      var o = JSON.parse(localStorage.getItem(MEM) || 'null'); if (!o) return;
      if (o.titulo) $('mnTitulo').value = o.titulo; if (o.fonte) $('mnFonte').value = o.fonte;
      if (/^(reservatorios|barragens|municipio)$/.test(o.prod || '')) $('mnProd').value = o.prod;
      if (o.mun) $('mnMun').value = o.mun;
      if (Array.isArray(o.nv)) [3, 2, 1].forEach(function (n) { $('mnN' + n).checked = o.nv.indexOf(n) >= 0; });
      if (o.cid === false) $('mnCidades').checked = false; if (o.res === false) $('mnReserv').checked = false;
    } catch (e) { }
  }

  /* ---------------- arquivo ---------------- */
  // período pelo nome do arquivo da Chuva: tendencia_AAAAMMDD.png (dia da previsão; a Tendência padrão é D+1 a D+2)
  // ou chuva_AAAAMMDD.png (o próprio dia). Na cópia do Drive o nome começa com o carimbo AAAAMMDD-HHMMSS_.
  function datasDoNome(nome) {
    var m = String(nome).match(/(tendencia|chuva)_(\d{4})(\d{2})(\d{2})/i);
    if (!m) return null;
    var d = m[2] + '-' + m[3] + '-' + m[4];
    return /tend/i.test(m[1]) ? { de: somaDias(d, 1), ate: somaDias(d, 2), tipo: 'Tendência' } : { de: d, ate: d, tipo: 'Chuva' };
  }
  function receber(file) {
    if (!file) return;
    setStatus('Lendo ' + esc(file.name) + '…', 'lendo');
    carregarLibs().then(function () {
      var t0 = performance.now();
      return ler(file).then(function (r) {
        if (IMG_URL) URL.revokeObjectURL(IMG_URL);
        G = r; IMG_URL = r.url; OVERLAY = overlay();
        $('mnOrig').innerHTML = '<img alt="Imagem enviada" src="' + IMG_URL + '">';
        var dn = datasDoNome(file.name), aviso = '';
        if (dn) { $('mnDe').value = dn.de; $('mnAte').value = dn.ate; aviso = ' Período sugerido pelo nome do arquivo (' + dn.tipo + '): <b>confira</b>.'; }
        else aviso = ' <b>Confira o período</b> (o nome do arquivo não traz a data).';
        resumoLeitura();
        var seg = ((performance.now() - t0) / 1000).toFixed(1);
        if (G.incerto > 0.25) setStatus('Imagem lida em ' + seg + ' s, mas <b>' + Math.round(G.incerto * 100) + '% de Minas ficou sem cor reconhecida</b> (mapa de fundo muito carregado ou imagem alterada). Compare o mapa final com a imagem enviada antes de usar.' + aviso, 'aviso');
        else setStatus('Imagem lida em ' + seg + ' s. Compare o mapa final com a imagem enviada.' + aviso, 'ok');
        guardar(); gerar();
      });
    }).catch(function (e) { setStatus('Não foi possível ler: ' + esc(e.message) + '.', 'erro'); });
  }

  /* ---------------- tela ---------------- */
  function carregarLibs() {
    if (libs) return libs;
    function js(src) { return new Promise(function (ok, no) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { no(new Error('não carregou ' + src)); }; document.head.appendChild(s); }); }
    libs = Promise.resolve()
      .then(function () { return typeof GEO !== 'undefined' ? null : js(BASE + 'previsao/data/geo.js' + (V ? '?v=' + V : '')); })
      .then(function () { return window.LayoutMapa ? null : js(BASE + 'assets/layout-mapa.js' + (V ? '?v=' + V : '')); })
      .then(function () { return window.MUNICIPIOS_MG ? null : js(BASE + 'alertas/data/municipios.js' + (V ? '?v=' + V : '')).catch(function () { }); })
      .then(function () {
        MUNS = window.MUNICIPIOS_MG || null;
        if (MUNS) $('mnMunLista').innerHTML = MUNS.features.map(function (f) { return '<option value="' + esc(titulo1(f.properties.nome)) + '">'; }).join('');
        return fetch(BASE + 'reservatorios/barragens/anm.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; })
          .then(function (j) { ANM = j && Array.isArray(j.barragens) ? j.barragens : null; ANM_DATA = j && j.baixado_em; }).catch(function () { ANM = null; });
      })
      .then(function () { if (!window.LayoutMapa || typeof GEO === 'undefined' || !window.LayoutMapa.MAPA) throw new Error('layout do mapa indisponível'); });
    libs.catch(function () { libs = null; });
    return libs;
  }
  function opcoesProduto() {
    var P = prod();
    $('mnBarrBox').hidden = P !== 'barragens'; $('mnMunBox').hidden = P !== 'municipio';
    $('mnReservLbl').textContent = P === 'barragens' ? 'Nomes das barragens' : 'Reservatórios (siglas)';
    $('mnReservLbl').parentElement.hidden = P === 'municipio';
    if (P === 'barragens') { var bs = barragensSel(); $('mnBarrInfo').textContent = ANM ? bs.length + ' barragens nos níveis marcados (ANM/SIGBM' + (ANM_DATA ? ', arquivo de ' + String(ANM_DATA).slice(8, 10) + '/' + String(ANM_DATA).slice(5, 7) : '') + ').' : 'Lista da ANM indisponível.'; }
    if (P === 'municipio') $('mnMunInfo').textContent = munSel() ? '' : 'Digite o nome de um município de Minas Gerais.';
  }
  function montarAba() {
    var tabs = document.querySelector('.tabs'), main = document.querySelector('main');
    if (!tabs || !main) return;
    var bt = document.createElement('button'); bt.className = 'tab'; bt.dataset.tab = 'manual'; bt.innerHTML = 'Da Tendência <span class="mnTeste">teste</span>';
    tabs.appendChild(bt);
    bt.addEventListener('click', function () {
      document.querySelectorAll('.tab').forEach(function (x) { x.classList.remove('active'); });
      document.querySelectorAll('.panel').forEach(function (x) { x.classList.remove('active'); });
      bt.classList.add('active'); $('manual').classList.add('active'); abrir();
    });
    var st = document.createElement('style');
    st.textContent = '.tab .mnTeste{font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.04em;background:#e0a100;color:#fff;border-radius:999px;padding:1px 6px;margin-left:4px;vertical-align:1px}' +
      '#manual .mnGrid{display:grid;grid-template-columns:minmax(300px,360px) minmax(0,1fr);gap:16px;align-items:start}@media(max-width:1000px){#manual .mnGrid{grid-template-columns:1fr}}' +
      '#manual .mnSide{position:sticky;top:132px;max-height:calc(100vh - 146px);overflow:auto}@media(max-width:1000px){#manual .mnSide{position:static;max-height:none}}' +
      '#manual h3{font-size:13px;margin:16px 0 6px;color:var(--text,#092b6a)}' +
      '#manual .mnAviso{border-left:3px solid #e0a100;background:rgba(224,161,0,.08);padding:7px 10px;border-radius:4px;font-size:12px;margin:8px 0}' +
      '#manual .mnDrop{display:block;border:2px dashed #9fb6d6;border-radius:12px;background:#f6faff;padding:16px 14px;text-align:center;cursor:pointer;color:#25354a;transition:background .15s,border-color .15s;margin:0}' +
      '#manual .mnDrop:hover,#manual .mnDrop.sobre{background:#e8f2fc;border-color:var(--accent,#006cbf)}#manual .mnDrop b{display:block;font-size:14px;color:var(--text,#092b6a);margin:6px 0 3px}' +
      '#manual .mnDrop svg{color:var(--accent,#006cbf)}#manual .mnDrop .small{display:block}' +
      '#manual #mnStatus{margin:10px 0 0;padding:8px 10px;border-radius:8px;background:#f7f9fc;border:1px solid var(--line);line-height:1.45}' +
      '#manual #mnStatus.mn-ok{background:#eefaf2;border-color:#9fd7b4}#manual #mnStatus.mn-aviso{background:#fff8e6;border-color:#f0c766}#manual #mnStatus.mn-erro{background:#fff1f0;border-color:#f1a7a1;color:#8a1c12}' +
      '#manual .datas{display:grid;grid-template-columns:1fr 1fr;gap:8px}#manual .datas label{margin-top:4px}' +
      '#manual .row2{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0}#manual .niv{display:flex;gap:14px;margin:6px 0 2px}#manual .niv .check{margin:2px 0}' +
      '#manual .mnPar{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px}@media(max-width:1200px){#manual .mnPar{grid-template-columns:1fr}}' +
      '#manual .mnPar img{width:100%;display:block;border:1px solid var(--line);border-radius:8px;background:#fff}' +
      '#manual .mnSub{font-size:12px;font-weight:700;color:#4a5b70;margin:0 0 6px;text-transform:uppercase;letter-spacing:.03em}' +
      '#manual .mnChip{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line);border-radius:999px;padding:3px 10px;margin:0 6px 6px 0;font-size:12.5px;background:#fff}' +
      '#manual .mnSw{display:inline-block;width:14px;height:11px;border-radius:2px;border:1px solid rgba(0,0,0,.25);margin-right:6px;vertical-align:-1px}#manual .mnChip .mnSw{margin-right:0}' +
      '#manual .mnVazio{text-align:center;padding:60px 20px;color:#4a5b70}#manual .mnVazio b{display:block;font-size:16px;color:var(--text,#092b6a);margin-bottom:6px}' +
      '#manual .mnPassos{display:inline-grid;text-align:left;gap:4px;margin-top:10px;font-size:13px}' +
      '#manual [hidden]{display:none!important}';
    document.head.appendChild(st);
    var ico = '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg>';
    var sec = document.createElement('section'); sec.id = 'manual'; sec.className = 'panel';
    sec.innerHTML =
      '<div class="mnGrid"><aside class="card mnSide">' +
      '<h2>Da Tendência <span class="small">(teste)</span></h2>' +
      '<div class="mnAviso"><b>EM TESTE.</b> Suba o mapa da Tendência gerado na ferramenta Chuva: a faixa de chuva em cada reservatório, barragem ou município sai direto da imagem.</div>' +
      '<h3>1 · Arquivo da Tendência</h3>' +
      '<label class="mnDrop" id="mnDrop" for="mnArq">' + ico + '<b>Arraste o PNG aqui ou clique para escolher</b>' +
      '<span class="small">PNG do mapa da Tendência (ou da Chuva) da ferramenta Chuva, como baixado: <code>tendencia_AAAAMMDD.png</code>, 3508 × 2480 px. JPG e a cópia do Drive também servem.</span>' +
      '<input type="file" id="mnArq" accept="image/png,image/jpeg,.png,.jpg,.jpeg" hidden></label>' +
      '<div id="mnStatus" class="status small">Nenhum arquivo ainda.</div>' +
      '<h3>2 · Produto e período</h3>' +
      '<label for="mnProd">Produto</label><select id="mnProd"><option value="reservatorios">Reservatórios</option><option value="barragens">Barragens (lista da ANM)</option><option value="municipio">Município (ex.: Brumadinho)</option></select>' +
      '<div id="mnBarrBox" hidden><div class="niv"><label class="check"><input type="checkbox" id="mnN3" checked> N3</label><label class="check"><input type="checkbox" id="mnN2" checked> N2</label><label class="check"><input type="checkbox" id="mnN1"> N1</label></div><div id="mnBarrInfo" class="small"></div></div>' +
      '<div id="mnMunBox" hidden><label for="mnMun">Município</label><input type="text" id="mnMun" list="mnMunLista" value="Brumadinho" autocomplete="off"><datalist id="mnMunLista"></datalist><div id="mnMunInfo" class="small"></div></div>' +
      '<div class="datas"><div><label for="mnDe">De (09h)</label><input type="date" id="mnDe"></div><div><label for="mnAte">Até o dia</label><input type="date" id="mnAte"></div></div>' +
      '<h3>3 · Mapa</h3>' +
      '<label for="mnTitulo">Título (vazio = automático)</label><input type="text" id="mnTitulo" placeholder="Tendência de Chuva - dd a dd/mm/aaaa">' +
      '<label for="mnFonte">Fonte (vai nos créditos do mapa)</label><input type="text" id="mnFonte" value="Tendência de Chuva" placeholder="ex.: Tendência de Chuva, análise do meteorologista">' +
      '<label class="check"><input type="checkbox" id="mnCidades" checked> Cidades de referência</label>' +
      '<label class="check"><input type="checkbox" id="mnReserv" checked> <span id="mnReservLbl">Reservatórios (siglas)</span></label>' +
      '<div class="row2" style="margin-top:8px"><button type="button" id="mnPng" class="primary" disabled>Baixar PNG</button><button type="button" id="mnCsv" disabled>Baixar CSV</button></div>' +
      '</aside><div>' +
      '<div class="card mnVazio" id="mnVazio"><b>Suba o mapa da Tendência para começar</b>' +
      '<div class="mnPassos"><span>1. Na ferramenta <b>Chuva</b>, aba <b>Tendência</b>, desenhe as áreas e baixe o <b>PNG</b>.</span><span>2. Arraste o arquivo para o quadro ao lado.</span><span>3. Confira o período e baixe o mapa e a tabela.</span></div></div>' +
      '<div id="mnTrab" hidden>' +
      '<div class="card"><div class="prevTitle">Leitura da imagem</div><div id="mnArqInfo" class="small" style="margin-bottom:10px"></div>' +
      '<div class="mnPar"><div><div class="mnSub">Imagem enviada</div><div id="mnOrig"></div></div><div><div class="mnSub">Mapa final</div><div id="mnPrevia" class="lmPrev"></div></div></div>' +
      '<div id="mnFaixas" style="margin-top:12px"></div></div>' +
      '<div class="card tableCard" style="margin-top:14px"><div class="prevTitle">Tabela</div><div class="scroll"><table><thead id="mnCab"></thead><tbody id="mnTabela"></tbody></table></div>' +
      '<div class="small" style="margin-top:6px">Reservatórios e barragens: faixa no ponto (fora do contorno de Minas, na divisa: a maior faixa a até 20 km). Município: maior faixa que toca o município e a faixa que cobre a maior parte dele.</div></div>' +
      '</div></div></div>';
    main.appendChild(sec);
    var drop = $('mnDrop');
    ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('sobre'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('sobre'); }); });
    drop.addEventListener('drop', function (e) { var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; receber(f); });
    $('mnArq').addEventListener('change', function (e) { var f = e.target.files[0]; e.target.value = ''; receber(f); });
    $('mnProd').addEventListener('change', function () { opcoesProduto(); guardar(); agendar(); });
    ['mnN3', 'mnN2', 'mnN1'].forEach(function (id) { $(id).addEventListener('change', function () { opcoesProduto(); guardar(); agendar(); }); });
    $('mnMun').addEventListener('input', opcoesProduto);
    ['mnDe', 'mnAte', 'mnTitulo', 'mnFonte', 'mnMun', 'mnCidades', 'mnReserv'].forEach(function (id) { ['input', 'change'].forEach(function (ev) { $(id).addEventListener(ev, function () { guardar(); agendar(); }); }); });
    $('mnPng').addEventListener('click', png);
    $('mnCsv').addEventListener('click', csv);
    lembrar();
  }
  function abrir() {
    if (!$('mnDe').value) {   // sem arquivo: amanhã e depois de amanhã (a Tendência padrão da Chuva)
      var hoje = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
      $('mnDe').value = somaDias(hoje, 1); $('mnAte').value = somaDias(hoje, 2);
    }
    aberto = true;
    carregarLibs().then(function () { opcoesProduto(); gerar(); }).catch(function (e) { setStatus('Não foi possível carregar o layout dos mapas: ' + esc(e.message), 'erro'); });
  }
  window.ReservManual = { linhas: function () { return linhas(); }, opMapa: function () { return opMapa(); }, leitura: function () { return G; }, faixaEm: function (lon, lat) { return faixaEm(lon, lat); } };   // conferência no console
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montarAba); else montarAba();
})();

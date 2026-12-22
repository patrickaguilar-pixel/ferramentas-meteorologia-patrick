/*
 * Boletim mensal — rajadas de vento e umidade relativa (v0.1, 16/12/2026) — SIMGE/IGAM
 * Lê o zip mensal das estações automáticas do INMET (AAAAMM_automatica_inmet.zip, um CSV horário por estação),
 * fica só com as estações de Minas Gerais (ponto dentro dos municípios de MG), confere os dados e monta
 * as 20 maiores rajadas (km/h) e os 20 menores valores de umidade relativa (%) do mês, no horário de Brasília.
 *
 * Sem bibliotecas: o zip é aberto com o DecompressionStream do navegador (deflate-raw).
 * Funciona no navegador e no Node (para os testes): window.MapasClimaticosInmet / module.exports.
 *
 * Conferência (cada registro horário):
 *   - linha repetida (mesma estação, data e hora) ........ sai (conta como duplicada)
 *   - valor ausente ("null", vazio) ....................... não entra; conta para o % de falhas da estação
 *   - impossível: UR < 1 ou > 100; rajada < 0 ou > 50 m/s (180 km/h) ... sai (inválido)
 *   - inconsistente: rajada menor que a velocidade média da mesma hora ... sai (inconsistente)
 *   - suspeito (fica, com aviso, para quem confere decidir):
 *       rajada de 40 km/h ou mais com vento médio da hora abaixo de 1 m/s; rajada acima de 100 km/h;
 *       (a maior rajada das vizinhas, até 150 km, na mesma hora, aparece só como informação: rajada de tempestade é localizada)
 *       UR mais de 25 pontos abaixo da menor UR das vizinhas na mesma hora;
 *       UR igual por 12 horas seguidas ou mais (sensor travado);
 *       estação com 20 % ou mais de horas sem dado no mês.
 * Ranking: todos os registros horários válidos (a mesma estação pode aparecer mais de uma vez — decisão da equipe).
 * Empate na última posição: entram os mais antigos (data e hora); quem confere pode trocar.
 */
(function (raiz) {
  'use strict';

  /* ---------------- zip ---------------- */
  function u16(v, o) { return v.getUint16(o, true); }
  function u32(v, o) { return v.getUint32(o, true); }
  function inflar(bytes) {
    var ds = new DecompressionStream('deflate-raw');
    var s = new Blob([bytes]).stream().pipeThrough(ds);
    return new Response(s).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }
  /** Devolve Promise<[{nome, bytes}]> com os arquivos do zip (só os que não são pasta). */
  function lerZip(buf) {
    var b = new Uint8Array(buf), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    var fim = -1;
    for (var i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (u32(v, i) === 0x06054b50) { fim = i; break; }
    if (fim < 0) return Promise.reject(new Error('não é um arquivo zip'));
    var n = u16(v, fim + 10), p = u32(v, fim + 16), lista = [];
    for (var k = 0; k < n; k++) {
      if (u32(v, p) !== 0x02014b50) return Promise.reject(new Error('zip corrompido (diretório)'));
      var met = u16(v, p + 10), tam = u32(v, p + 20), lnome = u16(v, p + 28), lext = u16(v, p + 30), lcom = u16(v, p + 32), loc = u32(v, p + 42);
      var nome = new TextDecoder('latin1').decode(b.subarray(p + 46, p + 46 + lnome));
      p += 46 + lnome + lext + lcom;
      if (/\/$/.test(nome)) continue;
      if (u32(v, loc) !== 0x04034b50) return Promise.reject(new Error('zip corrompido (arquivo ' + nome + ')'));
      var ini = loc + 30 + u16(v, loc + 26) + u16(v, loc + 28), dados = b.subarray(ini, ini + tam);
      lista.push({ nome: nome, met: met, dados: dados });
    }
    return Promise.all(lista.map(function (f) {
      if (f.met === 0) return Promise.resolve({ nome: f.nome, bytes: f.dados });
      if (f.met !== 8) return Promise.reject(new Error('compressão não suportada em ' + f.nome));
      return inflar(f.dados).then(function (x) { return { nome: f.nome, bytes: x }; });
    }));
  }

  /* ---------------- CSV do INMET ---------------- */
  var COL = { raj: 'VENTO, RAJADA MAXIMA(m/s)', vel: 'VENTO, VELOCIDADE HORARIA(m/s)', urmin: 'UMIDADE REL. MIN. NA HORA ANT. (AUT)(%)', ur: 'UMIDADE RELATIVA DO AR, HORARIA(%)' };
  function num(s) { if (s == null) return null; s = String(s).trim(); if (!s || /^null$/i.test(s) || s === '-9999') return null; var x = Number(s.replace(',', '.')); return isFinite(x) ? x : null; }
  /** Um CSV horário de estação -> {codigo, nome, lat, lon, alt, linhas:[{d:'AAAA-MM-DD', h:0..23 (UTC), raj, vel, urmin, ur}]} */
  function lerCsv(texto, nomeArq) {
    var L = texto.split(/\r?\n/), meta = {}, i = 0;
    for (; i < L.length && i < 30; i++) {
      var m = L[i].match(/^\s*([^:;]+):\s*(.*)$/);
      if (/^Data Medicao;/i.test(L[i])) break;
      if (m) meta[m[1].trim().toLowerCase()] = m[2].trim();
    }
    if (i >= L.length) throw new Error((nomeArq || 'CSV') + ': cabeçalho "Data Medicao" não encontrado');
    var cab = L[i].split(';').map(function (s) { return s.trim(); });
    var idx = {}; Object.keys(COL).forEach(function (k) { idx[k] = cab.indexOf(COL[k]); });
    if (idx.raj < 0 || idx.urmin < 0) throw new Error((nomeArq || 'CSV') + ': colunas de rajada ou de umidade mínima não encontradas');
    var linhas = [];
    for (i = i + 1; i < L.length; i++) {
      var c = L[i].split(';'); if (c.length < 3 || !/^\d{4}-\d{2}-\d{2}$/.test(c[0])) continue;
      var h = parseInt(c[1], 10) / 100; if (!(h >= 0 && h <= 23)) continue;
      linhas.push({ d: c[0], h: h, raj: num(c[idx.raj]), vel: idx.vel >= 0 ? num(c[idx.vel]) : null, urmin: num(c[idx.urmin]), ur: idx.ur >= 0 ? num(c[idx.ur]) : null });
    }
    var g = function (k) { return num(meta[k]); };
    return { codigo: meta['codigo estacao'] || '', nome: meta['nome'] || '', lat: g('latitude'), lon: g('longitude'), alt: g('altitude'), situacao: meta['situacao'] || '', linhas: linhas, arquivo: nomeArq || '' };
  }

  /* ---------------- geografia ---------------- */
  function dentroAnel(x, y, anel) {
    var d = false;
    for (var i = 0, j = anel.length - 1; i < anel.length; j = i++) {
      var xi = anel[i][0], yi = anel[i][1], xj = anel[j][0], yj = anel[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) d = !d;
    }
    return d;
  }
  function dentroGeom(x, y, g) {
    var pols = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    return pols.some(function (p) { return dentroAnel(x, y, p[0]) && !p.slice(1).some(function (h) { return dentroAnel(x, y, h); }); });
  }
  function caixa(g) {
    var b = [180, 90, -180, -90], pols = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    pols.forEach(function (p) { p[0].forEach(function (c) { if (c[0] < b[0]) b[0] = c[0]; if (c[1] < b[1]) b[1] = c[1]; if (c[0] > b[2]) b[2] = c[0]; if (c[1] > b[3]) b[3] = c[1]; }); });
    return b;
  }
  /** municípios (GeoJSON de alertas/data/municipios.js) -> função (lon, lat) => {nome, geocodigo, meso} | null */
  function localizador(municipios) {
    var fs = (municipios && municipios.features || []).map(function (f) { return { p: f.properties, g: f.geometry, b: caixa(f.geometry) }; });
    return function (lon, lat) {
      for (var i = 0; i < fs.length; i++) { var f = fs[i]; if (lon < f.b[0] || lon > f.b[2] || lat < f.b[1] || lat > f.b[3]) continue; if (dentroGeom(lon, lat, f.g)) return f.p; }
      return null;
    };
  }
  function semAcento(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
  var MINUSC = { de: 1, da: 1, das: 1, do: 1, dos: 1, del: 1, e: 1 };
  function titulo(s) { return String(s || '').toLowerCase().split(/(\s+|-|\()/).map(function (w, i) { return (!i || !MINUSC[w]) && /\w/.test(w) ? w.charAt(0).toUpperCase() + w.slice(1) : w; }).join(''); }
  /** Nome para mostrar: nome do município com acento quando a estação tem o nome dele; senão o nome da estação. */
  function rotuloEstacao(nomeEst, muni, nomesMG) {
    var partes = String(nomeEst || '').split(/\s+-\s+/), base = partes[0], resto = partes.slice(1).join(' - ');
    var par = base.match(/^(.*?)\s*(\(.*\))\s*$/), entre = '';
    if (par) { base = par[1]; entre = ' ' + titulo(par[2]); }
    var achado = nomesMG[semAcento(base)] || (muni && semAcento(muni.nome) === semAcento(base) ? muni.nome : null);
    var r = achado || titulo(base);
    return r + entre + (resto ? ' - ' + titulo(resto) : '');
  }
  function km(a, b) { var R = 6371, r = Math.PI / 180, dl = (b.lat - a.lat) * r, dn = (b.lon - a.lon) * r, s = Math.sin(dl / 2) * Math.sin(dl / 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dn / 2) * Math.sin(dn / 2); return 2 * R * Math.asin(Math.sqrt(s)); }

  /* ---------------- tempo (UTC -> Brasília, UTC−3, sem horário de verão) ---------------- */
  function local(d, h) {
    var t = Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10), h) - 3 * 3600e3, x = new Date(t);
    return { t: t, a: x.getUTCFullYear(), m: x.getUTCMonth() + 1, dia: x.getUTCDate(), h: x.getUTCHours() };
  }

  /* ---------------- processamento ---------------- */
  /**
   * estacoes: saída de lerCsv; ref: {a, m}; municipios: GeoJSON de MG.
   * Devolve {estacoes:[...MG], fora:[nomes], conf:{...}, raj:[registros], ur:[registros]} — registros já conferidos,
   * em ordem de ranking (rajada decrescente / UR crescente; empate = mais antigo primeiro).
   */
  function processar(estacoes, ref, municipios) {
    var onde = localizador(municipios), nomesMG = {};
    var porNome = {};
    (municipios && municipios.features || []).forEach(function (f) { nomesMG[semAcento(f.properties.nome)] = f.properties.nome; porNome[semAcento(f.properties.nome)] = f.properties; });
    var conf = { arquivos: estacoes.length, mg: 0, fora: 0, semCoord: 0, duplicadas: 0, invalidos: { raj: 0, ur: 0 }, inconsistentes: 0, horasMes: 0, estFalhas: [], travadas: [] };
    var mg = [], fora = [];
    var diasMes = new Date(Date.UTC(ref.a, ref.m, 0)).getUTCDate(); conf.horasMes = diasMes * 24;
    estacoes.forEach(function (e) {
      if (e.lat == null || e.lon == null) { conf.semCoord++; return; }
      var mu = onde(e.lon, e.lat);
      if (!mu) { conf.fora++; fora.push(e.nome); return; }
      // município: o do nome da estação, quando ela tem o nome de um município de MG (a coordenada pode cair na divisa); senão, o do ponto
      var pNome = porNome[semAcento(String(e.nome).split(/\s+-\s+|\s*\(/)[0])];
      if (pNome) mu = pNome;
      e.muni = mu.nome; e.meso = mu.meso; e.geocodigo = mu.geocodigo; e.rotulo = rotuloEstacao(e.nome, mu, nomesMG);
      // linhas do mês (horário de Brasília), sem repetidas
      var vistos = {}, L = [];
      e.linhas.forEach(function (r) {
        var lc = local(r.d, r.h); if (lc.a !== ref.a || lc.m !== ref.m) return;
        if (vistos[lc.t]) { conf.duplicadas++; return; } vistos[lc.t] = 1;
        L.push({ t: lc.t, dia: lc.dia, h: lc.h, raj: r.raj, vel: r.vel, urmin: r.urmin, ur: r.ur });
      });
      L.sort(function (a, b) { return a.t - b.t; });
      e.mes = L;
      var faltaR = conf.horasMes - L.filter(function (r) { return r.raj != null; }).length, faltaU = conf.horasMes - L.filter(function (r) { return r.urmin != null; }).length;
      e.falhaRaj = faltaR / conf.horasMes; e.falhaUr = faltaU / conf.horasMes;
      if (e.falhaRaj >= 0.2 || e.falhaUr >= 0.2) conf.estFalhas.push({ rotulo: e.rotulo, codigo: e.codigo, raj: e.falhaRaj, ur: e.falhaUr });
      // UR travada (12 h iguais seguidas ou mais)
      var corr = 1, maxc = 1, trav = {};
      for (var i = 1; i < L.length; i++) {
        if (L[i].urmin != null && L[i].urmin === L[i - 1].urmin && L[i].t - L[i - 1].t === 3600e3) { corr++; if (corr >= 12) for (var k = i - corr + 1; k <= i; k++) trav[L[k].t] = 1; } else corr = 1;
        if (corr > maxc) maxc = corr;
      }
      e.travadas = trav; if (maxc >= 12) conf.travadas.push({ rotulo: e.rotulo, codigo: e.codigo, horas: maxc });
      mg.push(e);
    });
    conf.mg = mg.length;
    // índice por hora para as vizinhas
    var porHora = {}; mg.forEach(function (e, ie) { e.mes.forEach(function (r) { (porHora[r.t] = porHora[r.t] || []).push([ie, r]); }); });
    var viz = mg.map(function (a) { return mg.map(function (b, j) { return b !== a && km(a, b) <= 150 ? j : -1; }).filter(function (j) { return j >= 0; }); });
    var raj = [], ur = [];
    mg.forEach(function (e, ie) {
      e.mes.forEach(function (r) {
        var base = { codigo: e.codigo, estacao: e.nome, rotulo: e.rotulo, municipio: e.muni, meso: e.meso, lat: e.lat, lon: e.lon, t: r.t, dia: r.dia, h: r.h };
        if (r.raj != null) {
          if (r.raj < 0 || r.raj > 50) conf.invalidos.raj++;
          else if (r.vel != null && r.raj < r.vel) conf.inconsistentes++;
          else raj.push(Object.assign({ v: Math.round(r.raj * 3.6 * 100) / 100, ms: r.raj, vel: r.vel }, base));
        }
        if (r.urmin != null) {
          if (r.urmin < 1 || r.urmin > 100) conf.invalidos.ur++;
          else ur.push(Object.assign({ v: r.urmin, travada: !!e.travadas[r.t] }, base));
        }
      });
      e._i = ie;
    });
    var ord = function (lista, desc) { return lista.sort(function (a, b) { return (desc ? b.v - a.v : a.v - b.v) || a.t - b.t || (a.codigo < b.codigo ? -1 : 1); }); };
    ord(raj, true); ord(ur, false);
    // vizinhas só para os candidatos do topo (40 primeiros), que é o que interessa ao ranking
    var idxCod = {}; mg.forEach(function (e, i) { idxCod[e.codigo] = i; });
    function vizinhas(reg, campo) {
      var lista = (porHora[reg.t] || []).filter(function (p) { return viz[idxCod[reg.codigo]].indexOf(p[0]) >= 0 && p[1][campo] != null; }).map(function (p) { return p[1][campo]; });
      return lista;
    }
    raj.slice(0, 40).forEach(function (r) {
      var vz = vizinhas(r, 'raj'); r.nViz = vz.length;
      if (vz.length) r.vizMax = Math.round(Math.max.apply(null, vz) * 3.6 * 10) / 10;   // só informação: rajada de tempestade é localizada
      var av = [];
      if (r.vel != null && r.vel < 1 && r.v >= 40) av.push('rajada alta com vento médio da hora abaixo de 1 m/s (sensor?)');
      if (r.v > 100) av.push('acima de 100 km/h — confirme com o cenário do dia');
      if (av.length) r.aviso = av.join('; ');
    });
    ur.slice(0, 40).forEach(function (r) {
      var vz = vizinhas(r, 'urmin'); r.nViz = vz.length;
      if (vz.length >= 2) { var mn = Math.min.apply(null, vz); r.vizMin = mn; if (mn - r.v > 25) r.aviso = 'mais de 25 pontos abaixo da menor UR das vizinhas (' + mn + '%)'; }
      if (r.travada) r.aviso = (r.aviso ? r.aviso + '; ' : '') + 'UR igual por 12 h ou mais (sensor travado?)';
    });
    return { estacoes: mg, fora: fora, conf: conf, raj: raj, ur: ur };
  }

  /**
   * Seleção final: n primeiros entre os registros não retirados. Na última posição, se houver empate com mais
   * registros do que vagas, entram os "escolhidos" (chaves) ou, sem escolha, os mais antigos.
   * Devolve {lista, empate: null | {valor, vagas, candidatos:[...], escolhidos:[chaves]}}.
   */
  function chave(r) { return r.codigo + '|' + r.t; }
  function selecionar(regs, n, retirados, escolhidos) {
    var ok = regs.filter(function (r) { return !retirados[chave(r)]; });
    if (ok.length <= n) return { lista: ok.slice(), empate: null };
    var corte = ok[n - 1].v, antes = [];
    // registros antes do valor de corte, na ordem do ranking
    for (var i = 0; i < ok.length && ok[i].v !== corte; i++) antes.push(ok[i]);
    var empatados = ok.filter(function (r) { return r.v === corte; }), vagas = n - antes.length;
    if (empatados.length <= vagas) return { lista: antes.concat(empatados), empate: null };
    var esc = (escolhidos || []).filter(function (k) { return empatados.some(function (r) { return chave(r) === k; }); });
    var entram = esc.length === vagas ? empatados.filter(function (r) { return esc.indexOf(chave(r)) >= 0; }) : empatados.slice(0, vagas);
    return { lista: antes.concat(entram), empate: { valor: corte, vagas: vagas, candidatos: empatados, escolhidos: entram.map(chave), manual: esc.length === vagas } };
  }

  var API = { lerZip: lerZip, lerCsv: lerCsv, processar: processar, selecionar: selecionar, chave: chave, rotuloEstacao: rotuloEstacao, localizador: localizador };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else raiz.MapasClimaticosInmet = API;
})(typeof window !== 'undefined' ? window : this);

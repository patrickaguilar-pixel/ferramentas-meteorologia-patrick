/* CÓPIA DE TESTE — Central de Avisos no painel de testes (22/12/2026). Não entregar à equipe.
 * Na oficial, a página (Avisos_visual.html do Apps Script) chama o Avisos.gs pela google.script.run e grava na planilha.
 * Aqui não há Apps Script: este arquivo simula as 4 funções (avisosListar, avisosSalvar, avisosAcao, avisosDoSite) com as
 * MESMAS regras do Avisos.gs de 2026.12.09 (status, duplicidade, ações, vigência encerrada), guardando os dados só neste
 * navegador (localStorage). Nada vai para a planilha nem para o site do SIMGE.
 */
(function () {
  'use strict';
  if (window.google && window.google.script && window.google.script.run) return;   // dentro do Apps Script: não faz nada
  var CHAVE = 'avisos-teste-v1', EMAIL = 'demonstracao@painel-de-testes';
  var mem = null;
  function ler() {
    if (mem) return mem;
    try { mem = JSON.parse(localStorage.getItem(CHAVE)) || null; } catch (e) { mem = null; }
    return (mem = mem && Array.isArray(mem.avisos) ? mem : { avisos: [], hist: [] });
  }
  function gravar() { try { localStorage.setItem(CHAVE, JSON.stringify(mem)); } catch (e) { } }
  var p2 = function (n, k) { return String(n).padStart(k || 2, '0'); };
  function agora() { var d = new Date(Date.now() - 3 * 36e5); return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()) + ' ' + p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes()) + ':' + p2(d.getUTCSeconds()); }
  function hoje() { return agora().slice(0, 10); }
  function fmt(d) { return d ? String(d).slice(0, 10).split('-').reverse().join('/') : '—'; }
  function limpo(v) { return String(v == null ? '' : v).trim(); }
  function log(id, evento, det, quem) { ler().hist.push({ at: agora(), id: id, email: quem || EMAIL, evento: evento, detalhe: det || '' }); }
  function obj(r) {
    var o = JSON.parse(JSON.stringify(r));
    o.region = [o.mesoregions.join(', '), o.areaDetail].filter(String).join(' | ');
    o.history = ler().hist.filter(function (h) { return h.id === r.id; }).slice(-400).map(function (h) { return { at: h.at, email: h.email, evento: h.evento, detalhe: h.detalhe }; });
    return o;
  }
  function expirar() {
    var h = hoje(), mudou = false;
    ler().avisos.forEach(function (r) {
      if (r.status === 'emitido' && r.end && r.end < h) { r.status = 'historico'; r.reason = 'Vigência encerrada'; r.updated = agora(); r.updatedBy = 'automático'; log(r.id, 'Vigência encerrada', '', 'automático'); mudou = true; }
    });
    if (mudou) gravar();
  }
  var F = {
    avisosListar: function () {
      expirar();
      var l = ler().avisos.map(obj).sort(function (a, b) { return a.id < b.id ? 1 : -1; });
      return { email: EMAIL, agora: agora(), hoje: hoje(), avisos: l };
    },
    avisosSalvar: function (d, ignorar) {
      d = d || {};
      var tipo = limpo(d.type), ini = limpo(d.start), fim = limpo(d.end);
      if (!tipo) throw new Error('Informe o tipo de produto.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(ini) || !/^\d{4}-\d{2}-\d{2}$/.test(fim)) throw new Error('Datas inválidas.');
      if (fim < ini) throw new Error('O fim deve ser igual ou posterior ao início.');
      var mesos = (d.mesoregions || []).map(limpo).filter(String), D = ler();
      var dups = D.avisos.filter(function (r) {
        if (r.id === d.id || r.status === 'historico' || r.type !== tipo) return false;
        if (!(r.start <= fim && r.end >= ini)) return false;
        if (!mesos.length || !r.mesoregions.length) return true;
        return r.mesoregions.some(function (m) { return mesos.indexOf(m) >= 0; });
      }).map(function (r) { return r.type + ' · ' + fmt(r.start) + ' a ' + fmt(r.end) + ' · ' + (r.mesoregions.join(', ') || 'área não especificada'); });
      if (dups.length && !ignorar) return { ok: false, duplicados: dups };
      var t = agora(), campos = { type: tipo, mesoregions: mesos, areaDetail: limpo(d.areaDetail), start: ini, end: fim, notes: limpo(d.notes),
        dest: limpo(d.dest), owner: limpo(d.owner) || EMAIL, review: limpo(d.review).replace('T', ' '), updated: t, updatedBy: EMAIL };
      var id = limpo(d.id);
      if (id) {
        var r = D.avisos.filter(function (x) { return x.id === id; })[0];
        if (!r) throw new Error('Aviso não encontrado (pode ter sido alterado por outra pessoa). Recarregue a página.');
        if (r.status !== 'avaliacao' && r.status !== 'elaboracao') throw new Error('Só avisos em avaliação ou elaboração podem ser editados.');
        var antes = 'Antes: ' + r.type + ' | ' + (r.mesoregions.join(', ') || '—') + ' | ' + fmt(r.start) + ' a ' + fmt(r.end) + ' | ' + r.notes;
        Object.keys(campos).forEach(function (k) { r[k] = campos[k]; });
        log(id, 'Avaliação atualizada', antes);
      } else {
        var n = new Date(Date.now() - 3 * 36e5);
        id = 'V' + t.slice(0, 10).replace(/-/g, '') + '-' + t.slice(11).replace(/:/g, '') + '-' + p2(n.getUTCMilliseconds(), 3);
        var novo = { id: id, status: 'avaliacao', sentAt: '', sentChannel: '', sender: '', reference: '', reason: '', created: t, createdBy: EMAIL };
        Object.keys(campos).forEach(function (k) { novo[k] = campos[k]; });
        D.avisos.push(novo);
        log(id, 'Avaliação registrada', dups.length ? 'Salvo apesar de possível duplicidade' : '');
      }
      gravar();
      return { ok: true, id: id };
    },
    avisosAcao: function (id, acao, extra) {
      extra = extra || {};
      var r = ler().avisos.filter(function (x) { return x.id === limpo(id); })[0];
      if (!r) throw new Error('Aviso não encontrado. Recarregue a página.');
      var evento, det = '';
      if (acao === 'elaborar') {
        if (r.status !== 'avaliacao') throw new Error('Este aviso já não está em avaliação (outra pessoa pode tê-lo alterado).');
        r.status = 'elaboracao'; evento = 'Em elaboração';
      } else if (acao === 'emitir') {
        if (r.status !== 'avaliacao' && r.status !== 'elaboracao') throw new Error('Este aviso já foi emitido ou encerrado.');
        if (!limpo(extra.sentAt)) throw new Error('Informe a data e o horário do envio.');
        r.status = 'emitido'; r.sentAt = limpo(extra.sentAt).replace('T', ' '); r.sentChannel = limpo(extra.sendChannel) || r.dest;
        r.sender = limpo(extra.sender) || EMAIL; r.reference = limpo(extra.reference);
        evento = 'Emissão confirmada manualmente'; det = r.sentChannel + (r.reference ? ' · ' + r.reference : '');
      } else if (acao === 'encerrar') {
        if (r.status === 'historico') throw new Error('Este aviso já está no histórico.');
        var motivo = limpo(extra.reason);
        if (!motivo) throw new Error('Informe o motivo.');
        evento = r.status === 'emitido' ? 'Encerrado / substituído' : 'Descartado'; det = motivo;
        r.status = 'historico'; r.reason = motivo;
      } else throw new Error('Ação desconhecida.');
      r.updated = agora(); r.updatedBy = EMAIL;
      log(r.id, evento, det); gravar();
      return { ok: true };
    },
    avisosDoSite: function () {
      return { versao: 'teste', lidoEm: agora(), itens: [], erro: 'Painel de testes: as publicações do site do SIMGE não são lidas aqui (na oficial, vêm da aba AvisosSite da planilha).' };
    }
  };
  // google.script.run simulado (withSuccessHandler/withFailureHandler encadeáveis, resposta assíncrona como no Apps Script)
  function corredor(ok, falha) {
    var o = {
      withSuccessHandler: function (f) { return corredor(f, falha); },
      withFailureHandler: function (f) { return corredor(ok, f); }
    };
    Object.keys(F).forEach(function (nome) {
      o[nome] = function () {
        var args = [].slice.call(arguments);
        setTimeout(function () {
          try { var r = F[nome].apply(null, args); if (ok) ok(r); }
          catch (e) { if (falha) falha(e); }
        }, 120);
      };
    });
    return o;
  }
  window.google = window.google || {};
  window.google.script = { run: corredor(null, null) };
  // faixa de teste (a página da Central não carrega a ponte, que é quem põe a faixa nas outras ferramentas)
  function faixa() {
    if (document.getElementById('avTesteFaixa')) return;
    var d = document.createElement('div'); d.id = 'avTesteFaixa';
    d.style.cssText = 'background:#fff3cd;color:#7a4b00;border-bottom:2px solid #e0a100;font:600 13px Arial,sans-serif;text-align:center;padding:6px 10px';
    d.textContent = '⚠ VERSÃO DE TESTES — não é a plataforma oficial. Os avisos ficam só neste navegador; nada vai para a planilha nem para o site.';
    document.body.insertBefore(d, document.body.firstChild);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', faixa); else faixa();
})();

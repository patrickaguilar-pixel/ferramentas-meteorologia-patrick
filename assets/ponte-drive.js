/*
 * Ponte para o Drive — v6 (2026.10.28): botão "OPÇÕES DE SALVAMENTO" — salva no PC e no Drive ao mesmo tempo.
 * Usada por Previsão diária, Tempo Severo, Chuva e Tendência, Alertas e Reservatórios.
 *
 * Os botões de exportar das ferramentas saem do layout (ficam escondidos, só para a ponte acioná-los).
 * Em todas as ferramentas aparece o mesmo botão amarelo, no canto superior direito do cabeçalho:
 * "OPÇÕES DE SALVAMENTO". Ele abre um painel com a prévia do mapa da aba aberta e os materiais dessa aba
 * (mapa PNG, PDF, SVG, KML, CSV, TXT…). Cada material tem um botão "Salvar no PC e no Drive":
 * um clique gera o arquivo, baixa no PC e salva no Drive. O resultado aparece em cores:
 *   verde    = salvo no PC e no Drive (com link para o arquivo no Drive);
 *   laranja  = salvo só em um dos dois (diz qual faltou e por quê; "Tentar o Drive de novo");
 *   vermelho = não foi salvo.
 * O que a ferramenta já salva sozinha no Drive (KML na emissão do alerta, relatório final do plantão)
 * também baixa no PC e mostra o resultado em cores, num aviso no canto da tela.
 *
 * Como chega aqui:
 *   - automático: a ferramenta cria um link de download e chama .click(); a ponte intercepta e salva
 *     (um link com data-local="1" nunca é interceptado: download direto, uso interno da ponte);
 *   - direto: window.SalvarMaterial.abrir({nome, blob, ...}) — usado pelos Alertas e pela Previsão por cidade.
 *     Opções: driveFeito {url, nome, texto} (já salvo no Drive pela própria ferramenta);
 *     drivePromessa (Promise que resolve {url, nome} ou rejeita — salvamento no Drive já em andamento);
 *     salvarDrive (função própria que recebe (blob, base64) e devolve Promise {url, nome}); semPc (não baixar no PC).
 *
 * Drive: usa a MESMA função do Apps Script de antes, google.script.run.salvarArquivo(ferramenta, nome, tipo, base64).
 * Os arquivos do Apps Script (Codigo.gs, SalvarArquivo.gs) não mudam.
 * Fora do Apps Script (painel de testes / GitHub Pages) o arquivo é salvo no PC e o aviso fica laranja:
 * "esta plataforma de teste não está ligada ao Drive". NA PLATAFORMA OFICIAL ELE SALVA NO DRIVE.
 *
 * Depende de window.FERRAMENTA ('previsao', 'tempo-severo', 'chuva', 'alertas', 'reservatorios').
 */
(function () {
  if (window.SalvarMaterial) return;
  var VER = (function () { var c = document.currentScript; var m = c && /[?&]v=([^&]+)/.exec(c.src || ''); return m ? m[1] : 'tu3'; })();
  var temAppsScript = function () { return !!(window.google && google.script && google.script.run); };
  var FERRAMENTA = function () { return window.FERRAMENTA || ''; };

  /* ---------------- estilo (identidade das ferramentas) ---------------- */
  var estilo = document.createElement('style');
  estilo.textContent = [
    '#smFundo{position:fixed;inset:0;z-index:99990;background:rgba(9,43,106,.38);display:none;align-items:center;justify-content:center;padding:16px}',
    '#smFundo.on{display:flex}',
    '#smJanela{width:min(620px,100%);max-height:calc(100vh - 32px);overflow:auto;background:#fff;color:#092b6a;border-radius:14px;box-shadow:0 18px 50px rgba(9,43,106,.35);font:15px/1.45 "Barlow",Arial,"Liberation Sans",sans-serif}',
    '#smJanela .cab{display:flex;align-items:center;gap:12px;padding:16px 18px 12px;border-bottom:1px solid #e1ebf4;position:relative;overflow:hidden}',
    '#smJanela .cab h2{margin:0;font:700 19px/1.2 "Barlow",Arial,sans-serif;color:#092b6a;flex:1}',
    '#smJanela .cab svg.rs{position:absolute;right:0;top:0;height:100%;width:120px;pointer-events:none}',
    '#smJanela .cab h2{margin-right:110px}',
    '#smJanela .nome{display:flex;align-items:center;gap:10px;font-weight:700;font-size:16px;word-break:break-all}',
    '#smJanela .tipo{flex:none;font:700 11.5px/1 "Barlow Semi Condensed","Barlow",Arial,sans-serif;letter-spacing:.05em;color:#fff;background:#092b6a;border-radius:5px;padding:4px 6px}',
    '#smJanela .bts{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}',
    '#smJanela .bt{display:inline-flex;align-items:center;gap:8px;border:1px solid #c9dbee;background:#fff;color:#092b6a;border-radius:9px;padding:9px 14px;font:700 15px "Barlow",Arial,sans-serif;cursor:pointer;min-height:40px}',
    '#smJanela .bt:hover{border-color:#006cbf}',
    '#smJanela .bt.pri{background:#006cbf;border-color:#006cbf;color:#fff}',
    '#smJanela .bt.pri:hover{background:#00559a}',
    '#smJanela .bt[disabled]{opacity:.55;cursor:default}',
    '#smJanela .bt svg{width:17px;height:17px;flex:none}',
    '#smJanela .rod{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:12px 18px 16px;border-top:1px solid #e1ebf4;background:#f6fafd;border-radius:0 0 14px 14px}',
    '#smJanela .sec{padding:12px 18px 4px}',
    '#smJanela .sec h3{margin:0 0 8px;font:700 13px/1.2 "Barlow Semi Condensed","Barlow",Arial,sans-serif;letter-spacing:.07em;text-transform:uppercase;color:#3d5a8a}',
    '#smJanela .mats{display:grid;gap:10px}',
    '#smJanela .mat{border:1px solid #c9dbee;border-radius:12px;background:#fff;padding:10px 12px}',
    '#smJanela .mat.info{background:#f3f8fd;border-style:dashed}',
    '#smJanela .mat.info .tipo{background:#5f7393}',
    '#smJanela .mat .ir{padding:8px 14px;border-color:#006cbf;color:#006cbf;background:#fff;font-weight:700}',
    '.sm-destaque{outline:4px solid #ffb703!important;outline-offset:3px;animation:smPisca2 .7s ease-in-out 4}',
    '@keyframes smPisca2{50%{outline-color:#092b6a}}',
    '#smJanela .mat.off{background:#f6f8fb;border-style:dashed;color:#7d8fab}',
    '#smJanela .mat.off .tipo{background:#9fb2c8}',
    '#smJanela .mat .lin{display:flex;align-items:center;gap:10px;flex-wrap:wrap}',
    '#smJanela .mat .tx{flex:1;min-width:150px;font:600 15px/1.3 "Barlow",Arial,sans-serif}',
    '#smJanela .mat small{display:block;font-weight:400;font-size:13px;color:#5f7393}',
    '#smJanela .mat .salvar{padding:8px 14px;gap:6px}',
    '#smJanela .mat .salvar svg+svg{margin-left:-2px}',
    '#smJanela .res,#smAviso.ok,#smAviso.parcial,#smAviso.erro,#smAviso.and{font:500 14px/1.4 "Barlow",Arial,sans-serif}',
    '#smJanela .res{margin-top:10px;border-radius:9px;padding:9px 12px;border:1px solid}',
    '#smJanela .destino{display:block;margin-top:5px;padding:4px 8px;border-radius:7px;background:#eef8f1;border:1px solid #bfe3cb;font:500 12.5px/1.4 "Barlow",Arial,sans-serif;color:#0b5f2a}',
    '#smJanela .destino svg{vertical-align:-3px;margin-right:4px;color:#0b5f2a}#smJanela .destino a{color:#0b5f2a;font-weight:700;text-decoration:underline}',
    '#smJanela .espera{display:flex;gap:10px;align-items:flex-start;margin:0 0 12px;padding:12px 14px;border-radius:10px;background:#fff4d6;border:2px solid #e0a100;color:#5b3d00;font:500 14.5px/1.4 "Barlow",Arial,sans-serif}',
    '#smJanela .espera[hidden]{display:none}#smJanela .espera.pisca{animation:smPisca .5s ease 2}',
    '@keyframes smPisca{50%{background:#ffd76a;transform:scale(1.015)}}',
    '.gira{display:inline-block;flex:none;width:14px;height:14px;margin:2px 6px -2px 0;border:2.5px solid currentColor;border-right-color:transparent;border-radius:50%;animation:smGira .8s linear infinite}',
    '@keyframes smGira{to{transform:rotate(360deg)}}',
    '#smJanela .fechar:disabled{opacity:.7;cursor:wait}',
    '.res.ok,#smJanela .resumo.ok,#smAviso.ok{background:#e7f6ec!important;border-color:#2e8b57!important;color:#14532d!important}',
    '.res.parcial,#smJanela .resumo.parcial,#smAviso.parcial{background:#fff3e0!important;border-color:#e07b00!important;color:#7a3e00!important}',
    '.res.erro,#smJanela .resumo.erro,#smAviso.erro{background:#fdecec!important;border-color:#c62828!important;color:#7f1d1d!important}',
    '.res.and,#smJanela .resumo.and,#smAviso.and{background:#eaf3fb!important;border-color:#7fb3e0!important;color:#0b3a75!important}',
    '#smJanela .res a,#smAviso a{color:inherit;font-weight:700;text-decoration:underline}',
    '#smJanela .mini,#smAviso .mini{margin-left:6px;border:1px solid currentColor;background:#fff;color:inherit;border-radius:7px;padding:3px 9px;font:700 13px "Barlow",Arial,sans-serif;cursor:pointer}',
    '#smJanela .res ul.fora{margin:6px 0 8px;padding-left:20px}',
    '#smJanela .res ul.fora li{margin:2px 0}',
    '#smJanela .resumo{font-size:14px;color:#3d5a8a;flex:1;min-width:220px;border:1px solid transparent;border-radius:9px;padding:7px 10px}',
    '#smAviso{border:1px solid transparent}',
    '#smAviso .porque,#smJanela .porque{margin:6px 0 4px;padding:7px 9px;border-radius:8px;background:rgba(255,255,255,.65);font-weight:500;line-height:1.4}',
    '#smAviso code,#smDiag code,#smJanela code{font:600 12.5px Consolas,monospace;background:#eef3f9;border-radius:4px;padding:0 3px}',
    '.subst{display:block;margin-top:4px;font-size:13.5px;opacity:.9}',
    '#smDiag{position:relative;z-index:9990;margin:0;padding:9px 44px 9px 14px;font:500 14.5px/1.45 "Barlow",Arial,"Liberation Sans",sans-serif;color:#5c1a00;background:#fff1e6;border-bottom:2px solid #e8590c}',
    '#smDiag.vermelho{color:#5c0011;background:#ffe9ec;border-bottom-color:#c92a2a}',
    '#smDiag b.t{font-weight:700}',
    '#smDiag .acoes{display:inline-flex;gap:8px;margin-left:8px;flex-wrap:wrap}',
    '#smDiag button.mini{border:1px solid currentColor;background:#fff;color:inherit;border-radius:7px;padding:2px 10px;font:700 13px "Barlow",Arial,sans-serif;cursor:pointer}',
    '#smDiag .x{position:absolute;right:10px;top:7px;border:0;background:none;color:inherit;font-size:20px;line-height:1;cursor:pointer}',
    '#smDiag .mais{margin-top:6px}',
    '#smAviso .x{float:right;margin-left:10px;border:0;background:none;color:inherit;font-size:18px;line-height:1;cursor:pointer}',
    '#smJanela .vazio{margin:0;color:#5f7393;font-size:14px}',
    '#smJanela .sec h3 .aqui{text-transform:none;letter-spacing:0;font-weight:600;color:#7d8fab}',
    '#smJanela .prev{display:grid;gap:10px;margin:0 0 10px}',
    '#smJanela .prev.duas{grid-template-columns:1fr 1fr}',
    '#smJanela .prev[hidden]{display:none}',
    '#smJanela .prev figure{margin:0;border:1px solid #d3e4f2;border-radius:10px;background:#f6fafd;padding:8px;overflow:hidden}',
    '#smJanela .prev svg,#smJanela .prev img{display:block;width:100%;height:auto;max-height:260px;object-fit:contain;background:#fff;pointer-events:none}',
    '#smJanela .prev figcaption{font:600 12.5px "Barlow",Arial,sans-serif;color:#5f7393;margin-top:6px}',
    '#smPreviaTela .prev{display:grid;gap:12px}#smPreviaTela .prev[hidden]{display:none}',
    '#smPreviaTela .prev figure{margin:0;border:1px solid #d3e4f2;border-radius:10px;background:#f6fafd;padding:8px}',
    '#smPreviaTela .prev svg,#smPreviaTela .prev img{display:block;width:100%;height:auto;max-height:80vh;object-fit:contain;background:#fff;pointer-events:none}',
    '#smPreviaTela .prev figcaption{font:600 13px "Barlow",Arial,sans-serif;color:#5f7393;margin-top:6px}',
    '#smBotao{position:fixed;right:22px;bottom:22px;z-index:99980;display:inline-flex;align-items:center;gap:12px;border:3px solid #fff;border-radius:16px;background:#ffb703;color:#092b6a;padding:12px 20px 12px 14px;font:800 16px/1.1 "Barlow",Arial,"Liberation Sans",sans-serif;letter-spacing:.04em;cursor:pointer;text-align:left;box-shadow:0 0 0 2px #092b6a,0 10px 28px rgba(0,0,0,.35);transition:transform .15s,box-shadow .15s}',
    '#smBotao:hover{transform:translateY(-2px);background:#ffc93c;box-shadow:0 0 0 2px #092b6a,0 14px 34px rgba(0,0,0,.4)}',
    '#smBotao:focus-visible{outline:3px solid #006cbf;outline-offset:3px}',
    '#smBotao .ico{flex:none;width:40px;height:40px;border-radius:11px;background:#092b6a;color:#fff;display:grid;place-items:center}',
    '#smBotao .ico svg{width:23px;height:23px}',
    '#smBotao .tx small{display:block;font:600 12.5px/1.2 "Barlow",Arial,sans-serif;letter-spacing:0;margin-top:3px;color:#3d3000}',
    '#smBotao .n{position:absolute;top:-10px;right:-10px;min-width:24px;height:24px;border-radius:12px;background:#d62828;color:#fff;border:2px solid #fff;font:800 12.5px/1 Arial,sans-serif;display:grid;place-items:center;padding:0 6px;letter-spacing:0}',
    '#smBotao .n[hidden]{display:none}',
    '#smBotao.pend{animation:smPulso 1.8s ease-in-out infinite}',
    '@keyframes smPulso{0%,100%{box-shadow:0 0 0 2px #092b6a,0 10px 28px rgba(0,0,0,.35)}50%{box-shadow:0 0 0 2px #092b6a,0 0 0 10px rgba(255,183,3,.35),0 10px 28px rgba(0,0,0,.35)}}',
    '#smDica{position:fixed;right:22px;bottom:104px;z-index:99981;max-width:300px;background:#092b6a;color:#fff;border-radius:12px;padding:12px 38px 12px 14px;font:500 14.5px/1.4 "Barlow",Arial,sans-serif;box-shadow:0 10px 28px rgba(0,0,0,.3)}',
    '#smDica::after{content:"";position:absolute;right:44px;bottom:-8px;border:8px solid transparent;border-bottom:0;border-top-color:#092b6a}',
    '#smDica b{color:#ffb703}',
    '#smDica button{position:absolute;right:6px;top:6px;border:0;background:transparent;color:#fff;font-size:18px;cursor:pointer;width:26px;height:26px;border-radius:6px}',
    '@media (prefers-reduced-motion:reduce){#smBotao.pend{animation:none}#smBotao{transition:none}}',
    /* no canto superior direito do cabeçalho, sobre a faixa decorativa: não cobre mapa, legenda nem botões */
    '#smBotao.topo{position:absolute;right:12px;top:50%;bottom:auto;transform:translateY(-50%);z-index:3;gap:8px;padding:5px 12px 5px 5px;border-width:2px;border-radius:12px;font-size:13px;line-height:1.1;letter-spacing:.05em;box-shadow:0 0 0 1px #092b6a,0 4px 12px rgba(9,43,106,.3)}',
    '#smBotao.topo:hover{transform:translateY(-50%) scale(1.03);box-shadow:0 0 0 1px #092b6a,0 6px 16px rgba(9,43,106,.35)}',
    '#smBotao.topo .ico{width:32px;height:32px;border-radius:8px}',
    '#smBotao.topo .ico svg{width:19px;height:19px}',
    '#smBotao.topo .tx small{display:none}',
    '#smBotao.topo .n{top:-9px;right:-9px}',
    '#smBotao.topo.pend{animation:smPulso2 1.8s ease-in-out infinite}',
    '@keyframes smPulso2{0%,100%{box-shadow:0 0 0 1px #092b6a,0 4px 12px rgba(9,43,106,.3)}50%{box-shadow:0 0 0 1px #092b6a,0 0 0 8px rgba(255,183,3,.45)}}',
    'body.smTopo .bar .actions{margin-right:196px!important}',
    'body.smTopo header .top{padding-right:190px}',   /* Reservatórios: espaço para o botão (o Planner entra no fim de .top) */
    '#smJanela .cab .mapa{display:block;font:600 14px/1.3 "Barlow",Arial,sans-serif;color:#3d5a8a;margin-top:3px}',
    '#smDica.topo{position:absolute;bottom:auto}',
    '#smDica.topo::after{bottom:auto;top:-8px;border-top:0;border-bottom:8px solid #092b6a;border-left-color:transparent;border-right-color:transparent}',
    '#smAviso.topo{bottom:auto;top:76px}',
    '#smAviso{position:fixed;right:22px;bottom:104px;z-index:99981;max-width:440px;background:#092b6a;color:#fff;border-radius:10px;padding:10px 14px;font:500 14px/1.4 "Barlow",Arial,sans-serif;box-shadow:0 8px 24px rgba(9,43,106,.3);display:none}',
    '#smAviso.on{display:block}',
    '.sm-oculto{display:none!important}',
    'body.smFlutua{padding-bottom:100px}',
    '@media print{#smBotao,#smAviso,#smDica,#smTeste{display:none!important}}',
    '#smTeste{position:relative;z-index:6;background:#fff3e0;color:#7a3e00;border-bottom:2px solid #e07b00;padding:6px 14px 6px 30px;font:500 13.5px/1.35 "Barlow",Arial,sans-serif;text-align:center}',
    '#smTeste::before{content:"";position:absolute;left:0;top:0;bottom:0;width:16px;background:repeating-linear-gradient(135deg,#ffb703 0 8px,#092b6a 8px 16px)}',
    '#smTeste b{color:#b71c1c;letter-spacing:.03em}',
    '#smTestePop{position:fixed;inset:0;z-index:99999;background:rgba(80,0,0,.35);display:flex;align-items:center;justify-content:center;padding:16px}',
    '#smTestePop .cx{width:min(440px,100%);background:#fff;border-radius:14px;border-top:10px solid #c62828;box-shadow:0 18px 50px rgba(0,0,0,.4);padding:20px 22px 18px;text-align:center;font:400 15px/1.45 "Barlow",Arial,sans-serif;color:#1f2937}',
    '#smTestePop .ic{width:58px;height:58px;margin:0 auto 6px;border-radius:50%;background:#c62828;color:#fff;display:grid;place-items:center;font:700 30px/1 Arial,sans-serif}',
    '#smTestePop h3{margin:0 0 8px;font:800 22px/1.2 "Barlow",Arial,sans-serif;color:#b71c1c;text-transform:uppercase;letter-spacing:.03em}',
    '#smTestePop p{margin:0 0 8px}',
    '#smTestePop button{margin-top:6px;border:0;border-radius:9px;background:#c62828;color:#fff;font:700 15px "Barlow",Arial,sans-serif;padding:10px 26px;cursor:pointer}',
    '#smTestePop button:hover{background:#a51d1d}',
    '@keyframes smGira{to{transform:rotate(360deg)}}',
    '@media (prefers-reduced-motion:reduce){#smJanela .st .and .ic{animation:none}}'
  ].join('');
  (document.head || document.documentElement).appendChild(estilo);

  var IC_DRIVE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 18a4 4 0 0 1-.6-7.96A6 6 0 0 1 18 9a4.5 4.5 0 0 1 0 9Z"/><path d="M12 16v-5M9.5 13.5 12 11l2.5 2.5"/></svg>';
  var IC_PC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/><path d="M12 7v5M9.5 9.5 12 12l2.5-2.5"/></svg>';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function urlOk(u) { return /^https:\/\//.test(u || '') ? u : ''; }

  /* ---------------- PC ---------------- */
  var clickOriginal = HTMLAnchorElement.prototype.click;
  function baixarNoPc(nome, blob) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nome;
    a.setAttribute('data-local', '1');
    document.body.appendChild(a);
    clickOriginal.call(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }
  window.ponteBaixarNoPc = baixarNoPc;

  /* ---------------- Drive ---------------- */
  function paraBase64(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result).split(',')[1] || ''); };
      r.onerror = function () { reject(new Error('falha ao ler o arquivo')); };
      r.readAsDataURL(blob);
    });
  }
  // 03/12/2026: toda chamada ao Apps Script tem tempo-limite. Sem ele, quando o navegador bloqueia o login do Google
  // (cookies de terceiros, prevenção de rastreamento, várias contas), a mensagem ficava em "Salvando…" para sempre.
  // Se a resposta chegar depois do tempo-limite, avisaTarde() é chamada com o resultado (o arquivo pode ter sido salvo).
  function chamarServidor(fn, args, ms, avisaTarde) {
    return new Promise(function (ok, erro) {
      var acabou = false, t = setTimeout(function () {
        acabou = true; erro({ tempo: true, message: 'o Drive não respondeu em ' + Math.round(ms / 1000) + ' s' });
      }, ms);
      try {
        var r = google.script.run.withSuccessHandler(function (v) { if (acabou) { if (avisaTarde) avisaTarde(null, v); return; } acabou = true; clearTimeout(t); ok(v); })
          .withFailureHandler(function (e) { if (acabou) { if (avisaTarde) avisaTarde(e); return; } acabou = true; clearTimeout(t); erro(e); });
        if (typeof r[fn] !== 'function') { acabou = true; clearTimeout(t); return erro({ semFuncao: true, message: 'função ' + fn + ' não existe no Apps Script' }); }
        r[fn].apply(r, args);
      } catch (e) { acabou = true; clearTimeout(t); erro(e); }
    });
  }
  function salvarArquivoNoDrive(nome, blob, avisaTarde) {
    return paraBase64(blob).then(function (b64) {
      // 2 min + 1 min por 5 MB de arquivo (PDF do boletim, relatório)
      var ms = 120000 + Math.ceil(b64.length / 6.7e6) * 60000;
      return chamarServidor('salvarArquivo', [FERRAMENTA(), nome, blob.type || 'application/octet-stream', b64], ms, avisaTarde)
        .then(function (r) { return { url: r && r.url, nome: (r && r.nome) || nome, substituidos: (r && r.substituidos) || [] }; });
    });
  }

  /* ---------------- pasta certa de cada arquivo (12/11/2026) ----------------
     Mesmos IDs do CONFIG.PASTAS (Codigo.gs). Ficam aqui também para o aviso funcionar mesmo quando o Drive não responde. */
  var PASTAS = {
    'alertas': ['1BCQl4LocJdCxAQPZ2RSWzOb3fD7KoClx', 'Alertas'],
    'tempo-severo': ['1YA3NL4mRDx_CyzE6w8vB3PPfe5bbIc2Y', 'Tempo severo'],
    'chuva': ['1SXuqt0iTd50PN93Sa8WvwWAB2ZZDAmET', 'Chuva e tendência'],
    'previsao': ['1-iy3WTP0sDHzfxVGBUW7bhr6zKq6sZsF', 'Mapa de ícones (PNG)'],
    'previsao-boletim': ['1klZYBB8J24mzEBvkTpi0qpS4Io3GQPxV', 'Boletim diário', 'Entregas › 4.1 Boletim diario (pdf)'],
    'previsao-cidades': ['19YtqMK1eNVfcpwH7Zq4-mX8tfO7lr47H', 'Previsão cidades'],
    'reservatorios': ['1YZ_J-QTzj7S8G_qnRtg2Zs-b31J2itmq', 'Reservatórios'],
    'curto-prazo': ['1SXuqt0iTd50PN93Sa8WvwWAB2ZZDAmET', 'Chuva e tendência'],
    'umidade-minima': ['17xJwN-EQ_GEN7I_toiA9VFjSJrqwkzUC', 'Umidade Mínima'],   // 22/12/2026: pasta própria (CONFIG.PASTAS.umidadeMinima)
    'altas-temperaturas': ['17xJwN-EQ_GEN7I_toiA9VFjSJrqwkzUC', 'Umidade Mínima'],   // 22/12/2026: até existir pasta própria, a mesma da Umidade Mínima (pastaPara_)
    'mapas-climaticos': ['1OICpHFEYm4uL1OQkQ_8F20jPzy2X1Wa2', 'Mapas Climáticos'],   // 22/12/2026: pasta própria (CONFIG.PASTAS.mapasClimaticos)
    'monitor-climatico': ['1SXuqt0iTd50PN93Sa8WvwWAB2ZZDAmET', 'Chuva e tendência']   // 23/11/2026: ferramenta em avaliação (painel de testes)
  };
  function pastaDoArquivo(nome) {   // mesma regra do destinoPrevisao_ (SalvarArquivo.gs)
    var f = FERRAMENTA();
    if (f === 'previsao') {
      if (/previsoes_e_avisos|boletim/i.test(nome) || /\.docx$/i.test(nome)) f = 'previsao-boletim';
      else if (/previsao_cidades|cidade/i.test(nome)) f = 'previsao-cidades';
    }
    return pastaInfo(f);
  }
  function pastaInfo(f) { var p = PASTAS[f]; return p ? { url: 'https://drive.google.com/drive/folders/' + p[0], nome: p[1], caminho: p[2] || p[1] } : null; }
  // 10/12/2026: pasta de destino de cada material (aparece no painel ANTES de salvar)
  function pastaDoMaterial(m) {
    var f = FERRAMENTA();
    if (f === 'previsao') f = /^btnBul/.test(m.id || '') ? 'previsao-boletim' : /^btnCid/.test(m.id || '') ? 'previsao-cidades' : 'previsao';
    return pastaInfo(f);
  }
  function linhaPasta(p) {
    return p ? '<span class="destino">' + IC_PASTA + 'Vai para o Drive, <b>automaticamente</b>, na pasta <a href="' + esc(p.url) + '" target="_blank" rel="noopener">' + esc(p.caminho) + '</a></span>' : '';
  }
  // 10/12/2026: enquanto algum arquivo está indo para o Drive, o painel não fecha e a página avisa antes de sair
  function enviando() { return Object.keys(RES).some(function (k) { return RES[k] && RES[k].estado === 'and' && RES[k].drive; }); }
  window.addEventListener('beforeunload', function (e) { if (enviando()) { e.preventDefault(); e.returnValue = 'Ainda enviando arquivo para o Drive.'; return e.returnValue; } });
  function subirManual(nome) {
    var p = pastaDoArquivo(nome);
    return ' <b>Suba este arquivo manualmente no Drive</b>' + (p ? ', na pasta <a href="' + esc(p.url) + '" target="_blank" rel="noopener">' + esc(p.nome) + '</a>' : '') +
      ' (o arquivo está na pasta Downloads do seu PC).';
  }

  /* ---------------- 03/12/2026: navegador e erros do Drive explicados ----------------
     O código das ferramentas é o mesmo em Chrome, Edge, Firefox e Safari. O que muda de um navegador para outro é se ele
     deixa a página do Apps Script usar o login do Google (cookies de terceiros / prevenção de rastreamento) e se há
     mais de uma conta Google aberta. Aqui o erro devolvido pelo Apps Script vira uma explicação com o que fazer. */
  var NAV = (function () {
    var u = navigator.userAgent || '';
    if (/Trident\/|MSIE /.test(u)) return 'ie';
    if (/Edg\//.test(u)) return 'edge';
    if (/OPR\//.test(u)) return 'opera';
    if (/Firefox\//.test(u)) return 'firefox';
    if (/Chrome\//.test(u)) return 'chrome';
    if (/Safari\//.test(u)) return 'safari';
    return 'outro';
  })();
  var NOME_NAV = { ie: 'Internet Explorer', edge: 'Microsoft Edge', opera: 'Opera', firefox: 'Firefox', chrome: 'Google Chrome', safari: 'Safari', outro: 'este navegador' };
  function navegadorSemSuporte() {
    try {
      return NAV === 'ie' || !window.Promise || !window.fetch || !window.Blob || !window.URL || !URL.createObjectURL ||
        !window.HTMLCanvasElement || !HTMLCanvasElement.prototype.toBlob || typeof window.Symbol !== 'function' || !window.TextDecoder;
    } catch (e) { return true; }
  }
  // passo a passo para liberar o login do Google, por navegador
  function comoLiberarCookies() {
    var g = '<code>[*.]google.com</code> e <code>[*.]googleusercontent.com</code>';
    switch (NAV) {
      case 'edge': return '<b>No Edge:</b> Configurações › <b>Cookies e permissões de site</b> › Gerenciar e excluir cookies › em <b>Permitir</b>, adicione ' + g +
        '. Em Configurações › Privacidade › <b>Prevenção de rastreamento</b>, use <b>Balanceada</b> (não “Estrita”). Feche o Edge e abra a ferramenta de novo.';
      case 'chrome': return '<b>No Chrome:</b> Configurações › Privacidade e segurança › <b>Cookies de terceiros</b> › em “Sites que podem usar cookies de terceiros”, adicione ' + g + '. Recarregue a página.';
      case 'firefox': return '<b>No Firefox:</b> clique no escudo à esquerda do endereço e <b>desative a Proteção aprimorada contra rastreamento</b> para este site, ou em Configurações › Privacidade use <b>Padrão</b> (não “Rigoroso”). Recarregue a página.';
      case 'safari': return '<b>No Safari:</b> Ajustes › Privacidade › desmarque <b>Impedir rastreamento entre sites</b> (ou use o Chrome/Edge para salvar no Drive). Recarregue a página.';
      default: return 'Permita cookies para ' + g + ' nas configurações do navegador e recarregue a página.';
    }
  }
  var DICA_CONTAS = 'Se houver <b>mais de uma conta Google aberta</b> neste navegador (por exemplo, a pessoal e a do IGAM), o Apps Script pode usar a conta errada: ' +
    'abra a ferramenta numa <b>janela anônima/InPrivate</b> entrando só com a conta institucional, ou saia das outras contas.';
  // e = erro do google.script.run (ou {tempo:true}); devolve {tipo, html, repetir}
  function explicarErro(e, nome) {
    var m = String((e && e.message) || e || ''), p = pastaDoArquivo(nome || '');
    var pasta = p ? '<a href="' + esc(p.url) + '" target="_blank" rel="noopener">' + esc(p.nome) + '</a>' : 'de destino';
    if (e && e.semFuncao) return { tipo: 'versao', html: 'O Apps Script em uso não tem a função de salvar. Avise a equipe que mantém a ferramenta (implantação desatualizada).' };
    if (/reading from storage|PERMISSION_DENIED/i.test(m))
      return { tipo: 'contas', html: 'O Google recusou o pedido porque há <b>mais de uma conta Google</b> aberta neste navegador e ele usou a conta errada. ' +
        'Abra a ferramenta numa <b>janela anônima/InPrivate</b> entrando só com a conta institucional, ou saia das outras contas Google e recarregue a página.' };
    if (/Access denied|No item with the given ID|do not have permission|Acesso negado|n[ãa]o tem permiss|Nenhum item com o ID|insufficient permissions|Permission denied/i.test(m))
      return { tipo: 'pasta', html: 'Sua conta <b>não tem permissão de edição na pasta ' + pasta + '</b> do Drive. Peça a quem administra a pasta para compartilhá-la com você como <b>Editor</b> (ou com o grupo da equipe).' };
    if (/Authori[sz]ation is required|autoriza|identificar seu usu[áa]rio|login|sign in|ScriptError/i.test(m))
      return { tipo: 'autorizacao', html: 'O Google não reconheceu o seu login nesta página. Abra o link da ferramenta de novo, <b>aceite a autorização</b> se o Google pedir e recarregue (Ctrl+Shift+R). ' + DICA_CONTAS };
    if (/too many times|quota|limite|Service invoked|Rate Limit/i.test(m))
      return { tipo: 'limite', html: 'O Google limitou os pedidos por alguns minutos. Espere 1 ou 2 minutos e clique em “Tentar o Drive de novo”.', repetir: true };
    if (e && e.tempo)
      return { tipo: 'tempo', html: 'O Drive <b>não respondeu</b>. Isso costuma acontecer quando o navegador bloqueia o login do Google dentro da ferramenta. ' + comoLiberarCookies() + ' ' + DICA_CONTAS };
    if (/NetworkError|HTTP 0|Failed to fetch|connection|conex|server error|try again|unavailable|indispon|timeout/i.test(m))
      return { tipo: 'conexao', html: 'A conexão com o Drive falhou. Se acontecer de novo, o navegador pode estar bloqueando o login do Google: ' + comoLiberarCookies(), repetir: true };
    return { tipo: 'outro', html: esc(m || 'erro desconhecido') + '. Se continuar, teste no Google Chrome com só a conta institucional.' };
  }

  /* ---------------- materiais de cada ferramenta (botão original que gera o arquivo) ---------------- */
  // id: botão da ferramenta (fica escondido). O painel mostra só os materiais da aba/página aberta:
  // o botão original precisa estar na parte visível da tela (ou, com vista, essa área precisa estar visível).
  // requer: outro botão que precisa estar ativo; precisa: o que fazer antes, quando ainda não dá para gerar.
  var MATERIAIS = {
    'previsao': [
      { id: 'btnPng', nome: 'Mapa do dia', tipo: 'PNG', desc: 'Imagem 300 dpi (3508 × 2480 px)', onde: 'Mapa do dia', aba: '#tabMap' },
      { id: 'btnPdf', nome: 'Mapa do dia', tipo: 'PDF', desc: 'A4 paisagem', onde: 'Mapa do dia', aba: '#tabMap' },
      { id: 'btnSvg', nome: 'Mapa do dia', tipo: 'SVG', desc: 'Vetorial, para edição', onde: 'Mapa do dia', aba: '#tabMap' },
      { id: 'btnBulPdf', nome: 'Boletim diário', tipo: 'PDF', desc: 'Boletim completo (pasta Boletim diário)', onde: 'Boletim em PDF', aba: '#tabBul' },
      { id: 'btnBulDocx', nome: 'Boletim diário', tipo: 'DOCX', desc: 'Boletim completo em Word (pasta Boletim diário)', onde: 'Boletim em PDF', aba: '#tabBul' },
      { id: 'btnCidPdf', nome: 'Previsão por cidade', tipo: 'PDF', desc: 'Uma página por cidade (pasta Previsão cidades)', onde: 'Previsão por cidade', aba: '#tabCid' }
    ],
    'tempo-severo': [
      { id: 'pngBtn', nome: 'Mapa de tempo severo', tipo: 'PNG', desc: 'Imagem 300 dpi' },
      { id: 'kmlBtn', nome: 'Polígonos', tipo: 'KML', desc: 'Para o Google Earth / QGIS' }
    ],
    'chuva': [
      { id: 'pngBtn', nome: 'Mapa de chuva e tendência', tipo: 'PNG', desc: 'Imagem 300 dpi' },
      { id: 'kmlBtn', nome: 'Áreas de chuva e tendência', tipo: 'KML', desc: 'Para o Google Earth / QGIS (as áreas da aba aberta)' }   // 29/12/2026
    ],
    'alertas': [
      // o KML do alerta e o relatório final são salvos pelos próprios botões do Alertas: aqui só o aviso de onde fazer
      { info: true, alvo: '#create', tipo: 'KML', nome: 'KML do alerta', vista: '#viewMapa',
        desc: 'É salvo ao emitir o alerta (Drive e PC). Use Criar alerta › Emitir alerta.', botao: 'Ir para Criar alerta' },
      { id: 'downloadTxt', nome: 'Alertas do dia', tipo: 'TXT', desc: 'Registro do plantão', vista: '#viewMapa' },
      { id: 'baixarRel', nome: 'Prévia do relatório do plantão', tipo: 'PDF', desc: 'Não encerra o plantão', onde: 'Plantão e relatório', aba: '#abaPlantao' },
      { info: true, alvo: '#salvarPlantao', tipo: 'PDF', nome: 'Relatório final do plantão', vista: '#viewPlantao',
        desc: 'É salvo ao encerrar o plantão (Drive, PC e e-mail). Use Salvar passagem e gerar relatório.', botao: 'Ir para o botão' }
    ],
    // ferramentas novas (09/11/2026)
    'curto-prazo': [
      { id: 'cpPngA', nome: 'Mapa de chuva', tipo: 'PNG', desc: 'Modelo e período da tela (no Comparar: mapa 1)', precisa: 'Clique em “Carregar dados”' },
      { id: 'cpPngB', nome: 'Mapa de chuva (mapa 2)', tipo: 'PNG', desc: 'Só no Comparar', precisa: 'Clique em “Carregar dados”' },
      { id: 'cpCsvMeso', nome: 'Tabela das mesorregiões', tipo: 'CSV', precisa: 'Clique em “Carregar dados”' },
      { id: 'cpCsvCid', nome: 'Tabela das cidades', tipo: 'CSV', precisa: 'Clique em “Carregar dados”' }
    ],
    'umidade-minima': [
      { id: 'urPng', nome: 'Mapa de umidade mínima', tipo: 'PNG', desc: 'Imagem 300 dpi', vista: '#abaMapa', precisa: 'Clique em “Carregar dados”' },
      { id: 'urCsv', nome: 'Tabela das mesorregiões', tipo: 'CSV', vista: '#abaMapa', precisa: 'Clique em “Carregar dados”' },
      { id: 'relPdf', nome: 'Relatório (Aviso Meteorológico)', tipo: 'PDF', desc: 'A4, igual à prévia', vista: '#abaRel', onde: 'Relatório (PDF)', aba: '#abaRelBtn', precisa: 'Carregue os dados na aba Mapa e tabela' }
    ],
    // 22/12/2026: Altas Temperaturas (ferramenta nova)
    'altas-temperaturas': [
      { id: 'tpPng', nome: 'Mapa aberto', tipo: 'PNG', desc: 'Imagem 300 dpi', precisa: 'Abra um mapa só (na síntese, clique num dos 4 mapas)' },
      { id: 'tpPrancha', nome: 'Síntese 2 × 2', tipo: 'PNG', desc: 'Os 4 mapas da síntese numa imagem', precisa: 'Espere os dados carregarem' },
      { id: 'tpCsv', nome: 'Mesorregiões', tipo: 'CSV', precisa: 'Espere os dados carregarem' }
    ],
    // Mapas Climáticos (13/11/2026): os PNG só liberam com a conferência concluída e "Conferido por" preenchido
    'mapas-climaticos': [
      { id: 'mcPng_prec', nome: 'Acumulado de Precipitação', tipo: 'PNG', desc: 'Imagem 300 dpi', vista: '#mcVistaIdw', precisa: 'Conclua a conferência das estações (etapa 1) e preencha “Conferido por”' },
      { id: 'mcPng_aprec', nome: 'Anomalia de Precipitação', tipo: 'PNG', desc: 'Imagem 300 dpi', vista: '#mcVistaIdw', precisa: 'Conclua a conferência das estações (etapa 1) e preencha “Conferido por”' },
      { id: 'mcPng_atmed', nome: 'Anomalia de Temperatura Média', tipo: 'PNG', desc: 'Imagem 300 dpi', vista: '#mcVistaIdw', precisa: 'Conclua a conferência das estações (etapa 1) e preencha “Conferido por”' },
      { id: 'mcPng_tmax', nome: 'Temperatura Máxima Absoluta', tipo: 'PNG', desc: 'Imagem 300 dpi', vista: '#mcVistaIdw', precisa: 'Conclua a conferência das estações (etapa 1) e preencha “Conferido por”' },
      { id: 'mcPng_tmin', nome: 'Temperatura Mínima Absoluta', tipo: 'PNG', desc: 'Imagem 300 dpi', vista: '#mcVistaIdw', precisa: 'Conclua a conferência das estações (etapa 1) e preencha “Conferido por”' },
      { id: 'mcPng_clima', nome: 'Climatologia de Precipitação', tipo: 'PNG', desc: 'Normal 1991-2020', vista: '#mcVistaIdw', precisa: 'Conclua a conferência das estações (etapa 1) e preencha “Conferido por”' },
      // krigagem (em avaliação): só aparece com o método Krigagem aberto; arquivos com "_KRIGAGEM" no nome
      { id: 'mcPngK_prec', nome: 'Acumulado de Precipitação (krigagem, em avaliação)', tipo: 'PNG', vista: '#mcVistaKrig', precisa: 'Abra o produto com o método Krigagem e espere o cálculo; a conferência precisa estar concluída' },
      { id: 'mcPngK_aprec', nome: 'Anomalia de Precipitação (krigagem, em avaliação)', tipo: 'PNG', vista: '#mcVistaKrig', precisa: 'Abra o produto com o método Krigagem e espere o cálculo; a conferência precisa estar concluída' },
      { id: 'mcPngK_clima', nome: 'Climatologia de Precipitação (krigagem, em avaliação)', tipo: 'PNG', vista: '#mcVistaKrig', precisa: 'Abra o produto com o método Krigagem e espere o cálculo; a conferência precisa estar concluída' },
      { id: 'mcPngK_atmed', nome: 'Anomalia de Temperatura Média (krigagem, em avaliação)', tipo: 'PNG', vista: '#mcVistaKrig', precisa: 'Abra o produto com o método Krigagem e espere o cálculo; a conferência precisa estar concluída' },
      { id: 'mcPngK_tmax', nome: 'Temperatura Máxima Absoluta (krigagem, em avaliação)', tipo: 'PNG', vista: '#mcVistaKrig', precisa: 'Abra o produto com o método Krigagem e espere o cálculo; a conferência precisa estar concluída' },
      { id: 'mcPngK_tmin', nome: 'Temperatura Mínima Absoluta (krigagem, em avaliação)', tipo: 'PNG', vista: '#mcVistaKrig', precisa: 'Abra o produto com o método Krigagem e espere o cálculo; a conferência precisa estar concluída' },
      // método recomendado (em avaliação): só aparece com o Método recomendado aberto; arquivo com o nome do método (_IDWLOCAL, _KRIGAGEM, _REGKRIG)
      { id: 'mcPngR_prec', nome: 'Acumulado de Precipitação (método recomendado: IDW local, em avaliação)', tipo: 'PNG', vista: '#mcVistaRec', precisa: 'Abra o produto com o Método recomendado e espere o cálculo; a conferência precisa estar concluída' },
      { id: 'mcPngR_aprec', nome: 'Anomalia de Precipitação (método recomendado: IDW local, em avaliação)', tipo: 'PNG', vista: '#mcVistaRec', precisa: 'Abra o produto com o Método recomendado e espere o cálculo; a conferência precisa estar concluída' },
      { id: 'mcPngR_clima', nome: 'Climatologia de Precipitação (método recomendado: krigagem, em avaliação)', tipo: 'PNG', vista: '#mcVistaRec', precisa: 'Abra o produto com o Método recomendado e espere o cálculo; a conferência precisa estar concluída' },
      { id: 'mcPngR_atmed', nome: 'Anomalia de Temperatura Média (método recomendado: regressão-krigagem, em avaliação)', tipo: 'PNG', vista: '#mcVistaRec', precisa: 'Abra o produto com o Método recomendado e espere o cálculo; a conferência precisa estar concluída' },
      { id: 'mcPngR_tmax', nome: 'Temperatura Máxima Absoluta (método recomendado: regressão-krigagem, em avaliação)', tipo: 'PNG', vista: '#mcVistaRec', precisa: 'Abra o produto com o Método recomendado e espere o cálculo; a conferência precisa estar concluída' },
      { id: 'mcPngR_tmin', nome: 'Temperatura Mínima Absoluta (método recomendado: regressão-krigagem, em avaliação)', tipo: 'PNG', vista: '#mcVistaRec', precisa: 'Abra o produto com o Método recomendado e espere o cálculo; a conferência precisa estar concluída' },
      { id: 'mcMesoCsv', nome: 'Tabela das mesorregiões (produto da tela)', tipo: 'CSV', vista: '#abaMapas', precisa: 'Conclua a conferência do produto da tela' },
      { id: 'mcRegistro', nome: 'Registro da conferência', tipo: 'CSV', desc: 'Estações, decisões, motivos e SHA-256 dos arquivos', precisa: 'Conclua a conferência das estações e preencha “Conferido por”' },
      // 16/12/2026: aba 3 "Dados climáticos" (boletim mensal — mapas-climaticos/clima.js)
      { id: 'clPng4', nome: 'Figura 4 · Niño 3.4 e IOS', tipo: 'PNG', desc: 'Boletim mensal', vista: '#abaClima', precisa: 'Espere os dados do boletim carregarem' },
      { id: 'clPng5', nome: 'Figura 5 · Eventos fortes de El Niño', tipo: 'PNG', desc: 'Boletim mensal', vista: '#abaClima', precisa: 'Espere os dados do boletim carregarem' },
      { id: 'clPng6', nome: 'Figura 6 · Probabilidades do ENOS (CPC)', tipo: 'PNG', desc: 'Boletim mensal', vista: '#abaClima', precisa: 'Espere os dados do boletim carregarem' },
      { id: 'clPng7', nome: 'Figura 7 · Pluma do IRI', tipo: 'PNG', desc: 'Imagem original do IRI', vista: '#abaClima', precisa: 'A pluma do IRI ainda não foi baixada' },
      { id: 'clZipC3s', nome: 'Figuras 8 e 9 · Tendência C3S (6 imagens)', tipo: 'PNG', desc: 'T2m e precipitação, 3 meses', vista: '#abaClima', precisa: 'Os mapas do C3S ainda não foram baixados' },
      { id: 'clCsv', nome: 'Tabela-resumo do ENOS', tipo: 'CSV', vista: '#abaClima', precisa: 'Espere os dados do boletim carregarem' },
      { id: 'rkPng_raj', nome: 'Gráfico 1 · 20 maiores rajadas', tipo: 'PNG', desc: 'Barras e mapa de MG', vista: '#abaClima', precisa: 'Busque os dados do INMET do mês' },
      { id: 'rkCsv_raj', nome: 'Tabela das 20 maiores rajadas', tipo: 'CSV', vista: '#abaClima', precisa: 'Busque os dados do INMET do mês' },
      { id: 'rkPng_ur', nome: 'Gráfico 2 · 20 menores umidades', tipo: 'PNG', desc: 'Barras e mapa de MG', vista: '#abaClima', precisa: 'Busque os dados do INMET do mês' },
      { id: 'rkCsv_ur', nome: 'Tabela das 20 menores umidades', tipo: 'CSV', vista: '#abaClima', precisa: 'Busque os dados do INMET do mês' },
      { id: 'bolPdf', nome: 'Boletim Meteorológico Mensal', tipo: 'PDF', desc: '13 páginas, igual à prévia', vista: '#abaBol', precisa: 'Escolha o mês e puxe os dados' }
    ],
    'reservatorios': [
      { id: 'resPng', nome: 'Reservatórios', tipo: 'PNG', desc: 'Mapa Week 1', onde: 'Reservatórios · Week 1', aba: '.tab[data-tab=reserv]', precisa: 'Clique em “Gerar mapa” na aba Reservatórios' },
      { id: 'resCsv', nome: 'Reservatórios', tipo: 'CSV', desc: 'Tabela de precipitação', onde: 'Reservatórios · Week 1', aba: '.tab[data-tab=reserv]', precisa: 'Clique em “Gerar mapa” na aba Reservatórios' },
      { id: 'wk1Png', nome: 'Tendência Week 1', tipo: 'PNG', onde: 'Tendência · Week 1 + Week 2', aba: '.tab[data-tab=weekly]', precisa: 'Clique em “Gerar Week 1 + Week 2”' },
      { id: 'wk2Png', nome: 'Tendência Week 2', tipo: 'PNG', onde: 'Tendência · Week 1 + Week 2', aba: '.tab[data-tab=weekly]', precisa: 'Clique em “Gerar Week 1 + Week 2”' },
      { id: 'a24Png', nome: 'Acumulado 24 h', tipo: 'PNG', onde: 'Acumulados · 24h / 3 dias / 5 dias', aba: '.tab[data-tab=accum]', precisa: 'Gere os acumulados na aba Acumulados' },
      { id: 'a72Png', nome: 'Acumulado 3 dias', tipo: 'PNG', onde: 'Acumulados · 24h / 3 dias / 5 dias', aba: '.tab[data-tab=accum]', precisa: 'Gere os acumulados na aba Acumulados' },
      { id: 'a120Png', nome: 'Acumulado 5 dias', tipo: 'PNG', onde: 'Acumulados · 24h / 3 dias / 5 dias', aba: '.tab[data-tab=accum]', precisa: 'Gere os acumulados na aba Acumulados' },
      // 13/11/2026: aba Barragens e municípios (72/96 h)
      { id: 'brPng', nome: 'Barragens/município · figura aberta', tipo: 'PNG', desc: 'Representação escolhida na tela', onde: 'Barragens e municípios', aba: '.tab[data-tab=barr]', precisa: 'Clique em “Buscar dados do GFS” na aba Barragens e municípios' },
      { id: 'brPdf', nome: 'Barragens/município · boletim', tipo: 'PDF', desc: 'Texto, figura e previsão diária', onde: 'Barragens e municípios', aba: '.tab[data-tab=barr]', precisa: 'Clique em “Buscar dados do GFS” na aba Barragens e municípios' },
      { id: 'brCsv', nome: 'Barragens/município · tabelas', tipo: 'CSV', desc: 'Chuva por município e por barragem', onde: 'Barragens e municípios', aba: '.tab[data-tab=barr]', precisa: 'Clique em “Buscar dados do GFS” na aba Barragens e municípios' },
      // 10/12/2026 (em teste): modo Manual (reservatorios/manual.js) — mapas desenhados ou importados do PNG da Chuva
      // 14/12/2026: aba "Relatório (PDF)" (reservatorios/relatorio.js) — aparece o botão do documento escolhido
      { id: 'rpPdfTend', nome: 'Relatório · Tendência Quinzenal', tipo: 'PDF', desc: 'Week 1 + Week 2 com os textos (modelo da equipe)', onde: 'Relatório (PDF)', aba: '#rpTabBtn', precisa: 'Gere a Week 1 e a Week 2 (aba Tendência ou modo Manual)' },
      { id: 'rpPdfRes', nome: 'Relatório · Reservatórios', tipo: 'PDF', desc: 'Mapa e tabela dos 17 reservatórios (modelo da equipe)', onde: 'Relatório (PDF)', aba: '#rpTabBtn', precisa: 'Gere o mapa da aba Reservatórios (ou do modo Manual)' },
      { id: 'mnPng_reserv', nome: 'Manual · Reservatórios', tipo: 'PNG', desc: 'Mapa Week 1 (desenho do meteorologista)', vista: '#mnPrev_reserv', precisa: 'Desenhe ou importe as áreas no modo Manual' },
      { id: 'mnCsv_reserv', nome: 'Manual · Reservatórios', tipo: 'CSV', desc: 'Faixa em cada reservatório', vista: '#mnPrev_reserv', precisa: 'Desenhe ou importe as áreas no modo Manual' },
      { id: 'mnPng_w1', nome: 'Manual · Tendência Week 1', tipo: 'PNG', desc: 'Desenho do meteorologista', vista: '#mnPrev_w1', precisa: 'Desenhe ou importe as áreas no modo Manual' },
      { id: 'mnPng_w2', nome: 'Manual · Tendência Week 2', tipo: 'PNG', desc: 'Desenho do meteorologista', vista: '#mnPrev_w2', precisa: 'Desenhe ou importe as áreas no modo Manual' },
      { id: 'mnCsv_weekly', nome: 'Manual · Tendência', tipo: 'CSV', desc: 'Faixas por mesorregião (Week 1 e Week 2)', vista: '#mnPrev_w1', precisa: 'Desenhe ou importe as áreas no modo Manual' },
      { id: 'mnPng_a24', nome: 'Manual · Acumulado 24 h', tipo: 'PNG', desc: 'Desenho do meteorologista', vista: '#mnPrev_a24', precisa: 'Desenhe ou importe as áreas no modo Manual' },
      { id: 'mnPng_a72', nome: 'Manual · Acumulado 3 dias', tipo: 'PNG', desc: 'Desenho do meteorologista', vista: '#mnPrev_a72', precisa: 'Desenhe ou importe as áreas no modo Manual' },
      { id: 'mnPng_a120', nome: 'Manual · Acumulado 5 dias', tipo: 'PNG', desc: 'Desenho do meteorologista', vista: '#mnPrev_a120', precisa: 'Desenhe ou importe as áreas no modo Manual' },
      { id: 'mnCsv_accum', nome: 'Manual · Acumulados', tipo: 'CSV', desc: 'Faixas por mesorregião (24 h, 3 e 5 dias)', vista: '#mnPrev_a24', precisa: 'Desenhe ou importe as áreas no modo Manual' },
      { id: 'mnPng_barr', nome: 'Manual · Barragens/município', tipo: 'PNG', desc: 'Desenho do meteorologista', vista: '#mnPrev_barr', precisa: 'Desenhe ou importe as áreas no modo Manual' },
      { id: 'mnCsv_barr', nome: 'Manual · Barragens/município', tipo: 'CSV', desc: 'Faixa em cada barragem ou no município', vista: '#mnPrev_barr', precisa: 'Desenhe ou importe as áreas no modo Manual' }
    ]
  };
  function materiais() {
    var lst = [];
    (MATERIAIS[FERRAMENTA()] || []).forEach(function (m) {
      if (!m.seletor) return lst.push(m);
      [].slice.call(document.querySelectorAll(m.seletor)).forEach(function (b) {
        lst.push({ el: b, nome: m.rotulo ? m.rotulo(b) : m.nome, tipo: m.tipo, desc: m.desc, vista: m.vista });
      });
    });
    return lst;
  }
  function visivel(el) { return !!(el && el.getClientRects().length); }
  function situacao(m) {
    if (m.info) {
      var a = document.querySelector(m.alvo);
      return (m.vista ? visivel(document.querySelector(m.vista)) : true) && a ? { ok: true, info: true, b: a } : { fora: true };
    }
    var b = m.el || document.getElementById(m.id);
    if (!b) return { fora: true };
    var aqui = m.vista ? visivel(document.querySelector(m.vista)) : (!b.hidden && visivel(b.parentElement));
    if (!aqui) return { fora: true };   // material de outra aba: não aparece
    var r = m.requer && document.getElementById(m.requer);
    if (r && r.disabled) return { ok: false, motivo: m.precisa || 'indisponível agora' };
    if (b.disabled) return { ok: false, motivo: m.precisa || 'gere o material primeiro' };
    return { ok: true, b: b };
  }

  /* ---------------- prévia do mapa (da aba aberta) ---------------- */
  // seletores dos mapas/páginas que a ferramenta mostra na tela; aparece a que estiver visível.
  // Monitor Climático (23/11/2026): as etapas 1 e 2 são as dos Mapas Climáticos; a aba 3 tem o produto aberto (PNG, GeoTIFF, ASCII)
  // 22/12/2026: o Monitor (só no teste) não tem as abas 3 e 4 do boletim mensal da equipe (#abaClima, #abaBol)
  MATERIAIS['monitor-climatico'] = MATERIAIS['mapas-climaticos'].filter(function (m) { return m.vista !== '#abaClima' && m.vista !== '#abaBol'; }).concat([
    { id: 'monPng', nome: 'Monitoramento: produto aberto (em avaliação)', tipo: 'PNG', desc: 'Categoria, SPI, MERGE, estações + satélite, incerteza ou dias ≥ 30 °C', vista: '#abaMonitor', onde: '3 · Monitoramento', aba: '#abaMonitorBtn', precisa: 'Abra a aba 3; a conferência precisa estar concluída (produtos do MERGE não dependem dela)' },
    { id: 'monTif', nome: 'Monitoramento: grade do produto', tipo: 'GeoTIFF', vista: '#abaMonitor', onde: '3 · Monitoramento', aba: '#abaMonitorBtn', precisa: 'Abra a aba 3 e espere o mapa' },
    { id: 'monValCsv', nome: 'Histórico da validação mês a mês', tipo: 'CSV', vista: '#abaMonitor', onde: '3 · Monitoramento', aba: '#abaMonitorBtn', precisa: 'Registre ao menos um mês' }
  ]);
  var PREVIAS = {
    'previsao': [['#paper svg', 'Mapa do dia'], ['#bPages .a4 svg', 'Boletim (página 1)'], ['#cPages .a4 svg', 'Previsão por cidade (página 1)']],
    'tempo-severo': [[null, 'Mapa final', layoutAoVivo]],   // 09/11: sem o painel na tela, monta na hora
    'chuva': [[null, 'Mapa final', layoutAoVivo]],   // 09/11: sem o painel na tela, monta na hora
    'alertas': [['#mapSvg', 'Mapa de alertas'], ['#relPages .a4 svg', 'Relatório (página 1)']],
    'curto-prazo': [['#cpMapaA img', 'Mapa'], ['#cpMapaB img', 'Mapa 2 (Comparar)']],
    'umidade-minima': [['#urMapa img', 'Mapa de umidade mínima'], ['#relCanvas', 'Relatório (página 1)']],
    'altas-temperaturas': [['#tpMapa img', 'Mapa de altas temperaturas']],
    'mapas-climaticos': [['#mcMapa img', 'Mapa'], ['#mcEstSvg', 'Estações']],
    'monitor-climatico': [['#mcMapa img', 'Mapa (aba 2)'], ['#monMapa img', 'Monitoramento'], ['#mcEstSvg', 'Estações']],
    'reservatorios': [['#resCanvas', 'Reservatórios'], ['#wk1Canvas', 'Week 1'], ['#wk2Canvas', 'Week 2'],
      ['#a24Canvas', '24 h'], ['#a72Canvas', '3 dias'], ['#a120Canvas', '5 dias'], ['#brMapa img', 'Barragens e municípios'], ['#mnPrev_reserv img', 'Manual · Reservatórios'], ['#mnPrev_w1 img', 'Manual · Week 1'], ['#mnPrev_w2 img', 'Manual · Week 2'], ['#mnPrev_a24 img', 'Manual · 24 h'], ['#mnPrev_a72 img', 'Manual · 3 dias'], ['#mnPrev_a120 img', 'Manual · 5 dias'], ['#mnPrev_barr img', 'Manual · Barragens/município'], ['#rpPrev canvas', 'Relatório (página 1)']]
  };
  // Tempo Severo e Chuva: o "Mapa final" só é desenhado quando aparece na tela; se ainda não foi,
  // a prévia é montada na hora com o mesmo layout (sem o mapa base, que demora a carregar).
  function layoutAoVivo() {
    try { if (window.LayoutMapa && typeof window.opcoesMapa === 'function') return LayoutMapa.svg(window.opcoesMapa()); } catch (e) { }
    return '';
  }
  function copiaDaTela(el) {   // devolve o desenho (svg, img ou canvas) que está dentro de el
    var d = /^(svg|img|canvas)$/i.test(el.tagName) ? el : el.querySelector('svg, img, canvas');
    if (!d || !d.getClientRects().length) return null;
    if (/canvas/i.test(d.tagName)) { var i = new Image(); try { i.src = d.toDataURL('image/png'); } catch (e) { return null; } return i; }
    var c = d.cloneNode(true);       // cópia do que está na tela (mesmos mapas base e camadas)
    c.removeAttribute('id');
    if (/svg/i.test(d.tagName)) {
      c.removeAttribute('width'); c.removeAttribute('height');
      if (!c.getAttribute('viewBox')) { var r = d.getBoundingClientRect(); c.setAttribute('viewBox', '0 0 ' + Math.round(r.width) + ' ' + Math.round(r.height)); }
      c.removeAttribute('style');
    }
    return c;
  }
  function desenharPrevias() { return previasEm(fundo.querySelector('.prev')); }
  function previasEm(box) {
    box.innerHTML = '';
    var achou = 0;
    (PREVIAS[FERRAMENTA()] || []).forEach(function (pv) {
      var el = pv[0] ? document.querySelector(pv[0]) : null;
      if (pv[0] && !visivel(el)) return;
      var c = el ? copiaDaTela(el) : null;
      if (!c && pv[2]) { var h = pv[2](); if (h) { var t = document.createElement('div'); t.innerHTML = h; c = t.querySelector('svg'); if (c) { c.removeAttribute('width'); c.removeAttribute('height'); } } }
      if (!c) return;
      c.setAttribute('aria-hidden', 'true');
      var f = document.createElement('figure');
      f.appendChild(c);
      var cap = document.createElement('figcaption'); cap.textContent = pv[1]; f.appendChild(cap);
      box.appendChild(f); achou++;
    });
    box.className = 'prev' + (achou > 1 ? ' duas' : '');
    box.hidden = !achou;
    return achou;
  }
  /* ---------------- botão "Prévia do mapa" (09/11/2026): em todas as ferramentas ----------------
     Tempo Severo e Chuva já têm o próprio (#previewBtn). Nas outras, abre uma janela com o mapa da aba aberta
     (as mesmas prévias do painel de salvamento). */
  var IC_OLHO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  function abrirPreviaTela() {
    var m = document.getElementById('smPreviaTela');
    if (!m) {
      m = document.createElement('div'); m.id = 'smPreviaTela'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-label', 'Prévia do mapa');
      m.style.cssText = 'position:fixed;inset:0;z-index:99990;background:rgba(9,43,106,.45);display:flex;align-items:center;justify-content:center;padding:16px';
      m.innerHTML = '<div style="background:#fff;border-radius:12px;padding:14px;width:min(1200px,96vw);max-height:94vh;overflow:auto;box-shadow:0 12px 40px rgba(0,0,0,.3)">' +
        '<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;font:600 15px Barlow,Arial,sans-serif;color:#092b6a"><span style="flex:1">Prévia do mapa</span>' +
        '<button type="button" data-fechar style="border:1px solid #c9d8ea;background:#fff;border-radius:8px;padding:5px 12px;font:600 13px Barlow,Arial,sans-serif;color:#092b6a;cursor:pointer">Fechar</button></div>' +
        '<div class="prev" data-caixa></div><div data-vazio style="font:500 14px Barlow,Arial,sans-serif;color:#6b7f9e;padding:20px 6px">Ainda não há mapa nesta aba. Gere o mapa e abra a prévia de novo.</div></div>';
      m.addEventListener('click', function (e) { if (e.target === m || e.target.hasAttribute('data-fechar')) m.style.display = 'none'; });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && m.style.display !== 'none') m.style.display = 'none'; });
      document.body.appendChild(m);
    }
    var n = previasEm(m.querySelector('[data-caixa]'));
    m.querySelector('[data-vazio]').style.display = n ? 'none' : 'block';
    m.style.display = 'flex';
  }
  function botaoPrevia() {
    if (document.getElementById('previewBtn') || document.getElementById('smPreviaBtn')) return;
    var b = document.createElement('button'); b.type = 'button'; b.id = 'smPreviaBtn'; b.className = 'btn';
    b.innerHTML = IC_OLHO + 'Prévia do mapa'; b.title = 'Ver o mapa da aba aberta em tamanho grande';
    b.onclick = abrirPreviaTela;
    var acoes = document.querySelector('body > .bar .actions');
    if (acoes) { acoes.insertBefore(b, acoes.firstChild); return; }
    var top = document.querySelector('body > header .top');
    if (top) { b.className = 'secondary'; b.style.cssText = 'display:inline-flex;align-items:center;gap:7px;flex:none;white-space:nowrap'; b.querySelector('svg').style.cssText = 'width:16px;height:16px;flex:none'; var pl = document.getElementById('plannerBtn'); if (pl && pl.parentNode === top) top.insertBefore(b, pl); else top.appendChild(b); }
  }
  var SEMPRE_ESCONDER = { 'alertas': ['#downloadKml', '.alert-card .download-kml'] };   // salvos pelo Criar alerta
  function esconderBotoes() {
    (SEMPRE_ESCONDER[FERRAMENTA()] || []).forEach(function (q) { [].slice.call(document.querySelectorAll(q)).forEach(function (b) { if (!b.classList.contains('sm-oculto')) b.classList.add('sm-oculto'); }); });
    materiais().forEach(function (m) { var b = m.el || document.getElementById(m.id); if (b && !b.classList.contains('sm-oculto')) b.classList.add('sm-oculto'); });
  }

  /* ---------------- painel ---------------- */
  // Um clique em "Salvar no PC e no Drive" gera o material e salva nos dois lugares ao mesmo tempo.
  // Resultado: verde = salvo no PC e no Drive; laranja = salvo só em um dos dois; vermelho = não foi salvo.
  var fundo, janela, mats, resumo, botao, aviso, esperando = null, RES = {};
  var IC_PASTA = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
  var IC_SALVAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3h11l3 3v15H5z"/><path d="M8 3v6h8V3M8 21v-7h8v7"/></svg>';
  function montar() {
    if (fundo) return;
    fundo = document.createElement('div');
    fundo.id = 'smFundo';
    fundo.innerHTML = '<div id="smJanela" role="dialog" aria-modal="true" aria-labelledby="smTitulo">' +
      '<div class="cab"><h2 id="smTitulo">Opções de salvamento<span class="mapa"></span></h2>' +
      '<svg class="rs" viewBox="0 0 218 64" preserveAspectRatio="none" aria-hidden="true"><path d="M42 0H218V64H0Z" fill="#006cbf"/><path d="M42 0H83L40 64H0Z" fill="#a9e0f4"/><path d="M83 0H121L78 64H40Z" fill="#078fd2"/></svg></div>' +
      '<div class="sec"><div class="espera" role="alert" hidden></div><div class="prev" hidden></div><div class="mats"></div></div>' +
      '<div class="rod"><div class="resumo" aria-live="polite"></div><button type="button" class="bt fechar">Fechar</button></div></div>';
    document.body.appendChild(fundo);
    janela = fundo.querySelector('#smJanela');
    mats = fundo.querySelector('.mats');
    resumo = fundo.querySelector('.resumo');
    fundo.querySelector('.fechar').onclick = fechar;
    fundo.addEventListener('click', function (e) { if (e.target === fundo) fechar(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && fundo.classList.contains('on')) fechar(); });
  }
  function fechar() {
    if (enviando()) {   // 10/12/2026: não fecha no meio do envio
      var e = fundo.querySelector('.espera'); if (e) { e.classList.remove('pisca'); void e.offsetWidth; e.classList.add('pisca'); }
      return;
    }
    fundo.classList.remove('on'); if (botao) botao.focus();
  }
  function travaEnvio() {
    if (!fundo) return;
    var on = enviando(), e = fundo.querySelector('.espera'), f = fundo.querySelector('.fechar');
    e.hidden = !on;
    if (on) e.innerHTML = '<span class="gira" aria-hidden="true"></span><span><b>AGUARDE: enviando para o Drive.</b> Não feche este painel nem a página e não recarregue até aparecer a mensagem <b>verde</b> “salvo no PC e no Drive”. Fechar antes pode deixar o arquivo <b>fora do Drive</b>.</span>';
    f.disabled = on; f.textContent = on ? 'Aguarde o envio…' : 'Fechar';
  }
  function aberto() { return !!(fundo && fundo.classList.contains('on')); }

  var NOMES = { 'previsao': 'Previsão diária', 'tempo-severo': 'Tempo Severo', 'chuva': 'Chuva e Tendência', 'alertas': 'Alertas', 'reservatorios': 'Reservatórios e Tendência', 'curto-prazo': 'Curto Prazo', 'umidade-minima': 'Umidade Mínima', 'altas-temperaturas': 'Altas Temperaturas', 'mapas-climaticos': 'Mapas Climáticos', 'monitor-climatico': 'Monitor Climático' };
  function nomeDoMapa() {   // ferramenta · aba aberta (ex.: "Previsão diária · Boletim em PDF")
    var aba = document.querySelector('[role=tab][aria-selected=true], .tab.active');
    var t = aba ? aba.textContent.replace(/\s+/g, ' ').trim() : '';
    return (NOMES[FERRAMENTA()] || '') + (t ? ' · ' + t : '');
  }
  function chave(m) { return m.id || (m.nome + '|' + m.tipo); }
  function htmlRes(r) {
    return '<div class="res ' + r.estado + '" role="status">' + r.html + '</div>';
  }
  function desenharMateriais() {
    fundo.querySelector('.cab .mapa').textContent = nomeDoMapa();
    mats.innerHTML = '';
    desenharPrevias();
    var lst = materiais().filter(function (m) { return !situacao(m).fora; });
    if (!lst.length) { mats.innerHTML = '<p class="vazio">Nesta aba não há material para salvar. Os materiais aparecem de acordo com a aba aberta.</p>'; return; }
    lst.forEach(function (m) {
      var s = situacao(m), r = RES[chave(m)], andando = r && r.estado === 'and';
      if (s.info) {   // material salvo por outro botão da ferramenta: só o aviso e o atalho
        var ei = document.createElement('div');
        ei.className = 'mat info';
        ei.innerHTML = '<div class="lin"><span class="tipo">' + esc(m.tipo) + '</span><span class="tx">' + esc(m.nome) + '<small>' + esc(m.desc) + '</small></span>' +
          '<button type="button" class="bt ir">' + esc(m.botao) + ' ›</button></div>';
        ei.querySelector('.ir').onclick = function () { irPara(s.b); };
        mats.appendChild(ei);
        return;
      }
      var el = document.createElement('div');
      el.className = 'mat' + (s.ok ? '' : ' off');
      el.innerHTML = '<div class="lin"><span class="tipo">' + esc(m.tipo) + '</span><span class="tx">' + esc(m.nome) +
        '<small>' + esc(!s.ok ? s.motivo : (m.desc || '')) + '</small>' + (s.ok && m.tipo !== 'TXT' ? linhaPasta(pastaDoMaterial(m)) : '') + '</span>' +
        (s.ok ? '<button type="button" class="bt pri salvar"' + (andando ? ' disabled' : '') + '>' + IC_PC + IC_DRIVE + (andando ? 'Salvando…' : 'Salvar no PC e no Drive') + '</button>' : '') + '</div>' +
        (r ? htmlRes(r) : '');
      var b = el.querySelector('.salvar');
      if (b) b.onclick = function () { gerar(m); };
      ligarAcoes(el, r);
      var ma = el.querySelector('[data-a=assim]'), mc = el.querySelector('[data-a=corrigir]');
      if (ma) ma.onclick = function () { gerar(m, true); };
      if (mc) mc.onclick = function () { delete RES[chave(m)]; fechar(); };
      mats.appendChild(el);
    });
  }
  function ligarAcoes(el, r) {
    var t = el.querySelector('[data-a=drive2]');
    if (t && r && r.it) t.onclick = function () { salvarAmbos(r.it, r.k, true); };
  }
  function irPara(b) {   // fecha o painel e destaca o botão certo da ferramenta
    fechar();
    try { b.scrollIntoView({ block: 'center' }); } catch (e) { }
    b.classList.add('sm-destaque');
    try { b.focus(); } catch (e) { }
    setTimeout(function () { b.classList.remove('sm-destaque'); }, 3500);
  }
  function gerar(m, mesmoAssim) {
    var s = situacao(m); if (!s.ok) { desenharMateriais(); return; }
    var k = chave(m);
    if (!mesmoAssim) {   // confere o padrão antes de salvar
      var fora = foraDoPadrao(m);
      if (fora.length) {
        RES[k] = { estado: 'parcial', html: '<b>Atenção: fora do padrão.</b><ul class="fora">' + fora.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul>' +
          '<button type="button" class="mini" data-a="corrigir">Voltar e corrigir</button> <button type="button" class="mini" data-a="assim">Salvar assim mesmo</button>' };
        desenharMateriais();
        return;
      }
    }
    var meu = esperando = { m: m, k: k };
    RES[k] = { estado: 'and', html: 'Gerando o arquivo e salvando no PC e no Drive…' };
    desenharMateriais();
    setTimeout(function () {   // aviso de validação da ferramenta fica na página, atrás do painel
      if (esperando === meu) { RES[k] = { estado: 'and', html: 'Ainda gerando… Se nada acontecer, feche este painel e confira o aviso na página.' }; desenharMateriais(); }
    }, 8000);
    setTimeout(function () {
      if (esperando === meu) {
        esperando = null;
        RES[k] = { estado: 'erro', html: '<b>Não foi salvo:</b> nenhum arquivo foi gerado. Feche este painel, confira o aviso na página (pode faltar preencher algo) e tente de novo.' };
        desenharMateriais();
      }
    }, 60000);
    var antes = avisosDaPagina();
    s.b.click();
    // a ferramenta recusou (falta preencher algo)? mostra o aviso dela aqui, em vermelho, sem esperar
    [700, 1600, 3000].forEach(function (t) {
      setTimeout(function () {
        if (esperando !== meu) return;
        var novo = avisosDaPagina().filter(function (x) { return antes.indexOf(x) < 0; })[0];
        if (!novo) return;
        esperando = null;
        RES[k] = { estado: 'erro', html: '<b>Não foi salvo:</b> ' + esc(novo) };
        desenharMateriais();
      }, t);
    });
  }
  // mensagens de erro visíveis na página da ferramenta (ex.: "Escreva pelo menos um parágrafo")
  function avisosDaPagina() {
    return [].slice.call(document.querySelectorAll('.err, .erro, .error, [class*="msg"].err, [role="alert"]')).filter(function (e) {
      return !e.closest('#smFundo, #smAviso, #smTeste, #tuCamada, #smTestePop') && e.getClientRects().length && e.textContent.trim().length > 3;
    }).map(function (e) { return e.textContent.replace(/\s+/g, ' ').trim().slice(0, 300); });
  }

  /* ---------------- conferência do padrão (antes de salvar) ---------------- */
  // Padrões do Guia Rápido: mapa base OSM padrão; validade às 9h do dia seguinte; nenhuma cidade "Sem informação";
  // imagens do CPC com menos de 36 h. Fora do padrão, o painel avisa e pede confirmação antes de salvar.
  var NOME_FUNDO = { '': 'Nenhum', osm: 'OSM padrão', osmfr: 'OSM França', osmde: 'OSM Alemanha', ofm: 'OpenFreeMap (sem nomes)' };
  function valor(id) { var e = document.getElementById(id); return e ? e.value : null; }
  function maisUmDia(iso) { var d = new Date(iso + 'T12:00:00'); if (isNaN(d)) return ''; d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); }
  function br(iso) { var p = String(iso || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] : iso; }
  function fundoAtual() {
    if (FERRAMENTA() === 'previsao') {
      var r = document.querySelector('input[name=bgsel]:checked'); if (!r) return null;
      var t = r.parentNode ? r.parentNode.textContent.trim() : '';
      return { id: r.value, nome: NOME_FUNDO[r.value] || t || r.value };
    }
    var sel = document.getElementById('layoutFundo'); if (!sel) return null;
    return { id: sel.value, nome: NOME_FUNDO[sel.value] || (sel.options[sel.selectedIndex] || {}).text || sel.value };
  }
  function ehMapa(m) { return /^(PNG|PDF|SVG)$/.test(m.tipo) && !/cidade/i.test(m.nome) && !(FERRAMENTA() === 'alertas' && m.tipo !== 'PDF'); }
  function foraDoPadrao(m) {
    var f = [], fer = FERRAMENTA();
    if (ehMapa(m) && fer !== 'reservatorios') {
      var fu = fundoAtual();
      if (fu && fu.id !== 'osm') f.push('Mapa base: <b>' + esc(fu.nome) + '</b> (padrão: OSM padrão).');
    }
    if (fer === 'previsao' && ehMapa(m)) {
      var d = valor('date'), vt = valor('valTime'), vd = valor('valDate');
      if (d && vt != null && vd != null && (vt !== '09:00' || vd !== maisUmDia(d)))
        f.push('Validade: <b>' + esc(vt || '—') + ' do dia ' + esc(br(vd)) + '</b> (padrão: 9h do dia ' + esc(br(maisUmDia(d))) + ').');
      if (/Mapa do dia/.test(m.nome)) {
        var sem = [].slice.call(document.querySelectorAll('#rows .trow')).filter(function (r) { return /Sem informa/i.test(r.textContent); }).length;
        if (sem) f.push('<b>' + sem + ' cidade' + (sem > 1 ? 's' : '') + '</b> em “Sem informação”.');
      }
    }
    if ((fer === 'tempo-severo' || fer === 'chuva') && m.tipo === 'PNG') {
      var tend = fer === 'chuva' && (document.querySelector('#tabTend[aria-selected=true], #tabTend.active, #tabTend.on') || /tend/i.test(String(window.product || '')));
      var base = tend ? valor('trendDate2') : valor('forecastDate'), vu = valor('validUntil');
      if (base && vu && vu.slice(0, 16) !== maisUmDia(base) + 'T09:00')
        f.push('Válido até: <b>' + esc(br(vu.slice(0, 10)) + ' ' + vu.slice(11, 16)) + '</b> (padrão: 9h do dia ' + esc(br(maisUmDia(base))) + (tend ? ', dia seguinte ao último dia da tendência' : '') + ').');
    }
    if (fer === 'reservatorios' && document.querySelector('#cpcVersao .warn')) f.push('Imagens do CPC com <b>mais de 36 h</b>. Confira o ciclo e busque de novo.');
    return f;
  }
  // aviso na hora em que alguém escolhe um mapa base diferente do OSM padrão
  function avisoFundo() {
    setTimeout(function () {
      var fu = fundoAtual();
      if (fu && fu.id !== 'osm' && FERRAMENTA() !== 'reservatorios')
        avisar('<b>Atenção:</b> o mapa base padrão é o <b>OSM padrão</b>. Você escolheu <b>' + esc(fu.nome) + '</b>.', 'parcial', 9000);
    }, 50);
  }
  document.addEventListener('layoutfundo', avisoFundo);
  document.addEventListener('change', function (e) { if (e.target && e.target.name === 'bgsel') avisoFundo(); }, true);

  var tAviso;
  function avisar(html, estado, ms) {   // aviso fora do painel (ex.: KML salvo ao emitir o alerta)
    if (!aviso) return;
    aviso.className = (aviso.classList.contains('topo') ? 'topo ' : '') + 'on ' + (estado || '');
    aviso.innerHTML = '<button type="button" class="x" aria-label="Fechar aviso">&times;</button>' + html;
    aviso.querySelector('.x').onclick = function () { aviso.classList.remove('on'); };
    clearTimeout(tAviso);
    if (ms) tAviso = setTimeout(function () { aviso.classList.remove('on'); }, ms);
    return aviso;
  }
  function mostrarResumo() {
    if (resumo) resumo.innerHTML = 'Um clique salva no <b>PC</b> (pasta Downloads) e no <b>Drive</b>, na pasta certa, ao mesmo tempo. <b>Espere a mensagem verde</b> antes de fechar.';
  }

  // salva o arquivo gerado no PC e no Drive ao mesmo tempo e mostra o resultado em cores
  function salvarAmbos(it, k, soDrive) {
    var pc = soDrive ? it.pcOk : false;
    if (!soDrive) { try { baixarNoPc(it.nome, it.blob); pc = true; } catch (e) { pc = false; } }   // 12/11/2026: sempre baixa no PC
    it.pcOk = pc;
    if (it.soPc) {   // tipo que o Drive da equipe não recebe (ex.: .txt dos alertas do dia)
      if (pc) fim(k, it, 'ok', '✓ <b>' + esc(it.nome) + '</b> salvo no PC (pasta Downloads). Este tipo de arquivo fica só no PC.');
      else fim(k, it, 'erro', '<b>' + esc(it.nome) + ' não foi salvo.</b>');
      return;
    }
    var pd = pastaDoArquivo(it.nome);
    var r = RES[k] = { estado: 'and', drive: true, html: '<span class="gira" aria-hidden="true"></span>Enviando <b>' + esc(it.nome) + '</b> para o Drive' + (pd ? ', pasta <b>' + esc(pd.caminho) + '</b>' : '') + '… <b>aguarde a mensagem verde</b>.', it: it, k: k };
    atualizar(r);
    var p;
    if (it.driveFeito && !soDrive) p = Promise.resolve(it.driveFeito);
    else if (it.drivePromessa && !soDrive) p = it.drivePromessa;
    else if (it.salvarDrive) p = paraBase64(it.blob).then(function (b64) { return it.salvarDrive(it.blob, b64); });
    else if (temAppsScript()) p = salvarComNovaTentativa(it, k);
    else p = Promise.reject({ semDrive: true });
    Promise.resolve(p).then(function (d) { sucesso(it, k, pc, d); }, function (e) {
      var motivo = e && e.semDrive ? 'esta plataforma de teste não está ligada ao Drive (na plataforma oficial, salva no Drive da equipe)' : '';
      var tentar = e && e.semDrive ? '' : ' <button type="button" class="mini" data-a="drive2">Tentar o Drive de novo</button>';
      if (e && e.semDrive) { if (pc) fim(k, it, 'parcial', '<b>' + esc(it.nome) + '</b>: salvo no PC (pasta Downloads), mas <b>não foi salvo no Drive</b>: ' + esc(motivo) + '.'); alertaTeste(it.nome); return; }
      var x = explicarErro(e, it.nome);
      registrarFalha(x);
      if (pc) fim(k, it, 'erro', '⚠ <b>' + esc(it.nome) + '</b> foi salvo no PC, mas <b>NÃO foi salvo no Drive</b>.<div class="porque">' + x.html + '</div>' + subirManual(it.nome) + tentar);
      else fim(k, it, 'erro', '<b>' + esc(it.nome) + ' não foi salvo</b>.<div class="porque">' + x.html + '</div> Gere o arquivo de novo e suba manualmente no Drive.' + tentar);
    });
  }
  function sucesso(it, k, pc, d) {
    var u = urlOk(d && d.url), lk = u ? ' — <a href="' + esc(u) + '" target="_blank" rel="noopener">abrir no Drive</a>' : '';
    // 03/12/2026: o Apps Script (proposta para SalvarArquivo.gs) devolve os arquivos antigos do mesmo produto e data que foram substituídos
    var sub = d && d.substituidos && d.substituidos.length ? ' <span class="subst">Substituiu ' + (d.substituidos.length === 1 ? 'a versão anterior' : d.substituidos.length + ' versões anteriores') +
      ' do mesmo produto e data (' + d.substituidos.map(esc).join(', ') + '), que foi para a lixeira do Drive.</span>' : '';
    var pd = pastaDoArquivo(it.nome), naPasta = pd ? ', na pasta <b>' + esc(pd.caminho) + '</b>' : '';
    if (pc) fim(k, it, 'ok', '✓ <b>' + esc(it.nome) + '</b> salvo no PC (pasta Downloads) e no Drive' + naPasta + (d && d.texto ? ' ' + esc(d.texto) : '') + lk + '. Pode fechar.' + sub);
    else if (it.semPc) fim(k, it, 'ok', '✓ <b>' + esc(it.nome) + '</b> salvo no Drive' + naPasta + (d && d.texto ? ' ' + esc(d.texto) : '') + lk + '. Pode fechar.' + sub);
    else fim(k, it, 'parcial', '<b>' + esc(it.nome) + '</b>: salvo no Drive' + lk + ', mas <b>não foi salvo no PC</b>.' + sub);
  }
  // uma nova tentativa automática em falha de conexão (nunca em falta de permissão, nem quando o Drive só demorou:
  // nesse caso o primeiro envio ainda pode chegar). Resposta que chega depois do tempo-limite atualiza a mensagem.
  function salvarComNovaTentativa(it, k) {
    var tarde = function (e, v) { if (!e) sucesso(it, k, it.pcOk, { url: v && v.url, nome: v && v.nome, substituidos: v && v.substituidos, texto: '(o Drive respondeu com atraso)' }); };
    return salvarArquivoNoDrive(it.nome, it.blob, tarde).catch(function (e) {
      if (!explicarErro(e, it.nome).repetir) throw e;
      atualizar(RES[k] = { estado: 'and', drive: true, html: '<span class="gira" aria-hidden="true"></span>A conexão com o Drive falhou; tentando de novo <b>' + esc(it.nome) + '</b>… <b>aguarde</b>.', it: it, k: k });
      return new Promise(function (r) { setTimeout(r, 4000); }).then(function () { return salvarArquivoNoDrive(it.nome, it.blob, tarde); });
    });
  }
  function fim(k, it, estado, html) { atualizar(RES[k] = { estado: estado, html: html, it: it, k: k }); }
  function atualizar(r) {
    setTimeout(travaEnvio, 0);
    var naLista = materiais().some(function (m) { return chave(m) === r.k && !situacao(m).fora; });
    if (aberto() && naLista) desenharMateriais();   // mensagem embaixo do material
    else {   // painel fechado ou arquivo salvo direto pela ferramenta: aviso no canto da tela
      var a = avisar(r.html, r.estado, r.estado === 'ok' ? 9000 : 0);
      if (a) ligarAcoes(a, r);
    }
  }

  function abrirPainel() {
    montar();
    desenharMateriais();
    mostrarResumo();
    fundo.classList.add('on'); travaEnvio();
    var b = mats.querySelector('.salvar:not([disabled])') || fundo.querySelector('.fechar');
    if (b) b.focus();
  }
  // chamado quando a ferramenta gera um arquivo (pelo painel, pela própria ferramenta ou pelos Alertas)
  // opções: driveFeito {url,nome,texto} (a ferramenta já salvou no Drive), drivePromessa, salvarDrive(blob,b64),
  // semPc (não baixar no PC — ex.: emissão do alerta com "baixar no PC" desligado).
  function abrir(o) {
    if (!o || !o.blob) return;
    montar();
    var k = esperando ? esperando.k : 'auto:' + (o.nome || 'arquivo');
    esperando = null;
    var it = { nome: o.nome || 'arquivo', blob: o.blob, salvarDrive: o.salvarDrive || null, driveFeito: o.driveFeito || null, drivePromessa: o.drivePromessa || null, semPc: !!o.semPc,
      soPc: !o.driveFeito && !o.drivePromessa && !o.salvarDrive && !/\.(png|kml|pdf|svg|csv|docx)$/i.test(o.nome || '') };   // salvarArquivo (SalvarArquivo.gs) só aceita PNG, KML, PDF, SVG e CSV
    salvarAmbos(it, k);
    return it;
  }

  /* ---------------- "Salvar neste navegador" (mesmo nome em todas as ferramentas) ---------------- */
  // Guarda o que foi preenchido/desenhado só neste navegador; não gera arquivo, por isso fica no layout.
  // Alertas: o app-drive.js expõe window.salvarNoNavegador (rascunho do plantão).
  function padronizarNavegador() {
    ['btnSave', 'saveBtn'].forEach(function (id) {
      var b = document.getElementById(id); if (!b || b.getAttribute('data-sm') === '1') return;
      [].slice.call(b.childNodes).forEach(function (n) { if (n.nodeType === 3) n.remove(); });
      b.appendChild(document.createTextNode((b.querySelector('svg') ? ' ' : '') + 'Salvar neste navegador'));
      b.title = 'Guarda o que você preencheu/desenhou neste navegador (não gera arquivo)';
      b.setAttribute('data-sm', '1');
    });
    // Alertas: o rascunho já é guardado sozinho; o botão guarda na hora e confirma
    if (FERRAMENTA() === 'alertas' && typeof window.salvarNoNavegador === 'function' && !document.getElementById('smNavegador')) {
      var ref = document.getElementById('novo');
      if (ref && ref.parentElement) {
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'btn'; b.id = 'smNavegador';
        b.setAttribute('data-view', 'plantao');   // aparece na aba Plantão e relatório (o Alertas mostra/esconde pelo data-view)
        var vp = document.getElementById('viewPlantao'); b.hidden = !(vp && vp.getClientRects().length);
        b.innerHTML = IC_SALVAR + ' Salvar neste navegador';
        b.title = 'Guarda o plantão (alertas e campos do relatório) neste navegador (não gera arquivo)';
        b.onclick = function () { window.salvarNoNavegador(); avisar('✓ Plantão guardado neste navegador.', 'ok', 3500); };
        ref.parentElement.insertBefore(b, ref);
      }
    }
  }

  /* ---------------- botão "OPÇÕES DE SALVAMENTO" (no cabeçalho, canto superior direito, em todas) ---------------- */
  // Fica no canto superior direito do cabeçalho de cada ferramenta (sobre a faixa azul), para nunca cobrir mapa ou legenda.
  function lugarDoBotao() {
    return document.querySelector('body > .bar') ||    // Previsão, Tempo Severo, Chuva, Alertas (barra do topo)
      document.querySelector('body > header');         // Reservatórios
  }
  var IC_BAIXAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v3h16v-3"/></svg>';
  // dica ao abrir a ferramenta, até a pessoa usar o botão 3 vezes neste navegador
  var CHAVE_DICA = 'smDicaUsos', dica;
  function usos() { try { return +localStorage.getItem(CHAVE_DICA) || 0; } catch (e) { return 0; } }
  function mostrarDica() {
    if (usos() >= 3) return;
    dica = document.createElement('div');
    dica.id = 'smDica'; dica.setAttribute('role', 'note');
    dica.innerHTML = 'Para <b>salvar o mapa</b> (PNG, PDF, KML…) <b>no PC e no Drive</b>, use este botão.<button type="button" aria-label="Fechar dica">&times;</button>';
    dica.querySelector('button').onclick = function () { tirarDica(false); };
    document.body.appendChild(dica);
    if (botao.classList.contains('topo')) {   // balão logo abaixo do botão, apontando para ele
      var r = botao.getBoundingClientRect();
      dica.classList.add('topo');
      dica.style.top = (r.bottom + window.scrollY + 12) + 'px';
      dica.style.right = Math.max(8, document.documentElement.clientWidth - r.right) + 'px';
    }
    setTimeout(function () { tirarDica(false); }, 12000);
  }
  function tirarDica(usou) {
    if (dica) { dica.remove(); dica = null; }
    if (usou) { try { localStorage.setItem(CHAVE_DICA, String(usos() + 1)); } catch (e) { } }
  }
  // botão de tutorial ("?", canto inferior direito; desligado por padrão) — assets/tutorial.js
  function carregarTutorial() {
    if (window.TutorialFerramentas || document.getElementById('tuScript')) return;
    var t = document.createElement('script'); t.id = 'tuScript';
    t.src = (window.BASE_DADOS || '../') + 'assets/tutorial.js?v=' + VER;
    document.head.appendChild(t);
  }
  // cabeçalho padrão (uma linha, Planner e Sugestões no fim) — assets/cabecalho.js (09/11/2026)
  function carregarCabecalho() {
    if (window.__cabecalhoPadrao || document.getElementById('cabScript')) return;
    var t = document.createElement('script'); t.id = 'cabScript';
    t.src = (window.BASE_DADOS || '../') + 'assets/cabecalho.js?v=' + VER;
    document.head.appendChild(t);
  }
  // faixa "versão de testes": só no painel de testes do Patrick (e no computador de quem desenvolve)
  function ehTeste() { return /^(patrickaguilar-pixel\.github\.io|localhost|127\.0\.0\.1)$/.test(location.hostname); }
  // alerta vermelho ao salvar no painel de testes: lembra que não é a plataforma oficial
  function alertaTeste(nome) {
    if (!ehTeste() || window.__SEM_FAIXA_TESTE) return;
    var v = document.getElementById('smTestePop'); if (v) v.remove();
    v = document.createElement('div'); v.id = 'smTestePop';
    v.innerHTML = '<div class="cx" role="alertdialog" aria-modal="true" aria-labelledby="smTesteTit"><div class="ic" aria-hidden="true">⚠</div>' +
      '<h3 id="smTesteTit">Versão de testes</h3>' +
      '<p><b></b> foi salvo <b>só no PC</b>.</p><p>Esta <b>não é a plataforma oficial</b>: aqui nada vai para o Drive da equipe e o que for feito não vale como produto oficial.</p>' +
      '<button type="button">Entendi</button></div>';
    v.querySelector('p b').textContent = nome;
    document.body.appendChild(v);
    var b = v.querySelector('button'); b.onclick = function () { v.remove(); }; b.focus();
    v.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); v.remove(); } });
  }
  /* ---------------- 03/12/2026: aviso de navegador sem suporte e teste do Drive ao abrir ----------------
     Navegador antigo (Internet Explorer): faixa vermelha fixa, porque mapas, PDF e Apps Script não funcionam nele.
     Plataforma oficial: ao abrir, um pedido leve ao Apps Script confirma se o Drive responde neste navegador
     (verificarDrive, se existir, também confere a permissão em cada pasta; senão pastaDestinoUrl, que só lê).
     Se falhar, aparece uma faixa laranja com o motivo e o passo a passo ANTES de a pessoa gerar os arquivos. */
  var diag = null, falhas = 0;
  function faixaDiag(html, vermelho) {
    if (!diag) {
      diag = document.createElement('div'); diag.id = 'smDiag'; diag.setAttribute('role', 'alert');
      var t = document.getElementById('smTeste');
      if (t && t.parentNode) t.parentNode.insertBefore(diag, t.nextSibling); else document.body.insertBefore(diag, document.body.firstChild);
    }
    diag.className = vermelho ? 'vermelho' : '';
    diag.innerHTML = '<button type="button" class="x" aria-label="Fechar aviso">&times;</button>' + html;
    diag.querySelector('.x').onclick = function () { diag.remove(); diag = null; };
    var b = diag.querySelector('[data-a=testar]'); if (b) b.onclick = function () { b.disabled = true; b.textContent = 'Testando…'; testarDrive(true); };
    var m = diag.querySelector('[data-a=mais]'); if (m) m.onclick = function () { var d = diag.querySelector('.mais'); d.hidden = !d.hidden; };
    return diag;
  }
  function avisoNavegador() {
    if (!navegadorSemSuporte() || document.getElementById('smDiag')) return;
    faixaDiag('<b class="t">⚠ ' + esc(NOME_NAV[NAV] === 'este navegador' ? 'Este navegador' : NOME_NAV[NAV]) + ' não é compatível com as ferramentas.</b> ' +
      'Mapas, PDF e o salvamento no Drive podem não funcionar. Use o <b>Google Chrome</b>, o <b>Microsoft Edge</b> ou o <b>Firefox</b> atualizados.', true);
  }
  function registrarFalha(x) {   // depois de 1 falha de login/conexão, a faixa do topo explica (fica até a pessoa fechar)
    if (!x || x.tipo === 'limite' || x.tipo === 'outro') return;
    falhas++;
    mostrarDiag(x, 'O último arquivo não foi salvo no Drive.');
  }
  function mostrarDiag(x, titulo) {
    faixaDiag('<b class="t">⚠ ' + esc(titulo) + '</b> Os arquivos continuam sendo baixados no PC.' +
      '<span class="acoes"><button type="button" class="mini" data-a="mais">Como resolver</button><button type="button" class="mini" data-a="testar">Testar o Drive de novo</button></span>' +
      '<div class="mais" hidden>' + x.html + '</div>', x.tipo === 'pasta' || x.tipo === 'versao');
  }
  function testarDrive(manual) {
    if (!temAppsScript() || ehTeste()) return;
    var g = google.script.run, temVer = false;
    try { temVer = typeof g.verificarDrive === 'function'; } catch (e) { }
    var p = temVer ? chamarServidor('verificarDrive', [FERRAMENTA()], 30000) : chamarServidor('pastaDestinoUrl', [FERRAMENTA(), 'teste.png'], 30000);
    p.then(function (r) {
      var sem = r && r.pastas ? r.pastas.filter(function (x) { return /^(VIEW|COMMENT|NONE)$/.test(x.acesso); }) : [];
      if (sem.length) {
        faixaDiag('<b class="t">⚠ Sua conta (' + esc(r.email || '') + ') não pode salvar em ' + (sem.length === 1 ? 'uma pasta' : sem.length + ' pastas') + ' do Drive:</b> ' +
          sem.map(function (x) { return '<a href="https://drive.google.com/drive/folders/' + esc(x.id) + '" target="_blank" rel="noopener">' + esc(x.nome) + '</a> (' + (x.acesso === 'VIEW' || x.acesso === 'COMMENT' ? 'só leitura' : 'sem acesso') + ')'; }).join(', ') +
          '. Os arquivos dessas pastas serão salvos só no PC. Peça acesso de <b>Editor</b> a quem administra as pastas.' +
          '<span class="acoes"><button type="button" class="mini" data-a="testar">Testar o Drive de novo</button></span>', true);
      } else if (diag && (manual || falhas)) {
        faixaDiag('<b class="t">✓ O Drive respondeu normalmente neste navegador.</b>', false);
        diag.style.background = '#e7f6ec'; diag.style.color = '#0b4a26'; diag.style.borderBottomColor = '#2f9e44';
        setTimeout(function () { if (diag) { diag.remove(); diag = null; } }, 6000);
        falhas = 0;
      }
    }, function (e) {
      if (e && e.semFuncao && !temVer) return;   // implantação antiga sem pastaDestinoUrl: sem teste
      mostrarDiag(explicarErro(e, 'teste.png'), 'O Drive não está respondendo neste navegador (' + NOME_NAV[NAV] + ').');
    });
  }
  function faixaTeste() {
    if (window.__SEM_FAIXA_TESTE || document.getElementById('smTeste')) return;
    if (!ehTeste()) return;
    var f = document.createElement('div');
    f.id = 'smTeste'; f.setAttribute('role', 'note');
    f.innerHTML = '<b>⚠ VERSÃO DE TESTES</b> — não é a plataforma oficial. Nada feito aqui vale como produto oficial e os arquivos não vão para o Drive da equipe.';
    document.body.insertBefore(f, document.body.firstChild);
  }
  function iniciar() {
    faixaTeste();
    avisoNavegador();
    setTimeout(function () { try { if (!navegadorSemSuporte()) testarDrive(false); } catch (e) { } }, 2500);
    carregarTutorial();
    carregarCabecalho();
    botaoPrevia(); [1500, 4000].forEach(function (t) { setTimeout(botaoPrevia, t); });
    esconderBotoes();
    padronizarNavegador();
    [1500, 4000, 9000].forEach(function (t) { setTimeout(padronizarNavegador, t); });   // Alertas termina de iniciar depois
    if (!document.getElementById('smBotao')) {
      botao = document.createElement('button');
      botao.type = 'button'; botao.id = 'smBotao';
      botao.innerHTML = '<span class="ico">' + IC_BAIXAR + '</span><span class="tx">OPÇÕES DE<br>SALVAMENTO<small>Salvar mapas e arquivos no PC e no Drive</small></span>';
      botao.setAttribute('aria-label', 'Opções de salvamento: salvar mapas e arquivos no PC e no Drive');
      botao.title = 'Salvar mapas e arquivos no PC e no Drive';
      botao.onclick = function () { tirarDica(true); abrirPainel(); };
      var lugar = lugarDoBotao();
      if (lugar) { botao.classList.add('topo'); lugar.appendChild(botao); document.body.classList.add('smTopo'); }
      else { document.body.appendChild(botao); document.body.classList.add('smFlutua'); }   // sem cabeçalho: canto inferior direito
      aviso = document.createElement('div');
      aviso.id = 'smAviso'; aviso.setAttribute('role', 'status');
      if (lugar) aviso.classList.add('topo');
      document.body.appendChild(aviso);
      mostrarDica();
    }
    // botões que a ferramenta cria ou recria depois: esconde de novo
    try { new MutationObserver(esconderBotoes).observe(document.body, { childList: true, subtree: true }); } catch (e) { }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();

  window.SalvarMaterial = { abrir: abrir, abrirPainel: abrirPainel, baixarNoPc: baixarNoPc, materiais: MATERIAIS, avisar: avisar };

  /* ---------------- intercepta os downloads das ferramentas ---------------- */
  HTMLAnchorElement.prototype.click = function () {
    if (this.hasAttribute('download') && this.getAttribute('data-local') !== '1' && /^(blob:|data:)/.test(this.href || '')) {
      var nome = this.getAttribute('download') || 'arquivo';
      var link = this;
      fetch(this.href).then(function (r) { return r.blob(); }).then(function (blob) { abrir({ nome: nome, blob: blob }); })
        .catch(function (e) {   // 12/11/2026: antes o erro sumia e o arquivo não ia para lugar nenhum
          try { clickOriginal.call(link); } catch (x) {}
          montar();
          avisar('⚠ <b>' + esc(nome) + '</b> <b>NÃO foi salvo no Drive</b> (não foi possível ler o arquivo gerado: ' + esc(e && e.message || e || 'erro') + ').' +
            ' Ele foi baixado no PC.' + subirManual(nome), 'erro', 0);
        });
      return;
    }
    return clickOriginal.apply(this, arguments);
  };

  /* selo antigo ("Baixar também no PC") deixa de existir: a escolha agora é na janela */
  function tirarSeloAntigo() { var s = document.getElementById('ponteSelo'); if (s) s.hidden = true, s.style.display = 'none'; }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tirarSeloAntigo); else tirarSeloAntigo();
})();
